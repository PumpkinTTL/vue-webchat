<template>
  <div ref="messageContainer" class="v2-message-list">
    <!-- 加载中状态 -->
    <div v-if="loading" class="v2-msg-state">
      <svg class="v2-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
        <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
      </svg>
      <p>加载消息中…</p>
    </div>

    <!-- 空状态 -->
    <div v-else-if="messages.length === 0" class="v2-msg-state">
      <div class="v2-empty-tile">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      </div>
      <p class="v2-empty-title">{{ emptyText }}</p>
      <span class="v2-empty-hint">{{ emptyHint }}</span>
    </div>

    <!-- 消息列表 -->
    <div v-else class="v2-messages">
      <!-- 加载更多历史消息 -->
      <div v-if="hasMore" class="v2-load-more">
        <button type="button" class="v2-load-more__btn" :disabled="loadingMore" @click="emit('loadMore')">
          <svg v-if="loadingMore" class="v2-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
          </svg>
          <span>{{ loadingMore ? '正在加载历史消息…' : '加载更多历史消息' }}</span>
        </button>
      </div>

      <template v-for="item in groupedItems" :key="item.msg.animationKey || item.msg.id">
        <div v-if="item.dividerLabel" class="v2-time-divider">
          <span>{{ item.dividerLabel }}</span>
        </div>

        <V2MessageItem
          :message="item.msg"
          :group-pos="item.groupPos"
          :is-grouped="item.isGrouped"
          :upload-progress="uploadProgress?.[item.msg.id]"
          @reply="emit('reply', $event)"
          @burn="emit('burn', $event)"
          @edit="(id, content) => emit('edit', id, content)"
          @resend="emit('resend', $event)"
          @sync="emit('sync', $event)"
          @voice-call="emit('voiceCall', $event)"
          @scroll-to-message="handleScrollToMessage"
        />
      </template>
    </div>

    <!-- 回到底部按钮 -->
    <Transition name="v2-jump-pop">
      <button
        v-if="showScrollToBottom && !showBackToHistory"
        type="button"
        class="v2-float-jump"
        :class="{ 'has-reply': hasReply }"
        title="回到底部"
        aria-label="回到底部"
        @click="handleScrollToBottom"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
    </Transition>

    <!-- 回到历史位置按钮 -->
    <Transition name="v2-jump-pop">
      <div
        v-if="showBackToHistory"
        class="v2-history-jump"
        :class="{ 'has-reply': hasReply }"
      >
        <button type="button" class="v2-history-jump__go" @click="handleBackToHistory">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="m18 15-6-6-6 6" />
          </svg>
          <span>回到之前位置</span>
        </button>
        <button type="button" class="v2-history-jump__close" aria-label="关闭" @click.stop="clearHistoryPosition">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import V2MessageItem from './V2MessageItem.vue'
import { useReadStatus } from '@/composables/useReadStatus'
import type { ChatMessageItem as Message } from '@/store/chat'
import { buildMessageTimeline } from '@/utils/messageTimeline'
import { v2Toast } from '@/v2/composables/useV2Feedback'

interface Props {
  messages: Message[]
  roomId?: number
  loading?: boolean
  hasMore?: boolean
  loadingMore?: boolean
  emptyText?: string
  emptyHint?: string
  uploadProgress?: Record<string, number>
  hasReply?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  roomId: 0,
  loading: false,
  hasMore: false,
  loadingMore: false,
  emptyText: '还没有消息',
  emptyHint: '发第一条消息，开启此刻对话',
  hasReply: false
})

const emit = defineEmits<{
  loadMore: []
  reply: [message: Message]
  burn: [messageId: string | number]
  edit: [messageId: string | number, content: string]
  resend: [message: Message]
  sync: [{ src: string; name: string; position: number; playing: boolean; duration: number }]
  scrollChange: [isAtBottom: boolean]
  voiceCall: [{ userId: number; nickname: string; avatar?: string }]
}>()

const messageContainer = ref<HTMLElement>()
const showScrollToBottom = ref(false)
const historyMessageId = ref<string | number | null>(null)
const historyOffset = ref(0)
const showBackToHistory = ref(false)
const isAutoScrolling = ref(false)
let autoLoadRound = 0

