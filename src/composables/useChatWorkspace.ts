import { ref, reactive, computed, nextTick, watch, onMounted, onUnmounted } from 'vue'
import { v2Confirm, v2Toast } from '@/v2/composables/useV2Feedback'
import { getUserRooms, createRoom, joinRoom, leaveRoom, getRoomUserCount, toggleRoomLock as toggleRoomLockApi, toggleRoomPrivate as toggleRoomPrivateApi, setRoomAvatar as setRoomAvatarApi, clearRoomMessages, restoreRoomMessages, getDeletedMessagesCount } from '@/apis/room'
import { getMessageList, getMissingMessageIds, getUnreadCount, sendTextMessage, sendImageMessage, sendVideoMessage, sendAudioMessage, sendFileMessage, editMessage, type MessageCursor, type MessageListResponse } from '@/apis/message'
import type { CreateRoomParams, JoinRoomParams } from '@/apis/room'
import type {
  ClearRoomMessageOptions,
  DeletedMessageStats,
  MessageManagerChange
} from '@/types/messageDeletion'
import { useChat } from '@/composables/useChat'
import { useDarkMode } from '@/composables/useDarkMode'
import { useUserStore } from '@/store/user'
import { useIntimacyStore } from '@/store/intimacy'
import { useListenStore } from '@/store/listen'
import { useVoiceCallStore } from '@/store/voiceCall'
import { useKaraokeStore } from '@/store/karaoke'
import { KARAOKE_ENABLED } from '@/config/features'
import { audioSessionType, requestMicStream, restoreAudioSession } from '@/utils/audioSession'
import { reportMicDiagnostic } from '@/utils/micDiagnostics'
import { parseMessageTime } from '@/utils/messageTimeline'
import { assertServerMessageEncryption, decryptRoomTextResult } from '@/utils/roomEncryption'
import type { ChatMessageItem } from '@/store/chat'
import type { AppTabKey } from '@/types/appShell'

export interface ChatMessageListExpose {
  scrollToBottom: (smooth?: boolean) => void
  scrollToBottomWithHistory: (smooth?: boolean) => void
  scrollToMessage: (messageId: number) => void
  observeNewMessage: (messageId: number) => void
  observeMessagesBatch: (messageIds: number[]) => void
  clearHistoryPosition: () => void
  $el?: HTMLElement
}

export interface ChatInputBarExpose {
  focusInput: () => void
}

let workspaceInstanceSequence = 0

