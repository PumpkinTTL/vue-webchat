/**
 * K 歌音频引擎
 *
 * 职责：音频图构建、伴奏调度、混响、耳返、发送轨切换、清理。
 * 纯 TS 类，不依赖 Vue，便于测试和复用。
 *
 * 音频图（依据 docs/karaoke-research.md §2.1）：
 *
 *   伴奏源 → accompGain ─────────────────┐
 *                                        │
 *   麦克风 → 高通 → EQ → 压缩 ─┬→ dry ──┤
 *                              │         ├→ vocalBus ─┬→ monitorGain → 耳机
 *                              └→ preDelay → convolver → wet ─┘        │
 *                                                                      └→ sendGain
 *                                                                          → MediaStreamDestination → WebRTC
 */

import { getReverbIR, REVERB_PRESETS, type ReverbPreset } from './reverbIR'

export type AccompanimentMode = 'buffer' | 'element'

export interface KaraokeEngineOptions {
  /** 移动端强制走 <audio> 路径 */
  preferElement?: boolean
}

export class KaraokeEngine {
  private ctx: AudioContext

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
  private highpass: BiquadFilterNode
  private presence: BiquadFilterNode
  private vocalComp: DynamicsCompressorNode
  private dryGain: GainNode
  private preDelay: DelayNode
  private convolver: ConvolverNode
  private wetGain: GainNode
  private vocalBus: GainNode

  // ---- 输出 ----
  private monitorGain: GainNode
  private masterLimiter: DynamicsCompressorNode
  private sendGain: GainNode
  private sendDest: MediaStreamAudioDestinationNode

  // ---- 评分 ----
  private analyser: AnalyserNode
  private levelData: Float32Array

  // ---- 状态 ----
  private mode: AccompanimentMode = 'buffer'
  private started = false

  constructor(ctx: AudioContext, _options: KaraokeEngineOptions = {}) {
    this.ctx = ctx

    // 伴奏
    this.accompGain = ctx.createGain()
    this.accompGain.gain.value = 1

    // 人声处理链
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
    this.monitorGain.gain.value = 0.8

    this.masterLimiter = ctx.createDynamicsCompressor()
    this.masterLimiter.threshold.value = -3
    this.masterLimiter.knee.value = 0
    this.masterLimiter.ratio.value = 20
    this.masterLimiter.attack.value = 0.002
    this.masterLimiter.release.value = 0.1

    this.sendGain = ctx.createGain()
    this.sendGain.gain.value = 1

    this.sendDest = ctx.createMediaStreamDestination()

    // 评分：从压缩后的人声取电平（不影响监听/发送链路）
    this.analyser = ctx.createAnalyser()
    this.analyser.fftSize = 1024
    this.levelData = new Float32Array(this.analyser.fftSize)
    this.vocalComp.connect(this.analyser)

    // ---- 连接 ----
    // 人声：麦克风（后续 setMicStream 接）→ 高通 → EQ → 压缩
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

    // vocalBus 分叉：监听 + 发送
    this.vocalBus.connect(this.monitorGain)
    this.vocalBus.connect(this.sendGain)
    this.sendGain.connect(this.sendDest)

    // 伴奏 + 人声 → 总限幅 → 耳机
    this.accompGain.connect(this.masterLimiter)
    this.monitorGain.connect(this.masterLimiter)
    this.masterLimiter.connect(ctx.destination)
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
    this.micSource.connect(this.highpass)
  }

  /** 设置伴奏音量 */
  setAccompanimentVolume(v: number): void {
    const safe = Math.max(0, Math.min(1.5, v))
    this.accompGain.gain.setTargetAtTime(safe, this.ctx.currentTime, 0.02)
  }

  /** 设置耳返音量 */
  setMonitorVolume(v: number): void {
    const safe = Math.max(0, Math.min(1.5, v))
    this.monitorGain.gain.setTargetAtTime(safe, this.ctx.currentTime, 0.02)
  }

