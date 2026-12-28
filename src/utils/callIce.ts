import { getUserInfo } from '@/utils/storage'

const STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.qq.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
]

export class CallIceTrace {
  readonly sent = new Set<string>()
  readonly received = new Set<string>()
  readonly serverErrors = new Set<number>()
  acceptedCandidates = 0
  rejectedCandidates = 0
  failedSends = 0
  restarts = 0
  private readonly hasRelay: boolean

  constructor(servers: RTCIceServer[]) {
    this.hasRelay = servers.some(({ urls }) => [urls].flat().some(url => /^turns?:/.test(url)))
  }

  record(target: 'sent' | 'received', description: unknown) {
    // 只记录候选种类，不把 IP、端口或 SDP 写入诊断日志。
    if (typeof description !== 'string') return
    for (const match of description.matchAll(/\btyp (host|srflx|prflx|relay)\b/g)) {
      this[target].add(match[1]!)
    }
  }

  summary() {
    const list = (items: Iterable<string | number>) => [...items].sort().join(',') || 'none'
    return `iceSignaling: sent=${list(this.sent)} received=${list(this.received)} accepted=${this.acceptedCandidates} rejected=${this.rejectedCandidates} sendFailed=${this.failedSends} relayConfigured=${this.hasRelay} serverErrors=${list(this.serverErrors)} restarts=${this.restarts}`
  }

  resetForRestart() {
    this.sent.clear()
    this.received.clear()
    this.acceptedCandidates = 0
    this.rejectedCandidates = 0
    this.failedSends = 0
    this.restarts += 1
  }

  failureMessage(peer: RTCPeerConnection) {
    if (!peer.localDescription || !peer.remoteDescription) return '通话协商未完成，请重新拨打'
    if (peer.iceConnectionState === 'connected' || peer.iceConnectionState === 'completed') {
      return '已连上对方，但媒体通道握手失败，请重新拨打'
    }
    if (!this.received.size) return '没有收到对方的连接地址，请双方刷新后重拨'
    if (this.rejectedCandidates > 0 && !this.acceptedCandidates && !peer.remoteDescription.sdp?.includes('a=candidate:')) {
      return '浏览器未能使用对方的连接地址，请重新拨打'
    }
    if (!this.hasRelay && !this.received.has('relay')) return '两端未能直连，当前没有可用的中继线路'
    return this.sent.has('relay') || this.received.has('relay')
      ? '直连和备用中继均未接通'
      : '两端未能直连，备用中继未返回可用线路'
  }
}

export async function loadCallIceServers(roomId: number | null): Promise<RTCIceServer[]> {
  if (!roomId) return STUN_SERVERS

  const token = getUserInfo()?.token
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 2500)
  try {
    const base = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, '')
    const response = await fetch(`${base}/room/${roomId}/call-ice`, {
      credentials: 'include',
      cache: 'no-store',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      signal: controller.signal,
    })
    if (!response.ok) return STUN_SERVERS
    const { code, data } = await response.json()
    if (code !== 0 || !Array.isArray(data?.ice_servers)) return STUN_SERVERS
    const relays = data.ice_servers.filter((server: RTCIceServer | null) =>
      server && typeof server.username === 'string' && typeof server.credential === 'string'
      && Array.isArray(server.urls) && server.urls.length > 0
      && server.urls.every(url => typeof url === 'string' && /^turns?:/.test(url)),
    )
    return [...STUN_SERVERS, ...relays]
  } catch {
    // 连配置接口都暂时不可达时，依然尝试局域网和公网直连。
    return STUN_SERVERS
  } finally {
    clearTimeout(timer)
  }
}

export function selectedCallIcePair(report: RTCStatsReport, transportId?: string): RTCIceCandidatePairStats | undefined {
  if (transportId) {
    const pairId = report.get(transportId)?.selectedCandidatePairId
    if (pairId) return report.get(pairId)
  }
  for (const stat of report.values()) {
    if (stat.type === 'transport' && stat.selectedCandidatePairId) return report.get(stat.selectedCandidatePairId)
  }
  return [...report.values()].find(stat => stat.type === 'candidate-pair' && stat.selected)
}

export function describeCallIce(report: RTCStatsReport): string {
  const pair = selectedCallIcePair(report)
  if (pair) {
    const local = report.get(pair.localCandidateId)
    const remote = report.get(pair.remoteCandidateId)
    const relay = local?.candidateType === 'relay' || remote?.candidateType === 'relay'
    const protocol = local?.relayProtocol || local?.protocol || '?'
    const rtt = Math.round((pair.currentRoundTripTime || 0) * 1000)
    return `icePath: ${relay ? 'relay' : 'direct'} ${local?.candidateType || '?'}/${remote?.candidateType || '?'} ${protocol} rttMs=${rtt}`
  }
  const types = (side: string) => [...new Set([...report.values()]
    .filter(stat => stat.type === `${side}-candidate`)
    .map(stat => stat.candidateType))].sort().join(',') || 'none'
  return `icePath: unselected local=${types('local')} remote=${types('remote')}`
}
