import { computed, ref, shallowRef } from 'vue'
import { selectedCallIcePair } from '@/utils/callIce'

const CHANNEL_LABEL = 'screen-share-v2'
const GRANT_TIMEOUT_MS = 6000
const SHARE_RECONNECT_TIMEOUT_MS = 35000

export type ScreenQuality = '720p' | '1080p' | 'source'
export type ScreenFrameRate = 15 | 30 | 60

interface ShareAttempt {
  id: number
  stream?: MediaStream
  timer?: ReturnType<typeof setTimeout>
  attaching?: boolean
}

interface ShareSignal {
  action?: 'request' | 'grant' | 'busy' | 'audio' | 'end'
  id?: number
  audio?: boolean
}

interface ScreenOutboundStats {
  timestamp?: number
  framesEncoded?: number
  framesPerSecond?: number
  frameWidth?: number
  frameHeight?: number
  bytesSent?: number
  qualityLimitationReason?: string
  transportId?: string
  remoteId?: string
}

const QUALITY_PRESETS: Record<ScreenQuality, { width?: number; height?: number }> = {
  '720p': { width: 1280, height: 720 },
  '1080p': { width: 1920, height: 1080 },
  source: {},
}

const SCREEN_BITRATE_CAPS: Record<ScreenQuality, Record<ScreenFrameRate, number>> = {
  '720p': { 15: 2_000_000, 30: 3_000_000, 60: 5_000_000 },
  '1080p': { 15: 3_500_000, 30: 6_000_000, 60: 10_000_000 },
  source: { 15: 5_000_000, 30: 9_000_000, 60: 16_000_000 },
}

function encodingProfiles(quality: ScreenQuality, fps: ScreenFrameRate) {
  const caps = SCREEN_BITRATE_CAPS[quality]
  const normalFps = fps === 60 ? 30 : fps
  const profiles = [{ fps: Number(fps), bitrate: caps[fps], shortEdge: 0 }]
  if (fps === 60) profiles.push({ fps: 30, bitrate: caps[30], shortEdge: 0 })
  if (quality !== '720p') {
    profiles.push({ fps: normalFps, bitrate: SCREEN_BITRATE_CAPS['720p'][normalFps], shortEdge: 720 })
  }
  profiles.push({ fps: Math.min(normalFps, 24), bitrate: 1_600_000, shortEdge: 540 })
  return profiles
}

function loadPreference<T extends string | number | boolean>(key: string, fallback: T, allowed: readonly T[]): T {
  try {
    const value = localStorage.getItem(key)
    if (value === null) return fallback
    const parsed = typeof fallback === 'number' ? Number(value)
      : typeof fallback === 'boolean' ? value === 'true'
        : value
    return allowed.includes(parsed as T) ? parsed as T : fallback
  } catch {
    return fallback
  }
}

function loadVolumePreference(key: string, fallback: number): number {
  try {
    const stored = localStorage.getItem(key)
    if (stored === null || stored.trim() === '') return fallback
    const value = Number(stored)
    return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback
  } catch {
    return fallback
  }
}

