<template>
  <div class="message-list" ref="messageContainer">
    <!-- 加载中状态 -->
    <div v-if="loading" class="loading-state animate__animated animate__fadeIn" style="--animate-duration: 0.4s">
      <div class="loading-spinner">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
          <path
            d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"
            stroke-width="2" stroke-linecap="round" />
        </svg>
      </div>
      <p>加载消息中...</p>
    </div>

    <!-- 空状态 -->
    <div v-else-if="messages.length === 0" class="empty-state animate__animated animate__fadeIn" style="--animate-duration: 0.5s">
      <div class="empty-icon animate__animated animate__bounceIn" style="--animate-duration: 0.6s; --animate-delay: 0.1s">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
          <path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" stroke-width="2" stroke-linecap="round"
            stroke-linejoin="round" />
        </svg>
      </div>
      <p class="empty-text animate__animated animate__fadeInUp" style="--animate-duration: 0.4s; --animate-delay: 0.2s">{{ emptyText }}</p>
      <p class="empty-hint animate__animated animate__fadeInUp" style="--animate-duration: 0.4s; --animate-delay: 0.25s">{{ emptyHint }}</p>
    </div>

    <!-- 消息列表 -->
    <div v-else class="messages">
      <!-- 加载更多按钮 -->
      <div v-if="hasMore" class="load-more">
        <button class="load-more-btn animate__animated animate__fadeIn" style="--animate-duration: 0.3s" :disabled="loadingMore" @click="handleLoadMore">
          <svg v-if="loadingMore" class="spin" viewBox="0 0 24 24" fill="none" stroke="currentColor">
            <path
              d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"
              stroke-width="2" stroke-linecap="round" />
          </svg>
          <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor">
            <path d="M1 4v6h6M23 20v-6h-6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
            <path d="M20.49 9A9 9 0 005.64 5.64L1 10m22 4l-4.64 4.36A9 9 0 013.51 15" stroke-width="2"
              stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          <span>{{ loadingMore ? '加载中...' : '加载更多历史消息' }}</span>
        </button>
      </div>

      <!-- 消息项 - 使用 animationKey 或 id 作为 key -->
      <template v-for="item in timelineItems" :key="item.msg.animationKey || item.msg.id">
        <div v-if="item.dividerLabel" class="message-time-divider">
          <span>{{ item.dividerLabel }}</span>
        </div>
        <MessageItem
          :message="item.msg"
          :upload-progress="uploadProgress?.[item.msg.id]"
          @reply="handleReply"
          @burn="handleBurn"
          @edit="handleEdit"
          @resend="handleResend"
          @sync="handleSync"
          @voice-call="handleVoiceCall"
          @scroll-to-message="handleScrollToMessage"
        />
      </template>
    </div>

    <!-- 回到底部按钮 -->
    <Transition name="fade-scale">
      <button v-if="showScrollToBottom && !showBackToHistory" class="scroll-to-bottom" :class="{ 'has-reply': hasReply }" @click="handleScrollToBottom">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
          <circle cx="12" cy="12" r="10" stroke-width="2"/>
          <path d="M8 12l4 4 4-4M12 8v8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
    </Transition>

    <!-- 回到历史位置按钮 -->
    <Transition name="fade-scale">
      <button v-if="showBackToHistory" class="back-to-history" :class="{ 'has-reply': hasReply }" @click="handleBackToHistory">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
          <circle cx="12" cy="12" r="10" stroke-width="2"/>
          <path d="M16 12l-4-4-4 4M12 16V8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <button class="close-icon" @click.stop="clearHistoryPosition">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
            <path d="M6 18L18 6M6 6l12 12" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
      </button>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted, nextTick } from 'vue'
import { message as antMessage } from 'ant-design-vue'
import MessageItem from './MessageItem.vue'
import { useReadStatus } from '@/composables/useReadStatus'
import type { ChatMessageItem as Message } from '@/store/chat'
import { buildMessageTimeline } from '@/utils/messageTimeline'

interface Props {
  messages: Message[]
  roomId?: number
  loading?: boolean
  hasMore?: boolean
  loadingMore?: boolean
  emptyText?: string
  emptyHint?: string
  uploadProgress?: Record<string, number>
  hasReply?: boolean // 是否有引用消息（用于调整按钮位置）
}

