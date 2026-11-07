<template>
  <div
    class="audio-bubble"
    :class="{ 'is-playing': playing, 'is-error': error, 'is-voice': voice }"
    @click.stop="voice && toggle()"
    @keydown.enter.self.prevent="toggle"
    @keydown.space.self.prevent="toggle"
    :tabindex="voice ? 0 : undefined"
    :role="voice ? 'button' : undefined"
    :aria-label="voice ? (error ? '语音播放失败，点击重试' : playing ? '暂停语音' : '播放语音') : undefined"
  >
    <!-- 播放 / 暂停 / 缓冲 -->
    <button
      class="ab-play"
      :class="{ playing }"
      type="button"
      :aria-label="error ? '点击重试' : buffering ? '取消播放' : playing ? '暂停' : '播放'"
      @click.stop="toggle"
    >
      <!-- 缓冲中 -->
      <svg v-if="buffering" class="ab-spin" viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2.5" opacity="0.25" />
        <path d="M21 12a9 9 0 00-9-9" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
      </svg>
      <!-- 播放 -->
      <svg v-else-if="!playing" class="ab-glyph" viewBox="0 0 24 24" fill="currentColor">
        <path d="M8 5v14l11-7z" />
      </svg>
      <!-- 暂停 -->
      <svg v-else class="ab-glyph" viewBox="0 0 24 24" fill="currentColor">
        <rect x="6.6" y="5" width="3.5" height="14" rx="1.4" />
        <rect x="13.9" y="5" width="3.5" height="14" rx="1.4" />
      </svg>
    </button>

    <!-- 信息 + 进度 -->
    <div class="ab-body">
      <div class="ab-head">
        <span v-if="!voice" class="ab-name" :title="name || '音频'">{{ name || '音频' }}</span>
        <svg v-else class="ab-voice-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M5 10v4m5-7v10m5-13v16m5-12v8" stroke-linecap="round" />
        </svg>
        <span class="ab-time">
          <template v-if="voice">{{ Math.ceil(playing ? Math.max(0, duration - currentTime) : duration) }}″</template>
          <template v-else>
          <span class="ab-cur">{{ fmt(currentTime) }}</span>
          <span class="ab-sep">/</span>
          <span class="ab-total">{{ fmt(duration) }}</span>
          </template>
        </span>
        <button v-if="showSync" class="ab-sync" type="button" title="发起一起听" @click.stop="emitSync">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 18v-6a9 9 0 0118 0v6" />
            <path d="M21 19a2 2 0 01-2 2h-1a2 2 0 01-2-2v-3a2 2 0 012-2h3zM3 19a2 2 0 002 2h1a2 2 0 002-2v-3a2 2 0 00-2-2H3z" />
          </svg>
        </button>
      </div>

      <div
        class="ab-track"
        :class="{ 'show-thumb': showThumb }"
        ref="trackEl"
        role="slider"
        :aria-valuenow="Math.round(percent)"
        aria-valuemin="0"
        aria-valuemax="100"
        aria-label="音频播放进度"
        tabindex="0"
        @click.stop
        @pointerdown.stop.prevent="startDrag"
        @pointermove.stop="onDragMove"
        @pointerup.stop="onDragEnd"
        @pointercancel="onDragEnd"
        @lostpointercapture="onDragEnd"
        @keydown.left.stop.prevent="seekBySeconds(-5)"
        @keydown.right.stop.prevent="seekBySeconds(5)"
      >
        <div class="ab-bar" :style="{ width: percent + '%' }"></div>
        <div class="ab-thumb" :style="{ left: `clamp(7px, ${percent}%, calc(100% - 7px))` }"></div>
      </div>
    </div>
    <span v-if="error" class="ab-error" role="status">播放失败，点按重试</span>

    <!-- 真正播放的 audio（无 controls，不会弹出系统播放器/跳转） -->
    <audio
      ref="audioEl"
      :src="src"
      preload="metadata"
      playsinline
      @timeupdate="onTimeUpdate"
      @loadedmetadata="onLoaded"
      @durationchange="onLoaded"
      @waiting="onWaiting"
      @loadstart="onLoadStart"
      @canplay="onCanPlay"
      @playing="onPlaying"
      @ended="onEnded"
      @play="onPlay"
      @pause="onPause"
      @error="onError"
    ></audio>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onBeforeUnmount } from 'vue'
