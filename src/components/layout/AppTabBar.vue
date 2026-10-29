<template>
  <nav class="app-tabbar" role="tablist" aria-label="主导航">
    <button
      v-for="tab in APP_TABS"
      :key="tab.key"
      type="button"
      role="tab"
      class="app-tabbar__item"
      :class="{ 'is-active': active === tab.key }"
      :aria-selected="active === tab.key"
      @click="emit('change', tab.key)"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
        stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path v-for="(path, index) in tab.paths" :key="index" :d="path" />
      </svg>
      <span class="app-tabbar__label">{{ tab.label }}</span>
      <span v-if="tab.key === 'messages' && unread > 0" class="app-tabbar__badge" aria-hidden="true">
        {{ unread > 99 ? '99+' : unread }}
      </span>
    </button>
  </nav>
</template>

<script setup lang="ts">
import { APP_TABS } from '@/config/appTabs'
import type { AppTabKey } from '@/types/appShell'

withDefaults(
  defineProps<{
    active: AppTabKey
    unread?: number
  }>(),
  { unread: 0 }
)

const emit = defineEmits<{
  change: [tab: AppTabKey]
}>()
</script>

<style scoped lang="scss">
@import '@/styles/variables.scss';

.app-tabbar {
  flex-shrink: 0;
  display: flex;
  padding-bottom: env(safe-area-inset-bottom, 0px);
  border-top: 1px solid $border-hairline;
  background: $bg-color-elevated;
}

.app-tabbar__item {
  position: relative;
  flex: 1;
  min-height: $app-tabbar-height;
  padding: $spacing-sm 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: $spacing-xs;
  border: none;
  background: transparent;
  color: $text-tertiary;
  cursor: pointer;
  transition: color $transition-fast;

  svg {
    width: $icon-nav;
    height: $icon-nav;
  }

  &.is-active {
    color: $primary-color;
  }

  &:focus-visible {
    outline: 2px solid $primary-color;
    outline-offset: -3px;
  }
}

.app-tabbar__label {
  font-size: $font-size-xs;
  font-weight: $font-weight-medium;
  line-height: 1;
}

.app-tabbar__badge {
  position: absolute;
  top: $spacing-xs;
  left: calc(50% + $spacing-sm);
  min-width: $icon-inline;
  height: $icon-inline;
  padding: 0 $spacing-xs;
  border-radius: $border-radius-round;
  background: $danger-color;
  color: #fff;
  font-size: $font-size-2xs;
  line-height: $icon-inline;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.dark-mode .app-tabbar {
  border-color: $border-hairline-dark;
  background: $bg-color-elevated-dark;
}

.dark-mode .app-tabbar__item {
  color: $text-tertiary-dark;

  &.is-active {
    color: $primary-light;
  }

  &:focus-visible {
    outline-color: $primary-light;
  }
}
</style>