const props = withDefaults(defineProps<Props>(), {
  roomId: 0,
  loading: false,
  hasMore: false,
  loadingMore: false,
  emptyText: '还没有消息',
  emptyHint: '发送第一条消息开始对话',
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

// 历史位置相关
const historyMessageId = ref<string | number | null>(null)
const historyOffset = ref<number>(0) // 消息顶部相对于容器顶部的偏移
const showBackToHistory = ref(false)
const isAutoScrolling = ref(false)
let autoLoadRound = 0 // 引用跳转时自动加载历史的轮次计数

// 已读状态管理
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

const timelineItems = computed(() => buildMessageTimeline(props.messages))

const scrollToBottom = (smooth = true) => {
  if (!messageContainer.value) return
  messageContainer.value.scrollTo({
    top: messageContainer.value.scrollHeight,
    behavior: smooth ? 'smooth' : 'auto'
  })
}

// 记录当前可视区域的第一条消息ID和偏移量（用于历史位置）
const recordHistoryPosition = () => {
  if (!messageContainer.value || props.messages.length === 0) return
  
  const container = messageContainer.value
  const containerRect = container.getBoundingClientRect()
  
  // 找到当前可视区域顶部的第一条消息
  for (let i = 0; i < props.messages.length; i++) {
    const msg = props.messages[i]
    if (msg.type === 'system') continue // 跳过系统消息
    
    const el = container.querySelector(`[data-msg-id="${msg.id}"]`) as HTMLElement
    if (el) {
      const rect = el.getBoundingClientRect()
      // 如果消息在可视区域内（顶部或中间）
      if (rect.bottom > containerRect.top && rect.top < containerRect.bottom) {
        historyMessageId.value = msg.id
        // 记录消息顶部相对于容器顶部的偏移量
        historyOffset.value = rect.top - containerRect.top
        return
      }
    }
  }
}

// 滚动到底部并显示回到历史位置按钮
const scrollToBottomWithHistory = (smooth = true) => {
  // 先记录当前位置
  recordHistoryPosition()
  
  // 标记正在自动滚动，防止滚动事件误清除
  isAutoScrolling.value = true
  
  // 滚动到底部
  scrollToBottom(smooth)
  
  // 显示回到历史位置按钮
  if (historyMessageId.value) {
    showBackToHistory.value = true
  }
  
  // 延迟重置自动滚动标记
  setTimeout(() => {
    isAutoScrolling.value = false
  }, 500)
}

// 高亮指定消息元素（统一走 DOM，避免依赖未定义的 ref）
const highlightMessageElement = (el: HTMLElement, duration = 2000) => {
  el.classList.add('highlight-message')
  setTimeout(() => {
    el.classList.remove('highlight-message')
  }, duration)
}

// 回到历史位置
const handleBackToHistory = () => {
  if (!historyMessageId.value || !messageContainer.value) return
  
  const targetEl = messageContainer.value.querySelector(`[data-msg-id="${historyMessageId.value}"]`) as HTMLElement
  if (!targetEl) {
    // 消息不在DOM中了，清除历史位置
    clearHistoryPosition()
    return
  }
  
  // 计算滚动位置，还原之前的偏移量
  const containerRect = messageContainer.value.getBoundingClientRect()
  const targetRect = targetEl.getBoundingClientRect()
  const scrollTop = messageContainer.value.scrollTop
  const targetOffsetTop = targetRect.top - containerRect.top + scrollTop
  // 让消息回到之前的相对位置
  const scrollTo = Math.max(0, targetOffsetTop - historyOffset.value)
  
  messageContainer.value.scrollTo({
    top: scrollTo,
    behavior: 'smooth'
  })
  
  // 高亮目标消息（直接操作 DOM，避免依赖 ref）
  highlightMessageElement(targetEl)
  
  // 清除历史位置
  clearHistoryPosition()
}

// 清除历史位置
const clearHistoryPosition = () => {
  historyMessageId.value = null
  historyOffset.value = 0
  showBackToHistory.value = false
}

const handleScrollToBottom = () => {
  // 如果不在底部，记录历史位置后再滚动
  if (showScrollToBottom.value) {
    scrollToBottomWithHistory(true)
  } else {
    scrollToBottom(true)
  }
}

const handleScroll = () => {
  if (!messageContainer.value) return
  const { scrollTop, scrollHeight, clientHeight } = messageContainer.value
  const distanceFromBottom = scrollHeight - scrollTop - clientHeight
  showScrollToBottom.value = distanceFromBottom > 200
  
  // 通知父组件滚动位置变化
  const isAtBottom = distanceFromBottom < 100
  emit('scrollChange', isAtBottom)
  
  // 检查是否滚动回到历史位置附近，自动隐藏按钮
  // 只在非自动滚动时检测（用户手动滚动）
  if (showBackToHistory.value && historyMessageId.value && !isAutoScrolling.value) {
    const targetEl = messageContainer.value.querySelector(`[data-msg-id="${historyMessageId.value}"]`) as HTMLElement
    if (targetEl) {
      const containerRect = messageContainer.value.getBoundingClientRect()
      const targetRect = targetEl.getBoundingClientRect()
      // 如果历史消息在可视区域内，清除历史位置
      if (targetRect.top >= containerRect.top && targetRect.bottom <= containerRect.bottom) {
        clearHistoryPosition()
      }
    }
  }
}

const handleLoadMore = () => {
  emit('loadMore')
}

// 回复消息
const handleReply = (message: Message) => {
  emit('reply', message)
}

// 焚毁消息
const handleBurn = (messageId: string | number) => {
  emit('burn', messageId)
}

// 编辑消息
const handleEdit = (messageId: string | number, content: string) => {
  emit('edit', messageId, content)
}

// 重发失败消息
const handleResend = (message: Message) => {
  emit('resend', message)
}

// 一起听：音频播放器发起同步
const handleSync = (payload: { src: string; name: string; position: number; playing: boolean; duration: number }) => {
  emit('sync', payload)
}

// 语音通话
const handleVoiceCall = (payload: { userId: number; nickname: string; avatar?: string }) => {
  emit('voiceCall', payload)
}

// 滚动到指定消息 - 完全重构，不依赖ref
const handleScrollToMessage = (messageId: number) => {
  if (!messageContainer.value) return

  // 使用递归重试机制，确保DOM完全渲染；若目标消息尚未加载，则触发加载更多历史
  const attemptScroll = (attempt: number = 0): void => {
    if (!messageContainer.value) {
      return
    }

    // 直接通过DOM查找目标元素
    const targetEl = messageContainer.value.querySelector(`[data-msg-id="${messageId}"]`) as HTMLElement

    if (!targetEl) {
      if (attempt < 10) {
        // 最多重试10次，每次间隔50ms
        setTimeout(() => attemptScroll(attempt + 1), 50)
      } else {
        // 当前视图中没有：请求父组件加载更多历史后再试（最多再尝试 5 轮）
        if (props.hasMore && !props.loadingMore && autoLoadRound < 5) {
          autoLoadRound++
          emit('loadMore')
          setTimeout(() => attemptScroll(0), 400)
        } else {
          autoLoadRound = 0
          antMessage.info('原消息不在当前视图中')
        }
      }
      return
    }

    // 找到目标：重置自动加载轮次
    autoLoadRound = 0

    // 计算滚动位置，让目标消息居中
    const containerRect = messageContainer.value.getBoundingClientRect()
    const targetRect = targetEl.getBoundingClientRect()
    const scrollTop = messageContainer.value.scrollTop
    const targetOffsetTop = targetRect.top - containerRect.top + scrollTop
    const centerOffset = (containerRect.height - targetRect.height) / 2
    const scrollTo = Math.max(0, targetOffsetTop - centerOffset)

    // 计算滚动距离和时间
    const scrollDistance = Math.abs(scrollTo - scrollTop)
    const scrollDuration = Math.min(500, scrollDistance * 0.5)

    // 执行滚动
    messageContainer.value.scrollTo({
      top: scrollTo,
      behavior: 'smooth'
    })

    // 滚动完成后直接操作DOM添加高亮class，不依赖ref
    setTimeout(() => {
      if (!targetEl) return

      // 先移除入场动画 class，避免“晃动结束后又缩放”的叠加效果
      targetEl.classList.remove('msg-new')
      targetEl.classList.add('highlight-message')

      // 2秒后移除高亮
      setTimeout(() => {
        targetEl.classList.remove('highlight-message')
      }, 2000)
    }, scrollDuration + 100)
  }

  // 立即开始第一次尝试
  attemptScroll(0)
}

// 滚动到指定消息（供外部调用）
const scrollToMessage = (messageId: number) => {
  handleScrollToMessage(messageId)
}

// 观察新消息（供外部调用）
const observeNewMessage = (messageId: number) => {
  if (messageContainer.value) {
    observeMessageElement(messageId, messageContainer.value)
  }
}

// 批量观察消息（供外部调用）
const observeMessagesBatch = (messageIds: number[]) => {
  if (messageContainer.value) {
    observeMessages(messageIds, messageContainer.value)
  }
}

// 处理页面可见性变化（移动端挂起后返回）
const handleVisibilityChange = () => {
  if (document.visibilityState === 'visible' && messageContainer.value) {
    // 延迟执行，确保DOM已更新
    nextTick(() => {
      rescanVisibleMessages(messageContainer.value!)
    })
  }
}

onMounted(() => {
  if (messageContainer.value) {
    messageContainer.value.addEventListener('scroll', handleScroll, { passive: true })
    // 监听页面可见性变化
    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('pageshow', handleVisibilityChange)
    nextTick(() => {
      scrollToBottom(false)
      // 初始化已读检测
      initObserver(messageContainer.value!)
      observeAllUnreadMessages(messageContainer.value!)
    })
  }
})

onUnmounted(() => {
  if (messageContainer.value) {
    messageContainer.value.removeEventListener('scroll', handleScroll)
  }
  // 移除页面可见性监听
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  window.removeEventListener('pageshow', handleVisibilityChange)
  // 清理已读检测
  cleanup()
})

defineExpose({ scrollToBottom, scrollToBottomWithHistory, scrollToMessage, observeNewMessage, observeMessagesBatch, clearHistoryPosition })
</script>

<style lang="scss" scoped>
// 变量已通过 vite.config.ts 全局导入

// 消息列表容器 - 填满父容器并滚动
.message-list {
  width: 100%;
  height: 100%;
  overflow-x: hidden;
  overflow-y: auto;
  padding: $spacing-md $spacing-md ($spacing-md + $spacing-xs);
  background-color: $chat-canvas;
  -webkit-overflow-scrolling: touch;

  &::-webkit-scrollbar {
    width: 6px;
  }

  &::-webkit-scrollbar-track {
    background: transparent;
  }

  &::-webkit-scrollbar-thumb {
    background: rgba(100, 116, 139, 0.3);
    border-radius: 3px;
  }
}

.message-time-divider {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  margin: 14px 0 10px;
  color: $text-tertiary;
  font-size: $font-size-xs;
  font-variant-numeric: tabular-nums;

  &::before,
  &::after {
    content: '';
    width: 28px;
    height: 1px;
    background: $border-light;
  }
}

// 深色模式适配
.dark-mode .message-list {
  background-color: $chat-canvas-dark;

  &::-webkit-scrollbar-thumb {
    background: rgba(148, 163, 184, 0.4);
  }
}

.dark-mode .message-time-divider {
  color: $text-tertiary-dark;

  &::before,
  &::after {
    background: $border-base-dark;
  }
}

@media (max-width: 768px) {
  .message-list {
    padding: $spacing-sm ($spacing-sm + $spacing-xs) $spacing-md;
  }
}

.dark-mode .loading-state {
  color: $text-tertiary-dark;
}

.dark-mode .loading-spinner svg {
  color: $primary-color;
}

.dark-mode .empty-state {
  .empty-text {
    color: $text-primary-dark;
  }

  .empty-hint {
    color: $text-tertiary-dark;
  }
}

.dark-mode .load-more-btn {
  background: rgba($primary-color, 0.15);
  border-color: rgba($primary-color, 0.3);
}

// 加载状态
.loading-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  gap: 16px;
  color: $text-tertiary;

  p {
    margin: 0;
    font-size: 14px;
  }
}

.loading-spinner {
  width: 48px;
  height: 48px;

  svg {
    width: 100%;
    height: 100%;
    color: $primary-color;
    animation: spin 1s linear infinite;
  }
}

// 空状态
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  text-align: center;
  padding: 48px;
}

