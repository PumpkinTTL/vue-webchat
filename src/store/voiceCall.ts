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
  /** 耳返（监听自己的麦克风，建议戴耳机使用，外放会啸叫） */
  const sidetone = ref(false)
  /** 当前使用的输出设备名（用于 UI 提示） */
  const outputLabel = ref<string>('')
  /** 当前使用的麦克风设备名 */
  const inputLabel = ref<string>('')
  const errorMessage = ref<string>('')
  /** 远端增益倍数（1.0 = 原始，最高 5.0） */
  const remoteGainValue = ref(1)

  /**
   * 音质模式
   * voice  ：通话优先（开回声消除 + 降噪，抗噪抗回声）
   * music  ：音质优先（关回声消除 + 降噪，保留人声细节，需戴耳机）
   */
  const audioMode = ref<'voice' | 'music'>('voice')

  /** 只有在 music 模式下才关闭浏览器的自动处理 */
  const echoCancellation = computed(() => audioMode.value === 'voice')
  const noiseSuppression = computed(() => audioMode.value === 'voice')

  let pc: RTCPeerConnection | null = null
  let localStream: MediaStream | null = null
  let remoteAudioEl: HTMLAudioElement | null = null
  /** Web Audio 链路：用于可靠控制远端音量（Safari 对 audio.volume 支持不佳） */
  let audioCtx: AudioContext | null = null
  let remoteSource: MediaStreamAudioSourceNode | null = null
  let remoteGain: GainNode | null = null
  /** 限幅器：增益放大后防削波 */
  let remoteLimiter: DynamicsCompressorNode | null = null
  /** 人声增强 EQ */
  let remoteEQ: BiquadFilterNode | null = null
  /** 发送端处理链节点（用于清理） */
  let sendNodes: AudioNode[] = []
  /** 耳返链路：本地麦克风 → sidetoneGain → 输出 */
  let sidetoneSource: MediaStreamAudioSourceNode | null = null
  let sidetoneGain: GainNode | null = null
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
    // 清理 Web Audio 链路（含耳返）
    try {
      remoteSource?.disconnect()
    } catch (e) {}
    try {
      remoteGain?.disconnect()
    } catch (e) {}
    try {
      remoteLimiter?.disconnect()
    } catch (e) {}
    try {
      remoteEQ?.disconnect()
    } catch (e) {}
    try {
      sidetoneSource?.disconnect()
      sidetoneGain?.disconnect()
    } catch (e) {}
    remoteSource = null
    remoteGain = null
    remoteLimiter = null
    remoteEQ = null
    cleanupSendNodes()
    sidetoneSource = null
    sidetoneGain = null
    if (audioCtx) {
      try {
        audioCtx.close()
      } catch (e) {}
      audioCtx = null
    }
    if (remoteAudioEl) {
      try {
        remoteAudioEl.muted = true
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
    currentSinkId = ''
    state.value = 'idle'
    peerUserId.value = null
    peerNickname.value = ''
    startedAt.value = null
    muted.value = false
    speakerMuted.value = false
    sidetone.value = false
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
          // 外放时必须开（防回声），戴耳机时可关以提升音质
          echoCancellation: echoCancellation.value,
          // 降噪：WebRTC 内置算法会削掉部分人声细节，K 歌场景建议关
          noiseSuppression: noiseSuppression.value,
          // 自动增益会压扁动态范围，唱歌时严重损失表现力，默认关
          autoGainControl: false,
          channelCount: 2,          // 立体声采集（语音房标配）
          sampleRate: 48000,        // 48kHz 采样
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
   * 把远端音频接到播放链路
   * 唯一播放路径：MediaStream → Web Audio(增益 + 限幅) → destination
   * 不使用 <audio> 元素播放，避免与其抢占输出通道导致增益失效
   */
  function attachRemoteAudio(stream: MediaStream) {
    try {
      if (!audioCtx) {
        const Ctx = window.AudioContext || (window as any).webkitAudioContext
        if (Ctx) audioCtx = new Ctx()
      }
      if (!audioCtx) return
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {})

      // 清理旧链路
      try {
        remoteSource?.disconnect()
      } catch (e) {}

      remoteSource = audioCtx.createMediaStreamSource(stream)

      // 人声增强 EQ：轻微提升 2-5kHz 让语音更清晰，衰减低频轰鸣
      if (!remoteEQ) {
        remoteEQ = audioCtx.createBiquadFilter()
        remoteEQ.type = 'peaking'
        remoteEQ.frequency.value = 3000  // 人声清晰度的关键频段
        remoteEQ.Q.value = 1.0
        remoteEQ.gain.value = 2          // +2dB 温和提升，过度会刺耳
      }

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
      remoteLimiter.connect(audioCtx.destination)
    } catch (e) {
      // Web Audio 不可用：退回 audio 元素直接播放（无增益能力）
      if (!remoteAudioEl) {
        const el = document.createElement('audio')
        el.autoplay = true
        el.setAttribute('playsinline', 'true')
        el.style.display = 'none'
        document.body.appendChild(el)
        remoteAudioEl = el
      }
      remoteAudioEl.srcObject = stream
      remoteAudioEl.muted = speakerMuted.value
      remoteAudioEl.play().catch(() => {})
    }
  }

  /** 设置远端音量（同时作用于 audio 元素与 Web Audio） */
  /**
   * 设置远端音量/增益
   * @param v 0 静音；0~1 正常范围；1 以上为增益放大（最高 3 倍）
   */
  function setRemoteVolume(v: number) {
    const safe = Math.max(0, Math.min(5, v))
    // 主路径：Web Audio 增益
    if (remoteGain && audioCtx) {
      // 用 setTargetAtTime 平滑过渡，避免拖动滑块时出现咔哒声
      remoteGain.gain.setTargetAtTime(safe, audioCtx.currentTime, 0.02)
      return
    }
    // 回退路径：audio 元素（无增益能力，只能 0~1）
    if (remoteAudioEl) {
      try {
        remoteAudioEl.volume = Math.min(1, safe)
      } catch (e) {
        // iOS Safari 的 volume 只读，忽略
      }
    }
  }

  /**
   * 切换音质模式
   * 会重新申请麦克风并重建发送链（通话中切换也能生效）
   */
  async function setAudioMode(mode: 'voice' | 'music') {
    if (audioMode.value === mode) return
    audioMode.value = mode

    if (!localStream) return

    // 释放旧流与旧发送链
    cleanupSendNodes()
    localStream.getTracks().forEach((t) => t.stop())
    localStream = null

    try {
      await ensureMic()
      await ensureAudioContext()
    } catch (e: any) {
      errorMessage.value = e.message
      return
    }

    // 通话中：用新的处理流替换发送轨道
    if (pc && localStream) {
      const processed = createProcessedStream()
      if (processed) {
        const newTrack = processed.getAudioTracks()[0]
        const sender = pc.getSenders().find((s) => s.track?.kind === 'audio')
        if (sender && newTrack) {
          try {
            await sender.replaceTrack(newTrack)
          } catch (e) {
            // 替换失败：下次通话生效
          }
        }
      }
    }
  }

  /** 设置远端增益倍数（1.0 = 原始音量，最高 5.0） */
  function setRemoteGain(multiplier: number) {
    const safe = Math.max(0.5, Math.min(5, multiplier))
    remoteGainValue.value = safe
    if (speakerMuted.value) return
    setRemoteVolume(safe)
  }

  /** 当前选中的输出设备 ID（空 = 未指定，走系统默认） */
  let currentSinkId = ''

  /** 选中「最好的」输出设备：优先耳机类设备，其次系统默认 */
  async function applyBestOutput() {
    if (!remoteAudioEl || typeof (remoteAudioEl as any).setSinkId !== 'function') {
      outputLabel.value = '系统默认输出（该浏览器不支持切换）'
      return
    }
    try {
      let devices = await navigator.mediaDevices.enumerateDevices()
      let outputs = devices.filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default')

      // 部分浏览器首次枚举拿不到 label（未授权时），申请麦克风后再试一次
      if (outputs.length === 0 || outputs.every((d) => !d.label)) {
        try {
          const tmp = await navigator.mediaDevices.getUserMedia({ audio: true })
          tmp.getTracks().forEach((t) => t.stop())
          devices = await navigator.mediaDevices.enumerateDevices()
          outputs = devices.filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default')
        } catch (e) {
          // 拿不到就算了
        }
      }

      if (outputs.length === 0) {
        outputLabel.value = '系统默认输出'
        return
      }

      // 找耳机：label 里含耳机/耳麦/headphone/headset/earphone/airpods 等
      const headsetRe = /headphone|headset|earphone|airpods|earbuds|耳机|耳麦/i
      const headset = outputs.find((d) => headsetRe.test(d.label || ''))

      if (headset) {
        await (remoteAudioEl as any).setSinkId(headset.deviceId)
        currentSinkId = headset.deviceId
        outputLabel.value = headset.label || '耳机'
        return
      }

      // 没有耳机：走系统默认（手机上是听筒/扬声器由系统决定）
      await (remoteAudioEl as any).setSinkId('default')
      currentSinkId = 'default'
      outputLabel.value = '扬声器'
    } catch (e) {
      outputLabel.value = '系统默认输出'
    }
  }

  /** 通话中热插拔耳机：监听设备变化，自动切到耳机 */
  function bindDeviceChange() {
    if (!navigator.mediaDevices?.addEventListener) return
    navigator.mediaDevices.addEventListener('devicechange', () => {
      if (isActive.value || state.value === 'connecting') {
        void applyBestOutput()
      }
    })
  }

  // ==================== PeerConnection ====================

  /**
   * 高音质配置：把 Opus 从默认"电话级"提到"音乐级"
   * - 码率上限 128kbps（默认约 32k）
   * - 立体声（默认单声道）
   * - 关闭 DTX（静音段也发全帧，音质连贯）
   * - CBR 恒定码率（音质稳定）
   * 全程 try-catch：任何一步失败静默回退默认参数，不影响通话建立
   */
  async function applyHighQualityAudio() {
    if (!pc) return
    try {
      const sender = pc.getSenders().find((s) => s.track?.kind === 'audio')
      if (!sender) return

      const params = sender.getParameters()

      // 码率上限
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}]
      }
      params.encodings[0].maxBitrate = 128 * 1024

      // Opus 编码参数（通过 fmtp line）
      if (params.codecs && params.codecs.length > 0) {
        const opus = params.codecs.find(
          (c: any) => c.mimeType.toLowerCase() === 'audio/opus' && c.sdpFmtpLine != null
        )
        if (opus) {
          let fmtp: string = opus.sdpFmtpLine
          if (!/stereo=/.test(fmtp)) fmtp += ';stereo=1'
          if (!/maxaveragebitrate=/.test(fmtp)) fmtp += ';maxaveragebitrate=128000'
          if (!/usedtx=/.test(fmtp)) fmtp += ';usedtx=0'
          if (!/cbr=/.test(fmtp)) fmtp += ';cbr=1'
          opus.sdpFmtpLine = fmtp
        }
      }

      await sender.setParameters(params)
    } catch (e) {
      // Safari 部分参数不支持：静默降级，通话照常
    }
  }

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
      await ensureAudioContext()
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
    await ensureAudioContext()
    pc = createPeer()
    addLocalTracks(pc!)
    void applyHighQualityAudio()
    startConnectWatchdog()
  }

  /** 被叫：拒接 */
  /**
   * 创建「经过处理」的发送轨道
   * 麦克风 → 高通(去低频轰鸣) → 人声EQ(提升清晰度) → 压缩(稳定音量) → MediaStreamDestination
   * 返回处理后的 MediaStream，用于 WebRTC 发送；同时保留原始流用于耳返
   */
  function createProcessedStream(): MediaStream | null {
    if (!localStream || !audioCtx) return null
    try {
      const src = audioCtx.createMediaStreamSource(localStream)

      // 高通：切掉 75Hz 以下（空调声、脚步、桌面震动、呼吸低频）
      const hp = audioCtx.createBiquadFilter()
      hp.type = 'highpass'
      hp.frequency.value = 75
      hp.Q.value = 0.7

      // 低频浑浊：300Hz 附近轻微衰减，让人声更通透
      const mud = audioCtx.createBiquadFilter()
      mud.type = 'peaking'
      mud.frequency.value = 300
      mud.Q.value = 1.0
      mud.gain.value = -2

      // 人声清晰度：2.5kHz 提升，语音辨识度的核心频段
      const presence = audioCtx.createBiquadFilter()
      presence.type = 'peaking'
      presence.frequency.value = 2500
      presence.Q.value = 1.2
      presence.gain.value = 3

      // 去齿音：7kHz 以上轻微衰减，防止 s/sh 刺耳
      const deEsser = audioCtx.createBiquadFilter()
      deEsser.type = 'highshelf'
      deEsser.frequency.value = 7000
      deEsser.gain.value = -2

      // 压缩：温和压缩（唱歌时需要保留动态，不能压太狠）
      const comp = audioCtx.createDynamicsCompressor()
      comp.threshold.value = -20
      comp.knee.value = 15
      comp.ratio.value = 3
      comp.attack.value = 0.008
      comp.release.value = 0.2

      // 输出到 WebRTC 用的流
      const dest = audioCtx.createMediaStreamDestination()
      src.connect(hp)
      hp.connect(mud)
      mud.connect(presence)
      presence.connect(deEsser)
      deEsser.connect(comp)
      comp.connect(dest)

      // 保存节点引用以便清理
      sendNodes = [hp, mud, presence, deEsser, comp, dest]

      return dest.stream
    } catch (e) {
      return null
    }
  }

  /** 清理发送端处理节点 */
  function cleanupSendNodes() {
    sendNodes.forEach((n) => {
      try {
        n.disconnect()
      } catch (e) {}
    })
    sendNodes = []
  }

  /** 把本地轨道加入 PeerConnection（优先用处理后的流） */
  function addLocalTracks(conn: RTCPeerConnection) {
    if (!localStream) return
    const processed = createProcessedStream()
    if (processed) {
      processed.getAudioTracks().forEach((t) => conn.addTrack(t, processed))
    } else {
      // 处理链不可用：退回原始流
      localStream.getTracks().forEach((t) => conn.addTrack(t, localStream!))
    }
  }

  /**
   * 确保 AudioContext 已创建并处于 running 状态
   * 发送端处理链依赖它，必须在建连之前就准备好
   */
  async function ensureAudioContext(): Promise<AudioContext | null> {
    try {
      if (!audioCtx) {
        const Ctx = window.AudioContext || (window as any).webkitAudioContext
        if (!Ctx) return null
        audioCtx = new Ctx()
      }
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume()
      }
      return audioCtx
    } catch (e) {
      return null
    }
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
  /**
   * 开关麦克风
   * 只用 track.enabled（业界标准做法：保持 RTP 流不断，发静音帧），
   * 不用 replaceTrack(null)——那个在恢复时会导致对端收不到声音
   */
  function toggleMute() {
    if (!localStream) return
    muted.value = !muted.value
    localStream.getAudioTracks().forEach((t) => {
      t.enabled = !muted.value
    })
  }

  /**
   * 按正则匹配设备并切换输出
   * @param re       设备标签匹配规则
   * @param fallback 匹配不到时的显示名（null 表示走默认）
   * @param allowDefault 匹配不到时是否回落到系统默认设备
   */
  async function switchSink(re: RegExp, fallback: string | null, allowDefault = false): Promise<boolean> {
    if (!remoteAudioEl || typeof (remoteAudioEl as any).setSinkId !== 'function') {
      return false
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices()
      const outputs = devices.filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default')
      const target = outputs.find((d) => re.test(d.label || ''))

      if (target) {
        await (remoteAudioEl as any).setSinkId(target.deviceId)
        currentSinkId = target.deviceId
        setRemoteVolume(1)
        outputLabel.value = target.label || fallback || '已切换'
        return true
      }

      if (allowDefault) {
        await (remoteAudioEl as any).setSinkId('default')
        currentSinkId = 'default'
        setRemoteVolume(1)
        outputLabel.value = fallback || '系统默认输出'
        return true
      }

      if (fallback) outputLabel.value = `未找到${fallback}`
      return false
    } catch (e) {
      return false
    }
  }

  /**
   * 扬声器 / 听筒切换
   * 支持 setSinkId 的环境：真正切换输出设备
   * 不支持的环境（iOS Safari）：退化为音量开关（Web Audio gain，可靠生效）
   */
  /**
   * 扬声器开关 = 静音/恢复对方的声音
   * 手机浏览器不提供听筒切换 API（系统级路由，网页无权控制），
   * 所以这个按钮只做静音远端，用 Web Audio gain 保证全平台可靠生效
   */
  function toggleSpeaker() {
    speakerMuted.value = !speakerMuted.value
    setRemoteVolume(speakerMuted.value ? 0 : 1)
    outputLabel.value = speakerMuted.value ? '对方声音已关闭' : ''
  }

  /**
   * 耳返开关：把本地麦克风回放给自己
   * 注意：不戴耳机时会产生啸叫（麦克风拾到扬声器输出），建议仅耳机场景使用
   */
  async function toggleSidetone() {
    sidetone.value = !sidetone.value

    if (sidetone.value) {
      if (!audioCtx) {
        const Ctx = window.AudioContext || (window as any).webkitAudioContext
        if (!Ctx) {
          sidetone.value = false
          return
        }
        audioCtx = new Ctx()
      }
      if (audioCtx.state === 'suspended') await audioCtx.resume().catch(() => {})
      if (!localStream) return
      try {
        sidetoneSource?.disconnect()
      } catch (e) {}
      sidetoneSource = audioCtx.createMediaStreamSource(localStream)
      sidetoneGain = audioCtx.createGain()
      sidetoneGain.gain.value = 0.35
      sidetoneSource.connect(sidetoneGain)
      sidetoneGain.connect(audioCtx.destination)
    } else {
      try {
        sidetoneSource?.disconnect()
        sidetoneGain?.disconnect()
      } catch (e) {}
      sidetoneSource = null
      sidetoneGain = null
    }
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
      stopRingtone()
    }
  }

  // ==================== 信令事件 ====================

  function bindEvents() {
    if (bound) return
    bound = true
    bindDeviceChange()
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
      // 提前准备 AudioContext，接听后立即可用
      void ensureAudioContext()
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
        await ensureAudioContext()
        pc = createPeer()
        addLocalTracks(pc!)
        void applyHighQualityAudio()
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
    sidetone,
    remoteGainValue,
    audioMode,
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
    toggleSidetone,
    setRemoteGain,
    setAudioMode,
    reset,
    markActive,
    clearError,
  }
})
