<template>
  <aside class="v2-sidebar">
    <!-- 手机端精雕大标题顶栏（桌面端不显示） -->
    <header class="v2-sidebar__head">
      <div class="v2-sidebar__brand">
        <h1>消息</h1>
        <span v-if="rooms.length > 0" class="v2-sidebar__count tabular">{{ rooms.length }}</span>
      </div>

      <div class="v2-m-head-right v2-only-mobile">
        <button
          type="button"
          class="v2-head-btn"
          :title="isDark ? '切换浅色模式' : '切换深色模式'"
          aria-label="切换深浅主题"
          @click="emit('toggle-theme')"
        >
          <svg v-if="isDark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="4.5" />
            <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
          </svg>
          <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z" />
          </svg>
        </button>

        <!-- 移动端「+」收纳菜单 -->
        <div ref="mobilePlusRef" class="v2-m-plus-wrap">
          <button
            type="button"
            class="v2-head-btn"
            :class="{ 'is-active': mobileMenuOpen }"
            aria-label="更多操作"
            @click.stop="mobileMenuOpen = !mobileMenuOpen"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>

          <Transition name="v2-menu-fade">
            <div v-if="mobileMenuOpen" class="v2-m-menu" role="menu" @click.stop>
              <button type="button" class="v2-m-menu__item" role="menuitem" @click="runMobileAction('create')">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">
                  <path d="M12 5v14M5 12h14" />
                </svg>
                <span>新建房间</span>
              </button>
              <button type="button" class="v2-m-menu__item" role="menuitem" @click="runMobileAction('join')">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3" />
                </svg>
                <span>加入房间</span>
              </button>
              <div class="v2-m-menu__sep" />
              <button type="button" class="v2-m-menu__item" role="menuitem" @click="runMobileAction('refresh')">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M21 3v6h-6M3 21v-6h6" />
                  <path d="M3.5 11A8.5 8.5 0 0 1 18.7 6.3L21 9M20.5 13A8.5 8.5 0 0 1 5.3 17.7L3 15" />
                </svg>
                <span>刷新列表</span>
              </button>
            </div>
          </Transition>
        </div>
      </div>
    </header>

    <!-- 同一连续暖纸页面：内置搜索条 + 会话列表（手机端零色块断层） -->
    <div class="v2-sidebar__sheet">
      <div class="v2-sidebar__controls">
        <div class="v2-search-row">
        <label class="v2-sidebar__search" :class="{ 'is-filled': !!keyword || searchFocused }">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            v-model="keyword"
            type="text"
            placeholder="搜索对话"
            autocomplete="off"
            @focus="searchFocused = true"
            @blur="searchFocused = false"
          />
          <button v-if="keyword" type="button" class="v2-search-clear" aria-label="清除搜索" @click="keyword = ''">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </label>
        </div>

        <div v-if="hasBothTypes" class="v2-filter-seg v2-only-mobile" role="tablist" aria-label="房间分类">
          <button
            type="button"
            role="tab"
            :aria-selected="scope === 'all'"
            class="v2-filter-seg__btn"
            :class="{ 'is-active': scope === 'all' }"
            @click="scope = 'all'"
          >
            全部 <em class="tabular">{{ rooms.length }}</em>
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="scope === 'private'"
            class="v2-filter-seg__btn"
            :class="{ 'is-active': scope === 'private' }"
            @click="scope = 'private'"
          >
            私密 <em class="tabular">{{ allPrivateCount }}</em>
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="scope === 'public'"
            class="v2-filter-seg__btn"
            :class="{ 'is-active': scope === 'public' }"
            @click="scope = 'public'"
          >
            群聊 <em class="tabular">{{ allPublicCount }}</em>
          </button>
        </div>
      </div>

      <!-- 一体化连续对话列表 -->
      <div class="v2-sidebar__body">
        <div v-if="filteredRooms.length === 0" class="v2-sidebar__empty">
          <div class="v2-sidebar__empty-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
          </div>
          <p>{{ keyword ? '没有找到匹配的对话' : '还没有对话' }}</p>
          <span>{{ keyword ? '换个关键词试试' : '点右上角 + 新建或加入房间' }}</span>
        </div>

        <ul v-else class="v2-list">
          <li
            v-for="room in sortedRooms"
            :key="room.id"
            class="v2-room"
            :class="{
              'is-private-item': isPrivateRoom(room),
              'is-active': !meOpen && room.id === activeRoomId
            }"
            @contextmenu.prevent="confirmLeave(room)"
            @touchstart.passive="startLongPress(room)"
            @touchend="cancelLongPress"
            @touchmove="cancelLongPress"
            @touchcancel="cancelLongPress"
          >
            <button type="button" class="v2-room__main" @click="handleRoomTap(room)">
              <span class="v2-room__av" :class="avatarTone(room)">
                <span class="v2-room__av-char">{{ room.name?.charAt(0) || '房' }}</span>
                <span v-if="isPrivateRoom(room)" class="v2-room__priv-dot" aria-hidden="true" />
                <span v-else-if="room.onlineUsers > 0" class="v2-room__online-dot" aria-hidden="true" />
              </span>

              <span class="v2-room__info">
                <span class="v2-room__row">
                  <span class="v2-room__name" :title="room.name">
                    <span class="v2-room__name-text">{{ room.name }}</span>
                    <span v-if="KARAOKE_ENABLED && room.room_type === 'karaoke'" class="v2-room__tag">K歌</span>
                  </span>
                  <span class="v2-room__time tabular">{{ formatRoomTime(room) }}</span>
                </span>

                <span class="v2-room__row">
                  <span class="v2-room__sub">
                    <span class="v2-room__sub-text">{{ formatLastMessage(room) }}</span>
                  </span>
                  <span v-if="room.unreadCount" class="v2-room__badge tabular">
                    {{ room.unreadCount > 99 ? '99+' : room.unreadCount }}
                  </span>
                </span>
              </span>
            </button>

            <button
              type="button"
              class="v2-room__leave"
              :title="`退出 ${room.name}`"
              aria-label="退出房间"
              @click.stop="confirmLeave(room)"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
              </svg>
            </button>
          </li>
        </ul>
      </div>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { KARAOKE_ENABLED } from '@/config/features'
