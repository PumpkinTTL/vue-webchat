<template>
  <Teleport to="body">
    <!-- 全局轻提示 -->
    <div class="v2-root v2-toast-stack" :data-v2-accent="accent" aria-live="polite">
      <TransitionGroup name="v2-toast">
        <div v-for="t in toasts" :key="t.id" class="v2-toast" :class="`is-${t.type}`">
          <span class="v2-toast__dot" />
          <span>{{ t.text }}</span>
        </div>
      </TransitionGroup>
    </div>

    <!-- 原生温润确认弹窗 -->
    <V2Modal
      :open="confirmState.open"
      :title="confirmState.title"
      width="390px"
      layer="confirm"
      @close="resolveV2Confirm(false)"
    >
      <p class="v2-confirm-text">{{ confirmState.content }}</p>
      <template #footer>
        <button type="button" class="v2-btn v2-btn--ghost" @click="resolveV2Confirm(false)">
          {{ confirmState.cancelText }}
        </button>
        <button
          type="button"
          class="v2-btn"
          :class="confirmState.danger ? 'v2-btn--danger' : 'v2-btn--primary'"
          @click="resolveV2Confirm(true)"
        >
          {{ confirmState.okText }}
        </button>
      </template>
    </V2Modal>

    <!-- 原生图片灯箱预览 -->
    <Transition name="v2-lb-fade">
      <div
        v-if="lightboxSrc"
        class="v2-root v2-lightbox"
        :data-v2-accent="accent"
        @click.self="closeV2Lightbox"
      >
        <div class="v2-lightbox__bar">
          <a
            :href="lightboxSrc"
            target="_blank"
            rel="noopener noreferrer"
            download
            class="v2-lightbox__btn"
            title="原图打开 / 下载"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
          </a>
          <button type="button" class="v2-lightbox__btn" aria-label="关闭预览" @click="closeV2Lightbox">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        <img
          :src="lightboxSrc"
          alt="图片预览"
          class="v2-lightbox__img"
          :class="{ 'is-zoomed': zoomed }"
          @click="zoomed = !zoomed"
        />
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import V2Modal from './V2Modal.vue'
import { useV2Accent } from '@/v2/composables/useV2Accent'
import { closeV2Lightbox, resolveV2Confirm, useV2FeedbackState } from '@/v2/composables/useV2Feedback'

const { accent } = useV2Accent()
const { toasts, confirmState, lightboxSrc } = useV2FeedbackState()
const zoomed = ref(false)

const onKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && lightboxSrc.value) closeV2Lightbox()
}

watch(lightboxSrc, val => {
  zoomed.value = false
  if (val) window.addEventListener('keydown', onKeydown)
  else window.removeEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<style scoped lang="scss">
.v2-toast-stack {
  position: fixed;
  top: 16px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 1200;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  pointer-events: none;
}

.v2-toast {
  padding: 8px 16px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--v2-bg-surface) 94%, transparent);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border: 1px solid var(--v2-line-strong);
  box-shadow: var(--v2-shadow-popover);
  color: var(--v2-ink-1);
  font-family: var(--v2-font-sans);
  font-size: 13px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: min(360px, calc(100vw - 32px));
}

.v2-toast__dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--v2-accent);
  flex-shrink: 0;

  .is-success & { background: var(--v2-sage); }
  .is-warning & { background: var(--v2-ochre); }
  .is-error &   { background: var(--v2-danger); }
}

.v2-toast-enter-active,
.v2-toast-leave-active {
  transition: opacity 160ms ease, transform 240ms cubic-bezier(0.22, 1.18, 0.36, 1);
}
.v2-toast-enter-from,
.v2-toast-leave-to {
  opacity: 0;
  transform: translate3d(0, -8px, 0) scale(0.92);
}

@media (max-width: 768px) {
  // 手机端轻提示落于 54px 顶栏正下方，彻底避让房间名与通话按钮
  .v2-toast-stack {
    top: calc(62px + env(safe-area-inset-top, 0px));
  }
}

.v2-confirm-text {
  margin: 0;
  font-size: 14px;
  line-height: 1.65;
  color: var(--v2-ink-2);
}

.v2-lightbox {
  position: fixed;
  inset: 0;
  z-index: 1150;
  background: rgba(15, 14, 12, 0.88);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}

.v2-lightbox__bar {
  position: fixed;
  top: 16px;
  right: 16px;
  display: flex;
  gap: 8px;
  z-index: 2;
}

.v2-lightbox__btn {
  width: 38px;
  height: 38px;
  border: 1px solid rgba(250, 248, 244, 0.16);
  border-radius: 11px;
  background: rgba(24, 22, 19, 0.72);
  color: #FAF8F4;
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background-color 140ms ease;

  svg {
    width: 18px;
    height: 18px;
  }

  &:hover {
    background: rgba(45, 41, 36, 0.9);
  }
}

.v2-lightbox__img {
  max-width: 92vw;
  max-height: 88vh;
  border-radius: 10px;
  object-fit: contain;
  cursor: zoom-in;
  transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1);

  &.is-zoomed {
    transform: scale(1.65);
    cursor: zoom-out;
  }
}

.v2-lb-fade-enter-active,
.v2-lb-fade-leave-active {
  transition: opacity 160ms ease;
}
.v2-lb-fade-enter-from,
.v2-lb-fade-leave-to {
  opacity: 0;
}
</style>
