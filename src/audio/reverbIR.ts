/**
 * 混响 IR（脉冲响应）运行时生成
 *
 * 原理（Moorer, "About This Reverberation Business"）：
 * 指数衰减的白噪声听起来就是个还不错的混响。
 * 再叠一个随时间下扫的低通，模拟高频先衰减的物理规律。
 *
 * 优点：零外部资源、零许可证风险、零网络请求、参数可调。
 */

export type ReverbPreset = 'off' | 'small' | 'ktv' | 'hall' | 'studio'

export interface ReverbParams {
  /** T60：衰减到 -60dB 的时间（秒） */
  decayTime: number
  /** 低通起点频率（Hz） */
  lpStart: number
  /** 低通终点频率（Hz），在 T60 处 */
  lpEnd: number
  /** 淡入时长（秒），避免 IR 开头的硬脉冲产生咔声 */
  fadeIn: number
  /** 声道数：移动端建议 1，桌面 2 */
  channels: number
  /** 混响湿度（wet gain） */
  wet: number
  /** 预延迟（秒），避免混响糊住辅音 */
  preDelay: number
}

/** 预设参数表（依据 docs/karaoke-research.md §3.5） */
export const REVERB_PRESETS: Record<ReverbPreset, ReverbParams> = {
  off: { decayTime: 0, lpStart: 0, lpEnd: 0, fadeIn: 0, channels: 1, wet: 0, preDelay: 0 },
  small: { decayTime: 1.2, lpStart: 16000, lpEnd: 2000, fadeIn: 0.03, channels: 1, wet: 0.18, preDelay: 0.015 },
  ktv: { decayTime: 1.8, lpStart: 16000, lpEnd: 1500, fadeIn: 0.04, channels: 1, wet: 0.25, preDelay: 0.02 },
  hall: { decayTime: 2.4, lpStart: 16000, lpEnd: 1200, fadeIn: 0.05, channels: 1, wet: 0.32, preDelay: 0.025 },
  studio: { decayTime: 0.9, lpStart: 18000, lpEnd: 3000, fadeIn: 0.02, channels: 1, wet: 0.14, preDelay: 0.01 },
}

/** IR 时长硬上限（秒）：超过在中低端安卓上会爆音 */
const MAX_DECAY = 2.5
const IR_RMS = 0.1

export function monitorWetScale(buffer: AudioBuffer): number {
  return 1 / (IR_RMS * Math.sqrt(buffer.length))
}

/**
 * 生成混响 IR
 *
 * @param ctx 必须使用实际采样率，不能硬编码 44100
 */
export function generateReverbIR(
  ctx: BaseAudioContext,
  params: ReverbParams
): AudioBuffer | null {
  const decay = Math.min(params.decayTime, MAX_DECAY)
  if (decay <= 0) return null

  const sampleRate = ctx.sampleRate
  const length = Math.floor(sampleRate * decay)
  if (length <= 0) return null

  const channels = Math.max(1, Math.min(2, params.channels))
  const buffer = ctx.createBuffer(channels, length, sampleRate)

  // 归一化系数：T60 时衰减到 -60dB
  // exp(-t * 6.9 / T60) 中 6.9 = ln(1000)
  const decayFactor = 6.9 / decay
  const fadeInSamples = Math.max(1, Math.floor(params.fadeIn * sampleRate))

  for (let ch = 0; ch < channels; ch++) {
    const data = buffer.getChannelData(ch)

    // 一阶低通的状态（模拟高频先衰减）
    let lpState = 0

    for (let i = 0; i < length; i++) {
      const t = i / sampleRate

      // 指数衰减包络
      const envelope = Math.exp(-t * decayFactor)

      // 低通系数随时间下扫：从 lpStart 降到 lpEnd
      const progress = i / length
      const cutoff = params.lpStart * Math.pow(params.lpEnd / params.lpStart, progress)
      // 一阶低通的 alpha（RC 系数）
      const alpha = Math.min(1, (2 * Math.PI * cutoff) / sampleRate)
      const white = Math.random() * 2 - 1
      lpState += alpha * (white - lpState)

      // 淡入，避免开头硬脉冲
      let fade = 1
      if (i < fadeInSamples) {
        fade = i / fadeInSamples
      }

      data[i] = lpState * envelope * fade
    }

    // RMS 归一化，让不同 decay 的 IR 响度接近
    normalizeRMS(data)
  }

  return buffer
}

/** 按 RMS 归一化 */
function normalizeRMS(data: Float32Array): void {
  let sumSq = 0
  for (let i = 0; i < data.length; i++) {
    sumSq += data[i] * data[i]
  }
  const rms = Math.sqrt(sumSq / data.length)
  if (rms < 1e-6) return

  // 目标 RMS：-20dBFS 左右，既不太响也不太小
  const gain = IR_RMS / rms
  for (let i = 0; i < data.length; i++) {
    data[i] *= gain
  }
}

/**
 * IR 缓存：同一预设 + 采样率只生成一次
 */
const irCache = new Map<string, AudioBuffer>()

export function getReverbIR(ctx: BaseAudioContext, preset: ReverbPreset, channels = REVERB_PRESETS[preset].channels): AudioBuffer | null {
  if (preset === 'off') return null
  const params = REVERB_PRESETS[preset]
  const key = `${preset}_${ctx.sampleRate}_${channels}`
  const cached = irCache.get(key)
  if (cached) return cached

  const ir = generateReverbIR(ctx, { ...params, channels })
  if (ir) irCache.set(key, ir)
  return ir
}

/** 清空缓存（切歌或退出时按需调用） */
export function clearIRCache(): void {
  irCache.clear()
}