import type { AppTabKey } from '@/types/appShell'
import { v2Confirm } from '@/v2/composables/useV2Feedback'
import { parseMessageTime } from '@/utils/messageTimeline'

const props = withDefaults(
  defineProps<{
    rooms?: any[]
    activeRoomId?: number | string
    wsConnected?: boolean
    isDark?: boolean
    meOpen?: boolean
  }>(),
  {
    rooms: () => [],
    activeRoomId: undefined,
    wsConnected: false,
    isDark: false,
    meOpen: false
  }
)

const emit = defineEmits<{
  'select-room': [room: any]
  'leave-room': [room: any]
  'create-room': []
  'join-room': []
  refresh: []
  'toggle-theme': []
  'switch-tab': [tab: AppTabKey]
}>()

const keyword = ref('')
const searchFocused = ref(false)
const scope = ref<'all' | 'private' | 'public'>('all')
const mobileMenuOpen = ref(false)
const mobilePlusRef = ref<HTMLElement>()

const handleDocPointerDown = (e: Event) => {
  const target = e.target as Node | null
  if (!target) return
  if (mobilePlusRef.value?.contains(target)) return
  mobileMenuOpen.value = false
}

const handleMenuKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape') mobileMenuOpen.value = false
}

watch(mobileMenuOpen, open => {
  if (open) {
    document.addEventListener('pointerdown', handleDocPointerDown, true)
    window.addEventListener('keydown', handleMenuKeydown)
  } else {
    document.removeEventListener('pointerdown', handleDocPointerDown, true)
    window.removeEventListener('keydown', handleMenuKeydown)
  }
})

let longPressTimer: ReturnType<typeof setTimeout> | null = null
let longPressTriggered = false

const isPrivateRoom = (room: any) => !!(room.isPrivate || room.private === 1)
const allPrivateCount = computed(() => props.rooms.filter(isPrivateRoom).length)
const allPublicCount = computed(() => props.rooms.filter(r => !isPrivateRoom(r)).length)
const hasBothTypes = computed(() => allPrivateCount.value > 0 && allPublicCount.value > 0)

const filteredRooms = computed(() => {
  let list = props.rooms
  if (scope.value === 'private') list = list.filter(isPrivateRoom)
  else if (scope.value === 'public') list = list.filter(r => !isPrivateRoom(r))

  const q = keyword.value.trim().toLowerCase()
  if (!q) return list
  return list.filter(room => {
    const name = String(room.name || '').toLowerCase()
    const id = String(room.id || '').toLowerCase()
    const desc = String(room.description || '').toLowerCase()
    const last = String(room.lastMessage || '').toLowerCase()
    return name.includes(q) || id.includes(q) || desc.includes(q) || last.includes(q)
  })
})

