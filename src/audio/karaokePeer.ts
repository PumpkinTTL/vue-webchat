/**
 * K 歌房双人 WebRTC 连接
 *
 * 与语音通话独立：由 K 歌房麦位触发，服务端只做对端配对与 SDP/ICE 透传。
 * 采用 Perfect Negotiation 的确定性角色：麦位用户 ID 较小的一侧负责发 offer。
 */

import { MixDelay, VocalMeter, LEVEL_BIN_MS as BIN_MS } from './karaokeEngine'

// 每 40ms 只保留一个量化电平，按歌曲时间对照两端，测到解码和播放队列造成的延迟。
// 只保存最近 8 秒。纯音、静音或周期性强的声音不用于校时。
const HISTORY = 200
const MAX_OFFSET = 2500
type LevelSample = [number, number, number] // 房间时间、歌手实际听到的歌曲位置、dB

function db(level: number) {
  return Math.max(-65, Math.min(0, Math.round(20 * Math.log10(level || 0.00001))))
}

class VocalTimeline {
  private epoch = 0
  private sent = new Map<number, number>()
  private received = new Map<number, number>()
  private packet: LevelSample[] = []
  private latest = -Infinity
  private songOffset = 0
  private matches: number[] = []
  private measured: number | undefined
  private matchedAt = 0

  reset(epoch: number) {
    if (this.epoch === epoch) return
    this.epoch = epoch
    this.sent.clear()
    this.received.clear()
    this.packet = []
    this.latest = -Infinity
    this.matches = []
    this.measured = undefined
    this.songOffset = 0
  }

  sample(epoch: number, now: number, position: number, outgoing: number | null, incoming: number | null) {
    this.reset(epoch)
    const bin = Math.round(now / BIN_MS)
    if (incoming !== null) {
      this.received.set(bin, db(incoming))
      for (const key of this.received.keys()) if (key < bin - HISTORY) this.received.delete(key)
    }
    if (outgoing === null) { this.packet.length = 0; return }
    this.packet.push([Math.round(now), Math.round(position), db(outgoing)])
    if (this.packet.length < 10) return
    const packet = JSON.stringify([epoch, this.packet])
    this.packet = []
    return packet
  }

  ingest(raw: unknown) {
    if (!this.epoch || typeof raw !== 'string' || raw.length > 1024) return
    let data
    try { data = JSON.parse(raw) } catch { return }
    if (!Array.isArray(data) || data[0] !== this.epoch || !Array.isArray(data[1]) || data[1].length !== 10) return
    for (const item of data[1]) {
      if (!Array.isArray(item) || item.length !== 3 || !item.every(Number.isFinite)) continue
      const [time, position, level] = item
      if (time <= this.latest || time < 0 || time > 3600000 || Math.abs(time - position) > 3000 || level < -65 || level > 0) continue
      this.latest = time
      this.songOffset = time - position
      this.sent.set(Math.round(position / BIN_MS), level)
    }
    for (const key of this.sent.keys()) if (key < this.latest / BIN_MS - HISTORY) this.sent.delete(key)
  }

  get lastSample() { return this.latest }

  estimate(now: number, network: number | null): number | null {
    if (Math.abs(now - this.latest) > 3200) return this.measured !== undefined && now - this.matchedAt < 8000 ? this.measured : network
    const end = Math.round(now / BIN_MS)
    const scores: { shift: number; score: number }[] = []
    // 逐个试算人声相对歌曲的位置。归一化相关系数不依赖两端音量大小。
    for (let shift = -62; shift <= 62; shift++) {
      let x = 0, y = 0, xx = 0, yy = 0, xy = 0, n = 0
      for (let k = end; k > end - 95; k--) {
        const a = this.sent.get(k - shift)
        const b = this.received.get(k)
        if (a === undefined || b === undefined) continue
        x += a
        y += b
        xx += a * a
        yy += b * b
        xy += a * b
        n++
      }
      if (n < 35) continue
      const vx = xx - x * x / n
      const vy = yy - y * y / n
      if (Math.min(vx, vy) < n * 16) continue
      scores.push({ shift, score: (xy - x * y / n) / Math.sqrt(vx * vy) })
    }
    scores.sort((a, b) => b.score - a.score)
    const best = scores[0]
    if (best && best.score > 0.75 && !scores.some(s => Math.abs(s.shift - best.shift) > 2 && s.score > best.score - 0.12)) {
      const ms = best.shift * BIN_MS
      this.matches.push(ms)
      if (this.matches.length > 3) this.matches.shift()
      if (this.matches.length >= 2 && Math.max(...this.matches) - Math.min(...this.matches) <= 80) {
        this.measured = [...this.matches].sort((a, b) => a - b)[1]
        this.matchedAt = now
      }
    } else this.matches = []
    if (this.measured !== undefined && now - this.matchedAt < 8000) return this.measured
    return Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, this.songOffset + (network ?? 70)))
  }
}

