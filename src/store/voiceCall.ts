import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { useWebSocketStore } from '@/store/websocket'

/**
 * 语音通话状态机
 * idle        空闲
 * calling     呼叫中（主叫，等待对方接听）
 * ringing     响铃中（被叫，等待自己接听）
 * connecting  已接听，正在建立音视频通道
 * active      通话中
 */
export type CallState = 'idle' | 'calling' | 'ringing' | 'connecting' | 'active'

/** 免费 STUN：ICE 会并行尝试，多配几个提高打通率 */
const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.qq.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
]

/** 对方来电超时（服务端也会在 30s 后取消，这里做本地兜底） */
const RING_TIMEOUT_MS = 35000

/** 秒 → mm:ss */
function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export const useVoiceCallStore = defineStore('voiceCall', () => {
  const state = ref<CallState>('idle')
  const peerUserId = ref<number | null>(null)
  const peerNickname = ref<string>('')
  const startedAt = ref<number | null>(null)

  /** 麦克风静音 */
  const muted = ref(false)
  /** 扬声器静音（把远端音量调 0） */
  const speakerMuted = ref(false)
  /** 当前使用的输出设备名（用于 UI 提示） */
  const outputLabel = ref<string>('')
  /** 当前使用的麦克风设备名 */
  const inputLabel = ref<string>('')
  const errorMessage = ref<string>('')

  let pc: RTCPeerConnection | null = null
  let localStream: MediaStream | null = null
  let remoteAudioEl: HTMLAudioElement | null = null
  let ringTimeoutTimer: ReturnType<typeof setTimeout> | null = null
  let connectWatchdog: ReturnType<typeof setTimeout> | null = null
  let bound = false

  const isBusy = computed(() => state.value !== 'idle')
  const isActive = computed(() => state.value === 'active')

  /** 通话时长（秒） */
  const duration = computed(() => {
    if (!startedAt.value) return 0
    return Math.floor((Date.now() - startedAt.value) / 1000)
  })

  // ==================== 清理 ====================

  function cleanupPeer() {
    if (pc) {
      try {
        pc.ontrack = null
        pc.onicecandidate = null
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
    if (remoteAudioEl) {
      try {
        remoteAudioEl.srcObject = null
        remoteAudioEl.remove()
      } catch (e) {}
      remoteAudioEl = null
    }
    if (ringTimeoutTimer) {
      clearTimeout(ringTimeoutTimer)
      ringTimeoutTimer = null
    }
    stopRingtone()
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
    startedAt.value = null
    muted.value = false
    speakerMuted.value = false
    outputLabel.value = ''
    inputLabel.value = ''
  }

  /** 清空提示 */
  function clearError() {
    errorMessage.value = ''
  }

  // ==================== 设备 ====================

  /**
   * 申请麦克风（优先使用耳机麦克风）
   * 浏览器会优先选择默认设备；如果接了耳机，系统默认通常就是耳机
   */
  async function ensureMic(): Promise<MediaStream> {
    if (localStream) return localStream
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('当前浏览器不支持语音通话')
    }
    try {
      localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          // 尝试让浏览器优先选耳机/外接设备
          channelCount: 1,
        },
        video: false,
      })
      const track = localStream.getAudioTracks()[0]
      if (track) {
        inputLabel.value = track.label || '默认麦克风'
      }
      return localStream
    } catch (e: any) {
      if (e?.name === 'NotAllowedError') throw new Error('麦克风权限被拒绝，请在浏览器设置中允许')
      if (e?.name === 'NotFoundError') throw new Error('未检测到麦克风设备')
      if (e?.name === 'NotReadableError') throw new Error('麦克风被其他程序占用')
      throw new Error('无法访问麦克风')
    }
  }

  /**
   * 把远端音频接到 audio 元素并强制走默认输出设备（跟随系统，插耳机自动走耳机）
   */
  function attachRemoteAudio(stream: MediaStream) {
    if (!remoteAudioEl) {
      const el = document.createElement('audio')
      el.autoplay = true
      el.setAttribute('playsinline', 'true')
      el.style.display = 'none'
      document.body.appendChild(el)
      remoteAudioEl = el
    }
    remoteAudioEl.srcObject = stream
    remoteAudioEl.volume = speakerMuted.value ? 0 : 1
    remoteAudioEl.play().catch(() => {
      // 自动播放被拦截：通话场景一般已有用户手势，失败也无妨
    })
    updateOutputLabel()
  }

  /** 读取当前音频输出设备名（仅支持 setSinkId 的浏览器可枚举） */
  async function updateOutputLabel() {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices()
      const outputs = devices.filter((d) => d.kind === 'audiooutput')
      if (outputs.length === 0) {
        outputLabel.value = '系统默认输出'
        return
      }
      // 无法可靠拿到“当前正在使用”的输出，只在标签里提示默认设备
      const def = outputs.find((d) => d.deviceId === 'default') || outputs[0]
      outputLabel.value = def.label || '系统默认输出'
      // 若浏览器支持 setSinkId 且是默认设备，主动设置一次
      if (remoteAudioEl && typeof (remoteAudioEl as any).setSinkId === 'function' && def.deviceId) {
        // 不指定具体设备，交给系统默认，耳机插入时会自动切换
      }
    } catch (e) {
      outputLabel.value = '系统默认输出'
    }
  }

  // ==================== PeerConnection ====================

  function createPeer(): RTCPeerConnection {
    const conn = new RTCPeerConnection({ iceServers: ICE_SERVERS })

    conn.onicecandidate = (ev) => {
      if (ev.candidate) {
        useWebSocketStore().voiceSignal({ type: 'candidate', candidate: ev.candidate.toJSON() })
      }
    }

    conn.ontrack = (ev) => {
      const [stream] = ev.streams
      if (stream) attachRemoteAudio(stream)
    }

    // 关键：连接真正建立后切换到 active（修复一直显示"连接中"）
    conn.onconnectionstatechange = () => {
      const s = conn.connectionState
      if (s === 'connected') {
        if (connectWatchdog) {
          clearTimeout(connectWatchdog)
          connectWatchdog = null
        }
        if (state.value === 'connecting') {
          state.value = 'active'
          startedAt.value = Date.now()
        }
        stopRingtone()
      } else if (s === 'failed') {
        errorMessage.value = '连接失败，可能是网络限制'
        endCall(true)
      }
    }

    // 兜底：部分浏览器 connected 状态延迟，用 iceConnectionState 辅助判断
    conn.oniceconnectionstatechange = () => {
      if (conn.iceConnectionState === 'connected' || conn.iceConnectionState === 'completed') {
        if (connectWatchdog) {
          clearTimeout(connectWatchdog)
          connectWatchdog = null
        }
        if (state.value === 'connecting') {
          state.value = 'active'
          startedAt.value = Date.now()
        }
        stopRingtone()
      } else if (conn.iceConnectionState === 'failed') {
        errorMessage.value = '网络不通，无法建立音频通道'
        endCall(true)
      }
    }

    return conn
  }

  // ==================== 通话控制 ====================

  /** 建连看门狗：15 秒还没连上就提示网络问题 */
  function startConnectWatchdog() {
    if (connectWatchdog) clearTimeout(connectWatchdog)
    connectWatchdog = setTimeout(() => {
      if (state.value === 'connecting') {
        errorMessage.value = '连接超时，可能双方网络限制（可尝试换网络后重拨）'
        endCall(true)
      }
      connectWatchdog = null
    }, 15000)
  }

  /** 主叫：发起通话 */
  async function startCall(targetUserId: number, targetNickname: string) {
    if (isBusy.value) return
    errorMessage.value = ''
    try {
      await ensureMic()
    } catch (e: any) {
      errorMessage.value = e.message
      return
    }
    peerUserId.value = targetUserId
    peerNickname.value = targetNickname
    state.value = 'calling'
    // 主叫等待对方接听时播放回铃
    playRingtone(false)
    useWebSocketStore().voiceInvite(targetUserId)
  }

  /** 被叫：接听 */
  async function acceptCall() {
    if (state.value !== 'ringing') return
    errorMessage.value = ''
    stopRingtone()
    try {
      await ensureMic()
    } catch (e: any) {
      errorMessage.value = e.message
      useWebSocketStore().voiceDecline()
      reset()
      return
    }
    state.value = 'connecting'
    useWebSocketStore().voiceAccept()
    // 被叫先建好 peer，等主叫的 offer
    pc = createPeer()
    localStream!.getTracks().forEach((t) => pc!.addTrack(t, localStream!))
    startConnectWatchdog()
  }

  /** 被叫：拒接 */
  function declineCall() {
    if (state.value !== 'ringing') return
    useWebSocketStore().voiceDecline()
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
      useWebSocketStore().voiceEnd()
    }
    reset()

    // 主动挂断后给个本地提示，避免界面突然消失显得突兀
    if (wasActive && dur > 0) {
      errorMessage.value = `通话结束  ${formatDuration(dur)}`
      setTimeout(() => {
        if (state.value === 'idle') errorMessage.value = ''
      }, 3000)
    }
  }

  /** 开关麦克风 */
  function toggleMute() {
    if (!localStream) return
    muted.value = !muted.value
    localStream.getAudioTracks().forEach((t) => {
      t.enabled = !muted.value
    })
  }

  /** 开关扬声器（远端音量） */
  function toggleSpeaker() {
    speakerMuted.value = !speakerMuted.value
    if (remoteAudioEl) {
      remoteAudioEl.volume = speakerMuted.value ? 0 : 1
    }
  }

  /** 标记通话为 active（供 UI 兜底调用） */
  function markActive() {
    if (state.value === 'connecting' || state.value === 'calling') {
      if (connectWatchdog) {
        clearTimeout(connectWatchdog)
        connectWatchdog = null
      }
      state.value = 'active'
      if (!startedAt.value) startedAt.value = Date.now()
      stopRingtone()
    }
  }

  // ==================== 信令事件 ====================

  function bindEvents() {
    if (bound) return
    bound = true
    const ws = useWebSocketStore()

    // 收到呼叫
    ws.setOnVoiceInvited(async (data) => {
      if (isBusy.value) {
        ws.voiceDecline()
        return
      }
      peerUserId.value = data.from_user_id
      peerNickname.value = data.from_nickname
      state.value = 'ringing'
      errorMessage.value = ''
      playRingtone(true)
      // 本地兜底：35 秒未处理自动收起
      ringTimeoutTimer = setTimeout(() => {
        if (state.value === 'ringing') {
          ws.voiceDecline()
          errorMessage.value = '未接听已自动取消'
          reset()
        }
      }, RING_TIMEOUT_MS)
    })

    // 对方接听 → 主叫发 offer
    ws.setOnVoiceAccepted(async (data) => {
      if (state.value !== 'calling') return
      stopRingtone()
      peerNickname.value = data.by_nickname || peerNickname.value
      state.value = 'connecting'
      try {
        pc = createPeer()
        localStream!.getTracks().forEach((t) => pc!.addTrack(t, localStream!))
        const offer = await pc.createOffer()
        await pc.setLocalDescription(offer)
        ws.voiceSignal({ type: 'offer', sdp: pc.localDescription })
        startConnectWatchdog()
      } catch (e: any) {
        errorMessage.value = '建立连接失败'
        endCall(true)
      }
    })

    ws.setOnVoiceDeclined((data) => {
      errorMessage.value = `${data.by_nickname || '对方'} 已拒绝`
      reset()
      // 保留提示 3 秒后清空
      setTimeout(() => {
        if (state.value === 'idle') errorMessage.value = ''
      }, 3000)
    })

    ws.setOnVoiceSignal(async (data) => {
      if (!pc) return
      const payload = data.payload as any
      try {
        if (payload?.type === 'offer') {
          await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp))
          const answer = await pc.createAnswer()
          await pc.setLocalDescription(answer)
          ws.voiceSignal({ type: 'answer', sdp: pc.localDescription })
        } else if (payload?.type === 'answer') {
          await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp))
        } else if (payload?.type === 'candidate') {
          await pc.addIceCandidate(new RTCIceCandidate(payload.candidate))
        }
      } catch (e) {
        // 早到的 candidate 或重复设置会抛错，忽略
      }
    })

    // 对方挂断 / 掉线
    ws.setOnVoiceEnded((data) => {
      let reason = '通话已结束'
      if (data.reason === 'disconnected') reason = '对方已掉线'
      else if (data.reason === 'left_room') reason = '对方已离开房间'
      else if (data.reason === 'hangup') reason = `通话已结束${data.duration ? `  ${formatDuration(data.duration)}` : ''}`

      reset()
      errorMessage.value = reason
      setTimeout(() => {
        if (state.value === 'idle') errorMessage.value = ''
      }, 3000)
    })

    ws.setOnVoiceTimeout(() => {
      if (state.value === 'calling' || state.value === 'ringing') {
        reset()
        errorMessage.value = '对方无应答'
        setTimeout(() => {
          if (state.value === 'idle') errorMessage.value = ''
        }, 3000)
      }
    })

    ws.setOnVoiceBusy((data) => {
      reset()
      errorMessage.value = data.msg || '对方正在通话中'
      setTimeout(() => {
        if (state.value === 'idle') errorMessage.value = ''
      }, 3000)
    })
  }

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

  return {
    // 状态
    state,
    peerUserId,
    peerNickname,
    startedAt,
    muted,
    speakerMuted,
    outputLabel,
    inputLabel,
    errorMessage,
    duration,
    isBusy,
    isActive,
    // 方法
    bindEvents,
    startCall,
    acceptCall,
    declineCall,
    endCall,
    toggleMute,
    toggleSpeaker,
    reset,
    markActive,
    clearError,
  }
})