import { formatDuration } from '@/utils/video'
import { decodeAudioDuration } from '@/utils/audio'
import { claimPlayback, releasePlayback, setNowPlaying, isPlaybackOwner } from '@/utils/mediaPlayback'
import { beginAudioPlayback, endAudioPlayback, isAudioSessionInterrupted, isIOSDevice, observeAudioInterruption, resumeAudioContext } from '@/utils/audioSession'
import { reportMicDiagnostic } from '@/utils/micDiagnostics'

const props = withDefaults(defineProps<{ src?: string; name?: string; showSync?: boolean; voice?: boolean; durationHint?: number }>(), {
  src: '',
  name: '',
  showSync: true,
  voice: false,
  durationHint: 0
})

const emit = defineEmits<{
  sync: [{ src: string; name: string; position: number; playing: boolean; duration: number }]
}>()

// 供「一起听」面板挂载/读取底层 audio 元素
defineExpose({
  getAudioEl: () => audioEl.value
})

// 发起「一起听」：把当前音频与进度交给父组件，由父组件走 WS 邀请
const emitSync = () => {
  emit('sync', {
    src: props.src,
    name: props.name,
    position: currentTime.value,
    playing: playing.value,
    duration: duration.value
  })
}

const audioEl = ref<HTMLAudioElement>()
const trackEl = ref<HTMLElement>()

const playing = ref(false)
const buffering = ref(false)
const currentTime = ref(0)
const mediaDuration = ref(0)
const duration = computed(() => {
  const hint = Number(props.durationHint)
  return mediaDuration.value > 0 ? mediaDuration.value : Number.isFinite(hint) && hint > 0 ? hint : 0
})
const error = ref(false)
const isDragging = ref(false)
let retryCount = 0
let retryTimer: ReturnType<typeof setTimeout> | null = null
let durationRequest: AbortController | null = null
let durationRequested = false
let playRequest = 0
let wantsPlayback = false
let repairingPlayback = false
let stalledTimer: ReturnType<typeof setInterval> | null = null
let unobserveInterruption: (() => void) | null = null
let lastMediaTime = 0
let lastProgressAt = 0
let stallRepairs = 0
let restorePosition: number | null = null
let interruptedAt = 0
let voiceContext: AudioContext | null = null
let voiceBuffer: AudioBuffer | null = null
let voiceSource: AudioBufferSourceNode | null = null
let voiceFetch: AbortController | null = null
let voiceOffset = 0
let voiceStartedAt = 0
let bufferPlayback = false
let bufferLoading = false
let bufferAttempted = false
let bufferRequest = 0

const prepareVoiceContext = () => {
  if (!props.voice || !isIOSDevice()) return
  if (!voiceContext || voiceContext.state === 'closed') {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext
    if (!Ctx) return
    try {
      // 消息播放不需要交互级小缓冲；使用媒体播放策略，减少与系统录屏切换输出缓冲的冲突。
      voiceContext = new Ctx({ latencyHint: 'playback' })
    } catch { voiceContext = null; return }
  }
  void resumeAudioContext(voiceContext!).catch(() => {})
}

const bufferPosition = () => voiceContext && voiceSource
  ? Math.min(voiceBuffer?.duration || 0, voiceOffset + Math.max(0, voiceContext.currentTime - voiceStartedAt))
  : voiceOffset

const stopBufferSource = () => {
  if (voiceSource) {
    voiceOffset = bufferPosition()
    voiceSource.onended = null
    try { voiceSource.stop(); voiceSource.disconnect() } catch {}
    voiceSource = null
  }
}

