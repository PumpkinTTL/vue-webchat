<template>
  <div class="v2-root v2-shell" :data-v2-accent="accent">
    <!-- 桌面端顶部 42px 外骨架工具条（自左上角自然顶齐，零左上留白；手机端隐藏） -->
    <header class="v2-topbar" aria-label="顶部菜单栏">
      <div class="v2-topbar__left">
        <button
          type="button"
          class="v2-top-icon"
          :title="sidebarCollapsed ? '展开侧边栏' : '收起侧边栏'"
          :aria-label="sidebarCollapsed ? '展开侧边栏' : '收起侧边栏'"
          @click="sidebarCollapsed = !sidebarCollapsed"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="4" width="18" height="16" rx="3" />
            <path d="M9 4v16" />
          </svg>
        </button>

        <nav class="v2-top-menu" aria-label="快捷操作">
          <button type="button" class="v2-top-menu__item" @click="handleCreateRoom">新建房间</button>
          <button type="button" class="v2-top-menu__item" @click="handleJoinRoom">加入房间</button>
          <button type="button" class="v2-top-menu__item" @click="handleRefresh">刷新</button>
        </nav>
      </div>
    </header>

    <!-- 骨架主行：左侧 52px 外侧细导航条 + 完整内嵌圆角主卡片 -->
    <div class="v2-shell-body">
      <aside class="v2-outer-rail" aria-label="主导航">
        <div class="v2-outer-rail__nav">
          <button
            type="button"
            class="v2-rail-btn"
            :class="{ 'is-active': activeTab === 'messages' }"
            title="消息"
            aria-label="消息"
            @click="switchTab('messages')"
          >
            <svg v-if="activeTab === 'messages'" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 3C6.8 3 2.5 6.6 2.5 11.1c0 2.3 1.1 4.4 2.9 5.9-.2 1.3-.8 2.6-1.4 3.4-.2.3 0 .6.4.6 1.7-.2 3.3-.8 4.4-1.6 1 .3 2.1.5 3.2.5 5.2 0 9.5-3.6 9.5-8.1S17.2 3 12 3z" />
            </svg>
            <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
            </svg>
            <span v-if="unreadRoomCount > 0" class="v2-rail-dot" />
          </button>

          <button
            type="button"
            class="v2-rail-btn"
            :class="{ 'is-active': activeTab === 'me' }"
            title="设置与个人空间"
            aria-label="设置"
            @click="switchTab(activeTab === 'me' ? 'messages' : 'me')"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3.2" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
        </div>

        <div class="v2-outer-rail__bottom">
          <button
            type="button"
            class="v2-rail-btn is-sm"
            :title="isDarkMode ? '切换浅色模式' : '切换深色模式'"
            aria-label="切换深浅主题"
            @click="handleToggleTheme"
          >
            <svg v-if="isDarkMode" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="4.5" />
              <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
            </svg>
            <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z" />
            </svg>
          </button>

          <button
            type="button"
            class="v2-rail-avatar"
            :title="`${myDisplayName} · 个人空间`"
            aria-label="个人空间"
            @click="switchTab('me')"
          >
            <V2Avatar :src="myAvatarUrl" :name="myDisplayName" :size="30" :radius="8" tone="warm" />
            <span class="v2-rail-online" :class="{ 'is-online': wsConnected }" />
          </button>
        </div>
      </aside>

      <!-- 完整内嵌圆角主卡片（会话列表 + 聊天主舞台共同内嵌于外骨架之中） -->
      <div class="v2-workspace">
      <V2MessagesPanel
        v-show="isMobile ? (activeTab === 'messages' && !mobileChatOpen) : !sidebarCollapsed"
        :rooms="roomList"
        :active-room-id="currentRoom?.id"
        :ws-connected="wsConnected"
        :is-dark="isDarkMode"
        :me-open="activeTab === 'me'"
        @select-room="handleV2SelectRoom"
        @leave-room="handleLeaveRoomAction"
        @create-room="handleCreateRoom"
        @join-room="handleJoinRoom"
        @refresh="handleRefresh"
        @toggle-theme="handleToggleTheme"
        @switch-tab="switchTab"
      />

      <!-- 右侧内嵌圆角画布容器（Inset Shell：桌面端以 14px 圆角 + 极细发丝边收容主内容，手机端全屏无缝） -->
      <div class="v2-stage-shell" :class="{ 'is-sidebar-collapsed': sidebarCollapsed }">
        <!-- 个人空间（桌面端在右侧内嵌画布打开，左侧房间常驻；手机端占全屏） -->
        <Transition name="v2-view-fade" mode="out-in">
          <V2MePanel
            v-if="activeTab === 'me'"
            :ws-connected="wsConnected"
            :is-dark="isDarkMode"
            :auto-refresh="autoRefresh"
            :room-count="roomList.length"
            :show-back="!isMobile"
            @back="switchTab('messages')"
            @toggle-theme="handleToggleTheme"
            @toggle-auto-refresh="toggleAutoRefresh"
          />
        </Transition>

        <!-- 核心聊天 + 平铺双人笔记栏 -->
        <div v-show="showChat" class="v2-chat-stage">
        <KaraokeRoom
          v-if="isKaraokeRoomView"
          :room-name="currentRoom?.name || 'K歌房'"
          :show-back="isMobile && mobileChatOpen"
          @back="closeMobileChat"
        />
        <!-- 桌面未选房间时的极简温润留白画布 -->
        <section v-else-if="!currentRoom" class="v2-welcome">
          <div class="v2-welcome__stage">
            <div class="v2-welcome__mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
              </svg>
            </div>
            <h2>{{ welcomeGreeting }}，{{ userStore.userInfo?.nick_name || '朋友' }}</h2>
            <p>从左侧选择一段对话，或随时开启新的空间</p>
            <div class="v2-welcome__actions">
              <button type="button" class="v2-btn v2-btn--primary" @click="handleCreateRoom">
                新建房间
              </button>
              <button type="button" class="v2-btn v2-btn--ghost" @click="handleJoinRoom">
                加入房间
              </button>
            </div>
          </div>
        </section>

        <main v-else class="v2-chat-main">
          <div class="v2-header-anchor">
            <V2ChatHeader
              :room-name="currentRoom?.name"
              :total-users="currentRoom?.totalUsers || 0"
              :online-users="currentRoom?.onlineUsers || 0"
              :ws-connected="wsConnected"
              :is-private-room="currentRoom?.isPrivate || false"
              :typing-users="typingUsers"
              :is-locked="currentRoom?.lock === 1"
              :intimacy-info="intimacyStore.currentIntimacy"
              :show-floating-hearts="showFloatingHearts"
              :hearts-animation-key="heartsAnimationKey"
              :show-back="isMobile && mobileChatOpen"
              :show-notes-entry="!!(currentRoom?.isPrivate && !currentRoom?.isKaraoke)"
              :notes-open="showNotesPanel"
              :info-open="showRoomInfoPanel"
              :intimacy-open="showIntimacyPanel"
              @back="closeMobileChat"
              @toggle-intimacy-panel="toggleIntimacyPanel"
              @voice-call="handleAttachVoiceCall"
              @toggle-notes="toggleNotesPanel"
              @open-history="handleOpenHistory"
              @toggle-info="toggleRoomInfoPanel"
            />
          </div>

          <section class="v2-messages-area">
            <V2MessageList
              ref="messageListRef"
              :room-id="currentRoom?.id"
              :messages="messages"
              :loading="messagesLoading"
              :has-more="hasMoreMessages"
              :loading-more="loadingMoreMessages"
              :upload-progress="uploadProgress"
              :has-reply="!!replyToMessage"
              @load-more="handleLoadMore"
              @reply="handleReplyMessage"
              @burn="handleBurnMessage"
              @edit="handleEditMessage"
              @resend="handleResendMessage"
              @sync="handleAudioSync"
              @scroll-change="handleScrollChange"
              @voice-call="handleVoiceCall"
            />

            <Transition name="v2-tip-fade">
              <button v-if="totalUnreadCount > 0" type="button" class="v2-new-msg-tip" @click="handleScrollToNewMessage">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M12 5v14M19 12l-7 7-7-7" />
                </svg>
                <span>{{ unreadMessageText }}</span>
              </button>
            </Transition>
          </section>

          <footer class="v2-input-area">
            <V2ListenInviteBubble />
            <V2InputBar
              ref="inputBarRef"
              :disabled="isInputDisabled"
              :reply-to="replyToMessage"
              :is-admin="userStore.isAdmin"
              :current-room="currentRoom"
              :recording-level="recordLevel"
              :recording-seconds="recordSeconds"
              :recording-ready="recordReady"
              :recording-active="recordActive"
              @send="handleSendMessage"
              @send-image="handleSendImage"
              @send-video="handleSendVideo"
              @send-audio="handleSendAudio"
              @send-file="handleSendFile"
              @start-recording="handleStartRecording"
              @stop-recording="handleStopRecording"
              @cancel-recording="handleCancelRecording"
              @typing="handleTyping"
              @cancel-reply="handleCancelReply"
              @open-history="handleOpenHistory"
              @open-notes="openNotesFromInfo"
              @voice-call="handleAttachVoiceCall"
            />
          </footer>
        </main>

        <V2RoomNotesPanel
          v-if="currentRoom?.isPrivate && !currentRoom?.isKaraoke"
          :key="currentRoom.id"
          v-model:open="showNotesPanel"
          :room-id="currentRoom.id"
        />

        <V2RoomInfoPanel
          v-if="currentRoom"
          v-model:open="showRoomInfoPanel"
          :room="currentRoom"
          :total-users="currentRoom?.totalUsers || 0"
          :online-users="currentRoom?.onlineUsers || 0"
          :ws-connected="wsConnected"
          :is-admin="userStore.isAdmin"
          :is-owner="isCurrentRoomOwner"
          :avatar-updating="roomAvatarUpdating"
          :message-stats="deletedStats"
          :intimacy-info="intimacyStore.currentIntimacy"
          :encryption-status="encryptionStatus"
          :encryption-repairing="encryptionRepairing"
          @voice-call="handleAttachVoiceCall"
          @open-history="handleOpenHistory"
          @open-notes="openNotesFromInfo"
          @open-intimacy="openIntimacyFromInfo"
          @toggle-lock="handleToggleLock"
          @toggle-private="handleTogglePrivate"
          @update-avatar="handleRoomAvatarChange"
          @open-message-manager="openMessageManagerFromInfo"
          @open-member-manager="openMemberManagerFromInfo"
          @repair-encryption="repairEncryption"
          @leave-room="handleLeaveRoomAction"
        />

        <V2RoomMessageManager
          v-if="currentRoom && userStore.isAdmin"
          v-model:open="showMessageManager"
          :room="currentRoom"
          :message-stats="deletedStats"
          :refresh-stats="updateDeletedCount"
          @changed="handleMessageManagerChanged"
        />

        <V2RoomMemberManager
          v-if="currentRoom && userStore.isAdmin"
          v-model:open="showMemberManager"
          :room="currentRoom"
          :current-user-id="Number(userStore.userInfo?.id) || 0"
          @changed="handleMemberManagerChanged"
        />

        <V2IntimacyPanel
          v-if="currentRoom"
          :visible="showIntimacyPanel"
          :intimacy-info="currentRoom.isPrivate ? intimacyStore.currentIntimacy : null"
          :levels="intimacyStore.levels"
          :interaction="intimacyStore.interaction"
          :current-user="userStore.userInfo"
          :partner="intimacyPartner"
          :room-id="currentRoom?.id"
          :is-private-room="!!currentRoom.isPrivate"
          :is-owner="isCurrentRoomOwner"
          :total-users="currentRoom?.totalUsers || 0"
          :is-both-online="currentRoom?.totalUsers === 2 && currentRoom?.onlineUsers === 2"
          @close="handleCloseIntimacyPanel"
          @toggle-exp-toast="handleToggleExpToast"
          @toggle-bond-effect="handleToggleBondEffect"
          @toggle-private="handleTogglePrivate"
        />
        </div>
      </div>
    </div>
    </div>

    <V2TabBar
      v-if="isMobile && !mobileChatOpen"
      :active="activeTab"
      :unread="unreadRoomCount"
      @change="switchTab"
    />

    <ListenPill />

    <!-- 纯原生手写：创建房间弹窗（零 AntD） -->
    <V2Modal :open="createRoomVisible" title="创建房间" width="430px" @close="resetCreateRoomForm">
      <form class="v2-form" @submit.prevent="submitCreateRoom">
        <label class="v2-field">
          <span>房间名称 *</span>
          <input
            v-model="createRoomForm.name"
            type="text"
            maxlength="20"
            placeholder="给房间起个名字（最多 20 字）"
            autocomplete="off"
          />
        </label>

        <label class="v2-field">
          <span>房间简介</span>
          <textarea
            v-model="createRoomForm.description"
            rows="2"
            maxlength="100"
            placeholder="简单介绍一下这个房间（选填）"
          />
        </label>

        <div class="v2-field">
          <span>房间头像</span>
          <V2RoomAvatarPicker v-model="createRoomForm.avatar" :name="createRoomForm.name" aria-label="选择新房间头像" />
        </div>

        <div v-if="KARAOKE_ENABLED" class="v2-field">
          <span>房间类型</span>
          <div class="v2-seg-row">
            <button
              type="button"
              class="v2-seg-btn"
              :class="{ 'is-active': createRoomForm.room_type === 'chat' }"
              @click="createRoomForm.room_type = 'chat'"
            >
              普通房
            </button>
            <button
              type="button"
              class="v2-seg-btn"
              :class="{ 'is-active': createRoomForm.room_type === 'karaoke' }"
              @click="createRoomForm.room_type = 'karaoke'"
            >
              K 歌房 · 双人合唱
            </button>
          </div>
        </div>

        <div v-if="createRoomForm.room_type === 'chat'" class="v2-form-toggle">
          <div class="v2-form-toggle__text">
            <span class="v2-form-toggle__title">设为亲密房间</span>
            <span class="v2-form-toggle__sub">限 2 人加入，解锁亲密等级与双人笔记（创建后也可随时更改）</span>
          </div>
          <button
            type="button"
            class="v2-form-switch"
            :class="{ 'is-on': createRoomForm.private }"
            role="switch"
            :aria-checked="createRoomForm.private"
            aria-label="设为亲密房间"
            @click="createRoomForm.private = !createRoomForm.private"
          >
            <span />
          </button>
        </div>

        <label class="v2-field">
          <span>房间密码（选填）</span>
          <input
            v-model="createRoomForm.password"
            type="password"
            maxlength="20"
            placeholder="选填，设置后加入房间需要输入密码"
            autocomplete="new-password"
          />
        </label>
      </form>

      <template #footer>
        <button type="button" class="v2-btn v2-btn--ghost" :disabled="createRoomLoading" @click="resetCreateRoomForm">
          取消
        </button>
        <button type="button" class="v2-btn v2-btn--primary" :disabled="createRoomLoading" @click="submitCreateRoom">
          {{ createRoomLoading ? '创建中…' : '创建房间' }}
        </button>
      </template>
    </V2Modal>

    <!-- 纯原生手写：加入房间弹窗（零 AntD） -->
    <V2Modal :open="joinRoomVisible" title="加入房间" width="400px" @close="resetJoinRoomForm">
      <form class="v2-form" @submit.prevent="submitJoinRoom">
        <label class="v2-field">
          <span>房间 ID *</span>
          <input
            v-model="joinRoomForm.roomId"
            type="text"
            maxlength="20"
            placeholder="请输入对方分享的房间 ID"
            autocomplete="off"
          />
        </label>

        <label class="v2-field">
          <span>房间密码（选填）</span>
          <input
            v-model="joinRoomForm.password"
            type="password"
            maxlength="20"
            placeholder="私密房间需填写密码"
            autocomplete="off"
          />
        </label>
      </form>

      <template #footer>
        <button type="button" class="v2-btn v2-btn--ghost" :disabled="joinRoomLoading" @click="resetJoinRoomForm">
          取消
        </button>
        <button type="button" class="v2-btn v2-btn--primary" :disabled="joinRoomLoading" @click="submitJoinRoom">
          {{ joinRoomLoading ? '加入中…' : '加入房间' }}
        </button>
      </template>
    </V2Modal>

    <!-- 纯原生手写：编辑消息弹窗（零 AntD） -->
    <V2Modal :open="editMessageVisible" title="编辑消息" width="450px" @close="resetEditMessageForm">
      <form class="v2-form" @submit.prevent="submitEditMessage">
        <label class="v2-field">
          <span>消息内容</span>
          <textarea
            v-model="editMessageForm.content"
            rows="4"
            maxlength="10000"
            placeholder="输入修改后的内容"
          />
        </label>
      </form>

      <template #footer>
        <button type="button" class="v2-btn v2-btn--ghost" :disabled="editMessageLoading" @click="resetEditMessageForm">
          取消
        </button>
        <button type="button" class="v2-btn v2-btn--primary" :disabled="editMessageLoading" @click="submitEditMessage">
          {{ editMessageLoading ? '保存中…' : '保存修改' }}
        </button>
      </template>
    </V2Modal>

    <!-- V2 原生聊天记录 / 媒体库 / 统计弹窗（零 AntD） -->
    <V2ChatHistoryPanel
      v-if="currentRoom?.id"
      v-model:open="showHistoryPanel"
      :room-id="currentRoom.id"
      @jump="handleHistoryJump"
    />

  </div>

  <!-- 亲密度升级 / 经验提示 / 羁绊上线提醒 -->
  <IntimacyLevelUpModal
    :visible="intimacyStore.showLevelUpModal"
    :level-up-data="intimacyStore.levelUpData"
    @close="intimacyStore.closeLevelUp"
  />
  <IntimacyExpTip :tips="intimacyStore.expTips" />
  <IntimacyBondNotification
    :visible="showBondNotification"
    :current-user="userStore.userInfo"
    :partner="intimacyPartner"
    :intimacy-color="intimacyStore.currentIntimacy?.level_color || '#B86B6B'"
    :intimacy-level="intimacyStore.currentIntimacy?.current_level || 1"
    :level-name="intimacyStore.currentIntimacy?.level_name || '恋人'"
    @close="handleCloseBondNotification"
  />
