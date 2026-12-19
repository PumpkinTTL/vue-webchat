<script setup lang="ts">
import { computed, ref, watch, onUnmounted, onMounted } from 'vue'
import { useVoiceCallStore } from '@/store/voiceCall'
import type { CaptureProcessingKey, CaptureProcessingMode, SidetoneTone } from '@/store/voiceCall'
import type { ScreenFrameRate, ScreenQuality } from '@/composables/useCallScreenShare'
import { useCallScreenFullscreen } from '@/composables/useCallScreenFullscreen'

defineProps<{ ui?: 'v1' | 'v2' }>()

const call = useVoiceCallStore()

onMounted(() => {
  call.bindEvents()
  document.addEventListener('visibilitychange', recoverSharedScreen)
  window.addEventListener('pageshow', recoverSharedScreen)
})

/** 全屏 ↔ 悬浮条 */
const minimized = ref(false)
const showSoundSettings = ref(false)
const captureControls: { key: CaptureProcessingKey; label: string }[] = [
  { key: 'noiseSuppression', label: '自动降噪' },
  { key: 'echoCancellation', label: '回声消除' },
  { key: 'autoGainControl', label: '自动麦克风音量' },
]
const captureStatus = (key: CaptureProcessingKey) => {
  const enabled = call.captureSettings[key]
  return typeof enabled === 'boolean' ? enabled ? '已开启' : '已关闭' : '系统管理，状态未知'
}
const changeCapture = (key: CaptureProcessingKey, event: Event) => {
  void call.setCaptureProcessing(key, (event.target as HTMLSelectElement).value as CaptureProcessingMode)
}

/** 通话计时 */
const elapsed = ref(0)
let ticker: ReturnType<typeof setInterval> | null = null

watch(
  () => call.state,
  (s) => {
    if (ticker) {
      clearInterval(ticker)
      ticker = null
    }
    if (s === 'active') {
      const base = call.startedAt || Date.now()
      elapsed.value = Math.floor((Date.now() - base) / 1000)
      ticker = setInterval(() => {
        elapsed.value = Math.floor((Date.now() - base) / 1000)
      }, 1000)
    } else {
      elapsed.value = 0
      showSoundSettings.value = false
    }
    if (!call.isBusy || s === 'ringing') {
      minimized.value = false
    }
  },
  { immediate: true }
)

onUnmounted(() => {
  if (ticker) clearInterval(ticker)
  document.removeEventListener('visibilitychange', recoverSharedScreen)
  window.removeEventListener('pageshow', recoverSharedScreen)
})

const durationText = computed(() => {
  const s = elapsed.value
  const m = Math.floor(s / 60)
  const sec = s % 60
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
})

const statusText = computed(() => {
  switch (call.state) {
    case 'calling': return '正在呼叫'
    case 'ringing': return '邀请你语音通话'
    case 'connecting': return '正在建立连接'
    case 'recovering': return '正在恢复通话'
    case 'active': return durationText.value
    default: return ''
  }
})

const avatarText = computed(() => (call.peerNickname || '?').slice(0, 1))

// 电平条固定高度比例，避免每帧重新计算布局
const BAR_PATTERN = [0.55, 0.9, 1, 0.72, 0.95, 0.6]
const barScale = (index: number, level: number) => {
  const shaped = Math.max(0, Math.min(1, level)) * (BAR_PATTERN[index - 1] ?? 0.7)
  return Math.min(1, 0.16 + shaped * 0.9)
}
const avatarFailed = ref(false)
const avatarUrl = computed(() => {
  const avatar = call.peerAvatar
  if (!avatar || avatarFailed.value) return ''
  return /^(https?:|blob:|data:)/i.test(avatar) ? avatar : (import.meta.env.VITE_SERVER_URL || '') + avatar
})
watch(() => call.peerAvatar, () => { avatarFailed.value = false })
const isIncoming = computed(() => call.state === 'ringing')
const inSessionControls = computed(() => call.state === 'active' || call.state === 'connecting' || call.state === 'recovering')
const canMinimize = computed(() => call.isBusy && call.state !== 'ringing')
const screenVideo = ref<HTMLVideoElement | null>(null)
const screenStage = ref<HTMLElement | null>(null)
const screenContent = ref<HTMLElement | null>(null)
const screenAudioElement = ref<HTMLAudioElement | null>(null)
const screenWaiting = ref(true)
const screenPlayBlocked = ref(false)
const screenAudioBlocked = ref(false)
const { screenExpanded, screenLandscape, screenFill, closeScreenFullscreen, toggleScreenFullscreen, toggleLandscape }
  = useCallScreenFullscreen(screenStage)
const screenDimensions = ref('')
const showShareSettings = ref(false)
const screenSharing = computed(() => call.screenSharePhase === 'sharing')
const screenStarting = computed(() => call.screenSharePhase === 'choosing' || call.screenSharePhase === 'waiting')
const screenSharingLabel = computed(() => {
  if (screenSharing.value) return '共享设置'
  if (screenStarting.value) return '取消共享'
  return '屏幕共享'
})

function updateScreenDimensions() {
  const video = screenVideo.value
  if (!video || !video.videoWidth || !video.videoHeight) {
    screenDimensions.value = ''
    return
  }
  screenDimensions.value = `${video.videoWidth}×${video.videoHeight}`
}

async function playSharedScreen() {
  const video = screenVideo.value
  const stream = call.remoteScreenStream
  if (!video || !stream || video.srcObject !== stream) return
  try {
    await video.play()
    if (screenVideo.value === video && video.srcObject === stream) screenPlayBlocked.value = false
  } catch (error) {
    if (screenVideo.value === video && video.srcObject === stream && (error as DOMException)?.name !== 'AbortError') {
      screenPlayBlocked.value = true
    }
  }
}

watch([screenVideo, () => call.remoteScreenStream], ([video, stream], _, onCleanup) => {
  if (!video || !stream) return
  screenWaiting.value = true
  screenDimensions.value = ''
  screenPlayBlocked.value = false
  video.muted = true
  video.srcObject = stream
  const track = stream.getVideoTracks()[0]
  const waitForFrames = () => { screenWaiting.value = true }
  track?.addEventListener('mute', waitForFrames)
  track?.addEventListener('unmute', recoverSharedScreen)
  onCleanup(() => {
    track?.removeEventListener('mute', waitForFrames)
    track?.removeEventListener('unmute', recoverSharedScreen)
    if (video.srcObject === stream) video.srcObject = null
  })
  void playSharedScreen()
}, { flush: 'post' })