export function useChatWorkspace() {
  const workspaceInstanceId = ++workspaceInstanceSequence
  let workspaceDisposed = false
  const message = v2Toast
  const Modal = {
    confirm: async (cfg: {
      title: string
      content: string
      okText?: string
      cancelText?: string
      okType?: string
      centered?: boolean
      onOk?: () => any
    }) => {
      const ok = await v2Confirm({
        title: cfg.title,
        content: cfg.content,
        okText: cfg.okText,
        cancelText: cfg.cancelText,
        danger: cfg.okType === 'danger'
      })
      if (ok) await cfg.onOk?.()
    }
  }

  // 使用用户 store
  const userStore = useUserStore()
  
  // 使用亲密度 store
  const intimacyStore = useIntimacyStore()
  
  // 使用一起听 store
  const listenStore = useListenStore()
  // 语音通话 store
  const voiceCallStore = useVoiceCallStore()
  const karaokeStore = useKaraokeStore()
  
  // 使用深色模式 composable
  const { toggle: toggleDarkMode, isDarkMode } = useDarkMode()
  
  // 使用聊天组合式函数
  const { wsStore, chatStore, initChat, destroyChat, enterRoom, broadcastMessage, sendTyping, toggleRoomLock, restoreRoomMessages: broadcastRestoreRoom } = useChat()
  
  // 消息列表引用
  const messageListRef = ref<ChatMessageListExpose>()
  // 输入栏引用
  const inputBarRef = ref<ChatInputBarExpose>()
  
  // App 壳：移动端底部 Tab / PC 左侧 Rail 共用同一份状态
  const APP_TAB_STORAGE_KEY = 'appActiveTab'
  const APP_CHAT_OPEN_KEY = 'appMobileChatOpen'
  const readSavedTab = (): AppTabKey => {
    const saved = localStorage.getItem(APP_TAB_STORAGE_KEY)
    return saved === 'me' ? saved : 'messages'
  }
  const activeTab = ref<AppTabKey>(readSavedTab())
  const mobileChatOpen = ref(false)
  const isMobile = ref(typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches)
  const mobileMediaQuery = typeof window !== 'undefined' ? window.matchMedia('(max-width: 768px)') : null
  
  const persistShellState = () => {
    localStorage.setItem(APP_TAB_STORAGE_KEY, activeTab.value)
    localStorage.setItem(APP_CHAT_OPEN_KEY, mobileChatOpen.value ? '1' : '0')
  }
  
  const autoRefresh = ref(false)
  let autoRefreshTimer: ReturnType<typeof setInterval> | null = null
  
  const switchTab = (tab: AppTabKey) => {
    clearBondNotification()
    activeTab.value = tab
    if (isMobile.value) mobileChatOpen.value = false
    persistShellState()
  }
  
  const closeMobileChat = () => {
    clearBondNotification()
    mobileChatOpen.value = false
    persistShellState()
  }
  
  const syncMobileLayout = (event: MediaQueryListEvent) => {
    isMobile.value = event.matches
    if (!event.matches) mobileChatOpen.value = false
    persistShellState()
  }
  
  const stopAutoRefresh = () => {
    if (autoRefreshTimer) {
      clearInterval(autoRefreshTimer)
      autoRefreshTimer = null
    }
  }
  
  const toggleAutoRefresh = () => {
    autoRefresh.value = !autoRefresh.value
    stopAutoRefresh()
    if (!autoRefresh.value) return
    autoRefreshTimer = setInterval(() => {
      if (document.visibilityState === 'hidden' || workspaceDisposed || manualRefreshPending || roomListLoading) return
      // 实时消息由 WebSocket 推送，用户开启的列表刷新只在断线时兼顾消息兜底。
      if (wsStore.isAuthed) void loadUserRooms()
      else void handleRefresh()
    }, 15000)
  }
  
  const unreadRoomCount = computed(() =>
    (roomList.value || []).reduce((sum, room: any) => sum + (Number(room.unreadCount) || 0), 0)
  )

  const roomUnreadRevisions = new Map<number, number>()
  const roomUnreadQuerySeq = new Map<number, number>()
  const pendingRoomUnreadCounts = new Map<number, number>()
  const roomUnreadRetryTimers = new Map<number, ReturnType<typeof setTimeout>>()
  const roomUnreadRetryAttempts = new Map<number, number>()
  const seenRealtimeMessageIds = new Set<number>()
  let roomListRequestSeq = 0
  let pendingInitialRestore = false
  let restoreViewInProgress = false
  let roomListRetryTimer: ReturnType<typeof setTimeout> | null = null
  let roomListRetryAttempts = 0
  let roomListLoading = false
  let pendingRoomChange: string | null = null
  let manualRefreshPending = false

  const resetRoomListRetry = () => {
    if (roomListRetryTimer) clearTimeout(roomListRetryTimer)
    roomListRetryTimer = null
    roomListRetryAttempts = 0
  }

  const scheduleRoomListRetry = () => {
    if (roomListRetryTimer) return
    const delay = Math.min(30000, 1000 * 2 ** Math.min(roomListRetryAttempts, 5))
    roomListRetryAttempts++
    roomListRetryTimer = setTimeout(() => {
      roomListRetryTimer = null
      if (workspaceDisposed) return
      void loadUserRooms()
    }, delay)
  }

  const markRealtimeMessageSeen = (messageId: number) => {
    if (!Number.isFinite(messageId) || seenRealtimeMessageIds.has(messageId)) return false
    seenRealtimeMessageIds.add(messageId)
    if (seenRealtimeMessageIds.size > 2000) {
      const oldest = seenRealtimeMessageIds.values().next().value
      if (oldest != null) seenRealtimeMessageIds.delete(oldest)
    }
    return true
  }

  const bumpRoomUnreadRevision = (roomId: number) => {
    const revision = (roomUnreadRevisions.get(roomId) || 0) + 1
    roomUnreadRevisions.set(roomId, revision)
    return revision
  }

  const updateRoomUnreadCount = (roomId: number, unreadCount: number) => {
    const room = roomList.value.find((item: any) => Number(item.id) === roomId)
    if (room) {
      room.unreadCount = Math.max(0, unreadCount)
      bumpRoomUnreadRevision(roomId)
    } else {
      pendingRoomUnreadCounts.set(roomId, Math.max(0, unreadCount))
      bumpRoomUnreadRevision(roomId)
    }
  }

  const incrementRoomUnreadCount = (roomId: number) => {
    const room = roomList.value.find((item: any) => Number(item.id) === roomId)
    if (room) {
      room.unreadCount = Math.max(0, Number(room.unreadCount) || 0) + 1
      bumpRoomUnreadRevision(roomId)
    } else {
      pendingRoomUnreadCounts.set(
        roomId,
        Math.max(0, Number(pendingRoomUnreadCounts.get(roomId)) || 0) + 1
      )
      bumpRoomUnreadRevision(roomId)
    }
  }

  const clearRoomUnreadRetryTimer = (roomId: number) => {
    const timer = roomUnreadRetryTimers.get(roomId)
    if (timer) clearTimeout(timer)
    roomUnreadRetryTimers.delete(roomId)
  }

  const resetRoomUnreadRetry = (roomId: number) => {
    clearRoomUnreadRetryTimer(roomId)
    roomUnreadRetryAttempts.delete(roomId)
  }

  const clearAllRoomUnreadRetries = () => {
    roomUnreadRetryTimers.forEach(timer => clearTimeout(timer))
    roomUnreadRetryTimers.clear()
    roomUnreadRetryAttempts.clear()
  }

  const scheduleRoomUnreadRetry = (roomId: number) => {
    if (roomUnreadRetryTimers.has(roomId)) return
    const tracked = Number(currentRoom.value?.id) === roomId
      || roomList.value.some((room: any) => Number(room.id) === roomId)
    if (!tracked) {
      resetRoomUnreadRetry(roomId)
      return
    }
    const attempt = roomUnreadRetryAttempts.get(roomId) || 0
    const delay = Math.min(30000, 1000 * 2 ** Math.min(attempt, 5))
    roomUnreadRetryAttempts.set(roomId, attempt + 1)
    const timer = setTimeout(() => {
      roomUnreadRetryTimers.delete(roomId)
      if (workspaceDisposed) return
      if (Number(currentRoom.value?.id) !== roomId
        && !roomList.value.some((room: any) => Number(room.id) === roomId)) {
        resetRoomUnreadRetry(roomId)
        return
      }
      void reconcileRoomUnread(roomId)
    }, delay)
    roomUnreadRetryTimers.set(roomId, timer)
  }

  // 从服务端校准某房间的未读角标；请求期间若本地又有变化，则重新取一次而不是丢弃结果。
  // 网络失败时按指数退避自动重试，避免已读回执后角标永久停在旧值。
  const reconcileRoomUnread = async (roomId: number) => {
    clearRoomUnreadRetryTimer(roomId)
    const requestSeq = (roomUnreadQuerySeq.get(roomId) || 0) + 1
    roomUnreadQuerySeq.set(roomId, requestSeq)
    for (let attempt = 0; attempt < 5; attempt++) {
      const startedRevision = roomUnreadRevisions.get(roomId) || 0
      let result
      try {
        result = await getUnreadCount(roomId)
      } catch {
        if (workspaceDisposed) return
        if (requestSeq === roomUnreadQuerySeq.get(roomId)) {
          scheduleRoomUnreadRetry(roomId)
        }
        return
      }
      if (workspaceDisposed || requestSeq !== roomUnreadQuerySeq.get(roomId)) return
      if (startedRevision !== (roomUnreadRevisions.get(roomId) || 0)) continue
      if (result.code === 0 && result.data) {
        updateRoomUnreadCount(roomId, Number(result.data.unread_count) || 0)
        resetRoomUnreadRetry(roomId)
      } else {
        scheduleRoomUnreadRetry(roomId)
      }
      return
    }
    if (requestSeq === roomUnreadQuerySeq.get(roomId)) {
      scheduleRoomUnreadRetry(roomId)
    }
  }

  const applyRoomListSnapshot = (
    list: any[],
    startedRevisions: Map<number, number> | null = null,
  ) => {
    const currentRooms = new Map(
      roomList.value.map((room: any) => [Number(room.id), room])
    )
    const nextRooms = (list || []).map((room: any) => {
      const roomId = Number(room.id)
      const current = currentRooms.get(roomId)
      if (startedRevisions
        && (startedRevisions.get(roomId) ?? 0) !== (roomUnreadRevisions.get(roomId) || 0)) {
        const staleRoom = current ? { ...current } : { ...room }
        if (pendingRoomUnreadCounts.has(roomId)) {
          staleRoom.unreadCount = pendingRoomUnreadCounts.get(roomId)
          pendingRoomUnreadCounts.delete(roomId)
        }
        return staleRoom
      }
      bumpRoomUnreadRevision(roomId)
      const mergedRoom = current ? { ...current, ...room } : { ...room }
      if (pendingRoomUnreadCounts.has(roomId)) {
        mergedRoom.unreadCount = pendingRoomUnreadCounts.get(roomId)
        pendingRoomUnreadCounts.delete(roomId)
      }
      return mergedRoom
    })
    roomList.value = nextRooms
    // 若当前打开的房间在列表中，同步亲密/房主/锁定状态（便于另一位成员刷新后即时感知）
    if (currentRoom.value?.id) {
      const matchedCurrent = nextRooms.find((room: any) => Number(room.id) === Number(currentRoom.value.id))
      if (matchedCurrent) {
        const nextPrivate = Number(matchedCurrent.private) === 1
        currentRoom.value.owner_id = matchedCurrent.owner_id ?? currentRoom.value.owner_id
        if (typeof matchedCurrent.avatar === 'string') currentRoom.value.avatar = matchedCurrent.avatar
        if (typeof matchedCurrent.name === 'string') currentRoom.value.name = matchedCurrent.name
        if (typeof matchedCurrent.description === 'string') currentRoom.value.description = matchedCurrent.description
        currentRoom.value.private = nextPrivate ? 1 : 0
        currentRoom.value.isPrivate = nextPrivate
        if (typeof matchedCurrent.lock !== 'undefined') {
          currentRoom.value.lock = matchedCurrent.lock
        }
      }
    }
    // 已退出/被管理员移除的房间不保留未读重试与请求代次，避免长期运行后 Map 累积。
    const trackedIds = new Set(nextRooms.map((room: any) => Number(room.id)))
    for (const roomId of Array.from(pendingRoomUnreadCounts.keys())) {
      if (!trackedIds.has(roomId)) pendingRoomUnreadCounts.delete(roomId)
    }
    for (const roomId of Array.from(roomUnreadRevisions.keys())) {
      if (!trackedIds.has(roomId)) roomUnreadRevisions.delete(roomId)
    }
    for (const roomId of Array.from(roomUnreadQuerySeq.keys())) {
      if (!trackedIds.has(roomId)) roomUnreadQuerySeq.delete(roomId)
    }
    for (const roomId of Array.from(roomUnreadRetryTimers.keys())) {
      if (!trackedIds.has(roomId)) resetRoomUnreadRetry(roomId)
    }
  }
  
  const showChat = computed(() => activeTab.value === 'messages' && (!isMobile.value || mobileChatOpen.value))
  
  // 只有聊天页真正可见时才允许弹羁绊上线提醒
  const isRoomVisible = computed(
    () => !!currentRoom.value?.id && activeTab.value === 'messages' && (!isMobile.value || mobileChatOpen.value)
  )
  
  // 聊天记录 / 媒体库 / 统计面板
  const showHistoryPanel = ref(false)
  const showNotesPanel = ref(false)
  const handleOpenHistory = () => {
    if (!currentRoom.value?.id) {
      message.info('请先进入一个房间')
      return
    }
    showHistoryPanel.value = true
  }
  // 从面板点击某条记录 → 跳转并高亮
  const handleHistoryJump = async (messageId: number) => {
    showHistoryPanel.value = false
    await nextTick()
    messageListRef.value?.scrollToMessage(messageId)
  }
  
  // 亲密度面板状态
  const showIntimacyPanel = ref(false)
  
  // 爱心飘出动画状态
  const showFloatingHearts = ref(false)
  const heartsAnimationKey = ref(0)
  let floatingHeartsTimer: ReturnType<typeof setTimeout> | null = null
  
  // 羁绊上线提醒状态
  const showBondNotification = ref(false)
  let bondNotificationTimer: ReturnType<typeof setTimeout> | null = null
  let roomIntimacyCheckTimer: ReturnType<typeof setTimeout> | null = null
  // 记录已显示过羁绊连接通知的房间（会话级别，刷新清空）
  const shownBondNotificationRooms = new Set<number>()
  
  const clearBondNotification = () => {
    showBondNotification.value = false
    if (bondNotificationTimer) {
      clearTimeout(bondNotificationTimer)
      bondNotificationTimer = null
    }
    if (floatingHeartsTimer) {
      clearTimeout(floatingHeartsTimer)
      floatingHeartsTimer = null
    }
  }
  
  // 触发爱心飘出动画（只在两人都在线时触发）
  const triggerFloatingHearts = () => {
    if (!currentRoom.value?.isPrivate || !intimacyStore.currentIntimacy) return
    
    // 只有两人都在线时才触发动画
    if (currentRoom.value.totalUsers !== 2 || currentRoom.value.onlineUsers !== 2) return
    
    showFloatingHearts.value = true
    heartsAnimationKey.value++
    
    // 1.2秒后隐藏动画（与CSS动画时长一致）
    if (floatingHeartsTimer) clearTimeout(floatingHeartsTimer)
    floatingHeartsTimer = setTimeout(() => {
      floatingHeartsTimer = null
      showFloatingHearts.value = false
    }, 1200)
  }
  
  // 亲密度伴侣信息（从store获取）
  const intimacyPartner = computed(() => {
    if (!intimacyStore.partnerUser) return undefined
    
    return {
      name: intimacyStore.partnerUser.nick_name,
      avatar: intimacyStore.partnerUser.avatar
    }
  })
  
  // WebSocket 连接状态
  const wsConnected = computed(() => wsStore.isConnected)
  
  // 可呼叫的在线用户（排除自己）
  // 正在输入的用户列表
  const typingUsers = computed(() => wsStore.typingUserList)
  
  // 当前房间
  const currentRoom = ref<any>(null)
  watch(() => currentRoom.value?.id, () => { showNotesPanel.value = false })
  
  // 消息列表 - 使用 chatStore 的消息
  const messages = computed(() => chatStore.messages)
  
  // 房间列表
  const roomList = ref<any[]>([])
  
  // 消息加载状态
  const messagesLoading = ref(false)
  const hasMoreMessages = ref(false)
  const loadingMoreMessages = ref(false)
  const currentPage = ref(1)
  
  // 引用回复状态
  const replyToMessage = ref<any>(null)
  
  // 输入状态防抖
  let typingTimer: ReturnType<typeof setTimeout> | null = null
  
  // 上传进度管理
  const uploadProgress = ref<Record<string, number>>({})
  
  // 房间管理状态
  const emptyDeletedStats = (): DeletedMessageStats => ({
    count: 0,
    active: 0,
    soft_clear: 0,
    burn: 0,
    recall: 0,
    admin_delete: 0,
    legacy: 0,
    other_deleted: 0
  })
  const deletedStats = ref(emptyDeletedStats())
  const deletedCount = computed(() => deletedStats.value.count)
  let deletedStatsSeq = 0
  let deletedStatsTimer: ReturnType<typeof setTimeout> | undefined
  watch(() => currentRoom.value?.id, () => {
    clearTimeout(deletedStatsTimer)
    deletedStatsSeq++
    deletedStats.value = emptyDeletedStats()
  }, { flush: 'sync' })
  const softClearCount = computed(() => deletedStats.value.soft_clear)
  
  // 是否禁用输入（房间锁定且非管理员）
  const isInputDisabled = computed(() => {
    if (!currentRoom.value) return false
    if (userStore.isAdmin) return false // 管理员不受限制
    // 直接使用 chatStore 的锁定状态，它会被 WebSocket 实时更新
    return chatStore.currentRoom?.isLocked ?? false
  })
  
  // ==================== 生命周期 ====================
  
  onMounted(async () => {
    mobileMediaQuery?.addEventListener('change', syncMobileLayout)
  
    // 初始化用户信息
    userStore.initUserInfo()
  
    // 初始化 WebSocket
    initChat()
  
    // 焚毁广播：移除消息并同步当前房间的软删除数量（同一账号其他标签页也会收到）。
    wsStore.setOnMessageBurned((data) => {
      const burnedRoomId = Number(data.room_id ?? wsStore.currentRoomId ?? 0)
      if (!burnedRoomId || burnedRoomId !== currentRoom.value?.id) return
      chatStore.removeMessage(data.message_id)
      chatStore.addSystemMessage(`${data.burned_by_nickname || '用户'} 焚毁了一条消息`)
      scheduleDeletedCount()
    })

    wsStore.setOnRoomAvatarChanged((data) => {
      const roomId = Number(data.room_id)
      if (!roomId) return
      const avatar = String(data.avatar || 'auto')
      const room = roomList.value.find((item: any) => Number(item.id) === roomId)
      if (room) room.avatar = avatar
      if (Number(currentRoom.value?.id) === roomId) currentRoom.value.avatar = avatar
    })

    // 等级配置独立加载，不阻塞房间首屏和 Socket 回调注册。
    void intimacyStore.loadLevels()
  
    // 覆盖 onRoomCleared 处理，添加重新加载消息的逻辑
    wsStore.setOnRoomCleared((data) => {
      const clearedRoomId = Number(data.room_id ?? wsStore.currentRoomId)
      if (!clearedRoomId || clearedRoomId !== currentRoom.value?.id) return
      if (data.is_restore) {
        // 恢复消息：显示提示并重新加载
        message.loading(`${data.cleared_by_nickname} 恢复数据正在刷新...`, 0)
        chatStore.allowAllRestoredMessages()
        chatStore.addSystemMessage(`${data.cleared_by_nickname} 恢复了消息`)
        // 重新加载当前房间的消息；期间若切走房间，也不再写回当前列表
        void loadRoomMessages(clearedRoomId).finally(() => message.destroy())
      } else {
        resetRoomHistory(clearedRoomId, true)
        chatStore.addSystemMessage(`${data.cleared_by_nickname} 清空了聊天记录`)
        void loadUserRooms()
      }
    })
  
    wsStore.setOnAdminChanged(async (data) => {
      try {
        if (data.action === 'messages' && data.room_id != null && data.room_id === currentRoom.value?.id) {
          if (data.operation === 'messages.restore') {
            const state = messageResyncState
            if (state) state.deletionRevision++
            chatStore.allowRestoredMessages(data.ids ?? [])
            const editSeq = chatStore.currentEditSequence()
            const result = await getMessageList(data.room_id, 1, 100)
            if (result.code === 0 && state === messageResyncState && data.room_id === currentRoom.value?.id) {
              await mergeIncomingMessages(result.data.messages, Number(data.room_id), editSeq)
              void reconcileRoomUnread(data.room_id)
            }
            scheduleDeletedCount()
          } else {
            for (const id of data.ids ?? []) chatStore.removeMessage(id)
            scheduleDeletedCount()
          }
        } else if (data.action === 'rooms') {
          pendingRoomChange = data.reason || 'rooms'
          await loadUserRooms()
        }
      } catch {
        message.warning('管理变更同步失败，请刷新页面')
      }
    })
  
    // 监听亲密度互动事件
    wsStore.setOnIntimacyStart(() => {
      intimacyStore.startInteraction()
    })
  
    wsStore.setOnIntimacyComplete((data) => {
      // 服务器已经增加了经验，直接更新本地状态
      intimacyStore.completeInteraction()
      
      // 如果服务器返回了经验信息，更新本地亲密度
      if (data.exp_gain && data.intimacy) {
        intimacyStore.updateIntimacyFromServer(data.intimacy, data.exp_gain)
      }
      
      // 自动通知服务器重启计时
      if (currentRoom.value?.id) {
        wsStore.restartIntimacy(currentRoom.value.id)
      }
    })
  
    wsStore.setOnIntimacyReset(() => {
      // 重置倒计时状态（不隐藏组件）
      intimacyStore.resetInteraction()
      // 自动重启计时（如果是私密房间且两人在线）
      if (currentRoom.value?.isPrivate && currentRoom.value?.onlineUsers >= 2) {
        intimacyStore.startInteraction()
      }
    })
  
    // 监听WebSocket消息，更新亲密度信息
    wsStore.setOnMessage(async (data) => {
      const messageRoomId = Number(data.room_id)
      const isCurrentRoomMessage = messageRoomId === Number(currentRoom.value?.id)
      if (isCurrentRoomMessage && chatStore.isMessageRemoved(data.message_id)) return
      // 如果消息包含亲密度信息，更新store并触发动画
      if (isCurrentRoomMessage && data.intimacy && currentRoom.value?.isPrivate) {
        intimacyStore.updateIntimacyFromMessage(data.intimacy)
        
        // 如果是别人发送的消息，也触发爱心动画
        if (data.from_user_id !== userStore.userInfo?.id) {
          triggerFloatingHearts()
        }
      }
      
      // 调用原有的消息处理逻辑
      if (wsStore.currentUserId) {
        const isFirstDelivery = markRealtimeMessageSeen(Number(data.message_id))
        const alreadyInCurrentRoom = isCurrentRoomMessage && chatStore.messages.some(message =>
          message.id == data.message_id || (message as any).realId == data.message_id
        )
        if (isFirstDelivery
          && !alreadyInCurrentRoom
          && data.from_user_id !== wsStore.currentUserId
          && data.message_type !== 'system') {
          // 在异步解密前登记，避免迟到的解密覆盖更新的已读回执。
          incrementRoomUnreadCount(messageRoomId)
        }
        if (isCurrentRoomMessage) {
          const state = messageResyncState
          const decrypted = await decryptRoomTextResult(messageRoomId, data.content, data.encryption)
          if (workspaceDisposed || state !== messageResyncState || messageRoomId !== Number(currentRoom.value?.id)) return
          chatStore.handleWsMessage({
            ...data,
            content: decrypted.text,
            decryption_failed: decrypted.failed
          }, wsStore.currentUserId)
        }
      }
    })

    wsStore.setOnRoomUnreadChanged((data) => {
      const roomId = Number(data.room_id)
      if (!roomId) return
      resetRoomUnreadRetry(roomId)
      updateRoomUnreadCount(roomId, Math.max(0, Number(data.unread_count) || 0))
    })
  
    // 监听 room_joined 事件，直接更新当前房间的在线人数
    wsStore.setOnRoomJoined((roomId, users) => {
      // 历史快照与 Socket 加入之间可能漏掉实时消息，加入成功后补拉一次
      if (Number(currentRoom.value?.id) === Number(roomId)) {
        const reconnecting = joinResyncTimer !== null
        clearJoinResync()
        void resyncMessages(true, reconnecting)
      }
      
      // 更新 chatStore
      chatStore.updateRoomOnlineCount(users.length)
      
      // 直接更新 currentRoom 的在线人数（解决 watch 不触发的问题）
      if (currentRoom.value && currentRoom.value.id === roomId) {
        const previousOnline = currentRoom.value.onlineUsers
        currentRoom.value.onlineUsers = users.length
        
        // 如果是私密房间且有亲密度信息，检查是否需要启动互动
        if (currentRoom.value.isPrivate && 
            intimacyStore.currentIntimacy && 
            currentRoom.value.totalUsers === 2) {
          
          // 对方上线（从1变成2）：启动亲密度互动
          if (previousOnline === 1 && users.length === 2) {
            intimacyStore.startInteraction()
            
            // 显示羁绊通知（仅聊天页可见时）
            if (isRoomVisible.value && !shownBondNotificationRooms.has(roomId)) {
              const showBondEffect = localStorage.getItem('intimacy_show_bond_effect')
              if (showBondEffect !== '0') {
                if (bondNotificationTimer) {
                  clearTimeout(bondNotificationTimer)
                }
                bondNotificationTimer = setTimeout(() => {
                  if (!isRoomVisible.value) return
                  showBondNotification.value = true
                  shownBondNotificationRooms.add(roomId)
                }, 500)
              }
            }
          }
          
          // 对方离线（从2变成1）：重置互动
          if (previousOnline === 2 && users.length === 1) {
            intimacyStore.resetInteraction()
            shownBondNotificationRooms.delete(roomId)
          }
        }
      }
    })
  
    // 监听他人资料变更（昵称/头像）：刷新本地消息里的发送者信息 + 在线用户列表
    wsStore.setOnProfileUpdated((data) => {
      chatStore.updateUserProfile(data.user_id, data.nickname, data.avatar)
      // 同步在线用户列表
      const u = wsStore.onlineUsers.find((x: any) => x.user_id === data.user_id)
      if (u) {
        if (data.nickname) u.nick_name = data.nickname
        if (data.avatar !== undefined) u.avatar = data.avatar
      }
    })
  
    // 连接恢复 / 页面回前台 → HTTP 兜底补拉，补上断线期间可能错过的消息
    wsStore.setOnResync((reason) => {
      // 房间列表刷新与当前房间无关：即使停留在首页/个人页，也必须校准所有房间的未读角标。
      void loadUserRooms()
      // 重连认证后紧接着会收到 room_joined，在加入后查一次快照，避免补拉两次。
      // 未收到加入回执时仍有超时兜底，迟到的回执会补齐等待期间的缺口。
      clearJoinResync()
      if (reason === 'reconnect' && currentRoom.value?.id && !wsStore.currentRoomId) {
        joinResyncTimer = setTimeout(() => {
          joinResyncTimer = null
          void resyncMessages(true, true)
        }, 1000)
      } else {
        void resyncMessages(true, true)
      }
      karaokeStore.handleResync()
    })

    // 已读写入成功后再校准该房间的未读角标。
    watch(() => wsStore.lastMarkReadSuccess, (event) => {
      const roomId = Number(event?.room_id)
      if (!roomId) return
      if (typeof event?.unread_count === 'number' && Number.isFinite(event.unread_count)) {
        resetRoomUnreadRetry(roomId)
        updateRoomUnreadCount(roomId, Math.max(0, event.unread_count))
      } else {
        void reconcileRoomUnread(roomId)
      }
    })
  
    // 一起听：远程事件接入
    wsStore.setOnListenInvited((data) => listenStore.onInvited(data))
    wsStore.setOnListenStarted((data) => listenStore.onStarted(data))
    wsStore.setOnListenDeclined((data) => {
      listenStore.onDeclined()
      message.info(`${data.by_nickname || '对方'}拒绝了一起听`)
    })
    wsStore.setOnListenSync((data) => listenStore.onSync(data))
    wsStore.setOnListenEnded((data) => {
      const wasActive = listenStore.active
      const wasPending = listenStore.pending || !!listenStore.invitation
      listenStore.onEnded(data)
      // 仅在「确实处于会话/待接受」时提示，避免噪音
      if (wasActive || wasPending) {
        if (data.reason === 'disconnect') message.warning('对方已断开，一起听已结束')
        else if (data.reason === 'cancelled') message.info('一起听邀请已取消')
        else if (data.reason === 'cleared') message.warning('房间已清空，一起听已结束')
      }
    })
    wsStore.setOnListenState((data) => listenStore.onState(data))
  
    // 一起听：对方操作轻提示（toast）
    listenStore.setOnRemoteAction((action, position) => {
      const who = listenStore.partnerName || '对方'
      const mm = Math.floor(position / 60)
      const ss = Math.floor(position % 60)
      const timeText = `${mm}:${String(ss).padStart(2, '0')}`
      if (action === 'seek') {
        message.info(`${who} 拖动到 ${timeText}`)
      } else if (action === 'play') {
        message.info(`${who} 播放中`)
      } else {
        message.info(`${who} 暂停了`)
      }
    })
  
    // 加载房间列表并恢复上次所在界面
    await loadUserRooms(true)
  })
  
  onUnmounted(() => {
    workspaceDisposed = true
    // 仅由仍然存活的最后一个页面实例清理共享回调，避免旧实例卸载时误删新页面的监听。
    if (workspaceInstanceId === workspaceInstanceSequence) {
      if (karaokeStore.roomOpen) karaokeStore.exitRoom()
      wsStore.clearChatCallbacks()
    }
    messageLoadSeq++
    messageResyncState = undefined
    mobileMediaQuery?.removeEventListener('change', syncMobileLayout)
    stopAutoRefresh()
    clearTimeout(deletedStatsTimer)
    resetRoomListRetry()
    clearResyncTimers()
    if (roomIntimacyCheckTimer) {
      clearTimeout(roomIntimacyCheckTimer)
      roomIntimacyCheckTimer = null
    }
    clearAllRoomUnreadRetries()
    roomUnreadRevisions.clear()
    roomUnreadQuerySeq.clear()
    pendingRoomUnreadCounts.clear()
    seenRealtimeMessageIds.clear()
    shownBondNotificationRooms.clear()
    clearBondNotification()
  
    // 通话由应用根层接管；切页时保持连接，结束后由根层释放。
    if (!voiceCallStore.isBusy) destroyChat()
  
    // 一起听：离开页面时清理本地状态（跨账号/跨页面不残留）
    listenStore.reset()
  
    // 清理输入状态定时器
    if (typingTimer) {
      clearTimeout(typingTimer)
      typingTimer = null
    }
  
    handleCancelRecording()
  })
  
  // 监听 WebSocket 认证成功后自动加入房间
  watch(() => wsStore.isAuthed, (isAuthed) => {
    if (isAuthed && currentRoom.value?.id) {
      enterRoom(currentRoom.value.id)
    } else if (!isAuthed) {
      // 连接断开：本地一起听状态立即清理，避免面板卡住残留（服务端会在断开时结束会话）
      listenStore.reset()
    }
  })
  
  // 监听房间锁定状态变化
  watch(() => chatStore.currentRoom?.isLocked, (isLocked) => {
    if (currentRoom.value && isLocked !== undefined) {
      currentRoom.value.lock = isLocked ? 1 : 0
    }
  })
  
  // 监听房间在线人数变化（统一处理在线人数更新、亲密度互动、羁绊通知）
  watch(() => wsStore.onlineCount, (count) => {
    if (currentRoom.value) {
      const previousOnline = currentRoom.value.onlineUsers
      currentRoom.value.onlineUsers = count
      
      // 同步更新 chatStore 的在线人数
      if (chatStore.currentRoom) {
        chatStore.currentRoom.onlineUsers = count
      }
      
      // 如果是私密房间且有亲密度信息
      if (currentRoom.value.isPrivate && intimacyStore.currentIntimacy && currentRoom.value.totalUsers === 2) {
        // 对方上线（从1变成2）：启动亲密度互动
        if (previousOnline === 1 && count === 2) {
          intimacyStore.startInteraction()
        }
        
        // 对方离线（从2变成1）：重置互动（不关闭面板）
        if (previousOnline === 2 && count === 1) {
          intimacyStore.resetInteraction()
          // 清除通知记录，以便对方再次上线时可以显示通知
          shownBondNotificationRooms.delete(currentRoom.value.id)
        }
      }
      
      // 检查是否应该显示羁绊上线提醒
      // 条件：私密房间 + 有亲密度 + 从1人变成2人（对方刚上线）+ 未显示过
      if (isRoomVisible.value &&
          currentRoom.value.isPrivate &&
          intimacyStore.currentIntimacy &&
          currentRoom.value.totalUsers === 2 &&
          previousOnline === 1 &&
          count === 2 &&
          !shownBondNotificationRooms.has(currentRoom.value.id)) {
        
        const showBondEffect = localStorage.getItem('intimacy_show_bond_effect')
        if (showBondEffect !== '0') {
          // 清除之前的定时器
          if (bondNotificationTimer) {
            clearTimeout(bondNotificationTimer)
          }
          // 延迟500ms显示，让爱心点亮动画先完成
          bondNotificationTimer = setTimeout(() => {
            if (!isRoomVisible.value) return
            showBondNotification.value = true
            // 标记这个房间已显示过通知
            shownBondNotificationRooms.add(currentRoom.value!.id)
          }, 500)
        } else {
        }
      }
    }
  })
  
  // 是否正在加载历史消息的标志
  const isLoadingHistory = ref(false)
  
  // 是否在底部（用于判断是否自动滚动）
  const isAtBottom = ref(true)
  
  // 新消息数量
  const newMessageCount = ref(0)
  // 自己发送但未查看的消息数
  const ownSentMessageCount = ref(0)
  
  // 计算属性：总计数和显示文本
  const totalUnreadCount = computed(() => ownSentMessageCount.value + newMessageCount.value)
  const unreadMessageText = computed(() => {
    if (ownSentMessageCount.value > 0 && newMessageCount.value > 0) {
      return `${ownSentMessageCount.value} 条已发送 | ${newMessageCount.value} 条新消息`
    } else if (ownSentMessageCount.value > 0) {
      return `${ownSentMessageCount.value} 条已发送`
    } else {
      return `${newMessageCount.value} 条新消息`
    }
  })
  
  // 监听新消息，滚动到底部（仅在非加载历史消息时且在底部时）
  watch(() => chatStore.messages.length, (newLength, oldLength) => {
    // 只有在消息增加且不是加载历史/补拉消息时才处理（补拉的计数在合并处统一处理）
    if (newLength > oldLength && !isLoadingHistory.value && !isMergingRemoteMessages) {
      // 获取新增的消息
      const newMessages = chatStore.messages.slice(oldLength)
      
      // 过滤掉系统消息和自己的消息
      const nonSystemMessages = newMessages.filter(msg => msg.type !== 'system' && !msg.isOwn)
  
      // 如果在底部，自动滚动
      if (isAtBottom.value) {
        nextTick(() => {
          messageListRef.value?.scrollToBottom(true)
        })
      } else {
        // 不在底部时的处理
        if (nonSystemMessages.length > 0) {
          // 别人的消息：增加新消息计数
          newMessageCount.value += nonSystemMessages.length
        }
        
        // 注意：自己的消息计数在 HTTP 回调成功后处理，不在这里
      }
  
      // 对于别人的新消息，触发已读检测
      nextTick(() => {
        newMessages.forEach(msg => {
          if (!msg.isOwn && msg.type !== 'system' && msg.id) {
            messageListRef.value?.observeNewMessage(Number(msg.id))
          }
        })
      })
    }
  })
  
  // ==================== 房间列表 ====================
  
  // 恢复上次所在页签/房间。可被首屏加载或后续补齐的房间列表响应重复触发，内部单飞。
  const restoreViewFromCurrentRooms = async () => {
    if (workspaceDisposed || !pendingInitialRestore || restoreViewInProgress) return
    restoreViewInProgress = true
    pendingInitialRestore = false

    try {
      const savedRoomId = localStorage.getItem('currentRoomId')
      const savedTab = readSavedTab()
      const savedChatOpen = localStorage.getItem(APP_CHAT_OPEN_KEY) === '1'
      activeTab.value = savedTab

      if (savedRoomId && roomList.value.length > 0) {
        const savedRoom = roomList.value.find((r: any) => Number(r.id) === Number(savedRoomId))
        if (savedRoom) {
          // 恢复房间上下文，但只有「离开时正停在聊天页」才重新打开聊天
          const openChat = isMobile.value && savedTab === 'messages' && savedChatOpen
          await handleSelectRoom(savedRoom, { restoreTab: savedTab, openChat })
        }
      }
      if (!workspaceDisposed) persistShellState()
    } catch (error) {
      pendingInitialRestore = true
      console.error('恢复上次界面失败:', error)
    } finally {
      restoreViewInProgress = false
    }
  }

  // 后续刷新有可能抢先返回，管理员变更由最新成功的列表统一处理。
  const applyPendingRoomChange = () => {
    const reason = pendingRoomChange
    pendingRoomChange = null
    if (!currentRoom.value) return
    const room = roomList.value.find((item: any) => Number(item.id) === currentRoom.value?.id)
    if (room) {
      currentRoom.value = { ...currentRoom.value, name: room.name, description: room.description, lock: room.lock }
      chatStore.updateRoomLockStatus(room.lock === 1)
    } else {
      const removedRoomId = currentRoom.value.id
      wsStore.leaveRoomChannel()
      resetRoomUnreadRetry(removedRoomId)
      pendingRoomUnreadCounts.delete(removedRoomId)
      roomUnreadRevisions.delete(removedRoomId)
      roomUnreadQuerySeq.delete(removedRoomId)
      messageLoadSeq++
      messageResyncState = undefined
      clearResyncTimers()
      currentRoom.value = null
      chatStore.setCurrentRoom(null)
      chatStore.clearMessages()
      listenStore.reset()
      karaokeStore.exitRoom()
      intimacyStore.resetInteraction()
      mobileChatOpen.value = false
      messagesLoading.value = false
      clearBondNotification()
      localStorage.removeItem('currentRoomId')
      persistShellState()
      message.info(reason === 'member_removed' ? '您已被管理员移出当前房间' : '当前房间已被管理员删除')
    }
  }

  // 加载用户房间列表
  const loadUserRooms = async (restoreView = false) => {
    if (workspaceDisposed) return
    roomListLoading = true
    if (roomListRetryTimer) {
      clearTimeout(roomListRetryTimer)
      roomListRetryTimer = null
    }
    if (restoreView) pendingInitialRestore = true
    const requestSeq = ++roomListRequestSeq
    const startedRevisions = new Map<number, number>()
    roomList.value.forEach((room: any) => {
      startedRevisions.set(Number(room.id), roomUnreadRevisions.get(Number(room.id)) || 0)
    })
    try {
      const result = await getUserRooms()
      if (workspaceDisposed) return
      if (requestSeq === roomListRequestSeq && result.code === 0 && Array.isArray(result.data)) {
        resetRoomListRetry()
        applyRoomListSnapshot((result.data || []).filter(
          (r: any) => KARAOKE_ENABLED || r.room_type !== 'karaoke'
        ), startedRevisions)
        if (pendingRoomChange !== null) applyPendingRoomChange()
        await restoreViewFromCurrentRooms()
      } else if (requestSeq === roomListRequestSeq) {
        scheduleRoomListRetry()
      }
    } catch (error) {
      if (workspaceDisposed) return
      console.error('加载房间列表失败:', error)
      if (requestSeq === roomListRequestSeq) scheduleRoomListRetry()
    } finally {
      if (requestSeq === roomListRequestSeq) roomListLoading = false
    }
  }
  
  // ==================== 消息加载 ====================
  
  let messageLoadSeq = 0
  let loadedMessagesRoomId = 0
  interface MessageGap {
    cursor: MessageCursor
    through?: MessageCursor
  }
  interface MessageResyncState {
    roomId: number
    initialized: boolean
    checkLatest: boolean
    latest?: MessageCursor
    gaps: MessageGap[]
    failureCount?: number
    running?: boolean
    checkDeleted?: boolean
    pendingIds?: number[]
    deletionRevision: number
  }
  let messageResyncState: MessageResyncState | undefined
  // 快照/补拉写入期间不让列表监听把历史消息当成新消息
  let isMergingRemoteMessages = false

  const messageTimeMs = (message: ChatMessageItem) => {
    return parseMessageTime(message.time)?.getTime() ?? 0
  }

  const byMessageTime = (left: ChatMessageItem, right: ChatMessageItem) => {
    const leftMs = messageTimeMs(left)
    const rightMs = messageTimeMs(right)
    if (leftMs !== rightMs) return leftMs - rightMs
    const leftId = Number(left.id)
    const rightId = Number(right.id)
    return Number.isFinite(leftId) && Number.isFinite(rightId) ? leftId - rightId : 0
  }

  const applyServerMessageTime = (message: ChatMessageItem, data: { time?: string } | undefined) => {
    if (!message || typeof data?.time !== 'string' || !data.time) return
    const parsed = parseMessageTime(data.time)
    if (!parsed) return
    message.time = parsed
    message.serverTime = data.time
  }

  // 本地消息与服务端快照合并：字段以服务端为准，保留已读回执和本地展示状态
  // snapshotEditSeq 是快照请求发出时的编辑序号；之后的本地编辑比快照新，不能被旧正文覆盖
  const mergeMessageSnapshot = (
    current: ChatMessageItem,
    incoming: ChatMessageItem,
    snapshotEditSeq = 0
  ) => {
    const readCount = Math.max(Number(current.readCount) || 0, Number(incoming.readCount) || 0)
    const keepLocalEdit = (current.editSeq || 0) > snapshotEditSeq
    Object.assign(current, incoming, {
      ...(keepLocalEdit ? { text: current.text, edited: current.edited, editedAt: current.editedAt } : {}),
      readCount,
      readUserIds: Array.from(new Set([...(current.readUserIds || []), ...(incoming.readUserIds || [])])),
      isRead: Boolean(current.isRead || incoming.isRead),
      status: incoming.isOwn ? (readCount > 0 ? 'read' : (incoming.status ?? current.status)) : incoming.status,
      isNew: current.isNew,
      animationKey: current.animationKey
    })
  }

  const findLocalMessage = (messageId: number | string) =>
    chatStore.messages.find(message =>
      String(message.id) === String(messageId) || String((message as any).realId) === String(messageId)
    )

  // 用服务端快照替换当前列表：已存在的消息合并快照，快照外的本地消息按 keepLocal 决定是否保留
  const applyHistorySnapshot = (
    historyMessages: ChatMessageItem[],
    keepLocal: (message: ChatMessageItem) => boolean,
    snapshotEditSeq = 0
  ) => {
    const snapshotById = new Map(historyMessages.map(message => [String(message.id), message]))
    const merged: ChatMessageItem[] = []
    const localOnly: ChatMessageItem[] = []

    chatStore.messages.forEach(message => {
      const snapshot = snapshotById.get(String(message.id))
        ?? ((message as any).realId != null ? snapshotById.get(String((message as any).realId)) : undefined)
      if (snapshot) {
        mergeMessageSnapshot(message, snapshot, snapshotEditSeq)
        merged.push(message)
        snapshotById.delete(String(snapshot.id))
      } else if (keepLocal(message)) {
        localOnly.push(message)
      }
    })

    const nextMessages = [...snapshotById.values(), ...merged, ...localOnly]
      .filter(message => !chatStore.isMessageRemoved(message.id))
      .sort(byMessageTime)
    chatStore.setMessages(nextMessages)
  }

  const resetMergeFlagAfterFlush = () => {
    nextTick(() => {
      isMergingRemoteMessages = false
    })
  }

  // 合并期间列表监听不处理新消息，这里显式把别人发来的未读消息交给视口观察
  const observeUnreadAfterRender = (messages: ChatMessageItem[]) => {
    const ids = messages
      .filter(message => !message.isOwn && !message.isRead && message.type !== 'system' && Number.isFinite(Number(message.id)))
      .map(message => Number(message.id))
    if (ids.length > 0) {
      nextTick(() => messageListRef.value?.observeMessagesBatch(ids))
    }
  }

  const resetRoomHistory = (roomId: number, initialized = false) => {
    messageLoadSeq++
    loadedMessagesRoomId = roomId
    messageResyncState = { roomId, initialized, checkLatest: false, gaps: [], deletionRevision: 0 }
    messagesLoading.value = false
    hasMoreMessages.value = false
    loadingMoreMessages.value = false
    isLoadingHistory.value = false
    newMessageCount.value = 0
    ownSentMessageCount.value = 0
    clearResyncTimers()
    chatStore.clearMessages()
  }

  // roomId 对应的房间已被当前选中；preserve 为 true 时保留现有列表（同房刷新）
  const loadRoomMessages = async (
    roomId: number,
    options: { preserve?: boolean; checkDeleted?: boolean } = {}
  ) => {
    const preserve = Boolean(options.preserve) && loadedMessagesRoomId === roomId
    if (!preserve) {
      resetRoomHistory(roomId)
      messagesLoading.value = true
    }
    const seq = ++messageLoadSeq
    const snapshotEditSeq = chatStore.currentEditSequence()
    const resyncState = messageResyncState
    if (!preserve) currentPage.value = 1
  
    try {
      const result = await getMessageList(roomId, 1, 100)
      if (seq !== messageLoadSeq || currentRoom.value?.id !== roomId) return
      if (result.code === 0 && result.data) {
        if (resyncState && resyncState === messageResyncState && !resyncState.initialized) {
          resyncState.latest = messagePageBounds(result.data.messages)?.latest
          resyncState.initialized = true
        }
        const convertedMessages: ChatMessageItem[] = result.data.messages.map(mapApiMessage)
        await decryptMappedMessages(roomId, convertedMessages)
        if (workspaceDisposed || seq !== messageLoadSeq || currentRoom.value?.id !== roomId) return
  
        isMergingRemoteMessages = true
        try {
          applyHistorySnapshot(
            convertedMessages,
            preserve ? () => true : message => Number(message.roomId) === roomId,
            snapshotEditSeq
          )
        } finally {
          resetMergeFlagAfterFlush()
        }
        hasMoreMessages.value = result.data.has_more
        observeUnreadAfterRender(convertedMessages)
  
        // 滚动到底部（同房刷新时用户正在往上翻看则保持位置）
        nextTick(() => {
          if (!preserve || isAtBottom.value) {
            messageListRef.value?.scrollToBottom(preserve)
          }
        })
  
      } else {
        message.error(result.msg || '加载消息失败')
      }
    } catch (error) {
      if (seq !== messageLoadSeq) return
      console.error('加载消息失败:', error)
      message.error('加载消息失败')
    } finally {
      if (seq === messageLoadSeq) {
        messagesLoading.value = false
        void resyncMessages(false, Boolean(options.checkDeleted))
      }
    }
  }
  
  // ==================== HTTP 兜底补拉（提高健壮性）====================
  // 断线/切后台/关浏览器期间 Socket 不在线，期间广播的消息会丢。
  // 连接恢复或页面回到前台时，用 HTTP 拉取最近消息做「并集合并」（按 id 去重，绝不会重复）。
  
  // 单条后端消息 -> 本地消息格式（与 loadRoomMessages 内映射一致，供兜底复用）
  function mapApiMessage(msg: any): ChatMessageItem {
    const serverUrl = import.meta.env.VITE_SERVER_URL || ''
    const fix = (u?: string) =>
      u && !u.startsWith('http://') && !u.startsWith('https://') && !u.startsWith('blob:') ? serverUrl + u : (u || '')
  
    let msgType = msg.type
    if (msgType === 'normal' || msgType === 'reply') msgType = 'text'
  
    const result = {
      id: msg.id,
      roomId: Number(msg.room_id) || undefined,
      serverTime: typeof msg.time === 'string' ? msg.time : undefined,
      type: msgType as any,
      text: msg.text,
      decryptionFailed: false,
      time: parseMessageTime(msg.time) ?? new Date(),
      isOwn: msg.isOwn,
      sender: msg.sender
        ? { id: msg.sender.id, nickname: msg.sender.nickname || '未知用户', avatar: fix(msg.sender.avatar) }
        : undefined,
      username: msg.sender?.nickname,
      status: msg.isOwn ? ((msg.read_count || 0) > 0 ? 'read' : 'sent') as ChatMessageItem['status'] : undefined,
      readCount: msg.read_count || 0,
      isRead: msg.is_read === true,
      readUserIds: Array.isArray(msg.read_users)
        ? msg.read_users.map((reader: any) => Number(reader.user_id)).filter(Number.isFinite)
        : [],
      imageUrl: fix(msg.imageUrl),
      videoUrl: fix(msg.videoUrl),
      videoThumbnail: fix(msg.videoThumbnail),
      videoDuration: msg.videoDuration,
      audioUrl: fix(msg.audioUrl),
      audioDuration: msg.audioDuration,
      audioName: msg.audioName,
      fileName: msg.fileName,
      fileSize: msg.fileSize,
      fileExtension: msg.fileExtension,
      fileUrl: fix(msg.fileUrl),
      call: msg.call,
      replyTo: msg.reply_to && chatStore.isMessageRemoved(msg.reply_to.message_id)
        ? { ...msg.reply_to, deleted: true }
        : msg.reply_to,
      edited: msg.edited || false,
      editedAt: msg.edited_at
    }
    if (msg.encryption) (result as any).encryption = msg.encryption
    return result
  }

  const decryptMappedMessages = async (roomId: number, list: ChatMessageItem[]) => {
    await Promise.all(list.map(async item => {
      const encrypted = (item as any).encryption
      if (typeof item.text === 'string' && item.text.startsWith('e2ee:v1:')) {
        const decrypted = await decryptRoomTextResult(roomId, item.text, encrypted)
        item.text = decrypted.text
        item.content = item.text
        item.decryptionFailed = decrypted.failed
      }
    }))
  }
  
  // 把服务端消息并入本地（按 id 去重，保持时间顺序）
  const mergeIncomingMessages = async (list: any[], roomId: number, snapshotEditSeq = 0) => {
    const state = messageResyncState
    const mappedMessages = list.map(mapApiMessage)
    await decryptMappedMessages(roomId, mappedMessages)
    if (workspaceDisposed || state !== messageResyncState || currentRoom.value?.id !== roomId) return
    const additions: ChatMessageItem[] = []
    const seenIds = new Set<string>()
    for (const mapped of mappedMessages) {
      const key = String(mapped.id)
      if (seenIds.has(key) || chatStore.isMessageRemoved(key)) continue
      seenIds.add(key)
      const current = findLocalMessage(key)
      if (current) {
        mergeMessageSnapshot(current, mapped, snapshotEditSeq)
        if (!current.isOwn && mapped.isRead) chatStore.markMessageAsRead(Number(current.id))
        continue
      }
      additions.push(mapped)
    }
  
    // 自己正在上传的媒体消息：服务端已落库但本地临时消息尚未换真实 ID 时，
    // 轮询/同步会把同一条消息再加一遍（表现为发送图片自己看到两次），这里跳过，等上传回包后再对账。
    for (let i = additions.length - 1; i >= 0; i--) {
      const add = additions[i]
      if (!add.isOwn || add.type === 'text' || add.type === 'system') continue
      const pending = chatStore.messages.some(
        m => m.isOwn && m.status === 'sending' && m.type === add.type && typeof m.id === 'string' && String(m.id).startsWith('temp_')
      )
      if (pending) additions.splice(i, 1)
    }
  
    if (additions.length > 0) {
      additions.sort(byMessageTime)
      const unreadAdditions = additions.filter((m) => !m.isOwn && !m.isRead && m.type !== 'system')
      isMergingRemoteMessages = true
      try {
        additions.forEach((m) => {
          m.isNew = false
          chatStore.addMessage(m)
        })
        chatStore.sortMessages()
      } finally {
        resetMergeFlagAfterFlush()
      }
      observeUnreadAfterRender(additions)

      if (isAtBottom.value) {
        nextTick(() => messageListRef.value?.scrollToBottom(true))
      } else {
        newMessageCount.value += unreadAdditions.length
      }
    }
  }
  
  const compareMessageCursors = (left: MessageCursor, right: MessageCursor) => {
    if (left.beforeTime !== right.beforeTime) return left.beforeTime < right.beforeTime ? -1 : 1
    return left.beforeId - right.beforeId
  }

  const messagePageBounds = (batch: MessageListResponse['data']['messages']) => {
    let oldest: MessageCursor | undefined
    let latest: MessageCursor | undefined
    for (const message of batch) {
      const cursor = { beforeTime: message.time, beforeId: Number(message.id) }
      if (!oldest || compareMessageCursors(cursor, oldest) < 0) oldest = cursor
      if (!latest || compareMessageCursors(cursor, latest) > 0) latest = cursor
    }
    return oldest && latest ? { oldest, latest } : undefined
  }

  const RESYNC_MAX_PAGES = 50
  const RESYNC_RETRY_BASE_MS = 2000
  const RESYNC_RETRY_MAX_MS = 30000
  const RESYNC_MAX_RETRIES = 5
  const DELETION_CHECK_BATCH_SIZE = 200
  let resyncContinuationTimer: ReturnType<typeof setTimeout> | null = null
  let joinResyncTimer: ReturnType<typeof setTimeout> | null = null
  const clearJoinResync = () => {
    if (joinResyncTimer) clearTimeout(joinResyncTimer)
    joinResyncTimer = null
  }

  const collectMessageIdsForDeletionCheck = (roomId: number) => {
    const ids = new Set<number>()
    for (const message of chatStore.messages) {
      const id = Number(message.realId ?? message.id)
      if ((message.serverTime || Number(message.roomId) === roomId || message.realId)
        && Number.isSafeInteger(id) && id > 0) ids.add(id)
      if (message.replyTo && !message.replyTo.deleted) {
        const quotedId = Number(message.replyTo.message_id)
        if (Number.isSafeInteger(quotedId) && quotedId > 0) ids.add(quotedId)
      }
    }
    return [...ids]
  }

  const clearResyncTimers = () => {
    clearJoinResync()
    clearResyncContinuation()
  }

  const clearResyncContinuation = () => {
    if (resyncContinuationTimer) {
      clearTimeout(resyncContinuationTimer)
      resyncContinuationTimer = null
    }
  }

  const scheduleResyncContinuation = (delay: number) => {
    clearResyncContinuation()
    resyncContinuationTimer = setTimeout(() => {
      resyncContinuationTimer = null
      void resyncMessages(false)
    }, delay)
  }

  const hasPendingResync = (state: MessageResyncState) =>
    state.checkLatest || state.gaps.length || state.checkDeleted || state.pendingIds?.length

  const resyncMessages = async (checkLatest = true, checkDeleted = false) => {
    const state = messageResyncState
    if (!state || currentRoom.value?.id !== state.roomId) return
    if (checkLatest) state.checkLatest = true
    if (checkDeleted) state.checkDeleted = true
    if (!wsStore.isAuthed || state.running || messagesLoading.value || !hasPendingResync(state)) return
    if (resyncContinuationTimer) {
      // 内部续拉仍遵守退避；但页面回前台、重连、手动刷新等显式触发应立即重试，不能等旧退避计时。
      if (!checkLatest && !checkDeleted) return
      clearResyncContinuation()
    }
    if (checkLatest) state.failureCount = 0

    const { roomId } = state
    const isCurrent = () => messageResyncState === state && currentRoom.value?.id === roomId
    let requests = 0
    state.running = true
    try {
      while (requests < RESYNC_MAX_PAGES && (state.checkLatest || state.gaps.length)) {
        const gap = state.checkLatest ? undefined : state.gaps[0]
        state.checkLatest = false
        const snapshotEditSeq = chatStore.currentEditSequence()
        const result = await getMessageList(roomId, 1, 100, undefined, gap?.cursor)
        if (!isCurrent()) return
        if (result?.code !== 0 || !result.data) throw new Error('消息补拉失败')
        requests++

        const { messages: batch, has_more: hasMore } = result.data
        const bounds = messagePageBounds(batch)
        await mergeIncomingMessages(batch, roomId, snapshotEditSeq)
        if (!isCurrent()) return
        if (gap) {
          if (bounds && hasMore && (!gap.through || compareMessageCursors(bounds.oldest, gap.through) > 0)) {
            gap.cursor = bounds.oldest
          } else {
            state.gaps.shift()
          }
        } else if (bounds && (!state.latest || compareMessageCursors(bounds.latest, state.latest) > 0)) {
          if (state.initialized && state.latest && hasMore && compareMessageCursors(bounds.oldest, state.latest) > 0) {
            state.gaps.push({ cursor: bounds.oldest, through: state.latest })
          }
          state.latest = bounds.latest
        }
        if (!state.initialized) {
          hasMoreMessages.value = hasMore
          state.initialized = true
        } else if (!gap && currentPage.value === 1) {
          // 房间曾被清空时首次加载为空；离线期间重新积累超过一页后仍应恢复“加载更早消息”。
          hasMoreMessages.value = hasMore
        }
      }

      if (state.checkDeleted) {
        state.pendingIds = collectMessageIdsForDeletionCheck(roomId)
        state.checkDeleted = false
      }
      while (requests < RESYNC_MAX_PAGES && state.pendingIds?.length) {
        const ids = state.pendingIds.slice(-DELETION_CHECK_BATCH_SIZE)
        const deletionRevision = state.deletionRevision
        const result = await getMissingMessageIds(roomId, ids)
        if (!isCurrent()) return
        if (deletionRevision !== state.deletionRevision) {
          state.checkDeleted = true
          return
        }
        if (result?.code !== 0 || !Array.isArray(result.data?.missing_ids)) {
          throw new Error('消息删除状态校验失败')
        }
        const requested = new Set(ids)
        for (const id of result.data.missing_ids) {
          if (requested.has(Number(id))) chatStore.removeMessage(Number(id))
        }
        state.pendingIds.length -= ids.length
        requests++
      }
      state.failureCount = 0
    } catch {
      if (!isCurrent()) return
      state.checkLatest = true
      state.failureCount = (state.failureCount || 0) + 1
    } finally {
      state.running = false
      const failures = state.failureCount || 0
      if (isCurrent() && hasPendingResync(state) && failures <= RESYNC_MAX_RETRIES) {
        if (failures) {
          const delay = Math.min(RESYNC_RETRY_BASE_MS * 2 ** (failures - 1), RESYNC_RETRY_MAX_MS)
          scheduleResyncContinuation(delay)
        } else if (requests >= RESYNC_MAX_PAGES) {
          scheduleResyncContinuation(RESYNC_RETRY_BASE_MS)
        } else {
          void resyncMessages(false)
        }
      }
    }
  }
  
  const handleLoadMore = async () => {
    const state = messageResyncState
    if (!state || currentRoom.value?.id !== state.roomId || loadingMoreMessages.value || !hasMoreMessages.value) {
      return
    }
  
    loadingMoreMessages.value = true
    isLoadingHistory.value = true // 设置标志位
  
    // 记录加载前的滚动高度
    const container = messageListRef.value?.$el as HTMLElement
    const oldScrollHeight = container?.scrollHeight || 0
    const { roomId } = state
    const isCurrent = () => messageResyncState === state && currentRoom.value?.id === roomId

    try {
      // 以本地最早一条服务端消息为游标往前翻，翻页期间的新消息不会造成重复
      const cursorMessage = chatStore.messages.find(message =>
        message.serverTime && Number.isFinite(Number(message.id))
      )
      const cursor: MessageCursor | undefined = cursorMessage
        ? { beforeTime: cursorMessage.serverTime!, beforeId: Number(cursorMessage.id) }
        : undefined
      const result = await getMessageList(roomId, 1, 100, undefined, cursor)
      if (!isCurrent()) return
      if (result.code === 0 && result.data) {
        const convertedMessages: ChatMessageItem[] = result.data.messages.map(mapApiMessage)
        await decryptMappedMessages(roomId, convertedMessages)
        if (!isCurrent()) return
  
        currentPage.value += 1
        isMergingRemoteMessages = true
        try {
          chatStore.prependMessages(convertedMessages)
        } finally {
          resetMergeFlagAfterFlush()
        }
        hasMoreMessages.value = result.data.has_more
  
        // 恢复滚动位置（保持在原来的消息位置）
        await nextTick()
        if (!isCurrent()) return
        if (container) container.scrollTop = container.scrollHeight - oldScrollHeight
        const newIds = convertedMessages
          .filter(msg => !msg.isOwn && msg.type !== 'system' && !chatStore.isMessageRemoved(msg.id))
          .map(msg => Number(msg.id))
        messageListRef.value?.observeMessagesBatch(newIds)
      }
    } catch (error) {
      if (isCurrent()) console.error('加载更多消息失败:', error)
    } finally {
      if (isCurrent()) {
        isLoadingHistory.value = false
        loadingMoreMessages.value = false
      }
    }
  }
  
  // ==================== 创建房间 ====================
  const createRoomVisible = ref(false)
  const createRoomLoading = ref(false)
  const createRoomForm = reactive({
    name: '',
    description: '',
    password: '',
    avatar: 'auto',
    private: false,
    room_type: 'chat' as 'chat' | 'karaoke'
  })
  
  const handleCreateRoom = () => {
    createRoomVisible.value = true
  }
  
  const resetCreateRoomForm = () => {
    createRoomVisible.value = false
    createRoomForm.name = ''
    createRoomForm.description = ''
    createRoomForm.password = ''
    createRoomForm.avatar = 'auto'
    createRoomForm.private = false
    createRoomForm.room_type = 'chat'
  }
  
  const submitCreateRoom = async () => {
    if (!createRoomForm.name.trim()) {
      message.warning('请输入房间名称')
      return
    }
  
    createRoomLoading.value = true
    try {
      const params: CreateRoomParams = {
        name: createRoomForm.name.trim(),
        description: createRoomForm.description.trim(),
        room_type: KARAOKE_ENABLED ? createRoomForm.room_type : 'chat',
        avatar: createRoomForm.avatar,
      }
  
      if (createRoomForm.password.trim()) {
        params.password = createRoomForm.password.trim()
      }

      params.private = params.room_type === 'chat' && createRoomForm.private ? 1 : 0
  
      const result = await createRoom(params)
      if (result.code === 0) {
        message.success('房间创建成功')
        const createdId = Number(result.data?.id || 0)
        createRoomVisible.value = false
        resetCreateRoomForm()
        // 刷新房间列表
        await loadUserRooms()
        // 新建的是 K 歌房：直接进入，省掉再点一次
        const created = roomList.value.find((r: any) => Number(r.id) === createdId)
        if (created && created.room_type === 'karaoke') {
          await handleSelectRoom(created)
        }
      } else {
        message.error(result.msg || '创建房间失败')
      }
    } catch (error: any) {
      message.error(error.message || '创建房间失败')
    } finally {
      createRoomLoading.value = false
    }
  }
  
  // ==================== 加入房间 ====================
  const joinRoomVisible = ref(false)
  const joinRoomLoading = ref(false)
  const joinRoomForm = reactive({
    roomId: '',
    password: ''
  })
  
  // 编辑消息弹窗
  const editMessageVisible = ref(false)
  const editMessageLoading = ref(false)
  const editMessageForm = reactive({
    messageId: 0,
    content: ''
  })
  
  const handleJoinRoom = () => {
    joinRoomVisible.value = true
  }
  
  const resetJoinRoomForm = () => {
    joinRoomVisible.value = false
    joinRoomForm.roomId = ''
    joinRoomForm.password = ''
  }
  
  const submitJoinRoom = async () => {
    if (!joinRoomForm.roomId.trim()) {
      message.warning('请输入房间ID')
      return
    }
  
    joinRoomLoading.value = true
    try {
      const params: JoinRoomParams = {
        room_id: parseInt(joinRoomForm.roomId.trim())
      }
  
      if (joinRoomForm.password.trim()) {
        params.password = joinRoomForm.password.trim()
      }
  
      const result = await joinRoom(params)
      if (result.code === 0) {
        message.success('加入房间成功')
        joinRoomVisible.value = false
        resetJoinRoomForm()
        // 刷新房间列表
        await loadUserRooms()
      } else {
        message.error(result.msg || '加入房间失败')
      }
    } catch (error: any) {
      message.error(error.message || '加入房间失败')
    } finally {
      joinRoomLoading.value = false
    }
  }
  
  // ==================== 房间操作 ====================
  
  const toggleTheme = () => {
    // 使用 composable 切换深色模式（会自动更新 html 元素的 class）
    toggleDarkMode()
  }

  let roomSelectionSeq = 0
  
  const handleSelectRoom = async (
    room: any,
    options: { restoreTab?: AppTabKey; openChat?: boolean } = {}
  ) => {
    if (workspaceDisposed) return
    if (!room || !room.id) {
      console.error('房间信息无效:', room)
      return
    }
    // 用户已经明确选房，后续迟到的首屏恢复任务不再抢占界面。
    pendingInitialRestore = false
  
    const selectionSeq = ++roomSelectionSeq
    const roomId = typeof room.id === 'string' ? parseInt(room.id) : room.id
  
    // 离开旧房间前先退出 K 歌房麦位
    if (currentRoom.value?.id && currentRoom.value.id !== roomId) {
      karaokeStore.exitRoom()
    }
  
    // 切换房间：重置一起听本地状态，避免上个房间的面板/邀请残留（跨房间泄漏）
    if (currentRoom.value?.id && currentRoom.value.id !== roomId) {
      listenStore.reset()
    }
  
    // 切换房间时，从已显示通知的记录中移除当前房间
    // 这样切回来时可以再次显示通知
    if (currentRoom.value?.id) {
      shownBondNotificationRooms.delete(currentRoom.value.id)
      
      // 重置亲密度相关状态
      intimacyStore.resetInteraction()
      showIntimacyPanel.value = false
      clearBondNotification()
    }
  
    // 切换房间时重置人数为0，等待WebSocket更新
    currentRoom.value = {
      ...room,
      id: roomId,
      totalUsers: 0,
      onlineUsers: 0,
      isPrivate: room.private === 1,
      roomType: room.room_type === 'karaoke' ? 'karaoke' : 'chat',
      isKaraoke: room.room_type === 'karaoke'
    }
  
    localStorage.setItem('currentRoomId', String(roomId))
    activeTab.value = options.restoreTab ?? 'messages'
    if (isMobile.value) mobileChatOpen.value = options.openChat ?? true
    persistShellState()

    if (KARAOKE_ENABLED && room.room_type === 'karaoke') {
      karaokeStore.enterRoom(roomId)
    } else {
      karaokeStore.exitRoom()
    }
  
    // 加载房间消息
    await loadRoomMessages(roomId)
    if (workspaceDisposed || selectionSeq !== roomSelectionSeq || currentRoom.value?.id !== roomId) return
  
    // 获取房间人数（仅获取总人数，在线人数等WebSocket更新）
    try {
      const result = await getRoomUserCount(roomId)
      if (workspaceDisposed || selectionSeq !== roomSelectionSeq || currentRoom.value?.id !== roomId) return
      if (result.code === 0) {
        currentRoom.value.totalUsers = result.data.total_count
        // 刷新页面时，使用HTTP返回的在线人数
        // 如果HTTP返回0，至少显示1（自己）
        currentRoom.value.onlineUsers = Math.max(1, result.data.online_count)
      }
    } catch (error) {
      console.error('获取房间人数失败:', error)
    }
  
    // 只有确认房间有两名有效成员时才加载亲密度，避免成员尚未恢复时制造 400 错误。
    if (room.private === 1 && Number(currentRoom.value.totalUsers || 0) === 2) {
      await intimacyStore.loadIntimacyInfo(roomId)
    } else {
      intimacyStore.clearIntimacy()
    }
    if (workspaceDisposed || selectionSeq !== roomSelectionSeq || currentRoom.value?.id !== roomId) return
  
    // 确保连接正在建立/已认证，并登记目标房间；即使当前断线，auth_success 后会自动重新 join。
    wsStore.connect()
    enterRoom(roomId)

    // 等待 WebSocket 更新在线人数后，检查是否需要启动亲密度互动
    if (roomIntimacyCheckTimer) clearTimeout(roomIntimacyCheckTimer)
    roomIntimacyCheckTimer = setTimeout(() => {
      roomIntimacyCheckTimer = null
      if (selectionSeq === roomSelectionSeq &&
          isRoomVisible.value &&
          currentRoom.value?.id === roomId &&
          currentRoom.value.isPrivate &&
          intimacyStore.currentIntimacy &&
          currentRoom.value.totalUsers === 2 &&
          currentRoom.value.onlineUsers === 2) {
        intimacyStore.startInteraction()

        // 检查是否需要显示羁绊通知（切换回房间时，如果两人都在线且未显示过）
        if (!shownBondNotificationRooms.has(roomId)) {
          const showBondEffect = localStorage.getItem('intimacy_show_bond_effect')
          if (showBondEffect !== '0') {
            if (bondNotificationTimer) {
              clearTimeout(bondNotificationTimer)
            }
            bondNotificationTimer = setTimeout(() => {
              if (!isRoomVisible.value) return
              showBondNotification.value = true
              shownBondNotificationRooms.add(roomId)
            }, 500)
          }
        }
      }
    }, 300)
  
    // 设置 chatStore 的当前房间并同步锁定状态
    chatStore.setCurrentRoom({
      id: roomId,
      name: room.name,
      isLocked: room.lock === 1,
      onlineUsers: currentRoom.value.onlineUsers,
      totalUsers: currentRoom.value.totalUsers,
      isPrivate: room.private === 1
    })
  
    // 更新软删除消息数量（仅管理员需要）
    if (userStore.isAdmin) {
      await updateDeletedCount()
    }
  }
  
  // 刷新：重载房间列表 + 当前房间消息
  const handleRefresh = async () => {
    if (workspaceDisposed || manualRefreshPending) return
    manualRefreshPending = true
    const roomId = currentRoom.value?.id
    try {
      await Promise.all([
        loadUserRooms(),
        roomId && loadRoomMessages(roomId, { preserve: true, checkDeleted: true }),
        roomId && userStore.isAdmin && updateDeletedCount(),
      ])
    } finally {
      manualRefreshPending = false
    }
  }
  
  const handleLeaveRoomAction = async (room: any) => {
    try {
      const result = await leaveRoom(room.id)
      if (workspaceDisposed) return
      if (result.code === 0) {
        message.success('已退出房间')
        const leavingCurrentRoom = currentRoom.value?.id === room.id
        resetRoomUnreadRetry(room.id)
        pendingRoomUnreadCounts.delete(room.id)
        roomUnreadRevisions.delete(room.id)
        roomUnreadQuerySeq.delete(room.id)
        if (leavingCurrentRoom) {
          wsStore.leaveRoomChannel()
          messageLoadSeq++
          messageResyncState = undefined
          currentRoom.value = null
          loadedMessagesRoomId = 0
          mobileChatOpen.value = false
          messagesLoading.value = false
          loadingMoreMessages.value = false
          hasMoreMessages.value = false
          newMessageCount.value = 0
          ownSentMessageCount.value = 0
          clearBondNotification()
          clearResyncTimers()
          if (roomIntimacyCheckTimer) {
            clearTimeout(roomIntimacyCheckTimer)
            roomIntimacyCheckTimer = null
          }
          localStorage.removeItem('currentRoomId')
          persistShellState()
          chatStore.setCurrentRoom(null)
          chatStore.clearMessages()
        }
        await loadUserRooms()
      } else {
        message.error(result.msg || '退出房间失败')
      }
    } catch (error: any) {
      message.error(error.message || '退出房间失败')
    }
  }
  
  // ==================== 房间管理操作 ====================
  
  // 锁定/解锁房间
  const handleToggleLock = async () => {
    if (!currentRoom.value) return
  
    const newLockStatus = currentRoom.value.lock === 1 ? 0 : 1
    const actionText = newLockStatus === 1 ? '锁定' : '解锁'
  
    try {
      const result = await toggleRoomLockApi(currentRoom.value.id, newLockStatus)
      if (result.code === 0) {
        message.success(`房间已${actionText}`)
        currentRoom.value.lock = newLockStatus
  
        // 通过 WebSocket 广播锁定状态变化
        toggleRoomLock(newLockStatus === 1)
      } else {
        message.error(result.msg || `${actionText}失败`)
      }
    } catch (error: any) {
      message.error(error.message || `${actionText}失败`)
    }
  }

  const roomAvatarUpdating = ref(false)
  const handleRoomAvatarChange = async (avatar: string) => {
    const roomId = Number(currentRoom.value?.id || 0)
    if (!roomId || roomAvatarUpdating.value || avatar === currentRoom.value?.avatar) return
    roomAvatarUpdating.value = true
    try {
      const result = await setRoomAvatarApi(roomId, avatar)
      if (result.code !== 0) {
        if (!workspaceDisposed) message.error(result.msg || '房间头像更新失败')
        return
      }
      if (!workspaceDisposed && Number(currentRoom.value?.id) === roomId) {
        currentRoom.value.avatar = result.data?.avatar || avatar
        const listed = roomList.value.find((item: any) => Number(item.id) === roomId)
        if (listed) listed.avatar = currentRoom.value.avatar
        if (wsStore.isAuthed) wsStore.broadcastRoomAvatarChanged(currentRoom.value.avatar)
        message.success('房间头像已更新')
      }
    } catch (error: any) {
      if (!workspaceDisposed) message.error(error?.message || '房间头像更新失败')
    } finally {
      roomAvatarUpdating.value = false
    }
  }

  // 设置/取消亲密房间（仅房间创建者）
  const handleTogglePrivate = async () => {
    const room = currentRoom.value
    if (!room?.id) return

    const currentlyPrivate = !!(room.isPrivate || room.private === 1)
    const nextPrivate: 0 | 1 = currentlyPrivate ? 0 : 1

    if (nextPrivate === 1 && Number(room.totalUsers || 0) > 2) {
      message.warning('当前房间成员超过 2 人，无法设为亲密房间')
      return
    }

    try {
      const result = await toggleRoomPrivateApi(room.id, nextPrivate)
      if (result.code === 0) {
        const applied = Number(result.data?.private ?? nextPrivate) === 1
        room.private = applied ? 1 : 0
        room.isPrivate = applied

        const targetInList = roomList.value.find((item: any) => Number(item.id) === Number(room.id))
        if (targetInList) {
          targetInList.private = applied ? 1 : 0
          targetInList.isPrivate = applied
        }

        chatStore.setCurrentRoom({
          id: room.id,
          name: room.name,
          isLocked: room.lock === 1,
          onlineUsers: room.onlineUsers || 0,
          totalUsers: room.totalUsers || 0,
          isPrivate: applied
        })

        if (applied) {
          if (Number(room.totalUsers) === 2) {
            await intimacyStore.loadIntimacyInfo(room.id)
            if (isRoomVisible.value && Number(room.onlineUsers) === 2 && intimacyStore.currentIntimacy) {
              intimacyStore.startInteraction()
            }
          } else {
            intimacyStore.clearIntimacy()
          }
        } else {
          intimacyStore.resetInteraction()
          intimacyStore.clearIntimacy()
          clearBondNotification()
          showNotesPanel.value = false
        }

        message.success(result.msg || (applied ? '已设为亲密房间' : '已取消亲密房间'))
      } else {
        message.error(result.msg || '操作失败')
      }
    } catch (error: any) {
      message.error(error?.response?.data?.msg || error?.message || '操作失败')
    }
  }
  
  // 清理房间消息
  const handleClearRoom = async (hardDelete: boolean, options?: ClearRoomMessageOptions) => {
    const roomId = currentRoom.value?.id
    if (!roomId) return

    if (hardDelete && deletedCount.value === 0) {
      message.info('没有可物理清理的软删除消息')
      return
    }

    const actionText = hardDelete ? '清理已软删除消息' : '软清空正常消息'
  
    Modal.confirm({
      title: hardDelete ? '确认物理清理已软删除消息？' : '确认软清空正常消息？',
      content: hardDelete
        ? '只会永久删除已经焚毁或软删除的消息，以及这些消息关联的文件；正常消息不受影响，清理后无法恢复。'
        : '会把当前所有正常消息标记为软删除（来源：软清空）；已有的焚毁和撤回记录保持不变。之后可在消息管理里按类别恢复或清理。',
      okText: '确认',
      okType: hardDelete ? 'danger' : 'primary',
      cancelText: '取消',
      onOk: async () => {
        try {
          const result = await clearRoomMessages(roomId, hardDelete, options)
          if (result.code === 0) {
            const affected = Number(result.data?.deleted_messages) || 0
            if (affected === 0) message.info(result.msg || `没有可处理的${hardDelete ? '软删除' : '正常'}消息`)
            else message.success(`${actionText}成功，共处理 ${affected} 条消息`)
            // 物理清理只移除已不可见的软删除记录，正常消息不变，因此不向其他客户端广播“整房清空”。
            if (affected > 0 && !hardDelete && Number(wsStore.currentRoomId) === roomId) {
              wsStore.broadcastRoomCleared(false)
            }
            if (currentRoom.value?.id !== roomId) return
            await loadRoomMessages(roomId)
            if (currentRoom.value?.id === roomId) await updateDeletedCount()
          } else {
            message.error(result.msg || `${actionText}失败`)
          }
        } catch (error: any) {
          message.error(error.message || `${actionText}失败`)
        }
      }
    })
  }
  
  // 批量恢复软清空消息（不包含主动焚毁/撤回）
  const handleRestoreRoom = async () => {
    const roomId = currentRoom.value?.id
    if (!roomId) return
  
    if (softClearCount.value === 0) {
      message.info('没有可恢复的软清空消息')
      return
    }
  
    Modal.confirm({
      title: '确认恢复软清空消息？',
      content: `将恢复 ${softClearCount.value} 条软清空消息，不会恢复主动焚毁或撤回的消息。`,
      okText: '确认',
      cancelText: '取消',
      onOk: async () => {
        try {
          const result = await restoreRoomMessages(roomId, 'soft_clear')
          if (result.code === 0) {
            message.success(`恢复成功，共恢复 ${result.data.restored_messages} 条消息`)
            chatStore.allowAllRestoredMessages()
  
            if (Number(wsStore.currentRoomId) === roomId) broadcastRestoreRoom()
            if (currentRoom.value?.id !== roomId) return
            await loadRoomMessages(roomId)
            if (currentRoom.value?.id === roomId) await updateDeletedCount()
          } else {
            message.error(result.msg || '恢复失败')
          }
        } catch (error: any) {
          message.error(error.message || '恢复失败')
        }
      }
    })
  }

  // 消息管理二级面板完成删除/恢复/清理后同步当前聊天界面与统计
  const handleMessageManagerChanged = async (change: MessageManagerChange) => {
    const roomId = currentRoom.value?.id
    if (!roomId) return

    if (change.operation === 'restore') {
      chatStore.allowRestoredMessages(change.ids)
    } else if (change.operation === 'restore_soft_clear') {
      chatStore.allowAllRestoredMessages()
    }

    if (Number(wsStore.currentRoomId) === roomId) {
      if (change.operation === 'soft_clear') {
        wsStore.broadcastRoomCleared(false)
      } else if (change.operation === 'restore_soft_clear') {
        broadcastRestoreRoom()
      }
    }

    await Promise.all([loadRoomMessages(roomId), loadUserRooms()])
  }
  
  // 更新软删除消息分类数量
  const scheduleDeletedCount = () => {
    if (workspaceDisposed || !userStore.isAdmin) return
    clearTimeout(deletedStatsTimer)
    deletedStatsTimer = setTimeout(updateDeletedCount, 200)
  }

  const updateDeletedCount = async () => {
    if (workspaceDisposed || !userStore.isAdmin) return
    clearTimeout(deletedStatsTimer)
    const seq = ++deletedStatsSeq
    const roomId = currentRoom.value?.id
    if (!roomId) return
  
    try {
      const result = await getDeletedMessagesCount(roomId)
      if (!workspaceDisposed && seq === deletedStatsSeq && result.code === 0 && currentRoom.value?.id === roomId) {
        const data = result.data
        deletedStats.value = {
          count: Number(data.count) || 0,
          active: Number(data.active) || 0,
          soft_clear: Number(data.soft_clear) || 0,
          burn: Number(data.burn) || 0,
          recall: Number(data.recall) || 0,
          admin_delete: Number(data.admin_delete) || 0,
          legacy: Number(data.legacy) || 0,
          other_deleted: Number(data.other_deleted) || 0
        }
      }
    } catch (error) {
      console.error('获取软删除消息数量失败:', error)
    }
  }
  
  // ==================== 消息操作 ====================
  
  // 处理滚动位置变化
  const handleScrollChange = (atBottom: boolean) => {
    isAtBottom.value = atBottom
    // 如果滚动到底部，清除所有计数
    if (atBottom) {
      newMessageCount.value = 0
      ownSentMessageCount.value = 0
      // 角标由已读回执和 room_read_sync 更新，滚动本身不能判定已读。
    }
  }
  
  // 点击新消息提示，滚动到底部
  const handleScrollToNewMessage = () => {
    newMessageCount.value = 0
    ownSentMessageCount.value = 0
    nextTick(() => {
      messageListRef.value?.scrollToBottomWithHistory(true)
    })
  }
  
  // 语音通话：从消息菜单发起
  const handleVoiceCall = async (payload: { userId: number; nickname: string; avatar?: string }) => {
    handleCancelRecording()
    if (!wsStore.isAuthed) {
      message.warning('连接尚未就绪，请稍后再试')
      return
    }
    if (payload.userId === userStore.userInfo?.id) {
      message.warning('不能呼叫自己')
      return
    }
    await voiceCallStore.startCall(payload.userId, payload.nickname, payload.avatar)
  }
  
  // 语音通话：从附件面板发起（房间内选在线用户）
  const handleAttachVoiceCall = async () => {
    handleCancelRecording()
    if (!wsStore.isAuthed) {
      message.warning('连接尚未就绪，请稍后再试')
      return
    }
    const me = userStore.userInfo?.id
    const users = (wsStore.onlineUsers || [])
      .filter((u: any) => Number(u.user_id) !== Number(me))
      .map((u: any) => ({ userId: Number(u.user_id), nickname: u.nick_name || u.nickname || '用户', avatar: u.avatar || '' }))
  
    if (users.length === 0) {
      message.warning('房间内没有其他在线用户')
      return
    }
    // 房间里只有一个人可呼 → 直接拨
    await voiceCallStore.startCall(users[0].userId, users[0].nickname, users[0].avatar)
  }
  
  // 一起听：从音频播放器发起同步邀请
  const handleAudioSync = (payload: { src: string; name: string; position: number; playing: boolean; duration: number }) => {
    if (!payload.src) {
      message.warning('该音频暂不可用于一起听')
      return
    }
    if (!currentRoom.value?.id) {
      message.warning('请先进入房间')
      return
    }
    if (!wsStore.isAuthed) {
      message.warning('连接尚未就绪，请稍后再试')
      return
    }
    if (listenStore.active || listenStore.pending) {
      message.info('已在一起听中')
      return
    }
    listenStore.invite({
      audioUrl: payload.src,
      audioName: payload.name || '音频',
      audioDuration: payload.duration || 0,
      position: payload.position,
      playing: payload.playing
    })
  }
  
  // ==================== 消息发送 ====================

  const canWriteServerEncryptedMessage = async (roomId: number) => {
    if (!roomId) {
      message.warning('请先选择房间')
      return false
    }
    try {
      await assertServerMessageEncryption(roomId)
      if (workspaceDisposed) return false
      if (currentRoom.value?.id !== roomId) {
        message.warning('已切换房间，本次消息未发送')
        return false
      }
      return true
    } catch {
      if (!workspaceDisposed) message.error('消息加密尚未生效，暂时不能发送')
      return false
    }
  }

  // 状态检查、上传和广播之间可能切换房间。请求固定使用发起时的房间。
  const stillInRoom = (roomId: number) => !workspaceDisposed && currentRoom.value?.id === roomId
  
  const handleSendMessage = async (text: string) => {
    const roomId = currentRoom.value?.id
    if (!userStore.userInfo) {
      message.error('请先登录')
      return
    }
  
    // 保存引用信息（发送后清除）
    const currentReplyTo = replyToMessage.value
    if (!await canWriteServerEncryptedMessage(roomId) || !stillInRoom(roomId)) return
    // 先添加到本地消息列表（显示发送中状态）
    const tempId = Date.now()
    const animKey = `anim-${tempId}`  // 动画key，不会被修改
    const newMessage: ChatMessageItem = {
      id: tempId,
      type: 'text',
      text,
      time: new Date(),
      isOwn: true,
      sender: {
        id: userStore.userInfo.id,
        nickname: userStore.userInfo.nick_name,
        avatar: userStore.userInfo.avatar
      },
      username: userStore.userInfo.nick_name,
      status: 'sending',
      isNew: true,
      animationKey: animKey,  // 用于动画的唯一标识
      // 如果有引用，添加到本地消息
      replyTo: currentReplyTo ? {
        message_id: currentReplyTo.id,
        content: getReplyPreviewText(currentReplyTo),
        nickname: currentReplyTo.sender?.nickname || '用户',
        user_id: currentReplyTo.sender?.id,
        message_type: getMessageTypeNumber(currentReplyTo.type),
        deleted: false
      } : undefined
    }
  
    chatStore.addMessage(newMessage)
  
    // 清除引用状态
    replyToMessage.value = null
  
    // 只有在底部时才自动滚动
    if (isAtBottom.value) {
      nextTick(() => {
        messageListRef.value?.scrollToBottom(true)
      })
    }
  
    try {
      // 通过 HTTP API 发送消息（带引用参数）
      const result = await sendTextMessage(
        roomId,
        text,
        currentReplyTo ? Number(currentReplyTo.id) : undefined
      )
  
      if (workspaceDisposed) return
      if (result.code === 0 && result.data) {
        // 更新消息ID和状态（统一：id 换真实值 + 记录 realId，供去重与焚毁/引用使用）
        const msg = chatStore.messages.find(m => m.id === tempId)
        if (msg) {
          msg.id = result.data.id
          ;(msg as any).realId = Number(result.data.id)
          applyServerMessageTime(msg, result.data)
          msg.status = 'sent'
        }
  
        // 私密房间：处理亲密度信息（注意：intimacy在result根级别，不是result.data下）
        if (stillInRoom(roomId) && currentRoom.value?.isPrivate && result.intimacy && result.intimacy.code === 0) {
          
          // 更新亲密度 store（即时刷新消息记录和经验值）
          intimacyStore.updateIntimacyFromMessage(result.intimacy.data)
          
          // 触发爱心飘出动画
          triggerFloatingHearts()
        }
  
        // 通过 WebSocket 广播消息给其他用户（携带亲密度信息）
        broadcastMessage({
          message_id: Number(result.data.id),
          message_type: 'text',
          content: text,
          reply_to: currentReplyTo ? {
            message_id: Number(currentReplyTo.id),
            // 使用与后端一致的预览文本：图片/视频/文件显示 [图片]/[视频]/[文件]，避免把 URL 当正文
            content: getReplyPreviewText(currentReplyTo),
            user_id: currentReplyTo.sender?.id || 0,
            nickname: currentReplyTo.sender?.nickname || currentReplyTo.username || '用户',
            message_type: getMessageTypeNumber(currentReplyTo.type),
            deleted: false
          } : undefined,
          intimacy: result.intimacy?.data // 只传递data部分，不传递整个intimacy对象
        })
  
        // 如果不在底部，增加已发送计数
        if (stillInRoom(roomId) && !isAtBottom.value) {
          ownSentMessageCount.value++
        }
      } else {
        // 发送失败
        chatStore.updateMessageStatus(tempId, 'failed')
        message.error(result.msg || '发送失败')
      }
    } catch (error: any) {
      chatStore.updateMessageStatus(tempId, 'failed')
      message.error(error.message || '发送失败')
    }
  }
  
  const handleSendImage = async (file: File) => {
    const roomId = currentRoom.value?.id
    if (!await canWriteServerEncryptedMessage(roomId) || !stillInRoom(roomId)) return
  
    // 生成临时消息ID
    const tempId = `temp_${Date.now()}`
  
    // 创建临时图片URL用于预览
    const tempImageUrl = URL.createObjectURL(file)
  
    // 初始化上传进度
    uploadProgress.value[tempId] = 0
  
    // 添加临时消息到列表（占位）
    const tempMessage: ChatMessageItem = {
      id: tempId,
      type: 'image',
      text: '',
      time: new Date(),
      isOwn: true,
      sender: {
        id: userStore.userInfo?.id || 0,
        nickname: userStore.userInfo?.nick_name || '我',
        avatar: userStore.userInfo?.avatar || ''
      },
      username: userStore.userInfo?.nick_name || '我',
      status: 'sending',
      imageUrl: tempImageUrl,
      isNew: true,
      animationKey: `anim-${tempId}`
    }
  
    chatStore.addMessage(tempMessage)
  
    // 只有在底部时才自动滚动
    if (isAtBottom.value) {
      nextTick(() => {
        messageListRef.value?.scrollToBottom(true)
      })
    }
  
    // 模拟上传进度（因为实际上传可能很快，模拟一个平滑的进度）
    const progressInterval = setInterval(() => {
      if (uploadProgress.value[tempId] < 85) {
        // 0-85%: 较慢增长，每次增加3-8%
        uploadProgress.value[tempId] += Math.random() * 5 + 3
        if (uploadProgress.value[tempId] > 85) {
          uploadProgress.value[tempId] = 85
        }
      } else if (uploadProgress.value[tempId] < 95) {
        // 85-95%: 非常慢的增长，每次增加0.5-2%
        uploadProgress.value[tempId] += Math.random() * 1.5 + 0.5
        if (uploadProgress.value[tempId] > 95) {
          uploadProgress.value[tempId] = 95
        }
      }
    }, 300)
  
    try {
      // 上传图片
      const result = await sendImageMessage(roomId, file)
  
      // 清除进度模拟
      clearInterval(progressInterval)
      uploadProgress.value[tempId] = 100
  
  
      if (result.code === 0 && result.data) {
        // 获取图片路径
        const imageUrl = result.data.imageUrl || result.data.image_url || result.data.content || result.data.text || ''
  
        // 拼接完整URL
        const serverUrl = import.meta.env.VITE_SERVER_URL || ''
        const fullImageUrl = imageUrl && !imageUrl.startsWith('http://') && !imageUrl.startsWith('https://')
          ? serverUrl + imageUrl
          : imageUrl
  
  
        // 立即登记真实 ID（不等 300ms 延迟），避免轮询/广播先一步把同一条消息再加一次
        {
          const pendingMsg = chatStore.messages.find(m => m.id === tempId)
          if (pendingMsg) {
            ;(pendingMsg as any).realId = Number(result.data.id)
            applyServerMessageTime(pendingMsg, result.data)
          }
        }

        // 短暂延迟后更新临时消息（让用户看到100%）
        setTimeout(() => {
          // 释放临时URL
          URL.revokeObjectURL(tempImageUrl)
  
          // 清除进度（隐藏进度遮罩）
          delete uploadProgress.value[tempId]
          if (workspaceDisposed) return
  
          // 直接更新临时消息（换真实 id，确保焚毁/引用等后续操作可用）
          const msg = chatStore.messages.find(m => m.id === tempId)
          if (msg) {
            msg.id = Number(result.data.id) // 使用真实ID，避免焚毁/引用的 Number(temp) 变 NaN
            msg.imageUrl = fullImageUrl // 更新为服务器URL
            msg.status = 'sent' // 更新状态
            msg.isNew = false; // 取消新消息标记
            // 保存真实ID到自定义属性，用于去重
            (msg as any).realId = Number(result.data.id);
          }
  
          // 私密房间：处理亲密度信息
          if (stillInRoom(roomId) && currentRoom.value?.isPrivate && result.intimacy && result.intimacy.code === 0) {
            intimacyStore.updateIntimacyFromMessage(result.intimacy.data)
            triggerFloatingHearts()
          }
  
          // 广播消息（携带图片路径和亲密度信息）
          broadcastMessage({
            message_id: Number(result.data.id),
            message_type: 'image',
            content: imageUrl,
            intimacy: result.intimacy?.data
          })
  
          // 如果不在底部，增加已发送计数
          if (stillInRoom(roomId) && !isAtBottom.value) {
            ownSentMessageCount.value++
          }
        }, 300)
      } else {
        // 发送失败，更新临时消息状态
        clearInterval(progressInterval)
        delete uploadProgress.value[tempId]
        const msg = chatStore.messages.find(m => m.id === tempId)
        if (msg) {
          msg.status = 'failed'
        }
        message.error(result.msg || result.message || '图片发送失败')
      }
    } catch (error: any) {
      // 发送失败，更新临时消息状态
      clearInterval(progressInterval)
      delete uploadProgress.value[tempId]
      const msg = chatStore.messages.find(m => m.id === tempId)
      if (msg) {
        msg.status = 'failed'
      }
  
      // 优化错误提示
      let errorMsg = '图片发送失败'
      if (error.message) {
        if (error.message.includes('timeout')) {
          errorMsg = '图片上传超时，请检查网络连接'
        } else if (error.message.includes('Network Error')) {
          errorMsg = '网络连接失败，请检查网络'
        } else {
          errorMsg = error.message
        }
      }
      message.error(errorMsg)
    }
  }
  
  const handleSendVideo = async (file: File) => {
    const roomId = currentRoom.value?.id
    if (!await canWriteServerEncryptedMessage(roomId) || !stillInRoom(roomId)) return
  
    // 生成临时消息ID
    const tempId = `temp_${Date.now()}`
  
    // 创建临时视频URL用于预览
    const tempVideoUrl = URL.createObjectURL(file)
  
    // 初始化上传进度
    uploadProgress.value[tempId] = 0
  
    // 添加临时消息到列表（占位）
    const tempMessage: ChatMessageItem = {
      id: tempId,
      type: 'video',
      text: '',
      time: new Date(),
      isOwn: true,
      sender: {
        id: userStore.userInfo?.id || 0,
        nickname: userStore.userInfo?.nick_name || '我',
        avatar: userStore.userInfo?.avatar || ''
      },
      username: userStore.userInfo?.nick_name || '我',
      status: 'sending',
      videoUrl: tempVideoUrl,
      videoThumbnail: undefined,
      videoDuration: 0,
      isNew: true,
      animationKey: `anim-${tempId}`
    }
  
    chatStore.addMessage(tempMessage)
  
    // 只有在底部时才自动滚动
    if (isAtBottom.value) {
      nextTick(() => {
        messageListRef.value?.scrollToBottom(true)
      })
    }
  
    try {
      // 小视频单请求上传，大视频由 API 层自动切为 16MB 分块并汇报真实进度。
      const result = await sendVideoMessage(roomId, file, {
        onProgress: (progress) => {
          if (uploadProgress.value[tempId] === undefined) return
          uploadProgress.value[tempId] = Math.max(
            uploadProgress.value[tempId],
            Math.min(99, progress)
          )
        }
      })
      uploadProgress.value[tempId] = 100
  
  
      if (result.code === 0 && result.data) {
        // 获取视频路径
        const videoUrl = result.data.videoUrl || result.data.video_url || result.data.content || result.data.text || ''
        const videoThumbnail = result.data.videoThumbnail || result.data.video_thumbnail || ''
        const videoDuration = result.data.videoDuration || result.data.video_duration || 0
  
  
        // 拼接完整URL
        const serverUrl = import.meta.env.VITE_SERVER_URL || ''
        const fullVideoUrl = videoUrl && !videoUrl.startsWith('http://') && !videoUrl.startsWith('https://')
          ? serverUrl + videoUrl
          : videoUrl
  
        const fullThumbnailUrl = videoThumbnail && !videoThumbnail.startsWith('http://') && !videoThumbnail.startsWith('https://')
          ? serverUrl + videoThumbnail
          : videoThumbnail
  
  
        // 立即登记真实 ID（不等 300ms 延迟），避免轮询/广播先一步把同一条消息再加一次
        {
          const pendingMsg = chatStore.messages.find(m => m.id === tempId)
          if (pendingMsg) {
            ;(pendingMsg as any).realId = Number(result.data.id)
            applyServerMessageTime(pendingMsg, result.data)
          }
        }

        // 短暂延迟后更新临时消息（让用户看到100%）
        setTimeout(() => {
          // 释放临时URL
          URL.revokeObjectURL(tempVideoUrl)
  
          // 清除进度（隐藏进度遮罩）
          delete uploadProgress.value[tempId]
          if (workspaceDisposed) return
  
          // 直接更新临时消息（换真实 id，确保焚毁/引用等后续操作可用）
          const msg = chatStore.messages.find(m => m.id === tempId)
          if (msg) {
            msg.id = Number(result.data.id) // 使用真实ID
            msg.videoUrl = fullVideoUrl // 更新为服务器URL
            msg.videoThumbnail = fullThumbnailUrl || undefined
            msg.videoDuration = videoDuration || 0
            msg.status = 'sent' // 更新状态
            msg.isNew = false; // 取消新消息标记
            // 保存真实ID到自定义属性，用于去重
            (msg as any).realId = Number(result.data.id)
          } else {
            console.warn('[视频上传] 未找到临时消息:', tempId)
          }
  
          // 私密房间：处理亲密度信息
          if (stillInRoom(roomId) && currentRoom.value?.isPrivate && result.intimacy && result.intimacy.code === 0) {
            intimacyStore.updateIntimacyFromMessage(result.intimacy.data)
            triggerFloatingHearts()
          }
  
          // 广播消息（携带视频路径和亲密度信息）
          broadcastMessage({
            message_id: Number(result.data.id),
            message_type: 'video',
            content: videoUrl,
            video_url: videoUrl,
            video_thumbnail: videoThumbnail || undefined,
            video_duration: videoDuration || undefined,
            intimacy: result.intimacy?.data
          })
  
          // 如果不在底部，增加已发送计数
          if (stillInRoom(roomId) && !isAtBottom.value) {
            ownSentMessageCount.value++
          }
        }, 300)
      } else {
        // 发送失败，更新临时消息状态
        delete uploadProgress.value[tempId]
        const msg = chatStore.messages.find(m => m.id === tempId)
        if (msg) {
          msg.status = 'failed'
        }
        message.error(result.msg || result.message || '视频发送失败')
      }
    } catch (error: any) {
      // 发送失败，更新临时消息状态
      delete uploadProgress.value[tempId]
      const msg = chatStore.messages.find(m => m.id === tempId)
      if (msg) {
        msg.status = 'failed'
      }
  
      // 优化错误提示
      let errorMsg = '视频发送失败'
      if (error.message) {
        if (error.message.includes('timeout')) {
          errorMsg = '视频上传超时，请检查网络连接后点击重发'
        } else if (error.message.includes('Network Error')) {
          errorMsg = '网络连接失败，请检查网络'
        } else {
          errorMsg = error.message
        }
      }
      message.error(errorMsg)
    }
  }
  
  const handleSendAudio = async (file: File, recordedDuration = 0) => {
    const roomId = currentRoom.value?.id
    if (!await canWriteServerEncryptedMessage(roomId) || !stillInRoom(roomId)) return
  
    // 生成临时消息ID
    const tempId = `temp_${Date.now()}`
  
    // 创建临时音频URL用于预览
    const tempAudioUrl = URL.createObjectURL(file)
  
    // 初始化上传进度
    uploadProgress.value[tempId] = 0
  
    // 添加临时消息到列表（占位）
    const tempMessage: ChatMessageItem = {
      id: tempId,
      type: 'audio',
      text: '',
      time: new Date(),
      isOwn: true,
      sender: {
        id: userStore.userInfo?.id || 0,
        nickname: userStore.userInfo?.nick_name || '我',
        avatar: userStore.userInfo?.avatar || ''
      },
      username: userStore.userInfo?.nick_name || '我',
      status: 'sending',
      audioUrl: tempAudioUrl,
      audioDuration: recordedDuration,
      audioName: file.name,
      isNew: true,
      animationKey: `anim-${tempId}`
    }
  
    chatStore.addMessage(tempMessage)
  
    // 只有在底部时才自动滚动
    if (isAtBottom.value) {
      nextTick(() => {
        messageListRef.value?.scrollToBottom(true)
      })
    }
  
    // 模拟上传进度（音频上传较慢）
    const progressInterval = setInterval(() => {
      if (uploadProgress.value[tempId] < 40) {
        uploadProgress.value[tempId] += Math.random() * 3 + 2
        if (uploadProgress.value[tempId] > 40) {
          uploadProgress.value[tempId] = 40
        }
      } else if (uploadProgress.value[tempId] < 70) {
        uploadProgress.value[tempId] += Math.random() * 0.7 + 0.3
        if (uploadProgress.value[tempId] > 70) {
          uploadProgress.value[tempId] = 70
        }
      }
    }, 300)
  
    try {
      // 上传音频
      const result = await sendAudioMessage(roomId, file, recordedDuration)
  
      // 清除进度模拟
      clearInterval(progressInterval)
      uploadProgress.value[tempId] = 100
  
  
      if (result.code === 0 && result.data) {
        // 获取音频路径
        const audioUrl = result.data.audioUrl || result.data.audio_url || result.data.content || result.data.text || ''
        const audioDuration = result.data.audioDuration || result.data.audio_duration || recordedDuration
        const audioName = result.data.audioName || result.data.audio_name || file.name
  
        // 拼接完整URL
        const serverUrl = import.meta.env.VITE_SERVER_URL || ''
        const fullAudioUrl = audioUrl && !audioUrl.startsWith('http://') && !audioUrl.startsWith('https://')
          ? serverUrl + audioUrl
          : audioUrl
  
        // 立即登记真实 ID（不等 300ms 延迟），避免轮询/广播先一步把同一条消息再加一次
        {
          const pendingMsg = chatStore.messages.find(m => m.id === tempId)
          if (pendingMsg) {
            ;(pendingMsg as any).realId = Number(result.data.id)
            applyServerMessageTime(pendingMsg, result.data)
          }
        }

        // 短暂延迟后更新临时消息（让用户看到100%）
        setTimeout(() => {
          // 释放临时URL
          URL.revokeObjectURL(tempAudioUrl)
  
          // 清除进度（隐藏进度遮罩）
          delete uploadProgress.value[tempId]
          if (workspaceDisposed) return
  
          // 直接更新临时消息（换真实 id，确保焚毁/引用等后续操作可用）
          const msg = chatStore.messages.find(m => m.id === tempId)
          if (msg) {
            msg.id = Number(result.data.id) // 使用真实ID
            msg.audioUrl = fullAudioUrl // 更新为服务器URL
            msg.audioDuration = audioDuration || 0
            msg.audioName = audioName
            msg.status = 'sent' // 更新状态
            msg.isNew = false; // 取消新消息标记
            // 保存真实ID到自定义属性，用于去重
            (msg as any).realId = Number(result.data.id)
          } else {
            console.warn('[音频上传] 未找到临时消息:', tempId)
          }
  
          // 私密房间：处理亲密度信息
          if (stillInRoom(roomId) && currentRoom.value?.isPrivate && result.intimacy && result.intimacy.code === 0) {
            intimacyStore.updateIntimacyFromMessage(result.intimacy.data)
            triggerFloatingHearts()
          }
  
          // 广播消息（携带音频路径和亲密度信息）
          broadcastMessage({
            message_id: Number(result.data.id),
            message_type: 'audio',
            content: audioUrl,
            audio_url: audioUrl,
            audio_duration: audioDuration || undefined,
            audio_name: audioName,
            intimacy: result.intimacy?.data
          })
  
          // 如果不在底部，增加已发送计数
          if (stillInRoom(roomId) && !isAtBottom.value) {
            ownSentMessageCount.value++
          }
        }, 300)
      } else {
        // 发送失败，更新临时消息状态
        clearInterval(progressInterval)
        delete uploadProgress.value[tempId]
        const msg = chatStore.messages.find(m => m.id === tempId)
        if (msg) {
          msg.status = 'failed'
        }
        message.error(result.msg || result.message || '音频发送失败')
      }
    } catch (error: any) {
      // 发送失败，更新临时消息状态
      clearInterval(progressInterval)
      delete uploadProgress.value[tempId]
      const msg = chatStore.messages.find(m => m.id === tempId)
      if (msg) {
        msg.status = 'failed'
      }
  
      // 优化错误提示
      let errorMsg = '音频发送失败'
      if (error.message) {
        if (error.message.includes('timeout')) {
          errorMsg = '音频上传超时，请检查网络连接或尝试压缩音频'
        } else if (error.message.includes('Network Error')) {
          errorMsg = '网络连接失败，请检查网络'
        } else {
          errorMsg = error.message
        }
      }
      message.error(errorMsg)
    }
  }
  
  const handleSendFile = async (file: File) => {
    const roomId = currentRoom.value?.id
    if (!await canWriteServerEncryptedMessage(roomId) || !stillInRoom(roomId)) return
  
    // 生成临时消息ID + 本地占位消息（与图片/视频一致的体验）
    const tempId = `temp_${Date.now()}`
  
    // 初始化上传进度
    uploadProgress.value[tempId] = 0
  
    const tempMessage: ChatMessageItem = {
      id: tempId,
      type: 'file',
      text: '',
      time: new Date(),
      isOwn: true,
      sender: {
        id: userStore.userInfo?.id || 0,
        nickname: userStore.userInfo?.nick_name || '我',
        avatar: userStore.userInfo?.avatar || ''
      },
      username: userStore.userInfo?.nick_name || '我',
      status: 'sending',
      fileName: file.name,
      fileSize: file.size,
      fileExtension: (file.name.split('.').pop() || '').toLowerCase(),
      isNew: true,
      animationKey: `anim-${tempId}`
    }
  
    chatStore.addMessage(tempMessage)
  
    if (isAtBottom.value) {
      nextTick(() => {
        messageListRef.value?.scrollToBottom(true)
      })
    }
  
    // 模拟上传进度（文件上传中途无真实进度回调）
    const progressInterval = setInterval(() => {
      if (uploadProgress.value[tempId] < 80) {
        uploadProgress.value[tempId] += Math.random() * 7 + 3
        if (uploadProgress.value[tempId] > 80) uploadProgress.value[tempId] = 80
      }
    }, 300)
  
    try {
      const result = await sendFileMessage(roomId, file)
  
      clearInterval(progressInterval)
      uploadProgress.value[tempId] = 100
  
      if (result.code === 0 && result.data) {
        const serverUrl = import.meta.env.VITE_SERVER_URL || ''
        // 立即登记真实 ID，避免轮询先一步把同一条消息再加一次
        {
          const pendingMsg = chatStore.messages.find(m => m.id === tempId)
          if (pendingMsg) {
            ;(pendingMsg as any).realId = Number(result.data.id)
            applyServerMessageTime(pendingMsg, result.data)
          }
        }

        const rawUrl = result.data.fileUrl || (result.data as any).file_url || ''
        const fullFileUrl = rawUrl && !rawUrl.startsWith('http://') && !rawUrl.startsWith('https://')
          ? serverUrl + rawUrl
          : rawUrl
  
        setTimeout(() => {
          delete uploadProgress.value[tempId]
          if (workspaceDisposed) return
  
          const msg = chatStore.messages.find(m => m.id === tempId)
          if (msg) {
            msg.id = Number(result.data.id)
            msg.fileUrl = fullFileUrl
            msg.fileName = result.data.fileName || (result.data as any).file_name || file.name
            msg.fileSize = result.data.fileSize ?? (result.data as any).file_size ?? file.size
            msg.fileExtension = result.data.fileExtension || (result.data as any).file_extension || tempMessage.fileExtension
            msg.status = 'sent'
            msg.isNew = false
            ;(msg as any).realId = Number(result.data.id)
          }
  
          // 私密房间：处理亲密度信息
          if (stillInRoom(roomId) && currentRoom.value?.isPrivate && result.intimacy && result.intimacy.code === 0) {
            intimacyStore.updateIntimacyFromMessage(result.intimacy.data)
            triggerFloatingHearts()
          }
  
          broadcastMessage({
            message_id: Number(result.data.id),
            message_type: 'file',
            content: '',
            file_name: file.name,
            file_size: file.size,
            file_extension: tempMessage.fileExtension,
            file_url: rawUrl,
            intimacy: result.intimacy?.data
          })
  
          if (stillInRoom(roomId) && !isAtBottom.value) {
            ownSentMessageCount.value++
          }
        }, 300)
      } else {
        clearInterval(progressInterval)
        delete uploadProgress.value[tempId]
        const msg = chatStore.messages.find(m => m.id === tempId)
        if (msg) msg.status = 'failed'
        message.error(result.msg || (result as any).message || '发送文件失败')
      }
    } catch (error: any) {
      clearInterval(progressInterval)
      delete uploadProgress.value[tempId]
      const msg = chatStore.messages.find(m => m.id === tempId)
      if (msg) msg.status = 'failed'
      message.error(error.message || '发送文件失败')
    }
  }
  
  // ==================== 语音录制（按住说话）====================
  let mediaRecorder: MediaRecorder | null = null
  let recordedChunks: BlobPart[] = []
  let recordStream: MediaStream | null = null
  let recordCancelled = false
  let recordWanted = false
  let recordStopping = false
  let recordSessionBoosted = false
  let recordRequestId = 0
  let recordTimer: ReturnType<typeof setInterval> | null = null
  let recordAudioCtx: AudioContext | null = null
  let recordAnalyser: AnalyserNode | null = null
  let recordLevelRaf = 0
  let recordLevelSum = 0
  let recordLevelFrames = 0
  let recordLevelMax = 0
  let recordStartedAt = 0
  let recordStoppedAt = 0
  let recordMicPending = false
  
  const recordLevel = ref(0)
  const recordSeconds = ref(0)
  const recordReady = ref(false)
  const recordActive = ref(false)
  
  // 选一个浏览器支持的音频编码
  const pickAudioMime = (): string => {
    if (typeof MediaRecorder === 'undefined') return ''
    const candidates = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/ogg']
    for (const t of candidates) {
      if (MediaRecorder.isTypeSupported?.(t)) return t
    }
    return ''
  }
  
  /** 在触摸事件里同步创建 AudioContext，iOS 才允许它出声/采样 */
  const ensureRecordAudioCtx = (): AudioContext | null => {
    if (recordAudioCtx) return recordAudioCtx
    try {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext
      if (!Ctx) return null
      recordAudioCtx = new Ctx()
      return recordAudioCtx
    } catch {
      return null
    }
  }
  
  const stopRecordMeter = () => {
    if (recordLevelRaf) {
      cancelAnimationFrame(recordLevelRaf)
      recordLevelRaf = 0
    }
    if (recordTimer) {
      clearInterval(recordTimer)
      recordTimer = null
    }
    try {
      recordAnalyser?.disconnect()
    } catch {}
    recordAnalyser = null
    if (recordAudioCtx) {
      try {
        recordAudioCtx.close()
      } catch {}
      recordAudioCtx = null
    }
    recordLevel.value = 0
  }
  
  const startRecordMeter = (stream: MediaStream) => {
    const ctx = ensureRecordAudioCtx()
    if (!ctx) return
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})
    try {
      const source = ctx.createMediaStreamSource(stream)
      recordAnalyser = ctx.createAnalyser()
      recordAnalyser.fftSize = 512
      recordAnalyser.smoothingTimeConstant = 0.5
      const sink = ctx.createGain()
      sink.gain.value = 0
      source.connect(recordAnalyser)
      recordAnalyser.connect(sink)
      sink.connect(ctx.destination)
      const data = new Uint8Array(512)
      let last = 0
      let lastResume = 0
      const tick = (ts: number) => {
        recordLevelRaf = requestAnimationFrame(tick)
        if (ctx.state === 'suspended' && ts - lastResume > 1000) {
          lastResume = ts
          ctx.resume().catch(() => {})
        }
        if (ts - last < 66) return
        last = ts
        recordAnalyser?.getByteTimeDomainData(data)
        let sum = 0
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128
          sum += v * v
        }
        const rms = Math.sqrt(sum / data.length)
        const level = Math.min(1, rms * 5)
        recordLevel.value = level
        recordLevelSum += level
        recordLevelFrames++
        recordLevelMax = Math.max(recordLevelMax, level)
      }
      recordLevelRaf = requestAnimationFrame(tick)
    } catch {}
  }
  
  const stopRecordStream = () => {
    recordStream?.getTracks().forEach((t) => t.stop())
    recordStream = null
    recordReady.value = false
    recordActive.value = false
  }
  
  const releaseRecordSession = () => {
    restoreAudioSession(recordSessionBoosted)
    recordSessionBoosted = false
  }
  
  const micErrorText = (e: any): string => {
    const name = e?.name || ''
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      return '麦克风权限被拒绝：iPhone 设置 → Safari → 麦克风 → 允许'
    }
    if (name === 'InvalidStateError') return '麦克风被系统音频会话占用，请刷新页面后重试'
    if (name === 'NotFoundError') return '未检测到麦克风设备'
    if (name === 'NotReadableError') return '麦克风被其他程序占用'
    return '无法访问麦克风，请检查权限'
  }
  
  const handleStartRecording = async () => {
    if (isInputDisabled.value) return
    if (!currentRoom.value?.id) return
    if (voiceCallStore.isBusy) {
      message.info('通话期间请直接讲话，结束通话后可发送语音')
      return
    }
    if (recordStopping) return
    if (recordMicPending) {
      message.info('正在打开麦克风，请稍候再按住说话')
      return
    }
    if (recordWanted) return
    if (mediaRecorder && mediaRecorder.state === 'recording') return
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      message.error('当前浏览器不支持录音')
      return
    }
  
    const requestId = ++recordRequestId
    recordWanted = true
    recordActive.value = true
    recordCancelled = false
    recordReady.value = false
    recordSeconds.value = 0
    recordLevelSum = 0
    recordLevelFrames = 0
    recordLevelMax = 0
    // 必须在触摸同步阶段建好，iOS 上异步创建的 AudioContext 会一直 suspended
    ensureRecordAudioCtx()
  
    recordMicPending = true
    try {
      const req = await requestMicStream({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      })
      if (requestId !== recordRequestId || !recordWanted) {
        // 权限弹窗期间用户已经松手/取消
        req.stream.getTracks().forEach((t) => t.stop())
        restoreAudioSession(req.boosted)
        if (requestId === recordRequestId) {
          message.info('麦克风已就绪，请重新按住说话')
        }
        return
      }
      recordStream = req.stream
      recordSessionBoosted = req.boosted
    } catch (e: any) {
      if (requestId !== recordRequestId) return
      message.error(micErrorText(e), 6)
      void reportMicDiagnostic(
        'voice-record-failed',
        `action: getUserMedia\nerror: ${e?.name}: ${e?.message || ''}\naudioSession: ${audioSessionType()}\nua: ${navigator.userAgent}`,
        e
      )
      recordWanted = false
      stopRecordMeter()
      recordActive.value = false
      return
    } finally {
      recordMicPending = false
    }
  
    recordReady.value = true
    recordedChunks = []
    const mimeType = pickAudioMime()
    try {
      mediaRecorder = mimeType ? new MediaRecorder(recordStream, { mimeType }) : new MediaRecorder(recordStream)
    } catch {
      message.error('当前浏览器无法启动录音')
      recordWanted = false
      stopRecordMeter()
      stopRecordStream()
      releaseRecordSession()
      return
    }
  
    mediaRecorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) recordedChunks.push(ev.data)
    }
    mediaRecorder.onstop = () => {
      recordStopping = false
      const chunks = recordedChunks
      recordedChunks = []
      const duration = Math.max(0, ((recordStoppedAt || Date.now()) - recordStartedAt) / 1000)
      const type = mediaRecorder?.mimeType || mimeType || 'audio/webm'
      mediaRecorder = null
      const trackLabel = recordStream?.getAudioTracks()[0]?.label || 'unknown'
      stopRecordMeter()
      stopRecordStream()
      releaseRecordSession()
      if (recordCancelled) {
        recordCancelled = false
        return
      }
      if (!chunks.length) return
  
      const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm'
      const blob = new Blob(chunks, { type })
      if (duration < 0.5 || blob.size < 1000) {
        message.warning('录音太短了')
        return
      }
      const avgLevel = recordLevelFrames ? recordLevelSum / recordLevelFrames : 0
      void reportMicDiagnostic(
        'voice-record-stats',
        `mime: ${type}\nbytes: ${blob.size}\nduration: ${duration}s\nlevel: avg=${avgLevel.toFixed(2)} max=${recordLevelMax.toFixed(2)}\naudioSession: ${audioSessionType()}\ntrack: ${trackLabel}`
      )
      const file = new File([blob], `语音_${Date.now()}.${ext}`, { type })
      void handleSendAudio(file, duration)
    }
  
    mediaRecorder.onerror = () => {
      message.error('录音中断，请重新按住说话')
      handleCancelRecording()
    }
  
    try {
      mediaRecorder.start()
    } catch {
      message.error('录音启动失败')
      recordWanted = false
      stopRecordMeter()
      stopRecordStream()
      releaseRecordSession()
      return
    }
  
    recordStartedAt = Date.now()
    recordStoppedAt = 0
    recordTimer = setInterval(() => {
      recordSeconds.value = Math.floor((Date.now() - recordStartedAt) / 1000)
      if (recordSeconds.value >= 60) handleStopRecording()
    }, 200)
    startRecordMeter(recordStream)
  }
  
  const handleStopRecording = () => {
    recordWanted = false
    recordActive.value = false
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      recordStopping = true
      recordStoppedAt = Date.now()
      mediaRecorder.stop()
    } else {
      stopRecordMeter()
      stopRecordStream()
      releaseRecordSession()
    }
  }
  
  const handleCancelRecording = () => {
    recordWanted = false
    recordActive.value = false
    recordCancelled = true
    recordRequestId++
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      recordStopping = true
      recordStoppedAt = Date.now()
      mediaRecorder.stop()
    } else {
      stopRecordMeter()
      stopRecordStream()
      releaseRecordSession()
    }
  }
  
  watch(() => voiceCallStore.isBusy, (busy) => { if (busy) handleCancelRecording() })
  watch(() => currentRoom.value?.id, () => handleCancelRecording())
  const handleRecordVisibility = () => { if (document.hidden) handleCancelRecording() }
  onMounted(() => document.addEventListener('visibilitychange', handleRecordVisibility))
  onUnmounted(() => document.removeEventListener('visibilitychange', handleRecordVisibility))
  
  // ==================== 失败消息重发 ====================
  const handleResendMessage = (msg: ChatMessageItem) => {
    // 从列表移除失败占位
    chatStore.removeMessage(msg.id)
  
    // 重新走对应类型的发送流程
    if (msg.type === 'image' && msg.imageUrl) {
      refetchFileFromUrl(msg.imageUrl)
        .then((file) => file && handleSendImage(file))
        .catch(() => message.error('图片重发失败：无法读取原图'))
      return
    }
    if (msg.type === 'video' && msg.videoUrl) {
      refetchFileFromUrl(msg.videoUrl)
        .then((file) => file && handleSendVideo(file))
        .catch(() => message.error('视频重发失败：无法读取原文件'))
      return
    }
    if (msg.type === 'audio' && msg.audioUrl) {
      refetchFileFromUrl(msg.audioUrl, msg.audioName)
        .then((file) => file && handleSendAudio(file, msg.audioDuration || 0))
        .catch(() => message.error('语音重发失败：无法读取原文件'))
      return
    }
    if (msg.type === 'file') {
      message.info('原文件已不可用，请重新选择发送')
      return
    }
    // 文本 / 引用
    if (msg.text) {
      void handleSendMessage(msg.text)
    }
  }
  
  // 从本地 blob: URL 重新取回 File（失败重发用）
  const refetchFileFromUrl = async (url?: string, name?: string): Promise<File | null> => {
    if (!url || !url.startsWith('blob:')) return null
    try {
      const res = await fetch(url)
      const blob = await res.blob()
      const ext = (blob.type.split('/')[1] || 'bin').split(';')[0]
      return new File([blob], name || `resend_${Date.now()}.${ext}`, { type: blob.type })
    } catch {
      return null
    }
  }
  
  const handleTyping = () => {
    // 发送正在输入状态
    sendTyping(true)
  
    // 清除之前的定时器
    if (typingTimer) {
      clearTimeout(typingTimer)
    }
  
    // 3秒后发送停止输入状态
    typingTimer = setTimeout(() => {
      sendTyping(false)
    }, 3000)
  }
  
  // ==================== 消息引用相关 ====================
  
  // 获取引用预览文本
  const getReplyPreviewText = (msg: any): string => {
    if (!msg) return ''
  
    if (msg.type === 'image') return '[图片]'
    if (msg.type === 'video') return '[视频]'
    if (msg.type === 'audio') return '[音频]'
    if (msg.type === 'file') return '[文件]'
  
    const text = msg.text || msg.content || ''
    return text.length > 30 ? text.substring(0, 30) + '...' : text
  }
  
  // 获取消息类型数字
  const getMessageTypeNumber = (type: string): number => {
    const typeMap: Record<string, number> = {
      'text': 1,
      'image': 2,
      'file': 3,
      'system': 4,
      'video': 5,
      'audio': 6
    }
    return typeMap[type] || 1
  }

  // 使用已确认的本房消息更新侧栏，不因滚动到底部而重查全部房间。
  watch(() => {
    const items = chatStore.messages
    for (let i = items.length - 1; i >= 0; i--) {
      const last = items[i]
      if (last?.serverTime) return [last, last.serverTime, last.text, last.realId] as const
    }
    return [undefined] as const
  }, ([last]) => {
    const roomId = currentRoom.value?.id
    if (!roomId || loadedMessagesRoomId !== roomId) return
    const room = roomList.value.find((item: any) => Number(item.id) === roomId)
    if (!room) return
    if (room.lastMessageId && chatStore.isMessageRemoved(room.lastMessageId)) {
      room.lastMessageId = room.lastMessage = room.lastMessageTime = room.lastMessageType = null
    }
    if (!last || (last.roomId && Number(last.roomId) !== roomId)) return
    const id = Number(last.realId ?? last.id)
    if (!Number.isSafeInteger(id) || id <= 0 || id < Number(room.lastMessageId || 0)) return
    room.lastMessageId = id
    room.lastMessage = last.text || ''
    room.lastMessageTime = last.serverTime
    room.lastMessageType = getMessageTypeNumber(last.type)
  })
  
  // 回复消息
  const handleReplyMessage = (msg: any) => {
    if (msg?.decryptionFailed) {
      message.warning('这条旧版加密消息尚未解密，不能引用')
      return
    }
    replyToMessage.value = {
      id: msg.id,
      type: msg.type,
      text: msg.text || msg.content || '',
      content: msg.text || msg.content || '',
      sender: msg.sender || {
        id: msg.senderId,
        nickname: msg.username || '用户'
      }
    }
  
    // 聚焦输入框
    nextTick(() => {
      inputBarRef.value?.focusInput()
    })
  }
  
  // 取消引用
  const handleCancelReply = () => {
    replyToMessage.value = null
  }
  
  // 焚毁消息
  const handleBurnMessage = async (messageId: string | number) => {
    // 显示确认框
    Modal.confirm({
      title: '确认焚毁',
      content: '焚毁后消息会立即从聊天中移除并进入管理员回收站（软删除）。管理员之后可以恢复或物理清理，确定要焚毁这条消息吗？',
      okText: '确定焚毁',
      cancelText: '取消',
      okType: 'danger',
      centered: true,
      onOk: async () => {
        try {
          const { burnMessage: burnMessageApi } = await import('@/apis/message')
          const result = await burnMessageApi(Number(messageId))
          if (result.code === 0) {
            chatStore.removeMessage(Number(messageId))
            // 广播给其他用户
            wsStore.broadcastMessageBurned(Number(messageId))
            scheduleDeletedCount()
            message.success('消息已焚毁')
          } else {
            message.error(result.msg || '焚毁失败')
          }
        } catch (error: any) {
          message.error(error.message || '焚毁失败')
        }
      }
    })
  }
  
  // 编辑消息
  const handleEditMessage = (messageId: string | number, content: string) => {
    editMessageForm.messageId = Number(messageId)
    editMessageForm.content = content
    editMessageVisible.value = true
  }
  
  const resetEditMessageForm = () => {
    editMessageVisible.value = false
    editMessageForm.messageId = 0
    editMessageForm.content = ''
  }
  
  const submitEditMessage = async () => {
    const target = chatStore.messages.find(m =>
      m.id === editMessageForm.messageId || (m as any).realId === editMessageForm.messageId
    )
    if (target?.decryptionFailed) {
      message.error('旧版加密消息尚未解密，不能直接编辑；请先迁移旧消息')
      resetEditMessageForm()
      return
    }
    if (!editMessageForm.content.trim()) {
      message.warning('请输入消息内容')
      return
    }
  
    editMessageLoading.value = true
    try {
      const result = await editMessage(editMessageForm.messageId, editMessageForm.content.trim())
      if (result.code === 0 && result.data) {
        const editedAt = (result.data as any).edited_at || new Date().toISOString()
  
        // 更新本地消息
        chatStore.editMessage(editMessageForm.messageId, editMessageForm.content.trim(), editedAt)
  
        // 广播给其他用户
        const { broadcastEditMessage } = useChat()
        broadcastEditMessage(editMessageForm.messageId, editMessageForm.content.trim(), editedAt)
  
        message.success('消息已编辑')
        resetEditMessageForm()
      } else {
        message.error(result.msg || '编辑失败')
      }
    } catch (error: any) {
      message.error(error.message || '编辑失败')
    } finally {
      editMessageLoading.value = false
    }
  }
  
  // ==================== 亲密度互动 ====================
  
  // 处理经验提示开关
  const handleToggleExpToast = (value: boolean) => {
    localStorage.setItem('intimacy_show_exp_toast', value ? '1' : '0')
  }
  
  // 处理羁绊上线提醒开关
  const handleToggleBondEffect = (value: boolean) => {
    localStorage.setItem('intimacy_show_bond_effect', value ? '1' : '0')
  }
  
  // 关闭羁绊上线提醒
  const handleCloseBondNotification = () => {
    showBondNotification.value = false
    if (bondNotificationTimer) {
      clearTimeout(bondNotificationTimer)
      bondNotificationTimer = null
    }
  }
  
  // 处理亲密度面板关闭
  const handleCloseIntimacyPanel = () => {
    showIntimacyPanel.value = false
  }
  
  // 处理亲密度面板切换
  const handleToggleIntimacyPanel = () => {
    showIntimacyPanel.value = !showIntimacyPanel.value
  }

  return {
    userStore,
    intimacyStore,
    listenStore,
    voiceCallStore,
    karaokeStore,
    wsStore,
    chatStore,
    isDarkMode,
    messageListRef,
    inputBarRef,
    activeTab,
    mobileChatOpen,
    isMobile,
    autoRefresh,
    switchTab,
    closeMobileChat,
    toggleAutoRefresh,
    unreadRoomCount,
    showChat,
    showHistoryPanel,
    showNotesPanel,
    handleOpenHistory,
    handleHistoryJump,
    showIntimacyPanel,
    showFloatingHearts,
    heartsAnimationKey,
    showBondNotification,
    intimacyPartner,
    wsConnected,
    typingUsers,
    currentRoom,
    messages,
    roomList,
    messagesLoading,
    hasMoreMessages,
    loadingMoreMessages,
    replyToMessage,
    uploadProgress,
    deletedCount,
    deletedStats,
    updateDeletedCount,
    softClearCount,
    isInputDisabled,
    totalUnreadCount,
    unreadMessageText,
    handleLoadMore,
    createRoomVisible,
    createRoomLoading,
    createRoomForm,
    handleCreateRoom,
    resetCreateRoomForm,
    submitCreateRoom,
    joinRoomVisible,
    joinRoomLoading,
    joinRoomForm,
    handleJoinRoom,
    resetJoinRoomForm,
    submitJoinRoom,
    editMessageVisible,
    editMessageLoading,
    editMessageForm,
    handleEditMessage,
    resetEditMessageForm,
    submitEditMessage,
    toggleTheme,
    handleSelectRoom,
    handleRefresh,
    handleLeaveRoomAction,
    handleToggleLock,
    roomAvatarUpdating,
    handleRoomAvatarChange,
    handleTogglePrivate,
    handleClearRoom,
    handleRestoreRoom,
    handleMessageManagerChanged,
    handleScrollChange,
    handleScrollToNewMessage,
    handleVoiceCall,
    handleAttachVoiceCall,
    handleAudioSync,
    handleSendMessage,
    handleSendImage,
    handleSendVideo,
    handleSendAudio,
    handleSendFile,
    recordLevel,
    recordSeconds,
    recordReady,
    recordActive,
    handleStartRecording,
    handleStopRecording,
    handleCancelRecording,
    handleResendMessage,
    handleTyping,
    handleReplyMessage,
    handleCancelReply,
    handleBurnMessage,
    handleToggleExpToast,
    handleToggleBondEffect,
    handleCloseBondNotification,
    handleCloseIntimacyPanel,
    handleToggleIntimacyPanel,
    KARAOKE_ENABLED,
  }
}