const playVoiceBuffer = async () => {
  const el = audioEl.value
  if (!voiceContext || !voiceBuffer || !el || !wantsPlayback || !isPlaybackOwner(el)) return
  const ctx = voiceContext
  await resumeAudioContext(ctx)
  if (voiceContext !== ctx || !wantsPlayback || !isPlaybackOwner(el)) return
  if (ctx.state !== 'running') throw new Error('系统音频输出尚未恢复')
  stopBufferSource()
  if (voiceOffset >= voiceBuffer.duration) voiceOffset = 0
  const source = ctx.createBufferSource()
  source.buffer = voiceBuffer
  source.connect(ctx.destination)
  voiceSource = source
  voiceStartedAt = ctx.currentTime
  source.onended = () => {
    if (voiceSource !== source) return
    source.disconnect()
    voiceSource = null
    voiceOffset = 0
    bufferPlayback = false
    try { el.currentTime = 0 } catch {}
    onEnded()
  }
  source.start(0, voiceOffset)
  playing.value = true
  buffering.value = false
  repairingPlayback = false
  error.value = false
  lastProgressAt = Date.now()
}

const recoverViaVoiceBuffer = async () => {
  const el = audioEl.value
  if (!el || !voiceContext || bufferLoading || bufferAttempted) return
  bufferAttempted = true
  bufferLoading = true
  bufferPlayback = true
  repairingPlayback = true
  voiceOffset = el.currentTime
  const request = ++bufferRequest
  const ctx = voiceContext
  el.pause()
  const controller = new AbortController()
  voiceFetch = controller
  const timeout = setTimeout(() => controller.abort(), 15000)
  try {
    const response = await fetch(props.src, { signal: controller.signal })
    if (!response.ok) throw new Error('无法读取语音文件')
    const data = await response.arrayBuffer()
    const decoded = await ctx.decodeAudioData(data)
    if (request !== bufferRequest || controller.signal.aborted || !wantsPlayback || !isPlaybackOwner(el)) return
    voiceBuffer = decoded
    mediaDuration.value = decoded.duration
    await playVoiceBuffer()
  } catch {
    if (request === bufferRequest && wantsPlayback) failPlayback()
  } finally {
    clearTimeout(timeout)
    if (request === bufferRequest) { voiceFetch = null; bufferLoading = false }
  }
}

const stopPlaybackWatch = () => {
  if (stalledTimer) { clearInterval(stalledTimer); stalledTimer = null }
  unobserveInterruption?.()
  unobserveInterruption = null
}

const finishPlayback = () => {
  wantsPlayback = false
  repairingPlayback = false
  stopPlaybackWatch()
  bufferRequest++
  voiceFetch?.abort()
  voiceFetch = null
  bufferLoading = false
  stopBufferSource()
  if (bufferPlayback && voiceBuffer && audioEl.value) {
    try { audioEl.value.currentTime = voiceOffset } catch {}
  }
  bufferPlayback = false
  if (voiceContext) { void voiceContext.close().catch(() => {}); voiceContext = null }
  voiceBuffer = null
  if (audioEl.value) {
    endAudioPlayback(audioEl.value)
    releasePlayback(audioEl.value)
  }
}

const failPlayback = () => {
  const el = audioEl.value
  void reportMicDiagnostic('audio-playback-failed', `time=${el?.currentTime} ready=${el?.readyState} network=${el?.networkState} bufferPlayback=${bufferPlayback} context=${voiceContext?.state || 'none'} sessionInterrupted=${isAudioSessionInterrupted()} ua=${navigator.userAgent}`)
  finishPlayback()
  playRequest++
  el?.pause()
  playing.value = false
  buffering.value = false
  error.value = true
}

const requestPlayback = () => {
  const el = audioEl.value
  if (!el || !wantsPlayback || !isPlaybackOwner(el) || isAudioSessionInterrupted()) return
  beginAudioPlayback(el)
  const request = ++playRequest
  buffering.value = true
  void el.play().catch((reason: DOMException) => {
    if (request !== playRequest || !wantsPlayback) return
    if (isAudioSessionInterrupted()) return
    if (reason?.name === 'AbortError' && repairingPlayback) return
    failPlayback()
  })
}

