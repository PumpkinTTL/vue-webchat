<template>
  <div class="v2-tabbar-wrap">
    <nav class="v2-tabbar" aria-label="底部导航">
      <!-- 丝滑弹性滑动胶囊指示器（GPU transform 平移） -->
      <span
        class="v2-tabbar__thumb"
        :class="{ 'is-second': active === 'me' }"
        aria-hidden="true"
      />

      <button
        type="button"
        class="v2-tabbar__item"
        :class="{ 'is-active': active === 'messages' }"
        :aria-current="active === 'messages' ? 'page' : undefined"
        @click="emit('change', 'messages')"
      >
        <span class="v2-tabbar__icon">
          <svg v-if="active === 'messages'" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 3C6.8 3 2.5 6.6 2.5 11.1c0 2.3 1.1 4.4 2.9 5.9-.2 1.3-.8 2.6-1.4 3.4-.2.3 0 .6.4.6 1.7-.2 3.3-.8 4.4-1.6 1 .3 2.1.5 3.2.5 5.2 0 9.5-3.6 9.5-8.1S17.2 3 12 3z" />
          </svg>
          <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
          </svg>
          <span v-if="unread > 0" class="v2-tabbar__badge">
            {{ unread > 99 ? '99+' : unread }}
          </span>
        </span>
        <span class="v2-tabbar__label">消息</span>
      </button>

      <button
        type="button"
        class="v2-tabbar__item"
        :class="{ 'is-active': active === 'me' }"
        :aria-current="active === 'me' ? 'page' : undefined"
        @click="emit('change', 'me')"
      >
        <span class="v2-tabbar__icon">
          <svg v-if="active === 'me'" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <circle cx="12" cy="8" r="4.2" />
            <path d="M4.2 19.6c0-3.5 3.5-5.6 7.8-5.6s7.8 2.1 7.8 5.6c0 .7-.5 1.4-1.3 1.4H5.5c-.8 0-1.3-.7-1.3-1.4z" />
          </svg>
          <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="8" r="4" />
            <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
          </svg>
        </span>
        <span class="v2-tabbar__label">我的</span>
      </button>
    </nav>
  </div>
</template>

<script setup lang="ts">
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
.v2-tabbar-wrap {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 30;
  padding: 8px 24px calc(14px + env(safe-area-inset-bottom, 0px));
  pointer-events: none;
  display: flex;
  justify-content: center;
}

.v2-tabbar {
  pointer-events: auto;
  position: relative;
  width: 100%;
  max-width: 268px;
  height: 54px;
  padding: 5px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--v2-bg-surface) 94%, transparent);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border: 1px solid var(--v2-line);
  box-shadow: var(--v2-shadow-dock);
  display: grid;
  grid-template-columns: 1fr 1fr;
  user-select: none;
}

// 丝滑滑动胶囊滑块
.v2-tabbar__thumb {
  position: absolute;
  top: 5px;
  left: 5px;
  width: calc(50% - 5px);
  height: calc(100% - 10px);
  border-radius: 999px;
  background: var(--v2-accent-soft);
  transform: translate3d(0, 0, 0);
  transition: transform 340ms cubic-bezier(0.22, 1.12, 0.36, 1);
  will-change: transform;
  pointer-events: none;

  &.is-second {
    transform: translate3d(100%, 0, 0);
  }
}

.v2-tabbar__item {
  position: relative;
  z-index: 1;
  height: 100%;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--v2-ink-2);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: color 220ms ease, transform 160ms cubic-bezier(0.22, 1, 0.36, 1);

  &:active {
    transform: scale(0.95);
  }

  &.is-active {
    color: var(--v2-accent-ink);

    .v2-tabbar__icon {
      transform: scale(1.06);
    }
  }
}

.v2-tabbar__icon {
  position: relative;
  width: 20px;
  height: 20px;
  display: grid;
  place-items: center;
  transition: transform 280ms cubic-bezier(0.22, 1.18, 0.36, 1);

  svg {
    width: 19px;
    height: 19px;
    display: block;
  }
}

.v2-tabbar__badge {
  position: absolute;
  top: -5px;
  right: -9px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--v2-rose);
  color: #FAF8F4;
  font-size: 10px;
  font-weight: 600;
  line-height: 16px;
  font-variant-numeric: tabular-nums;
  text-align: center;
}

.v2-tabbar__label {
  font-size: 13px;
  font-weight: 600;
  line-height: 16px;
}

@media (prefers-reduced-motion: reduce) {
  .v2-tabbar__thumb,
  .v2-tabbar__item,
  .v2-tabbar__icon {
    transition: none;
  }
}
</style>