</template>

<script setup lang="ts">
import '@/v2/styles/v2-theme.scss'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { getRoomUserCount } from '@/apis/room'
import { getUserSession } from '@/apis/auth'
import { getServerMessageEncryptionStatus, migrateLegacyRoomMessages } from '@/utils/roomEncryption'
import { initializeAccountEncryption } from '@/utils/accountEncryption'
import { v2Toast } from '@/v2/composables/useV2Feedback'
import { useChatWorkspace } from '@/composables/useChatWorkspace'
import { useV2Accent } from '@/v2/composables/useV2Accent'
import V2Modal from '@/v2/components/base/V2Modal.vue'
import V2RoomAvatarPicker from '@/v2/components/base/V2RoomAvatarPicker.vue'
import V2Avatar from '@/v2/components/base/V2Avatar.vue'
import V2TabBar from '@/v2/components/V2TabBar.vue'
import V2MessagesPanel from '@/v2/components/V2MessagesPanel.vue'
import V2MePanel from '@/v2/components/V2MePanel.vue'
import V2ChatHeader from '@/v2/components/V2ChatHeader.vue'
import V2MessageList from '@/v2/components/V2MessageList.vue'
import V2InputBar from '@/v2/components/V2InputBar.vue'
import V2RoomNotesPanel from '@/v2/components/V2RoomNotesPanel.vue'
import V2RoomInfoPanel from '@/v2/components/V2RoomInfoPanel.vue'
import V2RoomMessageManager from '@/v2/components/V2RoomMessageManager.vue'
import V2RoomMemberManager from '@/v2/components/V2RoomMemberManager.vue'
import V2IntimacyPanel from '@/v2/components/V2IntimacyPanel.vue'
import V2ListenInviteBubble from '@/v2/components/V2ListenInviteBubble.vue'
import V2ChatHistoryPanel from '@/v2/components/V2ChatHistoryPanel.vue'
import ListenPill from '@/components/index/ListenPill.vue'
import IntimacyLevelUpModal from '@/components/intimacy/IntimacyLevelUpModal.vue'
import IntimacyExpTip from '@/components/intimacy/IntimacyExpTip.vue'
import IntimacyBondNotification from '@/components/intimacy/IntimacyBondNotification.vue'
import KaraokeRoom from '@/components/karaoke/KaraokeRoom.vue'