const {
  initObserver,
  observeMessageElement,
  observeMessages,
  observeAllUnreadMessages,
  rescanVisibleMessages,
  cleanup
} = useReadStatus(
  () => Number(props.roomId) || 0
)

// 连续消息分组与时间分割统一由 messageTimeline 计算。
const groupedItems = computed(() => buildMessageTimeline(props.messages))

// ==================== 滚动、历史定位与高亮 ====================
const scrollToBottom = (smooth = true) => {
  if (!messageContainer.value) return
  messageContainer.value.scrollTo({
    top: messageContainer.value.scrollHeight,
    behavior: smooth ? 'smooth' : 'auto'
  })
}

const recordHistoryPosition = () => {
  if (!messageContainer.value || props.messages.length === 0) return
  const container = messageContainer.value
  const containerRect = container.getBoundingClientRect()
  for (let i = 0; i < props.messages.length; i++) {
    const msg = props.messages[i]
    if (msg.type === 'system') continue
    const el = container.querySelector(`[data-msg-id="${msg.id}"]`) as HTMLElement
    if (el) {
      const rect = el.getBoundingClientRect()
      if (rect.bottom > containerRect.top && rect.top < containerRect.bottom) {
        historyMessageId.value = msg.id
        historyOffset.value = rect.top - containerRect.top
        return
      }
    }
  }
}

const scrollToBottomWithHistory = (smooth = true) => {
  recordHistoryPosition()
  isAutoScrolling.value = true
  scrollToBottom(smooth)
  if (historyMessageId.value) showBackToHistory.value = true
  setTimeout(() => { isAutoScrolling.value = false }, 500)
}

const highlightTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>()

const highlightMessageElement = (el: HTMLElement, duration = 1500) => {
  const prev = highlightTimers.get(el)
  if (prev) clearTimeout(prev)
  el.classList.remove('v2-highlight-msg')
  // 强制回流确保连续多次点击同一条引用时每次都重新丝滑晃动
  void el.offsetWidth
  el.classList.add('v2-highlight-msg')
  const timer = setTimeout(() => {
    el.classList.remove('v2-highlight-msg')
    highlightTimers.delete(el)
  }, duration)
  highlightTimers.set(el, timer)
}

const handleBackToHistory = () => {
  if (!historyMessageId.value || !messageContainer.value) return
  const targetEl = messageContainer.value.querySelector(`[data-msg-id="${historyMessageId.value}"]`) as HTMLElement
  if (!targetEl) {
    clearHistoryPosition()
    return
  }
  const containerRect = messageContainer.value.getBoundingClientRect()
  const targetRect = targetEl.getBoundingClientRect()
  const scrollTop = messageContainer.value.scrollTop
  const targetOffsetTop = targetRect.top - containerRect.top + scrollTop
  const scrollTo = Math.max(0, targetOffsetTop - historyOffset.value)
  messageContainer.value.scrollTo({ top: scrollTo, behavior: 'smooth' })
  highlightMessageElement(targetEl)
  clearHistoryPosition()
}

const clearHistoryPosition = () => {
  historyMessageId.value = null
  historyOffset.value = 0
  showBackToHistory.value = false
}

const handleScrollToBottom = () => {
  if (showScrollToBottom.value) scrollToBottomWithHistory(true)
  else scrollToBottom(true)
}

const handleScroll = () => {
  if (!messageContainer.value) return
  const { scrollTop, scrollHeight, clientHeight } = messageContainer.value
  const distanceFromBottom = scrollHeight - scrollTop - clientHeight
  showScrollToBottom.value = distanceFromBottom > 220
  emit('scrollChange', distanceFromBottom < 100)

  if (showBackToHistory.value && historyMessageId.value && !isAutoScrolling.value) {
    const targetEl = messageContainer.value.querySelector(`[data-msg-id="${historyMessageId.value}"]`) as HTMLElement
    if (targetEl) {
      const containerRect = messageContainer.value.getBoundingClientRect()
      const targetRect = targetEl.getBoundingClientRect()
      if (targetRect.top >= containerRect.top && targetRect.bottom <= containerRect.bottom) {
        clearHistoryPosition()
      }
    }
  }
}

