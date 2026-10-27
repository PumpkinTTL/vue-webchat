<script setup lang="ts">
import { computed, ref, watch, onUnmounted, onMounted } from 'vue'
import { useVoiceCallStore } from '@/store/voiceCall'

const call = useVoiceCallStore()

onMounted(() => {
  call.bindEvents()
})

/** 通话计时：连接建立后每秒刷新 */
const elapsed = ref(0)
let ticker: ReturnType<typeof setInterval> | null = null

watch(
  () => call.state,
  (s) => {
    if (s === 'active') {
      call.markActive()
      const base = call.startedAt || Date.now()
      elapsed.value = Math.floor((Date.now() - base) / 1000)
      if (ticker) clearInterval(ticker)
      ticker = setInterval(() => {
        elapsed.value = Math.floor((Date.now() - base) / 1000)
      }, 1000)
    } else {
      if (ticker) {
        clearInterval(ticker)
        ticker = null
      }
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
    case 'connecting': return '正在连接…'
    case 'active': return durationText.value
    default: return ''
  }
})
</script>

<template>
  <Teleport to="body">
    <Transition name="call-fade">
      <div v-if="call.isBusy" class="voice-call-mask">
        <div class="voice-call-card">
          <div class="voice-call-avatar">
            {{ (call.peerNickname || '?').slice(0, 1) }}
          </div>

          <div class="voice-call-name">{{ call.peerNickname || '未知用户' }}</div>
          <div class="voice-call-status" :class="{ 'is-active': call.state === 'active' }">
            {{ statusText }}
          </div>

          <div v-if="call.errorMessage" class="voice-call-error">{{ call.errorMessage }}</div>

          <div class="voice-call-actions">
            <!-- 被叫：接听 + 拒接 -->
            <template v-if="call.state === 'ringing'">
              <button class="call-btn call-btn--decline" @click="call.declineCall()">
                <span class="call-btn__icon">✕</span>
              </button>
              <button class="call-btn call-btn--accept" @click="call.acceptCall()">
                <span class="call-btn__icon">✓</span>
              </button>
            </template>

            <!-- 呼叫中 / 连接中 / 通话中：挂断 + 静音 -->
            <template v-else>
              <button class="call-btn call-btn--hangup" @click="call.endCall()">
                <span class="call-btn__icon">✕</span>
              </button>
              <button
                v-if="call.state === 'active'"
                class="call-btn call-btn--mute"
                :class="{ 'is-muted': call.muted }"
                @click="call.toggleMute()"
              >
                <span class="call-btn__icon">{{ call.muted ? '🔇' : '🎤' }}</span>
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
  background: rgba(0, 0, 0, 0.55);
  backdrop-filter: blur(6px);
}

.voice-call-card {
  width: 280px;
  padding: 32px 24px 24px;
  border-radius: 20px;
  background: rgba(28, 28, 32, 0.96);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.45);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.voice-call-avatar {
  width: 76px;
  height: 76px;
  border-radius: 50%;
  background: linear-gradient(135deg, #5b7cfa, #8f6bf5);
  color: #fff;
  font-size: 30px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 12px;
}

.voice-call-name {
  font-size: 17px;
  font-weight: 600;
  color: #fff;
}

.voice-call-status {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.62);
  font-variant-numeric: tabular-nums;

  &.is-active {
    color: #4ade80;
  }
}

.voice-call-error {
  font-size: 12px;
  color: #f87171;
  text-align: center;
  margin-top: 4px;
}

.voice-call-actions {
  display: flex;
  gap: 28px;
  margin-top: 24px;
}

.call-btn {
  width: 58px;
  height: 58px;
  border-radius: 50%;
  border: none;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform 0.15s ease, opacity 0.15s ease;

  &:active {
    transform: scale(0.94);
  }

  &__icon {
    font-size: 20px;
    line-height: 1;
  }

  &--decline,
  &--hangup {
    background: #ef4444;
  }

  &--accept {
    background: #22c55e;
  }

  &--mute {
    background: rgba(255, 255, 255, 0.14);

    &.is-muted {
      background: rgba(255, 255, 255, 0.3);
    }
  }
}

.call-fade-enter-active,
.call-fade-leave-active {
  transition: opacity 0.2s ease;
}

.call-fade-enter-from,
.call-fade-leave-to {
  opacity: 0;
}
</style>
