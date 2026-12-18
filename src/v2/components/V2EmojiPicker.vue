<template>
  <div ref="pickerRef" class="v2-emoji" @click.stop>
    <div class="v2-emoji__head">
      <div class="v2-emoji__tabs">
        <button
          v-for="cat in categories"
          :key="cat.id"
          type="button"
          class="v2-emoji__tab"
          :class="{ 'is-active': activeCategory === cat.id }"
          @click="activeCategory = cat.id"
        >
          {{ cat.name }}
        </button>
      </div>
      <button type="button" class="v2-emoji__close" aria-label="关闭表情面板" @click="emit('close')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </div>

    <div class="v2-emoji__grid">
      <button
        v-for="emoji in currentEmojis"
        :key="emoji"
        type="button"
        class="v2-emoji__item"
        @click="emit('select', emoji)"
      >
        {{ emoji }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { EMOJI_CATEGORIES } from '@/utils/emojiData'

const emit = defineEmits<{
  select: [emoji: string]
  close: []
}>()

const pickerRef = ref<HTMLElement>()
const categories = computed(() => EMOJI_CATEGORIES)
const activeCategory = ref(EMOJI_CATEGORIES[0].id)

const currentEmojis = computed(() => {
  const found = EMOJI_CATEGORIES.find(c => c.id === activeCategory.value)
  return found?.emojis || []
})

const handlePointerDownOutside = (event: Event) => {
  if (!pickerRef.value) return
  if (!pickerRef.value.contains(event.target as Node)) {
    emit('close')
  }
}

const handleKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape') emit('close')
}

onMounted(() => {
  document.addEventListener('pointerdown', handlePointerDownOutside)
  window.addEventListener('keydown', handleKeydown)
})

onUnmounted(() => {
  document.removeEventListener('pointerdown', handlePointerDownOutside)
  window.removeEventListener('keydown', handleKeydown)
})
</script>

<style scoped lang="scss">
.v2-emoji {
  width: 344px;
  max-width: calc(100vw - 24px);
  border-radius: 18px;
  background: color-mix(in srgb, var(--v2-bg-surface) 95%, transparent);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  border: 1px solid var(--v2-line-strong);
  box-shadow: var(--v2-shadow-popover);
  overflow: hidden;
  user-select: none;
}

.v2-emoji__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 8px 8px 8px 10px;
  border-bottom: 1px solid var(--v2-line);
}

.v2-emoji__tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  overflow-x: auto;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }
}

.v2-emoji__tab {
  height: 26px;
  padding: 0 9px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--v2-ink-2);
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 130ms ease, color 130ms ease;

  &:hover {
    background: var(--v2-bg-hover);
    color: var(--v2-ink-1);
  }

  &.is-active {
    background: var(--v2-accent-soft);
    color: var(--v2-accent-ink);
    font-weight: 500;
  }
}

.v2-emoji__close {
  width: 26px;
  height: 26px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--v2-ink-3);
  display: grid;
  place-items: center;
  flex-shrink: 0;
  cursor: pointer;

  svg {
    width: 14px;
    height: 14px;
  }

  &:hover {
    background: var(--v2-bg-hover);
    color: var(--v2-ink-1);
  }
}

.v2-emoji__grid {
  height: 216px;
  padding: 8px;
  overflow-y: auto;
  display: grid;
  grid-template-columns: repeat(8, 1fr);
  gap: 2px;

  &::-webkit-scrollbar {
    width: 4px;
  }
  &::-webkit-scrollbar-thumb {
    background: rgba(128, 120, 108, 0.22);
    border-radius: 999px;
  }
}

.v2-emoji__item {
  height: 36px;
  border: none;
  border-radius: 10px;
  background: transparent;
  font-size: 20px;
  line-height: 1;
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background-color 130ms ease, transform 160ms cubic-bezier(0.22, 1.25, 0.36, 1);

  &:hover {
    background: var(--v2-bg-hover);
    transform: scale(1.16);
  }

  &:active {
    transform: scale(0.88);
  }
}

@media (max-width: 768px) {
  .v2-emoji {
    width: 100%;
    max-width: none;
  }

  .v2-emoji__grid {
    grid-template-columns: repeat(7, 1fr);
  }
}
</style>
