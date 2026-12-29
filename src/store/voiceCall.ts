import { defineStore } from 'pinia'
import { ref, computed, watch } from 'vue'
import { useWebSocketStore } from '@/store/websocket'
import { useCallScreenShare } from '@/composables/useCallScreenShare'
import { connectSidetone, type SidetoneTone } from '@/audio/vocalMonitor'
import { CallIceTrace, describeCallIce, loadCallIceServers } from '@/utils/callIce'
import { collectMicDiagnostic, reportMicDiagnostic } from '@/utils/micDiagnostics'
import { createLiveMediaPlayback, supportsLosslessMediaPlayback } from '@/utils/liveMediaPlayback'
import type { LiveMediaPlayback } from '@/utils/liveMediaPlayback'
import {
  audioSessionType,
  isIOSDevice,
  requestMicStream,
  restoreAudioSession,
  isAudioSessionInterrupted,
  observeAudioInterruption,
  resumeAudioContext,
} from '@/utils/audioSession'

/**
 * 语音通话状态机
 * idle        空闲
 * calling     呼叫中（主叫，等待对方接听）
 * ringing     响铃中（被叫，等待自己接听）
 * connecting  已接听，正在建立音视频通道
 * active      通话中
 */
export type CallState = 'idle' | 'calling' | 'ringing' | 'connecting' | 'recovering' | 'active'
export type CaptureProcessingKey = 'noiseSuppression' | 'echoCancellation' | 'autoGainControl'
export type CaptureProcessingMode = 'default' | 'on' | 'off'
export type { SidetoneTone }
type SidetoneGraph = ReturnType<typeof connectSidetone>
export interface CallAudioInputDevice {
  deviceId: string
  label: string
}
interface VoiceSignalPayload {
  type: 'offer' | 'answer' | 'candidate'
  sdp?: RTCSessionDescriptionInit
  candidate?: RTCIceCandidateInit
  screenVideoMid?: string
  screenAudioMid?: string
  resume_generation?: number
}

interface MicRequest {
  promise: Promise<MediaStream>
  callGeneration: number
}

const CAPTURE_PROCESSING_KEYS: CaptureProcessingKey[] = ['noiseSuppression', 'echoCancellation', 'autoGainControl']
const CALL_SNAPSHOT_KEY = 'chat_active_call_snapshot'
const INPUT_DEVICE_STORAGE_KEY = 'call_input_device_id'
const HEADSET_DEVICE_RE = /headphone|headset|earphone|airpods|earbuds|bluetooth|耳机|耳麦|蓝牙/i

function readInputDevicePreference(): string {
  try {
    return (localStorage.getItem(INPUT_DEVICE_STORAGE_KEY) || '').trim()
  } catch {
    return ''
  }
}

export interface CallSnapshot {
  version: 1
  roomId: number
  callId: string
  peerUserId: number
  peerNickname: string
  peerAvatar: string
  startedAt: number | null
  muted: boolean
  speakerMuted: boolean
  participantId: string
}

function createCallParticipantId(): string {
  if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}


export function getCallSnapshot(): CallSnapshot | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(CALL_SNAPSHOT_KEY) || 'null')
    if (!value || value.version !== 1 || !value.callId || !value.roomId || !value.peerUserId) return null
    const startedAt = value.startedAt == null ? null : Number(value.startedAt)
    return {
      version: 1,
      roomId: Number(value.roomId),
      callId: String(value.callId),
      peerUserId: Number(value.peerUserId),
      peerNickname: String(value.peerNickname || '对方'),
      peerAvatar: String(value.peerAvatar || ''),
      startedAt: Number.isFinite(startedAt) ? startedAt : null,
      muted: value.muted === true,
      speakerMuted: value.speakerMuted === true,
      participantId: String(value.participantId || ''),
    }
  } catch {
    return null
  }
}

const defaultCaptureModes = (): Record<CaptureProcessingKey, CaptureProcessingMode> => ({
  noiseSuppression: 'default', echoCancellation: 'default', autoGainControl: 'default',
})

/** 对方来电超时（服务端也会在 30s 后取消，这里做本地兜底） */
const RING_TIMEOUT_MS = 35000
const CONNECT_TIMEOUT_MS = 20000
/** 移动端切后台后 WebSocket/媒体链路可能短暂挂起，给恢复留出足够窗口。 */
const RECOVERY_TIMEOUT_MS = 35000
/** 协商完成后，一侧候选长时间为空时触发一次 ICE 重启。 */
const ICE_RECOVERY_DELAY_MS = 4500

/** 秒 → mm:ss */
function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}


