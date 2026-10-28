/**
 * 时钟同步
 *
 * 用 NTP 四时间戳法（单次请求-响应下即 Cristian 算法）估算服务端与本地的时间偏移。
 * 依据 docs/karaoke-research.md §5
 */

export type SyncQuality = 'good' | 'fair' | 'poor' | 'unknown'

export interface SyncSample {
  /** 客户端发送时刻（epoch ms） */
  t1: number
  /** 服务端收到时刻（epoch ms） */
  t2: number
  /** 服务端回复时刻（epoch ms） */
  t3: number
  /** 客户端收到时刻（epoch ms） */
  t4: number
  /** 往返时延 */
  rtt: number
  /** 时钟偏移：serverNow ≈ clientNow + offset */
  offset: number
}

export class ClockSync {
  /** 当前估算的时钟偏移（ms） */
  private offset = 0
  /** 样本历史 */
  private samples: SyncSample[] = []
  /** 最近一次同步的 performance 时间点 */
  private lastSyncPerf = 0
  /** 是否已同步过 */
  private synced = false

  /** 服务端时间 ≈ 本地 epoch 时间 + offset */
  get serverOffset(): number {
    return this.offset
  }

  get isSynced(): boolean {
    return this.synced
  }

  /** 按最小 RTT 评估的同步质量 */
  get quality(): SyncQuality {
    if (this.samples.length === 0) return 'unknown'
    const minRtt = Math.min(...this.samples.map((s) => s.rtt))
    if (minRtt < 80) return 'good'
    if (minRtt < 200) return 'fair'
    return 'poor'
  }

  /** 最小 RTT（ms） */
  get minRtt(): number {
    if (this.samples.length === 0) return Infinity
    return Math.min(...this.samples.map((s) => s.rtt))
  }

  /** 当前服务端时间（epoch ms） */
  serverNow(): number {
    return Date.now() + this.offset
  }

  /**
   * 记录一个采样
   * t1/t4 由客户端提供，t2/t3 由服务端回包提供
   */
  addSample(t1: number, t2: number, t3: number, t4: number): SyncSample {
    const rtt = t4 - t1 - (t3 - t2)
    const offset = (t2 - t1 + (t3 - t4)) / 2

    const sample: SyncSample = { t1, t2, t3, t4, rtt: Math.max(0, rtt), offset }
    this.samples.push(sample)

    // 只保留最近 20 个样本
    if (this.samples.length > 20) {
      this.samples.shift()
    }

    this.recalculate()
    this.lastSyncPerf = performance.now()
    this.synced = true

    return sample
  }

  /**
   * 重新计算偏移：取 RTT 最小的 3 个样本的 offset 中位数
   * （NTP clock filter 思想：路径最空的样本，不对称性最小）
   */
  private recalculate(): void {
    if (this.samples.length === 0) return

    const sorted = [...this.samples].sort((a, b) => a.rtt - b.rtt)
    const top = sorted.slice(0, Math.min(3, sorted.length))
    const offsets = top.map((s) => s.offset).sort((a, b) => a - b)

    const median = offsets.length % 2 === 1
      ? offsets[(offsets.length - 1) / 2]
      : (offsets[offsets.length / 2 - 1] + offsets[offsets.length / 2]) / 2

    // 抖动抑制：变化小于 30ms 时做一阶低通
    const diff = Math.abs(median - this.offset)
    if (this.synced && diff < 30) {
      this.offset = 0.7 * median + 0.3 * this.offset
    } else {
      this.offset = median
    }
  }

  /** 清空（退出 K 歌时调用） */
  reset(): void {
    this.samples = []
    this.offset = 0
    this.synced = false
    this.lastSyncPerf = 0
  }

  /** 距离上次同步多久了（ms） */
  get syncAge(): number {
    if (!this.lastSyncPerf) return Infinity
    return performance.now() - this.lastSyncPerf
  }
}