export interface KaraokePeerOptions {
  ctx: AudioContext
  iceServers: RTCIceServer[]
  polite: boolean
  direction?: 'sendonly' | 'recvonly'
  output: AudioNode
  onSignal: (payload: any) => void
  onState?: (state: RTCPeerConnectionState) => void
  onPlaybackBlocked: () => void
}

export class KaraokePeer {
  private pc: RTCPeerConnection
  private makingOffer = false
  private ignoreOffer = false
  private pendingCandidates: RTCIceCandidateInit[] = []
  private remoteAudioEl: HTMLAudioElement | null = null
  private remoteSource: MediaStreamAudioSourceNode | null = null
  private remoteGain: GainNode | null = null
  private alignDelay: MixDelay | null = null
  private syncChannel: RTCDataChannel | null = null
  private timing = new VocalTimeline()
  private remoteClock?: { epoch: number; at: number; position: number; received: number }
  private clockCapable = false
  private lastClockSent = -Infinity
  private lastClockEpoch = 0
  private jitterSample?: { count: number; delay: number }
  private meter: VocalMeter | null = null
  private volume = 1
  private signalQueue = Promise.resolve()
  private recoveryTimer: ReturnType<typeof setTimeout> | null = null
  private recoveries = 0
  private closed = false
  private options: KaraokePeerOptions

  constructor(options: KaraokePeerOptions) {
    this.options = options
    this.pc = new RTCPeerConnection({ iceServers: options.iceServers, iceTransportPolicy: 'all' })

    this.pc.ondatachannel = event => this.bindTiming(event.channel)
    this.pc.onicecandidate = (ev) => {
      if (ev.candidate && !this.closed) {
        this.options.onSignal({ type: 'candidate', candidate: ev.candidate.toJSON() })
      }
    }

    this.pc.ontrack = (ev) => {
      if (this.closed || options.direction === 'sendonly' || ev.track.kind !== 'audio') return
      const receiver = ev.receiver as RTCRtpReceiver & { jitterBufferTarget?: number }
      try { if ('jitterBufferTarget' in receiver) receiver.jitterBufferTarget = 20 } catch {}
      this.attachRemote(new MediaStream([ev.track]))
    }

    this.pc.onconnectionstatechange = () => {
      if (this.closed) return
      const state = this.pc.connectionState
      this.options.onState?.(state)
      if (state === 'connected') {
        if (this.recoveryTimer) clearTimeout(this.recoveryTimer)
        this.recoveryTimer = null
        this.recoveries = 0
      } else if (state === 'failed' || state === 'disconnected') this.scheduleRecovery(2000)
    }
  }

  addLocalStream(stream: MediaStream): void {
    for (const track of stream.getAudioTracks()) {
      const sender = this.options.direction === 'sendonly'
        ? this.pc.addTransceiver(track, { direction: 'sendonly', streams: [stream] }).sender
        : this.pc.addTrack(track, stream)
      const params = sender.getParameters()
      if (params.encodings?.length) {
        params.encodings[0]!.maxBitrate = 128000
        void sender.setParameters(params).catch(() => {})
      }
    }
    this.scheduleRecovery(12000)
  }