const recoverInterruptedPlayback = () => {
  const el = audioEl.value
  if (!el || !wantsPlayback || !isPlaybackOwner(el) || isAudioSessionInterrupted() || document.visibilityState === 'hidden') return
  repairingPlayback = true
  lastProgressAt = Date.now()
  if (bufferPlayback) {
    if (!bufferLoading) void playVoiceBuffer().catch(failPlayback)
    return
  }
  el.pause()
  requestPlayback()
}

const startPlaybackWatch = () => {
  if (stalledTimer || !audioEl.value || !isIOSDevice()) return
  lastMediaTime = audioEl.value.currentTime
  lastProgressAt = Date.now()
  stallRepairs = 0
  interruptedAt = 0
  unobserveInterruption = observeAudioInterruption(() => {
    if (!wantsPlayback) return
    repairingPlayback = true
    playing.value = false
    buffering.value = true
    if (bufferPlayback) stopBufferSource()
  }, recoverInterruptedPlayback)
  // Safari 可能接受 play() 却永远不推进时钟；以真实 currentTime 检测，不能用计时器假造进度。
  stalledTimer = setInterval(() => {
    const el = audioEl.value
    if (!el || !wantsPlayback || !isPlaybackOwner(el)) { finishPlayback(); return }
    if (document.visibilityState === 'hidden' || el.seeking) {
      lastProgressAt = Date.now()
      return
    }
    if (isAudioSessionInterrupted()) {
      interruptedAt ||= Date.now()
      if (Date.now() - interruptedAt >= 12000) failPlayback()
      lastProgressAt = Date.now()
      return
    }
    interruptedAt = 0
    if (bufferLoading) { lastProgressAt = Date.now(); return }
    const position = bufferPlayback ? bufferPosition() : el.currentTime
    if (Math.abs(position - lastMediaTime) > 0.01) {
      lastMediaTime = position
      currentTime.value = position
      lastProgressAt = Date.now()
      stallRepairs = 0
      repairingPlayback = false
      return
    }
    if (Date.now() - lastProgressAt < 3000) return
    if (props.voice && voiceContext && !bufferAttempted) {
      void recoverViaVoiceBuffer()
      return
    }
    if (bufferPlayback) {
      if (stallRepairs >= 1) { failPlayback(); return }
      stallRepairs++
      lastProgressAt = Date.now()
      void playVoiceBuffer().catch(failPlayback)
      return
    }
    // 仅 iOS 执行会话中断修复，缓冲/网络卡住也最多重试两次。
    if (stallRepairs >= 2) {
      failPlayback()
      return
    }
    stallRepairs++
    repairingPlayback = true
    lastProgressAt = Date.now()
    playing.value = false
    el.pause()
    if (stallRepairs === 2) {
      restorePosition = el.currentTime
      el.load()
    }
    requestPlayback()
  }, 500)
}

const percent = computed(() => {
  if (!Number.isFinite(duration.value) || duration.value <= 0) return 0
  return Math.min(100, (currentTime.value / duration.value) * 100)
})

// 进度大于 0、播放中或拖动时才显示滑块（静止在 0% 时不显示，避免漂浮的小圆点）
const showThumb = computed(() => percent.value > 0.5 || playing.value || isDragging.value)

const fmt = (s: number) => (isFinite(s) && s > 0 ? formatDuration(s) : '0:00')

const toggle = () => {
  const el = audioEl.value
  if (!el) return
  if (bufferPlayback || (wantsPlayback && buffering.value)) {
    finishPlayback()
    playRequest++
    el.pause()
    playing.value = false
    buffering.value = false
    return
  }
  if (el.paused) {
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null }
    // 全局互斥：暂停当前正在播放的任意媒体（音频或视频），确保同一时间只播一个
    claimPlayback(el)
    wantsPlayback = true
    bufferAttempted = false
    beginAudioPlayback(el)
    prepareVoiceContext()
    // 可恢复：这次点击即视为一次重试，清掉上次的错误态
    if (error.value) {
      error.value = false
      try { el.load() } catch { /* ignore */ }
    }
    startPlaybackWatch()
    requestPlayback()
  } else {
    finishPlayback()
    playRequest++
    el.pause()
  }
}