const { accent } = useV2Accent()
const serverUrl = import.meta.env.VITE_SERVER_URL || ''
const sidebarCollapsed = ref(false)

const {
  userStore,
  intimacyStore,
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
  deletedStats,
  updateDeletedCount,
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
  handleTogglePrivate,
  roomAvatarUpdating,
  handleRoomAvatarChange,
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
} = useChatWorkspace()

const showRoomInfoPanel = ref(false)
const showMessageManager = ref(false)
const showMemberManager = ref(false)
const encryptionStatus = ref<any>(null)
const encryptionRepairing = ref(false)
let encryptionRequestId = 0
let encryptionRetryTimer: ReturnType<typeof setTimeout> | undefined
let encryptionRetries = 0

const refreshEncryptionStatus = async (roomId: number, refresh = false) => {
  clearTimeout(encryptionRetryTimer)
  const requestId = ++encryptionRequestId
  if (!encryptionStatus.value) encryptionStatus.value = { enabled: false, state: 'locked' }
  try {
    const server = await getServerMessageEncryptionStatus(roomId, refresh)
    if (requestId !== encryptionRequestId) return
    encryptionStatus.value = {
      enabled: Boolean(server.enabled),
      state: server.enabled ? 'ready' : 'missing',
      engine: server.engine || 'AES-256-GCM（服务端静态加密）',
      media_engine: 'WebRTC DTLS-SRTP',
      fingerprint: server.fingerprint || null,
      key_version: server.key_version,
    }
    if (server.enabled) encryptionRetries = 0
    return server
  } catch {
    if (requestId === encryptionRequestId) encryptionStatus.value = { enabled: false, state: 'error' }
  } finally {
    if (requestId === encryptionRequestId && !encryptionStatus.value?.enabled && document.visibilityState !== 'hidden') {
      const delay = Math.min(60000, 5000 * 2 ** Math.min(encryptionRetries++, 4))
      encryptionRetryTimer = setTimeout(retryEncryptionStatus, delay)
    }
  }
}