  private scheduleRecovery(delay: number) {
    if (this.closed || this.recoveryTimer) return
    this.recoveryTimer = setTimeout(() => {
      this.recoveryTimer = null
      if (this.closed || this.pc.connectionState === 'connected') return
      if (this.recoveries++ >= 2) {
        this.options.onState?.('failed')
        return
      }
      if (this.options.polite) this.options.onSignal({ type: 'restart' })
      else void this.makeOffer(true)
      this.scheduleRecovery(10000)
    }, delay)
  }

  /** 主动方在本地轨道加完后调用 */
  async start(): Promise<void> {
    if (this.options.polite) return
    try {
      this.bindTiming(this.pc.createDataChannel('song-clock', { ordered: false, maxRetransmits: 0 }))
    } catch { /* 不支持数据通道时沿用 RTP 统计 */ }
    await this.makeOffer()
  }

  private bindTiming(channel: RTCDataChannel) {
    if (this.closed || this.syncChannel || channel.label !== 'song-clock') {
      channel.close()
      return
    }
    this.syncChannel = channel
    if (this.options.direction !== 'recvonly') {
      channel.onopen = () => this.sendClockHello()
      if (channel.readyState === 'open') this.sendClockHello()
    }
    if (this.options.direction !== 'sendonly') channel.onmessage = event => {
      if (event.data === 'clock-v2') {
        this.clockCapable = true
        return
      }
      if (typeof event.data === 'string' && event.data.startsWith('p:')) {
        if (event.data.length > 90) return
        const [epoch, at, position] = event.data.slice(2).split(',').map(Number)
        if (!epoch || !Number.isSafeInteger(epoch) || !Number.isFinite(at) || !Number.isFinite(position)
          || position < 0 || position > 3600000 || Math.abs(at - position) > 4000) return
        const old = this.remoteClock
        if (old && (old.epoch > epoch || (old.epoch === epoch && old.at >= at))) return
        this.clockCapable = true
        this.remoteClock = { epoch, at, position, received: performance.now() }
        return
      }
      this.timing.ingest(event.data)
    }
  }

  private sendClockHello() {
    try { this.syncChannel?.send('clock-v2') } catch { /* 后续进度包也可识别版本 */ }
  }

  get hasPlaybackClock() {
    return this.clockCapable && this.syncChannel?.readyState === 'open'
  }

  playbackClock(epoch: number, now: number) {
    const clock = this.remoteClock
    if (!clock || clock.epoch !== epoch || performance.now() - clock.received > 1300
      || Math.abs(now - clock.at) > 2500) return null
    return clock
  }

  sendPlaybackClock(epoch: number, now: number, position: number) {
    const channel = this.syncChannel
    if (!channel || channel.readyState !== 'open' || channel.bufferedAmount > 2048) return
    if (epoch === this.lastClockEpoch && now - this.lastClockSent < (now < 800 ? 40 : 220)) return
    this.lastClockEpoch = epoch
    this.lastClockSent = now
    try { channel.send('p:' + [epoch, Math.round(now), Math.round(position)].join(',')) } catch { /* 下一次更新重试 */ }
  }

  private sampledUntil = -1
  private sampledEpoch = 0
  sampleTiming(epoch: number, now: number, position: number, meter: VocalMeter | null) {
    const channel = this.syncChannel
    if (channel?.readyState !== 'open') return
    if (this.sampledEpoch !== epoch) {
      this.sampledUntil = -1
      this.sampledEpoch = epoch
      this.timing.reset(epoch)
    }
    const incoming = this.meter?.read()
    const end = Math.floor(now / BIN_MS)
    const bins = Math.min(7, Math.floor(16384 / this.options.ctx.sampleRate * 1000 / BIN_MS) - 1)
    for (let bin = Math.max(this.sampledUntil + 1, end - bins + 1); bin <= end; bin++) {
      const time = bin * BIN_MS
      const age = now - time
      const packet = this.timing.sample(epoch, time, position - age, meter?.level(age) ?? null, incoming?.level(age) ?? null)
      if (packet && channel.bufferedAmount < 2048) {
        try { channel.send(packet) } catch { /* 过期的时间样本不重发 */ }
      }
    }
    this.sampledUntil = end
  }