const onPlay = () => {
  if (bufferPlayback) return
  if (!audioEl.value || audioEl.value.paused) return
  if (audioEl.value) claimPlayback(audioEl.value)
  beginAudioPlayback(audioEl.value)
  wantsPlayback = true
  startPlaybackWatch()
  buffering.value = true
  error.value = false
  // 记录当前播放来源，供「一起听」发起时取用
  if (audioEl.value) {
    setNowPlaying({ src: props.src, name: props.name, duration: duration.value, el: audioEl.value })
  }
}
// 元数据预加载不是用户请求播放；列表里未点开的语音不应显示缓冲动画。
const onLoadStart = () => { if (!bufferPlayback) buffering.value = wantsPlayback }
const onWaiting = () => { if (!bufferPlayback) buffering.value = wantsPlayback }
const onCanPlay = () => { if (!bufferPlayback) buffering.value = false }
const onPause = () => {
  if (bufferPlayback) return
  playing.value = false
  if (wantsPlayback && (repairingPlayback || isAudioSessionInterrupted() || document.visibilityState === 'hidden')) return
  buffering.value = false
  finishPlayback()
}
const onPlaying = () => {
  if (bufferPlayback) { audioEl.value?.pause(); return }
  repairingPlayback = false; playing.value = true; buffering.value = false; error.value = false
}
const onEnded = () => { finishPlayback(); playing.value = false; buffering.value = false; currentTime.value = 0 }
const onError = () => {
  if (bufferPlayback) return
  finishPlayback()
  playing.value = false
  buffering.value = false
  error.value = true
  if (audioEl.value) releasePlayback(audioEl.value)
  // 刚上传完时（尤其发送方）图床/CDN 可能还没就绪，播放器会瞬时 error。
  // 这里既保留「可点击重试」，也做有限次自动重试，避免要刷新页面才能播放。
  if (retryCount < 3) {
    retryCount++
    if (retryTimer) clearTimeout(retryTimer)
    retryTimer = setTimeout(() => {
      const el = audioEl.value
      if (!el) return
      try { el.load() } catch { /* ignore */ }
    }, 1500 * retryCount)
  } else {
    error.value = true // 多次仍失败：标记错误，但按钮仍可点击重试
  }
}
const onLoaded = () => {
  const el = audioEl.value
  if (!wantsPlayback && !bufferPlayback) buffering.value = false
  if (el && restorePosition !== null) {
    const position = restorePosition
    restorePosition = null
    try { el.currentTime = position } catch {}
  }
  if (el && Number.isFinite(el.duration) && el.duration > 0) {
    mediaDuration.value = el.duration
  }
  // 旧录音没有容器时长时，使用真实音频解码时长；不能拿已播放秒数当总时长。
  if (!duration.value && !durationRequested && props.src) {
    durationRequested = true
    const controller = new AbortController()
    durationRequest = controller
    const timeout = setTimeout(() => controller.abort(), 15000)
    fetch(props.src, { signal: controller.signal })
      .then((response) => { if (!response.ok) throw new Error('音频读取失败'); return response.blob() })
      .then(decodeAudioDuration)
      .then((seconds) => { if (!controller.signal.aborted) mediaDuration.value = seconds })
      .catch(() => {})
      .finally(() => { clearTimeout(timeout); if (durationRequest === controller) durationRequest = null })
  }
  // 元数据加载成功说明资源可用，清掉错误与重试计数
  error.value = false
  retryCount = 0
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null }
}
const onTimeUpdate = () => {
  const el = audioEl.value
  if (el && !bufferPlayback) {
    // 实际时钟已前进时也清除迟到的 waiting 状态，不依赖 Safari 再发一次 playing。
    if (wantsPlayback && !el.paused && el.currentTime > currentTime.value) {
      buffering.value = false
      playing.value = true
    }
    currentTime.value = el.currentTime
  }
}

