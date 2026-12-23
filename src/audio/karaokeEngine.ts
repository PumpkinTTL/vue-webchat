/**
 * K 歌音频引擎
 *
 * 职责：音频图构建、伴奏调度、混响、耳返、发送轨切换、清理。
 * 纯 TS 类，不依赖 Vue，便于测试和复用。
 */

import { getReverbIR, monitorWetScale, REVERB_PRESETS, type ReverbPreset } from './reverbIR'
import { createMonitorLimiter, createVocalTone } from './vocalMonitor'

export type AccompanimentMode = 'buffer' | 'element'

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
  private highpass: BiquadFilterNode
  private presence: BiquadFilterNode
  private vocalComp: DynamicsCompressorNode
  private dryGain: GainNode
  private preDelay: DelayNode
  private convolver: ConvolverNode
  private wetGain: GainNode
  private vocalBus: GainNode

  // ---- 输出 ----
  private monitorVoice: ReturnType<typeof createVocalTone>
  private direct = true
  private monitorGain: GainNode
  private monitorLimiter: WaveShaperNode
  private accompLimiter: DynamicsCompressorNode
  private backingDelay: DelayNode
  private sendGain: GainNode
  private sendDest: MediaStreamAudioDestinationNode

  // ---- 评分 ----
  private analyser: AnalyserNode
  private levelData: Float32Array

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
    this.micSendDrive.gain.value = 2.6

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
    this.monitorVoice = createVocalTone(ctx, 'studio')
    this.monitorGain = ctx.createGain()
    this.monitorGain.gain.value = 0
    this.monitorLimiter = createMonitorLimiter(ctx)

    this.backingDelay = ctx.createDelay(0.5)
    this.accompLimiter = ctx.createDynamicsCompressor()
    this.accompLimiter.threshold.value = -3
    this.accompLimiter.knee.value = 0
    this.accompLimiter.ratio.value = 20
    this.accompLimiter.attack.value = 0.002
    this.accompLimiter.release.value = 0.1

    this.sendGain = ctx.createGain()
    this.sendGain.gain.value = 1
    this.sendLimiter = createMonitorLimiter(ctx)

    this.sendDest = ctx.createMediaStreamDestination()
    try { this.sendDest.channelCount = 1 } catch { /* 固定双声道的实现会自动复制单声道人声 */ }

    // 评分：从压缩后的人声取电平（不影响监听/发送链路）
    this.analyser = ctx.createAnalyser()
    this.analyser.fftSize = 1024
    this.levelData = new Float32Array(this.analyser.fftSize)
    this.vocalComp.connect(this.analyser)

    // ---- 连接 ----
    // 人声：麦克风（后续 setMicStream 接）→ 左右声道求和为单声道 → 两条独立支路
    this.micSplitter.connect(this.micMono, 0)
    this.micSplitter.connect(this.micMono, 1)

    // 发送：前置增益 → 高通 → EQ → 压缩
    this.micSendDrive.connect(this.highpass)
    this.highpass.connect(this.presence)
    this.presence.connect(this.vocalComp)

    // 干声
    this.vocalComp.connect(this.dryGain)
    this.dryGain.connect(this.vocalBus)

    // 湿声：压缩 → preDelay → convolver → wet → vocalBus
    this.vocalComp.connect(this.preDelay)
    this.preDelay.connect(this.convolver)
    this.convolver.connect(this.wetGain)
    this.wetGain.connect(this.vocalBus)

    this.vocalBus.connect(this.sendGain)
    this.sendGain.connect(this.sendLimiter)
    this.sendLimiter.connect(this.sendDest)

    // 耳返只走本地干声，不把 convolutional 混响和发送压缩延迟混进监听。
    // 混响仍保留在 vocalBus 上发给对方，因此对方听到的舞台感不受影响。
    this.micMono.connect(this.micSendDrive)
    this.micMono.connect(this.monitorGain)
    this.monitorGain.connect(this.monitorLimiter)
    this.accompGain.connect(this.accompLimiter)
    this.accompLimiter.connect(this.backingDelay)
    this.backingDelay.connect(this.monitorLimiter)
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
    const safe = Math.max(0, Math.min(1.5, v))
    this.accompGain.gain.setTargetAtTime(safe, this.ctx.currentTime, 0.02)
  }

  /** 直通模式在采集图内监听，绕过音色和动态处理，保留双耳居中与峰值保护。 */
  setDirectMonitor(direct: boolean) {
    if (this.direct === direct) return
    this.direct = direct
    if (direct) {
      this.micMono.disconnect(this.monitorVoice.input)
      this.monitorVoice.output.disconnect(this.monitorGain)
      this.micMono.connect(this.monitorGain)
    } else {
      this.micMono.disconnect(this.monitorGain)
      this.micMono.connect(this.monitorVoice.input)
      this.monitorVoice.output.connect(this.monitorGain)
    }
  }

  setListenerDelay(ms: number) {
    const delay = this.backingDelay.delayTime
    const now = this.ctx.currentTime
    delay.cancelScheduledValues(now)
    if (this.started) delay.setTargetAtTime(ms / 1000, now, 0.35)
    else delay.setValueAtTime(ms / 1000, now)
  }

  get localMix(): AudioNode {
    return this.monitorLimiter
  }

  /** 设置耳返音量 */
  setMonitorVolume(v: number): void {
    const safe = Math.max(0, Math.min(1.5, v))
    this.monitorGain.gain.setTargetAtTime(safe * (this.direct ? 1.7 : 1), this.ctx.currentTime, 0.005)
  }

  /** 闭麦：只切断发送，不切断本地耳返 */
  setSendMuted(muted: boolean): void {
    for (const track of this.sendStream.getAudioTracks()) track.enabled = !muted
    this.sendGain.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.004)
  }

  /** 当前人声 RMS 电平（0~1），评分与电平条用 */
  getVocalLevel(): number {
    this.analyser.getFloatTimeDomainData(this.levelData)
    let sum = 0
    for (let i = 0; i < this.levelData.length; i++) {
      sum += this.levelData[i] * this.levelData[i]
    }
    return Math.sqrt(sum / this.levelData.length)
  }

  /** 切换混响预设（100ms 斜坡避免爆音） */
  setReverb(preset: ReverbPreset): void {
    const params = REVERB_PRESETS[preset]
    const now = this.ctx.currentTime

    if (preset === 'off') {
      this.wetGain.gain.setTargetAtTime(0, now, 0.05)
      return
    }

    const ir = getReverbIR(this.ctx, preset)
    if (ir) {
      this.convolver.buffer = ir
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
    this.lastSeek = -Infinity
    const generation = this.sourceGeneration
    const controller = new AbortController()
    this.cancelLoad = () => controller.abort()
    const timeout = setTimeout(() => controller.abort(), 30000)
    try {
      const mobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || navigator.maxTouchPoints > 1
      // 调研结论：移动端 Safari 始终走原生流式 <audio>，整首 decodeAudioData
      // 会额外占用几十到上百 MB 内存，并阻塞 iOS WebContent 音频线程。
      const decode = !mobile && durationMs > 0 && durationMs <= 360000
      if (decode) {
        const response = await fetch(url, { credentials: 'same-origin', signal: controller.signal })
        if (!response.ok) throw new Error('伴奏下载失败')
        const arrayBuffer = await response.arrayBuffer()
        if (controller.signal.aborted) throw new Error('已取消加载')
        this.accompBuffer = await this.ctx.decodeAudioData(arrayBuffer)
        if (controller.signal.aborted) throw new Error('已取消加载')
        this.mode = 'buffer'
        return
      }
      this.mode = 'element'
      await this.setupElementSource(url, controller.signal)
    } finally {
      clearTimeout(timeout)
      if (this.sourceGeneration === generation) this.cancelLoad = null
    }
  }

  private async setupElementSource(url: string, signal: AbortSignal): Promise<void> {
    const element = document.createElement('audio')
    element.preload = 'auto'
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
    const triggerNow = this.ctx.currentTime
    // 从头播放时没有负时间，不能提前播放并吞掉前奏。
    const lead = Math.min(0.35, targetOffset)
    const delay = targetTime - lead - triggerNow
    if (delay > 0) {
      await new Promise<void>(resolve => {
        this.cancelStart = resolve
        this.startTimer = setTimeout(resolve, delay * 1000)
      })
    }
    if (generation !== this.sourceGeneration) return
    this.startTimer = null
    this.cancelStart = null

    element.playbackRate = 1
    const from = Math.max(0, targetOffset + this.ctx.currentTime - targetTime)
    if (Math.abs(element.currentTime - from) > 0.01) element.currentTime = from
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
    gate.gain.cancelScheduledValues(measuredAt)
    gate.gain.setValueAtTime(0, measuredAt)
    if (openAt > measuredAt + 0.01) gate.gain.setValueAtTime(0, openAt)
    gate.gain.linearRampToValueAtTime(1, Math.max(openAt, measuredAt + 0.002) + 0.006)
    this.started = true
  }

  private lastDrift = 0
  private lastSeek = -Infinity

  /** 小偏差平滑追齐。只有连续大幅落后且目标已经缓冲才重新定位。 */
  alignPosition(expected: number) {
    if (!this.started || expected < 0 || this.ctx.currentTime < this.sourceStart) return
    const el = this.accompElement
    if (el && (el.paused || el.seeking || el.readyState < 3)) return
    const delta = expected - this.currentPosition()
    const persistent = Math.abs(delta) > 0.45 && this.lastDrift * Math.sign(delta) > 0.45
    this.lastDrift = delta
    const now = this.ctx.currentTime
    if (persistent && now - this.lastSeek > 10 && expected < this.duration) {
      if (el) {
        for (let i = 0; i < el.buffered.length; i++) {
          if (el.buffered.start(i) <= expected && el.buffered.end(i) > expected) {
            el.currentTime = expected
            el.playbackRate = 1
            this.lastSeek = now
            break
          }
        }
      } else {
        this.lastSeek = now
        void this.start(now, expected)
      }
      return
    }
    if (el) {
      const rate = Math.abs(delta) < 0.035 ? 1 : delta > 0 ? 1.008 : 0.992
      if (Math.abs(rate - el.playbackRate) > 0.001) el.playbackRate = rate
    } else if (this.accompSource) {
      this.initialPosition = this.currentPosition()
      this.sourceStart = now
      this.accompSource.playbackRate.value = Math.abs(delta) < 0.025 ? 1 : delta > 0 ? 1.002 : 0.998
    }
  }

  pause(): void {
    this.lastDrift = 0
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
    return this.initialPosition + Math.max(0, this.ctx.currentTime - this.sourceStart) * (this.accompSource?.playbackRate.value ?? 1)
  }

  stopAccompaniment(): void {
    this.cancelLoad?.()
    this.cancelLoad = null
    this.pause()
    if (this.accompElement) {
      this.accompElement.removeAttribute('src')
      this.accompElement.load()
      this.accompElement.remove()
      this.accompElement = null
    }
    this.accompElementSource?.disconnect()
    this.accompElementSource = null
    this.gateGain?.disconnect()
    this.gateGain = null
    this.accompBuffer = null
  }

  dispose(): void {
    this.stopAccompaniment()

    try {
      this.micSource?.disconnect()
    } catch (e) {}
    this.micSource = null

    const nodes: AudioNode[] = [
      this.micSplitter, this.micMono,
      this.micSendDrive, this.highpass, this.presence, this.vocalComp, this.dryGain,
      this.preDelay, this.convolver, this.wetGain, this.vocalBus,
      this.accompGain, this.backingDelay, this.accompLimiter, this.monitorGain,
      ...this.monitorVoice.nodes, this.monitorLimiter,
      this.sendGain, this.sendLimiter, this.sendDest, this.analyser,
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

  /** 是否已开始播放 */
  get isStarted(): boolean {
    return this.started
  }
}