  async estimateSongLag(epoch: number, now: number) {
    const network = await this.estimateVocalLagMs().catch(() => null)
    const clock = this.playbackClock(epoch, now)
    const base = clock ? clock.at - clock.position + (network ?? 70) : network
    if (this.sampledEpoch !== epoch || Math.abs(now - this.timing.lastSample) > 3200) return base
    return this.timing.estimate(now, network)
  }

  private async makeOffer(restart = false): Promise<void> {
    if (this.closed || this.makingOffer) return
    try {
      this.makingOffer = true
      if (restart && this.pc.signalingState === 'have-local-offer') {
        await this.pc.setLocalDescription({ type: 'rollback' })
      }
      if (this.pc.signalingState !== 'stable') return
      const offer = await this.pc.createOffer({ iceRestart: restart })
      if (this.pc.signalingState !== 'stable') return
      await this.pc.setLocalDescription(offer)
      if (!this.closed && this.pc.localDescription) {
        this.options.onSignal({ type: 'offer', sdp: this.pc.localDescription.sdp })
      }
    } catch {
      if (!this.closed) this.options.onState?.('failed')
    } finally {
      this.makingOffer = false
    }
  }

  handleSignal(payload: any): Promise<void> {
    this.signalQueue = this.signalQueue.then(() => this.applySignal(payload))
    return this.signalQueue
  }

  private async applySignal(payload: any): Promise<void> {
    if (this.closed || !payload || !payload.type) return

    try {
      if (payload.type === 'restart' && !this.options.polite) {
        await this.makeOffer(true)
        return
      }
      if (payload.type === 'offer') {
        const collision = this.makingOffer || this.pc.signalingState !== 'stable'
        this.ignoreOffer = !this.options.polite && collision
        if (this.ignoreOffer) return

        if (collision) {
          await this.pc.setLocalDescription({ type: 'rollback' } as RTCSessionDescriptionInit)
        }
        await this.pc.setRemoteDescription({ type: 'offer', sdp: payload.sdp })
        await this.flushCandidates()

        const answer = await this.pc.createAnswer()
        await this.pc.setLocalDescription(answer)
        if (!this.closed && this.pc.localDescription) {
          this.options.onSignal({ type: 'answer', sdp: this.pc.localDescription.sdp })
        }
        return
      }

      if (payload.type === 'answer') {
        if (this.pc.signalingState !== 'have-local-offer') return
        await this.pc.setRemoteDescription({ type: 'answer', sdp: payload.sdp })
        await this.flushCandidates()
        return
      }

      if (payload.type === 'candidate' && payload.candidate) {
        if (this.pc.remoteDescription) {
          await this.pc.addIceCandidate(payload.candidate)
        } else {
          if (this.pendingCandidates.length < 128) this.pendingCandidates.push(payload.candidate)
        }
      }
    } catch {
      if (!this.closed && payload.type !== 'candidate') this.options.onState?.('failed')
    }
  }

  private async flushCandidates(): Promise<void> {
    const list = this.pendingCandidates.splice(0)
    for (const candidate of list) {
      try {
        await this.pc.addIceCandidate(candidate)
      } catch (e) {}
    }
  }

  private attachRemote(stream: MediaStream): void {
    if (!this.remoteAudioEl) {
      const el = document.createElement('audio')
      el.autoplay = true
      el.setAttribute('playsinline', 'true')
      el.style.display = 'none'
      document.body.appendChild(el)
      this.remoteAudioEl = el
    }

    this.remoteAudioEl.muted = true
    this.remoteAudioEl.defaultMuted = true
    this.remoteAudioEl.srcObject = stream

    try {
      this.remoteSource?.disconnect()
      this.remoteSource = this.options.ctx.createMediaStreamSource(stream)
      if (!this.remoteGain) {
        this.remoteGain = this.options.ctx.createGain()
        this.remoteGain.gain.value = this.volume
        this.remoteGain.connect(this.options.output)
      }
      if (!this.meter) {
        this.meter = new VocalMeter(this.options.ctx)
      }
      this.remoteSource.connect(this.meter.node)
      this.remoteSource.connect(this.remoteGain)
    } catch {
      this.remoteGain?.disconnect()
      this.alignDelay?.disconnect()
      this.alignDelay = null
      this.remoteGain = null
      this.setRemoteVolume(this.volume)
    }
    void this.resume()
  }

