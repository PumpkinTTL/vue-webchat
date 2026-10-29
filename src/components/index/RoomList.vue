<template>
  <div class="room-list">
    <div v-if="rooms.length === 0" class="empty-state">
      <svg class="empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
        <path d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      <p class="empty-text">暂无房间</p>
      <p class="empty-hint">创建或加入房间开始聊天</p>
    </div>

    <ul v-else class="room-items">
      <li
        v-for="room in rooms"
        :key="room.id"
        class="room-item"
        :class="{ 'room-active': room.id === activeRoomId }"
      >
        <button
          type="button"
          class="room-select"
          :aria-pressed="room.id === activeRoomId"
          @click="emit('selectRoom', room)"
        >
          <span class="room-icon" aria-hidden="true">{{ room.name?.charAt(0) || 'R' }}</span>
          <span class="room-content">
            <span class="room-header">
              <span class="room-name" :title="room.name">{{ room.name }}</span>
              <span v-if="KARAOKE_ENABLED && room.room_type === 'karaoke'" class="room-type-badge">K歌</span>
            </span>
            <span class="room-meta">
              <span class="room-id">ID {{ room.id }}</span>
              <span v-if="room.description && room.description !== room.name" class="room-desc" :title="room.description">
                {{ room.description }}
              </span>
            </span>
          </span>
          <span v-if="room.unreadCount" class="unread-badge" :aria-label="`${room.unreadCount} 条未读消息`">
            {{ room.unreadCount > 99 ? '99+' : room.unreadCount }}
          </span>
        </button>
        <button type="button" class="leave-room-btn" @click="handleLeaveRoom(room)" :aria-label="`退出房间 ${room.name}`" title="退出房间">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
            <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { Modal } from 'ant-design-vue'
import { KARAOKE_ENABLED } from '@/config/features'

interface Room {
  id: string | number
  name: string
  description?: string
  room_type?: 'chat' | 'karaoke'
  unreadCount?: number
}

defineProps<{
  rooms: Room[]
  activeRoomId?: string | number
}>()

const emit = defineEmits<{
  selectRoom: [room: Room]
  leaveRoom: [room: Room]
}>()

const handleLeaveRoom = (room: Room) => {
  Modal.confirm({
    title: '确认退出',
    content: `确定要退出房间"${room.name}"吗？`,
    okText: '退出',
    cancelText: '取消',
    okButtonProps: { danger: true },
    onOk: () => {
      emit('leaveRoom', room)
    }
  })
}
</script>

<style lang="scss" scoped>
// 变量已通过 vite.config.ts 全局导入

.room-list {
  padding: $spacing-sm 0;
}

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: $spacing-3xl $spacing-lg;
  text-align: center;
}

.empty-icon {
  width: $icon-empty;
  height: $icon-empty;
  color: $text-tertiary;
  margin-bottom: $spacing-lg;
}

.empty-text {
  font-family: $font-family-heading;
  font-size: $font-size-base;
  font-weight: $font-weight-semibold;
  color: $text-primary;
  margin: 0 0 $spacing-xs;
}

.empty-hint {
  font-size: $font-size-sm;
  color: $text-tertiary;
  margin: 0;
}

.room-items {
  list-style: none;
  margin: 0;
  padding: 0;
}

.room-item {
  display: flex;
  align-items: center;
  min-height: $list-row-height-dense;
  padding-right: $spacing-sm;
  transition: background-color $transition-fast;

  &:hover {
    background: $surface-hover;
  }

  &.room-active {
    background: $surface-selected;
  }
}

.room-select {
  flex: 1;
  min-width: 0;
  min-height: $list-row-height-dense;
  display: flex;
  align-items: center;
  gap: $spacing-sm + $spacing-xs;
  padding: $spacing-sm $spacing-sm $spacing-sm $spacing-md;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.room-icon {
  width: $avatar-size-sm;
  height: $avatar-size-sm;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: $bg-color-page;
  color: $text-secondary;
  border-radius: $border-radius-sm;
  font-family: $font-family-heading;
  font-size: $font-size-base;
  font-weight: $font-weight-semibold;
  text-transform: uppercase;
}

.room-content {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: $spacing-xs;
}

.room-header,
.room-meta {
  display: flex;
  align-items: center;
  gap: $spacing-xs;
  min-width: 0;
}

.room-type-badge {
  flex-shrink: 0;
  color: $text-secondary;
  font-size: $font-size-xs;
}

.room-name {
  flex: 1;
  min-width: 0;
  font-family: $font-family-heading;
  font-size: $font-size-base;
  font-weight: $font-weight-medium;
  color: $text-primary;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.room-meta {
  font-size: $font-size-xs;
  color: $text-tertiary;
}

.room-id {
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}

.room-desc {
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.unread-badge {
  min-width: $icon-control;
  height: $icon-control;
  padding: 0 $spacing-xs;
  display: flex;
  align-items: center;
  justify-content: center;
  background: $danger-color;
  color: #fff;
  border-radius: $border-radius-round;
  font-size: $font-size-xs;
  font-weight: $font-weight-semibold;
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
  white-space: nowrap;
  line-height: 1;
}

.leave-room-btn {
  width: $control-height-sm;
  height: $control-height-sm;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  background: transparent;
  color: $text-tertiary;
  border: none;
  border-radius: $border-radius-sm;
  cursor: pointer;
  transition: background-color $transition-fast, color $transition-fast;

  svg {
    width: $icon-inline;
    height: $icon-inline;
  }

  &:hover {
    background: $surface-hover;
    color: $danger-color;
  }
}

.room-select:focus-visible,
.leave-room-btn:focus-visible {
  outline: 2px solid $primary-color;
  outline-offset: -2px;
}

@media (max-width: 768px) {
  .leave-room-btn {
    width: $control-height-touch;
    height: $control-height-touch;
  }
}

.dark-mode .room-item {
  &:hover {
    background: $surface-hover-dark;
  }

  &.room-active {
    background: $surface-selected-dark;
  }
}

.dark-mode .room-icon {
  background: $bg-color-dark;
  color: $text-secondary-dark;
}

.dark-mode .empty-text,
.dark-mode .room-name {
  color: $text-primary-dark;
}

.dark-mode .room-type-badge {
  color: $text-secondary-dark;
}

.dark-mode .empty-icon,
.dark-mode .empty-hint,
.dark-mode .room-meta,
.dark-mode .leave-room-btn {
  color: $text-tertiary-dark;
}

.dark-mode .leave-room-btn:hover {
  background: $surface-hover-dark;
  color: $danger-color;
}

.dark-mode .room-select:focus-visible,
.dark-mode .leave-room-btn:focus-visible {
  outline-color: $primary-light;
}
</style>
