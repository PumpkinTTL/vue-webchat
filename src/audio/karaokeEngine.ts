/**
 * K 歌音频引擎
 *
 * 职责：音频图构建、伴奏调度、混响、耳返、发送轨切换、清理。
 * 纯 TS 类，不依赖 Vue，便于测试和复用。
 */

import { getReverbIR, monitorWetScale, REVERB_PRESETS, type ReverbPreset } from './reverbIR'
import { createMonitorLimiter, createVocalTone } from './vocalMonitor'

// 从同一段音频历史回读 40ms 电平。界面掉帧时仍可补采最近 300ms 的声音。
export const LEVEL_BIN_MS = 40
export class VocalMeter {
  readonly node: AnalyserNode
  private samples = new Float32Array(16384)
  private readAt = -Infinity
  private frame: number
  constructor(ctx: AudioContext) {
    this.node = ctx.createAnalyser()
    this.node.fftSize = this.samples.length
    this.frame = Math.round(ctx.sampleRate * LEVEL_BIN_MS / 1000)
  }

  read() {
    // 评分、麦位电平和同步共用一次快照，避免同一音频块被多次复制。
    const now = this.node.context.currentTime
    if (now - this.readAt < 0.008) return this
    this.readAt = now
    this.node.getFloatTimeDomainData(this.samples)
    return this
  }

  level(ageMs = 0) {
    const end = this.samples.length - Math.round(ageMs * this.node.context.sampleRate / 1000)
    if (end < this.frame || end > this.samples.length) return 0
    let sum = 0
    for (let i = end - this.frame; i < end; i++) sum += this.samples[i] * this.samples[i]
    return Math.sqrt(sum / this.frame)
  }
}

export type MonitorTone = 'direct' | 'warm' | 'studio'
export type AccompanimentMode = 'buffer' | 'element'

/** 人声始终只有一条播放路径。重新定位时先收声再恢复，避免干声叠加出重影。 */
export class MixDelay {
  private delay: DelayNode
  private gain: GainNode
  private input: AudioNode
  private ms = 0

  constructor(ctx: AudioContext, input: AudioNode, output: AudioNode) {
    this.input = input
    this.gain = ctx.createGain()
    this.gain.connect(output)
    this.delay = ctx.createDelay(3)
    input.connect(this.delay).connect(this.gain)
  }

  set(ms: number, immediate = false) {
    if (!Number.isFinite(ms)) return
    const target = Math.min(3000, Math.max(0, Math.round(ms)))
    if (target === this.ms || (!immediate && target > 0 && Math.abs(target - this.ms) < 60)) return
    this.ms = target
    const now = this.delay.context.currentTime
    const gain = this.gain.gain
    gain.cancelScheduledValues(now)
    this.delay.delayTime.cancelScheduledValues(now)
    gain.setValueAtTime(1, now)
    if (!immediate) {
      gain.linearRampToValueAtTime(0, now + 0.006)
      gain.setValueAtTime(0, now + 0.012)
      gain.linearRampToValueAtTime(1, now + 0.018)
    }
    this.delay.delayTime.setValueAtTime(target / 1000, immediate ? now : now + 0.009)
  }

  flush() {
    if (!this.ms && !this.delay.delayTime.value) return
    const ctx = this.delay.context
    this.input.disconnect(this.delay)
    this.delay.disconnect()
    this.delay = ctx.createDelay(3)
    this.delay.delayTime.value = this.ms / 1000
    this.input.connect(this.delay).connect(this.gain)
  }

  disconnect() {
    try { this.input.disconnect(this.delay) } catch { /* 退出时输入可能已经断开 */ }
    this.delay.disconnect()
    this.gain.disconnect()
  }
}

export class KaraokeEngine {
  readonly ctx: AudioContext

  // ---- 伴奏 ----
  private accompBuffer: AudioBuffer | null = null
  private accompSource: AudioBufferSourceNode | null = null
  private accompElement: HTMLAudioElement | null = null
  private accompElementSource: MediaElementAudioSourceNode | null = null
  /** element 路径的开闸 GainNode */
  private gateGain: GainNode | null = null
  private accompGain: GainNode

