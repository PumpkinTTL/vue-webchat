<template>
  <div class="chat-app" :class="{ 'chat-app--chat': isMobile && mobileChatOpen }">
    <AppRail
      v-if="!isMobile"
      :active="activeTab"
      :unread="unreadRoomCount"
      :ws-connected="wsConnected"
      @change="switchTab"
    />

    <div class="app-workspace">
      <MessagesPanel
        v-show="activeTab === 'messages' && !(isMobile && mobileChatOpen)"
        class="app-side"
        :rooms="roomList"
        :active-room-id="currentRoom?.id"
        @select-room="handleSelectRoom"
        @leave-room="handleLeaveRoomAction"
        @create-room="handleCreateRoom"
        @join-room="handleJoinRoom"
        @refresh="handleRefresh"
      />

      <MePanel
        v-if="activeTab === 'me'"
        class="app-page-panel"
        :ws-connected="wsConnected"
        :is-dark="isDarkMode"
        :auto-refresh="autoRefresh"
        @toggle-theme="toggleTheme"
        @toggle-auto-refresh="toggleAutoRefresh"
      />

      <!-- 主聊天区域 -->
      <main v-show="showChat" class="chat-main">
        <!-- 聊天头部 -->
        <header class="chat-header">
          <button v-if="isMobile && mobileChatOpen" class="chat-back-btn" aria-label="返回消息" @click="closeMobileChat">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
              <path d="M15 18l-6-6 6-6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
          <ChatHeader :room-name="currentRoom?.name" :total-users="currentRoom?.totalUsers || 0"
            :online-users="currentRoom?.onlineUsers || 0" :ws-connected="wsConnected"
            :is-private-room="currentRoom?.isPrivate || false" :typing-users="typingUsers"
            :is-locked="currentRoom?.lock === 1" :intimacy-info="intimacyStore.currentIntimacy"
            :show-floating-hearts="showFloatingHearts" :hearts-animation-key="heartsAnimationKey"
            @toggle-intimacy-panel="handleToggleIntimacyPanel" />

          <!-- 亲密度面板 -->
          <IntimacyPanel :visible="showIntimacyPanel" :intimacy-info="intimacyStore.currentIntimacy"
            :levels="intimacyStore.levels" :interaction="intimacyStore.interaction" :current-user="userStore.userInfo"
            :partner="intimacyPartner" @close="handleCloseIntimacyPanel"
            @toggle-exp-toast="handleToggleExpToast" @toggle-bond-effect="handleToggleBondEffect" />
        </header>

        <!-- 消息区域 -->
        <section class="messages-area">
          <MessageList ref="messageListRef" :messages="messages" :loading="messagesLoading" :has-more="hasMoreMessages"
            :loading-more="loadingMoreMessages" :upload-progress="uploadProgress" :has-reply="!!replyToMessage"
            @load-more="handleLoadMore" @reply="handleReplyMessage" @burn="handleBurnMessage" @edit="handleEditMessage"
            @resend="handleResendMessage" @sync="handleAudioSync" @scroll-change="handleScrollChange"
            @voice-call="handleVoiceCall" />

          <!-- 新消息提示按钮 -->
          <Transition name="new-msg-fade">
            <button v-if="totalUnreadCount > 0" class="new-message-tip" @click="handleScrollToNewMessage">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
                <path d="M12 5v14M19 12l-7 7-7-7" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
              <span>{{ unreadMessageText }}</span>
            </button>
          </Transition>
        </section>

        <!-- 输入区域 -->
        <footer class="input-area">
          <!-- 一起听：邀请/等待气泡（非 toast，显示在输入框上方） -->
          <ListenInviteBubble />
          <InputBar ref="inputBarRef" :disabled="isInputDisabled" :reply-to="replyToMessage" :is-admin="userStore.isAdmin"
            :current-room="currentRoom" :deleted-count="deletedCount"
            :recording-level="recordLevel" :recording-seconds="recordSeconds" :recording-ready="recordReady" :recording-active="recordActive" @send="handleSendMessage"
            @send-image="handleSendImage" @send-video="handleSendVideo" @send-audio="handleSendAudio" @send-file="handleSendFile"
            @start-recording="handleStartRecording" @stop-recording="handleStopRecording" @cancel-recording="handleCancelRecording" @typing="handleTyping"
            @cancel-reply="handleCancelReply" @toggle-lock="handleToggleLock" @clear-room="handleClearRoom"
            @restore-room="handleRestoreRoom" @open-history="handleOpenHistory" @voice-call="handleAttachVoiceCall" />
        </footer>
      </main>
    </div>

    <AppTabBar
      v-if="isMobile && !mobileChatOpen"
      :active="activeTab"
      :unread="unreadRoomCount"
      @change="switchTab"
    />

    <!-- 一起听：右下角悬浮胶囊（会话进行中常驻，可展开/收起） -->
    <ListenPill />

    <!-- 语音通话：呼叫/接听/通话中弹窗 -->
    <VoiceCallModal />

    <!-- K 歌房（room_type=karaoke 自动打开） -->
    <KaraokeRoom
      v-if="KARAOKE_ENABLED && karaokeStore.roomOpen"
      :room-name="currentRoom?.name || 'K歌房'"
      @close="karaokeStore.exitRoom()"
    />


    <!-- 创建房间弹窗 -->
    <a-modal v-model:open="createRoomVisible" title="创建房间" :confirm-loading="createRoomLoading"
      @cancel="resetCreateRoomForm">
      <a-form :model="createRoomForm" layout="vertical" class="compact-form">
        <a-form-item label="房间名称" required>
          <a-input v-model:value="createRoomForm.name" placeholder="请输入房间名称" :maxlength="20" show-count
            autocomplete="off" />
        </a-form-item>
        <a-form-item label="房间简介">
          <a-textarea v-model:value="createRoomForm.description" placeholder="请输入房间简介（可选）" :maxlength="100" show-count
            :rows="2" autocomplete="off" />
        </a-form-item>
        <a-form-item v-if="KARAOKE_ENABLED" label="房间类型" extra="K歌房进入后可上麦唱歌">
          <a-radio-group v-model:value="createRoomForm.room_type">
            <a-radio-button value="chat">普通房</a-radio-button>
            <a-radio-button value="karaoke">K歌房</a-radio-button>
          </a-radio-group>
        </a-form-item>
        <a-form-item label="房间密码" class="mb-0">
          <a-input-password v-model:value="createRoomForm.password" placeholder="设置密码后为私密房间（可选）" :maxlength="20"
            autocomplete="new-password" />
        </a-form-item>
      </a-form>
      <template #footer>
        <a-button @click="resetCreateRoomForm">
          <font-awesome-icon :icon="['fas', 'times']" style="margin-right: 6px" />
          取消
        </a-button>
        <a-button type="primary" :loading="createRoomLoading" @click="submitCreateRoom">
          <font-awesome-icon :icon="['fas', 'check']" style="margin-right: 6px" />
          确定
        </a-button>
      </template>
    </a-modal>

    <!-- 加入房间弹窗 -->
    <a-modal v-model:open="joinRoomVisible" title="加入房间" :confirm-loading="joinRoomLoading" @cancel="resetJoinRoomForm">
      <a-form :model="joinRoomForm" layout="vertical" class="compact-form">
        <a-form-item label="房间ID" required>
          <a-input v-model:value="joinRoomForm.roomId" placeholder="请输入房间ID" :maxlength="20" autocomplete="off" />
        </a-form-item>
        <a-form-item label="房间密码" class="mb-0">
          <a-input-password v-model:value="joinRoomForm.password" placeholder="私密房间需要输入密码（可选）" :maxlength="20"
            autocomplete="off" />
        </a-form-item>
      </a-form>
      <template #footer>
        <a-button @click="resetJoinRoomForm">
          <font-awesome-icon :icon="['fas', 'times']" style="margin-right: 6px" />
          取消
        </a-button>
        <a-button type="primary" :loading="joinRoomLoading" @click="submitJoinRoom">
          <font-awesome-icon :icon="['fas', 'check']" style="margin-right: 6px" />
          确定
        </a-button>
      </template>
    </a-modal>

    <!-- 编辑消息弹窗 -->
    <a-modal v-model:open="editMessageVisible" title="编辑消息" :confirm-loading="editMessageLoading"
      @ok="submitEditMessage" @cancel="resetEditMessageForm">
      <a-form :model="editMessageForm" layout="vertical" class="compact-form">
        <a-form-item label="消息内容" required>
          <a-textarea v-model:value="editMessageForm.content" placeholder="请输入消息内容" :maxlength="10000" show-count
            :rows="4" autocomplete="off" />
        </a-form-item>
      </a-form>
      <template #footer>
        <a-button @click="resetEditMessageForm">
          <font-awesome-icon :icon="['fas', 'times']" style="margin-right: 6px" />
          取消
        </a-button>
        <a-button type="primary" :loading="editMessageLoading" @click="submitEditMessage">
          <font-awesome-icon :icon="['fas', 'check']" style="margin-right: 6px" />
          确定
        </a-button>
      </template>
    </a-modal>
  </div>

  <!-- 亲密度升级弹窗 -->
  <IntimacyLevelUpModal :visible="intimacyStore.showLevelUpModal" :level-up-data="intimacyStore.levelUpData"
    @close="intimacyStore.closeLevelUp" />

  <!-- 经验获得提示 -->
  <IntimacyExpTip :tips="intimacyStore.expTips" />

  <!-- 羁绊上线提醒 -->
  <IntimacyBondNotification 
    :visible="showBondNotification"
    :current-user="userStore.userInfo"
    :partner="intimacyPartner"
    :intimacy-color="intimacyStore.currentIntimacy?.level_color || '#ec4899'"
    :intimacy-level="intimacyStore.currentIntimacy?.current_level || 1"
    :level-name="intimacyStore.currentIntimacy?.level_name || '恋人'"
    @close="handleCloseBondNotification"
  />

  <!-- 聊天记录 / 媒体库 / 统计面板 -->
  <ChatHistoryPanel
    v-if="currentRoom?.id"
    v-model:open="showHistoryPanel"
    :room-id="currentRoom.id"
    @jump="handleHistoryJump"
  />
