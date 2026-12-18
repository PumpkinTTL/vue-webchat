<template>
  <span
    class="v2-av"
    :class="[`is-${tone}`]"
    :style="{ width: `${size}px`, height: `${size}px`, borderRadius: `${radius}px`, fontSize: `${Math.round(size * 0.39)}px` }"
  >
    <span class="v2-av__char" aria-hidden="true">{{ initial }}</span>
    <img
      v-if="showImage"
      :src="src"
      alt=""
      :class="{ 'is-loaded': loaded }"
      @load="loaded = true"
      @error="failed = true"
    />
  </span>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    src?: string
    name?: string
    size?: number
    radius?: number
    tone?: 'warm' | 'rose' | 'sage' | 'stone'
  }>(),
  {
    src: '',
    name: '用',
    size: 34,
    radius: 11,
    tone: 'warm'
  }
)

const failed = ref(false)
const loaded = ref(false)
watch(() => props.src, () => { failed.value = false; loaded.value = false })

const showImage = computed(() => !!props.src && !failed.value)
const initial = computed(() => (props.name || '用').trim().charAt(0).toUpperCase() || '用')
</script>

<style scoped lang="scss">
.v2-av {
  position: relative;
  display: inline-grid;
  place-items: center;
  flex-shrink: 0;
  overflow: hidden;
  font-weight: 600;
  line-height: 1;
  user-select: none;

  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
    opacity: 0;
    transition: opacity 160ms ease;

    &.is-loaded {
      opacity: 1;
    }
  }

  &.is-warm {
    background: var(--v2-av-warm-bg);
    color: var(--v2-av-warm-ink);
  }

  &.is-rose {
    background: var(--v2-av-private-bg);
    color: var(--v2-av-private-ink);
  }

  &.is-sage {
    background: var(--v2-av-sage-bg);
    color: var(--v2-av-sage-ink);
  }

  &.is-stone {
    background: var(--v2-av-stone-bg);
    color: var(--v2-av-stone-ink);
  }
}

.v2-av__char {
  display: block;
  line-height: 1;
}
</style>