async function playSharedAudio() {
  const audio = screenAudioElement.value
  const stream = call.remoteScreenAudioStream
  if (!audio || !stream || audio.srcObject !== stream || call.remoteScreenAudioMuted) return
  try {
    await audio.play()
    screenAudioBlocked.value = false
  } catch (error) {
    if ((error as DOMException)?.name !== 'AbortError') screenAudioBlocked.value = true
  }
}

watch([screenAudioElement, () => call.remoteScreenAudioStream], ([audio, stream], _, onCleanup) => {
  if (!audio) return
  audio.muted = call.remoteScreenAudioMuted || call.remoteScreenWebAudioActive || call.remoteScreenAudioVolume === 0
  audio.volume = Math.max(0, Math.min(1, call.remoteScreenAudioVolume))
  audio.srcObject = stream
  screenAudioBlocked.value = false
  if (stream) void playSharedAudio()
  onCleanup(() => {
    if (audio.srcObject === stream) audio.srcObject = null
  })
}, { flush: 'post' })

watch(
  [
    () => call.remoteScreenAudioMuted,
    () => call.remoteScreenWebAudioActive,
    () => call.remoteScreenAudioVolume,
  ],
  ([muted, webAudioActive, volume]) => {
    const audio = screenAudioElement.value
    if (!audio) return
    audio.muted = muted || webAudioActive || volume === 0
    audio.volume = Math.max(0, Math.min(1, volume))
    if (webAudioActive) screenAudioBlocked.value = false
    if (!muted && audio.srcObject) void playSharedAudio()
  },
)

watch(() => call.remoteScreenStream, stream => {
  closeScreenFullscreen()
  showShareSettings.value = false
  if (stream) expand()
})

function recoverSharedScreen() {
  if (document.visibilityState !== 'visible') return
  void playSharedScreen()
  void playSharedAudio()
}

async function startScreenShare() {
  showShareSettings.value = false
  await call.startScreenShare()
}

async function changeScreenQuality(event: Event) {
  await call.setScreenShareQuality((event.target as HTMLSelectElement).value as ScreenQuality)
}

async function changeScreenFrameRate(event: Event) {
  await call.setScreenShareFrameRate(Number((event.target as HTMLSelectElement).value) as ScreenFrameRate)
}

function minimize() {
  if (!canMinimize.value) return
  showSoundSettings.value = false
  minimized.value = true
}

function expand() {
  minimized.value = false
}
</script>