  // ---- 人声 ----
  private micSource: MediaStreamAudioSourceNode | null = null
  private micSplitter: ChannelSplitterNode
  private micMono: GainNode
  private micSendDrive: GainNode
  private floorNodes: AudioNode[]
  private floor: GainNode
  private headphones = false
  private micMuted = true
  private monitoring = false
  private monitorVolume = 0
  private monitorProbe: AnalyserNode | null = null
  private probeSamples = new Float32Array(512)
  private stalls = 0
  private driftCount = 0
  private localSilent = false
  private singing = false
  private preset: ReverbPreset = 'off'
  private highpass: BiquadFilterNode
  private presence: BiquadFilterNode
  private vocalComp: DynamicsCompressorNode
  private dryGain: GainNode
  private preDelay: DelayNode
  private convolver: ConvolverNode
  private wetGain: GainNode
  private vocalBus: GainNode

  // ---- 输出 ----
  private monitorVoice: ReturnType<typeof createVocalTone> | null = null
  private monitorTone: MonitorTone = 'direct'
  private monitorGain: GainNode
  private monitorLimiter: WaveShaperNode
  private accompLimiter: DynamicsCompressorNode
  private backingDelay: MixDelay | null = null
  private backingVolume = 0.6
  private vocalPresent = false
  private lastVoiceAt = -Infinity
  private assetUrl = ''
  private wetConnected = false
  private sendGain: GainNode
  private sendDest: MediaStreamAudioDestinationNode

  // ---- 评分 ----
  readonly sendMeter: VocalMeter

  // ---- 状态 ----
  private mode: AccompanimentMode = 'buffer'
  private started = false
  private sourceGeneration = 0
  private startTimer: ReturnType<typeof setTimeout> | null = null
  private cancelLoad: (() => void) | null = null
  private cancelStart: (() => void) | null = null
  private sourceStart = 0
  private initialPosition = 0
  private sendLimiter: WaveShaperNode

