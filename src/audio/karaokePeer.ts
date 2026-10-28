/**
 * K 歌房双人 WebRTC 连接
 *
 * 与语音通话独立：由 K 歌房麦位触发，服务端只做对端配对与 SDP/ICE 透传。
 * 采用 Perfect Negotiation 的确定性角色：麦位用户 ID 较小的一侧负责发 offer。
 */

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.qq.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
]

export interface KaraokePeerOptions {
  ctx: AudioContext
  polite: boolean
  onSignal: (payload: any) => void
  onState?: (state: RTCPeerConnectionState) => void
  onRemoteStream?: (stream: MediaStream) => void
}

export class KaraokePeer {
  private pc: RTCPeerConnection
  private makingOffer = false
  private ignoreOffer = false
  private pendingCandidates: RTCIceCandidateInit[] = []
  private remoteAudioEl: HTMLAudioElement | null = null
  private remoteSource: MediaStreamAudioSourceNode | null = null
  private remoteGain: GainNode | null = null
  private closed = false
  private options: KaraokePeerOptions

  constructor(options: KaraokePeerOptions) {
    this.options = options
    this.pc = new RTCPeerConnection({ iceServers: ICE_SERVERS })

    this.pc.onnegotiationneeded = () => {
      if (this.options.polite || this.closed) return
      void this.makeOffer()
    }

    this.pc.onicecandidate = (ev) => {
      if (ev.candidate && !this.closed) {
        this.options.onSignal({ type: 'candidate', candidate: ev.candidate.toJSON() })
      }
    }

    this.pc.ontrack = (ev) => {
      const stream = ev.streams[0]
      if (stream) this.attachRemote(stream)
    }

    this.pc.onconnectionstatechange = () => {
      this.options.onState?.(this.pc.connectionState)
    }
  }

  addLocalStream(stream: MediaStream): void {
    for (const track of stream.getAudioTracks()) {
      this.pc.addTrack(track, stream)
    }
  }

  /** 主动方在本地轨道加完后调用 */
  async start(): Promise<void> {
    if (this.options.polite) return
    await this.makeOffer()
  }

  private async makeOffer(): Promise<void> {
    if (this.closed || this.makingOffer || this.pc.signalingState !== 'stable') return
    try {
      this.makingOffer = true
      const offer = await this.pc.createOffer()
      if (this.pc.signalingState !== 'stable') return
      await this.pc.setLocalDescription(offer)
      if (this.pc.localDescription) {
        this.options.onSignal({ type: 'offer', sdp: this.pc.localDescription.sdp })
      }
    } catch (e) {
      // 连接失败由 UI 状态提示
    } finally {
      this.makingOffer = false
    }
  }

  async handleSignal(payload: any): Promise<void> {
    if (this.closed || !payload || !payload.type) return

    try {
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
        if (this.pc.localDescription) {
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
          this.pendingCandidates.push(payload.candidate)
        }
      }
    } catch (e) {
      // 收到过期 candidate 等情况忽略即可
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
    this.options.onRemoteStream?.(stream)

    if (!this.remoteAudioEl) {
      const el = document.createElement('audio')
      el.autoplay = true
      el.setAttribute('playsinline', 'true')
      el.style.display = 'none'
      document.body.appendChild(el)
      this.remoteAudioEl = el
    }

    this.remoteAudioEl.srcObject = stream
    this.remoteAudioEl.play().catch(() => {})

    try {
      this.remoteSource?.disconnect()
      this.remoteSource = this.options.ctx.createMediaStreamSource(stream)
      if (!this.remoteGain) {
        this.remoteGain = this.options.ctx.createGain()
        this.remoteGain.gain.value = 1
        this.remoteGain.connect(this.options.ctx.destination)
      }
      this.remoteSource.connect(this.remoteGain)
      // Web Audio 为实际出声路径，元素静音（iOS 上保留元素以拿到远端音频）
      this.remoteAudioEl.muted = true
    } catch (e) {
      // Web Audio 不可用时退回 audio 元素播放
      this.remoteAudioEl.muted = false
    }
  }

  setRemoteVolume(v: number): void {
    const safe = Math.max(0, Math.min(2, v))
    if (this.remoteGain && this.options.ctx) {
      this.remoteGain.gain.setTargetAtTime(safe, this.options.ctx.currentTime, 0.02)
    }
    if (this.remoteAudioEl && !this.remoteGain) {
      try {
        this.remoteAudioEl.volume = Math.min(1, safe)
      } catch (e) {}
    }
  }

  close(): void {
    if (this.closed) return
    this.closed = true

    try {
      this.remoteSource?.disconnect()
    } catch (e) {}
    this.remoteSource = null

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