<template>
  <Teleport to="body">
    <Transition name="vc-fade">
      <div
        v-if="!call.isBusy && call.errorMessage"
        class="vc-toast"
        :class="{ 'v2-root': ui === 'v2' }"
        role="alert"
      >
        <span class="vc-toast__text">{{ call.errorMessage }}</span>
        <button type="button" class="vc-toast__close" aria-label="关闭提示" @click="call.clearError()">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
    </Transition>

    <!-- 缩小后的悬浮条 -->
      <div v-if="call.isBusy && minimized" key="mini" class="vc-mini" :class="{ 'v2-root': ui === 'v2' }">
        <button class="vc-mini__main" @click="expand">
          <span class="vc-mini__avatar">
            <img v-if="avatarUrl" :src="avatarUrl" alt="对方头像" @error="avatarFailed = true" />
            <template v-else>{{ avatarText }}</template>
          </span>
          <span class="vc-mini__info">
            <strong>{{ call.peerNickname || '语音通话' }}</strong>
            <span>{{ screenSharing ? '屏幕共享中' : statusText }}</span>
          </span>
          <svg class="vc-mini__expand" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M8 3H5a2 2 0 00-2 2v3M16 3h3a2 2 0 012 2v3M8 21H5a2 2 0 01-2-2v-3M16 21h3a2 2 0 002-2v-3" stroke-linecap="round" />
          </svg>
        </button>
        <button class="vc-mini__end" aria-label="挂断" @click.stop="call.endCall()">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z" transform="rotate(135 12 12)" />
          </svg>
        </button>
      </div>

      <!-- 全屏通话 -->
      <div v-else-if="call.isBusy" key="full" class="vc-full" :class="{ 'v2-root': ui === 'v2' }">
        <header class="vc-full__top">
          <button v-if="canMinimize" class="vc-top-btn" aria-label="缩小通话" @click="minimize">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M6 9l6 6 6-6" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
          <span v-else class="vc-top-btn vc-top-btn--placeholder" />
          <span class="vc-full__label">{{ call.remoteScreenStream || screenSharing ? '屏幕共享' : '语音通话' }}</span>
          <span class="vc-top-btn vc-top-btn--placeholder" />
        </header>

        <main class="vc-full__body" :class="{ 'vc-full__body--screen': call.remoteScreenStream }">
          <section v-if="call.remoteScreenStream" ref="screenStage" class="vc-screen"
            :class="{
              'vc-screen--expanded': screenExpanded,
              'vc-screen--landscape': screenLandscape,
              'vc-screen--filling': screenExpanded && screenFill,
            }"
            aria-label="对方共享的屏幕" @keydown.esc="closeScreenFullscreen">
            <div ref="screenContent" class="vc-screen__content">
            <video ref="screenVideo" autoplay playsinline muted aria-label="共享画面"
              @playing="screenWaiting = false" @waiting="screenWaiting = true"
              @loadedmetadata="updateScreenDimensions" @resize="updateScreenDimensions" />
            <audio ref="screenAudioElement" class="vc-screen__audio" aria-label="共享声音"></audio>
            <button v-if="screenPlayBlocked" class="vc-screen__action vc-play-hint" @click="playSharedScreen">
              点按播放共享画面
            </button>
            <span v-else-if="screenWaiting" class="vc-screen__hint" role="status">等待共享画面…</span>
            <div class="vc-screen__status" aria-live="polite">
              <span>{{ call.peerNickname || '对方' }}共享中</span>
              <span v-if="screenDimensions">{{ screenDimensions }}</span>
              <span v-if="call.remoteScreenHasAudio">{{ call.remoteScreenAudioMuted ? '声音已关闭' : '包含声音' }}</span>
            </div>
            <div class="vc-screen__actions">
              <button type="button" class="vc-screen__action"
                @click="showSoundSettings = true; showShareSettings = false">
                音量
              </button>
              <button v-if="call.remoteScreenHasAudio" type="button" class="vc-screen__action"
                :aria-pressed="call.remoteScreenAudioMuted" @click="call.toggleRemoteScreenAudio()">
                {{ call.remoteScreenAudioMuted ? '打开共享声音' : '关闭共享声音' }}
              </button>
              <button v-if="screenAudioBlocked && !call.remoteScreenAudioMuted" type="button"
                class="vc-screen__action vc-screen__audio-prompt" @click="playSharedAudio">
                点按播放共享声音
              </button>
              <button type="button" class="vc-screen__action"
                :aria-pressed="screenLandscape" @click="toggleLandscape">
                {{ screenLandscape ? '退出横屏' : '横屏查看' }}
              </button>
              <button v-if="screenExpanded" type="button" class="vc-screen__action" @click="screenFill = !screenFill">
                {{ screenFill ? '完整画面' : '铺满' }}
              </button>
              <button type="button" class="vc-screen__action"
                :aria-pressed="screenExpanded" @click="toggleScreenFullscreen">
                {{ screenExpanded ? '退出全屏' : '全屏查看' }}
              </button>
            </div>
            </div>
          </section>

          <div v-else class="vc-avatar-wrap">
            <span v-if="call.state === 'active'" class="vc-avatar-pulse" />
            <div class="vc-avatar" :class="{ 'vc-avatar--live': call.state === 'active' }">
              <img v-if="avatarUrl" :src="avatarUrl" alt="对方头像" @error="avatarFailed = true" />
              <template v-else>{{ avatarText }}</template>
            </div>
          </div>

          <h1 class="vc-name">{{ call.peerNickname || '未知用户' }}</h1>
          <div class="vc-status" :class="{ 'vc-status--live': call.state === 'active' }">
            {{ statusText }}
          </div>
          <p v-if="screenSharing" class="vc-share-status" role="status">正在共享你的屏幕</p>
          <p v-if="call.screenShareError" class="vc-share-status" role="status">{{ call.screenShareError }}</p>

          <div v-if="call.state === 'active' && (call.inputLabel || call.outputLabel)" class="vc-devices">
            {{ call.inputLabel || (call.outputLabel ? '默认麦克风' : '') }}
            <template v-if="call.outputLabel"> · {{ call.outputLabel }}</template>
          </div>

          <div v-if="call.errorMessage" class="vc-error" role="alert">
            <span>{{ call.errorMessage }}</span>
            <button type="button" class="vc-error__close" aria-label="关闭提示" @click="call.clearError()">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div v-if="call.state === 'active'" class="vc-voice" aria-label="通话音量">
            <div class="vc-voice__unit">
              <span class="vc-voice__label">{{ call.muted ? '已闭麦' : '我' }}</span>
              <span class="vc-voice__wave" :class="{ 'is-muted': call.muted }" aria-hidden="true">
                <i
                  v-for="i in 6"
                  :key="i"
                  :style="{ transform: `scaleY(${barScale(i, call.muted ? 0 : call.localLevel)})` }"
                />
              </span>
            </div>
            <span class="vc-voice__divider" aria-hidden="true" />
            <div class="vc-voice__unit" :class="{ 'is-idle': !call.remoteLevelVisible }">
              <span class="vc-voice__label">对方</span>
              <span class="vc-voice__wave" aria-hidden="true">
                <i
                  v-for="i in 6"
                  :key="i"
                  :style="{ transform: `scaleY(${barScale(i, call.remoteLevelVisible ? call.remoteLevel : 0)})` }"
                />
              </span>
            </div>
          </div>

          <button
            v-if="call.state === 'active' && call.remotePlayBlocked"
            class="vc-play-hint"
            @click="call.resumeRemotePlayback()"
          >
            点按恢复声音
          </button>

          <div v-if="call.state === 'active'" class="vc-gain">
            <svg class="vc-gain__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M11 5L6 9H2v6h4l5 4V5z" />
              <path d="M15.54 8.46a5 5 0 010 7.07" stroke-linecap="round" />
            </svg>
            <input
              class="vc-gain__slider"
              type="range"
              min="0"
              max="5"
              step="0.1"
              aria-label="对方声音增益"
              :value="call.remoteGainValue"
              :disabled="call.speakerMuted"
              @input="call.setRemoteGain(Number(($event.target as HTMLInputElement).value))"
            />
            <span class="vc-gain__value">{{ call.remoteGainValue.toFixed(1) }}x</span>
          </div>
          <button
            v-if="call.state === 'active'"
            class="vc-settings-toggle"
            :aria-expanded="showSoundSettings"
            aria-controls="voice-sound-settings"
            @click="showSoundSettings = !showSoundSettings"
          >声音设置 {{ showSoundSettings ? '⌃' : '⌄' }}</button>

        </main>

        <footer class="vc-full__controls" :class="{ 'vc-full__controls--share': call.isActive && call.screenShareSupported && !call.remoteScreenStream }">
          <template v-if="isIncoming">
            <button class="vc-ctrl vc-ctrl--danger" @click="call.declineCall()">
              <span class="vc-ctrl__icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z" transform="rotate(135 12 12)" />
                </svg>
              </span>
              <span>拒接</span>
            </button>
            <button class="vc-ctrl vc-ctrl--success" @click="call.acceptCall()">
              <span class="vc-ctrl__icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z" />
                </svg>
              </span>
              <span>接听</span>
            </button>
          </template>

          <template v-else>
            <button
              v-if="inSessionControls"
              class="vc-ctrl"
              :class="{ 'is-active': call.muted }"
              @click="call.toggleMute()"
            >
              <span class="vc-ctrl__icon">
                <svg v-if="!call.muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
                  <path d="M19 10v2a7 7 0 01-14 0v-2M12 19v4M8 23h8" stroke-linecap="round" />
                </svg>
                <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M1 1l22 22" stroke-linecap="round" />
                  <path d="M9 9v3a3 3 0 005.12 2.12M15 9.34V4a3 3 0 00-5.94-.6" />
                  <path d="M17 16.95A7 7 0 015 12v-2m14 0v2a7 7 0 01-.11 1.23M12 19v4M8 23h8" stroke-linecap="round" />
                </svg>
              </span>
              <span>{{ call.muted ? '已闭麦' : '闭麦' }}</span>
            </button>

            <button
              v-if="call.state === 'active'"
              class="vc-ctrl"
              :class="{ 'is-active': call.speakerMuted }"
              @click="call.toggleSpeaker()"
            >
              <span class="vc-ctrl__icon">
                <svg v-if="!call.speakerMuted" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M11 5L6 9H2v6h4l5 4V5z" />
                  <path d="M19.07 4.93a10 10 0 010 14.14M15.54 8.46a5 5 0 010 7.07" stroke-linecap="round" />
                </svg>
                <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M11 5L6 9H2v6h4l5 4V5z" />
                  <path d="M23 9l-6 6M17 9l6 6" stroke-linecap="round" />
                </svg>
              </span>
              <span>{{ call.speakerMuted ? '已静音' : '声音' }}</span>
            </button>

            <button
              v-if="call.state === 'active'"
              class="vc-ctrl"
              :class="{ 'is-active': call.sidetone }"
              title="耳返：听到自己的声音，建议戴耳机使用"
              @click="call.toggleSidetone()"
            >
              <span class="vc-ctrl__icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M3 18v-6a9 9 0 0118 0v6" />
                  <path d="M21 19a2 2 0 01-2 2h-1a2 2 0 01-2-2v-3a2 2 0 012-2h3v5zM3 19a2 2 0 002 2h1a2 2 0 002-2v-3a2 2 0 00-2-2H3v5z" />
                </svg>
              </span>
              <span>{{ call.sidetone ? '耳返开' : '耳返' }}</span>
            </button>

            <button v-if="call.isActive && call.screenShareSupported && !call.remoteScreenStream"
              class="vc-ctrl" :class="{ 'is-active': screenSharing }"
              :disabled="!call.screenShareReady" :title="!call.screenShareReady ? '当前通话尚不能发起共享' : undefined"
              @click="screenStarting ? call.stopScreenShare() : showShareSettings = true">
              <span class="vc-ctrl__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <rect x="3" y="4" width="18" height="13" rx="2" />
                  <path d="M8 21h8m-4-4v4m-3-10 3-3 3 3m-3-3v6" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              </span>
              <span>{{ screenSharingLabel }}</span>
            </button>

            <button class="vc-ctrl vc-ctrl--danger" @click="call.endCall()">
              <span class="vc-ctrl__icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z" transform="rotate(135 12 12)" />
                </svg>
              </span>
              <span>挂断</span>
            </button>
          </template>
        </footer>

        <Transition name="vc-sheet">
          <div
            v-if="call.state === 'active' && showShareSettings"
            class="vc-sheet-backdrop"
            @click.self="showShareSettings = false"
          >
            <section class="vc-sheet" role="dialog" aria-modal="true" aria-label="屏幕共享设置">
              <header class="vc-sheet__head">
                <h2>屏幕共享</h2>
                <button type="button" class="vc-sheet__close" @click="showShareSettings = false">关闭</button>
              </header>
              <div class="vc-sheet__body vc-settings">
                <p class="vc-settings__hint">
                  选择要共享的标签页或屏幕。共享视频时优先选择对应标签页，并在浏览器提示中开启“共享标签页声音”。
                </p>
                <label class="vc-settings__row">
                  <span class="vc-settings__label">
                    <span>共享设备声音</span>
                    <small>来源是否提供声音由浏览器和系统决定</small>
                  </span>
                  <input type="checkbox" :checked="call.screenShareIncludeAudio"
                    @change="call.setScreenShareIncludeAudio(($event.target as HTMLInputElement).checked)" />
                </label>
                <label class="vc-settings__row">
                  <span class="vc-settings__label">
                    <span>画质</span>
                    <small>{{ call.screenShareActualSettings || '共享后显示实际输出' }}</small>
                  </span>
                  <select :value="call.screenShareQuality" aria-label="共享画质" @change="changeScreenQuality">
                    <option value="720p">高清 · 720p</option>
                    <option value="1080p">全高清 · 1080p</option>
                    <option value="source">原始分辨率</option>
                  </select>
                </label>
                <label class="vc-settings__row">
                  <span class="vc-settings__label">
                    <span>帧率</span>
                    <small>网络变差时会调整帧率和清晰度，稳定后自动回升</small>
                  </span>
                  <select :value="call.screenShareFrameRate" aria-label="共享帧率" @change="changeScreenFrameRate">
                    <option :value="15">15 FPS · 省流量</option>
                    <option :value="30">30 FPS · 推荐</option>
                    <option :value="60">60 FPS · 高流畅</option>
                  </select>
                </label>
                <p v-if="screenSharing" class="vc-settings__hint" role="status">
                  正在共享你的屏幕{{ call.screenShareLocalHasAudio ? '和声音' : '；当前来源没有声音' }}
                </p>
                <p v-if="call.screenShareError" class="vc-settings__error" role="status">{{ call.screenShareError }}</p>
                <div class="vc-share-actions">
                  <button type="button" class="vc-share-action" @click="showShareSettings = false">
                    {{ screenSharing ? '返回通话' : '取消' }}
                  </button>
                  <button v-if="screenSharing" type="button" class="vc-share-action vc-share-action--danger"
                    @click="call.stopScreenShare(); showShareSettings = false">
                    停止共享
                  </button>
                  <button v-else type="button" class="vc-share-action vc-share-action--primary"
                    :disabled="!call.screenShareReady" @click="startScreenShare">
                    开始共享
                  </button>
                </div>
              </div>
            </section>
          </div>
        </Transition>

        <Teleport :to="screenContent || 'body'" :disabled="!screenExpanded || !screenContent">
        <Transition name="vc-sheet">
          <div
            v-if="call.state === 'active' && showSoundSettings"
            class="vc-sheet-backdrop"
            @click.self="showSoundSettings = false"
          >
            <section
              id="voice-sound-settings"
              class="vc-sheet"
              role="dialog"
              aria-modal="true"
              aria-label="声音设置"
            >
              <header class="vc-sheet__head">
                <h2>声音设置</h2>
                <button type="button" class="vc-sheet__close" @click="showSoundSettings = false">完成</button>
              </header>
              <div class="vc-sheet__body vc-settings">
                <p class="vc-settings__hint">仅调整本次通话，设备不支持的选项由系统管理。</p>
                <label class="vc-settings__row">
                  <span class="vc-settings__label">
                    <span>麦克风设备</span>
                    <small>{{ call.inputLabel || '自动选择（优先耳机麦克风）' }}</small>
                  </span>
                  <select
                    :value="call.selectedInputDeviceId"
                    aria-label="麦克风设备"
                    :disabled="call.inputBusy || call.processingBusy"
                    @change="call.setInputDevice(($event.target as HTMLSelectElement).value)"
                  >
                    <option value="">自动选择（优先耳机）</option>
                    <option v-for="device in call.inputDevices" :key="device.deviceId" :value="device.deviceId">
                      {{ device.label }}
                    </option>
                  </select>
                </label>
                <label v-if="call.remoteScreenStream" class="vc-settings__row">
                  <span class="vc-settings__label">
                    <span>通话声音</span>
                    <small>与共享电脑声音独立调节</small>
                  </span>
                  <input
                    type="range" min="0" max="5" step="0.05"
                    aria-label="通话声音"
                    :disabled="call.speakerMuted"
                    :value="call.remoteGainValue"
                    @input="call.setRemoteGain(Number(($event.target as HTMLInputElement).value))"
                  />
                  <output>{{ Math.round(call.remoteGainValue * 100) }}%</output>
                </label>
                <label v-if="call.remoteScreenHasAudio" class="vc-settings__row">
                  <span class="vc-settings__label">
                    <span>共享电脑声音</span>
                    <small>{{ call.remoteScreenAudioMuted ? '已关闭' : '仅调整对方共享的电脑音频' }}</small>
                  </span>
                  <input
                    type="range" min="0" max="1" step="0.05"
                    aria-label="共享电脑声音音量"
                    :disabled="call.remoteScreenAudioMuted"
                    :value="call.remoteScreenAudioVolume"
                    @input="call.setRemoteScreenAudioVolume(Number(($event.target as HTMLInputElement).value))"
                  />
                  <output>{{ Math.round(call.remoteScreenAudioVolume * 100) }}%</output>
                </label>
                <label v-for="control in captureControls" :key="control.key" class="vc-settings__row">
                  <span class="vc-settings__label">
                    <span>{{ control.label }}</span>
                    <small>{{ captureStatus(control.key) }}</small>
                  </span>
                  <select
                    :value="call.captureModes[control.key]"
                    :aria-label="control.label"
                    :disabled="call.processingBusy || call.inputBusy || !call.canAdjustCapture(control.key)"
                    @change="changeCapture(control.key, $event)"
                  >
                    <option value="default">设备默认</option>
                    <option value="on">开启</option>
                    <option value="off">关闭</option>
                  </select>
                </label>
                <label class="vc-settings__row">
                  <span class="vc-settings__label">
                    <span>人声清晰度增强</span>
                    <small>{{ call.elementPlayback ? '当前使用系统播放' : '仅调整你听到的对方声音' }}</small>
                  </span>
                  <input type="checkbox" :checked="call.voiceEnhancement && !call.elementPlayback" @change="call.setVoiceEnhancement(($event.target as HTMLInputElement).checked)" />
                </label>
                <label class="vc-settings__row">
                  <span class="vc-settings__label"><span>耳返</span><small>听到自己的声音，建议佩戴耳机</small></span>
                  <input type="checkbox" :checked="call.sidetone" @change="call.toggleSidetone()" />
                </label>
                <label class="vc-settings__row">
                  <span class="vc-settings__label"><span>耳返音色</span><small>只调整自己听到的声音</small></span>
                  <select :value="call.sidetoneTone" aria-label="耳返音色" @change="call.setSidetoneTone(($event.target as HTMLSelectElement).value as SidetoneTone)">
                    <option value="natural">原声 · 最低延迟</option>
                    <option value="warm">温暖 · 饱满柔和</option>
                  </select>
                </label>
                <label class="vc-settings__row">
                  <span class="vc-settings__label">耳返音量</span>
                  <input
                    type="range" min="0" max="1" step="0.05"
                    aria-label="耳返音量"
                    :disabled="!call.sidetone"
                    :value="call.sidetoneVolume"
                    @input="call.setSidetoneVolume(Number(($event.target as HTMLInputElement).value))"
                  />
                  <output>{{ Math.round(call.sidetoneVolume * 100) }}%</output>
                </label>
                <p class="vc-settings__hint">iPhone/iPad 建议使用有线耳机；蓝牙耳机的额外延迟由设备和系统决定。</p>
                <p v-if="call.processingBusy || call.inputBusy" class="vc-settings__hint" role="status">
                  {{ call.inputBusy ? '正在切换麦克风…' : '正在调整声音…' }}
                </p>
                <p v-if="call.processingError" class="vc-settings__error" role="status">{{ call.processingError }}</p>
              </div>
            </section>
          </div>
        </Transition>
        </Teleport>
      </div>
  </Teleport>