  constructor(ctx: AudioContext) {
    this.ctx = ctx

    // 伴奏
    this.accompGain = ctx.createGain()
    this.accompGain.gain.value = 1

    // 人声处理链
    // 手机裸麦电平偏低，发送前给受控增益；后面的压缩器和限幅器负责收住峰值。
    // iPhone Safari 的耳机麦克风可能返回“左声道有信号、右声道静音”的双声道轨，
    // 不能依赖 applyConstraints 自动改单声道；在 Web Audio 中显式合并并转成单声道，
    // 这样耳返会居中输出到双耳，Opus 上行也不再发送一条带静音声道的立体声轨。
    this.micSplitter = ctx.createChannelSplitter(2)
    this.micMono = ctx.createGain()
    this.micMono.channelCount = 1
    this.micMono.channelCountMode = 'explicit'
    this.micMono.channelInterpretation = 'discrete'
    this.micSendDrive = ctx.createGain()
    this.micSendDrive.gain.value = 1.6

    this.highpass = ctx.createBiquadFilter()
    this.highpass.type = 'highpass'
    this.highpass.frequency.value = 85
    this.highpass.Q.value = 0.7

    this.presence = ctx.createBiquadFilter()
    this.presence.type = 'peaking'
    this.presence.frequency.value = 2500
    this.presence.Q.value = 1.0
    this.presence.gain.value = 3

    this.vocalComp = ctx.createDynamicsCompressor()
    this.vocalComp.threshold.value = -24
    this.vocalComp.knee.value = 6
    this.vocalComp.ratio.value = 3
    this.vocalComp.attack.value = 0.005
    this.vocalComp.release.value = 0.15

    this.dryGain = ctx.createGain()
    this.dryGain.gain.value = 0.9

    this.preDelay = ctx.createDelay(0.1)
    this.preDelay.delayTime.value = 0.02

    this.convolver = ctx.createConvolver()
    this.convolver.normalize = false

    this.wetGain = ctx.createGain()
    this.wetGain.gain.value = 0

    this.vocalBus = ctx.createGain()
    this.vocalBus.gain.value = 1

    // 输出
    this.monitorGain = ctx.createGain()
    this.monitorGain.gain.value = 0
    this.monitorLimiter = createMonitorLimiter(ctx)

    this.accompLimiter = ctx.createDynamicsCompressor()
    this.accompLimiter.threshold.value = -3
    this.accompLimiter.knee.value = 0
    this.accompLimiter.ratio.value = 20
    this.accompLimiter.attack.value = 0.002
    this.accompLimiter.release.value = 0.1

    this.sendGain = ctx.createGain()
    this.sendGain.gain.value = 0
    this.sendLimiter = createMonitorLimiter(ctx)

    this.sendDest = ctx.createMediaStreamDestination()
    try { this.sendDest.channelCount = 1 } catch { /* 固定双声道的实现会自动复制单声道人声 */ }

    for (const track of this.sendStream.getAudioTracks()) track.enabled = false

    // 评分：从实际发送的人声取电平（不影响监听/发送链路）
    this.sendMeter = new VocalMeter(ctx)
    this.sendLimiter.connect(this.sendMeter.node)

    // ---- 连接 ----
    // 人声：麦克风（后续 setMicStream 接）→ 左右声道求和为单声道 → 两条独立支路
    this.micSplitter.connect(this.micMono, 0)
    this.micSplitter.connect(this.micMono, 1)

    // 发送：前置增益 → 高通 → EQ → 压缩
    this.micSendDrive.connect(this.highpass)
    // 仅发送支路做软扩展。以原始输入包络控制小信号衰减，避免压缩器持续放大底噪。
    const rectify = ctx.createWaveShaper()
    rectify.curve = new Float32Array([1, 0, 1])
    const envelope = ctx.createBiquadFilter()
    envelope.type = 'lowpass'
    envelope.frequency.value = 14
    envelope.Q.value = -6
    const expand = ctx.createWaveShaper()
    expand.curve = Float32Array.from({ length: 8193 }, (_, index) => {
      const x = Math.min(1, Math.max(0, ((index / 4096 - 1) - 0.0008) / 0.004))
      return x * x * (3 - 2 * x)
    })
    const floor = this.floor = ctx.createGain()
    floor.gain.value = 0
    this.highpass.connect(rectify).connect(envelope).connect(expand).connect(floor.gain)
    this.highpass.connect(floor).connect(this.presence)
    this.floorNodes = [rectify, envelope, expand, floor]
    this.presence.connect(this.vocalComp)

    // 干声
    this.vocalComp.connect(this.dryGain)
    this.dryGain.connect(this.vocalBus)

    // 湿声：压缩 → preDelay → convolver → wet → vocalBus
    this.preDelay.connect(this.convolver)
    this.convolver.connect(this.wetGain)

    this.vocalBus.connect(this.sendGain)
    this.sendGain.connect(this.sendLimiter)
    this.sendLimiter.connect(this.sendDest)

    // 耳返只走本地干声，不把 convolutional 混响和发送压缩延迟混进监听。
    // 混响仍保留在 vocalBus 上发给对方，因此对方听到的舞台感不受影响。
    this.micMono.connect(this.micSendDrive)
    this.monitorGain.connect(this.monitorLimiter)
    this.accompGain.connect(this.accompLimiter)
    this.accompLimiter.connect(this.monitorLimiter)
    this.monitorLimiter.connect(ctx.destination)
  }

  /** 发送用的 MediaStream（给 WebRTC） */
  get sendStream(): MediaStream {
    return this.sendDest.stream
  }

  /** 接麦克风 */
  setMicStream(stream: MediaStream): void {
    try {
      this.micSource?.disconnect()
    } catch (e) {}
    this.micSource = this.ctx.createMediaStreamSource(stream)
    this.micSource.connect(this.micSplitter)
  }

  /** 设置伴奏音量 */
  setAccompanimentVolume(v: number): void {
    this.backingVolume = Math.max(0, Math.min(1.5, v))
    this.accompGain.gain.setTargetAtTime(this.backingVolume * (this.vocalPresent ? 0.82 : 1), this.ctx.currentTime, 0.02)
  }

  /** 人声出现时轻收伴奏，短暂换气不反复起伏。 */
  balanceBacking(level: number) {
    const now = this.ctx.currentTime
    if (level > 0.025) this.lastVoiceAt = now
    const active = now - this.lastVoiceAt < 0.55
    if (active === this.vocalPresent) return
    this.vocalPresent = active
    this.accompGain.gain.setTargetAtTime(this.backingVolume * (active ? 0.82 : 1), now, active ? 0.07 : 0.35)
  }

