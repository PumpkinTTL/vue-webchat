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
          <MessageList ref="messageListRef" :room-id="currentRoom?.id" :messages="messages" :loading="messagesLoading" :has-more="hasMoreMessages"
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
            :current-room="currentRoom" :deleted-count="deletedCount" :soft-clear-count="softClearCount"
            :recording-level="recordLevel" :recording-seconds="recordSeconds" :recording-ready="recordReady" :recording-active="recordActive" @send="handleSendMessage"
            @send-image="handleSendImage" @send-video="handleSendVideo" @send-audio="handleSendAudio" @send-file="handleSendFile"
            @start-recording="handleStartRecording" @stop-recording="handleStopRecording" @cancel-recording="handleCancelRecording" @typing="handleTyping"
            @cancel-reply="handleCancelReply" @toggle-lock="handleToggleLock" @clear-room="handleClearRoom"
            @restore-room="handleRestoreRoom" @open-history="handleOpenHistory" @open-notes="showNotesPanel = true"
            @voice-call="handleAttachVoiceCall" />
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
  <RoomNotesPanel
    v-if="currentRoom?.isPrivate && !currentRoom.isKaraoke"
    :key="currentRoom.id"
    v-model:open="showNotesPanel"
    :room-id="currentRoom.id"
  />
</template>

<script setup lang="ts">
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
import RoomNotesPanel from '@/components/index/RoomNotesPanel.vue'
import ListenInviteBubble from '@/components/index/ListenInviteBubble.vue'
import ListenPill from '@/components/index/ListenPill.vue'
import KaraokeRoom from '@/components/karaoke/KaraokeRoom.vue'
import { useChatWorkspace } from '@/composables/useChatWorkspace'

const {
  userStore,
  intimacyStore,
  karaokeStore,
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
  handleClearRoom,
  handleRestoreRoom,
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
} = useChatWorkspace()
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