function retryEncryptionStatus() {
  const roomId = Number(currentRoom.value?.id)
  if (roomId && !encryptionStatus.value?.enabled && document.visibilityState !== 'hidden' && navigator.onLine) {
    void refreshEncryptionStatus(roomId, true)
  }
}

watch(
  () => currentRoom.value?.id,
  roomId => {
    clearTimeout(encryptionRetryTimer)
    encryptionRequestId++
    encryptionRetries = 0
    encryptionStatus.value = null
    if (roomId) void refreshEncryptionStatus(Number(roomId))
  },
  { immediate: true },
)

onMounted(() => {
  document.addEventListener('visibilitychange', retryEncryptionStatus)
  window.addEventListener('online', retryEncryptionStatus)
  void syncUserSession()
})

const syncUserSession = async () => {
  try {
    const result = await getUserSession()
    if (result.code !== 0 || !result.data) return
    userStore.updateUserInfo({
      nick_name: result.data.nick_name,
      avatar: result.data.avatar,
      role: result.data.role,
    })
  } catch {
    // 临时离线时保留本地登录态，由下一次请求或重连自然校准。
  }
}

onBeforeUnmount(() => {
  encryptionRequestId++
  clearTimeout(encryptionRetryTimer)
  document.removeEventListener('visibilitychange', retryEncryptionStatus)
  window.removeEventListener('online', retryEncryptionStatus)
})

