<template>
  <section class="me-panel">
    <header class="panel-head">
      <div class="panel-head__text">
        <h1>我的</h1>
        <p>账号、外观与连接状态</p>
      </div>
    </header>

    <div class="panel-body">
      <UserCard />

      <div class="me-card">
        <div class="me-row">
          <div class="me-row__text">
            <strong>外观</strong>
            <span>{{ isDark ? '深色模式' : '浅色模式' }}</span>
          </div>
          <button
            type="button"
            class="me-switch"
            :class="{ 'is-on': isDark }"
            role="switch"
            :aria-checked="isDark"
            aria-label="切换深色模式"
            @click="emit('toggle-theme')"
          >
            <span />
          </button>
        </div>

        <div class="me-row">
          <div class="me-row__text">
            <strong>连接</strong>
            <span>{{ wsConnected ? 'WebSocket 已连接' : 'HTTP 备用连接' }}</span>
          </div>
          <span class="me-status" :class="{ 'is-online': wsConnected }">
            <i />
            {{ wsConnected ? '在线' : '重连中' }}
          </span>
        </div>

        <div class="me-row">
          <div class="me-row__text">
            <strong>消息列表自动刷新</strong>
            <span>页面在前台时每 15 秒刷新一次</span>
          </div>
          <button
            type="button"
            class="me-switch"
            :class="{ 'is-on': autoRefresh }"
            role="switch"
            :aria-checked="autoRefresh"
            aria-label="切换消息列表自动刷新"
            @click="emit('toggle-auto-refresh')"
          >
            <span />
          </button>
        </div>

        <div v-if="adminAllowed" class="me-row">
          <div class="me-row__text">
            <strong>后台管理</strong>
            <span>聊天记录、用户、房间与令牌</span>
          </div>
          <router-link class="me-link" to="/admin" target="_blank" rel="noopener">打开后台</router-link>
        </div>

        <div class="me-row">
          <div class="me-row__text">
            <strong>V2 界面</strong>
            <span>温润纸感的新版聊天工作台</span>
          </div>
          <router-link class="me-link" to="/">切换到 V2</router-link>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import UserCard from '@/components/index/UserCard.vue'
import { adminApi } from '@/apis/admin'
import { useUserStore } from '@/store/user'

const userStore = useUserStore()
const adminAllowed = ref(false)
onMounted(async () => {
  if (!userStore.isAdmin) return
  try {
    await adminApi.session()
    adminAllowed.value = true
  } catch {
    adminAllowed.value = false
  }
})

withDefaults(
  defineProps<{
    wsConnected?: boolean
    isDark?: boolean
    autoRefresh?: boolean
  }>(),
  { wsConnected: false, isDark: false, autoRefresh: false }
)

const emit = defineEmits<{
  'toggle-theme': []
  'toggle-auto-refresh': []
}>()
</script>

<style scoped lang="scss">
@import '@/styles/variables.scss';

.me-panel {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: $bg-color;
}

.panel-head {
  flex-shrink: 0;
  padding: $spacing-md $spacing-md 12px;
  background: $bg-color-elevated;
  border-bottom: 1px solid $border-light;
}

.panel-head__text {
  h1 {
    margin: 0;
    font-family: $font-family-heading;
    font-size: $font-size-xl;
    font-weight: 600;
    color: $text-primary;
    line-height: 1.2;
  }

  p {
    margin: 4px 0 0;
    font-size: $font-size-xs;
    color: $text-tertiary;
  }
}

.panel-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: $spacing-lg $spacing-md;
}

.panel-body :deep(.user-card-wrapper) {
  width: min($app-content-max, 100%);
  margin: 0 auto;
  border: 1px solid $border-base;
  border-radius: $border-radius-lg;
  background: $bg-color-elevated;
  overflow: hidden;
}

.me-card {
  width: min($app-content-max, 100%);
  margin: $spacing-md auto 0;
  padding: 0 $spacing-md;
  border: 1px solid $border-base;
  border-radius: $border-radius-lg;
  background: $bg-color-elevated;
}

.me-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: $spacing-md;
  min-height: $list-row-height;
  padding: 10px 0;
  border-top: 1px solid $border-light;

  &:first-child {
    border-top: none;
  }
}

.me-row__text {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;

  strong {
    font-size: $font-size-base;
    font-weight: 500;
    color: $text-primary;
  }

  span {
    font-size: $font-size-xs;
    color: $text-tertiary;
  }
}

.me-switch {
  position: relative;
  width: $app-switch-width;
  height: $app-switch-height;
  flex-shrink: 0;
  border: none;
  border-radius: 999px;
  background: $border-base;
  cursor: pointer;
  transition: background-color $transition-fast;

  span {
    position: absolute;
    top: 3px;
    left: 3px;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: $bg-color-elevated;
    box-shadow: $box-shadow-sm;
    transition: transform $transition-fast;
  }

  &.is-on {
    background: $primary-color;

    span {
      transform: translateX(18px);
    }
  }

  &:focus-visible {
    outline: 2px solid $primary-color;
    outline-offset: 2px;
  }
}

.me-link {
  flex-shrink: 0;
  min-height: $control-height-md;
  display: inline-flex;
  align-items: center;
  padding: 0 $spacing-sm;
  border-radius: $border-radius-sm;
  color: $primary-color;
  font-size: $font-size-xs;
  text-decoration: none;

  &:hover {
    background: $surface-hover;
  }

  &:focus-visible {
    outline: 2px solid $primary-color;
    outline-offset: 2px;
  }
}

.dark-mode .me-link {
  color: $primary-light;

  &:hover {
    background: $surface-hover-dark;
  }
}

.me-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  font-size: $font-size-xs;
  color: $text-tertiary;

  i {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: $warning-color;
  }

  &.is-online {
    color: $success-color;

    i {
      background: $success-color;
    }
  }
}

.dark-mode .me-panel {
  background: $bg-color-dark;
}

.dark-mode .panel-head {
  background: $bg-color-elevated-dark;
  border-color: $border-light-dark;

  h1 {
    color: $text-primary-dark;
  }

  p {
    color: $text-tertiary-dark;
  }
}

.dark-mode .panel-body :deep(.user-card-wrapper) {
  border-color: $border-base-dark;
  background: $bg-color-elevated-dark;
}

.dark-mode .me-card {
  border-color: $border-base-dark;
  background: $bg-color-elevated-dark;
}

.dark-mode .me-row {
  border-color: $border-light-dark;
}

.dark-mode .me-row__text {
  strong {
    color: $text-primary-dark;
  }

  span {
    color: $text-tertiary-dark;
  }
}

.dark-mode .me-switch {
  background: $border-base-dark;

  span {
    background: $bg-color-page-dark;
  }

  &.is-on {
    background: $primary-color;
  }
}
</style>