  async resume() {
    if (this.closed || !this.remoteAudioEl) return
    try { await this.remoteAudioEl.play() } catch {
      if (!this.closed) this.options.onPlaybackBlocked()
    }
  }

  getLevel() {
    return this.closed ? 0 : this.meter?.read().level() ?? 0
  }

  async estimateVocalLagMs(): Promise<number | null> {
    if (this.closed || this.pc.connectionState !== 'connected') return null
    const report = await this.pc.getStats()
    let roundTrip = 0
    let jitterBuffer = 0
    let packetDuration = 0
    report.forEach(stat => {
      if (stat.type === 'transport' && stat.selectedCandidatePairId) {
        roundTrip = report.get(stat.selectedCandidatePairId)?.currentRoundTripTime || 0
      }
      if (stat.type === 'inbound-rtp' && stat.kind === 'audio') {
        const count = stat.jitterBufferEmittedCount
        const delay = stat.jitterBufferDelay
        if (count > 0 && Number.isFinite(delay)) {
          const prev = this.jitterSample
          jitterBuffer = prev && count > prev.count && delay >= prev.delay
            ? (delay - prev.delay) / (count - prev.count) : delay / count
          this.jitterSample = { count, delay }
        }
        if (stat.packetsReceived > 0) packetDuration = stat.totalSamplesDuration / stat.packetsReceived
      }
    })
    if (!Number.isFinite(jitterBuffer) || jitterBuffer <= 0) return null
    const packet = Number.isFinite(packetDuration) ? Math.min(0.06, packetDuration) : 0
    return 1000 * (roundTrip / 2 + jitterBuffer + packet / 2) + 6
  }

  flushAlignment() {
    this.alignDelay?.flush()
  }

  setAlignmentDelay(ms: number) {
    const gain = this.remoteGain
    if (!gain || this.options.direction !== 'recvonly') return
    if (ms < 45) {
      if (this.alignDelay) {
        this.alignDelay.disconnect()
        this.alignDelay = null
        gain.connect(this.options.output)
      }
      return
    }
    if (!this.alignDelay) {
      gain.disconnect(this.options.output)
      this.alignDelay = new MixDelay(this.options.ctx, gain, this.options.output)
    }
    this.alignDelay.set(ms)
  }

  setRemoteVolume(v: number): void {
    const safe = Math.max(0, Math.min(3, v))
    this.volume = safe
    if (this.remoteGain && this.options.ctx) {
      const now = this.options.ctx.currentTime
      const gain = this.remoteGain.gain
      gain.cancelScheduledValues(now)
      if (safe === 0) {
        gain.setValueAtTime(0, now)
        this.alignDelay?.flush()
      } else gain.setTargetAtTime(safe, now, 0.02)
    }
    if (this.remoteAudioEl && !this.remoteGain) {
      this.remoteAudioEl.defaultMuted = safe === 0
      this.remoteAudioEl.muted = safe === 0
      try {
        this.remoteAudioEl.volume = Math.min(1, safe)
      } catch (e) {}
    }
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.syncChannel?.close()
    this.syncChannel = null
    if (this.recoveryTimer) clearTimeout(this.recoveryTimer)
    this.recoveryTimer = null
    this.pendingCandidates = []

    try {
      this.remoteSource?.disconnect()
    } catch (e) {}
    this.remoteSource = null
    this.alignDelay?.disconnect()
    this.alignDelay = null
    this.meter?.node.disconnect()
    this.meter = null

    try {
      this.remoteGain?.disconnect()
    } catch (e) {}
    this.remoteGain = null

    if (this.remoteAudioEl) {
      try {
        this.remoteAudioEl.pause()
        this.remoteAudioEl.srcObject = null
        this.remoteAudioEl.remove()
      } catch (e) {}
      this.remoteAudioEl = null
    }

    try {
      this.pc.close()
    } catch (e) {}
  }
}