</template>

<script setup lang="ts">
import { ref, reactive, computed, nextTick, watch, onMounted, onUnmounted } from 'vue'
import { message, Modal } from 'ant-design-vue'
import AppRail from '@/components/layout/AppRail.vue'
import AppTabBar from '@/components/layout/AppTabBar.vue'
import MessagesPanel from '@/components/panels/MessagesPanel.vue'
import MePanel from '@/components/panels/MePanel.vue'
import ChatHeader from '@/components/index/ChatHeader.vue'
import MessageList from '@/components/index/MessageList.vue'
import InputBar from '@/components/index/InputBar.vue'
import IntimacyPanel from '@/components/intimacy/IntimacyPanel.vue'
import IntimacyLevelUpModal from '@/components/intimacy/IntimacyLevelUpModal.vue'
import IntimacyExpTip from '@/components/intimacy/IntimacyExpTip.vue'
import IntimacyBondNotification from '@/components/intimacy/IntimacyBondNotification.vue'
import ChatHistoryPanel from '@/components/index/ChatHistoryPanel.vue'
import ListenInviteBubble from '@/components/index/ListenInviteBubble.vue'
import ListenPill from '@/components/index/ListenPill.vue'
import KaraokeRoom from '@/components/karaoke/KaraokeRoom.vue'
import VoiceCallModal from '@/components/index/VoiceCallModal.vue'
import { getUserRooms, createRoom, joinRoom, leaveRoom, getRoomUserCount, toggleRoomLock as toggleRoomLockApi, clearRoomMessages, restoreRoomMessages, getDeletedMessagesCount } from '@/apis/room'
import { getMessageList, sendTextMessage, sendImageMessage, sendVideoMessage, sendAudioMessage, sendFileMessage, editMessage } from '@/apis/message'
import type { CreateRoomParams, JoinRoomParams } from '@/apis/room'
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
import type { ChatMessageItem } from '@/store/chat'
import type { AppTabKey } from '@/types/appShell'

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
const { wsStore, chatStore, initChat, destroyChat, enterRoom, broadcastMessage, sendTyping, toggleRoomLock, clearRoomMessages: broadcastClearRoom, restoreRoomMessages: broadcastRestoreRoom } = useChat()

