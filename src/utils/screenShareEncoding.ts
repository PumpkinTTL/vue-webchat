export type ScreenQuality = '720p' | '1080p' | 'source'
export type ScreenFrameRate = 15 | 30 | 60

export const SCREEN_QUALITY_SIZES = {
  '720p': { width: 1280, height: 720 },
  '1080p': { width: 1920, height: 1080 },
} as const

const MOTION_LEVELS = [[1440, 60], [1080, 60], [900, 60], [720, 45], [720, 30], [540, 30], [480, 24], [480, 15]] as const
const DETAIL_LEVELS = [[1440, 30], [1080, 30], [1080, 24], [900, 24], [720, 24], [540, 24], [480, 15]] as const
const AUDIO_BITRATE_RESERVE = 300_000

export interface ScreenEncodingProfile {
  fps: number
  scale: number
  bitrate: number
  pixels: number
}

export function screenEncodingProfiles({ width, height }: MediaTrackSettings, quality: ScreenQuality, fps: ScreenFrameRate) {
  const preset = quality === 'source' ? undefined : SCREEN_QUALITY_SIZES[quality]
  const captureWidth = width || preset?.width || 1920
  const captureHeight = height || preset?.height || 1080
  const shortEdge = Math.min(captureWidth, captureHeight)
  const longEdge = Math.max(captureWidth, captureHeight)
  const scale = preset ? Math.max(1, shortEdge / preset.height, longEdge / preset.width) : 1

  function profile(frameRate: number, downscale: number): ScreenEncodingProfile {
    const pixels = captureWidth * captureHeight / downscale ** 2
    // 位数随像素数和帧率增长。这个值是上限，由 WebRTC 自己决定实际发送量。
    const bitrate = Math.max(400_000, Math.min(36_000_000, Math.round(pixels * (0.75 + 0.076 * frameRate) / 50_000) * 50_000))
    return { fps: frameRate, scale: downscale, bitrate, pixels }
  }

  const profiles = [profile(fps, scale)]
  for (const [edge, rate] of fps === 60 ? MOTION_LEVELS : DETAIL_LEVELS) {
    const candidate = profile(Math.min(rate, fps), Math.max(scale, shortEdge / edge))
    const previous = profiles[profiles.length - 1]!
    if (candidate.scale > previous.scale || candidate.fps < previous.fps) profiles.push(candidate)
  }
  return profiles
}

export interface ScreenEncodingSample {
  timestamp: number
  frameRate?: number
  sourceFrameRate?: number
  framePixels?: number
  sentBitrate?: number
  availableBitrate?: number
  packetDelayMs?: number
  fractionLost?: number
  reason?: string
}

export class ScreenShareAdaptation {
  level = 0
  private badSamples = 0
  private goodSamples = 0
  private recoveryLevel = 0
  private startedAt: number | undefined
  private hadStableOutput = false
  private budgetAtDowngrade: number | undefined
  private levelChangedAt = -Infinity
  private upgradedAt = -Infinity
  private recoverAfter = -Infinity

  resetEvidence() {
    this.badSamples = this.goodSamples = this.recoveryLevel = 0
  }

  observe(profiles: ScreenEncodingProfile[], sample: ScreenEncodingSample) {
    this.level = Math.min(this.level, profiles.length - 1)
    const current = profiles[this.level]!
    const higher = profiles[this.level - 1]
    const { timestamp, reason, frameRate, sourceFrameRate, framePixels, sentBitrate, availableBitrate } = sample
    const loss = sample.fractionLost ?? 0
    const packetDelay = sample.packetDelayMs ?? 0
    this.startedAt ??= timestamp
    const warmingUp = timestamp - this.startedAt < 5000
    // 等换档产生的关键帧和旧队列通过，再判断新档位的表现。
    if (timestamp - this.levelChangedAt < 2400) return
    const budget = availableBitrate == null ? undefined : Math.max(0, availableBitrate * 0.9 - AUDIO_BITRATE_RESERVE)
    const expectedFps = Math.min(current.fps, sourceFrameRate ?? current.fps)
    const fpsLow = expectedFps >= 10 && frameRate != null && frameRate < expectedFps * 0.76
    const moving = (sourceFrameRate ?? frameRate ?? 0) >= 8
    const smaller = framePixels != null && framePixels < current.pixels * 0.83
    const sendingNearBudget = budget != null && budget < current.bitrate * 0.72
      && (sentBitrate ?? 0) > Math.max(140_000, budget * 0.75)
    const queueing = packetDelay >= (warmingUp ? 150 : 100)
      || (!warmingUp && packetDelay >= 45 && (fpsLow || reason === 'bandwidth' || loss >= 0.03))
    const constrained = queueing || loss >= (warmingUp ? 0.14 : 0.08)
      || (!warmingUp && reason === 'bandwidth' && moving && (fpsLow || smaller || sendingNearBudget))
    const overloaded = reason === 'cpu' && moving && (fpsLow || smaller)
    const backedUp = constrained || overloaded
    this.badSamples = backedUp ? this.badSamples + 1 : 0
    if (!backedUp && !smaller && reason === 'none' && (frameRate ?? 0) >= current.fps * 0.83) {
      this.hadStableOutput = true
    }

    if (this.badSamples >= 2 && this.level < profiles.length - 1) {
      // 初次发送时的带宽估计仍在上升，先小步调整。
      const canJump = !warmingUp && (this.hadStableOutput || timestamp - this.startedAt >= 10000)
      const affordable = canJump && constrained && budget != null
        ? profiles.findIndex(profile => profile.bitrate <= budget * 1.12) : this.level + 1
      this.level = affordable < 0 ? profiles.length - 1 : Math.max(this.level + 1, affordable)
      this.levelChangedAt = timestamp
      this.budgetAtDowngrade = budget
      if (timestamp - this.upgradedAt < 6000) this.recoverAfter = timestamp + 12000
      this.resetEvidence()
      return
    }

    const stable = higher && !backedUp && reason !== 'cpu' && packetDelay < 50
      && loss < 0.03 && timestamp >= this.recoverAfter
    // 带宽相对降档时明显回升，可以更早恢复。码率上限不是升档的最低码率。
    const improved = budget != null && this.budgetAtDowngrade != null && budget >= this.budgetAtDowngrade * 1.45
    const headroom = higher && budget != null && budget >= higher.bitrate * (improved ? 0.68 : 0.84)
    const canProbe = moving && !fpsLow && (budget == null ? reason !== 'bandwidth' : budget >= current.bitrate * 0.8)
    if (!stable || (!headroom && !canProbe)) {
      this.goodSamples = this.recoveryLevel = 0
      return
    }

    const affordable = headroom && budget != null ? profiles.findIndex(profile => profile.bitrate * (improved ? 0.75 : 0.9) <= budget) : -1
    const proposed = affordable >= 0 ? Math.min(this.level - 1, affordable) : this.level - 1
    this.recoveryLevel = Math.max(this.recoveryLevel, proposed)
    if (++this.goodSamples >= (headroom ? 4 : 9)) {
      this.level = this.recoveryLevel
      this.upgradedAt = this.levelChangedAt = timestamp
      if (!this.level) this.budgetAtDowngrade = undefined
      this.resetEvidence()
    }
  }
}
