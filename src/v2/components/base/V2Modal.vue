<template>
  <Teleport to="body">
    <Transition name="v2-modal-fade" :duration="{ enter: 240, leave: 220 }">
      <div
        v-if="open"
        class="v2-root v2-modal-mask"
        :class="{ 'is-confirm': layer === 'confirm' }"
        :data-v2-accent="accent"
        @click.self="handleClose"
      >
        <div
          class="v2-modal-box"
          :style="{ maxWidth: width }"
          role="dialog"
          aria-modal="true"
          :aria-label="title"
        >
          <span class="v2-modal-grabber" aria-hidden="true" />
          <header v-if="title || $slots.header" class="v2-modal-head">
            <slot name="header">
              <h3>{{ title }}</h3>
            </slot>
            <button type="button" class="v2-modal-close" aria-label="关闭" @click="handleClose">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </header>

          <div class="v2-modal-body" :class="{ 'no-pad': noPad }">
            <slot />
          </div>

          <footer v-if="$slots.footer" class="v2-modal-foot">
            <slot name="footer" />
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue'
import { useV2Accent } from '@/v2/composables/useV2Accent'

const props = withDefaults(
  defineProps<{
    open: boolean
    title?: string
    width?: string
    noPad?: boolean
    layer?: 'base' | 'confirm'
  }>(),
  {
    title: '',
    width: '440px',
    noPad: false,
    layer: 'base'
  }
)

const emit = defineEmits<{
  'update:open': [val: boolean]
  close: []
}>()

const { accent } = useV2Accent()

const handleClose = () => {
  emit('update:open', false)
  emit('close')
}

const onKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && props.open) handleClose()
}

watch(
  () => props.open,
  val => {
    if (val) window.addEventListener('keydown', onKeydown)
    else window.removeEventListener('keydown', onKeydown)
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<style scoped lang="scss">
.v2-modal-mask {
  position: fixed;
  inset: 0;
  z-index: 1050;
  background: rgba(20, 18, 15, 0.42);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px 16px;

  &.is-confirm {
    z-index: 1100;
  }
}

.v2-modal-box {
  width: 100%;
  max-height: calc(100vh - 40px);
  border-radius: 16px;
  background: var(--v2-bg-surface);
  border: 1px solid var(--v2-line-strong);
  color: var(--v2-ink-1);
  font-family: var(--v2-font-sans);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.v2-modal-head {
  height: 54px;
  padding: 0 12px 0 20px;
  border-bottom: 1px solid var(--v2-line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-shrink: 0;

  h3 {
    margin: 0;
    font-size: 15.5px;
    font-weight: 600;
    color: var(--v2-ink-1);
  }
}

.v2-modal-close {
  width: 32px;
  height: 32px;
  border: none;
  border-radius: 9px;
  background: transparent;
  color: var(--v2-ink-3);
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease;

  svg {
    width: 16px;
    height: 16px;
  }

  &:hover {
    background: var(--v2-bg-hover);
    color: var(--v2-ink-1);
  }
}

.v2-modal-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 18px 20px;

  &.no-pad {
    padding: 0;
  }

  &::-webkit-scrollbar {
    width: 5px;
  }
  &::-webkit-scrollbar-thumb {
    background: rgba(128, 120, 108, 0.22);
    border-radius: 999px;
  }
}

.v2-modal-foot {
  padding: 12px 20px 16px;
  border-top: 1px solid var(--v2-line);
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  flex-shrink: 0;
}

.v2-modal-grabber {
  display: none;
}

.v2-modal-fade-enter-active,
.v2-modal-fade-leave-active {
  transition: opacity 180ms ease;

  .v2-modal-box {
    transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
  }
}

.v2-modal-fade-enter-from,
.v2-modal-fade-leave-to {
  opacity: 0;

  .v2-modal-box {
    transform: translateY(10px) scale(0.985);
  }
}

// 手机端：原生底部柔和抽屉形态
@media (max-width: 768px) {
  .v2-modal-mask {
    align-items: flex-end;
    padding: 0;
  }

  .v2-modal-box {
    max-width: 100% !important;
    max-height: 88dvh;
    border-radius: 22px 22px 0 0;
    border-left: none;
    border-right: none;
    border-bottom: none;
  }

  .v2-modal-grabber {
    display: block;
    width: 36px;
    height: 4px;
    margin: 10px auto 2px;
    border-radius: 999px;
    background: var(--v2-line-strong);
    flex-shrink: 0;
  }

  .v2-modal-head {
    height: 48px;
    border-bottom: none;
  }

  .v2-modal-foot {
    padding: 12px 20px calc(16px + env(safe-area-inset-bottom, 0px));
  }

  .v2-modal-fade-enter-from .v2-modal-box,
  .v2-modal-fade-leave-to .v2-modal-box {
    transform: translateY(36px);
  }
}
</style>