  setMonitorTone(tone: MonitorTone) {
    if (this.monitorTone === tone) return
    this.disconnectMonitor()
    for (const node of this.monitorVoice?.nodes ?? []) node.disconnect()
    this.monitorVoice = null
    this.monitorTone = tone
    this.syncMonitor()
  }

  private disconnectMonitor() {
    if (!this.monitoring) return
    const gain = this.monitorGain.gain
    gain.cancelScheduledValues(this.ctx.currentTime)
    gain.setValueAtTime(0, this.ctx.currentTime)
    this.micMono.disconnect(this.monitorVoice?.input ?? this.monitorGain)
    this.monitorVoice?.output.disconnect(this.monitorGain)
    this.monitoring = false
  }

  private syncMonitor() {
    if (this.micMuted || this.localSilent || !this.monitorVolume || !this.headphones) return this.disconnectMonitor()
    if (!this.monitoring) {
      if (this.monitorTone === 'direct') {
        this.micMono.connect(this.monitorGain)
      } else {
        this.monitorVoice ??= createVocalTone(this.ctx, this.monitorTone)
        this.micMono.connect(this.monitorVoice.input)
        this.monitorVoice.output.connect(this.monitorGain)
      }
      this.monitoring = true
    }
    // 默认原声 80% 对应约 +4.9dB，接近麦唱默认 +6dB × 0.88 总线。
    // 温暖模式保留低频厚度，录音棚自身带动态增益，三者都不经过混响或发送压缩。
    const trim = { direct: 2.2, warm: 1.95, studio: 1.15 }[this.monitorTone]
    this.monitorGain.gain.setTargetAtTime(this.monitorVolume * trim, this.ctx.currentTime, 0.003)
  }

  setHeadphones(active: boolean) {
    if (active === this.headphones) return
    this.headphones = active
    this.syncMonitor()
    // 有线耳机沿用 2.4.8 的高通、EQ、压缩路径，保留轻声起音和尾音。
    this.highpass.disconnect(active ? this.floor : this.presence)
    if (active) {
      this.floor.disconnect(this.presence)
      this.highpass.connect(this.presence)
    } else this.highpass.connect(this.floor).connect(this.presence)
    this.micSendDrive.gain.setTargetAtTime(active ? 2.6 : 1.6, this.ctx.currentTime, 0.02)
  }

  setLocalSilent(silent: boolean) {
    if (silent === this.localSilent) return
    this.localSilent = silent
    this.syncMonitor()
    if (silent) this.monitorLimiter.disconnect(this.ctx.destination)
    else this.monitorLimiter.connect(this.ctx.destination)
  }

  setBackingDelay(ms: number) {
    if (ms <= 0) {
      if (this.backingDelay) {
        this.backingDelay.disconnect()
        this.backingDelay = null
        this.accompLimiter.connect(this.monitorLimiter)
      }
      return
    }
    if (!this.backingDelay) {
      this.accompLimiter.disconnect(this.monitorLimiter)
      this.backingDelay = new MixDelay(this.ctx, this.accompLimiter, this.monitorLimiter)
    }
    this.backingDelay.set(ms, !this.started)
  }

  get localMix(): AudioNode {
    return this.monitorLimiter
  }

  /** 设置耳返音量 */
  setMonitorVolume(v: number): void {
    this.monitorVolume = Math.max(0, Math.min(1.5, v))
    this.syncMonitor()
  }

  setSendMuted(muted: boolean): void {
    if (this.micMuted === muted) return
    this.micMuted = muted
    this.syncMonitor()
    const gain = this.sendGain.gain
    gain.cancelScheduledValues(this.ctx.currentTime)
    if (muted) gain.setValueAtTime(0, this.ctx.currentTime)
    else gain.setTargetAtTime(1, this.ctx.currentTime, 0.005)
    for (const track of this.sendStream.getAudioTracks()) track.enabled = !muted
    this.updateReverb()
  }

  setSinging(active: boolean) {
    if (this.singing === active) return
    this.singing = active
    this.updateReverb()
  }

  /** 当前人声 RMS 电平（0~1），评分与电平条用 */
  getVocalLevel(): number {
    return this.sendMeter.read().level()
  }