const repairEncryption = async () => {
  const roomId = Number(currentRoom.value?.id || 0)
  const userId = Number(userStore.userInfo?.id || 0)
  if (!roomId || !userId || encryptionRepairing.value) return
  encryptionRepairing.value = true
  try {
    const server = await refreshEncryptionStatus(roomId, true)
    if (roomId !== Number(currentRoom.value?.id)) return
    if (!server) {
      v2Toast.error('无法获取消息加密状态，请稍后重试')
      return
    }
    if (!server.enabled) {
      v2Toast.error('服务端消息加密尚未配置，请联系管理员配置独立密钥')
      return
    }
    let migrated = { updated: 0, skipped: 0 }
    try {
      migrated = await migrateLegacyRoomMessages(roomId)
    } catch (error) {
      if (!String((error as Error)?.message || '').includes('需要先解锁旧版消息密钥')) throw error
      const password = window.prompt('请输入当前登录密码以解锁旧版消息密钥')
      if (!password) return
      const unlocked = await initializeAccountEncryption(userId, password)
      if (!unlocked) {
        v2Toast.info('当前账号没有旧版浏览器加密密钥')
        return
      }
      migrated = await migrateLegacyRoomMessages(roomId)
    }
    if (migrated.updated > 0) {
      v2Toast.success(migrated.skipped > 0
        ? `已迁移 ${migrated.updated} 条旧密文；另有 ${migrated.skipped} 条属于其他成员，需发送者本人登录后迁移`
        : `已无损迁移 ${migrated.updated} 条旧版密文`)
    } else if (migrated.skipped > 0) {
      v2Toast.info(`发现 ${migrated.skipped} 条其他成员的旧密文，需发送者本人登录后迁移`)
    } else {
      v2Toast.success('没有需要迁移的旧版密文')
    }
  } catch (error) {
    console.error('[Encryption] 旧版消息迁移失败', error)
    v2Toast.error('旧版消息迁移未完成，旧密文保持不变')
  } finally {
    encryptionRepairing.value = false
  }
}

