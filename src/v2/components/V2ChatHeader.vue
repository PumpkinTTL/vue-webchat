<template>
  <header class="v2-chat-header">
    <div class="v2-chat-header__left">
      <button
        v-if="showBack"
        type="button"
        class="v2-header-back"
        aria-label="返回消息列表"
        @click="emit('back')"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
          <path d="m15 18-6-6 6-6" />
        </svg>
      </button>

      <div class="v2-chat-header__meta">
        <div class="v2-chat-header__title-row">
          <button
            v-if="roomName"
            type="button"
            class="v2-chat-header__title-btn"
            :class="{ 'is-typing': typingUsers.length > 0, 'is-flow': isFlowTitle }"
            :style="flowStyle"
            :title="isPrivateRoom ? `${roomName} · 点击查看亲密关系` : `${roomName} · 点击查看亲密关系`"
            @click="emit('toggle-intimacy-panel')"
          >
            <h2 class="v2-chat-header__title">
              <span class="v2-title-desktop">{{ roomName }}</span>
              <span class="v2-title-mobile-stage">
                <Transition name="v2-title-swap" mode="out-in">
                  <span v-if="typingUsers.length > 0" key="typing" class="v2-title-typing-live">
                    <span class="v2-typing-dots" aria-hidden="true"><i /><i /><i /></span>
                    <span class="v2-typing-live-text">{{ typingText }}</span>
                  </span>
                  <span v-else key="room" class="v2-title-main">{{ roomName }}</span>
                </Transition>
              </span>
            </h2>
          </button>
          <h2 v-else class="v2-chat-header__title">选择一个房间开始聊天</h2>

          <span v-if="isLocked" class="v2-lock-tag" title="房间已锁定">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="4" y="11" width="16" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
          </span>

          <!-- 桌面端灵动输入胶囊：对方打字时丝滑弹性展开 -->
          <Transition name="v2-typing-pill-morph">
            <span v-if="typingUsers.length > 0" class="v2-typing-pill" role="status">
              <span class="v2-typing-dots" aria-hidden="true"><i /><i /><i /></span>
              <span class="v2-typing-pill__text">{{ typingText }}</span>
            </span>
          </Transition>
        </div>
      </div>
    </div>

    <div v-if="roomName" class="v2-chat-header__right">
      <button
        v-if="isPrivateRoom"
        type="button"
        class="v2-hbtn v2-intimacy-btn"
        :class="{ 'is-lit': isPrivateBadgeLit, 'is-burst': showFloatingHearts, 'is-active': intimacyOpen }"
        :style="intimacyInfo?.level_color ? { '--int-lv': intimacyInfo.level_color } : undefined"
        :title="intimacyInfo ? `亲密关系 · Lv.${intimacyInfo.current_level} ${intimacyInfo.level_name}` : '亲密关系'"
        aria-label="查看亲密度"
        @click="emit('toggle-intimacy-panel')"
      >
        <span v-if="isPrivateBadgeLit" class="v2-pulse-ring" aria-hidden="true" />
        <template v-if="showFloatingHearts">
          <span
            v-for="ring in 3"
            :key="`ring-${ring}-${heartsAnimationKey}`"
            class="v2-burst-ring"
            :class="`ring-${ring}`"
            aria-hidden="true"
          />
          <span
            v-for="spark in 8"
            :key="`spark-${spark}-${heartsAnimationKey}`"
            class="v2-burst-sparkle"
            :class="`spark-${spark}`"
            aria-hidden="true"
          />
          <span :key="`flash-${heartsAnimationKey}`" class="v2-burst-flash" aria-hidden="true" />
        </template>
        <svg v-if="isPrivateBadgeLit || intimacyOpen" class="v2-intimacy-heart" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 21s-7-4.5-9.3-8.6C.8 9.1 2.4 5 6.3 5c2.1 0 3.7 1.1 4.7 2.6C12 6.1 13.6 5 15.7 5c3.9 0 5.5 4.1 3.6 7.4C17 16.5 12 21 12 21z" />
        </svg>
        <svg v-else class="v2-intimacy-heart" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
        </svg>
      </button>

      <button type="button" class="v2-hbtn" title="语音通话" aria-label="发起语音通话" @click="emit('voice-call')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92z" />
        </svg>
      </button>

      <button
        v-if="showNotesEntry"
        type="button"
        class="v2-hbtn v2-hbtn--desktop"
        :class="{ 'is-active': notesOpen }"
        title="双人笔记"
        aria-label="打开双人笔记"
        @click="emit('toggle-notes')"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
          <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
          <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
        </svg>
      </button>

      <button
        type="button"
        class="v2-hbtn v2-hbtn--desktop"
        title="聊天记录"
        aria-label="查看聊天记录"
        @click="emit('open-history')"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      </button>

      <button
        type="button"
        class="v2-hbtn"
        :class="{ 'is-active': infoOpen }"
        title="房间信息"
        aria-label="查看房间信息"
        @click="emit('toggle-info')"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="4" width="18" height="16" rx="3" />
          <path d="M15 4v16" />
        </svg>
      </button>
    </div>
  </header>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { IntimacyInfo } from '@/types/intimacy'

