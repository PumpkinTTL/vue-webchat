<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  progress: number
  size?: number
  showLabel?: boolean
  onMedia?: boolean
}>(), {
  size: 72,
  showLabel: true,
  onMedia: false,
})

const RADIUS = 42
const CIRCUMFERENCE = 2 * Math.PI * RADIUS
const clamped = computed(() => Math.min(100, Math.max(0, props.progress)))
const dashOffset = computed(() => CIRCUMFERENCE * (1 - clamped.value / 100))
const rootStyle = computed(() => ({
  width: `${props.size}px`,
  height: `${props.size}px`,
  '--up-size': `${props.size}px`
}))
</script>

<template>
  <div
    class="upload-progress"
    :class="onMedia ? 'upload-progress--media' : 'upload-progress--inline'"
    :style="rootStyle"
    role="progressbar"
    :aria-valuenow="Math.round(clamped)"
    aria-valuemin="0"
    aria-valuemax="100"
    :aria-label="`上传进度 ${Math.round(clamped)}%`"
  >
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <circle class="upload-progress__track" cx="50" cy="50" :r="RADIUS" fill="none" stroke-width="6" />
      <circle
        class="upload-progress__bar"
        cx="50" cy="50" :r="RADIUS" fill="none" stroke-width="6" stroke-linecap="round"
        :stroke-dasharray="CIRCUMFERENCE"
        :stroke-dashoffset="dashOffset"
      />
    </svg>
    <span v-if="showLabel" class="upload-progress__label">{{ Math.round(clamped) }}%</span>
  </div>
</template>

<style scoped lang="scss">
.upload-progress {
  --up-track: #{$border-hairline};
  --up-bar: #{$primary-color};
  --up-label: #{$text-secondary};

  position: relative;
  display: inline-grid;
  place-items: center;
  flex-shrink: 0;
  line-height: 1;

  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    transform: rotate(-90deg);
  }

  &__track {
    stroke: var(--up-track);
  }

  &__bar {
    stroke: var(--up-bar);
    transition: stroke-dashoffset $transition-slow;
  }

  &__label {
    position: absolute;
    top: 50%;
    left: 50%;
    display: block;
    width: max-content;
    min-width: 0;
    max-width: none;
    transform: translate(-50%, -50%);
    color: var(--up-label);
    font-family: $font-family-body;
    font-size: 14px;
    font-size: calc(var(--up-size) * 0.22);
    font-weight: $font-weight-semibold;
    font-variant-numeric: tabular-nums;
    line-height: 1;
    white-space: nowrap;
    letter-spacing: -0.03em;
    text-align: center;
  }
}

// 媒体深色遮罩上的进度环：浅轨道 + 白字，亮/暗主题一致
.upload-progress--media {
  --up-track: #{rgba($text-primary-dark, 0.2)};
  --up-bar: #{$primary-light};
  --up-label: #{$text-primary-dark};
}

.dark-mode .upload-progress--inline {
  --up-track: #{$border-hairline-dark};
  --up-bar: #{$primary-light};
  --up-label: #{$text-secondary-dark};
}
</style>