</template>

<style scoped lang="scss">
@import '@/styles/variables.scss';

.vc-full,
.vc-mini {
  --vc-bg: #{$bg-color-page};
  --vc-card: #{$bg-color-elevated};
  --vc-border: #{$border-base};
  --vc-border-light: #{$border-light};
  --vc-text: #{$text-primary};
  --vc-text-2: #{$text-secondary};
  --vc-text-3: #{$text-tertiary};
}

.dark-mode {
  .vc-full,
  .vc-mini {
    --vc-bg: #{$bg-color-dark};
    --vc-card: #{$bg-color-elevated-dark};
    --vc-border: #{$border-base-dark};
    --vc-border-light: #{$border-base-dark};
    --vc-text: #{$text-primary-dark};
    --vc-text-2: #{$text-secondary-dark};
    --vc-text-3: #{$text-tertiary-dark};
  }
}

.vc-full.v2-root,
.vc-mini.v2-root,
.vc-toast.v2-root {
  --vc-bg: var(--v2-bg-canvas);
  --vc-card: var(--v2-bg-elevated);
  --vc-border: var(--v2-line-strong);
  --vc-border-light: var(--v2-line);
  --vc-text: var(--v2-ink-1);
  --vc-text-2: var(--v2-ink-2);
  --vc-text-3: var(--v2-ink-3);
}

