/**
 * iOS 16.4+ AudioSession 处理
 *
 * 正常情况不要显式设置 audioSession：Safari 会按内容自动管理，
 * 页面手动钉成 playback 会让后续 getUserMedia 抛
 * InvalidStateError: AudioSession category is not compatible with audio capture。
 * 只有会话确实残留为 playback 时，才临时切到 play-and-record 并重试。
 */

export interface MicRequestResult {
  stream: MediaStream
  /** 是否临时改过 audioSession，释放麦克风后需要还原为 auto */
  boosted: boolean
}

export function audioSessionType(): string {
  try {
    return (navigator as any).audioSession?.type || 'n/a'
  } catch (e) {
    return 'n/a'
  }
}

export function isIOSDevice(): boolean {
  const ua = navigator.userAgent || ''
  if (/iPhone|iPad|iPod/i.test(ua)) return true
  // iPadOS 13+ 桌面版 UA
  return /Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1
}

function forceCaptureSession(): boolean {
  try {
    const session = (navigator as any).audioSession
    if (!session) return false
    if (session.type === 'play-and-record') return false
    session.type = 'play-and-record'
    return true
  } catch (e) {
    return false
  }
}

export function restoreAudioSession(boosted: boolean) {
  if (!boosted) return
  try {
    const session = (navigator as any).audioSession
    if (session && session.type !== 'auto') session.type = 'auto'
  } catch (e) {}
}

export async function requestMicStream(
  constraints: MediaStreamConstraints
): Promise<MicRequestResult> {
  try {
    const stream = await navigator.mediaDevices.getUserMedia(constraints)
    return { stream, boosted: false }
  } catch (e: any) {
    if (e?.name !== 'InvalidStateError') throw e
    // 会话被上一个页面状态钉在 playback：切到 play-and-record 再试一次
    const boosted = forceCaptureSession()
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints)
      return { stream, boosted }
    } catch (retryError) {
      restoreAudioSession(boosted)
      throw retryError
    }
  }
}
