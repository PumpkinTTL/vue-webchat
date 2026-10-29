<template>
  <nav class="app-rail" aria-label="主导航">
    <div class="app-rail__logo" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
        stroke-linecap="round" stroke-linejoin="round">
        <path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" />
      </svg>
    </div>

    <button
      v-for="tab in APP_TABS"
      :key="tab.key"
      type="button"
      class="app-rail__item"
      :class="{ 'is-active': active === tab.key }"
      :aria-label="tab.label"
      :aria-current="active === tab.key ? 'page' : undefined"
      :title="tab.label"
      @click="emit('change', tab.key)"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
        stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path v-for="(path, index) in tab.paths" :key="index" :d="path" />
      </svg>
      <span>{{ tab.label }}</span>
      <span v-if="tab.key === 'messages' && unread > 0" class="app-rail__badge" aria-hidden="true">
        {{ unread > 99 ? '99+' : unread }}
      </span>
    </button>

    <div class="app-rail__spacer" />

    <span class="app-rail__status" :class="{ 'is-online': wsConnected }" role="img"
      :aria-label="wsConnected ? '已连接' : '连接中'" :title="wsConnected ? '已连接' : '连接中'" />
  </nav>
</template>

<script setup lang="ts">
import { APP_TABS } from '@/config/appTabs'
import type { AppTabKey } from '@/types/appShell'

withDefaults(
  defineProps<{
    active: AppTabKey
    unread?: number
    wsConnected?: boolean
  }>(),
  { unread: 0, wsConnected: false }
)

const emit = defineEmits<{
  change: [tab: AppTabKey]
}>()
</script>

<style scoped lang="scss">
@import '@/styles/variables.scss';

.app-rail {
  width: $app-rail-width;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: $spacing-xs;
  padding: $spacing-md $spacing-sm;
  border-right: 1px solid $border-hairline;
  background: $bg-color-elevated;
}

.app-rail__logo {
  width: $control-height-lg;
  height: $control-height-lg;
  margin-bottom: $spacing-sm;
  display: grid;
  place-items: center;
  color: $primary-color;

  svg {
    width: $icon-nav;
    height: $icon-nav;
  }
}

.app-rail__item {
  position: relative;
  width: $app-rail-item-size;
  min-height: $app-rail-item-size;
  padding: $spacing-sm 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: $spacing-xs;
  border: none;
  border-radius: $border-radius-base;
  background: transparent;
  color: $text-tertiary;
  font-size: $font-size-xs;
  font-weight: $font-weight-medium;
  line-height: 1;
  cursor: pointer;
  transition: color $transition-fast, background-color $transition-fast;

  svg {
    width: $icon-nav;
    height: $icon-nav;
  }

  &::before {
    content: '';
    position: absolute;
    left: -$spacing-sm;
    top: 50%;
    width: 3px;
    height: $icon-nav;
    border-radius: 0 $border-radius-sm $border-radius-sm 0;
    background: transparent;
    transform: translateY(-50%);
    transition: background-color $transition-fast;
  }

  &:hover {
    background: $surface-hover;
  }

  &.is-active {
    color: $primary-color;

    &::before {
      background: $primary-color;
    }
  }

  &:focus-visible {
    outline: 2px solid $primary-color;
    outline-offset: -2px;
  }
}

.app-rail__badge {
  position: absolute;
  top: $spacing-xs;
  right: $spacing-xs;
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

.app-rail__spacer {
  flex: 1;
}

.app-rail__status {
  width: $spacing-sm;
  height: $spacing-sm;
  margin: $spacing-sm;
  flex-shrink: 0;
  border-radius: $border-radius-round;
  background: $text-placeholder;

  &.is-online {
    background: $success-color;
  }
}

@media (max-width: 1023px) {
  .app-rail {
    width: $app-rail-width-compact;
    padding-left: $spacing-xs;
    padding-right: $spacing-xs;
  }

  .app-rail__item {
    width: $app-rail-item-size-compact;
  }
}

.dark-mode .app-rail {
  border-color: $border-hairline-dark;
  background: $bg-color-elevated-dark;
}

.dark-mode .app-rail__logo {
  color: $primary-light;
}

.dark-mode .app-rail__item {
  color: $text-tertiary-dark;

  &:hover {
    background: $surface-hover-dark;
  }

  &.is-active {
    color: $primary-light;

    &::before {
      background: $primary-light;
    }
  }

  &:focus-visible {
    outline-color: $primary-light;
  }
}

.dark-mode .app-rail__status:not(.is-online) {
  background: $text-placeholder-dark;
}
</style>
