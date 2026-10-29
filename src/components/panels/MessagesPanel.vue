<template>
  <section class="messages-panel">
    <header class="panel-head">
      <div class="panel-head__text">
        <h1>消息</h1>
        <p>{{ rooms.length ? `${rooms.length} 个房间` : '还没有房间' }}</p>
      </div>
      <div class="panel-head__actions">
        <button type="button" class="panel-action" aria-label="刷新房间" title="刷新" @click="emit('refresh')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round">
            <path d="M21.5 2v6h-6M2.5 22v-6h6" />
            <path d="M2 11.5a10 10 0 0118.8-4.3M22 12.5a10 10 0 01-18.8 4.2" />
          </svg>
        </button>
        <button type="button" class="panel-action" aria-label="创建房间" title="创建房间" @click="emit('create-room')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
        <button type="button" class="panel-action panel-action--primary" aria-label="加入房间" title="加入房间" @click="emit('join-room')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round">
            <path d="M15 3h4a2 2 0 012 2v14a2 2 0 01-2 2h-4M10 17l5-5-5-5M15 12H3" />
          </svg>
        </button>
      </div>
    </header>

    <div class="panel-body">
      <RoomList
        :rooms="rooms"
        :active-room-id="activeRoomId"
        @select-room="emit('select-room', $event)"
        @leave-room="emit('leave-room', $event)"
      />
    </div>
  </section>
</template>

<script setup lang="ts">
import RoomList from '@/components/index/RoomList.vue'

withDefaults(
  defineProps<{
    rooms?: any[]
    activeRoomId?: number | string
  }>(),
  { rooms: () => [], activeRoomId: undefined }
)

const emit = defineEmits<{
  'select-room': [room: any]
  'leave-room': [room: any]
  'create-room': []
  'join-room': []
  refresh: []
}>()
</script>

<style scoped lang="scss">
@import '@/styles/variables.scss';

.messages-panel {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: $bg-color-elevated;
}

.panel-head {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: $spacing-sm;
  padding: $spacing-sm + $spacing-xs $spacing-md;
  border-bottom: 1px solid $border-hairline;
}

.panel-head__text {
  min-width: 0;

  h1 {
    margin: 0;
    font-family: $font-family-heading;
    font-size: $font-size-lg;
    font-weight: $font-weight-semibold;
    color: $text-primary;
    line-height: 1.25;
  }

  p {
    margin: $spacing-xs 0 0;
    font-size: $font-size-xs;
    font-variant-numeric: tabular-nums;
    color: $text-tertiary;
  }
}

.panel-head__actions {
  display: flex;
  align-items: center;
  gap: $spacing-xs;
  flex-shrink: 0;
}

.panel-action {
  width: $control-height-md;
  height: $control-height-md;
  display: grid;
  place-items: center;
  padding: 0;
  border: none;
  border-radius: $border-radius-sm;
  background: transparent;
  color: $text-secondary;
  cursor: pointer;
  transition: background-color $transition-fast;

  svg {
    width: $icon-control;
    height: $icon-control;
  }

  &:hover {
    background: $surface-hover;
  }

  &--primary {
    color: $primary-color;
  }

  &:focus-visible {
    outline: 2px solid $primary-color;
    outline-offset: 1px;
  }
}

.panel-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.dark-mode .messages-panel {
  background: $bg-color-elevated-dark;
}

.dark-mode .panel-head {
  border-color: $border-hairline-dark;

  h1 {
    color: $text-primary-dark;
  }

  p {
    color: $text-tertiary-dark;
  }
}

.dark-mode .panel-action {
  color: $text-secondary-dark;

  &:hover {
    background: $surface-hover-dark;
  }

  &--primary {
    color: $primary-light;
  }

  &:focus-visible {
    outline-color: $primary-light;
  }
}

@media (max-width: 768px) {
  .panel-action {
    width: $control-height-touch;
    height: $control-height-touch;
  }
}
</style>
