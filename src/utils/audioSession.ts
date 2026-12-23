/**
 * iOS 16.4+ AudioSession 处理
 *
 * 单独播放语音时使用 playback，iOS 本站采集期间固定 play-and-record，结束后还原。
 * 有存活麦克风/待处理采集时不得切 playback，否则会让采集或播放中断。
 * 同时处理控制中心、系统录屏引发的 interrupted 状态。
 */

export interface MicRequestResult {
  stream: MediaStream
  /** 是否临时改过 audioSession，释放麦克风后需要还原为 auto */
  boosted: boolean
}

interface BrowserAudioSession extends EventTarget {
  type: string
  state?: string
}

const captureStreams = new Set<MediaStream>()
const playbackOwners = new Set<HTMLMediaElement>()
let pendingCaptures = 0
let captureSessionForced = false
const contextResumes = new WeakMap<AudioContext, Promise<void>>()

export const MONITOR_BUFFER_SECONDS = 128 / 48000

export function lowLatencyInput(): MediaTrackConstraints & { latency?: ConstrainDouble } {
  const supported = navigator.mediaDevices?.getSupportedConstraints?.()
  return supported && 'latency' in supported && supported.latency
    ? { latency: { ideal: MONITOR_BUFFER_SECONDS } }
    : {}
}

function getAudioSession(): BrowserAudioSession | undefined {
  return (navigator as Navigator & { audioSession?: BrowserAudioSession }).audioSession
}

function hasCapture(): boolean {
  for (const stream of captureStreams) {
    if (!stream.getAudioTracks().some((track) => track.readyState === 'live')) captureStreams.delete(stream)
  }
  return pendingCaptures > 0 || captureStreams.size > 0
}

export function isAudioSessionInterrupted(): boolean {
  return getAudioSession()?.state === 'interrupted'
}

/** 仅在没有本站麦克风采集时声明媒体播放，避免与通话/录音争抢会话类型。 */
export function beginAudioPlayback(el: HTMLMediaElement) {
  playbackOwners.add(el)
  if (!isIOSDevice() || hasCapture()) return
  try {
    const session = getAudioSession()
    if (session && session.type !== 'playback') session.type = 'playback'
  } catch {}
}

/**
 * K 歌需要在采集人声的同时稳定播放伴奏和耳返。
 * iOS 长时间停留在 play-and-record 会被 Safari 路由到听筒并压低媒体音量，
 * 因此只在 K 歌拿到麦克风后切回媒体播放会话；普通语音通话仍保留原来的通话会话。
 */
export function preferPlaybackDuringCapture(): boolean {
  if (!isIOSDevice()) return false
  try {
    const session = getAudioSession()
    if (!session) return false
    if (session.type !== 'playback') session.type = 'playback'
    return session.type === 'playback'
  } catch {
    return false
  }
}

export function endAudioPlayback(el: HTMLMediaElement) {
  if (!playbackOwners.delete(el) || playbackOwners.size || hasCapture()) return
  try {
    const session = getAudioSession()
    if (session?.type === 'playback') session.type = 'auto'
  } catch {}
}

/** 控制中心/系统录屏可能只触发会话中断，不触发页面 visibilitychange。 */
export function observeAudioInterruption(interrupted: () => void, recovered: () => void): () => void {
  if (!isIOSDevice()) return () => {}
  const session = getAudioSession()
  let wasInterrupted = isAudioSessionInterrupted()
  const onSessionChange = () => {
    const next = isAudioSessionInterrupted()
    const previous = wasInterrupted
    wasInterrupted = next
    if (next && !previous) interrupted()
    else if (!next && previous) recovered()
  }
  const onVisible = () => {
    if (document.visibilityState !== 'visible') return
    if (isAudioSessionInterrupted()) onSessionChange()
    else { wasInterrupted = false; recovered() }
  }
  session?.addEventListener?.('statechange', onSessionChange)
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('pageshow', onVisible)
  window.addEventListener('focus', onVisible)
  return () => {
    session?.removeEventListener?.('statechange', onSessionChange)
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('pageshow', onVisible)
    window.removeEventListener('focus', onVisible)
  }
}

/** Safari 的 interrupted 上下文可能需要先 suspend 再 resume；合并并发恢复。 */
export function resumeAudioContext(ctx: AudioContext): Promise<void> {
  const pending = contextResumes.get(ctx)
  if (pending) return pending
  if (ctx.state === 'closed' || ctx.state === 'running' || isAudioSessionInterrupted()) return Promise.resolve()
  const resume = async () => {
    if ((ctx.state as string) === 'interrupted') await ctx.suspend()
    if (ctx.state !== 'closed' && !isAudioSessionInterrupted()) await ctx.resume()
  }
  const operation = resume().finally(() => contextResumes.delete(ctx))
  contextResumes.set(ctx, operation)
  return operation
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
  if ((!boosted && !captureSessionForced && !playbackOwners.size) || hasCapture()) return
  try {
    const session = getAudioSession()
    const type = playbackOwners.size ? 'playback' : 'auto'
    if (session && session.type !== type) session.type = type
    captureSessionForced = false
  } catch (e) {}
}

export async function requestMicStream(
  constraints: MediaStreamConstraints
): Promise<MicRequestResult> {
  pendingCaptures++
  try {
    // iOS 每轮采集明确使用同一种双向会话，避免铃声/语音消息/后台恢复的先后次序改变路由。
    try {
      const session = getAudioSession()
      if (isIOSDevice() && session) {
        if (session.type !== 'play-and-record') session.type = 'play-and-record'
        captureSessionForced = true
      } else if (session?.type === 'playback') session.type = 'auto'
    } catch {}
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints)
      captureStreams.add(stream)
      return { stream, boosted: false }
    } catch (e: any) {
      if (e?.name !== 'InvalidStateError') throw e
      const boosted = forceCaptureSession()
      try {
        const stream = await navigator.mediaDevices.getUserMedia(constraints)
        captureStreams.add(stream)
        return { stream, boosted }
      } catch (retryError) {
        // finally 解除 pendingCaptures 后才能还原会话。
        if (boosted) {
          try { const session = getAudioSession(); if (session) session.type = 'auto' } catch {}
        }
        throw retryError
      }
    }
  } finally {
    pendingCaptures--
    if (!hasCapture()) restoreAudioSession(false)
  }
}
