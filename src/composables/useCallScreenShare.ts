import { computed, ref, shallowRef } from 'vue'
import { selectedCallIcePair } from '@/utils/callIce'
import { ScreenShareAdaptation, screenEncodingProfiles } from '@/utils/screenShareEncoding'
import type { ScreenEncodingProfile, ScreenFrameRate, ScreenQuality } from '@/utils/screenShareEncoding'

export type { ScreenFrameRate, ScreenQuality } from '@/utils/screenShareEncoding'

const CHANNEL_LABEL = 'screen-share-v2'
const GRANT_TIMEOUT_MS = 6000
const SHARE_RECONNECT_TIMEOUT_MS = 35000

interface ShareAttempt {
  id: number
  stream?: MediaStream
  sourceSize?: Pick<MediaTrackSettings, 'width' | 'height'>
  timer?: ReturnType<typeof setTimeout>
  attaching?: boolean
}

interface ShareSignal {
  action?: 'request' | 'grant' | 'busy' | 'audio' | 'end'
  id?: number
  audio?: boolean
}

type ScreenOutboundStats = RTCOutboundRtpStreamStats & { mediaType?: string }

function counterDelta(current: number | undefined, previous: number | undefined) {
  return current != null && previous != null && current >= previous ? current - previous : undefined
}

function updateVideoEncodings(params: RTCRtpSendParameters, profile: ScreenEncodingProfile) {
  for (const encoding of params.encodings) {
    encoding.maxBitrate = profile.bitrate
    encoding.maxFramerate = profile.fps
    encoding.scaleResolutionDownBy = profile.scale
  }
}