export function useCallScreenShare() {
  const supported = computed(() => window.isSecureContext && typeof navigator.mediaDevices?.getDisplayMedia === 'function')
  const ready = ref(false)
  const phase = ref<'idle' | 'choosing' | 'waiting' | 'sharing'>('idle')
  const remoteStream = shallowRef<MediaStream | null>(null)
  const remoteAudioStream = shallowRef<MediaStream | null>(null)
  const remoteHasAudio = ref(false)
  const remoteAudioMuted = ref(false)
  const remoteAudioVolume = ref(loadVolumePreference('call_screen_share_volume', 1))
  const includeAudio = ref(loadPreference('call_screen_share_audio', true, [true, false]))
  const quality = ref(loadPreference<ScreenQuality>('call_screen_share_quality', '1080p', ['720p', '1080p', 'source']))
  const frameRate = ref(loadPreference<ScreenFrameRate>('call_screen_share_fps', 30, [15, 30, 60]))
  const actualSettings = ref('')
  const localHasAudio = ref(false)
  const error = ref('')
  let channel: RTCDataChannel | null = null
  let videoTransceiver: RTCRtpTransceiver | null = null
  let audioTransceiver: RTCRtpTransceiver | null = null
  let peerConnection: RTCPeerConnection | null = null
  let negotiated = false
  let isCaller = false
  let attempt: ShareAttempt | null = null
  let remoteId: number | null = null
  let nextId = 0
  let statsTimer: ReturnType<typeof setTimeout> | null = null
  let statsSample: { timestamp: number; framesEncoded: number; bytesSent: number } | null = null
  let measuredFrameRate = 0
  let measuredBitrate = 0
  let hasMeasuredRate = false
  let adaptiveLevel = 0
  let congestionSamples = 0
  let healthySamples = 0
  let statsVersion = 0
  let senderParameterTask = Promise.resolve(true)
  let announcedShareId: number | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined

  function send(action: ShareSignal['action'], id: number, audio?: boolean): boolean {
    if (!action || channel?.readyState !== 'open') return false
    try {
      channel.send(JSON.stringify({ action, id, ...(typeof audio === 'boolean' ? { audio } : {}) }))
      return true
    } catch {
      return false
    }
  }

  function rememberPreference(key: string, value: string | number | boolean) {
    try { localStorage.setItem(key, String(value)) } catch {}
  }

  function setRemoteAudioVolume(value: number) {
    const safe = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1
    remoteAudioVolume.value = safe
    rememberPreference('call_screen_share_volume', safe)
  }

  function resetAdaptiveEncoding() {
    statsVersion++
    adaptiveLevel = 0
    congestionSamples = 0
    healthySamples = 0
    statsSample = null
    measuredFrameRate = 0
    measuredBitrate = 0
    hasMeasuredRate = false
  }

  async function setIncludeAudio(value: boolean) {
    error.value = ''
    includeAudio.value = value
    rememberPreference('call_screen_share_audio', value)
    const audio = attempt?.stream?.getAudioTracks()[0]
    if (phase.value === 'sharing' && audioTransceiver?.sender) {
      await audioTransceiver.sender.replaceTrack(value ? audio ?? null : null).catch(() => {})
      localHasAudio.value = value && !!audio
      if (attempt) send('audio', attempt.id, localHasAudio.value)
      if (value && !audio) error.value = '当前共享来源没有设备声音，请重新选择标签页或屏幕'
    }
  }

  async function setQuality(value: ScreenQuality) {
    quality.value = value
    rememberPreference('call_screen_share_quality', value)
    resetAdaptiveEncoding()
    await applyActiveSettings()
  }

  async function setFrameRate(value: ScreenFrameRate) {
    frameRate.value = value
    rememberPreference('call_screen_share_fps', value)
    resetAdaptiveEncoding()
    await applyActiveSettings()
  }

  function stop(notify = true) {
    clearTimeout(reconnectTimer)
    reconnectTimer = undefined
    const previous = attempt
    stopStatsMonitor()
    resetAdaptiveEncoding()
    if (!previous) return
    const wasRequested = phase.value === 'waiting' || phase.value === 'sharing'
    attempt = null
    phase.value = 'idle'
    localHasAudio.value = false
    actualSettings.value = ''
    clearTimeout(previous.timer)
    previous.stream?.getTracks().forEach(track => track.stop())
    if (previous.attaching) {
      void videoTransceiver?.sender.replaceTrack(null).catch(() => {})
      void audioTransceiver?.sender.replaceTrack(null).catch(() => {})
    }
    if (notify && wasRequested) send('end', previous.id)
  }

  function clearRemote() {
    remoteId = null
    remoteStream.value = null
    remoteAudioStream.value = null
    remoteHasAudio.value = false
    remoteAudioMuted.value = false
  }

  function updateReady() {
    ready.value = negotiated && channel?.readyState === 'open'
      && videoTransceiver?.currentDirection === 'sendrecv'
    announceLocalShare()
  }

  function videoConstraints() {
    const preset = QUALITY_PRESETS[quality.value]
    return {
      ...(preset.width ? { width: { ideal: preset.width } } : {}),
      ...(preset.height ? { height: { ideal: preset.height } } : {}),
      frameRate: { ideal: frameRate.value },
    }
  }

  function applyVideoHint(track: MediaStreamTrack) {
    if (!('contentHint' in track)) return
    track.contentHint = frameRate.value === 60 ? 'motion' : 'detail'
  }

  function applySenderParameters() {
    const sender = videoTransceiver?.sender
    if (!sender) return Promise.resolve(false)
    senderParameterTask = senderParameterTask.then(async () => {
      if (sender !== videoTransceiver?.sender || !sender.track) return false
      try {
        const { fps, bitrate, shortEdge } = encodingProfiles(quality.value, frameRate.value)[adaptiveLevel]!
        const { width, height } = sender.track.getSettings()
        const scale = shortEdge && width && height ? Math.max(1, Math.min(width, height) / shortEdge) : 1
        const parameters = sender.getParameters()
        if (!parameters.encodings?.length) return false
        for (const encoding of parameters.encodings) {
          encoding.maxBitrate = bitrate
          encoding.maxFramerate = fps
          encoding.scaleResolutionDownBy = scale
        }
        const adjustable = parameters as RTCRtpSendParameters & { degradationPreference?: string }
        adjustable.degradationPreference = 'maintain-resolution'
        try {
          await sender.setParameters(parameters)
          return true
        } catch {
          // 某些浏览器拒绝方向偏好，重读发送参数再更新编码设置。
          const retry = sender.getParameters()
          if (!retry.encodings?.length || sender !== videoTransceiver?.sender) return false
          for (const encoding of retry.encodings) {
            encoding.maxBitrate = bitrate
            encoding.maxFramerate = fps
            encoding.scaleResolutionDownBy = scale
          }
          await sender.setParameters(retry)
          return true
        }
      } catch {
        return false
      }
    })
    return senderParameterTask
  }

  async function applyActiveSettings() {
    const video = attempt?.stream?.getVideoTracks()[0]
    if (!video || video.readyState !== 'live') return
    const version = statsVersion
    error.value = ''
    try {
      const unsupported: string[] = []
      applyVideoHint(video)
      if (!(await video.applyConstraints(videoConstraints()).then(() => true).catch(() => false))) unsupported.push('采集参数')
      if (version !== statsVersion || attempt?.stream?.getVideoTracks()[0] !== video) return
      if (!(await applySenderParameters())) unsupported.push('编码参数')
      if (version !== statsVersion) return
      updateActualSettings()
      if (unsupported.length) {
        error.value = '浏览器未接受部分设置，已继续以实际可用画质共享'
      }
    } catch {
      if (version === statsVersion) error.value = '画质调整失败，当前共享继续播放'
    }
  }

  function updateActualSettings(outbound?: ScreenOutboundStats) {
    const settings = attempt?.stream?.getVideoTracks()[0]?.getSettings?.() ?? {}
    const width = Number(outbound?.frameWidth) || Number(settings.width) || 0
    const height = Number(outbound?.frameHeight) || Number(settings.height) || 0
    const fps = Number(outbound?.framesPerSecond) || measuredFrameRate
    const fpsLabel = fps > 0
      ? `${Math.round(fps)} FPS`
      : hasMeasuredRate ? '0 FPS' : `目标 ${frameRate.value} FPS`
    const bitrateLabel = measuredBitrate > 0 ? ` · ${(measuredBitrate / 1_000_000).toFixed(1)} Mbps` : ''
    const adaptiveLabel = adaptiveLevel > 0 ? ' · 自动画质' : ''
    actualSettings.value = width && height
      ? `${width}×${height} · ${fpsLabel}${bitrateLabel}${adaptiveLabel}`
      : `${fpsLabel}${bitrateLabel}${adaptiveLabel}`
  }

  async function sampleOutboundStats() {
    const sender = videoTransceiver?.sender
    const version = statsVersion
    if (!sender || phase.value !== 'sharing') return
    try {
      const report = await sender.getStats()
      const outbound = [...report.values()].find((item) => {
        const stats = item as ScreenOutboundStats & { type?: string; kind?: string; mediaType?: string }
        return stats.type === 'outbound-rtp' && (stats.kind === 'video' || stats.mediaType === 'video')
      }) as ScreenOutboundStats | undefined
      let icePair = selectedCallIcePair(report, outbound?.transportId)
      if (!icePair && peerConnection) {
        icePair = selectedCallIcePair(await peerConnection.getStats(), outbound?.transportId)
      }
      if (version !== statsVersion || sender !== videoTransceiver?.sender) return
      if (!outbound) return

      const timestamp = Number(outbound.timestamp) || performance.now()
      const framesEncoded = Number(outbound.framesEncoded) || 0
      const bytesSent = Number(outbound.bytesSent) || 0
      if (statsSample && timestamp > statsSample.timestamp
        && framesEncoded >= statsSample.framesEncoded && bytesSent >= statsSample.bytesSent) {
        const elapsed = timestamp - statsSample.timestamp
        const fps = (framesEncoded - statsSample.framesEncoded) * 1000 / (timestamp - statsSample.timestamp)
        if (Number.isFinite(fps)) {
          measuredFrameRate = Math.max(0, fps)
          hasMeasuredRate = true
        }
        measuredBitrate = Math.max(0, (bytesSent - statsSample.bytesSent) * 8000 / elapsed)
      }
      statsSample = { timestamp, framesEncoded, bytesSent }

      const remoteInbound = outbound.remoteId ? report.get(outbound.remoteId) : undefined
      const fractionLost = Math.max(0, Number(remoteInbound?.fractionLost) || 0)
      if (adaptEncoding(outbound.qualityLimitationReason, fractionLost, icePair?.availableOutgoingBitrate)) {
        await applySenderParameters()
      }
      if (version === statsVersion) updateActualSettings(outbound)
    } catch {
      if (version === statsVersion) updateActualSettings()
    }
  }

  function adaptEncoding(reason: string | undefined, fractionLost: number, available: number | undefined): boolean {
    const profiles = encodingProfiles(quality.value, frameRate.value)
    const current = profiles[adaptiveLevel]!
    const nextHigher = profiles[adaptiveLevel - 1]
    const lowFrameRate = hasMeasuredRate && measuredFrameRate < current.fps * 0.7
    const constrained = reason === 'bandwidth' && (lowFrameRate || (available != null && available < current.bitrate * 0.55))
    const congested = constrained || fractionLost >= 0.08 || (reason === 'cpu' && lowFrameRate)
    congestionSamples = congested ? congestionSamples + 1 : 0
    if (congestionSamples >= 3 && adaptiveLevel < profiles.length - 1) {
      adaptiveLevel++
      congestionSamples = healthySamples = 0
      return true
    }

    const hasHeadroom = available != null && nextHigher && available >= nextHigher.bitrate * 0.75
    const canProbe = reason !== 'bandwidth' && (available == null || available >= current.bitrate * 0.85)
    const recovering = nextHigher && !congested && reason !== 'cpu' && fractionLost < 0.03
      && (hasHeadroom || canProbe)
    healthySamples = recovering ? healthySamples + 1 : 0
    if (healthySamples < (hasHeadroom ? 8 : 16)) return false

    adaptiveLevel--
    congestionSamples = healthySamples = 0
    return true
  }

  function stopStatsMonitor() {
    statsVersion++
    if (statsTimer) {
      clearTimeout(statsTimer)
      statsTimer = null
    }
    statsSample = null
    measuredFrameRate = 0
    measuredBitrate = 0
    hasMeasuredRate = false
    congestionSamples = 0
    healthySamples = 0
  }

  function startStatsMonitor() {
    stopStatsMonitor()
    const current = attempt
    const sender = videoTransceiver?.sender
    const tick = async () => {
      if (phase.value !== 'sharing' || attempt !== current || videoTransceiver?.sender !== sender) return
      await sampleOutboundStats()
      if (phase.value === 'sharing' && attempt === current && videoTransceiver?.sender === sender) {
        statsTimer = setTimeout(tick, 1000)
      }
    }
    statsTimer = setTimeout(tick, 600)
  }

  async function beginSending(current: ShareAttempt) {
    clearTimeout(current.timer)
    const video = current.stream?.getVideoTracks()[0]
    const audio = current.stream?.getAudioTracks()[0]
    try {
      if (!video || video.readyState !== 'live' || !videoTransceiver?.sender) throw new Error('Capture ended')
      current.attaching = true
      if (attempt !== current) return
      await videoTransceiver.sender.replaceTrack(video)
      await applySenderParameters()
      const sendAudio = includeAudio.value ? audio ?? null : null
      if (audioTransceiver?.sender) await audioTransceiver.sender.replaceTrack(sendAudio)
      if (attempt !== current) return
      localHasAudio.value = !!sendAudio
      phase.value = 'sharing'
      updateActualSettings()
      startStatsMonitor()
      if (includeAudio.value && !audio) {
        error.value = '当前共享来源未提供设备声音，请在浏览器提示中选择标签页并开启共享声音'
      }
    } catch {
      if (attempt !== current) return
      stop()
      error.value = '共享媒体发送失败，请重试'
    }
  }

  function announceLocalShare() {
    if (!ready.value || phase.value !== 'sharing' || !attempt) return
    if (announcedShareId === attempt.id) return
    if (send('request', attempt.id, localHasAudio.value)) {
      announcedShareId = attempt.id
      clearTimeout(reconnectTimer)
      reconnectTimer = undefined
    }
  }

  async function restoreTracks() {
    const current = attempt
    const stream = current?.stream
    if (!current || !stream || phase.value !== 'sharing') return
    const video = stream.getVideoTracks()[0]
    const audio = stream.getAudioTracks()[0]
    const videoSender = videoTransceiver?.sender
    const audioSender = audioTransceiver?.sender
    if (!videoSender) return
    await videoSender.replaceTrack(video ?? null).catch(() => {})
    if (attempt !== current || videoTransceiver?.sender !== videoSender) return
    await applySenderParameters()
    if (attempt !== current || videoTransceiver?.sender !== videoSender) return
    const sendAudio = includeAudio.value ? audio ?? null : null
    if (audioSender) await audioSender.replaceTrack(sendAudio).catch(() => {})
    if (attempt !== current || videoTransceiver?.sender !== videoSender) return
    current.attaching = true
    localHasAudio.value = !!sendAudio
    startStatsMonitor()
  }

  function receive(data: unknown) {
    if (!ready.value || typeof data !== 'string' || data.length > 128) return
    let signal: ShareSignal
    try { signal = JSON.parse(data) } catch { return }
    if (!signal || typeof signal.id !== 'number' || !Number.isSafeInteger(signal.id) || signal.id <= 0) return
    const { action, id } = signal
    if (action === 'request') {
      if (remoteId !== null || phase.value === 'sharing' || (isCaller && phase.value === 'waiting')) {
        send('busy', id)
        return
      }
      const track = videoTransceiver?.receiver.track
      if (!track || track.readyState !== 'live' || !send('grant', id)) return
      const keepRemoteAudioMuted = remoteAudioMuted.value
      stop()
      clearRemote()
      remoteAudioMuted.value = keepRemoteAudioMuted
      error.value = ''
      remoteId = id
      remoteStream.value = new MediaStream([track])
      const audioTrack = audioTransceiver?.receiver.track
      if (signal.audio && audioTrack) {
        remoteAudioStream.value = new MediaStream([audioTrack])
        remoteHasAudio.value = true
      } else {
        remoteAudioStream.value = null
        remoteHasAudio.value = false
      }
    } else if (action === 'end' && remoteId === id) {
      clearRemote()
    } else if (action === 'audio' && remoteId === id) {
      remoteHasAudio.value = !!signal.audio && !!audioTransceiver?.receiver.track
      remoteAudioStream.value = remoteHasAudio.value && audioTransceiver
        ? new MediaStream([audioTransceiver.receiver.track])
        : null
    } else if (attempt?.id === id && phase.value === 'waiting') {
      if (action === 'grant' && !attempt.attaching) void beginSending(attempt)
      if (action === 'busy') {
        stop(false)
        error.value = '对方正在共享屏幕'
      }
    }
  }

  function bindChannel(next: RTCDataChannel) {
    if (next.label !== CHANNEL_LABEL || channel) return
    channel = next
    announcedShareId = null
    next.onmessage = event => receive(event.data)
    next.onopen = updateReady
    next.onclose = () => {
      if (channel !== next) return
      const active = !!attempt || remoteId !== null
      channel = null
      announcedShareId = null
      if (phase.value === 'sharing' && attempt) {
        // 对端刷新时数据通道可能先于 WebSocket 恢复通知断开。
        stopStatsMonitor()
        void videoTransceiver?.sender.replaceTrack(null).catch(() => {})
        void audioTransceiver?.sender.replaceTrack(null).catch(() => {})
        clearTimeout(reconnectTimer)
        reconnectTimer = setTimeout(() => {
          stop(false)
          error.value = '屏幕共享连接已断开'
        }, SHARE_RECONNECT_TIMEOUT_MS)
      } else {
        stop(false)
        if (active) error.value = '屏幕共享连接已断开'
      }
      clearRemote()
      updateReady()
    }
    updateReady()
  }

  function addToOffer(conn: RTCPeerConnection) {
    isCaller = true
    peerConnection = conn
    if (typeof conn.addTransceiver !== 'function' || typeof conn.createDataChannel !== 'function') return
    try {
      videoTransceiver = conn.addTransceiver('video', { direction: 'sendrecv' })
      audioTransceiver = conn.addTransceiver('audio', { direction: 'sendrecv' })
      bindChannel(conn.createDataChannel(CHANNEL_LABEL))
    } catch {
      videoTransceiver = null
      audioTransceiver = null
    }
  }

  function acceptOffer(conn: RTCPeerConnection, videoMid: unknown, audioMid: unknown) {
    if (typeof conn.getTransceivers !== 'function') return
    peerConnection = conn
    const transceivers = conn.getTransceivers()
    const incomingVideo = typeof videoMid === 'string'
      ? transceivers.find(item => item.mid === videoMid && item.receiver.track.kind === 'video')
      : undefined
    const incomingAudio = typeof audioMid === 'string'
      ? transceivers.find(item => item.mid === audioMid && item.receiver.track.kind === 'audio')
      : undefined
    if (!incomingVideo) return
    try {
      incomingVideo.direction = 'sendrecv'
      videoTransceiver = incomingVideo
      if (incomingAudio) {
        incomingAudio.direction = 'sendrecv'
        audioTransceiver = incomingAudio
      }
    } catch { /* 语音通话仍可继续。 */ }
  }

  function completeNegotiation(videoMid: unknown, audioMid: unknown) {
    negotiated = !!videoTransceiver && typeof videoMid === 'string' && videoMid === videoTransceiver.mid
      && (!audioTransceiver || (typeof audioMid === 'string' && audioMid === audioTransceiver.mid))
    updateReady()
  }

  function handleTrack(event: RTCTrackEvent): boolean {
    const mid = event.transceiver?.mid
    if (videoTransceiver && mid === videoTransceiver.mid && event.track.kind === 'video') {
      return true
    }
    if (audioTransceiver && mid === audioTransceiver.mid && event.track.kind === 'audio') {
      return true
    }
    return false
  }

  function toggleRemoteAudio() {
    remoteAudioMuted.value = !remoteAudioMuted.value
  }

  async function start() {
    if (!supported.value || !ready.value || attempt || remoteId !== null) return false
    error.value = ''
    const current: ShareAttempt = { id: ++nextId }
    attempt = current
    phase.value = 'choosing'
    resetAdaptiveEncoding()
    try {
      const options = {
        video: videoConstraints(),
        audio: includeAudio.value
          ? { suppressLocalAudioPlayback: false, restrictOwnAudio: true }
          : false,
        systemAudio: 'include',
        selfBrowserSurface: 'exclude',
        surfaceSwitching: 'include',
      }
      const stream = await navigator.mediaDevices.getDisplayMedia(options as DisplayMediaStreamOptions)
      if (attempt !== current) {
        stream.getTracks().forEach(track => track.stop())
        return false
      }
      current.stream = stream
      const track = stream.getVideoTracks()[0]
      if (!track || track.readyState !== 'live') throw new Error('No live screen track')
      applyVideoHint(track)
      track.addEventListener('ended', () => { if (attempt === current) stop() }, { once: true })
      const hasAudio = !!stream.getAudioTracks()[0]
      if (!send('request', current.id, hasAudio)) throw new Error('Share channel unavailable')
      phase.value = 'waiting'
      current.timer = setTimeout(() => {
        if (attempt !== current || phase.value !== 'waiting') return
        stop()
        error.value = '共享连接超时，请重试'
      }, GRANT_TIMEOUT_MS)
      return true
    } catch (failure) {
      if (attempt !== current) return false
      stop()
      const name = failure instanceof DOMException ? failure.name : ''
      error.value = name === 'NotAllowedError' ? '未授权屏幕共享，可重新选择'
        : name === 'NotReadableError' ? '无法读取屏幕，请检查系统的屏幕共享权限'
          : name === 'NotSupportedError' ? '当前浏览器无法发起屏幕共享'
            : '未能开始屏幕共享，请重试'
      return false
    }
  }

  function closeChannel() {
    if (!channel) return
    channel.onopen = channel.onmessage = channel.onclose = null
    channel.close()
    channel = null
    announcedShareId = null
  }

  function resetForReconnect() {
    const keepRemoteAudioMuted = remoteAudioMuted.value
    if (phase.value !== 'sharing' || !attempt) {
      reset()
      remoteAudioMuted.value = keepRemoteAudioMuted
      return
    }
    stopStatsMonitor()
    resetAdaptiveEncoding()
    closeChannel()
    clearRemote()
    remoteAudioMuted.value = keepRemoteAudioMuted
    videoTransceiver = null
    audioTransceiver = null
    peerConnection = null
    negotiated = false
    ready.value = false
    actualSettings.value = ''
    error.value = ''
    attempt.attaching = true
  }

  function reset() {
    stop(false)
    clearRemote()
    closeChannel()
    videoTransceiver = null
    audioTransceiver = null
    peerConnection = null
    negotiated = false
    isCaller = false
    ready.value = false
    error.value = ''
  }

  return {
    supported, ready, phase, remoteStream, remoteAudioStream, remoteHasAudio, remoteAudioMuted, remoteAudioVolume,
    includeAudio, quality, frameRate, actualSettings, localHasAudio, error,
    start, stop, reset, resetForReconnect, restoreTracks,
    setIncludeAudio, setQuality, setFrameRate, setRemoteAudioVolume, toggleRemoteAudio,
    addToOffer, acceptOffer, bindChannel, completeNegotiation, handleTrack,
    getMids: () => ({ video: videoTransceiver?.mid ?? undefined, audio: audioTransceiver?.mid ?? undefined }),
  }
}