const isCurrentRoomOwner = computed(() => {
  const ownerId = Number(currentRoom.value?.owner_id || 0)
  const myId = Number(userStore.userInfo?.id || 0)
  return ownerId > 0 && myId > 0 && ownerId === myId
})

const toggleRoomInfoPanel = () => {
  const next = !showRoomInfoPanel.value
  showRoomInfoPanel.value = next
  if (next) {
    showNotesPanel.value = false
    handleCloseIntimacyPanel()
  }
}

const toggleNotesPanel = () => {
  const next = !showNotesPanel.value
  showNotesPanel.value = next
  if (next) {
    showRoomInfoPanel.value = false
    handleCloseIntimacyPanel()
  }
}

const toggleIntimacyPanel = () => {
  const opening = !showIntimacyPanel.value
  if (opening) {
    showRoomInfoPanel.value = false
    showNotesPanel.value = false
  }
  handleToggleIntimacyPanel()
}

const openNotesFromInfo = () => {
  showRoomInfoPanel.value = false
  handleCloseIntimacyPanel()
  showNotesPanel.value = true
}

const openIntimacyFromInfo = () => {
  showRoomInfoPanel.value = false
  showNotesPanel.value = false
  if (!showIntimacyPanel.value) handleToggleIntimacyPanel()
}

const openMessageManagerFromInfo = () => {
  showRoomInfoPanel.value = false
  handleCloseIntimacyPanel()
  showMemberManager.value = false
  showMessageManager.value = true
}

const openMemberManagerFromInfo = () => {
  showRoomInfoPanel.value = false
  handleCloseIntimacyPanel()
  showMessageManager.value = false
  showMemberManager.value = true
}

const handleMemberManagerChanged = async (roomId: number) => {
  try {
    const result = await getRoomUserCount(roomId)
    const activeRoom = currentRoom.value
    if (result.code !== 0 || !activeRoom || Number(activeRoom.id) !== Number(roomId)) return
    const totalUsers = Math.max(0, Number(result.data.total_count) || 0)
    const onlineUsers = Math.max(1, Number(result.data.online_count) || 0)
    activeRoom.totalUsers = totalUsers
    activeRoom.onlineUsers = onlineUsers
    const room = roomList.value.find((item: any) => Number(item.id) === Number(roomId))
    if (room) {
      room.totalUsers = totalUsers
      room.onlineUsers = onlineUsers
    }
  } catch (error) {
    console.error('刷新房间成员人数失败:', error)
  }
}

watch(() => currentRoom.value?.id, () => {
  showRoomInfoPanel.value = false
  showMessageManager.value = false
  showMemberManager.value = false
})

watch(showChat, visible => {
  if (!visible) {
    showMessageManager.value = false
    showMemberManager.value = false
  }
})

watch(mobileChatOpen, open => {
  if (!open) {
    showRoomInfoPanel.value = false
    showMessageManager.value = false
    showMemberManager.value = false
    handleCloseIntimacyPanel()
  }
})


const welcomeGreeting = computed(() => {
  const h = new Date().getHours()
  if (h < 6) return '夜深了'
  if (h < 11) return '早安'
  if (h < 14) return '午安'
  if (h < 18) return '午后好'
  return '晚上好'
})
const isKaraokeRoomView = computed(() => KARAOKE_ENABLED && !!currentRoom.value?.isKaraoke)