interface Props {
  roomName?: string
  totalUsers?: number
  onlineUsers?: number
  wsConnected?: boolean
  isPrivateRoom?: boolean
  typingUsers?: Array<{ id: string | number; nickname: string }>
  isLocked?: boolean
  intimacyInfo?: IntimacyInfo | null
  showFloatingHearts?: boolean
  heartsAnimationKey?: number
  showBack?: boolean
  showNotesEntry?: boolean
  notesOpen?: boolean
  infoOpen?: boolean
  intimacyOpen?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  totalUsers: 0,
  onlineUsers: 0,
  wsConnected: false,
  isPrivateRoom: false,
  typingUsers: () => [],
  isLocked: false,
  intimacyInfo: null,
  showFloatingHearts: false,
  heartsAnimationKey: 0,
  showBack: false,
  showNotesEntry: false,
  notesOpen: false,
  infoOpen: false,
  intimacyOpen: false
})

const emit = defineEmits<{
  back: []
  'toggle-intimacy-panel': []
  'voice-call': []
  'toggle-notes': []
  'open-history': []
  'toggle-info': []
}>()

const typingText = computed(() => {
  const users = props.typingUsers
  if (users.length === 0) return ''
  if (users.length === 1) return `${users[0].nickname} 正在输入`
  return `${users[0].nickname} 等 ${users.length} 人正在输入`
})

const isPrivateBadgeLit = computed(() => {
  if (!props.isPrivateRoom || !props.intimacyInfo) return false
  return props.totalUsers === 2 && props.onlineUsers === 2
})

// 私密房双方同时在线：房间名按亲密等级流光（等级越高流速越快、色彩越浓）
const isFlowTitle = computed(() => isPrivateBadgeLit.value)

const flowStyle = computed(() => {
  if (!isFlowTitle.value || !props.intimacyInfo) return undefined
  const level = Math.max(1, Number(props.intimacyInfo.current_level) || 1)
  const color = props.intimacyInfo.level_color || '#B86B6B'
  const speed = Math.max(2.4, 6.4 - level * 0.4)
  const mix = Math.min(78, 46 + level * 3)
  return {
    '--flow-color': color,
    '--flow-light': `color-mix(in srgb, ${color} ${mix}%, #ffffff)`,
    '--flow-speed': `${speed}s`
  }
})

</script>

<style scoped lang="scss">
.v2-chat-header {
  height: var(--v2-header-h);
  padding: 0 16px 0 var(--v2-chat-px);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  background: var(--v2-bg-canvas);
  border-bottom: 1px solid var(--v2-line);
  flex-shrink: 0;
  position: relative;
  z-index: 20;
}

.v2-chat-header__left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
}

.v2-header-back {
  width: 34px;
  height: 34px;
  margin-left: -8px;
  border: none;
  border-radius: 10px;
  background: transparent;
  color: var(--v2-ink-1);
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;

  svg { width: 20px; height: 20px; }
  &:hover { background: var(--v2-bg-hover); }
}

.v2-chat-header__meta {
  display: flex;
  align-items: center;
  min-width: 0;
  height: 100%;
}

.v2-chat-header__title-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.v2-chat-header__title-btn {
  border: none;
  border-radius: 9px;
  background: transparent;
  padding: 4px 8px;
  margin-left: -8px;
  flex: 0 0 auto;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  transition: background-color 140ms ease;

  &:hover {
    background: var(--v2-bg-hover);
  }
}