.empty-icon {
  width: 80px;
  height: 80px;
  background: rgba($primary-color, 0.1);
  border-radius: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 24px;

  svg {
    width: 40px;
    height: 40px;
    color: $primary-color;
  }
}

.empty-text {
  font-size: 18px;
  font-weight: 600;
  color: $text-primary;
  margin: 0 0 8px 0;
}

.empty-hint {
  font-size: 14px;
  color: $text-tertiary;
  margin: 0;
}

// 消息列表
.messages {
  display: flex;
  flex-direction: column;
}

// 加载更多
.load-more {
  display: flex;
  justify-content: center;
  padding: 16px 0;
  margin-bottom: 16px;
}

.load-more-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 16px;
  background: rgba($primary-color, 0.1);
  color: $primary-color;
  border: 1px solid rgba($primary-color, 0.2);
  border-radius: 8px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;

  svg {
    width: 16px;
    height: 16px;
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
}

// 回到底部按钮 - 半透明简洁设计
.scroll-to-bottom {
  position: fixed;
  bottom: 90px;
  right: 20px;
  width: 44px;
  height: 44px;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(255, 255, 255, 0.9);
  color: #2563EB;
  border: 1px solid rgba(37, 99, 235, 0.1);
  border-radius: 50%;
  cursor: pointer;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
  z-index: 100;
  transition: transform 0.2s ease, bottom 0.2s ease;
  backdrop-filter: blur(10px);

  svg {
    width: 22px;
    height: 22px;
    transition: transform 0.2s ease;
  }

  &:hover {
    transform: scale(1.05);

    svg {
      transform: translateY(2px);
    }
  }

  &:active {
    transform: scale(0.95);
  }

  &.has-reply {
    bottom: 130px;
  }
}