function captureSize(track: MediaStreamTrack, initial: ShareAttempt['sourceSize']) {
  const capabilities = track.getCapabilities?.()
  const { width, height } = track.getSettings()
  // getSettings() 可能已经反映了编码器临时缩小后的尺寸。
  return {
    width: capabilities?.width?.max || initial?.width || width,
    height: capabilities?.height?.max || initial?.height || height,
  }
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
  const quality = ref(loadPreference<ScreenQuality>('call_screen_share_quality', 'source', ['720p', '1080p', 'source']))
  const frameRate = ref(loadPreference<ScreenFrameRate>('call_screen_share_fps', 60, [15, 30, 60]))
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
  let statsMonitor: { timer?: ReturnType<typeof setTimeout> } | null = null
  let statsSample: ScreenOutboundStats | undefined
  let measuredFrameRate: number | undefined
  let measuredBitrate = 0
  let adaptation = new ScreenShareAdaptation()
  let statsVersion = 0
  let remoteLossSample: { timestamp: number; readAt: number; value: number } | undefined
  const videoSettingsTasks = new WeakMap<RTCRtpSender, Promise<boolean>>()
  const appliedSettings = new WeakMap<RTCRtpSender, { track: MediaStreamTrack; key: string; accepted: boolean }>()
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

  function resetMeasurements() {
    statsVersion++
    statsSample = remoteLossSample = undefined
    measuredFrameRate = undefined
    measuredBitrate = 0
    adaptation.resetEvidence()
  }

  function resetAdaptiveEncoding() {
    adaptation = new ScreenShareAdaptation()
    resetMeasurements()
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
    await applyActiveSettings(false)
  }

  async function setFrameRate(value: ScreenFrameRate) {
    frameRate.value = value
    rememberPreference('call_screen_share_fps', value)
    resetAdaptiveEncoding()
    await applyActiveSettings(true)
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
    return {
      resizeMode: { ideal: 'none' },
      frameRate: { ideal: frameRate.value, max: frameRate.value },
    }
  }

  function applyVideoHint(track: MediaStreamTrack) {
    if (!('contentHint' in track)) return
    track.contentHint = frameRate.value === 60 ? 'motion' : 'detail'
  }

  function applySenderParameters(updateCapture = false) {
    const current = attempt
    const track = current?.stream?.getVideoTracks()[0]
    const sender = videoTransceiver?.sender
    if (!track || !sender) return Promise.resolve(false)
    const version = statsVersion
    const isCurrent = () => attempt === current && videoTransceiver?.sender === sender
      && statsVersion === version && track.readyState === 'live'

    const task = (videoSettingsTasks.get(sender) ?? Promise.resolve(true)).then(async () => {
      if (!isCurrent()) return false
      let captureAccepted = true
      try {
        if (updateCapture) {
          applyVideoHint(track)
          captureAccepted = await track.applyConstraints(videoConstraints()).then(() => true, () => false)
        }
        if (!isCurrent() || sender.track !== track) return false
        const profiles = screenEncodingProfiles(captureSize(track, current?.sourceSize), quality.value, frameRate.value)
        const profile = profiles[Math.min(adaptation.level, profiles.length - 1)]!
        const key = `${profile.fps}:${profile.scale}:${profile.bitrate}`
        const previous = appliedSettings.get(sender)
        if (previous?.track === track && previous.key === key && !updateCapture) return previous.accepted && captureAccepted

        const parameters = sender.getParameters()
        if (!parameters.encodings?.length) return false
        // 已开始的参数更新可能在用户切回旧设置后才结束，不能复用更新前的缓存。
        appliedSettings.delete(sender)
        updateVideoEncodings(parameters, profile)
        const adjustable = parameters as RTCRtpSendParameters & { degradationPreference?: string }
        // 尺寸由共享档位控制，避免浏览器先悄悄缩小原画再被另一轮降档叠加。
        adjustable.degradationPreference = 'maintain-resolution'
        try {
          await sender.setParameters(parameters)
        } catch {
          if (!isCurrent() || sender.track !== track) return false
          // 部分浏览器不接受降级偏好。使用新快照保留帧率、尺寸和码率控制。
          const retry = sender.getParameters()
          if (!retry.encodings?.length) return false
          updateVideoEncodings(retry, profile)
          if ('degradationPreference' in retry) delete retry.degradationPreference
          try {
            await sender.setParameters(retry)
          } catch {
            if (isCurrent()) appliedSettings.set(sender, { track, key, accepted: false })
            return false
          }
        }
        if (isCurrent()) appliedSettings.set(sender, { track, key, accepted: true })
        return captureAccepted
      } catch {
        return false
      }
    })
    videoSettingsTasks.set(sender, task)
    return task
  }

  async function applyActiveSettings(updateCapture: boolean) {
    const video = attempt?.stream?.getVideoTracks()[0]
    if (!video || video.readyState !== 'live') return
    const version = statsVersion
    error.value = ''
    const accepted = await applySenderParameters(updateCapture)
    if (version !== statsVersion || attempt?.stream?.getVideoTracks()[0] !== video) return
    updateActualSettings()
    if (!accepted) error.value = '浏览器未接受部分设置，已继续以实际可用画质共享'
  }

  function updateActualSettings(outbound?: ScreenOutboundStats) {
    const width = outbound?.frameWidth
    const height = outbound?.frameHeight
    const fps = measuredFrameRate ?? outbound?.framesPerSecond
    const fpsLabel = fps == null ? `目标 ${frameRate.value} FPS` : `${Math.round(fps)} FPS`
    const bitrateLabel = measuredBitrate > 0 ? ` · ${(measuredBitrate / 1_000_000).toFixed(1)} Mbps` : ''
    const adaptiveLabel = adaptation.level > 0 ? ' · 自动画质' : ''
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
      const outbound = [...report.values()].find(stat => stat.type === 'outbound-rtp'
        && (stat.kind === 'video' || stat.mediaType === 'video')) as ScreenOutboundStats | undefined
      if (!outbound) return
      let icePair = selectedCallIcePair(report, outbound.transportId)
      if (!icePair && peerConnection) {
        const peerStats = await peerConnection.getStats().catch(() => null)
        if (peerStats) icePair = selectedCallIcePair(peerStats, outbound.transportId)
      }
      const track = sender.track
      if (version !== statsVersion || sender !== videoTransceiver?.sender || !track) return

      const previous = statsSample
      statsSample = outbound
      const elapsed = previous ? outbound.timestamp - previous.timestamp : 0
      if (previous?.id === outbound.id && elapsed >= 400 && elapsed <= 3500 && !track.muted) {
        const frames = counterDelta(outbound.framesSent ?? outbound.framesEncoded, previous.framesSent ?? previous.framesEncoded)
        const bytes = counterDelta(outbound.bytesSent, previous.bytesSent)
        const packets = counterDelta(outbound.packetsSent, previous.packetsSent)
        const sendDelay = counterDelta(outbound.totalPacketSendDelay, previous.totalPacketSendDelay)
        measuredFrameRate = frames == null ? outbound.framesPerSecond : frames * 1000 / elapsed
        measuredBitrate = bytes == null ? 0 : bytes * 8000 / elapsed

        const remoteInbound = outbound.remoteId ? report.get(outbound.remoteId) : undefined
        const now = performance.now()
        // RTCP 稀疏更新，旧的丢包率不能持续触发降档。
        if (typeof remoteInbound?.fractionLost === 'number' && typeof remoteInbound.timestamp === 'number'
          && remoteInbound.timestamp !== remoteLossSample?.timestamp) {
          remoteLossSample = { timestamp: remoteInbound.timestamp, readAt: now, value: remoteInbound.fractionLost }
        }
        const source = outbound.mediaSourceId ? report.get(outbound.mediaSourceId) : undefined
        const available = icePair?.availableOutgoingBitrate
        const profiles = screenEncodingProfiles(captureSize(track, attempt?.sourceSize), quality.value, frameRate.value)
        adaptation.observe(profiles, {
          timestamp: now,
          frameRate: measuredFrameRate,
          sourceFrameRate: source?.framesPerSecond,
          framePixels: outbound.frameWidth && outbound.frameHeight ? outbound.frameWidth * outbound.frameHeight : undefined,
          sentBitrate: measuredBitrate,
          availableBitrate: available != null && available > 0 ? available : undefined,
          packetDelayMs: packets && sendDelay != null ? sendDelay * 1000 / packets : undefined,
          fractionLost: remoteLossSample && now - remoteLossSample.readAt < 3500 ? remoteLossSample.value : undefined,
          reason: outbound.qualityLimitationReason,
        })
      } else {
        adaptation.resetEvidence()
        measuredFrameRate = outbound.framesPerSecond
        measuredBitrate = 0
      }
      // 捕获源尺寸会变化，按新尺寸重算上限。参数没有变化时会直接复用。
      await applySenderParameters()
      if (version === statsVersion) updateActualSettings(outbound)
    } catch {
      if (version === statsVersion) updateActualSettings()
    }
  }

  function stopStatsMonitor() {
    if (!statsMonitor) return
    clearTimeout(statsMonitor.timer)
    statsMonitor = null
    resetMeasurements()
  }

  function startStatsMonitor() {
    stopStatsMonitor()
    const monitor: { timer?: ReturnType<typeof setTimeout> } = {}
    statsMonitor = monitor
    const tick = async () => {
      if (statsMonitor !== monitor || phase.value !== 'sharing') return
      await sampleOutboundStats()
      if (statsMonitor === monitor) monitor.timer = setTimeout(tick, 1000)
    }
    monitor.timer = setTimeout(tick, 600)
  }

  async function beginSending(current: ShareAttempt) {
    clearTimeout(current.timer)
    const video = current.stream?.getVideoTracks()[0]
    const audio = current.stream?.getAudioTracks()[0]
    const videoSender = videoTransceiver?.sender
    const audioSender = audioTransceiver?.sender
    const isCurrent = () => attempt === current && videoTransceiver?.sender === videoSender
    try {
      if (!video || video.readyState !== 'live' || !videoSender) throw new Error('Capture ended')
      current.attaching = true
      if (!isCurrent()) return
      await videoSender.replaceTrack(video)
      if (!isCurrent()) return
      await applySenderParameters()
      if (!isCurrent()) return
      const sendAudio = includeAudio.value ? audio ?? null : null
      if (audioSender) await audioSender.replaceTrack(sendAudio)
      if (!isCurrent()) return
      localHasAudio.value = !!sendAudio
      phase.value = 'sharing'
      updateActualSettings()
      startStatsMonitor()
      if (includeAudio.value && !audio) {
        error.value = '当前共享来源未提供设备声音，请在浏览器提示中选择标签页并开启共享声音'
      }
    } catch {
      if (!isCurrent()) return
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
      current.sourceSize = captureSize(track, undefined)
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
