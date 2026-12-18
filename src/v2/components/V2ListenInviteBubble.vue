<template>
  <Transition name="v2-inv-fade">
    <div v-if="show" class="v2-listen-inv">
      <div class="v2-listen-inv__body">
        <span class="v2-listen-inv__dot" :class="{ 'is-wait': !invitation }" />
        <span class="v2-listen-inv__text">
          <template v-if="invitation">
            <strong>{{ invitation.fromNickname }}</strong> 邀请你一起听「{{ invitation.audioName }}」
          </template>
          <template v-else>
            正在等待对方接受一起听「{{ pendingName }}」…
          </template>
        </span>
      </div>

      <div class="v2-listen-inv__actions">
        <template v-if="invitation">
          <button type="button" class="v2-inv-btn v2-inv-btn--ghost" @click="listenStore.decline()">拒绝</button>
          <button type="button" class="v2-inv-btn v2-inv-btn--primary" @click="listenStore.accept()">一起听</button>
        </template>
        <button v-else type="button" class="v2-inv-btn v2-inv-btn--ghost" @click="listenStore.cancelPending()">取消</button>
      </div>
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useListenStore } from '@/store/listen'

const listenStore = useListenStore()
const invitation = computed(() => listenStore.invitation)
const pending = computed(() => listenStore.pending)
const show = computed(() => !!invitation.value || pending.value)
const pendingName = computed(() => listenStore.info?.audioName || '音频')
</script>

<style scoped lang="scss">
.v2-listen-inv {
  margin: 0 auto 8px;
  width: calc(100% - var(--v2-chat-px) * 2);
  max-width: var(--v2-chat-max);
  padding: 9px 12px;
  border-radius: 15px;
  background: var(--v2-bubble-other-bg);
  border: 1px solid var(--v2-bubble-other-border);
  box-shadow: var(--v2-bubble-shadow);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.v2-listen-inv__body {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.v2-listen-inv__dot {
  width: 7.5px;
  height: 7.5px;
  border-radius: 50%;
  background: var(--v2-sage);
  flex-shrink: 0;
  animation: v2-inv-pulse 1.8s ease-in-out infinite;

  &.is-wait {
    background: var(--v2-ochre);
  }
}

@keyframes v2-inv-pulse {
  0%, 100% { transform: scale(1); opacity: 0.75; }
  50% { transform: scale(1.28); opacity: 1; }
}

.v2-listen-inv__text {
  font-size: 13px;
  color: var(--v2-ink-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;

  strong {
    color: var(--v2-ink-1);
    font-weight: 600;
  }
}

.v2-listen-inv__actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.v2-inv-btn {
  height: 28px;
  padding: 0 12px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 130ms ease, transform 140ms cubic-bezier(0.22, 1.15, 0.36, 1);

  &:active {
    transform: scale(0.94);
  }

  &--ghost {
    border: 1px solid var(--v2-line-strong);
    background: transparent;
    color: var(--v2-ink-2);

    &:hover {
      background: var(--v2-bg-hover);
      color: var(--v2-ink-1);
    }
  }

  &--primary {
    border: none;
    background: var(--v2-accent);
    color: var(--v2-ink-on-accent);

    &:hover {
      background: var(--v2-accent-hover);
    }
  }
}

.v2-inv-fade-enter-active,
.v2-inv-fade-leave-active {
  transition: opacity 150ms ease, transform 150ms ease;
}
.v2-inv-fade-enter-from,
.v2-inv-fade-leave-to {
  opacity: 0;
  transform: translateY(4px);
}

@media (max-width: 768px) {
  .v2-listen-inv {
    width: calc(100% - 20px);
    margin: 0 auto 6px;
    flex-wrap: wrap;
  }
}
</style>
