<script setup lang="ts">
import { computed, ref, watch, onUnmounted, onMounted } from 'vue'
import { useVoiceCallStore } from '@/store/voiceCall'
import type { CaptureProcessingKey, CaptureProcessingMode, SidetoneTone } from '@/store/voiceCall'

const call = useVoiceCallStore()

onMounted(() => {
  call.bindEvents()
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
const inSessionControls = computed(() => call.state === 'active' || call.state === 'connecting')
const canMinimize = computed(() => call.isBusy && call.state !== 'ringing')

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
      <div v-if="!call.isBusy && call.errorMessage" class="vc-toast">
        {{ call.errorMessage }}
      </div>
    </Transition>

    <!-- 缩小后的悬浮条 -->
      <div v-if="call.isBusy && minimized" key="mini" class="vc-mini">
        <button class="vc-mini__main" @click="expand">
          <span class="vc-mini__avatar">
            <img v-if="avatarUrl" :src="avatarUrl" alt="对方头像" @error="avatarFailed = true" />
            <template v-else>{{ avatarText }}</template>
          </span>
          <span class="vc-mini__info">
            <strong>{{ call.peerNickname || '语音通话' }}</strong>
            <span>{{ statusText }}</span>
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
      <div v-else-if="call.isBusy" key="full" class="vc-full">
        <header class="vc-full__top">
          <button v-if="canMinimize" class="vc-top-btn" aria-label="缩小通话" @click="minimize">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M6 9l6 6 6-6" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
          <span v-else class="vc-top-btn vc-top-btn--placeholder" />
          <span class="vc-full__label">语音通话</span>
          <span class="vc-top-btn vc-top-btn--placeholder" />
        </header>

        <main class="vc-full__body">
          <div class="vc-avatar-wrap">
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

          <div v-if="call.state === 'active' && call.outputLabel" class="vc-devices">
            {{ call.inputLabel || '默认麦克风' }} · {{ call.outputLabel }}
          </div>

          <div v-if="call.errorMessage" class="vc-error">{{ call.errorMessage }}</div>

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
              min="0.5"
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

        <footer class="vc-full__controls">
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
                <label v-for="control in captureControls" :key="control.key" class="vc-settings__row">
                  <span class="vc-settings__label">
                    <span>{{ control.label }}</span>
                    <small>{{ captureStatus(control.key) }}</small>
                  </span>
                  <select
                    :value="call.captureModes[control.key]"
                    :aria-label="control.label"
                    :disabled="call.processingBusy || !call.canAdjustCapture(control.key)"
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
                <p v-if="call.processingBusy" class="vc-settings__hint" role="status">正在调整声音…</p>
                <p v-if="call.processingError" class="vc-settings__error" role="status">{{ call.processingError }}</p>
              </div>
            </section>
          </div>
        </Transition>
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

.vc-toast {
  position: fixed;
  left: 50%;
  bottom: 96px;
  transform: translateX(-50%);
  z-index: $z-index-tooltip;
  max-width: calc(100vw - 48px);
  padding: 10px 16px;
  border: 1px solid var(--vc-border, #{$border-base});
  border-radius: $border-radius-base;
  background: var(--vc-card, #{$bg-color-elevated});
  box-shadow: $box-shadow-lg;
  color: var(--vc-text, #{$text-primary});
  font-size: $font-size-sm;
  line-height: 1.5;
  text-align: center;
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
  border-radius: $border-radius-base;
  background: rgba($danger-color, 0.08);
  color: $danger-color;
  font-size: $font-size-xs;
  line-height: 1.5;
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