const myDisplayName = computed(() => userStore.userInfo?.nick_name || '用户')
const myAvatarUrl = computed(() => {
  const raw = userStore.userInfo?.avatar
  if (!raw) return ''
  if (/^(https?:|blob:|data:)/i.test(raw)) return raw
  return serverUrl + (raw.startsWith('/') ? raw : '/' + raw)
})

const handleV2SelectRoom = (room: any) => {
  if (activeTab.value !== 'messages') {
    switchTab('messages')
  }
  handleSelectRoom(room)
}

const handleToggleTheme = () => {
  const root = document.documentElement
  root.classList.add('v2-theme-switching')
  toggleTheme()
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      root.classList.remove('v2-theme-switching')
    })
  })
}
</script>

<style scoped lang="scss">
.v2-shell {
  width: 100%;
  height: 100vh;
  height: 100dvh;
  display: flex;
  flex-direction: column;
  background: var(--v2-bg-frame);
  color: var(--v2-ink-1);
  font-family: var(--v2-font-sans);
  overflow: hidden;
  -webkit-font-smoothing: antialiased;
}

// 桌面端最外侧 52px 细导航骨架条（紧贴顶栏下方，与顶部栏无缝组成 L-型外骨架）
.v2-outer-rail {
  width: 52px;
  flex-shrink: 0;
  padding: 2px 0 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  user-select: none;
}

.v2-outer-rail__nav,
.v2-outer-rail__bottom {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.v2-rail-btn {
  position: relative;
  width: 36px;
  height: 36px;
  border: none;
  border-radius: 10px;
  background: transparent;
  color: var(--v2-ink-2);
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background-color 130ms ease, color 130ms ease;

  svg {
    width: 18px;
    height: 18px;
    display: block;
  }

  &.is-sm {
    width: 34px;
    height: 34px;

    svg {
      width: 17px;
      height: 17px;
    }
  }

  &:hover {
    background: var(--v2-bg-hover);
    color: var(--v2-ink-1);
  }

  &.is-active {
    background: var(--v2-bg-active);
    color: var(--v2-ink-1);
  }
}

.v2-rail-dot {
  position: absolute;
  top: 7px;
  right: 7px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--v2-rose);
  border: 1.5px solid var(--v2-bg-frame);
}

.v2-rail-avatar {
  position: relative;
  width: 30px;
  height: 30px;
  padding: 0;
  border: none;
  border-radius: 8px;
  background: transparent;
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: opacity 130ms ease;

  &:hover {
    opacity: 0.85;
  }
}

.v2-rail-online {
  position: absolute;
  right: -2px;
  bottom: -2px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--v2-ink-3);
  border: 1.5px solid var(--v2-bg-frame);

  &.is-online {
    background: var(--v2-sage);
  }
}

.v2-shell-body {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: row;
  overflow: hidden;
}

// 桌面端顶部 42px 外骨架工具条（自最左侧 12px 顶齐，折叠键与下方 52px 细栏中心对齐，零左上角留白）
.v2-topbar {
  height: 42px;
  padding: 0 12px 0 12px;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  flex-shrink: 0;
  user-select: none;
}

.v2-topbar__left {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.v2-top-icon {
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--v2-ink-2);
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background-color 130ms ease, color 130ms ease;

  svg {
    width: 16px;
    height: 16px;
  }

  &:hover {
    background: var(--v2-bg-hover);
    color: var(--v2-ink-1);
  }
}

.v2-top-menu {
  display: flex;
  align-items: center;
  gap: 2px;
}

.v2-top-menu__item {
  height: 26px;
  padding: 0 9px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--v2-ink-2);
  font-size: 12.5px;
  font-weight: 450;
  white-space: nowrap;
  flex-shrink: 0;
  cursor: pointer;
  transition: background-color 130ms ease, color 130ms ease;

  &:hover {
    background: var(--v2-bg-hover);
    color: var(--v2-ink-1);
  }
}

// 桌面端一体化圆角主卡片（完整内嵌于左侧 52px 细栏 + 顶部 42px 栏 + 右/下 10px 外骨架之中）
.v2-workspace {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  margin: 0 10px 10px 0;
  border-radius: 14px;
  border: 1px solid var(--v2-line-strong);
  background: var(--v2-bg-canvas);
  overflow: hidden;
}

// 右侧主舞台（与左侧会话列表无缝同处于统一圆角容器内）
.v2-stage-shell {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  background: var(--v2-bg-canvas);
  overflow: hidden;
  position: relative;
}

.v2-chat-stage {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  position: relative;
  overflow: hidden;
}

.v2-welcome {
  flex: 1;
  min-width: 0;
  height: 100%;
  background: var(--v2-bg-canvas);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 36px 32px;
}