  /** 清唱断开混响输入和输出，切回预设时再建立连接 */
  setReverb(preset: ReverbPreset): void {
    this.preset = preset
    this.updateReverb()
  }

  private updateReverb() {
    const preset = this.singing && !this.micMuted ? this.preset : 'off'
    const params = REVERB_PRESETS[preset]
    const now = this.ctx.currentTime

    this.wetGain.gain.cancelScheduledValues(now)
    if (preset === 'off') {
      this.wetGain.gain.setValueAtTime(0, now)
      if (this.wetConnected) {
        this.wetGain.disconnect(this.vocalBus)
        this.vocalComp.disconnect(this.preDelay)
        this.convolver.buffer = null
        this.wetConnected = false
      }
      return
    }

    const ir = getReverbIR(this.ctx, preset)
    if (ir) {
      this.convolver.buffer = ir
      if (!this.wetConnected) {
        this.vocalComp.connect(this.preDelay)
        this.wetGain.connect(this.vocalBus)
        this.wetConnected = true
      }
      this.wetGain.gain.setTargetAtTime(params.wet * monitorWetScale(ir), now, 0.02)
    }
    this.preDelay.delayTime.setTargetAtTime(params.preDelay, now, 0.02)
  }

  /**
   * 加载伴奏
   * @param url 必须同源或带 CORS，否则音频图输出静音
   */
  async loadAccompaniment(url: string, durationMs = 0): Promise<void> {
    this.stopAccompaniment()
    this.stalls = 0
    this.driftCount = 0
    this.lastSeek = -Infinity
    const generation = this.sourceGeneration
    const controller = new AbortController()
    this.cancelLoad = () => controller.abort()
    const timeout = setTimeout(() => controller.abort(), 30000)
    try {
      const mobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || navigator.maxTouchPoints > 1
      // 移动端缓存压缩文件，不把整首歌解码为上百 MB 的 PCM。
      const decode = !mobile && durationMs > 0 && durationMs <= 360000
      if (durationMs > 0 && durationMs <= 420000) {
        const blob = await this.prefetch(url, controller.signal)
        controller.signal.throwIfAborted()
        if (blob) {
          if (decode) {
            try {
              const buffer = await this.ctx.decodeAudioData(await blob.arrayBuffer())
              controller.signal.throwIfAborted()
              this.accompBuffer = buffer
              this.mode = 'buffer'
              return
            } catch { controller.signal.throwIfAborted() }
          }
          this.assetUrl = URL.createObjectURL(blob)
        }
      }
      controller.signal.throwIfAborted()
      this.mode = 'element'
      try {
        await this.setupElementSource(this.assetUrl || url, controller.signal)
      } catch (error) {
        if (!this.assetUrl || controller.signal.aborted) throw error
        this.releaseElement()
        await this.setupElementSource(url, controller.signal)
      }
    } finally {
      clearTimeout(timeout)
      if (this.sourceGeneration === generation) this.cancelLoad = null
    }
  }

  // 小文件优先完整缓存，慢网或未知大小及时交回支持 Range 的原生播放器。
  private async prefetch(url: string, signal: AbortSignal): Promise<Blob | null> {
    const download = new AbortController()
    const cancel = () => download.abort()
    const timeout = setTimeout(cancel, 18000)
    signal.addEventListener('abort', cancel, { once: true })
    try {
      const response = await fetch(url, { credentials: 'same-origin', signal: download.signal })
      const size = Number(response.headers.get('Content-Length'))
      if (!response.ok || !(size > 0 && size <= 16 * 1024 * 1024)) {
        cancel()
        return null
      }
      return await response.blob()
    } catch {
      return null
    } finally {
      clearTimeout(timeout)
      signal.removeEventListener('abort', cancel)
    }
  }