// 消息列表引用
const messageListRef = ref<InstanceType<typeof MessageList>>()
// 输入栏引用
const inputBarRef = ref<InstanceType<typeof InputBar>>()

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
    if (document.visibilityState === 'hidden') return
    void handleRefresh()
  }, 15000)
}

const unreadRoomCount = computed(() =>
  (roomList.value || []).reduce((sum, room: any) => sum + (Number(room.unreadCount) || 0), 0)
)

const showChat = computed(() => activeTab.value === 'messages' && (!isMobile.value || mobileChatOpen.value))

// 只有聊天页真正可见时才允许弹羁绊上线提醒
const isRoomVisible = computed(
  () => !!currentRoom.value?.id && activeTab.value === 'messages' && (!isMobile.value || mobileChatOpen.value)
)

// 聊天记录 / 媒体库 / 统计面板
const showHistoryPanel = ref(false)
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

// 羁绊上线提醒状态
const showBondNotification = ref(false)
let bondNotificationTimer: ReturnType<typeof setTimeout> | null = null
// 记录已显示过羁绊连接通知的房间（会话级别，刷新清空）
const shownBondNotificationRooms = new Set<number>()

const clearBondNotification = () => {
  showBondNotification.value = false
  if (bondNotificationTimer) {
    clearTimeout(bondNotificationTimer)
    bondNotificationTimer = null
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
  setTimeout(() => {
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
const deletedCount = ref(0) // 软删除消息数量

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

  // 加载亲密度等级配置
  await intimacyStore.loadLevels()

  // 覆盖 onRoomCleared 处理，添加重新加载消息的逻辑
  wsStore.setOnRoomCleared((data) => {
    if (data.is_restore) {
      // 恢复消息：显示提示并重新加载
      message.loading(`${data.cleared_by_nickname} 恢复数据正在刷新...`, 0)
      chatStore.addSystemMessage(`${data.cleared_by_nickname} 恢复了消息`)
      // 重新加载当前房间的消息
      if (currentRoom.value?.id) {
        loadRoomMessages(currentRoom.value.id).then(() => {
          message.destroy()
          message.success('数据刷新完成')
        }).catch(() => {
          message.destroy()
          message.error('数据刷新失败')
        })
      }
    } else {
      // 清理消息：清空列表
      chatStore.clearMessages()
      chatStore.addSystemMessage(`${data.cleared_by_nickname} 清空了聊天记录`)
    }
  })

  wsStore.setOnAdminChanged(async (data) => {
    try {
      if (data.action === 'messages' && data.room_id != null && data.room_id === currentRoom.value?.id) {
        if (data.operation === 'messages.restore') {
          const result = await getMessageList(data.room_id, 1, 100)
          if (result.code === 0 && data.room_id === currentRoom.value?.id) {
            mergeIncomingMessages(result.data.messages)
          }
        } else {
          const ids = new Set((data.ids || []).map(String))
          chatStore.messages.filter(item => ids.has(String(item.id))).forEach(item => chatStore.removeMessage(item.id))
          chatStore.messages.forEach(item => {
            if (item.replyTo && ids.has(String(item.replyTo.message_id))) item.replyTo.deleted = true
          })
        }
      } else if (data.action === 'rooms') {
        const result = await getUserRooms()
        if (result.code !== 0 || !result.data) return
        roomList.value = result.data
        if (!currentRoom.value) return
        const room = roomList.value.find((item: any) => Number(item.id) === currentRoom.value?.id)
        if (room) {
          currentRoom.value = { ...currentRoom.value, name: room.name, description: room.description, lock: room.lock }
          chatStore.updateRoomLockStatus(room.lock === 1)
        } else {
          currentRoom.value = null
          chatStore.setCurrentRoom(null)
          mobileChatOpen.value = false
          messagesLoading.value = false
          clearBondNotification()
          localStorage.removeItem('currentRoomId')
          persistShellState()
          wsStore.disconnect()
          wsStore.connect()
          message.info('当前房间已被管理员删除')
        }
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
  wsStore.setOnMessage((data) => {
    // 如果消息包含亲密度信息，更新store并触发动画
    if (data.intimacy && currentRoom.value?.isPrivate) {
      intimacyStore.updateIntimacyFromMessage(data.intimacy)
      
      // 如果是别人发送的消息，也触发爱心动画
      if (data.from_user_id !== userStore.userInfo?.id) {
        triggerFloatingHearts()
      }
    }
    
    // 调用原有的消息处理逻辑
    if (wsStore.currentUserId) {
      chatStore.handleWsMessage(data, wsStore.currentUserId)
    }
  })

  // 监听 room_joined 事件，直接更新当前房间的在线人数
  wsStore.setOnRoomJoined((roomId, users) => {
    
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
  wsStore.setOnResync(() => {
    void resyncMessages()
    karaokeStore.handleResync()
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
  wsStore.setOnAdminChanged(null)
  mobileMediaQuery?.removeEventListener('change', syncMobileLayout)
  stopAutoRefresh()

  // 清理 WebSocket
  destroyChat()

  // 一起听：离开页面时清理本地状态（跨账号/跨页面不残留）
  listenStore.reset()

  // 清理输入状态定时器
  if (typingTimer) {
    clearTimeout(typingTimer)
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
  // 只有在消息增加且不是加载历史消息时才处理
  if (newLength > oldLength && !isLoadingHistory.value) {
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

// 加载用户房间列表
const loadUserRooms = async (restoreView = false) => {
  try {
    const result = await getUserRooms()
    if (result.code === 0) {
      // K 歌暂停期间：连存量 K 歌房也不在房间列表显示
      roomList.value = (result.data || []).filter(
        (r: any) => KARAOKE_ENABLED || r.room_type !== 'karaoke'
      )

      // 仅首次加载恢复界面：Tab、是否在聊天页、上次房间；不在刷新时强行进房间
      if (restoreView) {
        const savedRoomId = localStorage.getItem('currentRoomId')
        const savedTab = readSavedTab()
        const savedChatOpen = localStorage.getItem(APP_CHAT_OPEN_KEY) === '1'
        activeTab.value = savedTab

        if (savedRoomId && roomList.value.length > 0) {
          const savedRoom = roomList.value.find((r: any) => r.id == savedRoomId)
          if (savedRoom) {
            // 恢复房间上下文，但只有「离开时正停在聊天页」才重新打开聊天
            const openChat = isMobile.value && savedTab === 'messages' && savedChatOpen
            await handleSelectRoom(savedRoom, { restoreTab: savedTab, openChat })
          }
        }
        persistShellState()
      }
    }
  } catch (error) {
    console.error('加载房间列表失败:', error)
  }
}

// ==================== 消息加载 ====================

let messageLoadSeq = 0
const loadRoomMessages = async (roomId: number) => {
  const seq = ++messageLoadSeq
  messagesLoading.value = true
  chatStore.clearMessages()
  currentPage.value = 1

  try {
    const result = await getMessageList(roomId, 1, 100)
    if (seq !== messageLoadSeq || currentRoom.value?.id !== roomId) return
    if (result.code === 0 && result.data) {
      const serverUrl = import.meta.env.VITE_SERVER_URL || ''

      // 后端已经格式化好了消息，直接映射字段
      const convertedMessages: ChatMessageItem[] = result.data.messages.map(msg => {
        // 映射消息类型：normal/reply -> text
        let msgType = msg.type
        if (msgType === 'normal' || msgType === 'reply') {
          msgType = 'text'
        }

        // 处理图片URL
        let imageUrl = msg.imageUrl
        if (imageUrl && !imageUrl.startsWith('http://') && !imageUrl.startsWith('https://') && !imageUrl.startsWith('blob:')) {
          imageUrl = serverUrl + imageUrl
        }

        // 处理视频URL
        let videoUrl = msg.videoUrl
        if (videoUrl && !videoUrl.startsWith('http://') && !videoUrl.startsWith('https://') && !videoUrl.startsWith('blob:')) {
          videoUrl = serverUrl + videoUrl
        }

        // 处理视频缩略图URL
        let videoThumbnail = msg.videoThumbnail
        if (videoThumbnail && !videoThumbnail.startsWith('http://') && !videoThumbnail.startsWith('https://') && !videoThumbnail.startsWith('blob:')) {
          videoThumbnail = serverUrl + videoThumbnail
        }

        // 处理文件URL
        let fileUrl = msg.fileUrl
        if (fileUrl && !fileUrl.startsWith('http://') && !fileUrl.startsWith('https://') && !fileUrl.startsWith('blob:')) {
          fileUrl = serverUrl + fileUrl
        }

        // 处理音频URL
        let audioUrl = msg.audioUrl
        if (audioUrl && !audioUrl.startsWith('http://') && !audioUrl.startsWith('https://') && !audioUrl.startsWith('blob:')) {
          audioUrl = serverUrl + audioUrl
        }

        // 处理头像URL
        let avatar = msg.sender?.avatar || ''
        if (avatar && !avatar.startsWith('http://') && !avatar.startsWith('https://') && !avatar.startsWith('blob:')) {
          avatar = serverUrl + avatar
        }

        return {
          id: msg.id,
          type: msgType as any,
          text: msg.text,
          time: new Date(msg.time),
          isOwn: msg.isOwn,
          sender: msg.sender ? {
            id: msg.sender.id,
            nickname: msg.sender.nickname || '未知用户',
            avatar: avatar
          } : undefined,
          username: msg.sender?.nickname,
          status: msg.isOwn ? 'sent' : undefined,
          readCount: msg.read_count || 0,
          // 图片
          imageUrl: imageUrl,
          // 视频
          videoUrl: videoUrl,
          videoThumbnail: videoThumbnail,
          videoDuration: msg.videoDuration,
          // 音频
          audioUrl: audioUrl,
          audioDuration: msg.audioDuration,
          audioName: msg.audioName,
          // 文件
          fileName: msg.fileName,
          fileSize: msg.fileSize,
          fileExtension: msg.fileExtension,
          fileUrl: fileUrl,
          // 通话记录
          call: msg.call,
          // 引用
          replyTo: msg.reply_to,
          // 编辑
          edited: msg.edited || false,
          editedAt: msg.edited_at
        }
      })

      chatStore.setMessages(convertedMessages)
      hasMoreMessages.value = result.data.has_more

      // 滚动到底部
      nextTick(() => {
        messageListRef.value?.scrollToBottom(false)
      })

      // 进入房间后消息会随视口观察被标记已读，稍后刷新一次房间列表，
      // 让侧边栏未读徽章及时归零（否则会停留在进入前的旧数值）
      const enterRoomId = roomId
      setTimeout(() => {
        if (currentRoom.value?.id === enterRoomId) {
          void refreshRoomList()
        }
      }, 1500)
    }
  } catch (error) {
    if (seq !== messageLoadSeq) return
    console.error('加载消息失败:', error)
    message.error('加载消息失败')
  } finally {
    if (seq === messageLoadSeq) messagesLoading.value = false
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

  return {
    id: msg.id,
    type: msgType as any,
    text: msg.text,
    time: new Date(msg.time),
    isOwn: msg.isOwn,
    sender: msg.sender
      ? { id: msg.sender.id, nickname: msg.sender.nickname || '未知用户', avatar: fix(msg.sender.avatar) }
      : undefined,
    username: msg.sender?.nickname,
    status: msg.isOwn ? 'sent' : undefined,
    readCount: msg.read_count || 0,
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
    replyTo: msg.reply_to,
    edited: msg.edited || false,
    editedAt: msg.edited_at
  }
}

// 轻量刷新房间列表（不改动当前选中房间，仅用于更新未读数等）
const refreshRoomList = async () => {
  try {
    const result = await getUserRooms()
    if (result.code === 0 && result.data) {
      roomList.value = result.data || []
    }
  } catch {
    // 静默失败
  }
}

// 把服务端消息并入本地（按 id 去重，保持时间顺序）
const mergeIncomingMessages = (list: any[]) => {
  const existing = new Set<string>()
  chatStore.messages.forEach((m) => {
    existing.add(String(m.id))
    if ((m as any).realId != null) existing.add(String((m as any).realId))
  })

  const additions: ChatMessageItem[] = []
  for (const raw of list) {
    const key = String(raw.id)
    if (existing.has(key)) continue
    existing.add(key)
    additions.push(mapApiMessage(raw))
  }

  if (additions.length > 0) {
    additions.sort((a, b) => a.time.getTime() - b.time.getTime())
    additions.forEach((m) => {
      m.isNew = false
      chatStore.addMessage(m)
    })
    if (isAtBottom.value) {
      nextTick(() => messageListRef.value?.scrollToBottom(true))
    } else {
      newMessageCount.value += additions.filter((m) => !m.isOwn && m.type !== 'system').length
    }
  }
}

// 连接恢复 / 页面回前台时的 HTTP 兜底补拉（重复触发由 store 侧去抖）
let resyncRunning = false
const resyncMessages = async () => {
  if (resyncRunning) return
  if (!currentRoom.value?.id || !wsStore.isAuthed) return
  resyncRunning = true
  try {
    const result = await getMessageList(currentRoom.value.id, 1, 100)
    if (result.code === 0 && result.data) {
      mergeIncomingMessages(result.data.messages || [])
    }
    await refreshRoomList()
  } catch {
    // 静默失败，下次恢复时再补
  } finally {
    resyncRunning = false
  }
}

const handleLoadMore = async () => {
  if (loadingMoreMessages.value || !hasMoreMessages.value || !currentRoom.value?.id) {
    return
  }

  loadingMoreMessages.value = true
  isLoadingHistory.value = true // 设置标志位

  // 记录加载前的滚动高度
  const container = messageListRef.value?.$el as HTMLElement
  const oldScrollHeight = container?.scrollHeight || 0

  try {
    // 使用page分页，不传lastTime
    currentPage.value++
    const result = await getMessageList(currentRoom.value.id, currentPage.value, 100)
    if (result.code === 0 && result.data) {
      const serverUrl = import.meta.env.VITE_SERVER_URL || ''

      const convertedMessages: ChatMessageItem[] = result.data.messages.map(msg => {
        let msgType = msg.type
        if (msgType === 'normal' || msgType === 'reply') {
          msgType = 'text'
        }

        // 处理图片URL
        let imageUrl = msg.imageUrl
        if (imageUrl && !imageUrl.startsWith('http://') && !imageUrl.startsWith('https://') && !imageUrl.startsWith('blob:')) {
          imageUrl = serverUrl + imageUrl
        }

        // 处理视频URL
        let videoUrl = msg.videoUrl
        if (videoUrl && !videoUrl.startsWith('http://') && !videoUrl.startsWith('https://') && !videoUrl.startsWith('blob:')) {
          videoUrl = serverUrl + videoUrl
        }

        // 处理视频缩略图URL
        let videoThumbnail = msg.videoThumbnail
        if (videoThumbnail && !videoThumbnail.startsWith('http://') && !videoThumbnail.startsWith('https://') && !videoThumbnail.startsWith('blob:')) {
          videoThumbnail = serverUrl + videoThumbnail
        }

        // 处理文件URL
        let fileUrl = msg.fileUrl
        if (fileUrl && !fileUrl.startsWith('http://') && !fileUrl.startsWith('https://') && !fileUrl.startsWith('blob:')) {
          fileUrl = serverUrl + fileUrl
        }

        // 处理音频URL
        let audioUrl = msg.audioUrl
        if (audioUrl && !audioUrl.startsWith('http://') && !audioUrl.startsWith('https://') && !audioUrl.startsWith('blob:')) {
          audioUrl = serverUrl + audioUrl
        }

        // 处理头像URL
        let avatar = msg.sender?.avatar || ''
        if (avatar && !avatar.startsWith('http://') && !avatar.startsWith('https://') && !avatar.startsWith('blob:')) {
          avatar = serverUrl + avatar
        }

        return {
          id: msg.id,
          type: msgType as any,
          text: msg.text,
          time: new Date(msg.time),
          isOwn: msg.isOwn,
          sender: msg.sender ? {
            id: msg.sender.id,
            nickname: msg.sender.nickname || '未知用户',
            avatar: avatar
          } : undefined,
          username: msg.sender?.nickname,
          status: msg.isOwn ? 'sent' : undefined,
          readCount: msg.read_count || 0,
          // 图片
          imageUrl: imageUrl,
          // 视频
          videoUrl: videoUrl,
          videoThumbnail: videoThumbnail,
          videoDuration: msg.videoDuration,
          // 音频
          audioUrl: audioUrl,
          audioDuration: msg.audioDuration,
          audioName: msg.audioName,
          // 文件
          fileName: msg.fileName,
          fileSize: msg.fileSize,
          fileExtension: msg.fileExtension,
          fileUrl: fileUrl,
          // 通话记录
          call: msg.call,
          // 引用
          replyTo: msg.reply_to,
          // 编辑
          edited: msg.edited || false,
          editedAt: msg.edited_at
        }
      })

      chatStore.prependMessages(convertedMessages)
      hasMoreMessages.value = result.data.has_more

      // 恢复滚动位置（保持在原来的消息位置）
      nextTick(() => {
        if (container) {
          const newScrollHeight = container.scrollHeight
          container.scrollTop = newScrollHeight - oldScrollHeight
        }

        // 手动触发新加载消息的已读检测
        const newIds = convertedMessages
          .filter(msg => !msg.isOwn && msg.type !== 'system' && msg.id)
          .map(msg => Number(msg.id))
        
        if (newIds.length > 0) {
          messageListRef.value?.observeMessagesBatch(newIds)
        }

        // 延迟重置标志位，确保 watch 不会触发
        setTimeout(() => {
          isLoadingHistory.value = false
        }, 100)
      })
    }
  } catch (error) {
    console.error('加载更多消息失败:', error)
    isLoadingHistory.value = false
  } finally {
    loadingMoreMessages.value = false
  }
}

// ==================== 创建房间 ====================
const createRoomVisible = ref(false)
const createRoomLoading = ref(false)
const createRoomForm = reactive({
  name: '',
  description: '',
  password: '',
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
    }

    if (createRoomForm.password.trim()) {
      params.password = createRoomForm.password.trim()
    }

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

const handleSelectRoom = async (
  room: any,
  options: { restoreTab?: AppTabKey; openChat?: boolean } = {}
) => {
  if (!room || !room.id) {
    console.error('房间信息无效:', room)
    return
  }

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

  // 加载房间消息
  await loadRoomMessages(roomId)

  // 获取房间人数（仅获取总人数，在线人数等WebSocket更新）
  try {
    const result = await getRoomUserCount(roomId)
    if (result.code === 0 && currentRoom.value?.id === roomId) {
      currentRoom.value.totalUsers = result.data.total_count
      // 刷新页面时，使用HTTP返回的在线人数
      // 如果HTTP返回0，至少显示1（自己）
      currentRoom.value.onlineUsers = Math.max(1, result.data.online_count)
    }
  } catch (error) {
    console.error('获取房间人数失败:', error)
  }

  // 加载亲密度信息（仅私密房间）- 必须在 WebSocket 加入之前加载
  if (room.private === 1) {
    await intimacyStore.loadIntimacyInfo(roomId)
  } else {
    intimacyStore.clearIntimacy()
  }

  // 加入 WebSocket 房间（会触发room_joined事件，更新准确的在线人数）
  if (wsStore.isAuthed) {
    enterRoom(roomId)
    
    // 等待 WebSocket 更新在线人数后，检查是否需要启动亲密度互动
    // 使用 nextTick 确保 WebSocket 事件已处理
    nextTick(() => {
      setTimeout(() => {
        
        if (isRoomVisible.value &&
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
        } else {
        }
      }, 300) // 给 WebSocket 一些时间更新
    })
  }

  // 设置 chatStore 的当前房间并同步锁定状态
  chatStore.setCurrentRoom({
    id: roomId,
    name: room.name,
    isLocked: room.lock === 1,
    onlineUsers: currentRoom.value.onlineUsers,
    totalUsers: currentRoom.value.totalUsers,
    isPrivate: room.private === 1
  })

  // K 歌房暂时停用：所有 K 歌入口隐藏，存量 K 歌房按普通聊天房处理
  if (KARAOKE_ENABLED && room.room_type === 'karaoke') {
    karaokeStore.enterRoom(roomId)
  } else {
    karaokeStore.exitRoom()
  }

  // 更新软删除消息数量（仅管理员需要）
  if (userStore.isAdmin) {
    await updateDeletedCount()
  }
}

// 刷新：重载房间列表 + 当前房间消息
const handleRefresh = async () => {
  await loadUserRooms()
  if (currentRoom.value?.id) {
    await loadRoomMessages(currentRoom.value.id)
  }
}

const handleLeaveRoomAction = async (room: any) => {
  try {
    const result = await leaveRoom(room.id)
    if (result.code === 0) {
      message.success('已退出房间')
      await loadUserRooms()
      if (currentRoom.value?.id === room.id) {
        currentRoom.value = null
        mobileChatOpen.value = false
        messagesLoading.value = false
        clearBondNotification()
        localStorage.removeItem('currentRoomId')
        persistShellState()
        chatStore.clearMessages()
      }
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

// 清理房间消息
const handleClearRoom = async (hardDelete: boolean) => {
  if (!currentRoom.value) return

  const actionText = hardDelete ? '物理删除' : '软删除'

  Modal.confirm({
    title: `确认${actionText}所有消息？`,
    content: hardDelete
      ? '物理删除将永久删除所有消息和文件，无法恢复！'
      : '软删除的消息可以通过"恢复消息"功能恢复。',
    okText: '确认',
    okType: hardDelete ? 'danger' : 'primary',
    cancelText: '取消',
    onOk: async () => {
      try {
        const result = await clearRoomMessages(currentRoom.value!.id, hardDelete)
        if (result.code === 0) {
          message.success(`${actionText}成功，共删除 ${result.data.deleted_messages} 条消息`)

          // 清空本地消息列表
          chatStore.clearMessages()

          // 重新加载消息
          await loadRoomMessages(currentRoom.value!.id)

          // 更新软删除消息数量
          await updateDeletedCount()

          // 通过 WebSocket 广播清理事件
          broadcastClearRoom(hardDelete)
        } else {
          message.error(result.msg || `${actionText}失败`)
        }
      } catch (error: any) {
        message.error(error.message || `${actionText}失败`)
      }
    }
  })
}

// 恢复房间消息
const handleRestoreRoom = async () => {
  if (!currentRoom.value) return

  if (deletedCount.value === 0) {
    message.info('没有可恢复的消息')
    return
  }

  Modal.confirm({
    title: '确认恢复消息？',
    content: `将恢复 ${deletedCount.value} 条软删除的消息。`,
    okText: '确认',
    cancelText: '取消',
    onOk: async () => {
      try {
        const result = await restoreRoomMessages(currentRoom.value!.id)
        if (result.code === 0) {
          message.success(`恢复成功，共恢复 ${result.data.restored_messages} 条消息`)

          // 重新加载消息
          await loadRoomMessages(currentRoom.value!.id)

          // 更新软删除消息数量
          await updateDeletedCount()

          // 通过 WebSocket 广播恢复事件
          broadcastRestoreRoom()
        } else {
          message.error(result.msg || '恢复失败')
        }
      } catch (error: any) {
        message.error(error.message || '恢复失败')
      }
    }
  })
}

// 更新软删除消息数量
const updateDeletedCount = async () => {
  if (!currentRoom.value) return

  try {
    const result = await getDeletedMessagesCount(currentRoom.value.id)
    if (result.code === 0) {
      deletedCount.value = result.data.count
    }
  } catch (error) {
    console.error('获取软删除消息数量失败:', error)
  }
}

// ==================== 消息操作 ====================

// 处理滚动位置变化
const handleScrollChange = (atBottom: boolean) => {
  const wasAtBottom = isAtBottom.value
  isAtBottom.value = atBottom
  // 如果滚动到底部，清除所有计数
  if (atBottom) {
    newMessageCount.value = 0
    ownSentMessageCount.value = 0
    // 刚读到底（从未读状态转为已读）→ 轻量刷新房间列表，让未读徽章及时清零
    if (!wasAtBottom) {
      void refreshRoomList()
    }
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

const handleSendMessage = async (text: string) => {
  if (!currentRoom.value?.id) {
    message.warning('请先选择房间')
    return
  }

  if (!userStore.userInfo) {
    message.error('请先登录')
    return
  }

  // 保存引用信息（发送后清除）
  const currentReplyTo = replyToMessage.value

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
      currentRoom.value.id,
      text,
      currentReplyTo ? Number(currentReplyTo.id) : undefined
    )

    if (result.code === 0 && result.data) {
      // 更新消息ID和状态（统一：id 换真实值 + 记录 realId，供去重与焚毁/引用使用）
      const msg = chatStore.messages.find(m => m.id === tempId)
      if (msg) {
        msg.id = result.data.id
        ;(msg as any).realId = Number(result.data.id)
        msg.status = 'sent'
      }

      // 私密房间：处理亲密度信息（注意：intimacy在result根级别，不是result.data下）
      if (currentRoom.value?.isPrivate && result.intimacy && result.intimacy.code === 0) {
        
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
      if (!isAtBottom.value) {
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
  if (!currentRoom.value?.id) {
    message.warning('请先选择房间')
    return
  }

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
    const result = await sendImageMessage(currentRoom.value.id, file)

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


      // 短暂延迟后更新临时消息（让用户看到100%）
      setTimeout(() => {
        // 释放临时URL
        URL.revokeObjectURL(tempImageUrl)

        // 清除进度（隐藏进度遮罩）
        delete uploadProgress.value[tempId]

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
        if (currentRoom.value?.isPrivate && result.intimacy && result.intimacy.code === 0) {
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
        if (!isAtBottom.value) {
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
  if (!currentRoom.value?.id) {
    message.warning('请先选择房间')
    return
  }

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

  // 模拟上传进度（视频上传较慢）
  const progressInterval = setInterval(() => {
    if (uploadProgress.value[tempId] < 40) {
      // 0-40%: 较慢增长，每次增加2-5%
      uploadProgress.value[tempId] += Math.random() * 3 + 2
      if (uploadProgress.value[tempId] > 40) {
        uploadProgress.value[tempId] = 40
      }
    } else if (uploadProgress.value[tempId] < 70) {
      // 40-70%: 非常慢的增长，每次增加0.3-1%
      uploadProgress.value[tempId] += Math.random() * 0.7 + 0.3
      if (uploadProgress.value[tempId] > 70) {
        uploadProgress.value[tempId] = 70
      }
    }
  }, 300)

  try {
    // 上传视频
    const result = await sendVideoMessage(currentRoom.value.id, file)

    // 清除进度模拟
    clearInterval(progressInterval)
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


      // 短暂延迟后更新临时消息（让用户看到100%）
      setTimeout(() => {
        // 释放临时URL
        URL.revokeObjectURL(tempVideoUrl)

        // 清除进度（隐藏进度遮罩）
        delete uploadProgress.value[tempId]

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
        if (currentRoom.value?.isPrivate && result.intimacy && result.intimacy.code === 0) {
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
        if (!isAtBottom.value) {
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
      message.error(result.msg || result.message || '视频发送失败')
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
    let errorMsg = '视频发送失败'
    if (error.message) {
      if (error.message.includes('timeout')) {
        errorMsg = '视频上传超时，请检查网络连接或尝试压缩视频'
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
  if (!currentRoom.value?.id) {
    message.warning('请先选择房间')
    return
  }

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
    const result = await sendAudioMessage(currentRoom.value.id, file, recordedDuration)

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

      // 短暂延迟后更新临时消息（让用户看到100%）
      setTimeout(() => {
        // 释放临时URL
        URL.revokeObjectURL(tempAudioUrl)

        // 清除进度（隐藏进度遮罩）
        delete uploadProgress.value[tempId]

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
        if (currentRoom.value?.isPrivate && result.intimacy && result.intimacy.code === 0) {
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
        if (!isAtBottom.value) {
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
  if (!currentRoom.value?.id) {
    message.warning('请先选择房间')
    return
  }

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
    const result = await sendFileMessage(currentRoom.value.id, file)

    clearInterval(progressInterval)
    uploadProgress.value[tempId] = 100

    if (result.code === 0 && result.data) {
      const serverUrl = import.meta.env.VITE_SERVER_URL || ''
      const rawUrl = result.data.fileUrl || (result.data as any).file_url || ''
      const fullFileUrl = rawUrl && !rawUrl.startsWith('http://') && !rawUrl.startsWith('https://')
        ? serverUrl + rawUrl
        : rawUrl

      setTimeout(() => {
        delete uploadProgress.value[tempId]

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
        if (currentRoom.value?.isPrivate && result.intimacy && result.intimacy.code === 0) {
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

        if (!isAtBottom.value) {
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

// 回复消息
const handleReplyMessage = (msg: any) => {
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
    content: '焚毁后消息将永久删除，且所有人都无法查看，确定要焚毁这条消息吗？',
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
</script>

<style lang="scss" scoped>
// 变量已通过 vite.config.ts 全局导入

// 主容器 - 使用固定定位占满整个视口
.chat-app {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  background: $bg-color-page;
  font-family: $font-family-body;
  color: $text-primary;
  overflow: hidden;
}

// 深色模式
html.dark-mode .chat-app {
  background: $bg-color-page-dark;
  color: $text-primary-dark;

  .app-side {
    border-color: $border-base-dark;
  }

  .app-page-panel {
    background: $bg-color-dark;
  }

  .chat-main {
    background: $chat-canvas-dark;
  }

  .chat-header {
    background: $bg-color-elevated-dark;
    border-color: $border-hairline-dark;
  }

  .chat-back-btn {
    color: $text-secondary-dark;

    &:active {
      background: rgba($primary-light, 0.15);
    }
  }

  .input-area {
    background: $chat-canvas-dark;
    border-color: $border-hairline-dark;
  }

  :deep(.loading-state) {
    color: $text-tertiary-dark;
  }

  :deep(.empty-text) {
    color: $text-primary-dark;
  }

  :deep(.empty-hint) {
    color: $text-tertiary-dark;
  }

  :deep(.load-more-btn) {
    background: rgba($primary-color, 0.15);
    border-color: rgba($primary-color, 0.3);
  }

  // 深色模式 - 消息气泡
  :deep(.msg-bubble) {
    background: $bg-bubble-dark;
    color: $text-primary-dark;

    &.msg-bubble-own {
      background: $primary-color;
      color: white;
    }
  }

  :deep(.system-badge) {
    background: rgba($text-tertiary-dark, 0.15);
    color: $text-tertiary-dark;
  }

  :deep(.msg-sender),
  :deep(.msg-time),
  :deep(.msg-meta-own) {
    color: $text-tertiary-dark;
  }

  :deep(.file-message) {
    background: $bg-bubble-dark;
    border-color: $border-base-dark;
  }

  :deep(.file-name) {
    color: $text-primary-dark;
  }

  :deep(.file-size) {
    color: $text-tertiary-dark;
  }

  // 深色模式 - 输入栏
  :deep(.tool-btn) {
    color: $text-tertiary-dark;

    &:hover:not(:disabled) {
      background: rgba($primary-color, 0.15);
      border-color: rgba($primary-color, 0.3);
    }
  }

  :deep(.text-input) {
    background: $bg-color-dark;
    color: $text-primary-dark;
    border-color: $border-base-dark;

    &::placeholder {
      color: $text-placeholder-dark;
    }

    &:focus {
      box-shadow: 0 0 0 3px rgba($primary-color, 0.15);
    }
  }

  :deep(.emoji-btn) {
    color: $text-tertiary-dark;

    &:hover:not(:disabled) {
      background: rgba($primary-color, 0.15);
    }
  }

  :deep(.attach-menu) {
    background: $bg-color-elevated-dark;
    border-color: $border-base-dark;
    box-shadow: $box-shadow-lg-dark;
  }

  :deep(.attach-item) {
    span {
      color: $text-secondary-dark;
    }

    &:hover {
      background: rgba($primary-color, 0.08);

      span {
        color: $text-primary-dark;
      }
    }
  }

  // 深色模式 - 新消息提示
  .new-message-tip {
    background: $bg-color-elevated-dark;
    border-color: $primary-color;
    box-shadow: $box-shadow-lg-dark;

    &:hover {
      background: $primary-color;
      color: white;
      box-shadow: $box-shadow-lg-dark, 0 6px 20px rgba($primary-color, 0.4);
    }
  }
}

// App 壳：Rail 之外的工作区
.app-workspace {
  flex: 1;
  min-width: 0;
  height: 100%;
  display: flex;
  overflow: hidden;
}

// 消息列表列（PC 固定宽度，移动端整页）
.app-side {
  width: $app-side-width;
  flex-shrink: 0;
  min-height: 0;
  overflow: hidden;
  border-right: 1px solid $border-base;
}

// 成员 / 我的整页
.app-page-panel {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: $bg-color;
}

// 主聊天区域 - 关键的flex布局
.chat-main {
  position: relative; // 为 IntimacyPanel 提供定位上下文
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  height: 100%;
  overflow: hidden;
  background: $chat-canvas;
}

// 聊天头部 - 固定高度
.chat-header {
  position: relative; // 为 IntimacyPanel 提供定位上下文
  flex: 0 0 $app-header-height;
  display: flex;
  align-items: center;
  padding: 0 $spacing-sm;
  gap: $spacing-sm;
  background: $bg-color-elevated;
  border-bottom: 1px solid $border-hairline;
}

.chat-back-btn {
  width: $control-height-lg;
  height: $control-height-lg;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  border: none;
  border-radius: $border-radius-base;
  background: transparent;
  color: $text-secondary;
  cursor: pointer;

  &:active {
    background: rgba($primary-color, 0.1);
  }

  svg {
    width: $icon-nav;
    height: $icon-nav;
  }
}

// 消息区域 - 占据剩余空间，内部滚动
.messages-area {
  flex: 1 1 0;
  min-height: 0;
  overflow: hidden;
  position: relative;
}

// 新消息提示按钮
.new-message-tip {
  position: absolute;
  bottom: 20px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 18px;
  background: $bg-color-elevated;
  color: $primary-color;
  border: 1px solid $primary-color;
  border-radius: $border-radius-round;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  box-shadow: $box-shadow-lg;
  z-index: 100;
  transition: background-color $transition-base, color $transition-base, transform $transition-base, box-shadow $transition-base;
  white-space: nowrap;

  svg {
    width: 18px;
    height: 18px;
    flex-shrink: 0;
  }

  span {
    font-weight: 600;
  }

  &:hover {
    background: $primary-color;
    color: white;
    transform: translateX(-50%) translateY(-2px);
    box-shadow: $box-shadow-lg, 0 6px 20px rgba($primary-color, 0.3);
  }

  &:active {
    transform: translateX(-50%) scale(0.98);
  }
}

// 新消息提示动画
.new-msg-fade-enter-active,
.new-msg-fade-leave-active {
  transition: opacity 0.3s ease, transform 0.3s ease;
}

.new-msg-fade-enter-from {
  opacity: 0;
  transform: translateX(-50%) translateY(10px);
}

.new-msg-fade-leave-to {
  opacity: 0;
  transform: translateX(-50%) translateY(10px);
}

// 输入区域 - 固定高度
.input-area {
  flex: 0 0 auto;
  padding: $spacing-sm $spacing-md;
  padding-bottom: calc(#{$spacing-sm} + env(safe-area-inset-bottom, 0px));
  background: $chat-canvas;
  border-top: 1px solid $border-hairline;
  position: relative;
}

// 紧凑表单样式
:deep(.compact-form) {
  .ant-form-item {
    margin-bottom: 12px;
  }

  &.mb-0,
  .mb-0 {
    margin-bottom: 0;
  }
}

// 平板：收窄列表列
@media (max-width: 1023px) {
  .app-side {
    width: $app-side-width-compact;
  }
}

// 移动端：底部 Tab + 单页
@media (max-width: 768px) {
  .chat-app {
    flex-direction: column;
  }

  .app-workspace {
    flex-direction: column;
    height: auto;
    min-height: 0;
  }

  .app-side {
    width: 100%;
    flex: 1;
    min-height: 0;
    border-right: none;
  }

  .app-page-panel {
    flex: 1;
    min-height: 0;
  }

  .chat-main {
    width: 100%;
    flex: 1;
    min-height: 0;
    height: auto;
  }

  .chat-header {
    padding: 0 $spacing-sm;
  }

  .input-area {
    padding: $spacing-sm ($spacing-sm + $spacing-xs);
    padding-bottom: calc(#{$spacing-sm} + env(safe-area-inset-bottom, 0px));
  }
}
</style>