.v2-welcome__stage {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  max-width: 360px;

  h2 {
    margin-top: 18px;
    font-family: var(--v2-font-serif);
    font-size: 22px;
    font-weight: 500;
    color: var(--v2-ink-1);
    letter-spacing: 0.02em;
    line-height: 1.35;
  }

  p {
    margin-top: 8px;
    font-size: 13.5px;
    line-height: 1.6;
    color: var(--v2-ink-3);
  }
}

.v2-welcome__mark {
  width: 52px;
  height: 52px;
  border-radius: 16px;
  background: var(--v2-bg-pill);
  color: var(--v2-ink-2);
  display: grid;
  place-items: center;

  svg {
    width: 24px;
    height: 24px;
  }
}

.v2-welcome__actions {
  margin-top: 22px;
  display: flex;
  align-items: center;
  gap: 10px;
}

.v2-chat-main {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--v2-bg-chat);
  position: relative;
}

.v2-header-anchor {
  position: relative;
  flex-shrink: 0;
  z-index: 20;
}

.v2-messages-area {
  flex: 1;
  min-height: 0;
  position: relative;
  display: flex;
  flex-direction: column;
  overflow: hidden;

  // 顶部与底部极柔暖纸羽化衔接，消息滚动时不生硬截断
  &::before,
  &::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    height: 14px;
    pointer-events: none;
    z-index: 6;
  }

  &::before {
    top: 0;
    background: linear-gradient(to bottom, var(--v2-bg-chat), transparent);
  }

  &::after {
    bottom: 0;
    background: linear-gradient(to top, var(--v2-bg-chat), transparent);
  }
}

.v2-new-msg-tip {
  position: absolute;
  left: 50%;
  bottom: 14px;
  transform: translateX(-50%);
  height: 32px;
  padding: 0 14px;
  border-radius: 999px;
  border: 1px solid var(--v2-line-strong);
  background: var(--v2-bg-surface);
  color: var(--v2-accent-ink);
  font-size: 12.5px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  z-index: 15;
  transition: background-color 140ms ease, color 140ms ease;

  svg { width: 14px; height: 14px; }

  &:hover {
    background: var(--v2-accent);
    border-color: var(--v2-accent);
    color: var(--v2-ink-on-accent);
  }
}

.v2-input-area {
  flex-shrink: 0;
  position: relative;
  z-index: 20;
  background: var(--v2-bg-chat);
}

.v2-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.v2-form-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--v2-bg-pill);
}

.v2-form-toggle__text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.v2-form-toggle__title {
  font-size: 13px;
  font-weight: 500;
  color: var(--v2-ink-1);
}

.v2-form-toggle__sub {
  font-size: 11.5px;
  line-height: 1.4;
  color: var(--v2-ink-3);
}

.v2-form-switch {
  width: 40px;
  height: 23px;
  padding: 2.5px;
  border-radius: 999px;
  border: none;
  background: var(--v2-bg-pill-hover);
  cursor: pointer;
  display: flex;
  align-items: center;
  flex-shrink: 0;
  transition: background-color 180ms ease;

  span {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--v2-ink-on-accent);
    box-shadow: 0 1px 2px rgba(48, 39, 27, 0.08);
    transition: transform 220ms cubic-bezier(0.22, 1.12, 0.36, 1);
  }

  &.is-on {
    background: var(--v2-accent);

    span {
      transform: translateX(17px);
    }
  }
}

.v2-seg-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.v2-seg-btn {
  height: 36px;
  border-radius: 10px;
  border: 1px solid var(--v2-line-strong);
  background: transparent;
  color: var(--v2-ink-2);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 130ms ease, border-color 130ms ease, color 130ms ease;

  &.is-active {
    background: var(--v2-accent-soft);
    border-color: var(--v2-accent-ink);
    color: var(--v2-accent-ink);
  }
}

.v2-tip-fade-enter-active,
.v2-tip-fade-leave-active {
  transition: opacity 150ms ease, transform 160ms ease;
}

.v2-tip-fade-enter-from,
.v2-tip-fade-leave-to {
  opacity: 0;
  transform: translate(-50%, 6px);
}

.v2-view-fade-enter-active {
  transition: opacity 180ms ease, transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
}

.v2-view-fade-enter-from {
  opacity: 0;
  transform: translateY(6px);
}

@media (max-width: 768px) {
  .v2-outer-rail,
  .v2-topbar {
    display: none;
  }

  .v2-shell {
    flex-direction: column;
    background: var(--v2-bg-canvas);
    --v2-header-h: 54px;
    --v2-chat-px: 14px;
  }

  .v2-workspace {
    margin: 0;
    border-radius: 0;
    border: none;
  }

  .v2-stage-shell {
    margin: 0;
    border-radius: 0;
    border: none;
    box-shadow: none;
  }

  .v2-chat-stage {
    animation: v2-chat-enter 200ms cubic-bezier(0.22, 1, 0.36, 1);
  }
}

@keyframes v2-chat-enter {
  from {
    opacity: 0.4;
    transform: translate3d(18px, 0, 0);
  }
  to {
    opacity: 1;
    transform: translate3d(0, 0, 0);
  }
}
</style>
