/** 将已处理的音频连续封装为媒体文件片段，避免把实时流直接交给 srcObject 播放。 */
const LOSSLESS_MEDIA_TYPE = 'audio/mp4;codecs=alac'

function mediaConfiguration() {
  const Source = (window as Window & { ManagedMediaSource?: typeof MediaSource }).ManagedMediaSource || window.MediaSource
  if (!Source || typeof MediaRecorder === 'undefined') return null
  return Source.isTypeSupported(LOSSLESS_MEDIA_TYPE) && MediaRecorder.isTypeSupported(LOSSLESS_MEDIA_TYPE)
    ? { Source, mimeType: LOSSLESS_MEDIA_TYPE } : null
}

export function supportsLosslessMediaPlayback(): boolean {
  try { return !!mediaConfiguration() } catch { return false }
}

export interface LiveMediaPlayback {
  setMuted(muted: boolean): void
  stop(): void
  stats(): { mimeType: string; clock: number; bufferedAhead: number; active: boolean }
}

/**
 * 仅消费调用方生成的流，不申请麦克风、不停止任何传入音轨。
 * 首次真实时钟推进后通知切换；启动、解码或缓冲失败时由调用方恢复实时输出。
 * 媒体片段在内存中消费，不存储或上传；不能据此判断系统录屏是否成功收音。
 */
export function createLiveMediaPlayback(
  stream: MediaStream,
  onReady: () => void,
  onError: (error: unknown) => void,
): LiveMediaPlayback {
  const config = mediaConfiguration()
  if (!config) throw new Error('连续媒体播放不可用')
  const source = new config.Source()
  const player = document.createElement('audio')
  player.autoplay = true
  player.preload = 'auto'
  player.muted = true
  player.volume = 1
  player.disableRemotePlayback = true
  player.setAttribute('playsinline', 'true')
  player.style.display = 'none'
  const queue: ArrayBuffer[] = []
  const recorder = new MediaRecorder(stream, { mimeType: config.mimeType })
  let buffer: SourceBuffer | null = null
  let stopped = false
  let active = false
  let muted = false
  let readChain = Promise.resolve()
  let queuedBytes = 0
  let pendingChunks = 0
  let lastClock = 0
  let lastAdvance = performance.now()
  const started = lastAdvance
  let timer: ReturnType<typeof setInterval> | null = null
  let objectUrl = ''

  function stop() {
    if (stopped) return
    stopped = true
    if (timer) clearInterval(timer)
    recorder.ondataavailable = null
    recorder.onerror = null
    recorder.onstop = null
    source.removeEventListener('sourceopen', open)
    source.removeEventListener('sourceclose', closed)
    player.removeEventListener('error', failed)
    player.removeEventListener('pause', paused)
    buffer?.removeEventListener('updateend', drain)
    buffer?.removeEventListener('error', failed)
    try { if (recorder.state !== 'inactive') recorder.stop() } catch {}
    try { if (buffer?.updating) buffer.abort() } catch {}
    buffer = null
    try {
      player.pause()
      player.removeAttribute('src')
      player.load()
    } catch {}
    player.remove()
    if (objectUrl) URL.revokeObjectURL(objectUrl)
    queue.length = 0
    queuedBytes = 0
  }

  function fail(error: unknown) {
    if (stopped) return
    stop()
    onError(error)
  }

  function failed() { fail(player.error || new Error('媒体解码失败')) }
  function closed() { fail(new Error('媒体源被关闭')) }
  function paused() { if (active) fail(new Error('媒体播放被中断')) }

  function ahead() {
    try {
      if (stopped || !buffer?.buffered.length) return 0
      return Math.max(0, buffer.buffered.end(buffer.buffered.length - 1) - player.currentTime)
    } catch { return 0 }
  }

  function drain() {
    if (stopped || !buffer || buffer.updating || source.readyState !== 'open') return
    try {
      const next = queue.shift()
      if (next) {
        queuedBytes -= next.byteLength
        buffer.appendBuffer(next)
      } else if (buffer.buffered.length && buffer.buffered.start(0) < player.currentTime - 9) {
        buffer.remove(0, player.currentTime - 8)
      }
    } catch (error) { fail(error) }
  }

  function open() {
    if (stopped || buffer) return
    try {
      buffer = source.addSourceBuffer(config!.mimeType)
      buffer.addEventListener('updateend', drain)
      buffer.addEventListener('error', failed)
      recorder.ondataavailable = (event) => {
        if (stopped || !event.data.size) return
        if (++pendingChunks > 24) { fail(new Error('媒体片段读取积压')); return }
        // 保持片段顺序，并在关闭后丢弃仍在执行的 arrayBuffer() 结果。
        readChain = readChain.then(async () => {
          if (stopped) return
          const bytes = await event.data.arrayBuffer()
          if (stopped) return
          queue.push(bytes)
          queuedBytes += bytes.byteLength
          if (queue.length > 24 || queuedBytes > 1024 * 1024) throw new Error('媒体缓冲积压')
          drain()
        }).catch(fail).finally(() => { pendingChunks-- })
      }
      recorder.onerror = fail
      recorder.onstop = () => fail(new Error('媒体编码被中断'))
      recorder.start(100)
    } catch (error) { fail(error) }
  }

  try {
    source.addEventListener('sourceopen', open)
    source.addEventListener('sourceclose', closed)
    player.addEventListener('error', failed)
    player.addEventListener('pause', paused)
    objectUrl = URL.createObjectURL(source)
    player.src = objectUrl
    document.body.appendChild(player)
    void player.play().catch(fail)
    timer = setInterval(() => {
      if (stopped || document.visibilityState === 'hidden') return
      const now = performance.now()
      if (!player.paused && player.currentTime > lastClock + 0.01) {
        lastClock = player.currentTime
        lastAdvance = now
        if (!active) {
          active = true
          onReady()
          if (!stopped) player.muted = muted
        }
      }
      // 限制额外延迟；不以无限堆积缓冲换取表面上的“正在播放”。
      const bufferedAhead = ahead()
      if (active && bufferedAhead > 0.6) player.currentTime += bufferedAhead - 0.2
      if ((!active && now - started > 2500) || (active && now - lastAdvance > 600)) {
        fail(new Error('媒体播放时钟未推进'))
      }
    }, 100)
  } catch (error) {
    stop()
    throw error
  }

  return {
    stop,
    setMuted(value) { muted = value; player.muted = !active || value },
    stats() { return { mimeType: config.mimeType, clock: player.currentTime, bufferedAhead: ahead(), active: active && !stopped } },
  }
}
