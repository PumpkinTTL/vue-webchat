<script setup lang="ts">
import { computed, ref } from 'vue'
import type { LrcLine } from '@/audio/lrc'

interface Props {
  lines: LrcLine[]
  currentIndex: number
  progress: number
  hasWordLevel?: boolean
  seekable?: boolean
  preview?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  hasWordLevel: false,
})

const emit = defineEmits<{ seek: [position: number] }>()
const container = ref<HTMLElement>()
const lineRefs = ref<HTMLElement[]>([])

/** 可见行窗口：当前行上下各两行 */
const visibleRange = computed(() => {
  const idx = props.currentIndex
  if (idx < 0) return { start: 0, end: Math.min(4, props.lines.length - 1) }
  return {
    start: Math.max(0, idx - 2),
    end: Math.min(props.lines.length - 1, idx + 2),
  }
})

/** 滚动偏移：把当前行居中 */
const scrollOffset = computed(() => {
  if (props.currentIndex < 0) return 0
  const el = lineRefs.value[props.currentIndex]
  if (!el || !container.value) return 0
  const containerH = container.value.clientHeight
  const offsetTop = el.offsetTop
  const lineH = el.offsetHeight
  return Math.max(0, offsetTop - containerH / 2 + lineH / 2)
})

function setLineRef(el: any, index: number) {
  if (el) lineRefs.value[index] = el as HTMLElement
}

/** 当前行的字符进度（用于 clip-path 扫描） */
const progressPercent = computed(() => {
  return Math.max(0, Math.min(100, props.progress * 100))
})

const isEmpty = computed(() => props.lines.length === 0)

</script>

<template>
  <div ref="container" class="karaoke-lyrics">
    <div v-if="isEmpty" class="karaoke-lyrics__empty">暂无歌词</div>

    <div
      v-else
      class="karaoke-lyrics__track"
      :class="{ 'is-preview': preview }"
      :style="{ transform: `translate3d(0, -${scrollOffset}px, 0)` }"
    >
      <div
        v-for="(line, i) in lines"
        :key="i"
        :ref="(el) => setLineRef(el, i)"
        class="karaoke-lyrics__line"
        :role="seekable ? 'button' : undefined"
        :tabindex="seekable && i >= visibleRange.start && i <= visibleRange.end ? 0 : undefined"
        :aria-label="seekable ? '跳到 ' + line.text : undefined"
        @click="seekable && emit('seek', line.start)"
        @keydown.enter.prevent="seekable && emit('seek', line.start)"
        @keydown.space.prevent="seekable && emit('seek', line.start)"
        :class="{
          'is-current': i === currentIndex,
          'is-past': i < currentIndex,
          'is-offscreen': i < visibleRange.start || i > visibleRange.end,
        }"
      >
        <!-- 当前行：双层叠加做渐进高亮 -->
        <template v-if="i === currentIndex">
          <span class="karaoke-lyrics__text karaoke-lyrics__text--base">{{ line.text }}</span>
          <span
            class="karaoke-lyrics__text karaoke-lyrics__text--sung"
            :style="{ clipPath: `inset(0 ${100 - progressPercent}% 0 0)` }"
          >{{ line.text }}</span>
        </template>
        <template v-else>
          <span class="karaoke-lyrics__text">{{ line.text }}</span>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
@import '@/styles/variables.scss';

.karaoke-lyrics {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  padding: $spacing-lg 0;
  mask-image: linear-gradient(
    to bottom,
    transparent 0%,
    #000 12%,
    #000 88%,
    transparent 100%
  );
}

.karaoke-lyrics__empty {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  color: $text-placeholder;
  font-size: $font-size-sm;
}

.karaoke-lyrics__track {
  transition: transform $transition-slow ease-out;
  will-change: transform;
  &.is-preview, &.is-preview .karaoke-lyrics__line { transition: none; }
}

.karaoke-lyrics__line {
  position: relative;
  padding: $spacing-sm $spacing-lg;
  font-size: $font-size-base;
  line-height: 1.7;
  color: $text-tertiary;
  opacity: 0.45;
  text-align: center;
  transition: opacity $transition-slow, font-size $transition-base;

  &[role="button"] { cursor: pointer; }
  &.is-offscreen {
    visibility: hidden;
  }

  &.is-current {
    font-size: $font-size-xl;
    font-weight: $font-weight-semibold;
    opacity: 1;
    padding: $spacing-md $spacing-lg;
  }

  &.is-past {
    opacity: 0.3;
  }
}

.karaoke-lyrics__text {
  display: inline;
  white-space: pre-wrap;
  word-break: break-word;
}

/* 当前行未唱部分 */
.karaoke-lyrics__text--base {
  color: $text-tertiary;
}

/* 已唱部分：绝对定位覆盖，clip-path 扫描 */
.karaoke-lyrics__text--sung {
  position: absolute;
  left: $spacing-lg;
  right: $spacing-lg;
  top: $spacing-md;
  color: var(--v2-accent-ink);
  pointer-events: none;
}

/* 深色 */
.dark-mode {
  .karaoke-lyrics__line {
    color: $text-tertiary-dark;
  }

  .karaoke-lyrics__text--base {
    color: $text-tertiary-dark;
  }

  .karaoke-lyrics__text--sung {
    color: var(--v2-accent-ink);
  }
}

/* 移动端 */
@media (max-width: 480px) {
  .karaoke-lyrics__line {
    font-size: $font-size-sm;
    padding: $spacing-xs $spacing-md;

    &.is-current {
      font-size: $font-size-lg;
      padding: $spacing-sm $spacing-md;
    }
  }

  .karaoke-lyrics__text--sung {
    left: $spacing-md;
    right: $spacing-md;
    top: $spacing-sm;
  }
}
</style>