// 私密房置顶，其余按最近消息时间自然排布
const sortedRooms = computed(() => {
  const priv = filteredRooms.value.filter(isPrivateRoom)
  const pub = filteredRooms.value.filter(r => !isPrivateRoom(r))
  return [...priv, ...pub]
})

const avatarTone = (room: any) => {
  if (isPrivateRoom(room)) return 'is-private'
  return Number(room.id) % 2 === 0 ? 'is-sage' : 'is-stone'
}

// 真实最近消息摘要（对照 app/model/Message.php 类型常量）
const formatLastMessage = (room: any) => {
  const type = Number(room.lastMessageType)
  if (type === 2) return '[图片]'
  if (type === 3) return '[文件]'
  if (type === 5) return '[视频]'
  if (type === 6) return '[音频]'

  const raw = typeof room.lastMessage === 'string' ? room.lastMessage.replace(/\s+/g, ' ').trim() : ''
  if (raw) return raw

  if (room.description && room.description !== room.name) return room.description
  return isPrivateRoom(room) ? '私密对话' : '暂无消息'
}

// 微信式智能时间戳（今天 HH:mm / 昨天 / 本周 / M月D日）
const formatRoomTime = (room: any) => {
  const ts = room.lastMessageTime || room.join_time
  if (!ts) return `#${room.id}`

  const date = parseMessageTime(ts)
  if (!date) return `#${room.id}`

  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startOfMsg = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  const diffDays = Math.round((startOfToday - startOfMsg) / 86400000)

  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')

  if (diffDays === 0) return `${hh}:${mm}`
  if (diffDays === 1) return '昨天'
  if (diffDays > 1 && diffDays < 7) {
    const weeks = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
    return weeks[date.getDay()]
  }
  if (date.getFullYear() === now.getFullYear()) {
    return `${date.getMonth() + 1}月${date.getDate()}日`
  }
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`
}

const runMobileAction = (action: 'create' | 'join' | 'refresh') => {
  mobileMenuOpen.value = false
  if (action === 'create') emit('create-room')
  else if (action === 'join') emit('join-room')
  else if (action === 'refresh') emit('refresh')
}

const confirmLeave = async (room: any) => {
  const ok = await v2Confirm({
    title: '退出房间',
    content: `确定要退出「${room.name}」吗？`,
    okText: '退出',
    cancelText: '取消',
    danger: true
  })
  if (ok) emit('leave-room', room)
}

const startLongPress = (room: any) => {
  cancelLongPress()
  longPressTriggered = false
  longPressTimer = setTimeout(() => {
    longPressTriggered = true
    void confirmLeave(room)
  }, 520)
}

const cancelLongPress = () => {
  if (longPressTimer) {
    clearTimeout(longPressTimer)
    longPressTimer = null
  }
}

const handleRoomTap = (room: any) => {
  if (longPressTriggered) {
    longPressTriggered = false
    return
  }
  emit('select-room', room)
}

onBeforeUnmount(() => {
  cancelLongPress()
  document.removeEventListener('pointerdown', handleDocPointerDown, true)
  window.removeEventListener('keydown', handleMenuKeydown)
})
</script>

<style scoped lang="scss">
// 桌面端一体化圆角容器内的左列会话栏（与右侧聊天区完全同底色，仅以 1px 极轻发丝线分隔）
.v2-sidebar {
  width: 264px;
  flex-shrink: 0;
  height: 100%;
  background: var(--v2-bg-sidebar);
  border-right: 1px solid var(--v2-line);
  display: flex;
  flex-direction: column;
  min-width: 0;
  user-select: none;
}

// 统一基准顶栏（桌面 60px，与右侧对话顶栏齐平）
.v2-sidebar__head {
  display: none;
  height: var(--v2-header-h);
  padding: 0 12px 0 18px;
  border-bottom: 1px solid var(--v2-line);
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-shrink: 0;
  position: relative;
}

.v2-sidebar__brand {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;

  h1 {
    font-size: 16.5px;
    font-weight: 600;
    letter-spacing: 0.01em;
    color: var(--v2-ink-1);
    line-height: 1.2;
  }
}

.v2-sidebar__count {
  font-size: 12px;
  font-weight: 400;
  color: var(--v2-ink-3);
  line-height: 1;
}

.v2-sidebar__actions {
  display: flex;
  align-items: center;
  gap: 3px;
  flex-shrink: 0;
}

.v2-head-btn {
  width: 30px;
  height: 30px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--v2-ink-2);
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease;

  svg {
    width: 16px;
    height: 16px;
  }

  &:hover,
  &.is-active {
    background: var(--v2-bg-hover);
    color: var(--v2-ink-1);
  }
}

// 严格置于按钮类之后，杜绝被 .v2-head-btn 的 display:grid 覆盖
.v2-sidebar .v2-only-mobile {
  display: none;
}

.v2-sidebar__sheet {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

// 紧凑搜索区（与右侧 60px 聊天顶栏高度齐平）
.v2-sidebar__controls {
  height: var(--v2-header-h);
  padding: 0 12px;
  border-bottom: 1px solid var(--v2-line);
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 8px;
  flex-shrink: 0;
}

.v2-search-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}

.v2-sidebar__search {
  flex: 1;
  min-width: 0;
  height: 34px;
  padding: 0 11px;
  border-radius: 9px;
  background: var(--v2-bg-pill);
  border: 1px solid transparent;
  display: flex;
  align-items: center;
  gap: 7px;
  color: var(--v2-ink-3);
  cursor: text;
  transition: background-color 140ms ease, border-color 140ms ease;

  &:focus-within {
    background: var(--v2-bg-surface);
    border-color: var(--v2-line-strong);
  }

  > svg {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
  }

  input {
    flex: 1;
    min-width: 0;
    border: none;
    background: transparent;
    color: var(--v2-ink-1);
    font-size: 13px;

    &::placeholder {
      color: var(--v2-ink-3);
    }
  }
}

.v2-search-clear {
  width: 20px;
  height: 20px;
  border: none;
  background: transparent;
  color: var(--v2-ink-3);
  display: grid;
  place-items: center;
  cursor: pointer;

  svg {
    width: 12px;
    height: 12px;
  }
}

.v2-filter-seg {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 3px;
  padding: 3px;
  border-radius: 9px;
  background: var(--v2-bg-pill);
}

.v2-filter-seg__btn {
  height: 25px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--v2-ink-2);
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease;

  em {
    font-style: normal;
    font-size: 10.5px;
    opacity: 0.72;
  }

  &.is-active {
    background: var(--v2-bg-surface);
    color: var(--v2-ink-1);
  }
}

// 对话列表主体
.v2-sidebar__body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 6px 8px 14px;

  &::-webkit-scrollbar {
    width: 4px;
  }

  &::-webkit-scrollbar-thumb {
    background: rgba(128, 120, 108, 0.18);
    border-radius: 999px;
  }
}

.v2-sidebar__empty {
  min-height: 220px;
  padding: 24px 20px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  color: var(--v2-ink-3);
  text-align: center;

  p {
    font-size: 14px;
    font-weight: 500;
    color: var(--v2-ink-2);
  }

  span {
    font-size: 12px;
  }
}

.v2-sidebar__empty-icon {
  width: 42px;
  height: 42px;
  border-radius: 12px;
  background: var(--v2-bg-pill);
  color: var(--v2-ink-3);
  display: grid;
  place-items: center;
  margin-bottom: 4px;

  svg {
    width: 19px;
    height: 19px;
  }
}

.v2-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.v2-room {
  position: relative;
  display: flex;
  align-items: center;
  border-radius: 12px;
  border: none;
  background: transparent;
  transition: background-color 140ms ease;

  &:hover {
    background: var(--v2-bg-hover);

    .v2-room__leave {
      visibility: visible;
      opacity: 1;
      pointer-events: auto;
    }

    .v2-room__time {
      visibility: hidden;
      opacity: 0;
    }
  }

  &.is-active {
    background: var(--v2-bg-active);
    box-shadow: none;

    .v2-room__name {
      font-weight: 600;
    }

    .v2-room__name {
      font-weight: 600;
    }
  }
}

.v2-room__main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 10px;
  border: none;
  border-radius: 12px;
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.v2-room__av {
  position: relative;
  width: 40px;
  height: 40px;
  border-radius: 11px;
  display: grid;
  place-items: center;
  font-family: var(--v2-font-serif);
  font-size: 16px;
  font-weight: 600;
  flex-shrink: 0;

  &.is-private {
    background: var(--v2-av-private-bg);
    color: var(--v2-av-private-ink);
  }

  &.is-sage {
    background: var(--v2-av-sage-bg);
    color: var(--v2-av-sage-ink);
  }

  &.is-stone {
    background: var(--v2-av-stone-bg);
    color: var(--v2-av-stone-ink);
  }
}

.v2-room__av-char {
  line-height: 1;
}

.v2-room__priv-dot,
.v2-room__online-dot {
  position: absolute;
  right: -2px;
  bottom: -2px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  border: 2px solid var(--v2-bg-canvas);
}

.v2-room__priv-dot {
  background: var(--v2-rose);
}

.v2-room__online-dot {
  background: var(--v2-sage);
}

.v2-room__info {
  flex: 1;
  min-width: 0;
  height: 44px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 4px;
}

.v2-room__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.v2-room__name {
  min-width: 0;
  font-size: 14px;
  font-weight: 500;
  line-height: 19px;
  color: var(--v2-ink-1);
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.v2-room__name-text {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.v2-room__tag {
  font-size: 10px;
  padding: 0 5px;
  height: 16px;
  line-height: 16px;
  border-radius: 5px;
  background: var(--v2-accent-soft);
  color: var(--v2-accent-ink);
  flex-shrink: 0;
}

.v2-room__time {
  font-size: 11px;
  color: var(--v2-ink-3);
  flex-shrink: 0;
  transition: opacity 120ms ease;
}

.v2-room__sub {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  line-height: 17px;
  color: var(--v2-ink-3);
}

.v2-room__id {
  flex-shrink: 0;
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--v2-bg-pill);
  color: var(--v2-ink-2);
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.01em;
}

.v2-room__sub-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.v2-room__badge {
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--v2-accent);
  color: var(--v2-ink-on-accent);
  font-size: 10.5px;
  font-weight: 600;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.v2-room__leave {
  position: absolute;
  right: 9px;
  top: 9px;
  width: 22px;
  height: 22px;
  border: none;
  border-radius: 7px;
  background: var(--v2-bg-elevated);
  color: var(--v2-ink-3);
  display: grid;
  place-items: center;
  cursor: pointer;
  visibility: hidden;
  opacity: 0;
  pointer-events: none;
  transition: opacity 130ms ease, background-color 130ms ease, color 130ms ease;

  svg {
    width: 12.5px;
    height: 12.5px;
  }

  &:hover {
    background: var(--v2-danger-soft);
    color: var(--v2-danger);
  }
}

// 移动端右上角「+」下拉菜单
.v2-m-plus-wrap {
  position: relative;
}

.v2-m-menu-mask {
  position: fixed;
  inset: 0;
  z-index: 45;
}

.v2-m-menu {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  width: 152px;
  padding: 5px;
  border-radius: 14px;
  background: color-mix(in srgb, var(--v2-bg-surface) 95%, transparent);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  border: 1px solid var(--v2-line-strong);
  box-shadow: var(--v2-shadow-popover);
  display: flex;
  flex-direction: column;
  gap: 2px;
  z-index: 50;
}

.v2-m-menu__item {
  height: 38px;
  padding: 0 11px;
  border: none;
  border-radius: 9px;
  background: transparent;
  color: var(--v2-ink-1);
  font-size: 13.5px;
  font-weight: 500;
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
  text-align: left;

  svg {
    width: 16px;
    height: 16px;
    color: var(--v2-ink-2);
    flex-shrink: 0;
  }

  &:active {
    background: var(--v2-bg-hover);
  }
}

.v2-m-menu__sep {
  height: 1px;
  background: var(--v2-line);
  margin: 3px 8px;
}

.v2-menu-fade-enter-active,
.v2-menu-fade-leave-active {
  transition: opacity 130ms ease, transform 140ms cubic-bezier(0.22, 1, 0.36, 1);
}

.v2-menu-fade-enter-from,
.v2-menu-fade-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.97);
}

.tabular {
  font-variant-numeric: tabular-nums;
}

// 移动端：纯净同底无色差极简排版（统一 #FFFFFF / #141414 纯净页面，告别灰底贴白块割裂感）
@media (max-width: 768px) {
  .v2-sidebar .v2-only-mobile {
    display: flex;
  }

  .v2-m-head-right {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .v2-sidebar {
    width: 100%;
    padding-top: 0;
    border-right: none;
    background: var(--v2-bg-canvas);
  }

  .v2-sidebar__head {
    display: flex;
    height: auto;
    padding: calc(14px + env(safe-area-inset-top, 0px)) 14px 6px 18px;
    background: var(--v2-bg-canvas);
    border-bottom: none;
    align-items: center;
    justify-content: space-between;
  }

  .v2-sidebar__brand {
    position: static;
    transform: none;
    display: inline-flex;
    align-items: baseline;
    gap: 6px;

    h1 {
      font-size: 22px;
      font-weight: 700;
      letter-spacing: -0.02em;
      line-height: 1.25;
      color: var(--v2-ink-1);
    }
  }

  .v2-sidebar__count {
    display: none;
  }

  .v2-head-btn {
    width: 34px;
    height: 34px;
    border-radius: 50%;
    background: transparent;
    border: none;
    color: var(--v2-ink-2);
    display: grid;
    place-items: center;
    transition: background-color 140ms ease, color 140ms ease, transform 140ms cubic-bezier(0.22, 1, 0.36, 1);

    svg {
      width: 19px;
      height: 19px;
    }

    &:active {
      transform: scale(0.9);
      background: var(--v2-bg-hover);
      color: var(--v2-ink-1);
    }
  }

  .v2-sidebar__sheet {
    background: transparent;
  }

  .v2-sidebar__controls {
    height: auto;
    justify-content: flex-start;
    padding: 6px 16px 8px;
    gap: 8px;
    border-bottom: none;
    background: transparent;
  }

  .v2-sidebar__search {
    height: 36px;
    padding: 0 12px;
    border-radius: 10px;
    background: var(--v2-bg-elevated);
    border: none;
    justify-content: flex-start;

    &:focus-within {
      background: var(--v2-bg-pill-hover);
    }

    > svg {
      width: 15px;
      height: 15px;
    }

    input {
      flex: 1;
      width: auto;
      font-size: 14px;
    }
  }

  // 轻盈极简文字筛选条（无灰盒、无厚胶囊色块）
  .v2-filter-seg {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 4px 2px 2px;
    border-radius: 0;
    background: transparent;
  }

  .v2-filter-seg__btn {
    position: relative;
    height: 26px;
    padding: 0 2px;
    border-radius: 0;
    border: none;
    background: transparent;
    color: var(--v2-ink-3);
    font-size: 13px;
    font-weight: 500;
    white-space: nowrap;
    gap: 4px;
    transition: color 160ms ease;

    em {
      font-style: normal;
      font-size: 11px;
      opacity: 0.7;
    }

    &.is-active {
      background: transparent;
      color: var(--v2-ink-1);
      font-weight: 600;

      &::after {
        content: '';
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        height: 2px;
        border-radius: 99px;
        background: var(--v2-accent);
      }
    }
  }

  // 无缝平铺纯净对话列表（零色差断层、零浮起白卡片）
  .v2-sidebar__body {
    padding: 4px 0 calc(96px + env(safe-area-inset-bottom, 0px));
    background: transparent;
  }

  .v2-list {
    gap: 0;
    border-radius: 0;
    background: transparent;
    border: none;
    overflow: visible;
  }

  .v2-room {
    border: none;
    border-radius: 0;
    background: transparent;

    &::after {
      content: '';
      position: absolute;
      left: 78px;
      right: 16px;
      bottom: 0;
      height: 1px;
      background: var(--v2-line);
      transform: scaleY(0.5);
      transform-origin: bottom;
    }

    &:last-child::after {
      display: none;
    }

    &:hover {
      background: transparent;

      .v2-room__time {
        visibility: visible;
        opacity: 1;
      }
    }

    &:active {
      background: var(--v2-bg-hover);
    }

    &.is-active {
      background: transparent;
      border-color: transparent;
      box-shadow: none;
    }
  }

  .v2-room__leave {
    display: none;
  }

  .v2-room__main {
    border-radius: 0;
    padding: 13px 16px;
    gap: 13px;
  }

  .v2-room__av {
    width: 48px;
    height: 48px;
    border-radius: 14px;
    font-size: 17.5px;
  }

  .v2-room__priv-dot,
  .v2-room__online-dot {
    width: 10px;
    height: 10px;
    border-color: var(--v2-bg-canvas);
  }

  .v2-room__info {
    height: 46px;
    gap: 4px;
  }

  .v2-room__name {
    font-size: 15.5px;
    font-weight: 500;
    line-height: 21px;
    letter-spacing: -0.01em;
  }

  .v2-room__time {
    font-size: 12px;
    color: var(--v2-ink-3);
  }

  .v2-room__sub {
    font-size: 13.5px;
    line-height: 19px;
    color: var(--v2-ink-3);
  }

}
</style>
