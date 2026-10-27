<script setup lang="ts">
import { computed, ref, watch, onUnmounted, onMounted } from 'vue'
import { useVoiceCallStore } from '@/store/voiceCall'

const call = useVoiceCallStore()

onMounted(() => {
  call.bindEvents()
})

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

const isIncoming = computed(() => call.state === 'ringing')
const inSessionControls = computed(() => call.state === 'active' || call.state === 'connecting')
</script>

<template>
  <Teleport to="body">
    <!-- 通话结束后的短暂提示 -->
    <Transition name="vc-fade">
      <div v-if="!call.isBusy && call.errorMessage" class="vc-toast">
        {{ call.errorMessage }}
      </div>
    </Transition>

    <Transition name="vc-fade">
      <div v-if="call.isBusy" class="vc-mask">
        <div class="vc-card">
          <!-- 头像：通话中显示呼吸圈 -->
          <div class="vc-avatar-wrap">
            <div class="vc-avatar" :class="{ 'vc-avatar--live': call.state === 'active' }">
              {{ avatarText }}
            </div>
          </div>

          <!-- 姓名 + 状态 -->
          <div class="vc-name">{{ call.peerNickname || '未知用户' }}</div>
          <div class="vc-status" :class="{ 'vc-status--live': call.state === 'active' }">
            {{ statusText }}
          </div>

          <!-- 设备信息（仅通话中） -->
          <div v-if="call.state === 'active' && call.outputLabel" class="vc-devices">
            {{ call.inputLabel || '默认麦克风' }} · {{ call.outputLabel }}
          </div>

          <!-- 音质模式切换 -->
          <div v-if="call.state === 'active'" class="vc-mode">
            <button
              class="vc-mode__btn"
              :class="{ 'is-active': call.audioMode === 'voice' }"
              @click="call.setAudioMode('voice')"
            >
              通话
            </button>
            <button
              class="vc-mode__btn"
              :class="{ 'is-active': call.audioMode === 'music' }"
              @click="call.setAudioMode('music')"
            >
              唱歌
            </button>
          </div>

          <!-- 音量增益调节（仅通话中） -->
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
              :value="call.remoteGainValue"
              :disabled="call.speakerMuted"
              @input="call.setRemoteGain(Number(($event.target as HTMLInputElement).value))"
            />
            <span class="vc-gain__value">{{ call.remoteGainValue.toFixed(1) }}x</span>
          </div>

          <!-- 操作区 -->
          <div class="vc-actions" :class="{ 'vc-actions--incoming': isIncoming }">
            <!-- 来电：接听 / 拒接 -->
            <template v-if="isIncoming">
              <button class="vc-btn vc-btn--danger" @click="call.declineCall()">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z" transform="rotate(135 12 12)" />
                </svg>
                <span>拒接</span>
              </button>
              <button class="vc-btn vc-btn--success" @click="call.acceptCall()">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z" />
                </svg>
                <span>接听</span>
              </button>
            </template>

            <!-- 通话中 -->
            <template v-else>
              <!-- 静音 -->
              <button
                v-if="inSessionControls"
                class="vc-btn vc-btn--ghost"
                :class="{ 'vc-btn--active': call.muted }"
                @click="call.toggleMute()"
              >
                <svg v-if="!call.muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z"/>
                  <path d="M19 10v2a7 7 0 01-14 0v-2M12 19v4M8 23h8" stroke-linecap="round"/>
                </svg>
                <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M1 1l22 22" stroke-linecap="round"/>
                  <path d="M9 9v3a3 3 0 005.12 2.12M15 9.34V4a3 3 0 00-5.94-.6"/>
                  <path d="M17 16.95A7 7 0 015 12v-2m14 0v2a7 7 0 01-.11 1.23M12 19v4M8 23h8" stroke-linecap="round"/>
                </svg>
                <span>{{ call.muted ? '已闭麦' : '闭麦' }}</span>
              </button>

              <!-- 声音开关（静音对方） -->
              <button
                v-if="call.state === 'active'"
                class="vc-btn vc-btn--ghost"
                :class="{ 'vc-btn--active': call.speakerMuted }"
                @click="call.toggleSpeaker()"
              >
                <svg v-if="!call.speakerMuted" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M11 5L6 9H2v6h4l5 4V5z"/>
                  <path d="M19.07 4.93a10 10 0 010 14.14M15.54 8.46a5 5 0 010 7.07" stroke-linecap="round"/>
                </svg>
                <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M11 5L6 9H2v6h4l5 4V5z"/>
                  <path d="M23 9l-6 6M17 9l6 6" stroke-linecap="round"/>
                </svg>
                <span>{{ call.speakerMuted ? '已静音' : '声音' }}</span>
              </button>

              <!-- 耳返（建议戴耳机） -->
              <button
                v-if="call.state === 'active'"
                class="vc-btn vc-btn--ghost"
                :class="{ 'vc-btn--active': call.sidetone }"
                title="耳返：听到自己的声音，建议戴耳机使用"
                @click="call.toggleSidetone()"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M3 18v-6a9 9 0 0118 0v6"/>
                  <path d="M21 19a2 2 0 01-2 2h-1a2 2 0 01-2-2v-3a2 2 0 012-2h3v5zM3 19a2 2 0 002 2h1a2 2 0 002-2v-3a2 2 0 00-2-2H3v5z"/>
                </svg>
                <span>{{ call.sidetone ? '耳返开' : '耳返' }}</span>
              </button>

              <!-- 挂断 -->
              <button class="vc-btn vc-btn--danger" @click="call.endCall()">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z" transform="rotate(135 12 12)" />
                </svg>
                <span>挂断</span>
              </button>
            </template>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped lang="scss">
