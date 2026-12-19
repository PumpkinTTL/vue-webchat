import { computed, ref, shallowRef } from 'vue'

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
}

const QUALITY_PRESETS: Record<ScreenQuality, { width?: number; height?: number; bitrate: number }> = {
  '720p': { width: 1280, height: 720, bitrate: 3_000_000 },
  '1080p': { width: 1920, height: 1080, bitrate: 6_000_000 },
  source: { bitrate: 10_000_000 },
}
const MIN_ADAPTIVE_BITRATE = 550_000
const ADAPTIVE_MAX_FACTOR: Record<ScreenQuality, number> = {
  '720p': 2,
  '1080p': 3,
  source: 3,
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

export function useCallScreenShare() {
  const supported = computed(() => window.isSecureContext && typeof navigator.mediaDevices?.getDisplayMedia === 'function')
  const ready = ref(false)
  const phase = ref<'idle' | 'choosing' | 'waiting' | 'sharing'>('idle')
  const remoteStream = shallowRef<MediaStream | null>(null)
  const remoteAudioStream = shallowRef<MediaStream | null>(null)
  const remoteHasAudio = ref(false)
  const remoteAudioMuted = ref(false)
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
  let adaptiveDownscale = 1
  let adaptiveBitrate = QUALITY_PRESETS[quality.value].bitrate
  let healthySamples = 0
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

  function resetAdaptiveEncoding() {
    adaptiveDownscale = 1
    adaptiveBitrate = QUALITY_PRESETS[quality.value].bitrate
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
    // 30/60 FPS 明确以流畅为目标；弱网通过降分辨率和码率保帧率。
    track.contentHint = frameRate.value >= 30 ? 'motion' : 'detail'
  }

  async function applySenderParameters() {
    const sender = videoTransceiver?.sender
    if (!sender) return false
    try {
      const parameters = sender.getParameters()
      if (!parameters.encodings?.length) return false
      const presetBitrate = QUALITY_PRESETS[quality.value].bitrate
      const maxBitrate = Math.max(MIN_ADAPTIVE_BITRATE, Math.min(presetBitrate, adaptiveBitrate))
      for (const encoding of parameters.encodings) {
        encoding.maxBitrate = maxBitrate
        encoding.maxFramerate = frameRate.value
        encoding.scaleResolutionDownBy = Math.max(1, adaptiveDownscale)
      }
      const adjustable = parameters as RTCRtpSendParameters & { degradationPreference?: string }
      adjustable.degradationPreference = 'maintain-framerate'
      try {
        await sender.setParameters(parameters)
        return true
      } catch {
        // 部分 Safari 版本只支持编码参数，不接受旧版 degradationPreference。
        delete adjustable.degradationPreference
        await sender.setParameters(parameters)
        return true
      }
    } catch {
      return false
    }
  }

  async function applyActiveSettings() {
    const video = attempt?.stream?.getVideoTracks()[0]
    if (!video || video.readyState !== 'live') return
    error.value = ''
    try {
      const unsupported: string[] = []
      applyVideoHint(video)
      if (!(await video.applyConstraints(videoConstraints()).then(() => true).catch(() => false))) unsupported.push('采集参数')
      if (!(await applySenderParameters())) unsupported.push('编码参数')
      updateActualSettings()
      void sampleOutboundStats()
      if (unsupported.length) {
        error.value = '浏览器未接受部分设置，已继续以实际可用画质共享'
      }
    } catch {
      error.value = '画质调整失败，当前共享继续播放'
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
    const adaptiveLabel = adaptiveDownscale > 1.05 ? ' · 自适应' : ''
    actualSettings.value = width && height
      ? `${width}×${height} · ${fpsLabel}${bitrateLabel}${adaptiveLabel}`
      : `${fpsLabel}${bitrateLabel}${adaptiveLabel}`
  }

  async function sampleOutboundStats() {
    const sender = videoTransceiver?.sender
    if (!sender || phase.value !== 'sharing') return
    try {
      const senderReport = await sender.getStats()
      const peerReport = peerConnection ? await peerConnection.getStats().catch(() => null) : null
      const senderStats = [...senderReport.values()]
      const peerStats = peerReport ? [...peerReport.values()] : []
      // 连接级报告中的 selected candidate-pair 才是当前出口带宽依据，优先于 sender 的缓存统计。
      const allStats = [...peerStats, ...senderStats]
      const outbound = senderStats.find((item) => {
        const stats = item as ScreenOutboundStats & { type?: string; kind?: string; mediaType?: string }
        return stats.type === 'outbound-rtp' && (stats.kind === 'video' || stats.mediaType === 'video')
      }) as (ScreenOutboundStats & { kind?: string; mediaType?: string }) | undefined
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

      const remoteInbound = allStats.find((item) => {
        const stats = item as { type?: string; kind?: string; mediaType?: string }
        return stats.type === 'remote-inbound-rtp'
          && (stats.kind === 'video' || stats.mediaType === 'video')
      }) as { fractionLost?: number; roundTripTime?: number } | undefined
      const pairs = allStats.filter((item) => (item as { type?: string }).type === 'candidate-pair')
        .map((item) => item as {
          selected?: boolean
          nominated?: boolean
          state?: string
          availableOutgoingBitrate?: number
          remoteCandidateId?: string
        })
      const selectedPair = pairs.find((pair) => pair.selected && pair.state === 'succeeded')
        || pairs.find((pair) => pair.nominated && pair.state === 'succeeded')
        || pairs.find((pair) => pair.state === 'succeeded')
        || pairs[0]
      const availableBitrate = Number(selectedPair?.availableOutgoingBitrate) || 0
      const fractionLost = Math.max(0, Number(remoteInbound?.fractionLost) || 0)
      if (adaptEncoding(availableBitrate, fractionLost)) {
        await applySenderParameters()
      }
      updateActualSettings(outbound)
    } catch {
      updateActualSettings()
    }
  }

  function adaptEncoding(availableBitrate: number, fractionLost: number): boolean {
    const preset = QUALITY_PRESETS[quality.value]
    const maxFactor = ADAPTIVE_MAX_FACTOR[quality.value]
    const targetFrameRate = frameRate.value
    const lowFrameRate = hasMeasuredRate && measuredFrameRate < targetFrameRate * 0.72
    const constrained = lowFrameRate || fractionLost >= 0.08
    let targetFactor = adaptiveDownscale
    let targetBitrate = adaptiveBitrate

    const feasibleBudget = Number.isFinite(availableBitrate) && availableBitrate > 0
      ? Math.max(350_000, Math.min(preset.bitrate, availableBitrate * 0.82 - 160_000))
      : 0
    const budgetFactor = feasibleBudget > 0
      ? Math.max(1, Math.min(maxFactor, 1 / Math.sqrt(Math.max(0.12, feasibleBudget / preset.bitrate))))
      : 1

    if (constrained) {
      healthySamples = 0
      // 先削减码率并逐级降低发送分辨率，明确保持用户选择的帧率。
      const step = lowFrameRate && hasMeasuredRate && measuredFrameRate < targetFrameRate * 0.5 ? 0.35 : 0.18
      const stepFactor = Math.min(maxFactor, adaptiveDownscale + step)
      targetFactor = Math.min(maxFactor, Math.max(stepFactor, budgetFactor))
      targetBitrate = feasibleBudget > 0
        ? feasibleBudget
        : Math.max(MIN_ADAPTIVE_BITRATE, preset.bitrate / (targetFactor * targetFactor))
    } else {
      const healthyFrameRate = hasMeasuredRate && measuredFrameRate >= targetFrameRate * 0.86
      if (healthyFrameRate && fractionLost < 0.02) healthySamples++
      else healthySamples = 0
      if (healthySamples >= 5 && adaptiveDownscale > 1) {
        const candidate = Math.max(1, adaptiveDownscale - 0.15)
        targetFactor = Math.max(candidate, budgetFactor)
        targetBitrate = feasibleBudget > 0
          ? feasibleBudget
          : Math.min(preset.bitrate, preset.bitrate / (targetFactor * targetFactor))
        healthySamples = 0
      }
    }

    targetBitrate = Math.max(MIN_ADAPTIVE_BITRATE, Math.min(preset.bitrate, targetBitrate))
    const changed = Math.abs(targetFactor - adaptiveDownscale) > 0.04
      || Math.abs(targetBitrate - adaptiveBitrate) > preset.bitrate * 0.08
    if (!changed) return false
    adaptiveDownscale = targetFactor
    adaptiveBitrate = targetBitrate
    return true
  }

  function stopStatsMonitor() {
    if (statsTimer) {
      clearTimeout(statsTimer)
      statsTimer = null
    }
    statsSample = null
    measuredFrameRate = 0
    measuredBitrate = 0
    hasMeasuredRate = false
    healthySamples = 0
  }

  function startStatsMonitor() {
    stopStatsMonitor()
    const tick = async () => {
      if (phase.value !== 'sharing') return
      await sampleOutboundStats()
      if (phase.value === 'sharing') statsTimer = setTimeout(tick, 1000)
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
    supported, ready, phase, remoteStream, remoteAudioStream, remoteHasAudio, remoteAudioMuted,
    includeAudio, quality, frameRate, actualSettings, localHasAudio, error,
    start, stop, reset, resetForReconnect, restoreTracks,
    setIncludeAudio, setQuality, setFrameRate, toggleRemoteAudio,
    addToOffer, acceptOffer, bindChannel, completeNegotiation, handleTrack,
    getMids: () => ({ video: videoTransceiver?.mid ?? undefined, audio: audioTransceiver?.mid ?? undefined }),
  }
}
