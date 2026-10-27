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
    case 'calling': return '正在呼叫…'
    case 'ringing': return '邀请你语音通话'
    case 'connecting': return '正在建立连接…'
    case 'active': return durationText.value
    default: return ''
  }
})

const avatarText = computed(() => (call.peerNickname || '?').slice(0, 1))
</script>

<template>
  <Teleport to="body">
    <!-- 通话结束后短暂的提示条（弹窗已关闭时显示） -->
    <Transition name="call-fade">
      <div v-if="!call.isBusy && call.errorMessage" class="voice-call-toast">
        {{ call.errorMessage }}
      </div>
    </Transition>

    <Transition name="call-fade">
      <div v-if="call.isBusy" class="voice-call-mask">
        <div class="voice-call-card" :class="{ 'is-active': call.state === 'active' }">
          <!-- 头像 -->
          <div class="voice-call-avatar" :class="{ 'is-speaking': call.state === 'active' && !call.muted }">
            {{ avatarText }}
          </div>

          <div class="voice-call-name">{{ call.peerNickname || '未知用户' }}</div>
          <div class="voice-call-status" :class="{ 'is-active': call.state === 'active' }">
            {{ statusText }}
          </div>

          <!-- 设备信息（通话中显示） -->
          <div v-if="call.state === 'active'" class="voice-call-devices">
            <span title="麦克风">{{ call.inputLabel || '默认麦克风' }}</span>
            <span class="dot">·</span>
            <span title="扬声器">{{ call.outputLabel || '系统默认输出' }}</span>
          </div>

          <div v-if="call.errorMessage" class="voice-call-error">{{ call.errorMessage }}</div>

          <!-- 操作区 -->
          <div class="voice-call-actions">
            <!-- 被叫：接听 / 拒接 -->
            <template v-if="call.state === 'ringing'">
              <button class="call-btn call-btn--decline" @click="call.declineCall()">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M23 1L1 23M17.5 10.5a11 11 0 00-11 0" stroke-linecap="round" />
                </svg>
                <span class="call-btn__label">拒接</span>
              </button>
              <button class="call-btn call-btn--accept" @click="call.acceptCall()">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z" />
                </svg>
                <span class="call-btn__label">接听</span>
              </button>
            </template>

            <!-- 呼叫中 / 连接中 / 通话中 -->
            <template v-else>
              <!-- 静音麦克风 -->
              <button
                v-if="call.state === 'active' || call.state === 'connecting'"
                class="call-btn call-btn--ghost"
                :class="{ 'is-on': call.muted }"
                :title="call.muted ? '取消静音' : '静音'"
                @click="call.toggleMute()"
              >
                <svg v-if="!call.muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
                  <path d="M19 10v2a7 7 0 01-14 0v-2M12 19v4M8 23h8" stroke-linecap="round" />
                </svg>
                <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M1 1l22 22" stroke-linecap="round" />
                  <path d="M9 9v3a3 3 0 005.12 2.12M15 9.34V4a3 3 0 00-5.94-.6" />
                  <path d="M17 16.95A7 7 0 015 12v-2m14 0v2a7 7 0 01-.11 1.23M12 19v4M8 23h8" stroke-linecap="round" />
                </svg>
                <span class="call-btn__label">{{ call.muted ? '已静音' : '静音' }}</span>
              </button>

              <!-- 扬声器 / 听筒 / 耳机 切换 -->
              <button
                v-if="call.state === 'active'"
                class="call-btn call-btn--ghost"
                :class="{ 'is-on': call.speakerMuted }"
                :title="call.speakerMuted ? '切回扬声器' : '切到听筒'"
                @click="call.toggleSpeaker()"
              >
                <svg v-if="!call.speakerMuted" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M11 5L6 9H2v6h4l5 4V5z" />
                  <path d="M19.07 4.93a10 10 0 010 14.14M15.54 8.46a5 5 0 010 7.07" stroke-linecap="round" />
                </svg>
                <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M11 5L6 9H2v6h4l5 4V5z" />
                  <path d="M23 9l-6 6M17 9l6 6" stroke-linecap="round" />
                </svg>
                <span class="call-btn__label">{{ call.speakerMuted ? '已切听筒' : '扬声器' }}</span>
              </button>

              <!-- 挂断 -->
              <button class="call-btn call-btn--hangup" @click="call.endCall()">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z" transform="rotate(135 12 12)" />
                </svg>
                <span class="call-btn__label">挂断</span>
              </button>
            </template>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped lang="scss">