  /** 闭麦：只切断发送，不切断本地耳返 */
  setSendMuted(muted: boolean): void {
    this.sendGain.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.02)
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
    }
    this.preDelay.delayTime.setTargetAtTime(params.preDelay, now, 0.02)
    this.wetGain.gain.setTargetAtTime(params.wet, now, 0.05)
  }

  /**
   * 加载伴奏
   * @param url 必须同源或带 CORS，否则音频图输出静音
   */
  async loadAccompaniment(url: string, preferElement = false): Promise<void> {
    await this.stopAccompaniment()

    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)
    this.mode = preferElement || isMobile ? 'element' : 'buffer'

    if (this.mode === 'buffer') {
      const res = await fetch(url, { credentials: 'same-origin' })
      if (!res.ok) throw new Error('伴奏加载失败')
      const arrayBuffer = await res.arrayBuffer()
      this.accompBuffer = await this.ctx.decodeAudioData(arrayBuffer)
    } else {
      await this.setupElementSource(url)
    }
  }

  /** 建立 <audio> + MediaElementAudioSourceNode 路径 */
  private async setupElementSource(url: string): Promise<void> {
    if (this.accompElement) {
      this.accompElement.pause()
      this.accompElement.src = ''
    }

    const el = document.createElement('audio')
    el.src = url
    el.preload = 'auto'
    el.crossOrigin = 'anonymous'
    el.setAttribute('playsinline', 'true')
    el.style.display = 'none'
    document.body.appendChild(el)
    this.accompElement = el

    // 开闸 gain：默认为 0，起播时拉起来
    this.gateGain = this.ctx.createGain()
    this.gateGain.gain.value = 0
    this.gateGain.connect(this.accompGain)

    this.accompElementSource = this.ctx.createMediaElementSource(el)
    this.accompElementSource.connect(this.gateGain)

    // 等待元数据
    await new Promise<void>((resolve, reject) => {
      const onLoaded = () => {
        el.removeEventListener('loadedmetadata', onLoaded)
        el.removeEventListener('error', onError)
        resolve()
      }
      const onError = () => {
        el.removeEventListener('loadedmetadata', onLoaded)
        el.removeEventListener('error', onError)
        reject(new Error('伴奏加载失败'))
      }
      el.addEventListener('loadedmetadata', onLoaded)
      el.addEventListener('error', onError)
    })
  }

  /**
   * 起播
   * @param when 在 AudioContext 时间轴上何时开始（ctx.currentTime + 秒）
   * @param offset 从歌曲第几秒开始
   */
  async start(when: number, offsetSec = 0): Promise<void> {
    this.started = true

    // 重新起播（seek / 重同步 / 继续）前先停掉旧源，否则会双轨叠音
    if (this.accompSource) {
      try {
        this.accompSource.stop()
      } catch (e) {}
      try {
        this.accompSource.disconnect()
      } catch (e) {}
      this.accompSource = null
    }
    if (this.accompElement) {
      try {
        this.accompElement.pause()
      } catch (e) {}
    }
    if (this.gateGain) {
      this.gateGain.gain.cancelScheduledValues(this.ctx.currentTime)
      this.gateGain.gain.setValueAtTime(0, this.ctx.currentTime)
    }

    if (this.mode === 'buffer' && this.accompBuffer) {
      const src = this.ctx.createBufferSource()
      src.buffer = this.accompBuffer
      src.connect(this.accompGain)
      src.start(when, Math.max(0, offsetSec))
      this.accompSource = src
      return
    }

    // element 路径：延迟开闸法
    if (this.accompElement) {
      const el = this.accompElement
      el.currentTime = Math.max(0, offsetSec)
      el.muted = false
      el.volume = 1

      try {
        await el.play()
      } catch (e) {
        throw new Error('伴奏播放被浏览器拦截，请点击页面后重试')
      }

      // 稳定 200ms 后读取实际位置，计算开闸时刻
      await new Promise((r) => setTimeout(r, 200))

      const p0 = el.currentTime
      const c0 = this.ctx.currentTime
      // 目标位置 = offsetSec + 已过去的时间差
      const targetPos = offsetSec + Math.max(0, when - c0)
      const openAt = c0 + Math.max(0, targetPos - p0)

      if (this.gateGain) {
        this.gateGain.gain.cancelScheduledValues(this.ctx.currentTime)
        this.gateGain.gain.setValueAtTime(0, openAt)
        this.gateGain.gain.linearRampToValueAtTime(1, openAt + 0.005)
      }
    }
  }

  /** 暂停 */
  pause(): void {
    if (this.accompSource) {
      try {
        this.accompSource.stop()
      } catch (e) {}
      this.accompSource.disconnect()
      this.accompSource = null
    }
    if (this.accompElement) {
      this.accompElement.pause()
    }
    if (this.gateGain) {
      this.gateGain.gain.cancelScheduledValues(this.ctx.currentTime)
      this.gateGain.gain.setValueAtTime(0, this.ctx.currentTime)
    }
  }

  /** 当前播放位置（秒） */
  currentPosition(): number {
    if (this.mode === 'element' && this.accompElement) {
      return this.accompElement.currentTime
    }
    // buffer 路径由调用方用 ctx.currentTime 换算
    return 0
  }

  /** 停止并释放伴奏 */
  async stopAccompaniment(): Promise<void> {
    this.pause()

    if (this.accompElement) {
      this.accompElement.src = ''
      this.accompElement.load()
      this.accompElement.remove()
      this.accompElement = null
    }
    try {
      this.accompElementSource?.disconnect()
    } catch (e) {}
    this.accompElementSource = null
    this.accompBuffer = null
    this.started = false
  }

  /** 完整清理（退出 K 歌必须调用，否则 iOS 上 AudioContext 名额不释放） */
  async dispose(): Promise<void> {
    await this.stopAccompaniment()

    try {
      this.micSource?.disconnect()
    } catch (e) {}
    this.micSource = null

    const nodes: AudioNode[] = [
      this.highpass, this.presence, this.vocalComp, this.dryGain,
      this.preDelay, this.convolver, this.wetGain, this.vocalBus,
      this.accompGain, this.monitorGain, this.masterLimiter,
      this.sendGain, this.sendDest, this.analyser,
    ]
    nodes.forEach((n) => {
      try {
        n.disconnect()
      } catch (e) {}
    })

    try {
      this.gateGain?.disconnect()
    } catch (e) {}
    this.gateGain = null

    // 发送轨由 WebRTC 持有，停止它避免退出后残留音频轨
    try {
      this.sendDest.stream.getTracks().forEach((t) => t.stop())
    } catch (e) {}

    // 注意：传入的 micStream 属于 voiceCall，不能在这里 stop，
    // 否则退出 K 歌后通话会彻底没声音；麦克风由 voiceCall 统一释放。
  }

  /** 是否已开始播放 */
  get isStarted(): boolean {
    return this.started
  }
}
