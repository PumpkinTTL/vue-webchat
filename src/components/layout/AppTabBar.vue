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
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  padding-bottom: env(safe-area-inset-bottom, 0px);
  border-top: 1px solid $border-base;
  background: $bg-color-elevated;
}

.app-tabbar__item {
  position: relative;
  min-height: $app-tabbar-height;
  padding: 6px 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  border: none;
  background: transparent;
  color: $text-tertiary;
  cursor: pointer;
  transition: color $transition-fast;

  &::before {
    content: '';
    position: absolute;
    top: 0;
    left: 50%;
    width: 24px;
    height: 3px;
    border-radius: 0 0 3px 3px;
    background: transparent;
    transform: translateX(-50%);
    transition: background-color $transition-fast;
  }

  svg {
    width: $icon-nav;
    height: $icon-nav;
  }

  &.is-active {
    color: $primary-color;

    &::before {
      background: $primary-color;
    }
  }

  &:focus-visible {
    outline: 2px solid $primary-color;
    outline-offset: -3px;
  }
}

.app-tabbar__label {
  font-size: $font-size-xs;
  font-weight: 500;
  line-height: 1;
}

.app-tabbar__badge {
  position: absolute;
  top: 3px;
  left: calc(50% + 7px);
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  background: $danger-color;
  color: #fff;
  font-size: $font-size-2xs;
  line-height: 16px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.dark-mode .app-tabbar {
  border-color: $border-base-dark;
  background: $bg-color-elevated-dark;
}

.dark-mode .app-tabbar__item {
  color: $text-tertiary-dark;

  &.is-active {
    color: $primary-light;

    &::before {
      background: $primary-light;
    }
  }
}
</style>