.voice-call-mask {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.6);
  backdrop-filter: blur(8px);
}

.voice-call-toast {
  position: fixed;
  left: 50%;
  bottom: 84px;
  transform: translateX(-50%);
  z-index: 3001;
  padding: 10px 18px;
  border-radius: 10px;
  background: rgba(30, 30, 34, 0.94);
  color: rgba(255, 255, 255, 0.9);
  font-size: 13px;
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.35);
  pointer-events: none;
}

.voice-call-card {
  width: 320px;
  padding: 36px 28px 28px;
  border-radius: 24px;
  background: linear-gradient(180deg, rgba(38, 38, 44, 0.98), rgba(24, 24, 28, 0.98));
  box-shadow: 0 32px 80px rgba(0, 0, 0, 0.55);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  border: 1px solid rgba(255, 255, 255, 0.06);
}

.voice-call-avatar {
  width: 84px;
  height: 84px;
  border-radius: 50%;
  background: linear-gradient(135deg, #5b7cfa, #8f6bf5);
  color: #fff;
  font-size: 34px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 14px;
  position: relative;

  &.is-speaking::after {
    content: '';
    position: absolute;
    inset: -6px;
    border-radius: 50%;
    border: 2px solid rgba(91, 124, 250, 0.5);
    animation: pulse 1.8s ease-out infinite;
  }
}

@keyframes pulse {
  0% { transform: scale(1); opacity: 0.8; }
  100% { transform: scale(1.18); opacity: 0; }
}

.voice-call-name {
  font-size: 18px;
  font-weight: 600;
  color: #fff;
}

.voice-call-status {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.6);
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.3px;

  &.is-active {
    color: #4ade80;
    font-weight: 500;
  }
}

.voice-call-devices {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.32);
  margin-top: 2px;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  .dot {
    margin: 0 4px;
  }
}

.voice-call-error {
  font-size: 12px;
  color: #f87171;
  text-align: center;
  margin-top: 8px;
  padding: 6px 12px;
  background: rgba(248, 113, 113, 0.1);
  border-radius: 8px;
}

.voice-call-actions {
  display: flex;
  gap: 32px;
  margin-top: 30px;
  align-items: flex-start;
}

.call-btn {
  min-width: 64px;
  border: none;
  background: transparent;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 0;
  transition: transform 0.15s ease;

  &:active {
    transform: scale(0.94);
  }

  svg {
    width: 56px;
    height: 56px;
    padding: 16px;
    border-radius: 50%;
    box-sizing: border-box;
    color: #fff;
  }

  &__label {
    font-size: 11px;
    color: rgba(255, 255, 255, 0.7);
    white-space: nowrap;
  }

  &--decline svg {
    background: #ef4444;
  }

  &--accept svg {
    background: #22c55e;
  }

  &--hangup svg {
    background: #ef4444;
  }

  &--ghost svg {
    background: rgba(255, 255, 255, 0.12);
  }

  &--ghost.is-on svg {
    background: rgba(255, 255, 255, 0.85);
    color: #1a1a1e;
  }
}

.call-fade-enter-active,
.call-fade-leave-active {
  transition: opacity 0.22s ease;
}

.call-fade-enter-from,
.call-fade-leave-to {
  opacity: 0;
}

// 窄屏适配
@media (max-width: 480px) {
  .voice-call-card {
    width: calc(100vw - 48px);
    max-width: 320px;
  }

  .voice-call-actions {
    gap: 20px;
  }

  .call-btn svg {
    width: 52px;
    height: 52px;
    padding: 15px;
  }
}
</style>