html.dark-mode .scroll-to-bottom {
  background: rgba(30, 41, 59, 0.9);
  color: #60A5FA;
  border-color: rgba(96, 165, 250, 0.2);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
}

// 回到历史位置按钮 - 无背景紫色图标
.back-to-history {
  position: fixed;
  bottom: 90px;
  right: 20px;
  width: 44px;
  height: 44px;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(255, 255, 255, 0.9);
  color: #8B5CF6;
  border: 1px solid rgba(139, 92, 246, 0.2);
  border-radius: 50%;
  cursor: pointer;
  box-shadow: 0 4px 12px rgba(139, 92, 246, 0.15);
  z-index: 100;
  transition: transform 0.2s ease, bottom 0.2s ease;
  backdrop-filter: blur(10px);

  svg {
    width: 22px;
    height: 22px;
    transition: transform 0.2s ease;
  }

  &:hover {
    transform: scale(1.05);

    svg {
      transform: translateY(-2px);
    }

    .close-icon {
      opacity: 1;
      transform: scale(1);
    }
  }

  &:active {
    transform: scale(0.95);
  }

  &.has-reply {
    bottom: 130px;
  }

  // 关闭图标 - 红色背景白色X
  .close-icon {
    position: absolute;
    top: -2px;
    right: -2px;
    width: 18px;
    height: 18px;
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: #EF4444;
    color: white;
    border: 2px solid white;
    border-radius: 50%;
    opacity: 0;
    transform: scale(0.8);
    transition: opacity 0.2s ease, transform 0.2s ease, background-color 0.2s ease;

    svg {
      width: 10px;
      height: 10px;
      stroke-width: 2.5;
    }

    &:hover {
      background: #DC2626;
      transform: scale(1.1) rotate(90deg);
    }

    &:active {
      transform: scale(0.9);
    }
  }
}