export const useVoiceCallStore = defineStore('voiceCall', () => {
  const screenShare = useCallScreenShare()
  const state = ref<CallState>('idle')
  const peerUserId = ref<number | null>(null)
  const peerNickname = ref<string>('')
  const peerAvatar = ref('')
  const callId = ref('')
  const startedAt = ref<number | null>(null)

  /** 麦克风静音 */
  const muted = ref(false)
  /** 扬声器静音（把远端音量调 0） */
  const speakerMuted = ref(false)
  /** 耳返（监听自己的麦克风，建议戴耳机使用，外放会啸叫） */
  const sidetone = ref(false)
  /** 耳返音量（0~1，默认 0.35，避免首次打开时突然大声） */
  const sidetoneVolume = ref(0.35)
  const sidetoneTone = ref<SidetoneTone>('studio')
  const sidetoneSpace = ref(0.35)
  /** 当前使用的输出设备名（用于 UI 提示） */
  const outputLabel = ref<string>('')
  /** 当前使用的麦克风设备名 */
  const inputLabel = ref<string>('')
  const inputDevices = ref<CallAudioInputDevice[]>([])
  const selectedInputDeviceId = ref<string>(readInputDevicePreference())
  const inputBusy = ref(false)
  const errorMessage = ref<string>('')
  let errorNoticeTimer: ReturnType<typeof setTimeout> | null = null
  let errorNoticeSeq = 0

  function cancelErrorNotice() {
    if (errorNoticeTimer) {
      clearTimeout(errorNoticeTimer)
      errorNoticeTimer = null
    }
    errorNoticeSeq++
  }

  /** duration=0 表示持续提示到下一次状态变化 */
  function showErrorNotice(text: string, duration = 6000) {
    cancelErrorNotice()
    errorMessage.value = text
    if (duration <= 0) return
    const seq = errorNoticeSeq
    errorNoticeTimer = setTimeout(() => {
      if (seq !== errorNoticeSeq) return
      errorNoticeTimer = null
      if (state.value === 'idle') errorMessage.value = ''
    }, duration)
  }
  /** 远端增益倍数（1.0 = 原始，最高 5.0） */
  const remoteGainValue = ref(1)
  const voiceEnhancement = ref(true)
  // 默认不改变现有采集；仅在用户主动选择时应用约束。
  const captureModes = ref(defaultCaptureModes())
  const captureSettings = ref<Partial<Record<CaptureProcessingKey, boolean>>>({})
  const captureCapabilities = ref<Partial<Record<CaptureProcessingKey, boolean[]>>>({})
  const processingBusy = ref(false)
  const processingError = ref('')
  const initialCaptureSettings = new WeakMap<MediaStreamTrack, Partial<Record<CaptureProcessingKey, boolean>>>()
  let processingRequest = 0
  /** 本地麦克风实时电平（0~1），用来给“有没有在说话”的反馈 */
  const localLevel = ref(0)
  /** 远端音频实时电平（0~1）；iOS 走 audio 元素播放时无法测量 */
  const remoteLevel = ref(0)
  /** 远端电平是否可测量（只有 Web Audio 播放链路能测） */
  const remoteLevelVisible = ref(false)
  /** 增强链路不可用时使用系统播放器，音量交给系统。 */
  const elementPlayback = ref(false)
  /** iOS 可能拦截远端自动播放，置 true 后由用户点一下恢复 */
  const remotePlayBlocked = ref(false)
  const remoteScreenWebAudioActive = ref(false)
  const supportsMediaPlayback = isIOSDevice() && supportsLosslessMediaPlayback()
  // 内部自动处理，只允许无损封装；不改变采集约束和声音效果，也不暴露产品开关。
  let useMediaPlayback = supportsMediaPlayback
  let mediaPlaybackActive = false

  let pc: RTCPeerConnection | null = null
  let callIceServers: Promise<RTCIceServer[]> | null = null
  const iceTraces = new WeakMap<RTCPeerConnection, CallIceTrace>()
  const sentIceCandidates = new WeakMap<RTCPeerConnection, Set<string>>()
  let callGeneration = 0
  let signalChain: Promise<void> = Promise.resolve()
  let pendingCandidates: RTCIceCandidateInit[] = []
  let isCallInitiator = false
  let mediaConnectedNotified = false
  let iceRecoveryAttempted = false
  let iceRecoveryTimer: ReturnType<typeof setTimeout> | null = null
  let iceCandidateScanTimer: ReturnType<typeof setTimeout> | null = null
  let acceptingCall = false
  let localStream: MediaStream | null = null
  let micRequest: MicRequest | null = null
  let participantId = ''
  let micRecoveryPending = false
  let micRecoveryTimer: ReturnType<typeof setTimeout> | null = null
  let micSwitchRequest = 0
  let muteSyncRequest = 0
  let muteSyncChain: Promise<void> = Promise.resolve()
  let pendingMicTrack: MediaStreamTrack | null = null
  let inputChangeWhileMuted = false
  let activeInputDeviceId = ''
  let audioDeviceInventory: MediaDeviceInfo[] = []
  let remoteAudioEl: HTMLAudioElement | null = null
  let remoteElementPlayPending = false
  let remoteElementPlayRequest = 0
  let remoteFallbackTimer: ReturnType<typeof setTimeout> | null = null
  let audioRecoveryTimer: ReturnType<typeof setTimeout> | null = null
  let audioRebuildAttempted = false
  let remoteStream: MediaStream | null = null
  /** Web Audio 链路：用于可靠控制远端音量（Safari 对 audio.volume 支持不佳） */
  let audioCtx: AudioContext | null = null
  let remoteSource: MediaStreamAudioSourceNode | null = null
  let remoteGain: GainNode | null = null
  /** 限幅器：增益放大后防削波 */
  let remoteLimiter: DynamicsCompressorNode | null = null
  let remoteDirectGain: GainNode | null = null
  let remoteMediaOutput: MediaStreamAudioDestinationNode | null = null
  let remoteScreenAudioContext: AudioContext | null = null
  let remoteScreenAudioStream: MediaStream | null = null
  let remoteScreenAudioSource: MediaStreamAudioSourceNode | null = null
  let remoteScreenAudioGain: GainNode | null = null
  let remoteScreenAudioOutput: AudioNode | null = null
  let remoteScreenMediaOutput: MediaStreamAudioDestinationNode | null = null
  let liveMediaPlayback: LiveMediaPlayback | null = null
  let mediaPlaybackRequest = 0
  /** 记录每个连接上真正的通话麦克风轨，接收端只播放与它配对的接收轨。 */
  const voiceAudioTracks = new WeakMap<RTCPeerConnection, MediaStreamTrack>()
  /** 记录通话发送器：闭麦时直接摘掉发送轨，避免只依赖 enabled=false 在 iOS Safari 上失效。 */
  const voiceAudioSenders = new WeakMap<RTCPeerConnection, RTCRtpSender>()
  /** 屏幕共享专用的第二条 audio m-line；普通通话播放必须明确排除这个 mid。 */
  const screenAudioMids = new WeakMap<RTCPeerConnection, string>()
  const watchedRemoteTracks = new WeakSet<MediaStreamTrack>()
  /** 人声增强 EQ */
  let remoteEQ: BiquadFilterNode | null = null
  /** 麦克风电平表节点（analyser 经 0 增益接 destination 才会被持续采样） */
  let localLevelSource: MediaStreamAudioSourceNode | null = null
  let localLevelAnalyser: AnalyserNode | null = null
  let localLevelSink: GainNode | null = null
  let remoteLevelAnalyser: AnalyserNode | null = null
  let remoteLevelSink: GainNode | null = null
  let levelData: Uint8Array | null = null
  let levelRaf = 0
  let lastLevelPaint = 0
  let lastResumeTry = 0
  let micSessionBoosted = false
  let audioStatsTimer: ReturnType<typeof setTimeout> | null = null
  let sidetoneGraph: SidetoneGraph | null = null
  let sidetoneRequest = 0
  let sidetoneFadeTimer: ReturnType<typeof setTimeout> | null = null
  let fadingSidetone: SidetoneGraph | null = null
  let ringTimeoutTimer: ReturnType<typeof setTimeout> | null = null
  let connectWatchdog: ReturnType<typeof setTimeout> | null = null
  let resumeAttemptedFor = ''
  let resumePreparing = false
  let pendingResumeSignals: VoiceSignalPayload[] = []
  let recoveryGeneration = 0
  const peerResumeGenerations = new WeakMap<RTCPeerConnection, number>()
  let bound = false

  const isBusy = computed(() => state.value !== 'idle')
  const isActive = computed(() => state.value === 'active')

  function clearCallSnapshot() {
    try { sessionStorage.removeItem(CALL_SNAPSHOT_KEY) } catch {}
  }

  function persistCallSnapshot() {
    let roomId = useWebSocketStore().currentRoomId
    if (!roomId) {
      try { roomId = Number(localStorage.getItem('currentRoomId')) || null } catch {}
    }
    if (!roomId || !callId.value || !peerUserId.value || !['connecting', 'recovering', 'active'].includes(state.value)) return
    try {
      sessionStorage.setItem(CALL_SNAPSHOT_KEY, JSON.stringify({
        version: 1,
        roomId,
        callId: callId.value,
        peerUserId: peerUserId.value,
        peerNickname: peerNickname.value,
        peerAvatar: peerAvatar.value,
        startedAt: startedAt.value,
        muted: muted.value,
        speakerMuted: speakerMuted.value,
        participantId,
      }))
    } catch {}
  }

  /** 通话时长（秒） */
  const duration = computed(() => {
    if (!startedAt.value) return 0
    return Math.floor((Date.now() - startedAt.value) / 1000)
  })

  // ==================== 清理 ====================

  function cleanupPeer() {
    callGeneration++
    muteSyncRequest++
    muteSyncChain = Promise.resolve()
    isCallInitiator = false
    mediaConnectedNotified = false
    iceRecoveryAttempted = false
    if (iceRecoveryTimer) {
      clearTimeout(iceRecoveryTimer)
      iceRecoveryTimer = null
    }
    if (iceCandidateScanTimer) {
      clearTimeout(iceCandidateScanTimer)
      iceCandidateScanTimer = null
    }
    micSwitchRequest++
    pendingMicTrack?.stop()
    pendingMicTrack = null
    inputChangeWhileMuted = false
    micRecoveryPending = false
    callIceServers = null
    resumePreparing = false
    pendingResumeSignals = []
    recoveryGeneration = 0
    screenShare.reset()
    signalChain = Promise.resolve()
    pendingCandidates = []
    acceptingCall = false
    audioRebuildAttempted = false
    if (remoteFallbackTimer) { clearTimeout(remoteFallbackTimer); remoteFallbackTimer = null }
    if (audioRecoveryTimer) { clearTimeout(audioRecoveryTimer); audioRecoveryTimer = null }
    // 关闭上下文也会触发 statechange；先清空流，防止清理过程中重新启用后备播放器。
    remoteStream = null
    elementPlayback.value = false
    releaseMediaPlayback()
    disconnectRemoteScreenAudio()
    processingRequest++
    sidetoneRequest++
    releaseSidetoneGraph(false)
    if (micRecoveryTimer) { clearTimeout(micRecoveryTimer); micRecoveryTimer = null }
    stopLevelLoop()
    if (audioStatsTimer) {
      clearTimeout(audioStatsTimer)
      audioStatsTimer = null
    }
    if (pc) {
      try {
        pc.ontrack = null
        pc.ondatachannel = null
        pc.onicecandidate = null
        pc.onicecandidateerror = null
        pc.onconnectionstatechange = null
        pc.oniceconnectionstatechange = null
        pc.close()
      } catch (e) {
        // 关闭异常忽略
      }
      pc = null
    }
    if (localStream) {
      localStream.getTracks().forEach((t) => t.stop())
      localStream = null
    }
    // 清理 Web Audio 链路（含耳返）
    try {
      remoteSource?.disconnect()
    } catch (e) {}
    try {
      remoteGain?.disconnect()
    } catch (e) {}
    try {
      remoteLimiter?.disconnect()
      remoteDirectGain?.disconnect()
    } catch (e) {}
    try {
      remoteEQ?.disconnect()
    } catch (e) {}
    remoteSource = null
    remoteGain = null
    remoteLimiter = null
    remoteDirectGain = null
    remoteEQ = null
    if (audioCtx) {
      const context = audioCtx
      audioCtx = null
      context.onstatechange = null
      try {
        void context.close().catch(() => {})
      } catch (e) {}
    }
    if (remoteAudioEl) {
      try {
        remoteAudioEl.muted = true
        remoteAudioEl.pause()
        remoteAudioEl.srcObject = null
        remoteAudioEl.remove()
      } catch (e) {}
      remoteAudioEl = null
    }
    remoteElementPlayRequest++
    remoteElementPlayPending = false
    if (ringTimeoutTimer) {
      clearTimeout(ringTimeoutTimer)
      ringTimeoutTimer = null
    }
    stopRingtone()
    restoreAudioSession(micSessionBoosted)
    micSessionBoosted = false
    remoteLevelVisible.value = false
    elementPlayback.value = false
    remotePlayBlocked.value = false
  }

  function reset() {
    if (connectWatchdog) {
      clearTimeout(connectWatchdog)
      connectWatchdog = null
    }
    cleanupPeer()
    state.value = 'idle'
    peerUserId.value = null
    peerNickname.value = ''
    peerAvatar.value = ''
    callId.value = ''
    startedAt.value = null
    muted.value = false
    speakerMuted.value = false
    sidetone.value = false
    sidetoneVolume.value = 0.35
    sidetoneTone.value = 'studio'
    sidetoneSpace.value = 0.35
    voiceEnhancement.value = true
    useMediaPlayback = supportsMediaPlayback
    captureModes.value = defaultCaptureModes()
    captureSettings.value = {}
    captureCapabilities.value = {}
    processingBusy.value = false
    processingError.value = ''
    inputBusy.value = false
    activeInputDeviceId = ''
    outputLabel.value = ''
    inputLabel.value = ''
    resumeAttemptedFor = ''
    participantId = ''
    clearCallSnapshot()
  }

  /** 清空提示 */
  function clearError() {
    cancelErrorNotice()
    errorMessage.value = ''
  }

  function refreshCaptureSettings(track: MediaStreamTrack) {
    if (localStream?.getAudioTracks()[0] !== track) return
    let settings: MediaTrackSettings = {}
    let capabilities: MediaTrackCapabilities = {}
    try { settings = track.getSettings?.() || {} } catch {}
    try { capabilities = track.getCapabilities?.() || {} } catch {}
    const actual: Partial<Record<CaptureProcessingKey, boolean>> = {}
    const available: Partial<Record<CaptureProcessingKey, boolean[]>> = {}
    for (const key of CAPTURE_PROCESSING_KEYS) {
      if (typeof settings[key] === 'boolean') actual[key] = settings[key]
      const values = capabilities[key]
      if (Array.isArray(values)) available[key] = values.filter((value): value is boolean => typeof value === 'boolean')
    }
    captureSettings.value = actual
    captureCapabilities.value = available
  }

  function canAdjustCapture(key: CaptureProcessingKey) {
    const values = captureCapabilities.value[key]
    return !!values?.includes(true) && values.includes(false)
  }

  async function initializeCaptureProcessing(track: MediaStreamTrack) {
    refreshCaptureSettings(track)
    initialCaptureSettings.set(track, { ...captureSettings.value })
    let constraints: MediaTrackConstraints = {}
    try { constraints = { ...track.getConstraints?.() } } catch {}
    let changed = false
    for (const key of CAPTURE_PROCESSING_KEYS) {
      if (captureModes.value[key] === 'default') continue
      if (canAdjustCapture(key)) {
        constraints[key] = { exact: captureModes.value[key] === 'on' }
        changed = true
      } else captureModes.value[key] = 'default'
    }
    if (!changed) return
    try {
      await track.applyConstraints(constraints)
    } catch {
      if (localStream?.getAudioTracks()[0] !== track) return
      captureModes.value = defaultCaptureModes()
      processingError.value = '麦克风恢复后已使用设备默认处理'
    }
    refreshCaptureSettings(track)
  }

  async function setCaptureProcessing(key: CaptureProcessingKey, mode: CaptureProcessingMode) {
    if (!CAPTURE_PROCESSING_KEYS.includes(key) || !['default', 'on', 'off'].includes(mode)) return
    const track = localStream?.getAudioTracks()[0]
    if (!track || track.readyState !== 'live' || processingBusy.value || inputBusy.value
      || micRecoveryPending || !canAdjustCapture(key)) return
    const request = ++processingRequest
    const previous = { ...track.getConstraints() }
    const constraints: MediaTrackConstraints = { ...previous }
    const desired = mode === 'default' ? initialCaptureSettings.get(track)?.[key] : mode === 'on'
    if (desired === undefined) delete constraints[key]
    else constraints[key] = { exact: desired }
    processingBusy.value = true
    processingError.value = ''
    try {
      // 在现有音轨上调整，不额外申请麦克风，也不重建通话。
      await track.applyConstraints(constraints)
      if (request !== processingRequest || localStream?.getAudioTracks()[0] !== track) return
      refreshCaptureSettings(track)
      if (desired !== undefined && captureSettings.value[key] !== desired) throw new Error('设置未生效')
      captureModes.value[key] = mode
    } catch {
      if (request !== processingRequest || localStream?.getAudioTracks()[0] !== track) return
      try { await track.applyConstraints(previous) } catch {}
      if (request !== processingRequest || localStream?.getAudioTracks()[0] !== track) return
      refreshCaptureSettings(track)
      processingError.value = '当前设备未能应用此设置，已尝试恢复原设置'
    } finally {
      if (request === processingRequest) processingBusy.value = false
    }
  }

  // ==================== 设备 ====================

  function rememberInputDevicePreference(deviceId: string) {
    selectedInputDeviceId.value = deviceId
    try {
      if (deviceId) localStorage.setItem(INPUT_DEVICE_STORAGE_KEY, deviceId)
      else localStorage.removeItem(INPUT_DEVICE_STORAGE_KEY)
    } catch {}
  }

  function isMissingDeviceError(error: any): boolean {
    return error?.name === 'NotFoundError'
      || error?.name === 'OverconstrainedError'
      || error?.name === 'NotReadableError'
  }

  async function refreshAudioDevices(): Promise<MediaDeviceInfo[]> {
    if (!navigator.mediaDevices?.enumerateDevices) {
      audioDeviceInventory = []
      inputDevices.value = []
      return []
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices()
      audioDeviceInventory = devices
      const seen = new Set<string>()
      const inputs: CallAudioInputDevice[] = []
      for (const device of devices) {
        if (device.kind !== 'audioinput' || !device.deviceId) continue
        if (device.deviceId === 'default' || device.deviceId === 'communications' || seen.has(device.deviceId)) continue
        seen.add(device.deviceId)
        inputs.push({
          deviceId: device.deviceId,
          label: (device.label || `麦克风 ${inputs.length + 1}`).trim(),
        })
      }
      inputDevices.value = inputs
      if (selectedInputDeviceId.value && !inputs.some((device) => device.deviceId === selectedInputDeviceId.value)) {
        rememberInputDevicePreference('')
      }
      return devices
    } catch {
      return audioDeviceInventory
    }
  }

  function preferredInputDevice(devices: MediaDeviceInfo[] = audioDeviceInventory): MediaDeviceInfo | undefined {
    const inputs = devices.filter((device) =>
      device.kind === 'audioinput'
      && device.deviceId
      && device.deviceId !== 'default'
      && device.deviceId !== 'communications'
    )
    if (selectedInputDeviceId.value) {
      return inputs.find((device) => device.deviceId === selectedInputDeviceId.value)
    }
    const outputs = devices.filter((device) => device.kind === 'audiooutput' && HEADSET_DEVICE_RE.test(device.label || ''))
    for (const output of outputs) {
      if (output.groupId) {
        const pairedInput = inputs.find((device) => device.groupId && device.groupId === output.groupId)
        if (pairedInput) return pairedInput
      }
    }
    return inputs.find((device) => HEADSET_DEVICE_RE.test(device.label || ''))
  }

  function requestedInputDeviceId(): string {
    if (selectedInputDeviceId.value) return selectedInputDeviceId.value
    return preferredInputDevice()?.deviceId || ''
  }

  function buildMicConstraints(fullProcessing: boolean, deviceId?: string): MediaStreamConstraints {
    const audio: MediaTrackConstraints = fullProcessing
      ? {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        }
      : {}
    if (deviceId) audio.deviceId = { exact: deviceId }
    return {
      audio: Object.keys(audio).length ? audio : true,
      video: false,
    }
  }

  function activeInputLabel(track?: MediaStreamTrack | null): string {
    if (!track) return ''
    const deviceId = String(track.getSettings?.().deviceId || '')
    const known = inputDevices.value.find((device) => device.deviceId === deviceId)
    return known?.label || track.label || '默认麦克风'
  }

  function localMicSource(context: AudioContext, stream: MediaStream) {
    if (localLevelSource?.context !== context || localLevelSource.mediaStream !== stream) {
      resetLocalMeterSource()
      localLevelSource = context.createMediaStreamSource(stream)
    }
    return localLevelSource
  }

  function resetLocalMeterSource() {
    try {
      localLevelSource?.disconnect()
      localLevelAnalyser?.disconnect()
      localLevelSink?.disconnect()
    } catch {}
    localLevelSource = null
    localLevelAnalyser = null
    localLevelSink = null
    localLevel.value = 0
  }

  async function requestReplacementMic(deviceId?: string) {
    try {
      return await requestMicStream(buildMicConstraints(!isIOSDevice(), deviceId))
    } catch (error) {
      if (!deviceId || !isMissingDeviceError(error)) throw error
      if (selectedInputDeviceId.value === deviceId) {
        rememberInputDevicePreference('')
        processingError.value = '已选麦克风不可用，已切回自动选择'
      } else {
        processingError.value = '所选耳机麦克风暂不可用，已使用系统回退设备'
      }
      return await requestMicStream(buildMicConstraints(!isIOSDevice(), undefined))
    }
  }

  /**
   * 申请麦克风（优先使用耳机麦克风）
   * 浏览器会优先选择默认设备；如果接了耳机，系统默认通常就是耳机
   */
  async function ensureMic(): Promise<MediaStream> {
    if (micRequest?.callGeneration === callGeneration) return micRequest.promise
    if (localStream) {
      const live = localStream.getAudioTracks().some((t) => t.readyState === 'live')
      if (live) return localStream
    }
    const request = ensureMicStream().finally(() => {
      if (micRequest?.promise === request) micRequest = null
    })
    micRequest = { promise: request, callGeneration: callGeneration }
    return request
  }

  async function ensureMicStream(): Promise<MediaStream> {
    if (localStream) {
      const live = localStream.getAudioTracks().some((t) => t.readyState === 'live')
      if (live) return localStream
      localStream.getTracks().forEach((t) => t.stop())
      localStream = null
    }
    if (!window.isSecureContext) {
      throw new Error('麦克风需要 HTTPS。iPhone 请用 https://webchat.bitlesu.com，不要用局域网 http 预览')
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('当前浏览器不支持麦克风，iOS 请用 Safari 打开')
    }
    const generation = callGeneration
    const adoptMic = (req: { stream: MediaStream; boosted: boolean }) => {
      if (generation !== callGeneration) {
        req.stream.getTracks().forEach((track) => track.stop())
        restoreAudioSession(req.boosted)
        throw new Error('通话已取消')
      }
      micSessionBoosted = req.boosted
      for (const track of req.stream.getAudioTracks()) track.enabled = true
      return req.stream
    }

    const ua = navigator.userAgent || ''
    const inApp = /MicroMessenger|QQ\/|Weibo|AlipayClient|Qoder|Electron/i.test(ua)
    const isIOS = isIOSDevice()
    const isSafari =
      isIOS &&
      /Version\//.test(ua) &&
      /Safari\//.test(ua) &&
      !/CriOS|FxiOS|EdgiOS|GSA|Qoder|Electron|MicroMessenger|QQ\//i.test(ua)
    const inIframe = (() => {
      try {
        return window.self !== window.top
      } catch (e) {
        return true
      }
    })()

    const describeError = (e: any): string => {
      const name = e?.name || ''
      const context = `vis=${document.visibilityState}${inIframe ? ' iframe' : ''}${isSafari ? ' Safari' : ' WebView/other'}`
      const where = `${location.origin} · ${context}`
      if (name === 'InvalidStateError') {
        const session = (navigator as any).audioSession?.type || 'n/a'
        const detail = /AudioSession category/i.test(e?.message || '')
          ? `音频会话是 ${session}，已尝试切到 play-and-record`
          : `audioSession=${session}`
        return inIframe
          ? `麦克风申请失败（InvalidStateError）：${detail}；当前在预览 iframe，请用 Safari 直接打开 ${location.origin}`
          : `麦克风申请失败（InvalidStateError）：${detail} @ ${context}`
      }
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        return `麦克风权限被拒绝（${name} @ ${where}）。iPhone：设置 → Safari → 麦克风 → 允许，然后刷新重试${inApp ? '；请用 Safari 打开，不要用内置浏览器' : ''}`
      }
      if (name === 'NotFoundError') return '未检测到麦克风设备'
      if (name === 'NotReadableError') return '麦克风被其他程序占用'
      if (!window.isSecureContext) {
        return '麦克风需要 HTTPS。iPhone 请用 https://webchat.bitlesu.com，不要用局域网 http 预览'
      }
      return `无法访问麦克风（${name || '未知错误'} @ ${where}）${inApp ? '；请改用 Safari 打开' : ''}`
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(
        window.isSecureContext
          ? '当前浏览器不支持语音通话，iOS 请用 Safari 打开'
          : '麦克风需要 HTTPS。iPhone 请用 https://webchat.bitlesu.com，不要用局域网 http 预览'
      )
    }

    await refreshAudioDevices()
    const requestedDeviceId = requestedInputDeviceId()
    const fullConstraints = buildMicConstraints(true, requestedDeviceId || undefined)
    // iOS 默认保留系统采集设置，用户可在通话设置里选择受支持的处理。
    const firstConstraints = isIOS
      ? buildMicConstraints(false, requestedDeviceId || undefined)
      : fullConstraints

    try {
      const req = await requestMicStream(firstConstraints)
      localStream = adoptMic(req)
    } catch (e: any) {
      if (generation !== callGeneration) throw e
      if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') {
        throw new Error(describeError(e))
      }
      if (requestedDeviceId && selectedInputDeviceId.value === requestedDeviceId && isMissingDeviceError(e)) {
        rememberInputDevicePreference('')
        processingError.value = '已选麦克风不可用，已切回自动选择'
      }
      try {
        const retry = await requestMicStream(buildMicConstraints(isIOS, undefined))
        localStream = adoptMic(retry)
      } catch (e2: any) {
        void collectMicDiagnostic('voice-call-getUserMedia-failed', e2 || e, {
          inIframe,
          inApp,
          isIOS,
          isSafari,
        }).then((log) => {
          console.error('[VoiceCall mic] failed', log)
          void reportMicDiagnostic('voice-call-failed', log, e2 || e)
        })
        throw new Error(describeError(e2 || e))
      }
    }

    if (!localStream) {
      throw new Error('麦克风初始化失败')
    }
    await refreshAudioDevices()
    if (generation !== callGeneration || !localStream) throw new Error('通话已取消')
    let track = localStream.getAudioTracks()[0]
    if (track) {
      activeInputDeviceId = String(track.getSettings?.().deviceId || '')
        || inputDevices.value.find((device) => device.label === track?.label)?.deviceId
        || ''
      inputLabel.value = activeInputLabel(track)
      await initializeCaptureProcessing(track)
      if (generation !== callGeneration) throw new Error('通话已取消')
      watchMicTrack(track)
    }
    // 首次授权后设备名称才可读；自动模式下优先切到已连接耳机麦克风。
    if (!selectedInputDeviceId.value && track) {
      const preferred = preferredInputDevice()
      const currentId = String(track.getSettings?.().deviceId || '')
      const sameDevice = (preferred && currentId && preferred.deviceId === currentId)
        || (preferred && preferred.label && preferred.label === track.label)
      if (preferred && !sameDevice) {
        await switchMicrophone(preferred.deviceId, true)
        track = localStream?.getAudioTracks()[0] || track
      }
    }
    void collectMicDiagnostic('voice-call-request-success', undefined, {
      track: track?.label,
    }).then((log) => {
      console.info('[VoiceCall mic] success', log)
      void reportMicDiagnostic('voice-call-success', log)
    })
    startLevelLoop()
    return localStream
  }

  async function switchMicrophone(deviceId: string | undefined, force = false): Promise<boolean> {
    const previous = localStream
    const previousTrack = previous?.getAudioTracks()[0]
    const liveStates = ['calling', 'ringing', 'connecting', 'recovering', 'active']
    if (!previous || !previousTrack || !liveStates.includes(state.value) || processingBusy.value || inputBusy.value) return false

    const previousDeviceId = String(previousTrack.getSettings?.().deviceId || '')
    if (!force && deviceId && previousTrack.readyState === 'live' && !previousTrack.muted
      && previousDeviceId === deviceId) {
      inputLabel.value = activeInputLabel(previousTrack)
      return true
    }

    const request = ++micSwitchRequest
    const generation = callGeneration
    const conn = pc
    let replacement: MediaStream | null = null
    let fallbackNotice = ''
    inputBusy.value = true
    processingError.value = ''
    try {
      const req = await requestReplacementMic(deviceId)
      fallbackNotice = processingError.value
      replacement = req.stream
      if (request !== micSwitchRequest || generation !== callGeneration
        || localStream !== previous || !isBusy.value) {
        replacement.getTracks().forEach((track) => track.stop())
        return false
      }
      const next = replacement.getAudioTracks()[0]
      if (!next) throw new Error('没有可用的麦克风音轨')
      const nextDeviceId = String(next.getSettings?.().deviceId || '')
      if (previousTrack.readyState === 'live' && !previousTrack.muted
        && nextDeviceId && nextDeviceId === previousDeviceId) {
        replacement.getTracks().forEach((track) => track.stop())
        restoreAudioSession(req.boosted)
        inputLabel.value = activeInputLabel(previousTrack)
        processingError.value = fallbackNotice
        return true
      }
      next.enabled = true

      let sender: RTCRtpSender | undefined
      if (conn) {
        sender = voiceAudioSenders.get(conn)
        if (!sender) {
          const voiceTrack = voiceAudioTracks.get(conn) || previousTrack
          sender = conn.getSenders().find((item) => item.track === voiceTrack)
            || conn.getTransceivers().find((item) => item.sender.track === voiceTrack)?.sender
        }
        if (!sender) throw new Error('没有找到通话麦克风发送器')
        // replaceTrack 异步切换期间，闭麦必须同时作用于新旧两条轨道。
        pendingMicTrack = next
        try {
          await sender.replaceTrack(muted.value ? null : next)
        } finally {
          if (pendingMicTrack === next) pendingMicTrack = null
        }
        if (request !== micSwitchRequest || generation !== callGeneration
          || pc !== conn || localStream !== previous) {
          if (pc === conn) await sender.replaceTrack(muted.value ? null : previousTrack).catch(() => {})
          replacement.getTracks().forEach((track) => track.stop())
          return false
        }
        voiceAudioTracks.set(conn, next)
        voiceAudioSenders.set(conn, sender)
      }

      micSessionBoosted = micSessionBoosted || req.boosted
      localStream = replacement
      previous.getTracks().forEach((track) => track.stop())
      resetLocalMeterSource()
      sidetoneRequest++
      releaseSidetoneGraph(false)
      activeInputDeviceId = nextDeviceId || deviceId || ''
      watchMicTrack(next)
      await refreshAudioDevices()
      if (localStream !== replacement || generation !== callGeneration) return false
      inputLabel.value = activeInputLabel(next)
      await initializeCaptureProcessing(next)
      if (localStream !== replacement || generation !== callGeneration) return false
      if (conn && sender) syncMutedSender(conn, replacement)
      if (sidetone.value) void startSidetoneGraph()
      processingError.value = fallbackNotice
      return true
    } catch {
      if (replacement !== localStream) replacement?.getTracks().forEach((track) => track.stop())
      if (generation !== callGeneration) return false
      if (replacement === localStream) return true
      processingError.value = '麦克风切换失败，已保留当前麦克风'
      return false
    } finally {
      if (request === micSwitchRequest) inputBusy.value = false
    }
  }

  async function setInputDevice(deviceId: string): Promise<boolean> {
    await refreshAudioDevices()
    const next = String(deviceId || '').trim()
    if (next && !inputDevices.value.some((device) => device.deviceId === next)) {
      processingError.value = '该麦克风已断开，请重新选择'
      return false
    }
    const previous = selectedInputDeviceId.value
    if (previous === next) return true
    rememberInputDevicePreference(next)
    if (!localStream || !isBusy.value) return true
    const target = next || preferredInputDevice()?.deviceId
    const switched = await switchMicrophone(target, true)
    if (!switched) rememberInputDevicePreference(previous)
    return switched
  }

  function watchMicTrack(track: MediaStreamTrack) {
    const interrupted = () => {
      if (muted.value || localStream?.getAudioTracks()[0] !== track || !isBusy.value) return
      if (micRecoveryTimer) clearTimeout(micRecoveryTimer)
      micRecoveryTimer = setTimeout(() => {
        micRecoveryTimer = null
        if (localStream?.getAudioTracks()[0] === track) void recoverMicrophone()
      }, 1500)
    }
    track.addEventListener('ended', interrupted)
    track.addEventListener('mute', interrupted)
  }

  /** 系统中断或其他采集占用后，只修复失效音轨，不因安静/电平为零重开麦克风。 */
  async function recoverMicrophone() {
    const previous = localStream
    const conn = pc
    const track = previous?.getAudioTracks()[0]
    if (muted.value || !previous || !conn || !track || micRecoveryPending || inputBusy.value || processingBusy.value || document.visibilityState === 'hidden') return
    if (track.readyState === 'live' && !track.muted) return
    micRecoveryPending = true
    const generation = callGeneration
    try {
      await refreshAudioDevices()
      if (muted.value || previous !== localStream || pc !== conn) return
      const target = preferredInputDevice()?.deviceId
      const recovered = await switchMicrophone(target, true)
      if (!recovered) throw new Error('麦克风恢复失败')
      if (localStream === previous || pc !== conn) return
      clearError()
    } catch {
      if (!muted.value && localStream === previous) {
        showErrorNotice('麦克风被系统中断，请点按恢复声音', 0)
        remotePlayBlocked.value = true
      }
    } finally {
      if (generation === callGeneration) micRecoveryPending = false
    }
  }

  function ensureRemoteAudioElement(): HTMLAudioElement {
    if (!remoteAudioEl) {
      const el = document.createElement('audio')
      el.autoplay = true
      el.setAttribute('playsinline', 'true')
      el.style.display = 'none'
      el.addEventListener('playing', () => {
        if (elementPlayback.value) remotePlayBlocked.value = false
      })
      el.addEventListener('pause', () => {
        if (elementPlayback.value && isActive.value && !speakerMuted.value) remotePlayBlocked.value = true
      })
      el.addEventListener('error', () => {
        if (elementPlayback.value) remotePlayBlocked.value = true
      })
      document.body.appendChild(el)
      remoteAudioEl = el
    }
    return remoteAudioEl
  }

  /** 增强链路不可用时使用系统媒体播放，不改变麦克风处理设置。 */
  function playRemoteViaElement(stream: MediaStream) {
    const el = ensureRemoteAudioElement()
    if (el.srcObject !== stream) {
      remoteElementPlayRequest++
      remoteElementPlayPending = false
      el.srcObject = stream
    }
    el.muted = speakerMuted.value
    try {
      el.volume = Math.min(1, remoteGainValue.value)
    } catch (e) {
      // iOS 上 volume 只读，用系统音量控制
    }
    elementPlayback.value = true
    remoteLevelVisible.value = false
    playRemoteElement()
  }

  /**
   * Chromium（安卓 Chrome / 桌面 Chrome）已知限制（crbug.com/933677）：
   * WebRTC 远端流直接交给 AudioContext 时，若没有绑定该流的静音 <audio> 保持拉流，
   * 解码管线不会启动，MediaStreamAudioSourceNode 输出全 0 静音。
   * 仅在非 iOS 平台走 Web Audio 时保持静音拉流，不产生双重声音，也不影响 iOS 录屏策略。
   */
  function keepRemoteElementMuted(stream: MediaStream) {
    const el = ensureRemoteAudioElement()
    el.muted = true
    if (el.srcObject !== stream) {
      remoteElementPlayRequest++
      remoteElementPlayPending = false
      el.srcObject = stream
    }
    if (!el.paused || remoteElementPlayPending) return
    const request = ++remoteElementPlayRequest
    remoteElementPlayPending = true
    void el.play().catch(() => {}).finally(() => {
      if (request === remoteElementPlayRequest) {
        remoteElementPlayPending = false
      }
    })
  }

  function playRemoteElement() {
    const el = remoteAudioEl
    if (!el?.srcObject || !elementPlayback.value || !el.paused || remoteElementPlayPending || isAudioSessionInterrupted()) return
    const request = ++remoteElementPlayRequest
    remoteElementPlayPending = true
    void el.play().then(() => {
      if (request === remoteElementPlayRequest) remotePlayBlocked.value = false
    }).catch(() => {
      if (request !== remoteElementPlayRequest) return
      if (elementPlayback.value) remotePlayBlocked.value = true
    }).finally(() => {
      if (request === remoteElementPlayRequest) {
        remoteElementPlayPending = false
      }
    })
  }

  function detachRemoteElement() {
    remoteElementPlayRequest++
    remoteElementPlayPending = false
    if (!remoteAudioEl?.srcObject) return
    // muted 只改变音量，不能作为释放 WebRTC renderer 的手段；暂停并解绑该流。
    remoteAudioEl.pause()
    remoteAudioEl.srcObject = null
  }

  function releaseMediaPlayback() {
    mediaPlaybackRequest++
    liveMediaPlayback?.stop()
    liveMediaPlayback = null
    mediaPlaybackActive = false
    if (remoteDirectGain) remoteDirectGain.gain.value = 1
    if (remoteMediaOutput) {
      try { remoteLimiter?.disconnect(remoteMediaOutput) } catch {}
      remoteMediaOutput.stream.getTracks().forEach((track) => track.stop())
      remoteMediaOutput = null
    }
  }

  function startMediaPlayback() {
    if (liveMediaPlayback || !useMediaPlayback || !remoteLimiter || !audioCtx || audioCtx.state !== 'running') return
    const request = ++mediaPlaybackRequest
    const context = audioCtx
    const failed = (error?: unknown) => {
      if (request !== mediaPlaybackRequest) return
      releaseMediaPlayback()
      useMediaPlayback = false
      void reportMicDiagnostic('voice-call-live-media-failed', `context=${context.state}`, error)
    }
    try {
      remoteMediaOutput = context.createMediaStreamDestination()
      remoteLimiter.connect(remoteMediaOutput)
      liveMediaPlayback = createLiveMediaPlayback(remoteMediaOutput.stream, () => {
        if (request !== mediaPlaybackRequest || audioCtx !== context || context.state !== 'running') return
        // 媒体时钟实际推进后才接管，启动期间继续实时播放，不以静音等待缓冲。
        mediaPlaybackActive = true
        if (remoteDirectGain) remoteDirectGain.gain.value = 0
        scheduleAudioStats()
      }, failed)
      liveMediaPlayback.setMuted(speakerMuted.value)
    } catch (error) { failed(error) }
  }

  /** iOS 拦截自动播放后，由用户点按恢复 */
  async function resumeRemotePlayback() {
    const ctx = audioCtx
    // 恢复在点击同步阶段发起；备用播放器只在实际接管时播放。
    const resume = ctx && ctx.state !== 'running' && ctx.state !== 'closed'
      ? resumeAudioContext(ctx).catch(() => {}) : Promise.resolve()
    playRemoteElement()
    try {
      await resume
      syncRemotePlaybackRoute()
      if (!elementPlayback.value) remotePlayBlocked.value = false
      await recoverMicrophone()
    } catch (e) {
      remotePlayBlocked.value = true
    }
  }

  function disconnectRemoteScreenAudio() {
    try {
      remoteScreenAudioSource?.disconnect()
      remoteScreenAudioGain?.disconnect()
    } catch {}
    remoteScreenAudioContext = null
    remoteScreenAudioStream = null
    remoteScreenAudioSource = null
    remoteScreenAudioGain = null
    remoteScreenAudioOutput = null
    remoteScreenMediaOutput = null
    remoteScreenWebAudioActive.value = false
    liveMediaPlayback?.setMuted(speakerMuted.value)
  }

  function applyRemoteScreenAudioGain(immediate = false) {
    if (!remoteScreenAudioGain || !audioCtx) return
    const value = screenShare.remoteAudioMuted.value ? 0 : screenShare.remoteAudioVolume.value
    if (immediate) remoteScreenAudioGain.gain.value = value
    else remoteScreenAudioGain.gain.setTargetAtTime(value, audioCtx.currentTime, 0.02)
  }

  /**
   * 在话音限幅之后合流，电影声的峰值不会触发话音压缩。
   * 共享声音沿用通话选择的输出设备和 iOS 媒体播放路径。
   */
  function syncRemoteScreenAudioGraph(forceSource = false) {
    const stream = screenShare.remoteAudioStream.value
    const ctx = audioCtx
    if (!stream || !ctx || ctx.state !== 'running' || !isBusy.value) {
      remoteScreenWebAudioActive.value = false
      return false
    }

    if (forceSource || !remoteScreenAudioSource || !remoteScreenAudioGain
      || remoteScreenAudioContext !== ctx || remoteScreenAudioStream !== stream) {
      disconnectRemoteScreenAudio()
      try {
        const source = ctx.createMediaStreamSource(stream)
        const gain = ctx.createGain()
        gain.gain.value = screenShare.remoteAudioMuted.value ? 0 : screenShare.remoteAudioVolume.value
        source.connect(gain)
        remoteScreenAudioContext = ctx
        remoteScreenAudioStream = stream
        remoteScreenAudioSource = source
        remoteScreenAudioGain = gain
      } catch {
        disconnectRemoteScreenAudio()
        return false
      }
    }

    const output = remoteDirectGain || ctx.destination
    if (remoteScreenAudioOutput !== output || remoteScreenMediaOutput !== remoteMediaOutput) {
      try {
        remoteScreenAudioGain.disconnect()
        remoteScreenAudioGain.connect(output)
        if (remoteMediaOutput) remoteScreenAudioGain.connect(remoteMediaOutput)
        remoteScreenAudioOutput = output
        remoteScreenMediaOutput = remoteMediaOutput
      } catch {
        disconnectRemoteScreenAudio()
        return false
      }
    }
    applyRemoteScreenAudioGain()
    remoteScreenWebAudioActive.value = true
    liveMediaPlayback?.setMuted(false)
    return true
  }

  async function activateRemoteScreenAudio(stream: MediaStream) {
    if (screenShare.remoteAudioStream.value !== stream) return
    if (audioCtx?.state !== 'running') await ensureAudioContext()
    if (screenShare.remoteAudioStream.value !== stream || !isBusy.value) return
    syncRemoteScreenAudioGraph()
  }

  /**
   * 把远端音频接到播放链路。
   * 使用 Web Audio 保留增益、人声增强与电平表。
   * AudioContext 中断或链路构建失败时再启用原生播放器。
   */
  function attachRemoteAudio(stream: MediaStream) {
    remoteStream = stream
    remotePlayBlocked.value = false
    releaseMediaPlayback()
    try {
      if (!audioCtx) void ensureAudioContext()
      if (!audioCtx) {
        playRemoteViaElement(stream)
        return
      }
      if (audioCtx.state !== 'running') void ensureAudioContext()

      // 清理旧链路
      try {
        remoteSource?.disconnect()
        remoteEQ?.disconnect()
        remoteGain?.disconnect()
        remoteLimiter?.disconnect()
        remoteDirectGain?.disconnect()
        remoteLevelAnalyser?.disconnect()
        remoteLevelSink?.disconnect()
      } catch (e) {}

      remoteSource = audioCtx.createMediaStreamSource(stream)

      // 人声增强 EQ：轻微提升清晰度；用户可关闭以保留原始频率响应。
      if (!remoteEQ) {
        remoteEQ = audioCtx.createBiquadFilter()
        remoteEQ.type = 'peaking'
        remoteEQ.frequency.value = 3000  // 人声清晰度的关键频段
        remoteEQ.Q.value = 1.0
      }
      remoteEQ.gain.value = voiceEnhancement.value ? 2 : 0

      remoteGain = audioCtx.createGain()
      remoteGain.gain.value = speakerMuted.value ? 0 : remoteGainValue.value

      // 限幅器：增益放大后抑制峰值，防止削波失真
      if (!remoteLimiter) {
        remoteLimiter = audioCtx.createDynamicsCompressor()
        remoteLimiter.threshold.value = -6   // 超过 -6dB 开始压缩
        remoteLimiter.knee.value = 6
        remoteLimiter.ratio.value = 12
        remoteLimiter.attack.value = 0.003
        remoteLimiter.release.value = 0.25
      }

      remoteSource.connect(remoteEQ)
      remoteEQ.connect(remoteGain)
      remoteGain.connect(remoteLimiter)
      remoteDirectGain = audioCtx.createGain()
      remoteDirectGain.gain.value = 1
      remoteLimiter.connect(remoteDirectGain)
      remoteDirectGain.connect(audioCtx.destination)
      syncRemoteScreenAudioGraph()

      // 电平表分支：analyser 经 0 增益接 destination，保证持续被采样
      if (!remoteLevelAnalyser) {
        remoteLevelAnalyser = audioCtx.createAnalyser()
        remoteLevelAnalyser.fftSize = 512
        remoteLevelAnalyser.smoothingTimeConstant = 0.5
        remoteLevelSink = audioCtx.createGain()
        remoteLevelSink.gain.value = 0
      }
      if (remoteLevelSink) {
        try {
          remoteSource.connect(remoteLevelAnalyser!)
          remoteLevelAnalyser!.connect(remoteLevelSink)
          remoteLevelSink.connect(audioCtx.destination)
        } catch (e) {}
      }
      syncRemotePlaybackRoute()
    } catch (e) {
      releaseMediaPlayback()
      for (const node of [remoteSource, remoteEQ, remoteGain, remoteLimiter, remoteDirectGain, remoteLevelAnalyser, remoteLevelSink]) {
        try { node?.disconnect() } catch {}
      }
      remoteGain = null
      remoteDirectGain = null
      disconnectRemoteScreenAudio()
      playRemoteViaElement(stream)
    }
  }

  // 中断恢复只改变本地播放，不操作发送音轨。
  function syncRemotePlaybackRoute() {
    if (!remoteStream) return
    const enhanced = !!remoteGain && audioCtx?.state === 'running'
    elementPlayback.value = !enhanced
    remoteLevelVisible.value = !!remoteLevelAnalyser && enhanced
    if (enhanced) {
      if (remoteFallbackTimer) { clearTimeout(remoteFallbackTimer); remoteFallbackTimer = null }
      if (isIOSDevice()) {
        detachRemoteElement()
      } else {
        keepRemoteElementMuted(remoteStream)
      }
      remotePlayBlocked.value = false
      if (useMediaPlayback) startMediaPlayback()
      liveMediaPlayback?.setMuted(speakerMuted.value)
    } else {
      releaseMediaPlayback()
      if (isIOSDevice() && remoteGain) {
        // 控制中心/录屏会短暂中断输出；不要在这个瞬间切进原始 WebRTC renderer。
        if (!remoteFallbackTimer) {
          remoteFallbackTimer = setTimeout(() => {
            remoteFallbackTimer = null
            if (!remoteStream || (remoteGain && audioCtx?.state === 'running')) return
            if (document.visibilityState === 'hidden' || isAudioSessionInterrupted()) return
            playRemoteViaElement(remoteStream)
          }, 750)
        }
      } else playRemoteViaElement(remoteStream)
    }
    syncRemoteScreenAudioGraph()
  }

  function recoverAudio() {
    if (!isBusy.value || document.visibilityState === 'hidden' || isAudioSessionInterrupted()) return
    const context = audioCtx
    const generation = callGeneration
    if (remoteStream && context && context.state !== 'running' && !audioRecoveryTimer && !audioRebuildAttempted) {
      // resume 在 Safari 可能永不 resolve；仅重建播放图，不碰正在正常发送的麦克风/PeerConnection。
      audioRecoveryTimer = setTimeout(() => {
        audioRecoveryTimer = null
        if (generation !== callGeneration || audioCtx !== context || context.state === 'running'
          || !remoteStream || document.visibilityState === 'hidden' || isAudioSessionInterrupted()) return
        const stream = remoteStream
        audioRebuildAttempted = true
        stopLevelLoop()
        sidetoneRequest++
        releaseSidetoneGraph(false)
        releaseMediaPlayback()
        for (const node of [remoteSource, remoteEQ, remoteGain, remoteLimiter, remoteDirectGain]) { try { node?.disconnect() } catch {} }
        remoteSource = null
        remoteEQ = null
        remoteGain = null
        remoteLimiter = null
        remoteDirectGain = null
        context.onstatechange = null
        audioCtx = null
        void context.close().catch(() => {})
        void ensureAudioContext()
        attachRemoteAudio(stream)
        startLevelLoop()
        if (sidetone.value) void startSidetoneGraph()
        scheduleAudioStats()
      }, 1500)
    }
    void ensureAudioContext().then(syncRemotePlaybackRoute)
    if (remoteAudioEl?.paused) void resumeRemotePlayback()
    else void recoverMicrophone()
  }

  /** 电平表：0~1，把 RMS 放大后显示 */
  function computeLevel(data: Uint8Array): number {
    let sum = 0
    for (let i = 0; i < data.length; i++) {
      const v = (data[i] - 128) / 128
      sum += v * v
    }
    const rms = Math.sqrt(sum / data.length)
    return Math.min(1, rms * 5)
  }

  function stopLevelLoop() {
    if (levelRaf) {
      cancelAnimationFrame(levelRaf)
      levelRaf = 0
    }
    resetLocalMeterSource()
    try {
      remoteLevelAnalyser?.disconnect()
      remoteLevelSink?.disconnect()
    } catch (e) {}
    remoteLevelAnalyser = null
    remoteLevelSink = null
    levelData = null
    remoteLevel.value = 0
  }

  function startLevelLoop() {
    if (levelRaf) return
    const tick = (ts: number) => {
      levelRaf = requestAnimationFrame(tick)
      if (audioCtx && audioCtx.state !== 'running' && audioCtx.state !== 'closed' && ts - lastResumeTry > 1000) {
        lastResumeTry = ts
        syncRemotePlaybackRoute()
        resumeAudioContext(audioCtx).catch(() => {})
      }
      if (!audioCtx || audioCtx.state !== 'running') return
      if (!muted.value && !localLevelAnalyser && localStream) {
        try {
          const source = localMicSource(audioCtx, localStream)
          localLevelAnalyser = audioCtx.createAnalyser()
          localLevelAnalyser.fftSize = 512
          localLevelAnalyser.smoothingTimeConstant = 0.5
          localLevelSink = audioCtx.createGain()
          localLevelSink.gain.value = 0
          source.connect(localLevelAnalyser)
          localLevelAnalyser.connect(localLevelSink)
          localLevelSink.connect(audioCtx.destination)
        } catch (e) {}
      }
      // 约 15fps 更新，避免每帧触发整棵组件重渲染
      if (ts - lastLevelPaint < 66) return
      lastLevelPaint = ts
      if (!levelData) levelData = new Uint8Array(512)
      if (localLevelAnalyser) {
        localLevelAnalyser.getByteTimeDomainData(levelData)
        localLevel.value = computeLevel(levelData)
      }
      if (remoteLevelAnalyser) {
        remoteLevelAnalyser.getByteTimeDomainData(levelData)
        remoteLevel.value = computeLevel(levelData)
      }
    }
    levelRaf = requestAnimationFrame(tick)
  }

  /** 通话建立 6 秒后上报一次音频诊断，便于服务端直接排查“没声音” */
  function scheduleAudioStats() {
    if (audioStatsTimer) clearTimeout(audioStatsTimer)
    audioStatsTimer = setTimeout(() => {
      audioStatsTimer = null
      void collectAudioStats().then((log) => {
        console.info('[VoiceCall audio]', log)
        void reportMicDiagnostic('voice-call-audio-stats', log)
      })
    }, 6000)
  }

  async function collectAudioStats(): Promise<string> {
    const lines: string[] = []
    lines.push(`audioSession: ${audioSessionType()}`)
    lines.push(`audioCtx: ${audioCtx?.state || 'none'}`)
    lines.push(`audioSessionState: ${(navigator as any).audioSession?.state || 'n/a'}`)
    lines.push(`audioClock: ${audioCtx?.currentTime ?? 'n/a'} rate=${audioCtx?.sampleRate ?? 'n/a'} baseLatency=${audioCtx?.baseLatency ?? 'n/a'} outputLatency=${audioCtx?.outputLatency ?? 'n/a'}`)
    lines.push(`playback: ${mediaPlaybackActive ? 'media-file' : elementPlayback.value ? 'raw-rtc-element' : 'webaudio'}`)
    lines.push(`liveMedia: requested=${useMediaPlayback} active=${mediaPlaybackActive} ${JSON.stringify(liveMediaPlayback?.stats() || null)}`)
    lines.push(`nativeRenderer: attached=${!!remoteAudioEl?.srcObject} paused=${remoteAudioEl?.paused ?? 'n/a'} muted=${remoteAudioEl?.muted ?? 'n/a'}`)
    lines.push(
      `level: local=${localLevel.value.toFixed(2)} remote=${remoteLevel.value.toFixed(2)}`
    )
    const track = localStream?.getAudioTracks()[0]
    if (track) {
      const s: any = track.getSettings?.() || {}
      lines.push(
        `localTrack: ${track.label || 'unknown'} state=${track.readyState} enabled=${track.enabled} muted=${track.muted}`
      )
      lines.push(
        `settings: ec=${s.echoCancellation} ns=${s.noiseSuppression} agc=${s.autoGainControl} sr=${s.sampleRate} ch=${s.channelCount} captureLatency=${s.latency ?? 'n/a'} monitor=${sidetoneGraph ? sidetoneTone.value : 'off'}`
      )
    } else {
      lines.push('localTrack: none')
    }
    if (pc) {
      lines.push(`pc: ${pc.connectionState}/${pc.iceConnectionState}`)
      lines.push(`signaling: ${pc.signalingState} remoteDescription=${!!pc.remoteDescription} queuedIce=${pendingCandidates.length}`)
      const iceTrace = iceTraces.get(pc)
      if (iceTrace) lines.push(`call: ${callId.value}`, `iceGathering: ${pc.iceGatheringState}`, iceTrace.summary())
      const voiceSender = voiceAudioSenders.get(pc)
      const localVoiceTrack = localStream?.getAudioTracks()[0]
      const voiceTransceiver = (voiceSender
        ? pc.getTransceivers().find(t => t.sender === voiceSender)
        : localVoiceTrack ? pc.getTransceivers().find(t => t.sender.track === localVoiceTrack) : null)
      lines.push(
        `mute: callMuted=${muted.value} senderTrack=${voiceSender?.track ? 'attached' : 'null'} monitor=${sidetoneGraph ? 'on' : 'off'}`
      )
      const playbackTrack = remoteStream?.getAudioTracks()[0]
      lines.push(
        `voiceRoute: localMid=${voiceTransceiver?.mid ?? 'none'} receiver=${voiceTransceiver?.receiver.track.id ?? 'none'} playback=${playbackTrack?.id ?? 'none'} matched=${!!playbackTrack && playbackTrack === voiceTransceiver?.receiver.track}`
      )
      try {
        const stats = await pc.getStats()
        lines.push(describeCallIce(stats))
        stats.forEach((r: any) => {
          if (r.type === 'outbound-rtp' && r.kind === 'audio') {
            lines.push(`out: mid=${r.mid ?? 'n/a'} bytes=${r.bytesSent} pkts=${r.packetsSent}`)
          } else if (r.type === 'inbound-rtp' && r.kind === 'audio') {
            lines.push(
              `in: mid=${r.mid ?? 'n/a'} bytes=${r.bytesReceived} pkts=${r.packetsReceived} level=${r.audioLevel ?? 'n/a'}`
            )
          }
        })
      } catch (e) {
        lines.push('stats: unavailable')
      }
    }
    return lines.join('\n')
  }

  /** 设置远端音量（同时作用于 audio 元素与 Web Audio） */
  /**
   * 设置远端音量/增益
   * @param v 0 静音；0~1 正常范围；1 以上为增益放大（最高 3 倍）
   */
  function setRemoteVolume(v: number) {
    const safe = Math.max(0, Math.min(5, v))
    syncRemotePlaybackRoute()
    // 主路径：Web Audio 增益
    if (remoteGain && audioCtx) {
      // 用 setTargetAtTime 平滑过渡，避免拖动滑块时出现咔哒声
      remoteGain.gain.setTargetAtTime(safe, audioCtx.currentTime, 0.02)
    }
    // 回退路径：audio 元素（只能 0~1，iOS 上 volume 只读）
    if (remoteAudioEl) {
      try {
        if (elementPlayback.value && !speakerMuted.value) remoteAudioEl.volume = Math.min(1, safe)
      } catch (e) {
        // iOS Safari 的 volume 只读，忽略
      }
    }
  }

  /** 设置远端增益倍数（1.0 = 原始音量，最高 5.0） */
  function setRemoteGain(multiplier: number) {
    const safe = Math.max(0, Math.min(5, multiplier))
    remoteGainValue.value = safe
    if (isIOSDevice() && remoteStream && !remoteGain) {
      const stream = remoteStream
      void ensureAudioContext().then((ctx) => {
        if (remoteStream !== stream || !isBusy.value) return
        if (ctx?.state === 'running') attachRemoteAudio(stream)
        else remotePlayBlocked.value = true
      })
    }
    if (speakerMuted.value) return
    setRemoteVolume(safe)
  }

  function setVoiceEnhancement(enabled: boolean) {
    voiceEnhancement.value = enabled
    if (remoteEQ && audioCtx) remoteEQ.gain.setTargetAtTime(enabled ? 2 : 0, audioCtx.currentTime, 0.03)
    // iOS 只有用户主动开启增强时才切换到 Web Audio；默认原生播放不受影响。
    if (enabled && remoteStream && !remoteGain) setRemoteGain(remoteGainValue.value)
  }

  function headsetOutput(devices: MediaDeviceInfo[]) {
    return devices.find(device => device.kind === 'audiooutput' && device.deviceId !== 'default'
      && /headphone|headset|earphone|airpods|earbuds|耳机|耳麦/i.test(device.label || ''))
  }

  async function applyBestOutput(devices: MediaDeviceInfo[]) {
    if (!remoteAudioEl || typeof remoteAudioEl.setSinkId !== 'function') {
      outputLabel.value = '系统默认输出（该浏览器不支持切换）'
      return
    }
    try {
      if (!devices.some(device => device.kind === 'audiooutput' && device.deviceId !== 'default')) {
        outputLabel.value = '系统默认输出'
        return
      }
      const headset = headsetOutput(devices)
      if (headset) {
        if (remoteAudioEl.sinkId !== headset.deviceId) await remoteAudioEl.setSinkId(headset.deviceId)
        outputLabel.value = headset.label || '耳机'
        return
      }
      if (remoteAudioEl.sinkId && remoteAudioEl.sinkId !== 'default') await remoteAudioEl.setSinkId('default')
      outputLabel.value = '扬声器'
    } catch {
      outputLabel.value = '系统默认输出'
    }
  }

  async function handleDeviceChange() {
    const generation = callGeneration
    const previousHeadset = headsetOutput(audioDeviceInventory)
    const previouslySelected = selectedInputDeviceId.value
    const devices = await refreshAudioDevices()
    if (generation !== callGeneration) return
    if (sidetone.value && previousHeadset && !headsetOutput(devices)) stopSidetone(false)
    if (isActive.value || state.value === 'connecting') void applyBestOutput(devices)
    if (muted.value) {
      inputChangeWhileMuted = true
      return
    }
    if (!isBusy.value || !localStream || inputBusy.value || micRecoveryPending) return

    const inputs = devices.filter((device) =>
      device.kind === 'audioinput' && device.deviceId && device.deviceId !== 'default' && device.deviceId !== 'communications'
    )
    let disconnectNotice = ''
    if (previouslySelected && !inputs.some((device) => device.deviceId === previouslySelected)) {
      disconnectNotice = '当前麦克风已断开，已切换至可用设备'
    }
    const track = localStream.getAudioTracks()[0]
    const currentId = activeInputDeviceId || String(track?.getSettings?.().deviceId || '')
    const currentExists = !currentId || currentId === 'default' || currentId === 'communications'
      || inputs.some((device) => device.deviceId === currentId)
    const preferred = preferredInputDevice(devices)
    const targetId = selectedInputDeviceId.value || preferred?.deviceId
    const shouldSwitch = !track || track.readyState !== 'live' || track.muted
      || !currentExists
      || !!targetId && currentId !== targetId
    if (shouldSwitch) {
      const switched = await switchMicrophone(targetId, true)
      if (switched && !processingError.value) processingError.value = disconnectNotice
    }
  }

  /** 通话中热插拔耳机/麦克风：同步设备列表，并在当前设备失联或需要优先耳机时无中断切轨。 */
  function bindDeviceChange() {
    if (!navigator.mediaDevices?.addEventListener) return
    navigator.mediaDevices.addEventListener('devicechange', () => {
      void handleDeviceChange()
    })
  }

  // ==================== PeerConnection ====================

  /**
   * 只设置发送码率上限，保留双方协商的编码参数。
   * RTCRtpSender.setParameters 不允许改协商后的 codecs，Safari 会拒绝整次更新。
   */
  async function applyHighQualityAudio() {
    if (!pc) return
    try {
      const sender = voiceAudioSenders.get(pc)
        || pc.getSenders().find((s) => s.track?.kind === 'audio')
      if (!sender) return

      const params = sender.getParameters()

      // 码率上限
      if (!params.encodings?.length) return
      params.encodings[0].maxBitrate = 128 * 1024

      await sender.setParameters(params)
    } catch (e) {
      // Safari 部分参数不支持：静默降级，通话照常
    }
  }

  /**
   * 找出与本地通话麦克风配对的远端接收轨。
   * 不用 RTCRtpSender 对象身份：不同浏览器可能延迟暴露或包装 sender，
   * 但 sender.track 与本地 MediaStreamTrack 的引用一致。
   */
  function expectedVoiceRemoteTrack(conn: RTCPeerConnection): MediaStreamTrack | null {
    if (typeof conn.getTransceivers !== 'function') return null
    const transceivers = conn.getTransceivers()
    const screenAudioMid = screenAudioMids.get(conn)
    if (screenAudioMid) {
      const voiceTransceiver = transceivers.find((item) =>
        item.receiver.track?.kind === 'audio'
        && typeof item.mid === 'string'
        && item.mid !== screenAudioMid
      )
      if (voiceTransceiver?.receiver.track) return voiceTransceiver.receiver.track
    }
    const localTrack = voiceAudioTracks.get(conn)
    const voiceSender = voiceAudioSenders.get(conn)
    const transceiver = (voiceSender ? transceivers.find((item) => item.sender === voiceSender) : undefined)
      || (localTrack ? transceivers.find((item) => item.sender.track === localTrack) : undefined)
    const remoteTrack = transceiver?.receiver.track
    return remoteTrack?.kind === 'audio' ? remoteTrack : null
  }

  function attachVoiceTrack(conn: RTCPeerConnection, expected?: MediaStreamTrack | null) {
    const track = expected || expectedVoiceRemoteTrack(conn)
    if (!track || track.kind !== 'audio' || remoteStream?.getAudioTracks()[0] === track) return
    const stream = new MediaStream([track])
    attachRemoteAudio(stream)
    if (!watchedRemoteTracks.has(track)) {
      watchedRemoteTracks.add(track)
      track.addEventListener('unmute', () => {
        if (remoteStream === stream) void resumeRemotePlayback()
      })
    }
  }

  function clearIceRecoveryTimer() {
    if (iceRecoveryTimer) {
      clearTimeout(iceRecoveryTimer)
      iceRecoveryTimer = null
    }
  }

  function clearIceCandidateScanTimer() {
    if (iceCandidateScanTimer) {
      clearTimeout(iceCandidateScanTimer)
      iceCandidateScanTimer = null
    }
  }

  function isPeerMediaConnected(conn: RTCPeerConnection): boolean {
    return conn.connectionState === 'connected'
      || conn.iceConnectionState === 'connected'
      || conn.iceConnectionState === 'completed'
  }

  function notifyVoiceConnected(conn: RTCPeerConnection) {
    if (pc !== conn || mediaConnectedNotified || !callId.value) return
    if (useWebSocketStore().voiceConnected(callId.value)) {
      mediaConnectedNotified = true
    }
  }

  function handlePeerConnected(conn: RTCPeerConnection) {
    if (pc !== conn) return
    attachVoiceTrack(conn)
    if (state.value === 'connecting') {
      if (connectWatchdog) {
        clearTimeout(connectWatchdog)
        connectWatchdog = null
      }
      state.value = 'active'
      clearError()
      if (!startedAt.value) startedAt.value = Date.now()
      persistCallSnapshot()
      scheduleAudioStats()
      recoverAudio()
    }
    stopRingtone()
    clearIceRecoveryTimer()
    clearIceCandidateScanTimer()
    notifyVoiceConnected(conn)
  }

  function createPeer(iceServers: RTCIceServer[]): RTCPeerConnection {
    // 通话、共享音视频和数据通道使用同一组 ICE 候选，优先直连。
    const conn = new RTCPeerConnection({ iceServers, bundlePolicy: 'max-bundle' })
    const iceTrace = new CallIceTrace(iceServers)
    const sentCandidates = new Set<string>()
    iceTraces.set(conn, iceTrace)
    sentIceCandidates.set(conn, sentCandidates)

    conn.ondatachannel = (event) => {
      if (pc === conn) screenShare.bindChannel(event.channel)
    }

    conn.onicecandidate = (ev) => {
      if (pc !== conn) return
      if (ev.candidate) {
        const candidateText = (ev.candidate.candidate || '').trim()
        if (candidateText && sentCandidates.has(candidateText)) return
        const resumeGeneration = peerResumeGenerations.get(conn) || 0
        const sent = useWebSocketStore().voiceSignal(callId.value, {
          type: 'candidate',
          candidate: ev.candidate.toJSON(),
          ...(resumeGeneration ? { resume_generation: resumeGeneration } : {}),
        })
        if (sent) {
          if (candidateText) sentCandidates.add(candidateText)
          iceTrace.record('sent', candidateText)
        } else if (candidateText) {
          iceTrace.failedSends++
        }
      }
    }
    conn.onicecandidateerror = ({ errorCode }) => {
      if (pc === conn) iceTrace.serverErrors.add(errorCode)
    }

    conn.ontrack = (ev) => {
      if (pc !== conn) return
      if (ev.track.kind !== 'audio') return
      const screenAudioMid = screenAudioMids.get(conn)
      if (screenAudioMid && ev.transceiver?.mid === screenAudioMid) return
      const localVoiceTrack = voiceAudioTracks.get(conn)
      const voiceSender = voiceAudioSenders.get(conn)
      const senderMatchesVoice = voiceSender
        ? ev.transceiver?.sender === voiceSender
        : ev.transceiver?.sender?.track === localVoiceTrack
      if (!screenAudioMid && localVoiceTrack && !senderMatchesVoice) return
      if (!screenAudioMid && !localVoiceTrack && screenShare.handleTrack(ev)) return
      attachVoiceTrack(conn, ev.track)
    }

    // 关键：连接真正建立后切换到 active（修复一直显示"连接中"）
    conn.onconnectionstatechange = () => {
      if (pc !== conn) return
      const s = conn.connectionState
      if (s === 'connected') {
        handlePeerConnected(conn)
      } else if (s === 'failed' && state.value !== 'recovering') {
        finishFailedConnection('voice-call-ice-failed')
      }
    }

    // 兜底：部分浏览器 connected 状态延迟，用 iceConnectionState 辅助判断
    conn.oniceconnectionstatechange = () => {
      if (pc !== conn) return
      if (conn.iceConnectionState === 'connected' || conn.iceConnectionState === 'completed') {
        handlePeerConnected(conn)
      } else if (conn.iceConnectionState === 'failed' && state.value !== 'recovering') {
        finishFailedConnection('voice-call-ice-failed')
      }
    }

    return conn
  }

  async function applyRemoteCandidate(conn: RTCPeerConnection, candidate: RTCIceCandidateInit) {
    const trace = iceTraces.get(conn)
    try {
      await conn.addIceCandidate(candidate)
      if (trace && candidate.candidate) trace.acceptedCandidates++
    } catch (error) {
      if (trace) trace.rejectedCandidates++
      // 单个浏览器候选被拒绝不影响后续候选或 SDP。
      console.warn('[VoiceCall] ICE candidate rejected', (error as Error)?.name)
    }
  }

  function sendVoiceDescription(conn: RTCPeerConnection, type: 'offer' | 'answer') {
    const sdp = conn.localDescription
    const mids = screenShare.getMids()
    if (type === 'answer') screenShare.completeNegotiation(mids.video, mids.audio)
    else if (mids.audio) screenAudioMids.set(conn, mids.audio)
    const resumeGeneration = peerResumeGenerations.get(conn)
    const sent = useWebSocketStore().voiceSignal(callId.value, {
      type,
      sdp,
      screenVideoMid: mids.video,
      screenAudioMid: mids.audio,
      ...(resumeGeneration ? { resume_generation: resumeGeneration } : {}),
    })
    const trace = iceTraces.get(conn)
    if (sent) {
      trace?.record('sent', sdp?.sdp)
      scheduleEmbeddedCandidateScan(conn)
    } else if (trace) {
      trace.failedSends++
    }
  }

  /** iOS 偶发不派发 onicecandidate 事件时，从 localDescription 提取候选作为兜底。 */
  function flushEmbeddedLocalCandidates(conn: RTCPeerConnection) {
    if (pc !== conn || !callId.value) return
    const sdp = conn.localDescription?.sdp
    const sentCandidates = sentIceCandidates.get(conn)
    if (!sdp || !sentCandidates) return
    const trace = iceTraces.get(conn)
    let lineIndex = -1
    let mid = ''
    for (const line of sdp.split(/\r?\n/)) {
      if (line.startsWith('m=')) {
        lineIndex += 1
        mid = ''
        continue
      }
      if (line.startsWith('a=mid:')) {
        mid = line.slice(6).trim()
        continue
      }
      if (!line.startsWith('a=candidate:')) continue
      const candidateText = line.slice(2).trim()
      if (!candidateText || sentCandidates.has(candidateText)) continue
      const candidate: RTCIceCandidateInit = {
        candidate: candidateText,
        sdpMid: mid || null,
        sdpMLineIndex: lineIndex >= 0 ? lineIndex : null,
      }
      const sent = useWebSocketStore().voiceSignal(callId.value, { type: 'candidate', candidate })
      if (!sent) {
        if (trace) trace.failedSends++
        continue
      }
      sentCandidates.add(candidateText)
      trace?.record('sent', candidateText)
    }
  }

  function scheduleEmbeddedCandidateScan(conn: RTCPeerConnection) {
    clearIceCandidateScanTimer()
    const generation = callGeneration
    flushEmbeddedLocalCandidates(conn)
    iceCandidateScanTimer = setTimeout(() => {
      iceCandidateScanTimer = null
      if (pc !== conn || generation !== callGeneration) return
      flushEmbeddedLocalCandidates(conn)
    }, 1200)
  }

  async function restartStalledIce(conn: RTCPeerConnection, generation: number, previousSummary = '') {
    const trace = iceTraces.get(conn)
    void reportMicDiagnostic(
      'voice-call-ice-restart',
      `state=${conn.connectionState}/${conn.iceConnectionState} gathering=${conn.iceGatheringState} ${previousSummary || trace?.summary() || ''}`,
    )
    try {
      if (conn.signalingState !== 'stable') return
      if (typeof conn.restartIce === 'function') {
        try {
          conn.restartIce()
        } catch {}
      }
      const offer = await conn.createOffer({ iceRestart: true })
      if (pc !== conn || generation !== callGeneration || mediaConnectedNotified) return
      if (conn.signalingState !== 'stable') return
      await conn.setLocalDescription(offer)
      if (pc !== conn || generation !== callGeneration || mediaConnectedNotified) return
      sendVoiceDescription(conn, 'offer')
      scheduleEmbeddedCandidateScan(conn)
    } catch (error) {
      if (pc !== conn || generation !== callGeneration) return
      void reportMicDiagnostic(
        'voice-call-ice-restart-failed',
        `state=${conn.connectionState}/${conn.iceConnectionState} signaling=${conn.signalingState} gathering=${conn.iceGatheringState}`,
        error,
      )
    }
  }

  function scheduleIceRecovery(conn: RTCPeerConnection) {
    clearIceRecoveryTimer()
    if (!isCallInitiator || pc !== conn || iceRecoveryAttempted) return
    const generation = callGeneration
    iceRecoveryTimer = setTimeout(() => {
      iceRecoveryTimer = null
      if (!isCallInitiator || iceRecoveryAttempted) return
      if (pc !== conn || generation !== callGeneration) return
      if (!['connecting', 'recovering'].includes(state.value)) return
      if (conn.signalingState !== 'stable' || !conn.localDescription || !conn.remoteDescription) return
      if (isPeerMediaConnected(conn)) return
      flushEmbeddedLocalCandidates(conn)
      const trace = iceTraces.get(conn)
      if (!trace) return
      // 仅当任意一侧完全没有可交换候选时才重启，避免干扰正常慢网连接的短时协商。
      if (trace.sent.size > 0 && trace.received.size > 0) return
      iceRecoveryAttempted = true
      const previousSummary = trace.summary()
      trace.resetForRestart()
      void restartStalledIce(conn, generation, previousSummary)
    }, ICE_RECOVERY_DELAY_MS)
  }

  async function handleVoiceSignal(conn: RTCPeerConnection, payload: VoiceSignalPayload, generation: number) {
    const current = () => pc === conn && generation === callGeneration
    if (!current()) return
    const iceTrace = iceTraces.get(conn)
    if (payload.type === 'candidate') {
      if (!payload.candidate) return
      iceTrace?.record('received', payload.candidate.candidate || '')
      if (!conn.remoteDescription) {
        pendingCandidates.push(payload.candidate)
      } else await applyRemoteCandidate(conn, payload.candidate)
      return
    }
    if (!payload.sdp) return
    if (payload.type === 'offer') {
      if (conn.signalingState !== 'stable') return
      if (typeof payload.screenAudioMid === 'string' && payload.screenAudioMid) {
        screenAudioMids.set(conn, payload.screenAudioMid)
      }
      await conn.setRemoteDescription(payload.sdp)
    } else if (payload.type === 'answer') {
      if (conn.signalingState !== 'have-local-offer') return
      await conn.setRemoteDescription(payload.sdp)
    } else return
    if (!current()) return
    iceTrace?.record('received', payload.sdp.sdp || '')
    if (payload.type === 'offer') {
      screenShare.acceptOffer(conn, payload.screenVideoMid, payload.screenAudioMid)
      await screenShare.restoreTracks()
    } else {
      screenShare.completeNegotiation(payload.screenVideoMid, payload.screenAudioMid)
    }
    const candidates = pendingCandidates.splice(0)
    for (const candidate of candidates) {
      if (!current()) return
      await applyRemoteCandidate(conn, candidate)
    }
    if (!current()) return
    if (payload.type === 'offer') {
      const answer = await conn.createAnswer()
      if (!current()) return
      await conn.setLocalDescription(answer)
      if (!current()) return
      sendVoiceDescription(conn, 'answer')
    } else if (isCallInitiator) {
      scheduleIceRecovery(conn)
    }
    void applyHighQualityAudio()
  }

  function finishFailedConnection(action: 'voice-call-ice-failed' | 'voice-call-connect-timeout', recovering = false) {
    const notice = recovering ? '通话恢复超时，请重新拨打'
      : (pc && iceTraces.get(pc)?.failureMessage(pc)) || '通话协商未完成，请重新拨打'
    void collectAudioStats().then(log => reportMicDiagnostic(action, log))
    endCall(true)
    showErrorNotice(notice, 8000)
  }

  // ==================== 通话控制 ====================

  function prepareCallAudioContext() {
    // 来电在后台创建的闲置上下文可能已失效；在接听手势内重建，不能等它恢复才协商。
    if (isIOSDevice() && audioCtx && audioCtx.state !== 'running' && !localStream && !remoteStream) {
      const old = audioCtx
      old.onstatechange = null
      audioCtx = null
      void old.close().catch(() => {})
    }
    void ensureAudioContext()
  }

  /** 给移动网 ICE 和 TURN 回退留出时间，仍受总超时约束。 */
  function startConnectWatchdog() {
    if (connectWatchdog) clearTimeout(connectWatchdog)
    const generation = callGeneration
    const recovering = state.value === 'recovering' || recoveryGeneration > 0
    connectWatchdog = setTimeout(() => {
      if (generation !== callGeneration) return
      if (state.value === 'connecting' || state.value === 'recovering') {
        finishFailedConnection('voice-call-connect-timeout', recovering)
      }
      connectWatchdog = null
    }, recovering ? RECOVERY_TIMEOUT_MS : CONNECT_TIMEOUT_MS)
  }

  /** 主叫：发起通话 */
  async function startCall(targetUserId: number, targetNickname: string, targetAvatar = '') {
    if (isBusy.value) return
    clearError()
    const generation = callGeneration
    isCallInitiator = true
    peerUserId.value = targetUserId
    participantId = createCallParticipantId()
    peerNickname.value = targetNickname
    peerAvatar.value = targetAvatar || useWebSocketStore().onlineUsers.find((user) => Number(user.user_id) === targetUserId)?.avatar || ''
    state.value = 'calling'
    // 在点击手势里先建 AudioContext，iOS 才允许之后 resume（电平表/远端播放依赖它）
    prepareCallAudioContext()
    callIceServers = loadCallIceServers(useWebSocketStore().currentRoomId)
    try {
      await ensureMic()
      if (generation !== callGeneration) return
      void ensureAudioContext()
    } catch (e: any) {
      if (generation !== callGeneration) return
      reset()
      showErrorNotice(e?.message || '无法发起通话', 8000)
      return
    }
    // 主叫等待对方接听时播放回铃
    playRingtone(false)
    useWebSocketStore().voiceInvite(targetUserId, participantId)
  }

  /** 被叫：接听 */
  async function acceptCall() {
    if (state.value !== 'ringing' || acceptingCall) return
    acceptingCall = true
    const generation = callGeneration
    clearError()
    stopRingtone()
    // 在点击手势里先建 AudioContext
    prepareCallAudioContext()
    try {
      await ensureMic()
      if (generation !== callGeneration) return
      const iceServers = await (callIceServers ?? loadCallIceServers(useWebSocketStore().currentRoomId))
      if (generation !== callGeneration) return
      // 先准备接收 offer 的连接，最后才通知主叫开始协商。
      pc = createPeer(iceServers)
      addLocalTracks(pc)
      if (ringTimeoutTimer) { clearTimeout(ringTimeoutTimer); ringTimeoutTimer = null }
      state.value = 'connecting'
      startConnectWatchdog()
      useWebSocketStore().voiceAccept(callId.value, participantId)
      persistCallSnapshot()
      void ensureAudioContext()
    } catch (e: any) {
      if (generation !== callGeneration) return
      const failedCallId = callId.value
      reset()
      useWebSocketStore().voiceDecline(failedCallId)
      showErrorNotice(e?.message || '无法接听通话', 8000)
    } finally {
      if (generation === callGeneration) acceptingCall = false
    }
  }

  /**
   * 把本地轨道直接加入 PeerConnection
   * 不做 Web Audio 二次加工：AudioContext 在 iOS 上被挂起时会让发送流变成静音，
   * 回声消除/降噪已经在 getUserMedia 约束里处理。
   */
  function addLocalTracks(conn: RTCPeerConnection) {
    if (!localStream) return
    localStream.getTracks().forEach((track) => {
      const sender = conn.addTrack(track, localStream!)
      if (track.kind === 'audio') {
        voiceAudioTracks.set(conn, track)
        voiceAudioSenders.set(conn, sender)
        if (muted.value) syncMutedSender(conn, localStream)
      }
    })
  }

  /**
   * 闭麦通过发送器摘轨实现，不切 track.enabled：
   * - 即使 Safari 仍向禁用轨送数据，sender 没有轨道也不会把麦克风发给对方；
   * - 避免 iOS 切换 enabled 触发音频单元异常噪音；
   * - 开麦时恢复当前仍存活的原麦克风轨。
   */
  function syncMutedSender(
    conn: RTCPeerConnection | null = pc,
    stream: MediaStream | null = localStream,
  ) {
    const request = ++muteSyncRequest
    const track = stream?.getAudioTracks()[0]
    const sender = conn ? voiceAudioSenders.get(conn) : undefined
    if (!conn || !track || !sender) return
    muteSyncChain = muteSyncChain.then(async () => {
      if (request !== muteSyncRequest || pc !== conn || localStream !== stream) return
      if (muted.value) {
        try {
          await sender.replaceTrack(null)
        } catch {
          if (pc === conn && localStream === stream && muted.value) track.enabled = false
        }
        return
      }
      track.enabled = true
      try {
        await sender.replaceTrack(track)
      } catch {
        if (pc === conn && localStream === stream && !muted.value) {
          showErrorNotice('恢复麦克风失败，请重新点按开麦', 5000)
        }
      }
    }).catch(() => {})
  }

  /** 刷新恢复时只重建 PeerConnection，保留仍在工作的麦克风采集链。 */
  function replacePeerForResume(iceServers: RTCIceServer[]): RTCPeerConnection {
    callGeneration++
    pendingCandidates = []
    signalChain = Promise.resolve()
    iceRecoveryAttempted = false
    clearIceRecoveryTimer()
    clearIceCandidateScanTimer()
    if (connectWatchdog) {
      clearTimeout(connectWatchdog)
      connectWatchdog = null
    }
    screenShare.resetForReconnect()
    if (pc) {
      try {
        pc.ontrack = null
        pc.ondatachannel = null
        pc.onicecandidate = null
        pc.onicecandidateerror = null
        pc.onconnectionstatechange = null
        pc.oniceconnectionstatechange = null
        pc.close()
      } catch {}
    }
    const conn = createPeer(iceServers)
    pc = conn
    peerResumeGenerations.set(conn, recoveryGeneration)
    addLocalTracks(conn)
    return conn
  }

  /**
   * 确保 AudioContext 已创建并处于 running 状态
   * 用于远端 Web Audio 播放、耳返和本地电平表
   */
  async function ensureAudioContext(): Promise<AudioContext | null> {
    try {
      if (!audioCtx || audioCtx.state === 'closed') {
        const Ctx = window.AudioContext || (window as any).webkitAudioContext
        if (!Ctx) return null
        // 使用设备原生采样率，避免为耳返强制切换采样率；旧 Safari 不接受选项时回退。
        try { audioCtx = new Ctx({ latencyHint: 'interactive' }) }
        catch { audioCtx = new Ctx() }
        const context = audioCtx!
        context.onstatechange = () => {
          if (audioCtx !== context) return
          syncRemotePlaybackRoute()
          if (context.state === 'running') { remotePlayBlocked.value = false; audioRebuildAttempted = false }
          else if (isActive.value) recoverAudio()
        }
      }
      if (audioCtx.state !== 'running' && audioCtx.state !== 'closed') {
        await resumeAudioContext(audioCtx)
      }
      return audioCtx
    } catch (e) {
      return null
    }
  }

  /** 被叫：拒接 */
  function declineCall() {
    if (state.value !== 'ringing') return
    useWebSocketStore().voiceDecline(callId.value)
    reset()
  }

  /** 挂断（双方通用）；notify=false 用于对方已挂断时避免回发 */
  function endCall(notify = true) {
    if (state.value === 'idle' && !peerUserId.value) {
      reset()
      return
    }
    const wasActive = state.value === 'active'
    const dur = wasActive && startedAt.value ? Math.floor((Date.now() - startedAt.value) / 1000) : 0

    if (notify) {
      const ws = useWebSocketStore()
      if (state.value === 'ringing') ws.voiceDecline(callId.value)
      else ws.voiceEnd(callId.value)
    }
    reset()

    // 主动挂断后给个本地提示，避免界面突然消失显得突兀
    if (wasActive && dur > 0) {
      showErrorNotice(`通话结束  ${formatDuration(dur)}`, 3000)
    }
  }

  /**
   * 闭麦不切换 track.enabled（iOS Safari 18 对禁用音轨存在异常发送/底噪问题），
   * 改为摘掉 RTCRtpSender 的发送轨；同时立即断开耳返和本地电平采集。
   * 开麦时把仍然存活的原麦克风轨接回发送器并恢复耳返偏好。
   */
  function toggleMute() {
    if (!localStream) return
    muted.value = !muted.value
    const stream = localStream
    if (muted.value) {
      if (micRecoveryTimer) { clearTimeout(micRecoveryTimer); micRecoveryTimer = null }
      sidetoneRequest++
      releaseSidetoneGraph(false)
      resetLocalMeterSource()
    } else {
      for (const track of stream.getAudioTracks()) track.enabled = true
      if (inputChangeWhileMuted) {
        inputChangeWhileMuted = false
        void handleDeviceChange()
      } else {
        void recoverMicrophone()
      }
      if (sidetone.value) void startSidetoneGraph()
    }
    syncMutedSender(pc, stream)
    persistCallSnapshot()
    void collectAudioStats().then((log) => reportMicDiagnostic('voice-call-mute-state', log))
  }

  /**
   * 扬声器开关 = 静音/恢复对方的声音
   * 手机浏览器不提供听筒切换 API（系统级路由，网页无权控制），
   * 所以这个按钮只做静音远端，用 Web Audio gain 保证全平台可靠生效
   */
  function toggleSpeaker() {
    speakerMuted.value = !speakerMuted.value
    setRemoteVolume(speakerMuted.value ? 0 : remoteGainValue.value)
    outputLabel.value = speakerMuted.value ? '对方声音已关闭' : ''
    persistCallSnapshot()
  }

  /**
   * 耳返开关：把本地麦克风回放给自己
   * 注意：不戴耳机时会产生啸叫（麦克风拾到扬声器输出），建议仅耳机场景使用
   */
  function clearSidetoneFade() {
    if (sidetoneFadeTimer) { clearTimeout(sidetoneFadeTimer); sidetoneFadeTimer = null }
    fadingSidetone?.disconnect()
    fadingSidetone = null
  }

  function releaseSidetoneGraph(fade: boolean) {
    clearSidetoneFade()
    const previous = sidetoneGraph
    sidetoneGraph = null
    if (!previous) return
    const ctx = previous.volume.context
    if (fade && ctx.state === 'running') {
      previous.volume.gain.setTargetAtTime(0, ctx.currentTime, 0.004)
      fadingSidetone = previous
      sidetoneFadeTimer = setTimeout(clearSidetoneFade, 35)
    } else previous.disconnect()
  }

  async function startSidetoneGraph() {
    if (muted.value || !sidetone.value) return
    const request = ++sidetoneRequest
    const stream = localStream
    const ctx = await ensureAudioContext()
    if (request !== sidetoneRequest || localStream !== stream || !sidetone.value || muted.value) return
    if (!ctx || ctx.state !== 'running' || !stream) {
      releaseSidetoneGraph(false)
      sidetone.value = false
      processingError.value = '耳返暂不可用，请重新点按开启'
      return
    }
    try {
      const source = localMicSource(ctx, stream)
      const next = connectSidetone(source, sidetoneTone.value, sidetoneSpace.value)
      releaseSidetoneGraph(true)
      sidetoneGraph = next
      next.volume.gain.setTargetAtTime(sidetoneVolume.value, ctx.currentTime, 0.004)
    } catch {
      if (sidetoneGraph) {
        sidetoneTone.value = sidetoneGraph.tone
        processingError.value = '未能切换耳返音色，已保留原耳返'
      } else if (sidetoneTone.value !== 'natural') {
        sidetoneTone.value = 'natural'
        processingError.value = '当前设备不支持此音色，已切换到原声耳返'
        await startSidetoneGraph()
      } else {
        sidetone.value = false
        processingError.value = '当前设备未能开启耳返'
      }
    }
  }

  function stopSidetone(fade: boolean) {
    sidetone.value = false
    sidetoneRequest++
    releaseSidetoneGraph(fade)
  }

  async function toggleSidetone() {
    if (sidetone.value) return stopSidetone(true)
    processingError.value = ''
    sidetone.value = true
    await startSidetoneGraph()
  }

  async function setSidetoneTone(tone: SidetoneTone) {
    if (tone === sidetoneTone.value || !['natural', 'warm', 'studio'].includes(tone)) return
    sidetoneTone.value = tone
    if (sidetone.value && !muted.value) await startSidetoneGraph()
  }

  function setSidetoneSpace(value: number) {
    if (!Number.isFinite(value)) return
    sidetoneSpace.value = Math.max(0, Math.min(1, value))
    sidetoneGraph?.setSpace(sidetoneSpace.value)
  }

  function setSidetoneVolume(value: number) {
    if (!Number.isFinite(value)) return
    sidetoneVolume.value = Math.max(0, Math.min(1, value))
    const volume = sidetoneGraph?.volume
    if (volume) volume.gain.setTargetAtTime(sidetoneVolume.value, volume.context.currentTime, 0.01)
  }

  /** 标记通话为 active（供 UI 兜底调用） */
  function markActive() {
    // Safari 等浏览器要求音频上下文在用户手势后恢复
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {})
    }
    if (state.value === 'connecting' || state.value === 'calling') {
      if (connectWatchdog) {
        clearTimeout(connectWatchdog)
        connectWatchdog = null
      }
      state.value = 'active'
      if (!startedAt.value) startedAt.value = Date.now()
      scheduleAudioStats()
      stopRingtone()
      persistCallSnapshot()
      if (pc) attachVoiceTrack(pc)
    }
  }

  function queueVoiceSignal(conn: RTCPeerConnection, payload: VoiceSignalPayload, generation: number) {
    signalChain = signalChain.then(() => handleVoiceSignal(conn, payload, generation)).catch((error) => {
      if (pc !== conn || generation !== callGeneration) return
      console.warn('[VoiceCall] signalling failed', error)
      void reportMicDiagnostic('voice-call-signal-failed', `type=${payload.type} signaling=${conn.signalingState} ice=${conn.iceConnectionState}`, error)
      if (payload.type !== 'candidate') {
        endCall(true)
        showErrorNotice('通话协商失败，请重新呼叫', 8000)
      }
    })
    return signalChain
  }

  async function prepareResumedPeer(asOfferer: boolean, resumingCallId: string, generation: number): Promise<void> {
    const preparationCallGeneration = callGeneration
    const isCurrent = () => resumingCallId === callId.value && generation === recoveryGeneration
    try {
      const [iceServers] = await Promise.all([
        loadCallIceServers(useWebSocketStore().currentRoomId),
        ensureMic(),
      ])
      if (preparationCallGeneration !== callGeneration || !isCurrent()) return
      const conn = replacePeerForResume(iceServers)
      state.value = 'connecting'
      startConnectWatchdog()
      const callCycle = callGeneration
      if (asOfferer) {
        screenShare.addToOffer(conn)
        await screenShare.restoreTracks()
        if (pc !== conn || !isCurrent()) return
        const offer = await conn.createOffer()
        if (pc !== conn || !isCurrent()) return
        await conn.setLocalDescription(offer)
        if (pc !== conn || !isCurrent()) return
        sendVoiceDescription(conn, 'offer')
      }
      resumePreparing = false
      const queuedSignals = pendingResumeSignals.filter((payload) => {
        const payloadGeneration = Number(payload.resume_generation) || 0
        return !payloadGeneration || payloadGeneration === generation
      })
      pendingResumeSignals = []
      for (const payload of queuedSignals) queueVoiceSignal(conn, payload, callCycle)
    } catch (error) {
      if (!isCurrent()) return
      resumePreparing = false
      pendingResumeSignals = []
      endCall(true)
      showErrorNotice(error instanceof Error ? error.message : '恢复通话失败', 8000)
    }
  }

  // ==================== 信令事件 ====================

  function bindEvents() {
    if (bound) return
    bound = true
    bindDeviceChange()
    observeAudioInterruption(() => {
      if (isBusy.value) remotePlayBlocked.value = true
    }, recoverAudio)
    document.addEventListener('visibilitychange', recoverAudio)
    window.addEventListener('pageshow', recoverAudio)
    window.addEventListener('pagehide', persistCallSnapshot)
    const ws = useWebSocketStore()

    // 收到呼叫
    ws.setOnVoiceInvited(async (data) => {
      if (isBusy.value) {
        ws.voiceDecline(data.call_id)
        return
      }
      isCallInitiator = false
      peerUserId.value = data.from_user_id
      participantId = createCallParticipantId()
      peerNickname.value = data.from_nickname
      peerAvatar.value = data.from_avatar || ws.onlineUsers.find((user) => Number(user.user_id) === Number(data.from_user_id))?.avatar || ''
      callId.value = data.call_id || ''
      state.value = 'ringing'
      callIceServers = loadCallIceServers(ws.currentRoomId)
      clearError()
      // 提前准备 AudioContext，接听后立即可用
      void ensureAudioContext()
      playRingtone(true)
      // 本地兜底：35 秒未处理自动收起
      ringTimeoutTimer = setTimeout(() => {
        if (state.value === 'ringing') {
          ws.voiceDecline(callId.value)
          reset()
          showErrorNotice('未接听已自动取消', 5000)
        }
      }, RING_TIMEOUT_MS)
    })

    // 对方接听 → 主叫发 offer
    ws.setOnVoiceAccepted(async (data) => {
      if (Number(data.by_user_id) === Number(ws.currentUserId) && data.call_id === callId.value) {
        reset()
        return
      }
      if (state.value !== 'calling') return
      stopRingtone()
      peerNickname.value = data.by_nickname || peerNickname.value
      peerAvatar.value = data.by_avatar || peerAvatar.value
      callId.value = data.call_id || callId.value
      state.value = 'connecting'
      persistCallSnapshot()
      const generation = callGeneration
      startConnectWatchdog()
      try {
        const iceServers = await (callIceServers ?? loadCallIceServers(ws.currentRoomId))
        if (generation !== callGeneration) return
        const conn = createPeer(iceServers)
        pc = conn
        addLocalTracks(conn)
        screenShare.addToOffer(conn)
        void ensureAudioContext()
        const offer = await conn.createOffer()
        if (generation !== callGeneration || pc !== conn) return
        await conn.setLocalDescription(offer)
        if (generation !== callGeneration || pc !== conn) return
        sendVoiceDescription(conn, 'offer')
        persistCallSnapshot()
      } catch (e: any) {
        if (generation !== callGeneration) return
        endCall(true)
        showErrorNotice('建立连接失败', 8000)
      }
    })

    ws.setOnVoiceDeclined((data) => {
      if (state.value !== 'calling' && state.value !== 'ringing') return
      if (data.call_id && callId.value && data.call_id !== callId.value) return
      if (Number(data.by_user_id) === Number(ws.currentUserId)) {
        reset()
        return
      }
      reset()
      showErrorNotice(`${data.by_nickname || '对方'} 已拒绝`, 3000)
    })

    ws.setOnVoiceSignal((data) => {
      const conn = pc
      if (data.call_id && data.call_id !== callId.value) return
      if (Number(data.from_user_id) !== peerUserId.value) return
      const payload = data.payload as VoiceSignalPayload
      if (!payload || !['offer', 'answer', 'candidate'].includes(payload.type)) return
      const payloadGeneration = Number(payload.resume_generation) || 0
      if (recoveryGeneration && payloadGeneration !== recoveryGeneration) return
      if (resumePreparing) {
        pendingResumeSignals.push(payload)
        return
      }
      if (!conn) return
      return queueVoiceSignal(conn, payload, callGeneration)
    })

    // 对方挂断 / 掉线
    ws.setOnVoiceEnded((data) => {
      if (!isBusy.value || (data.call_id && callId.value && data.call_id !== callId.value)) return
      let reason = '通话已结束'
      if (data.reason === 'disconnected') reason = '对方已掉线'
      else if (data.reason === 'left_room') reason = '对方已离开房间'
      else if (data.reason === 'resume_timeout' || data.reason === 'resume_expired') reason = '通话恢复超时，请重新拨打'
      else if (data.reason === 'hangup') reason = `通话已结束${data.duration ? `  ${formatDuration(data.duration)}` : ''}`

      reset()
      showErrorNotice(reason, 3000)
    })

    ws.setOnVoiceTimeout((data) => {
      if (data.call_id && callId.value && data.call_id !== callId.value) return
      if (state.value === 'calling' || state.value === 'ringing') {
        reset()
        showErrorNotice('对方无应答', 3000)
      }
    })

    ws.setOnVoiceBusy((data) => {
      reset()
      showErrorNotice(data.msg || '对方正在通话中', 3000)
    })

    ws.setOnVoicePeerReconnecting((data) => {
      if (!callId.value || data.call_id !== callId.value || Number(data.user_id) !== peerUserId.value
        || !['connecting', 'recovering', 'active'].includes(state.value)) return
      state.value = 'recovering'
      showErrorNotice(`${data.nickname || '对方'}正在重新连接通话…`, 0)
      startConnectWatchdog()
    })

    ws.setOnVoiceResumed((data) => {
      const generation = Number(data.resume_generation)
      if (!callId.value || data.call_id !== callId.value || !(generation > recoveryGeneration)
        || !['connecting', 'recovering', 'active'].includes(state.value)) return
      startedAt.value = data.started_at || startedAt.value
      recoveryGeneration = generation
      state.value = 'recovering'
      showErrorNotice('正在恢复通话…', 0)
      resumeAttemptedFor = `${data.call_id}:${ws.connectionSessionId}`
      resumePreparing = true
      pendingResumeSignals = []
      startConnectWatchdog()
      const asOfferer = Number(data.resume_user_id) === Number(ws.currentUserId)
      isCallInitiator = asOfferer
      return prepareResumedPeer(asOfferer, data.call_id, generation)
    })

    function tryResumeCall() {
      const roomId = ws.currentRoomId
      if (!ws.isAuthed || !ws.joinedThisSession || !roomId) return
      if (!['idle', 'connecting', 'recovering', 'active'].includes(state.value)) return
      const snapshot = getCallSnapshot()
      const resumeKey = `${snapshot?.callId || ''}:${ws.connectionSessionId}`
      if (!snapshot
        || Number(snapshot.roomId) !== Number(roomId) || resumeAttemptedFor === resumeKey) return

      resumeAttemptedFor = resumeKey
      callId.value = snapshot.callId
      peerUserId.value = Number(snapshot.peerUserId)
      participantId = snapshot.participantId || createCallParticipantId()
      peerNickname.value = snapshot.peerNickname || '对方'
      peerAvatar.value = snapshot.peerAvatar || ''
      startedAt.value = snapshot.startedAt || null
      muted.value = snapshot.muted
      speakerMuted.value = snapshot.speakerMuted
      state.value = 'recovering'
      showErrorNotice('正在恢复通话…', 0)
      startConnectWatchdog()
      persistCallSnapshot()
      ws.voiceResume(snapshot.callId, participantId)
    }

    watch(
      [() => ws.isAuthed, () => ws.joinedThisSession, () => ws.currentRoomId],
      tryResumeCall,
      { immediate: true },
    )
  }

  watch(
    () => screenShare.remoteAudioStream.value,
    (stream) => {
      disconnectRemoteScreenAudio()
      if (!stream) return
      if (audioCtx?.state === 'running') syncRemoteScreenAudioGraph(true)
      else void activateRemoteScreenAudio(stream)
    },
    { flush: 'sync' },
  )

  watch(
    [() => screenShare.remoteAudioMuted.value, () => screenShare.remoteAudioVolume.value],
    () => applyRemoteScreenAudioGain(),
    { flush: 'sync' },
  )

  // ==================== 铃声（Web Audio 合成） ====================

  let ringCtx: AudioContext | null = null
  let ringTimer: ReturnType<typeof setInterval> | null = null

  /**
   * @param incoming true=来电铃声（急促双响） false=回铃音（慢速单响）
   */
  function playRingtone(incoming: boolean) {
    stopRingtone()
    try {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext
      if (!Ctx) return
      ringCtx = new Ctx()

      const beep = (freq: number, dur: number, delay: number) => {
        if (!ringCtx) return
        const osc = ringCtx.createOscillator()
        const gain = ringCtx.createGain()
        osc.connect(gain)
        gain.connect(ringCtx.destination)
        osc.frequency.value = freq
        const t0 = ringCtx.currentTime + delay
        gain.gain.setValueAtTime(0.0001, t0)
        gain.gain.exponentialRampToValueAtTime(0.09, t0 + 0.02)
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
        osc.start(t0)
        osc.stop(t0 + dur + 0.02)
      }

      const once = () => {
        if (incoming) {
          beep(880, 0.18, 0)
          beep(880, 0.18, 0.25)
        } else {
          beep(440, 0.35, 0)
        }
      }
      once()
      ringTimer = setInterval(once, incoming ? 2000 : 2500)
    } catch (e) {
      // 铃声失败不影响通话
    }
  }

  function stopRingtone() {
    if (ringTimer) {
      clearInterval(ringTimer)
      ringTimer = null
    }
    if (ringCtx) {
      try {
        ringCtx.close()
      } catch (e) {}
      ringCtx = null
    }
  }

  // ==================== 返回 ====================
  return {
    // 状态
    state,
    peerUserId,
    peerNickname,
    peerAvatar,
    startedAt,
    muted,
    speakerMuted,
    sidetone,
    sidetoneVolume,
    sidetoneTone,
    sidetoneSpace,
    remoteGainValue,
    voiceEnhancement,
    captureModes,
    captureSettings,
    processingBusy,
    processingError,
    localLevel,
    remoteLevel,
    remoteLevelVisible,
    elementPlayback,
    remotePlayBlocked,
    outputLabel,
    inputLabel,
    inputDevices,
    selectedInputDeviceId,
    inputBusy,
    errorMessage,
    duration,
    isBusy,
    isActive,
    screenShareSupported: screenShare.supported,
    screenShareReady: screenShare.ready,
    screenSharePhase: screenShare.phase,
    screenShareError: screenShare.error,
    remoteScreenStream: screenShare.remoteStream,
    remoteScreenAudioStream: screenShare.remoteAudioStream,
    remoteScreenHasAudio: screenShare.remoteHasAudio,
    remoteScreenAudioMuted: screenShare.remoteAudioMuted,
    remoteScreenAudioVolume: screenShare.remoteAudioVolume,
    remoteScreenWebAudioActive,
    screenShareIncludeAudio: screenShare.includeAudio,
    screenShareQuality: screenShare.quality,
    screenShareFrameRate: screenShare.frameRate,
    screenShareActualSettings: screenShare.actualSettings,
    screenShareLocalHasAudio: screenShare.localHasAudio,
    setScreenShareIncludeAudio: screenShare.setIncludeAudio,
    setScreenShareQuality: screenShare.setQuality,
    setScreenShareFrameRate: screenShare.setFrameRate,
    setRemoteScreenAudioVolume: screenShare.setRemoteAudioVolume,
    toggleRemoteScreenAudio: screenShare.toggleRemoteAudio,
    startScreenShare: () => { if (isActive.value) return screenShare.start() },
    stopScreenShare: screenShare.stop,
    // 方法
    bindEvents,
    startCall,
    acceptCall,
    declineCall,
    endCall,
    toggleMute,
    toggleSpeaker,
    toggleSidetone,
    setSidetoneVolume,
    setSidetoneTone,
    setSidetoneSpace,
    setRemoteGain,
    setVoiceEnhancement,
    canAdjustCapture,
    setCaptureProcessing,
    setInputDevice,
    refreshAudioDevices,
    resumeRemotePlayback,
    reset,
    markActive,
    clearError,
  }
})