.vc-toast.v2-root {
  border-color: var(--v2-line-strong);
  border-radius: 14px;
  background: var(--v2-bg-elevated);
  box-shadow: var(--v2-shadow-popover);
  color: var(--v2-ink-1);
}

.vc-mini.v2-root {
  border-color: var(--v2-line-strong);
  background: var(--v2-bg-elevated);
  box-shadow: var(--v2-shadow-popover);

  .vc-mini__avatar {
    background: var(--v2-accent);
    color: var(--v2-ink-on-accent);
  }

  .vc-mini__end {
    background: var(--v2-danger-soft);
    color: var(--v2-danger);
  }
}

.vc-full.v2-root {
  background: var(--v2-bg-canvas);

  .vc-avatar--live {
    border-color: var(--v2-accent);
    background: var(--v2-accent);
    color: var(--v2-ink-on-accent);
  }

  .vc-avatar-pulse {
    border-color: var(--v2-accent-soft);
  }

  .vc-gain__slider,
  .vc-settings input {
    accent-color: var(--v2-accent);
  }

  .vc-ctrl.is-active .vc-ctrl__icon {
    border-color: var(--v2-accent);
    background: var(--v2-accent);
    color: var(--v2-ink-on-accent);
  }

  .vc-settings-toggle,
  .vc-sheet__close {
    color: var(--v2-accent-ink);

    &:focus-visible {
      outline-color: var(--v2-accent);
    }
  }

  .vc-sheet {
    border-color: var(--v2-line-strong);
    background: var(--v2-bg-elevated);
    color: var(--v2-ink-1);
  }

  .vc-sheet__head {
    border-color: var(--v2-line);

    h2 { color: var(--v2-ink-1); }
  }

  .vc-settings select {
    border-color: var(--v2-line-strong);
    background: var(--v2-bg-canvas);
    color: var(--v2-ink-1);
  }

  .vc-share-action--primary {
    border-color: var(--v2-accent);
    background: var(--v2-accent);
    color: var(--v2-ink-on-accent);
  }
}