  private async setupElementSource(url: string, signal: AbortSignal): Promise<void> {
    const element = document.createElement('audio')
    element.preload = 'auto'
    element.addEventListener('waiting', () => {
      if (this.started && this.accompElement === element) this.stalls++
    })
    element.crossOrigin = 'anonymous'
    element.setAttribute('playsinline', 'true')
    element.style.display = 'none'
    document.body.appendChild(element)
    this.accompElement = element
    this.gateGain = this.ctx.createGain()
    this.gateGain.gain.value = 0
    this.gateGain.connect(this.accompGain)
    this.accompElementSource = this.ctx.createMediaElementSource(element)
    this.accompElementSource.connect(this.gateGain)
    await new Promise<void>((resolve, reject) => {
      const finish = (error?: Error) => {
        element.removeEventListener('canplay', loaded)
        element.removeEventListener('error', failed)
        signal.removeEventListener('abort', failed)
        if (error) reject(error)
        else resolve()
      }
      const loaded = () => finish()
      const failed = () => finish(new Error('伴奏加载失败，请重新点歌'))
      element.addEventListener('canplay', loaded)
      element.addEventListener('error', failed)
      signal.addEventListener('abort', failed)
      element.src = url
      element.load()
    })
  }

  diagnosticAudio() {
    const el = this.accompElement
    let monitorRms = 0
    if (this.monitoring) {
      if (!this.monitorProbe) {
        this.monitorProbe = this.ctx.createAnalyser()
        this.monitorProbe.fftSize = this.probeSamples.length
        this.monitorGain.connect(this.monitorProbe)
      }
      this.monitorProbe.getFloatTimeDomainData(this.probeSamples)
      let power = 0
      for (const sample of this.probeSamples) power += sample * sample
      monitorRms = Math.sqrt(power / this.probeSamples.length)
    }
    return {
      monitorConnected: this.monitoring, monitorGain: this.monitorGain.gain.value,
      monitorRms: Math.round(monitorRms * 10000) / 10000,
      sendRms: Math.round(this.getVocalLevel() * 10000) / 10000,
      cached: !!this.assetUrl || !!this.accompBuffer,
      readyState: el?.readyState, paused: el?.paused, seeking: el?.seeking,
      stalls: this.stalls,
    }
  }

  get playbackMode() { return this.mode }

  get duration(): number {
    return this.accompBuffer?.duration || this.accompElement?.duration || 0
  }

  async start(when: number, offsetSec: number): Promise<void> {
    this.pause()
    const now = this.ctx.currentTime
    this.sourceStart = Math.max(now, when)
    this.initialPosition = Math.max(0, offsetSec + Math.max(0, now - when))
    if (this.mode === 'buffer' && this.accompBuffer) {
      const source = this.ctx.createBufferSource()
      source.buffer = this.accompBuffer
      source.connect(this.accompGain)
      this.accompSource = source
      source.start(this.sourceStart, this.initialPosition)
      this.started = true
      return
    }

    const element = this.accompElement
    const gate = this.gateGain
    if (!element || !gate) throw new Error('伴奏尚未加载')
    const generation = this.sourceGeneration
    const targetTime = this.sourceStart
    const targetOffset = this.initialPosition
    // 倒计时期间先定位并缓冲。实际起播只调用一次 play，避免边播放边追赶起点。
    if (Math.abs(element.currentTime - targetOffset) > 0.01) element.currentTime = targetOffset
    const delay = targetTime - this.ctx.currentTime
    if (delay > 0) {
      await new Promise<void>(resolve => {
        this.cancelStart = resolve
        this.startTimer = setTimeout(resolve, delay * 1000)
      })
    }
    if (generation !== this.sourceGeneration) return
    this.startTimer = null
    this.cancelStart = null

    try {
      await element.play()
    } catch {
      if (generation === this.sourceGeneration) throw new Error('请点按继续播放伴奏')
      return
    }
    if (generation !== this.sourceGeneration) return

    const measuredAt = this.ctx.currentTime
    const measuredPosition = element.currentTime
    const openAt = Math.max(measuredAt, targetTime, measuredAt + targetOffset - measuredPosition)
    this.sourceStart = openAt
    gate.gain.cancelScheduledValues(measuredAt)
    gate.gain.setValueAtTime(0, measuredAt)
    if (openAt > measuredAt + 0.01) gate.gain.setValueAtTime(0, openAt)
    gate.gain.linearRampToValueAtTime(1, Math.max(openAt, measuredAt + 0.002) + 0.006)
    this.started = true
  }

  private lastDrift = 0
  private lastSeek = -Infinity

