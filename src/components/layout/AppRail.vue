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

    <div class="app-rail__status" :class="{ 'is-online': wsConnected }" :title="wsConnected ? '已连接' : '连接中'">
      <span class="app-rail__dot" />
    </div>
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
  gap: 6px;
  padding: 12px 8px;
  border-right: 1px solid $border-base;
  background: $bg-color-elevated;
}

.app-rail__logo {
  width: 38px;
  height: 38px;
  margin-bottom: 10px;
  display: grid;
  place-items: center;
  border-radius: $border-radius-base;
  background: $primary-color;
  color: #fff;

  svg {
    width: $icon-nav;
    height: $icon-nav;
  }
}

.app-rail__item {
  position: relative;
  width: $app-rail-item-size;
  min-height: $app-rail-item-size;
  padding: 6px 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  border: none;
  border-radius: $border-radius-base;
  background: transparent;
  color: $text-tertiary;
  font-size: $font-size-xs;
  font-weight: 500;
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
    left: -8px;
    top: 50%;
    width: 3px;
    height: 22px;
    border-radius: 0 3px 3px 0;
    background: transparent;
    transform: translateY(-50%);
    transition: background-color $transition-fast;
  }

  &.is-active {
    background: rgba($primary-color, 0.08);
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
  top: 3px;
  right: 6px;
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

.app-rail__spacer {
  flex: 1;
}

.app-rail__status {
  width: 28px;
  height: 28px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: $bg-color-page;
}

.app-rail__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: $text-placeholder;

  .is-online & {
    background: $success-color;
  }
}

@media (max-width: 1023px) {
  .app-rail {
    width: $app-rail-width-compact;
    padding-left: 6px;
    padding-right: 6px;
  }

  .app-rail__item {
    width: $app-rail-item-size-compact;
  }
}

.dark-mode .app-rail {
  border-color: $border-base-dark;
  background: $bg-color-elevated-dark;
}

.dark-mode .app-rail__item {
  color: $text-tertiary-dark;

  &.is-active {
    background: rgba($primary-light, 0.12);
    color: $primary-light;

    &::before {
      background: $primary-light;
    }
  }
}

.dark-mode .app-rail__status {
  background: $bg-color-page-dark;
}
</style>