@import '@/styles/variables.scss';

// ==================== 遮罩与卡片 ====================
.vc-mask {
  position: fixed;
  inset: 0;
  z-index: $z-index-modal;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(15, 23, 42, 0.55);
  backdrop-filter: blur(6px);
}

.vc-card {
  width: 320px;
  padding: $spacing-xl $spacing-lg $spacing-lg;
  border-radius: $border-radius-xl;
  background: $bg-color-elevated;
  border: 1px solid $border-base;
  box-shadow: $box-shadow-xl;
  display: flex;
  flex-direction: column;
  align-items: center;
}

// ==================== 头像 ====================
.vc-avatar-wrap {
  margin-bottom: $spacing-md;
}

.vc-avatar {
  width: 80px;
  height: 80px;
  border-radius: $border-radius-round;
  background: $primary-color;
  color: #fff;
  font-size: $font-size-2xl;
  font-weight: $font-weight-semibold;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
}

// 通话中呼吸圈
.vc-avatar--live::after {
  content: '';
  position: absolute;
  inset: -6px;
  border-radius: $border-radius-round;
  border: 2px solid rgba($primary-color, 0.4);
  animation: vc-pulse 1.8s ease-out infinite;
}

@keyframes vc-pulse {
  0% { transform: scale(1); opacity: 0.8; }
  100% { transform: scale(1.2); opacity: 0; }
}

// ==================== 文字 ====================
.vc-name {
  font-size: $font-size-lg;
  font-weight: $font-weight-semibold;
  color: $text-primary;
}

.vc-status {
  margin-top: $spacing-xs;
  font-size: $font-size-sm;
  color: $text-tertiary;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.3px;
}

// 通话中状态变绿
.vc-status--live {
  color: $success-color;
  font-weight: $font-weight-medium;
}