  /** 听众及副唱保持原速，连续严重偏差才在已缓冲范围内重新定位。 */
  alignPosition(expected: number) {
    if (!this.started || expected < 0 || this.ctx.currentTime < this.sourceStart) return
    const el = this.accompElement
    if (el && (el.paused || el.seeking || el.readyState < 3)) return
    const delta = expected - this.currentPosition()
    const severe = Math.abs(delta) > 0.9
    this.driftCount = severe && this.lastDrift * Math.sign(delta) > 0.9 ? this.driftCount + 1 : 0
    const persistent = this.driftCount >= 2
    this.lastDrift = delta
    const now = this.ctx.currentTime
    if (persistent && now - this.lastSeek > 20 && expected < this.duration) {
      if (el) {
        for (let i = 0; i < el.buffered.length; i++) {
          if (el.buffered.start(i) <= expected && el.buffered.end(i) > expected) {
            el.currentTime = expected
            this.lastSeek = now
            this.driftCount = 0
            return true
          }
        }
      } else {
        this.lastSeek = now
        void this.start(now, expected).catch(() => {})
        this.driftCount = 0
        return true
      }
      return
    }
  }

  pause(): void {
    if (this.started) this.backingDelay?.flush()
    this.lastVoiceAt = -Infinity
    this.balanceBacking(0)
    this.lastDrift = 0
    this.driftCount = 0
    this.sourceGeneration++
    this.started = false
    if (this.startTimer) clearTimeout(this.startTimer)
    this.startTimer = null
    this.cancelStart?.()
    this.cancelStart = null
    if (this.accompSource) {
      try { this.accompSource.stop() } catch {}
      this.accompSource.disconnect()
      this.accompSource = null
    }
    this.accompElement?.pause()
    if (this.gateGain) {
      this.gateGain.gain.cancelScheduledValues(this.ctx.currentTime)
      this.gateGain.gain.setValueAtTime(0, this.ctx.currentTime)
    }
  }

  currentPosition(): number {
    if (!this.started) return 0
    if (this.accompElement) return this.accompElement.currentTime
    return this.initialPosition + Math.max(0, this.ctx.currentTime - this.sourceStart)
  }

  stopAccompaniment(): void {
    this.cancelLoad?.()
    this.cancelLoad = null
    this.pause()
    this.releaseElement()
    this.accompBuffer = null
  }

  private releaseElement() {
    if (this.accompElement) {
      this.accompElement.removeAttribute('src')
      this.accompElement.load()
      this.accompElement.remove()
      this.accompElement = null
    }
    if (this.assetUrl) URL.revokeObjectURL(this.assetUrl)
    this.assetUrl = ''
    this.accompElementSource?.disconnect()
    this.accompElementSource = null
    this.gateGain?.disconnect()
    this.gateGain = null
  }

  dispose(): void {
    this.stopAccompaniment()
    this.backingDelay?.disconnect()
    this.monitorProbe?.disconnect()
    this.monitorProbe = null

    try {
      this.micSource?.disconnect()
    } catch (e) {}
    this.micSource = null

    const nodes: AudioNode[] = [
      this.micSplitter, this.micMono, ...this.floorNodes,
      this.micSendDrive, this.highpass, this.presence, this.vocalComp, this.dryGain,
      this.preDelay, this.convolver, this.wetGain, this.vocalBus,
      this.accompGain, this.accompLimiter, this.monitorGain,
      ...(this.monitorVoice?.nodes ?? []), this.monitorLimiter,
      this.sendGain, this.sendLimiter, this.sendDest, this.sendMeter.node,
    ]
    nodes.forEach((n) => {
      try {
        n.disconnect()
      } catch (e) {}
    })

    // 发送轨由 WebRTC 持有，停止它避免退出后残留音频轨
    try {
      this.sendDest.stream.getTracks().forEach((t) => t.stop())
    } catch (e) {}
  }

  /** 已过预约时刻且播放器真的在推进，才能给听众发起播时间。 */
  get playing(): boolean {
    if (!this.started || this.ctx.state !== 'running' || this.ctx.currentTime < this.sourceStart) return false
    const el = this.accompElement
    return !el || (!el.paused && !el.seeking && el.readyState >= 3)
  }

  /** 是否已开始播放 */
  get isStarted(): boolean {
    return this.started
  }
}