html.dark-mode .back-to-history {
  background: rgba(30, 41, 59, 0.9);
  color: #A78BFA;
  border-color: rgba(167, 139, 250, 0.2);
  box-shadow: 0 4px 12px rgba(167, 139, 250, 0.15);

  .close-icon {
    background: #EF4444;
    color: white;
    border-color: rgba(30, 41, 59, 0.9);

    &:hover {
      background: #DC2626;
    }
  }
}

// 移动端 - X按钮始终显示
@media (max-width: 768px) {
  .back-to-history .close-icon {
    opacity: 1;
    transform: scale(1);
  }
}

// 过渡动画
.fade-scale-enter-active,
.fade-scale-leave-active {
  transition: opacity 0.3s cubic-bezier(0.4, 0, 0.2, 1), transform 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}

.fade-scale-enter-from {
  opacity: 0;
  transform: scale(0.8);
}

.fade-scale-leave-to {
  opacity: 0;
  transform: scale(0.9);
}

// 动画
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.spin {
  animation: spin 1s linear infinite;
}

.slide-up-enter-active,
.slide-up-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.slide-up-enter-from,
.slide-up-leave-to {
  opacity: 0;
  transform: translateY(20px);
}

// 移动端
@media (max-width: 768px) {
  .message-list {
    padding: 16px 14px 20px;
  }

  .scroll-to-bottom {
    bottom: 80px;
    right: 16px;
    width: 40px;
    height: 40px;

    svg {
      width: 20px;
      height: 20px;
    }

    &.has-reply {
      bottom: 120px;
    }
  }

  .back-to-history {
    bottom: 80px;
    right: 16px;
    width: 40px;
    height: 40px;

    svg {
      width: 20px;
      height: 20px;
    }

    &.has-reply {
      bottom: 120px;
    }

    .close-icon {
      width: 16px;
      height: 16px;

      svg {
        width: 9px;
        height: 9px;
      }
    }
  }
}
</style>