// src 变化（如发送方从本地 blob 切到图床正式地址）时重置错误/进度，避免残留错误态锁死播放
watch(
  () => props.src,
  () => {
    finishPlayback()
    restorePosition = null
    playRequest++
    audioEl.value?.pause()
    if (audioEl.value) releasePlayback(audioEl.value)
    durationRequest?.abort()
    durationRequested = false
    error.value = false
    buffering.value = false
    currentTime.value = 0
    mediaDuration.value = 0
    playing.value = false
    retryCount = 0
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null }
  }
)

// 点击/拖动进度条定位
const seekByClientX = (clientX: number) => {
  const el = audioEl.value
  const track = trackEl.value
  if (!el || !track || !duration.value) return
  const rect = track.getBoundingClientRect()
  const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
  if (bufferPlayback && voiceBuffer) {
    stopBufferSource()
    voiceOffset = ratio * voiceBuffer.duration
    currentTime.value = voiceOffset
    void playVoiceBuffer().catch(failPlayback)
    return
  }
  try {
    el.currentTime = ratio * duration.value
    currentTime.value = el.currentTime
  } catch { /* 尚未获得可跳转的媒体范围 */ }
}

const seekBySeconds = (offset: number) => {
  const el = audioEl.value
  if (!el || !duration.value) return
  if (bufferPlayback && voiceBuffer) {
    stopBufferSource()
    voiceOffset = Math.min(voiceBuffer.duration, Math.max(0, voiceOffset + offset))
    currentTime.value = voiceOffset
    void playVoiceBuffer().catch(failPlayback)
    return
  }
  try { el.currentTime = Math.min(duration.value, Math.max(0, el.currentTime + offset)) } catch {}
}
const onDragMove = (e: PointerEvent) => { if (isDragging.value) seekByClientX(e.clientX) }
const onDragEnd = () => { isDragging.value = false }
const startDrag = (e: PointerEvent) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return
  isDragging.value = true
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  seekByClientX(e.clientX)
}

onBeforeUnmount(() => {
  finishPlayback()
  playRequest++
  audioEl.value?.pause()
  durationRequest?.abort()
  releasePlayback(audioEl.value!)
  isDragging.value = false
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null }
})
</script>

<style lang="scss" scoped>
// 音频强调色（与上传预览 / 进度环保持一致）
$audio-accent: #7c3aed;
$audio-accent-2: #8b5cf6;

.audio-bubble {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 10px 13px 11px 11px;
  background: $bg-color-elevated;
  border: 1px solid $border-base;
  border-radius: $border-radius-base;
  min-width: 210px;
  max-width: 320px;
  box-shadow: $box-shadow-sm;
  transition: border-color $transition-base, box-shadow $transition-base;

  &:hover {
    border-color: rgba($audio-accent, 0.35);
  }

  &.is-error {
    border-color: rgba($danger-color, 0.4);
  }
}

// ==================== 播放按钮 ====================
.ab-play {
  position: relative;
  width: 38px;
  height: 38px;
  flex-shrink: 0;
  border: none;
  border-radius: 50%;
  background: linear-gradient(140deg, $audio-accent-2, $audio-accent);
  color: #fff;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 2px 8px rgba($audio-accent, 0.35);
  transition: transform $transition-fast, box-shadow $transition-fast, filter $transition-fast;

  .ab-glyph { width: 15px; height: 15px; }

  &:hover:not(:disabled) {
    transform: translateY(-1px);
    box-shadow: 0 4px 14px rgba($audio-accent, 0.45);
  }
  &:active:not(:disabled) {
    transform: translateY(0) scale(0.94);
  }
  &:focus-visible {
    outline: 2px solid rgba($audio-accent, 0.55);
    outline-offset: 2px;
  }

  // 播放中：柔和光晕
  &.playing::after {
    content: '';
    position: absolute;
    inset: -4px;
    border-radius: 50%;
    border: 1px solid rgba($audio-accent, 0.35);
    animation: ab-pulse 1.8s ease-out infinite;
  }

  &:disabled {
    background: $text-placeholder;
    box-shadow: none;
    cursor: not-allowed;
  }
}