.v2-chat-header__title {
  margin: 0;
  max-width: min(46vw, 460px);
  font-size: 16px;
  font-weight: 600;
  line-height: 22px;
  color: var(--v2-ink-1);
  letter-spacing: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.v2-title-desktop,
.v2-title-main {
  display: inline-block;
  max-width: 100%;
  vertical-align: top;
  overflow: hidden;
  text-overflow: ellipsis;
}

.v2-title-mobile-stage {
  display: none;
}

// 房间名流光（私密房双方在线 · 按亲密等级配色与流速）
.is-flow .v2-title-desktop,
.is-flow .v2-title-main {
  background-image: linear-gradient(
    100deg,
    var(--flow-color, var(--v2-rose)) 0%,
    var(--flow-light, #E8B8B8) 25%,
    var(--flow-color, var(--v2-rose)) 50%,
    var(--flow-light, #E8B8B8) 75%,
    var(--flow-color, var(--v2-rose)) 100%
  );
  background-size: 200% 100%;
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
  color: transparent;
  animation: v2-title-flow var(--flow-speed, 4s) linear infinite;
}

@keyframes v2-title-flow {
  from { background-position: 0% 0; }
  to { background-position: 200% 0; }
}

@media (prefers-reduced-motion: reduce) {
  .is-flow .v2-title-desktop,
  .is-flow .v2-title-main,
  .v2-typing-dots i { animation: none !important; }
}

// 灵动三点波浪动效
.v2-typing-dots {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 12px;
  flex-shrink: 0;

  i {
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: currentColor;
    animation: v2-dot-wave 1.15s cubic-bezier(0.45, 0.05, 0.55, 0.95) infinite;

    &:nth-child(2) { animation-delay: 140ms; }
    &:nth-child(3) { animation-delay: 280ms; }
  }
}

@keyframes v2-dot-wave {
  0%, 60%, 100% {
    transform: translate3d(0, 0, 0) scale(0.88);
    opacity: 0.42;
  }
  30% {
    transform: translate3d(0, -3.5px, 0) scale(1.1);
    opacity: 1;
  }
}

.v2-typing-pill {
  height: 24px;
  padding: 0 10px 0 8px;
  border-radius: 999px;
  background: var(--v2-accent-soft);
  color: var(--v2-accent-ink);
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: 220px;
}

.v2-typing-pill__text {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  background-image: linear-gradient(
    110deg,
    var(--v2-accent-ink) 0%,
    var(--v2-accent-ink) 34%,
    color-mix(in srgb, var(--v2-accent-ink) 28%, #ffffff) 50%,
    var(--v2-accent-ink) 66%,
    var(--v2-accent-ink) 100%
  );
  background-size: 240% 100%;
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  -webkit-text-fill-color: transparent;
  animation: v2-typing-shimmer 2.1s linear infinite;
}

@keyframes v2-typing-shimmer {
  0% { background-position: 120% 50%; }
  100% { background-position: -120% 50%; }
}

.v2-typing-pill-morph-enter-active,
.v2-typing-pill-morph-leave-active {
  transition: opacity 200ms ease, transform 280ms cubic-bezier(0.22, 1.18, 0.36, 1);
}

.v2-typing-pill-morph-enter-from,
.v2-typing-pill-morph-leave-to {
  opacity: 0;
  transform: translate3d(-8px, 0, 0) scale(0.9);
}

// 手机端标题 ↔ 正在输入丝滑纵向形变切换 + 细腻文字流光
.v2-title-typing-live {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  font-size: 14.5px;
  font-weight: 500;
  color: var(--v2-accent-ink);
}

.v2-typing-live-text {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  background-image: linear-gradient(
    110deg,
    var(--v2-accent-ink) 0%,
    var(--v2-accent-ink) 34%,
    color-mix(in srgb, var(--v2-accent-ink) 28%, #ffffff) 50%,
    var(--v2-accent-ink) 66%,
    var(--v2-accent-ink) 100%
  );
  background-size: 240% 100%;
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  -webkit-text-fill-color: transparent;
  animation: v2-typing-shimmer 2.1s linear infinite;
}

.v2-title-swap-enter-active,
.v2-title-swap-leave-active {
  transition: opacity 180ms ease, transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

.v2-title-swap-enter-from {
  opacity: 0;
  transform: translate3d(0, 7px, 0);
}

.v2-title-swap-leave-to {
  opacity: 0;
  transform: translate3d(0, -7px, 0);
}

.v2-lock-tag {
  color: var(--v2-ochre);
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;

  svg { width: 13px; height: 13px; }
}

.v2-intimacy-btn {
  position: relative;
  overflow: visible;

  .v2-intimacy-heart {
    position: relative;
    z-index: 2;
    width: 17.5px;
    height: 17.5px;
    transition: transform 160ms ease;
  }

  &.is-lit {
    color: var(--int-lv, var(--v2-rose));
  }

  &.is-burst {
    color: var(--int-lv, var(--v2-rose));

    .v2-intimacy-heart {
      transform: scale(1.14);
    }
  }

  &.is-active,
  &:hover {
    background: color-mix(in srgb, var(--int-lv, var(--v2-rose)) 12%, transparent);
    color: var(--int-lv, var(--v2-rose));
  }
}

.v2-pulse-ring {
  position: absolute;
  inset: -2px;
  border: 1.5px solid var(--int-lv, var(--v2-rose));
  border-radius: 50%;
  opacity: 0;
  pointer-events: none;
  animation: v2-pulse-ring 2.1s cubic-bezier(0.4, 0, 0.6, 1) infinite;
}

.v2-burst-ring {
  position: absolute;
  inset: 0;
  border: 1.5px solid var(--v2-rose);
  border-radius: 50%;
  opacity: 0;
  pointer-events: none;
  animation: v2-burst-ring 0.85s cubic-bezier(0.16, 1, 0.3, 1) forwards;

  &.ring-2 { animation-delay: 0.08s; }
  &.ring-3 { animation-delay: 0.16s; }
}

.v2-burst-sparkle {
  --spark-x: -42px;
  --spark-y: 0px;
  position: absolute;
  top: 50%;
  left: 50%;
  width: 4px;
  height: 4px;
  margin: -2px 0 0 -2px;
  border-radius: 50%;
  background: var(--v2-rose);
  box-shadow: 0 0 8px var(--v2-ochre);
  opacity: 0;
  pointer-events: none;
  animation: v2-burst-sparkle 0.8s cubic-bezier(0.16, 1, 0.3, 1) forwards;

  &::before,
  &::after {
    content: '';
    position: absolute;
    inset: -3px -1px;
    border-radius: 999px;
    background: inherit;
  }

  &::after { transform: rotate(90deg); }

  &.spark-1 { --spark-x: -42px; --spark-y: 0px; }
  &.spark-2 { --spark-x: -30px; --spark-y: -30px; }
  &.spark-3 { --spark-x: 0px; --spark-y: -42px; }
  &.spark-4 { --spark-x: 30px; --spark-y: -30px; }
  &.spark-5 { --spark-x: 42px; --spark-y: 0px; }
  &.spark-6 { --spark-x: 30px; --spark-y: 30px; }
  &.spark-7 { --spark-x: 0px; --spark-y: 42px; }
  &.spark-8 { --spark-x: -30px; --spark-y: 30px; }
}

.v2-burst-flash {
  position: absolute;
  inset: -8px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(255, 255, 255, 0.92) 0%, rgba(227, 155, 159, 0.35) 44%, transparent 72%);
  opacity: 0;
  pointer-events: none;
  animation: v2-burst-flash 0.6s ease-out forwards;
}

@keyframes v2-pulse-ring {
  0% { transform: scale(0.9); opacity: 0.55; }
  70%, 100% { transform: scale(1.55); opacity: 0; }
}

@keyframes v2-burst-ring {
  0% { transform: scale(0.72); opacity: 0.9; }
  100% { transform: scale(2.6); opacity: 0; }
}

@keyframes v2-burst-sparkle {
  0% {
    opacity: 0;
    transform: translate(0, 0) scale(0.2) rotate(0deg);
  }
  25% {
    opacity: 1;
    transform: translate(0, 0) scale(1.2) rotate(120deg);
  }
  100% {
    opacity: 0;
    transform: translate(var(--spark-x), var(--spark-y)) scale(0.25) rotate(330deg);
  }
}

@keyframes v2-burst-flash {
  0% { transform: scale(0.55); opacity: 0.85; }
  100% { transform: scale(1.35); opacity: 0; }
}

.v2-chat-header__right {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.v2-hbtn {
  width: 34px;
  height: 34px;
  border: none;
  border-radius: 10px;
  background: transparent;
  color: var(--v2-ink-2);
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease;

  svg { width: 18px; height: 18px; display: block; }
  &:hover { background: var(--v2-bg-hover); color: var(--v2-ink-1); }
  &.is-active { background: var(--v2-accent-soft); color: var(--v2-accent-ink); }
}

.tabular { font-variant-numeric: tabular-nums; }

@media (max-width: 768px) {
  .v2-chat-header {
    height: 54px;
    padding: 0 10px 0 8px;
    gap: 6px;
  }

  .v2-chat-header__left {
    gap: 2px;
  }

  .v2-header-back {
    width: 36px;
    height: 36px;
    margin-left: 0;
    border-radius: 50%;
  }

  .v2-hbtn--desktop {
    display: none;
  }

  // 手机端聊天顶栏：房间名紧跟返回键左对齐，留足显示空间
  .v2-chat-header__meta {
    flex: 1;
    min-width: 0;
    justify-content: flex-start;
  }

  .v2-chat-header__title-row {
    width: 100%;
    gap: 4px;
  }

  .v2-chat-header__title-btn {
    margin-left: 0;
    padding: 4px 6px 4px 2px;
    flex: 0 1 auto;
    min-width: 0;
    max-width: 100%;
  }

  .v2-title-desktop {
    display: none;
  }

  .v2-title-mobile-stage {
    display: inline-flex;
    align-items: center;
    max-width: 100%;
    overflow: hidden;
  }

  .v2-chat-header__title {
    max-width: 100%;
    font-size: 16.5px;
    display: flex;
    align-items: center;
  }

  .v2-typing-pill {
    display: none;
  }
}
</style>