const handleScrollToMessage = (messageId: number) => {
  if (!messageContainer.value) return
  const attemptScroll = (attempt = 0): void => {
    if (!messageContainer.value) return
    const targetEl = messageContainer.value.querySelector(`[data-msg-id="${messageId}"]`) as HTMLElement
    if (!targetEl) {
      if (attempt < 10) {
        setTimeout(() => attemptScroll(attempt + 1), 50)
      } else if (props.hasMore && !props.loadingMore && autoLoadRound < 5) {
        autoLoadRound++
        emit('loadMore')
        setTimeout(() => attemptScroll(0), 400)
      } else {
        autoLoadRound = 0
        v2Toast.info('原消息不在当前视图中')
      }
      return
    }

    autoLoadRound = 0
    const containerRect = messageContainer.value.getBoundingClientRect()
    const targetRect = targetEl.getBoundingClientRect()
    const scrollTop = messageContainer.value.scrollTop
    const targetOffsetTop = targetRect.top - containerRect.top + scrollTop
    const centerOffset = (containerRect.height - targetRect.height) / 2
    const scrollTo = Math.max(0, targetOffsetTop - centerOffset)
    const scrollDuration = Math.min(500, Math.abs(scrollTo - scrollTop) * 0.5)
    messageContainer.value.scrollTo({ top: scrollTo, behavior: 'smooth' })

    setTimeout(() => {
      if (!targetEl) return
      highlightMessageElement(targetEl, 2000)
    }, scrollDuration + 100)
  }
  attemptScroll(0)
}

const scrollToMessage = (messageId: number) => handleScrollToMessage(messageId)
const observeNewMessage = (messageId: number) => {
  if (messageContainer.value) observeMessageElement(messageId, messageContainer.value)
}
const observeMessagesBatch = (messageIds: number[]) => {
  if (messageContainer.value) observeMessages(messageIds, messageContainer.value)
}

const handleVisibilityChange = () => {
  if (document.visibilityState === 'visible' && messageContainer.value) {
    nextTick(() => rescanVisibleMessages(messageContainer.value!))
  }
}

onMounted(() => {
  if (!messageContainer.value) return
  messageContainer.value.addEventListener('scroll', handleScroll, { passive: true })
  document.addEventListener('visibilitychange', handleVisibilityChange)
  window.addEventListener('pageshow', handleVisibilityChange)
  nextTick(() => {
    scrollToBottom(false)
    initObserver(messageContainer.value!)
    observeAllUnreadMessages(messageContainer.value!)
  })
})

onUnmounted(() => {
  messageContainer.value?.removeEventListener('scroll', handleScroll)
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  window.removeEventListener('pageshow', handleVisibilityChange)
  cleanup()
})

defineExpose({
  scrollToBottom,
  scrollToBottomWithHistory,
  scrollToMessage,
  observeNewMessage,
  observeMessagesBatch,
  clearHistoryPosition
})
</script>

<style scoped lang="scss">
.v2-message-list {
  flex: 1;
  min-height: 0;
  height: 100%;
  overflow-y: auto;
  padding: 18px var(--v2-chat-px) 22px;
  position: relative;
  background: var(--v2-bg-chat);

  &::-webkit-scrollbar {
    width: 5px;
  }
  &::-webkit-scrollbar-thumb {
    background: rgba(128, 120, 108, 0.22);
    border-radius: 999px;
  }
}

.v2-msg-state {
  height: 100%;
  min-height: 280px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: var(--v2-ink-3);
  text-align: center;

  > svg {
    width: 24px;
    height: 24px;
  }

  p {
    margin: 0;
    font-size: 13.5px;
  }
}

.v2-empty-tile {
  width: 48px;
  height: 48px;
  border-radius: 14px;
  background: var(--v2-bg-surface);
  border: 1px solid var(--v2-line);
  color: var(--v2-ink-2);
  display: grid;
  place-items: center;
  margin-bottom: 4px;

  svg {
    width: 22px;
    height: 22px;
  }
}