.ab-spin {
  width: 17px;
  height: 17px;
  animation: ab-rotate 0.8s linear infinite;
}

// ==================== 右侧信息 ====================
.ab-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.ab-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.ab-name {
  font-size: 13px;
  font-weight: 600;
  color: $text-primary;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}

.ab-time {
  flex-shrink: 0;
  font-size: 11px;
  font-weight: 500;
  color: $text-tertiary;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.01em;

  .ab-cur { color: $audio-accent; }
  .ab-sep { margin: 0 3px; opacity: 0.5; }
}

// 一起听入口（点它发起同步邀请）
.ab-sync {
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  padding: 0;
  border: none;
  background: transparent;
  color: $text-tertiary;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  transition: color $transition-fast, background $transition-fast;

  svg { width: 14px; height: 14px; }

  &:hover { color: $primary-color; background: rgba($primary-color, 0.1); }
}

// ==================== 进度条 ====================
.ab-track {
  touch-action: none;
  position: relative;
  height: 6px;
  border-radius: 999px;
  background: rgba($audio-accent, 0.14);
  cursor: pointer;

  // 扩大移动端点击热区
  &::before {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    top: -6px;
    bottom: -6px;
  }
}

.ab-bar {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  border-radius: 999px;
  background: linear-gradient(90deg, $audio-accent-2, $audio-accent);
  transition: width 0.12s linear;
}

.ab-thumb {
  position: absolute;
  top: 50%;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: #fff;
  border: 2px solid $audio-accent;
  box-shadow: 0 1px 4px rgba($audio-accent, 0.45);
  transform: translate(-50%, -50%) scale(0);
  opacity: 0;
  pointer-events: none;
  transition: transform $transition-fast, opacity $transition-fast;
}

// 仅在需要时显示滑块（有进度 / 播放中 / 拖动中 / 悬停）
.ab-track.show-thumb .ab-thumb,
.ab-track:hover .ab-thumb {
  transform: translate(-50%, -50%) scale(1);
  opacity: 1;
}

.ab-track:hover .ab-thumb {
  transform: translate(-50%, -50%) scale(1.15);
}

// ==================== 动效 ====================
@keyframes ab-rotate {
  to { transform: rotate(360deg); }
}

@keyframes ab-pulse {
  0% { transform: scale(0.9); opacity: 0.9; }
  100% { transform: scale(1.25); opacity: 0; }
}

// ==================== 深色模式 ====================
.dark-mode .audio-bubble {
  background: $bg-color-elevated-dark;
  border-color: $border-base-dark;

  &:hover { border-color: rgba($audio-accent, 0.45); }
}

.dark-mode .ab-name {
  color: $text-primary-dark;
}

.dark-mode .ab-time {
  color: $text-tertiary-dark;
}

.dark-mode .ab-track {
  background: rgba($audio-accent, 0.22);
}

.ab-error {
  color: $danger-color;
  font-size: $font-size-xs;
}
.ab-voice-icon { width: $spacing-lg; height: $spacing-lg; color: $primary-color; }
.audio-bubble.is-voice {
  min-width: $spacing-3xl * 2;
  max-width: $spacing-3xl * 3;
  gap: $spacing-sm;
  padding: $spacing-sm $spacing-md;
  border-color: transparent;
  background: rgba($primary-color, 0.08);
  box-shadow: none;
  cursor: pointer;
  flex-wrap: wrap;
  .ab-play { width: $spacing-xl; height: $spacing-xl; background: $primary-color; box-shadow: none; }
  .ab-body { gap: $spacing-sm; }
  .ab-time { color: $text-secondary; font-size: $font-size-sm; }
  .ab-track { background: rgba($primary-color, 0.15); height: $spacing-xs; }
  .ab-bar { background: $primary-color; }
  .ab-thumb { border-color: $primary-color; }
  .ab-error { flex-basis: 100%; }
}
.dark-mode .audio-bubble.is-voice {
  background: rgba($primary-color, 0.18);
  border-color: transparent;
  .ab-time { color: $text-secondary-dark; }
  .ab-voice-icon { color: $primary-light; }
}
</style>