.vc-toast {
  position: fixed;
  left: 50%;
  bottom: 96px;
  transform: translateX(-50%);
  z-index: $z-index-tooltip;
  max-width: calc(100vw - 48px);
  padding: 8px 9px 8px 16px;
  border: 1px solid var(--vc-border, #{$border-base});
  border-radius: $border-radius-base;
  background: var(--vc-card, #{$bg-color-elevated});
  box-shadow: $box-shadow-lg;
  color: var(--vc-text, #{$text-primary});
  font-size: $font-size-sm;
  line-height: 1.5;
  display: flex;
  align-items: center;
  gap: 10px;
  text-align: left;
}

.vc-toast__text {
  min-width: 0;
}

.vc-toast__close,
.vc-error__close {
  width: 28px;
  height: 28px;
  padding: 6px;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--vc-text-3, #{$text-tertiary});
  display: grid;
  place-items: center;
  flex-shrink: 0;
  cursor: pointer;
  transition: background-color $transition-fast, color $transition-fast;

  svg {
    width: 15px;
    height: 15px;
  }

  &:hover {
    background: var(--vc-border-light, #{$border-light});
    color: var(--vc-text, #{$text-primary});
  }

  &:focus-visible {
    outline: 2px solid var(--vc-text-2, #{$text-secondary});
    outline-offset: 1px;
  }
}

/* ==================== 全屏通话 ==================== */
.vc-full {
  position: fixed;
  inset: 0;
  z-index: $z-index-modal;
  height: 100vh;
  height: 100dvh;
  display: flex;
  flex-direction: column;
  background: var(--vc-bg);
  color: var(--vc-text);
  overflow: hidden;
}

.vc-full__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: $spacing-sm $spacing-md;
  padding-top: calc(#{$spacing-sm} + env(safe-area-inset-top, 0px));
  flex-shrink: 0;
}

.vc-full__label {
  font-size: $font-size-sm;
  color: var(--vc-text-3);
  letter-spacing: 0.04em;
}

.vc-top-btn {
  width: 40px;
  height: 40px;
  display: grid;
  place-items: center;
  border: 1px solid var(--vc-border);
  border-radius: $border-radius-round;
  background: transparent;
  color: var(--vc-text-2);
  cursor: pointer;
  transition: background-color $transition-fast, color $transition-fast, border-color $transition-fast;

  svg {
    width: 20px;
    height: 20px;
  }

  &:hover {
    background: var(--vc-card);
    color: var(--vc-text);
  }

  &--placeholder {
    border-color: transparent;
    pointer-events: none;
  }
}

.vc-full__body {
  flex: 1;
  min-height: 0;
  width: 100%;
  max-width: 460px;
  margin: 0 auto;
  padding: $spacing-lg;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: $spacing-sm;
  text-align: center;
}

.vc-full__body--screen {
  max-width: 1200px;
  justify-content: flex-start;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding-left: max(#{$spacing-md}, env(safe-area-inset-left, 0px));
  padding-right: max(#{$spacing-md}, env(safe-area-inset-right, 0px));
}

.vc-screen {
  position: relative;
  flex: 1 0 min(42vh, 240px);
  min-height: 0;
  width: 100%;
  overflow: hidden;
  border-radius: $border-radius-base;
  background: $bg-color-dark;
  color: $text-primary-dark;
  isolation: isolate;

  video {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    transition: transform $transition-fast;
  }

  &--expanded {
    position: fixed;
    z-index: 2;
    inset: 0;
    width: 100%;
    height: 100%;
    border-radius: 0;
  }

  &--filling video { object-fit: cover; }

  @media (orientation: portrait) {
    &--expanded.vc-screen--landscape > .vc-screen__content {
      inset: 50% auto auto 50%;
      width: 100vh;
      height: 100vw;
      width: 100dvh;
      height: 100dvw;
      transform: translate(-50%, -50%) rotate(90deg);
    }
  }

  &:fullscreen {
    width: 100vw;
    height: 100vh;
    border-radius: 0;
  }
}

.vc-screen__content {
  position: absolute;
  inset: 0;
  overflow: hidden;
}

.vc-screen__hint {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: max-content;
  max-width: calc(100% - #{$spacing-lg});
}

.vc-screen__hint,
.vc-share-status {
  font-size: $font-size-sm;
}

.vc-screen__status {
  position: absolute;
  top: max(#{$spacing-sm}, env(safe-area-inset-top, 0px));
  left: max(#{$spacing-sm}, env(safe-area-inset-left, 0px));
  display: flex;
  gap: $spacing-sm;
  padding: 6px $spacing-sm;
  border-radius: $border-radius-round;
  background: rgba(15, 23, 42, .72);
  color: $text-primary-dark;
  font-size: $font-size-xs;
  font-variant-numeric: tabular-nums;
}

.vc-screen__actions {
  position: absolute;
  right: max(#{$spacing-sm}, env(safe-area-inset-right, 0px));
  bottom: max(#{$spacing-sm}, env(safe-area-inset-bottom, 0px));
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: $spacing-xs;
  max-width: calc(100% - #{$spacing-lg});
}

.vc-screen__action {
  min-height: $control-height-touch;
  padding: 0 $spacing-sm;
  border: 1px solid var(--vc-border);
  border-radius: $border-radius-base;
  background: rgba(15, 23, 42, .82);
  color: $text-primary-dark;
  font-size: $font-size-xs;
  cursor: pointer;
}

.vc-screen__audio-prompt {
  border-color: rgba($primary-light, .72);
  color: $primary-light;
}

.vc-screen__audio {
  display: none;
}

.vc-share-status {
  margin: 0;
  color: var(--vc-text-2);
}

.vc-settings-toggle {
  padding: $spacing-sm $spacing-md;
  border: none;
  border-radius: $border-radius-sm;
  background: transparent;
  color: $primary-light;
  font-size: $font-size-sm;
  cursor: pointer;
  &:focus-visible { outline: 2px solid $primary-light; }
}

.vc-sheet-backdrop {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(15, 23, 42, 0.46);
}

.vc-sheet {
  width: min(440px, 100%);
  max-height: 78vh;
  display: flex;
  flex-direction: column;
  border: 1px solid $border-base;
  border-bottom: none;
  border-radius: $border-radius-xl $border-radius-xl 0 0;
  background: $bg-color-elevated;
  color: $text-primary;
  box-shadow: $box-shadow-xl;
  padding-bottom: env(safe-area-inset-bottom, 0px);
  overflow: hidden;
}

.vc-sheet__head {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: $spacing-md;
  padding: $spacing-md $spacing-lg;
  border-bottom: 1px solid $border-light;

  h2 {
    margin: 0;
    font-size: $font-size-lg;
    font-weight: $font-weight-semibold;
    color: $text-primary;
  }
}

.vc-sheet__close {
  padding: $spacing-sm;
  border: none;
  background: transparent;
  color: $primary-color;
  font-size: $font-size-sm;
  font-weight: $font-weight-medium;
  cursor: pointer;

  &:focus-visible {
    outline: 2px solid $primary-color;
    outline-offset: 2px;
  }
}

.vc-sheet__body {
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.vc-settings {
  padding: 0 $spacing-lg $spacing-md;
  text-align: left;
  color: var(--vc-text);
  font-size: $font-size-sm;
  &__hint, &__error { margin: 0; font-size: $font-size-xs; line-height: 1.5; }
  &__hint { color: var(--vc-text-3); }
  &__error { color: $danger-color; }
  &__row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: $spacing-sm;
    padding: $spacing-sm 0;
    border-top: 1px solid var(--vc-border-light);
    &:first-of-type { margin-top: $spacing-sm; }
  }
  &__label { display: flex; flex-direction: column; gap: $spacing-xs; }
  small { font-size: $font-size-xs; color: var(--vc-text-3); }
  select {
    max-width: 50%;
    min-height: $spacing-xl + $spacing-xs;
    padding: $spacing-xs $spacing-sm;
    border: 1px solid $border-base;
    border-radius: $border-radius-sm;
    background: $bg-color-elevated;
    color: $text-primary;
    font: inherit;
    &:disabled { opacity: 0.6; }
  }
  input { accent-color: $primary-color; }
  input[type='checkbox'] { width: $spacing-lg; height: $spacing-lg; flex-shrink: 0; }
  input[type='range'] { flex: 1; min-width: 0; }
  output { min-width: $spacing-xl + $spacing-xs; text-align: right; font-variant-numeric: tabular-nums; }
}

.vc-share-actions {
  display: flex;
  justify-content: flex-end;
  gap: $spacing-sm;
  margin-top: $spacing-md;
}

.vc-share-action {
  min-height: $control-height-touch;
  padding: 0 $spacing-md;
  border: 1px solid var(--vc-border);
  border-radius: $border-radius-base;
  background: transparent;
  color: var(--vc-text);
  font: inherit;
  cursor: pointer;

  &:disabled { opacity: .5; cursor: default; }

  &--primary {
    border-color: $primary-color;
    background: $primary-color;
    color: #fff;
  }

  &--danger {
    border-color: $danger-color;
    color: $danger-color;
  }
}
.dark-mode .vc-sheet {
  background: $bg-color-elevated-dark;
  color: $text-primary-dark;
  border-color: $border-base-dark;
}

.dark-mode .vc-sheet__head {
  border-color: $border-base-dark;

  h2 {
    color: $text-primary-dark;
  }
}

.dark-mode .vc-sheet__close {
  color: $primary-light;
}

.dark-mode .vc-settings select {
  background: $bg-color-elevated-dark;
  color: $text-primary-dark;
  border-color: $border-base-dark;
}

.vc-sheet-enter-active,
.vc-sheet-leave-active {
  transition: opacity $transition-fast;
}

.vc-sheet-enter-from,
.vc-sheet-leave-to {
  opacity: 0;
}

@media (min-width: 769px) {
  .vc-sheet-backdrop {
    align-items: center;
    padding: $spacing-lg;
  }

  .vc-sheet {
    width: min(420px, calc(100vw - 48px));
    max-height: 82vh;
    border-bottom: 1px solid $border-base;
    border-radius: $border-radius-xl;
  }

  .dark-mode .vc-sheet {
    border-color: $border-base-dark;
  }
}

.vc-avatar-wrap {
  position: relative;
  width: 128px;
  height: 128px;
  display: grid;
  place-items: center;
  margin-bottom: $spacing-md;
}

.vc-avatar-pulse {
  position: absolute;
  inset: -10px;
  border-radius: 50%;
  border: 2px solid rgba($success-color, 0.28);
  animation: vc-pulse 2s ease-out infinite;
}

.vc-avatar {
  width: 112px;
  height: 112px;
  border-radius: 50%;
  background: var(--vc-card);
  border: 1px solid var(--vc-border);
  display: grid;
  place-items: center;
  color: var(--vc-text);
  font-family: $font-family-heading;
  font-size: 42px;
  font-weight: $font-weight-semibold;
  box-shadow: $box-shadow-base;
}

.vc-avatar img,
.vc-mini__avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: inherit;
}

.vc-avatar--live {
  background: $primary-color;
  border-color: $primary-color;
  color: #fff;
}

@keyframes vc-pulse {
  0% { transform: scale(0.96); opacity: 0.8; }
  70% { transform: scale(1.08); opacity: 0; }
  100% { transform: scale(1.08); opacity: 0; }
}

.vc-name {
  margin: 0;
  font-family: $font-family-heading;
  font-size: $font-size-2xl;
  font-weight: $font-weight-semibold;
  line-height: 1.3;
  color: var(--vc-text);
}

.vc-status {
  font-size: $font-size-base;
  color: var(--vc-text-3);
  font-variant-numeric: tabular-nums;

  &--live {
    color: var(--vc-text-2);
  }
}

.vc-devices {
  max-width: 100%;
  font-size: $font-size-xs;
  color: var(--vc-text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.vc-error {
  max-width: 100%;
  padding: $spacing-sm $spacing-md;
  padding-right: 7px;
  border-radius: $border-radius-base;
  background: rgba($danger-color, 0.08);
  color: $danger-color;
  font-size: $font-size-xs;
  line-height: 1.5;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  text-align: left;
}

.vc-error__close {
  width: 26px;
  height: 26px;
  color: inherit;
}

.vc-voice {
  width: min(260px, 82%);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: $spacing-md;
  margin-top: $spacing-sm;
  padding: 7px $spacing-md;
  border: 1px solid var(--vc-border);
  border-radius: $border-radius-round;
  background: var(--vc-card);
}

.vc-voice__unit {
  display: flex;
  align-items: center;
  gap: $spacing-sm;
}

.vc-voice__label {
  width: 40px;
  flex-shrink: 0;
  font-size: $font-size-xs;
  color: var(--vc-text-3);
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.vc-voice__wave {
  display: flex;
  align-items: center;
  gap: 2px;
  height: 16px;

  i {
    width: 3px;
    height: 100%;
    border-radius: 2px;
    background: $primary-color;
    opacity: 0.9;
    transform: scaleY(0.16);
    transform-origin: center;
    transition: transform 90ms linear, opacity $transition-fast;
  }
}

.vc-voice__unit.is-idle .vc-voice__wave i {
  opacity: 0.3;
}

.vc-voice__wave.is-muted i {
  opacity: 0.35;
}

.vc-voice__divider {
  width: 1px;
  height: 14px;
  flex-shrink: 0;
  background: var(--vc-border);
}

.vc-play-hint {
  margin-top: $spacing-sm;
  padding: 8px $spacing-md;
  border: 1px solid rgba($primary-color, 0.4);
  border-radius: $border-radius-round;
  background: rgba($primary-color, 0.08);
  color: $primary-color;
  font-size: $font-size-xs;
  cursor: pointer;
  transition: background-color $transition-fast;

  &:hover {
    background: rgba($primary-color, 0.14);
  }
}

.vc-gain {
  width: min(260px, 82%);
  display: flex;
  align-items: center;
  gap: $spacing-sm;
  margin-top: $spacing-sm;
  padding: 8px 12px;
  border: 1px solid var(--vc-border);
  border-radius: $border-radius-round;
  background: var(--vc-card);
}

.vc-gain__icon {
  width: 18px;
  height: 18px;
  color: var(--vc-text-3);
  flex-shrink: 0;
}

.vc-gain__slider {
  flex: 1;
  min-width: 0;
  accent-color: $primary-color;
}

.vc-gain__value {
  min-width: 36px;
  font-size: $font-size-xs;
  color: var(--vc-text-3);
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.vc-full__controls {
  display: flex;
  align-items: flex-start;
  justify-content: center;
  gap: $spacing-xl;
  padding: $spacing-lg $spacing-lg;
  padding-bottom: calc(#{$spacing-lg} + env(safe-area-inset-bottom, 0px));
  flex-shrink: 0;
}

.vc-ctrl {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  border: none;
  background: transparent;
  color: var(--vc-text-2);
  font-size: $font-size-xs;
  cursor: pointer;
  min-width: 52px;

  &__icon {
    width: 54px;
    height: 54px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--vc-card);
    border: 1px solid var(--vc-border);
    color: var(--vc-text-2);
    transition: background-color $transition-fast, color $transition-fast, border-color $transition-fast;

    svg {
      width: 22px;
      height: 22px;
    }
  }

  &:hover &__icon {
    background: var(--vc-bg);
    color: var(--vc-text);
  }

  &.is-active &__icon {
    background: $primary-color;
    border-color: $primary-color;
    color: #fff;
  }

  &--danger &__icon {
    background: $danger-color;
    border-color: $danger-color;
    color: #fff;
  }

  &--success &__icon {
    background: $success-color;
    border-color: $success-color;
    color: #fff;
  }

  &:disabled {
    opacity: .5;
    cursor: default;
  }
}

/* ==================== 缩小后的悬浮条 ==================== */
.vc-mini {
  position: fixed;
  top: calc(#{$spacing-md} + env(safe-area-inset-top, 0px));
  right: $spacing-md;
  z-index: $z-index-fixed;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 4px;
  border: 1px solid var(--vc-border);
  border-radius: $border-radius-round;
  background: var(--vc-card);
  box-shadow: $box-shadow-lg;
  color: var(--vc-text);
  max-width: calc(100vw - 32px);
}

.vc-mini__main {
  display: flex;
  align-items: center;
  gap: $spacing-sm;
  min-width: 0;
  padding: 4px 6px;
  border: none;
  border-radius: $border-radius-round;
  background: transparent;
  color: inherit;
  cursor: pointer;
  text-align: left;
}

.vc-mini__avatar {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: $primary-color;
  color: #fff;
  display: grid;
  place-items: center;
  font-size: $font-size-sm;
  font-weight: $font-weight-semibold;
  flex-shrink: 0;
}

.vc-mini__info {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 1px;

  strong {
    max-width: 140px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: $font-size-xs;
    font-weight: $font-weight-semibold;
  }

  span {
    font-size: 10px;
    color: var(--vc-text-3);
    font-variant-numeric: tabular-nums;
  }
}

.vc-mini__expand {
  width: 14px;
  height: 14px;
  color: var(--vc-text-3);
  flex-shrink: 0;
}

.vc-mini__end {
  width: 34px;
  height: 34px;
  border: none;
  border-radius: 50%;
  background: rgba($danger-color, 0.1);
  color: $danger-color;
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;

  svg {
    width: 16px;
    height: 16px;
  }
}

.vc-fade-enter-active,
.vc-fade-leave-active {
  transition: opacity $transition-base;
}

.vc-fade-enter-from,
.vc-fade-leave-to {
  opacity: 0;
}

@media (max-width: 480px) {
  .vc-full__controls {
    gap: $spacing-lg;
    padding-left: $spacing-md;
    padding-right: $spacing-md;
  }

  .vc-ctrl {
    min-width: 48px;
  }

  .vc-ctrl__icon {
    width: 50px;
    height: 50px;
  }

  .vc-full__controls--share {
    gap: clamp(#{$spacing-xs}, 2vw, #{$spacing-md});
    padding-left: $spacing-sm;
    padding-right: $spacing-sm;
  }

  .vc-full__body {
    padding: $spacing-md;
  }

  .vc-avatar-wrap {
    width: 110px;
    height: 110px;
  }

  .vc-avatar {
    width: 96px;
    height: 96px;
    font-size: 36px;
  }
}
</style>
