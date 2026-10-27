import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { useWebSocketStore } from '@/store/websocket'

/**
 * 语音通话状态机
 * idle     空闲
 * calling  呼叫中（主叫）
 * ringing  响铃中（被叫）
 * connecting 已接听，正在建连
 * active   通话中
 */
export type CallState = 'idle' | 'calling' | 'ringing' | 'connecting' | 'active'

/** 免费 STUN：ICE 会并行尝试，多配几个提高打通率 */
const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.qq.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
]

export const useVoiceCallStore = defineStore('voiceCall', () => {
  const state = ref<CallState>('idle')
  const peerUserId = ref<number | null>(null)
  const peerNickname = ref<string>('')
  const startedAt = ref<number | null>(null)
  const muted = ref(false)
  const errorMessage = ref<string>('')

  let pc: RTCPeerConnection | null = null
  let localStream: MediaStream | null = null
  let bound = false

  /** 通话时长（秒），用于 UI 计时 */
  const duration = computed(() => {
    if (!startedAt.value) return 0
    return Math.floor((Date.now() - startedAt.value) / 1000)
  })

  const isBusy = computed(() => state.value !== 'idle')

  function reset() {
    cleanupPeer()
    state.value = 'idle'
    peerUserId.value = null
    peerNickname.value = ''
    startedAt.value = null
    muted.value = false
  }

  function cleanupPeer() {
    if (pc) {
      try {
        pc.ontrack = null
        pc.onicecandidate = null
        pc.onconnectionstatechange = null
        pc.close()
      } catch (e) {
        // 忽略关闭异常
      }
      pc = null
    }
    if (localStream) {
      localStream.getTracks().forEach((t) => t.stop())
      localStream = null
    }
    // 移除可能残留的远端音频节点
    const el = document.getElementById('voice-call-audio')
    if (el) el.remove()
  }

  /** 申请麦克风；失败时抛出可读错误 */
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
        },
        video: false,
      })
      return localStream
    } catch (e: any) {
      if (e?.name === 'NotAllowedError') throw new Error('麦克风权限被拒绝，请在浏览器设置中允许')
      if (e?.name === 'NotFoundError') throw new Error('未检测到麦克风设备')
      throw new Error('无法访问麦克风')
    }
  }

  /** 创建 PeerConnection 并挂好事件 */
  function createPeer(): RTCPeerConnection {
    const conn = new RTCPeerConnection({ iceServers: ICE_SERVERS })

    conn.onicecandidate = (ev) => {
      if (ev.candidate) {
        useWebSocketStore().voiceSignal({ type: 'candidate', candidate: ev.candidate.toJSON() })
      }
    }

    conn.ontrack = (ev) => {
      // 远端音频：挂到一个 audio 元素上播放
      let audio = document.getElementById('voice-call-audio') as HTMLAudioElement | null
      if (!audio) {
        audio = document.createElement('audio')
        audio.id = 'voice-call-audio'
        audio.autoplay = true
        document.body.appendChild(audio)
      }
      audio.srcObject = ev.streams[0]
      audio.play().catch(() => {
        // 自动播放被拦截：等用户手势；通话场景通常已有手势
      })
    }

    conn.onconnectionstatechange = () => {
      if (conn.connectionState === 'failed' || conn.connectionState === 'disconnected') {
        errorMessage.value = '连接中断'
        endCall(true)
      }
    }

    return conn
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
    useWebSocketStore().voiceInvite(targetUserId)
  }

  /** 被叫：接听 */
  async function acceptCall() {
    if (state.value !== 'ringing') return
    errorMessage.value = ''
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
    // 被叫先准备好 peer，等待主叫发 offer
    pc = createPeer()
    localStream!.getTracks().forEach((t) => pc!.addTrack(t, localStream!))
  }

  /** 被叫：拒接 */
  function declineCall() {
    if (state.value !== 'ringing') return
    useWebSocketStore().voiceDecline()
    reset()
  }

  /** 挂断（双方通用） */
  function endCall(notify = true) {
    if (notify && state.value !== 'idle') {
      useWebSocketStore().voiceEnd()
    }
    reset()
  }

  /** 静音切换 */
  function toggleMute() {
    if (!localStream) return
    muted.value = !muted.value
    localStream.getAudioTracks().forEach((t) => (t.enabled = !muted.value))
  }

  // ==================== 信令事件绑定 ====================

  function bindEvents() {
    if (bound) return
    bound = true
    const ws = useWebSocketStore()

    // 收到呼叫
    ws.setOnVoiceInvited(async (data) => {
      if (isBusy.value) {
        // 已在通话中，自动拒绝
        ws.voiceDecline()
        return
      }
      peerUserId.value = data.from_user_id
      peerNickname.value = data.from_nickname
      state.value = 'ringing'
      errorMessage.value = ''
      playRingtone()
    })

    // 对方接听：主叫开始发 offer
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
      } catch (e) {
        errorMessage.value = '建立连接失败'
        endCall(true)
      }
    })

    // 对方拒接
    ws.setOnVoiceDeclined((data) => {
      errorMessage.value = `${data.by_nickname || '对方'} 已拒绝`
      reset()
    })

    // 收到 SDP / ICE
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
        // 早到的 candidate 可能失败，忽略即可
      }
    })

    // 通话结束
    ws.setOnVoiceEnded(() => {
      stopRingtone()
      reset()
    })

    // 呼叫超时
    ws.setOnVoiceTimeout(() => {
      if (state.value === 'calling') {
        errorMessage.value = '对方无应答'
        reset()
      }
    })

    // 忙线
    ws.setOnVoiceBusy((data) => {
      errorMessage.value = data.msg || '对方正在通话中'
      reset()
    })
  }

  // ==================== 铃声（Web Audio 合成，无需音频文件） ====================

  let ringCtx: AudioContext | null = null
  let ringTimer: ReturnType<typeof setInterval> | null = null

  function playRingtone() {
    stopRingtone()
    try {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext
      if (!Ctx) return
      ringCtx = new Ctx()
      const beep = () => {
        if (!ringCtx) return
        const osc = ringCtx.createOscillator()
        const gain = ringCtx.createGain()
        osc.connect(gain)
        gain.connect(ringCtx.destination)
        osc.frequency.value = 440
        gain.gain.setValueAtTime(0.0001, ringCtx.currentTime)
        gain.gain.exponentialRampToValueAtTime(0.08, ringCtx.currentTime + 0.02)
        gain.gain.exponentialRampToValueAtTime(0.0001, ringCtx.currentTime + 0.4)
        osc.start()
        osc.stop(ringCtx.currentTime + 0.42)
      }
      beep()
      ringTimer = setInterval(beep, 1200)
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

  // 连接建立后标记为 active
  function markActive() {
    if (state.value === 'connecting') {
      state.value = 'active'
      startedAt.value = Date.now()
      stopRingtone()
    }
  }

  return {
    // 状态
    state,
    peerUserId,
    peerNickname,
    startedAt,
    muted,
    errorMessage,
    duration,
    isBusy,
    // 方法
    bindEvents,
    startCall,
    acceptCall,
    declineCall,
    endCall,
    toggleMute,
    reset,
    markActive,
  }
})