.v2-empty-title {
  color: var(--v2-ink-1);
  font-weight: 500;
}

.v2-empty-hint {
  font-size: 12.5px;
  color: var(--v2-ink-3);
}

.v2-messages {
  width: 100%;
  max-width: var(--v2-chat-max);
  margin: 0 auto;
  display: flex;
  flex-direction: column;
}

.v2-load-more {
  display: flex;
  justify-content: center;
  margin-bottom: 14px;
}

.v2-load-more__btn {
  height: 30px;
  padding: 0 14px;
  border-radius: 999px;
  border: 1px solid var(--v2-line);
  background: var(--v2-bg-surface);
  color: var(--v2-ink-2);
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  transition: border-color 140ms ease, color 140ms ease;

  svg {
    width: 13px;
    height: 13px;
  }

  &:hover:not(:disabled) {
    border-color: var(--v2-line-strong);
    color: var(--v2-ink-1);
  }

  &:disabled {
    opacity: 0.6;
    cursor: default;
  }
}

.v2-time-divider {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  margin: 16px 0 8px;
  color: var(--v2-ink-3);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.03em;

  &::before,
  &::after {
    content: "";
    width: 34px;
    height: 1px;
    background: var(--v2-line);
  }
}

.v2-float-jump {
  position: sticky;
  bottom: 12px;
  margin-left: auto;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 1px solid var(--v2-line-strong);
  background: color-mix(in srgb, var(--v2-bg-surface) 94%, transparent);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  box-shadow: var(--v2-shadow-dock);
  color: var(--v2-ink-1);
  display: grid;
  place-items: center;
  cursor: pointer;
  z-index: 10;
  transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease, transform 150ms cubic-bezier(0.22, 1.15, 0.36, 1);

  svg {
    width: 17px;
    height: 17px;
  }

  &:hover {
    background: var(--v2-accent);
    border-color: var(--v2-accent);
    color: var(--v2-ink-on-accent);
  }

  &:active {
    transform: scale(0.92);
  }
}

.v2-history-jump {
  position: sticky;
  bottom: 12px;
  margin-left: auto;
  width: fit-content;
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  border: 1px solid var(--v2-line-strong);
  background: color-mix(in srgb, var(--v2-bg-surface) 94%, transparent);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  box-shadow: var(--v2-shadow-dock);
  overflow: hidden;
  z-index: 10;
}

.v2-history-jump__go {
  height: 30px;
  padding: 0 9px 0 11px;
  border: none;
  background: transparent;
  color: var(--v2-ink-1);
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  transition: background-color 130ms ease;

  svg {
    width: 13.5px;
    height: 13.5px;
  }

  &:hover {
    background: var(--v2-bg-hover);
  }
}

.v2-history-jump__close {
  width: 28px;
  height: 30px;
  border: none;
  border-left: 1px solid var(--v2-line);
  background: transparent;
  color: var(--v2-ink-3);
  display: grid;
  place-items: center;
  cursor: pointer;

  svg {
    width: 11.5px;
    height: 11.5px;
  }

  &:hover {
    color: var(--v2-ink-1);
  }
}

.v2-jump-pop-enter-active,
.v2-jump-pop-leave-active {
  transition: opacity 160ms ease, transform 220ms cubic-bezier(0.22, 1.18, 0.36, 1);
}

.v2-jump-pop-enter-from,
.v2-jump-pop-leave-to {
  opacity: 0;
  transform: translate3d(0, 8px, 0) scale(0.92);
}

.v2-spin {
  animation: v2-rot 1s linear infinite;
}

@keyframes v2-rot {
  to { transform: rotate(360deg); }
}

.v2-fade-enter-active,
.v2-fade-leave-active {
  transition: opacity 150ms ease;
}

.v2-fade-enter-from,
.v2-fade-leave-to {
  opacity: 0;
}

@media (max-width: 768px) {
  .v2-message-list {
    padding: 12px 14px 16px;
  }
}
</style>