.vc-devices {
  margin-top: $spacing-xs;
  font-size: $font-size-xs;
  color: $text-placeholder;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

// ==================== 音质模式 ====================
.vc-mode {
  display: flex;
  gap: $spacing-xs;
  margin-top: $spacing-md;
  padding: 3px;
  border-radius: $border-radius-round;
  background: $bg-color-page;
  border: 1px solid $border-base;
}

.vc-mode__btn {
  padding: 5px 16px;
  border: none;
  border-radius: $border-radius-round;
  background: transparent;
  color: $text-tertiary;
  font-size: $font-size-xs;
  font-family: inherit;
  cursor: pointer;
  transition: background $transition-fast, color $transition-fast;

  &.is-active {
    background: $primary-color;
    color: #fff;
    font-weight: $font-weight-medium;
  }

  &:not(.is-active):hover {
    color: $text-secondary;
  }
}

:global(.dark-mode) {
  .vc-mode {
    background: $bg-color-page-dark;
    border-color: $border-base-dark;
  }

  .vc-mode__btn {
    color: $text-tertiary-dark;

    &:not(.is-active):hover {
      color: $text-secondary-dark;
    }
  }
}

// ==================== 音量增益 ====================
.vc-gain {
  width: 100%;
  margin-top: $spacing-md;
  display: flex;
  align-items: center;
  gap: $spacing-sm;
}

.vc-gain__icon {
  width: 15px;
  height: 15px;
  color: $text-tertiary;
  flex-shrink: 0;
}

.vc-gain__slider {
  flex: 1;
  height: 4px;
  border-radius: 2px;
  background: $border-base;
  appearance: none;
  outline: none;
  cursor: pointer;

  &::-webkit-slider-thumb {
    appearance: none;
    width: 14px;
    height: 14px;
    border-radius: $border-radius-round;
    background: $primary-color;
    cursor: pointer;
    transition: transform $transition-fast;

    &:hover {
      transform: scale(1.15);
    }
  }

  &::-moz-range-thumb {
    width: 14px;
    height: 14px;
    border: none;
    border-radius: $border-radius-round;
    background: $primary-color;
    cursor: pointer;
  }

  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
}

.vc-gain__value {
  font-size: $font-size-xs;
  color: $text-tertiary;
  font-variant-numeric: tabular-nums;
  min-width: 32px;
  text-align: right;
}

// 深色模式下增益控件
:global(.dark-mode) {
  .vc-gain__icon {
    color: $text-tertiary-dark;
  }

  .vc-gain__slider {
    background: $border-base-dark;
  }

  .vc-gain__value {
    color: $text-tertiary-dark;
  }
}

// ==================== 操作按钮 ====================
.vc-actions {  display: flex;
  gap: $spacing-md;
  margin-top: $spacing-lg;
  align-items: flex-start;
}

.vc-btn {
  min-width: 60px;
  border: none;
  background: transparent;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: $spacing-xs;
  padding: 0;
  transition: transform $transition-fast;

  &:active {
    transform: scale(0.94);
  }

  svg {
    width: 54px;
    height: 54px;
    padding: 15px;
    border-radius: $border-radius-round;
    box-sizing: border-box;
    color: #fff;
  }

  span {
    font-size: $font-size-xs;
    color: $text-secondary;
    white-space: nowrap;
  }

  // 挂断 / 拒接
  &--danger svg {
    background: $danger-color;
  }

  // 接听
  &--success svg {
    background: $success-color;
  }

  // 中性操作
  &--ghost svg {
    background: $bg-color-page;
    color: $text-secondary;
    border: 1px solid $border-base;
  }

  // 激活态（已闭麦 / 耳返开）
  &--active svg {
    background: $primary-color;
    color: #fff;
    border-color: $primary-color;
  }

  &--active span {
    color: $primary-color;
    font-weight: $font-weight-medium;
  }
}

// ==================== Toast ====================
.vc-toast {
  position: fixed;
  left: 50%;
  bottom: 96px;
  transform: translateX(-50%);
  z-index: $z-index-modal;
  padding: 10px 18px;
  border-radius: $border-radius-base;
  background: $bg-color-elevated;
  border: 1px solid $border-base;
  box-shadow: $box-shadow-lg;
  color: $text-regular;
  font-size: $font-size-sm;
  pointer-events: none;
}

// ==================== 过渡 ====================
.vc-fade-enter-active,
.vc-fade-leave-active {
  transition: opacity $transition-base;
}

.vc-fade-enter-from,
.vc-fade-leave-to {
  opacity: 0;
}

// ==================== 深色模式 ====================
:global(.dark-mode) {
  .vc-mask {
    background: rgba(0, 0, 0, 0.65);
  }

  .vc-card {
    background: $bg-color-elevated-dark;
    border-color: $border-base-dark;
    box-shadow: $box-shadow-lg-dark;
  }

  .vc-name {
    color: $text-primary-dark;
  }

  .vc-status {
    color: $text-tertiary-dark;
  }

  .vc-devices {
    color: $text-placeholder-dark;
  }

  .vc-btn {
    span {
      color: $text-secondary-dark;
    }

    &--ghost svg {
      background: $bg-color-page-dark;
      color: $text-secondary-dark;
      border-color: $border-base-dark;
    }
  }

  .vc-toast {
    background: $bg-color-elevated-dark;
    border-color: $border-base-dark;
    color: $text-regular-dark;
  }
}

// ==================== 窄屏 ====================
@media (max-width: 480px) {
  .vc-card {
    width: calc(100vw - 48px);
    max-width: 320px;
  }

  .vc-actions {
    gap: $spacing-sm;
  }

  .vc-btn {
    min-width: 52px;

    svg {
      width: 48px;
      height: 48px;
      padding: 13px;
    }
  }
}
</style>
