/**
 * K 歌房双人 WebRTC 连接
 *
 * 与语音通话独立：由 K 歌房麦位触发，服务端只做对端配对与 SDP/ICE 透传。
 * 采用 Perfect Negotiation 的确定性角色：麦位用户 ID 较小的一侧负责发 offer。
 */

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
  private alignDelay: DelayNode | null = null
  private analyser: AnalyserNode | null = null
  private samples = new Float32Array(512)
  private volume = 1
  private signalQueue = Promise.resolve()
  private recoveryTimer: ReturnType<typeof setTimeout> | null = null
  private recoveries = 0
  private closed = false
  private options: KaraokePeerOptions

  constructor(options: KaraokePeerOptions) {
    this.options = options
    this.pc = new RTCPeerConnection({ iceServers: options.iceServers, iceTransportPolicy: 'all' })

    this.pc.onicecandidate = (ev) => {
      if (ev.candidate && !this.closed) {
        this.options.onSignal({ type: 'candidate', candidate: ev.candidate.toJSON() })
      }
    }

    this.pc.ontrack = (ev) => {
      if (this.closed || options.direction === 'sendonly' || ev.track.kind !== 'audio') return
      const receiver = ev.receiver as RTCRtpReceiver & { jitterBufferTarget?: number }
      try { if ('jitterBufferTarget' in receiver) receiver.jitterBufferTarget = 20 } catch {}
      this.attachRemote(ev.streams[0] || new MediaStream([ev.track]))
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
    await this.makeOffer()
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
    this.remoteAudioEl.srcObject = stream

    try {
      this.remoteSource?.disconnect()
      this.remoteSource = this.options.ctx.createMediaStreamSource(stream)
      if (!this.remoteGain) {
        this.remoteGain = this.options.ctx.createGain()
        this.remoteGain.gain.value = this.volume
        if (this.options.direction === 'recvonly') {
          this.alignDelay = this.options.ctx.createDelay(0.5)
          this.remoteGain.connect(this.alignDelay)
          this.alignDelay.connect(this.options.output)
        } else this.remoteGain.connect(this.options.output)
      }
      if (!this.analyser) {
        this.analyser = this.options.ctx.createAnalyser()
        this.analyser.fftSize = this.samples.length
        this.analyser.connect(this.remoteGain)
      }
      this.remoteSource.connect(this.analyser)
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
    if (!this.analyser || this.closed) return 0
    this.analyser.getFloatTimeDomainData(this.samples)
    let power = 0
    for (const sample of this.samples) power += sample * sample
    return Math.sqrt(power / this.samples.length)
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
        if (stat.jitterBufferEmittedCount > 0) jitterBuffer = stat.jitterBufferDelay / stat.jitterBufferEmittedCount
        if (stat.packetsReceived > 0) packetDuration = stat.totalSamplesDuration / stat.packetsReceived
      }
    })
    if (!Number.isFinite(jitterBuffer) || jitterBuffer <= 0) return null
    const packet = Number.isFinite(packetDuration) ? Math.min(0.06, packetDuration) : 0
    return 1000 * (roundTrip / 2 + jitterBuffer + packet / 2) + 6
  }

  setAlignmentDelay(ms: number) {
    this.alignDelay?.delayTime.setTargetAtTime(Math.min(0.45, Math.max(0, ms / 1000)), this.options.ctx.currentTime, 0.25)
  }

  setRemoteVolume(v: number): void {
    const safe = Math.max(0, Math.min(3, v))
    this.volume = safe
    if (this.remoteGain && this.options.ctx) {
      this.remoteGain.gain.setTargetAtTime(safe, this.options.ctx.currentTime, 0.02)
    }
    if (this.remoteAudioEl && !this.remoteGain) {
      this.remoteAudioEl.muted = safe === 0
      try {
        this.remoteAudioEl.volume = Math.min(1, safe)
      } catch (e) {}
    }
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    if (this.recoveryTimer) clearTimeout(this.recoveryTimer)
    this.recoveryTimer = null
    this.pendingCandidates = []

    try {
      this.remoteSource?.disconnect()
    } catch (e) {}
    this.remoteSource = null
    this.alignDelay?.disconnect()
    this.alignDelay = null
    this.analyser?.disconnect()
    this.analyser = null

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
