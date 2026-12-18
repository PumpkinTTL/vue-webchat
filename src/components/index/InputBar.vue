<template>
  <div class="input-section">
    <div v-if="isRecording" class="recording-bar" :class="{ 'is-cancelling': cancelArmed }">
      <span class="rec-dot" />
      <span class="rec-time">{{ formatDuration(recordingSeconds) }}</span>
      <span class="rec-wave" aria-hidden="true">
        <i v-for="i in 16" :key="i" :style="{ transform: `scaleY(${waveScale(i)})` }" />
      </span>
      <span class="rec-hint" role="status">{{ !recordingReady ? '正在打开麦克风…' : cancelArmed ? '松开取消发送' : '上滑取消' }}</span>
    </div>

    <!-- 图片预览 -->
    <Transition name="preview-slide">
      <div v-if="imagePreview" class="upload-preview">
        <div class="preview-card">
          <img :src="imagePreview" alt="Preview">
          <div class="file-info">
            <span class="fname">{{ selectedImageFile?.name }}</span>
            <span class="fsize">{{ formatFileSize(selectedImageFile?.size || 0) }}</span>
          </div>
          <button class="remove-btn" @click="clearImagePreview">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M18 6L6 18M6 6l12 12"/>
            </svg>
          </button>
        </div>
      </div>
    </Transition>

    <!-- 视频预览 -->
    <Transition name="preview-slide">
      <div v-if="videoPreview" class="upload-preview">
        <div class="preview-card">
          <div class="video-preview-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M23 7l-7 5 7 5V7zM14 5H3a2 2 0 00-2 2v10a2 2 0 002 2h11a2 2 0 002-2V7a2 2 0 00-2-2z"/>
            </svg>
          </div>
          <div class="file-info">
            <span class="fname">{{ selectedVideoFile?.name }}</span>
            <div class="video-meta">
              <span class="fsize">{{ formatFileSize(selectedVideoFile?.size || 0) }}</span>
              <span v-if="videoDuration > 0" class="video-duration">{{ formatDuration(videoDuration) }}</span>
            </div>
          </div>
          <button class="remove-btn" @click="clearVideoPreview">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M18 6L6 18M6 6l12 12"/>
            </svg>
          </button>
        </div>
      </div>
    </Transition>

    <!-- 音频预览 -->
    <Transition name="preview-slide">
      <div v-if="audioPreview" class="upload-preview">
        <div class="preview-card">
          <div class="audio-preview-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M9 18V5l12-2v13" stroke-linecap="round" stroke-linejoin="round"/>
              <circle cx="6" cy="18" r="3"/>
              <circle cx="18" cy="16" r="3"/>
            </svg>
          </div>
          <div class="file-info">
            <span class="fname">{{ selectedAudioFile?.name }}</span>
            <div class="video-meta">
              <span class="fsize">{{ formatFileSize(selectedAudioFile?.size || 0) }}</span>
              <span v-if="audioDuration > 0" class="video-duration">{{ formatDuration(audioDuration) }}</span>
            </div>
          </div>
          <button class="remove-btn" @click="clearAudioPreview">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M18 6L6 18M6 6l12 12"/>
            </svg>
          </button>
        </div>
      </div>
    </Transition>

    <!-- 引用预览条 -->
    <Transition name="reply-slide">
      <div v-if="replyTo" class="reply-preview-bar">
        <div class="reply-preview-content">
          <svg class="reply-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M9 17H4a2 2 0 01-2-2V5a2 2 0 012-2h16a2 2 0 012 2v10a2 2 0 01-2 2h-5l-5 5v-5z"/>
          </svg>
          <div class="reply-preview-info">
            <span class="reply-preview-nickname">{{ replyTo.sender?.nickname || '用户' }}</span>
            <span class="reply-preview-text">{{ replyPreviewText }}</span>
          </div>
        </div>
        <button class="reply-cancel-btn" @click="cancelReply" type="button">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M18 6L6 18M6 6l12 12"/>
          </svg>
        </button>
      </div>
    </Transition>

    <div class="input-bar">
      <!-- 工具栏 -->
      <div class="input-toolbar">
        <!-- 附件按钮 -->
        <button 
          class="tool-btn"
          @click="toggleAttachMenu"
          :disabled="disabled"
          title="附件"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
            <path d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>

        <!-- 语音按钮 -->
        <button 
          class="tool-btn"
          :class="{ 'voice-mode': voiceMode }"
          @click="toggleVoiceMode"
          :disabled="disabled"
          :title="voiceMode ? '切换键盘输入' : '切换语音输入'"
          :aria-label="voiceMode ? '切换键盘输入' : '切换语音输入'"
          :aria-pressed="voiceMode"
        >
          <svg v-if="!voiceMode" viewBox="0 0 24 24" fill="none" stroke="currentColor">
            <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M19 10v2a7 7 0 01-14 0v-2M12 19v4M8 23h8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="2" y="5" width="20" height="14" rx="2" />
            <path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 12h.01M10 12h.01M14 12h.01M18 12h.01M7 16h10" stroke-linecap="round" />
          </svg>
        </button>
      </div>

      <!-- 输入区域 -->
      <div class="input-wrapper">
        <button
          v-if="voiceMode"
          class="voice-input"
          :class="{ 'is-recording': isRecording, 'is-cancelling': cancelArmed }"
          type="button"
          :disabled="disabled"
          @pointerdown="startRecording"
          @pointermove="moveRecording"
          @pointerup="stopRecording"
          @pointercancel="cancelRecording"
          @lostpointercapture="cancelRecording"
          @contextmenu.prevent
          @keydown.space.prevent="startKeyboardRecording"
          @keyup.space.prevent="finishRecording(false)"
          @keydown.esc.prevent="finishRecording(true)"
          @blur="cancelRecording"
        >{{ isRecording ? (cancelArmed ? '松开取消发送' : recordingReady ? '松开发送' : '正在打开麦克风…') : '按住说话' }}</button>
        <input
          v-else
          ref="inputRef"
          v-model="inputText"
          type="text"
          class="text-input"
          :placeholder="inputPlaceholder"
          :disabled="disabled"
          @keyup.enter="handleSend"
          @input="handleInput"
          @focus="handleFocus"
          @blur="handleBlur"
          @paste="handlePaste"
        >

        <!-- 表情按钮（在输入框内） -->
        <button
          v-if="!voiceMode"
          class="emoji-btn"
          @click.stop="toggleEmojiPicker"
          :disabled="disabled"
          title="表情"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
            <circle cx="12" cy="12" r="10" stroke-width="2"/>
            <path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01" stroke-width="2" stroke-linecap="round"/>
          </svg>
        </button>
      </div>

      <!-- 发送按钮 -->
      <button 
        class="send-btn"
        v-if="!voiceMode"
        :disabled="!canSend || disabled"
        @click="handleSend"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
          <path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>

      <!-- 附件菜单遮罩 -->
      <div v-if="showAttachMenu" class="attach-overlay" @click="closeAttachMenu"></div>

      <!-- 附件菜单 -->
      <Transition
        enter-active-class="animate__animated animate__fadeInUp"
        leave-active-class="animate__animated animate__fadeOutDown"
        :duration="200"
      >
        <div v-if="showAttachMenu" class="attach-menu">
          <!-- 文件上传区域 -->
          <div class="menu-section">
            <div class="section-title">文件</div>
            <div class="menu-grid">
              <button class="menu-item" @click="selectImage">
                <div class="menu-icon menu-icon-image">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2" stroke-width="2"/>
                    <circle cx="8.5" cy="8.5" r="1.5" stroke-width="2"/>
                    <path d="M21 15l-5-5L5 21" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                  </svg>
                </div>
                <span class="menu-label">图片</span>
              </button>

              <button class="menu-item" @click="selectVideo">
                <div class="menu-icon menu-icon-video">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
                    <path d="M23 7l-7 5 7 5V7zM14 5H3a2 2 0 00-2 2v10a2 2 0 002 2h11a2 2 0 002-2V7a2 2 0 00-2-2z" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                  </svg>
                </div>
                <span class="menu-label">视频</span>
              </button>

              <button class="menu-item" @click="selectFile">
                <div class="menu-icon menu-icon-file">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
                    <path d="M13 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V9z" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                    <path d="M13 2v7h7" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                  </svg>
                </div>
                <span class="menu-label">文件</span>
              </button>

              <button class="menu-item" @click="selectAudio">
                <div class="menu-icon menu-icon-audio">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
                    <path d="M9 18V5l12-2v13" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                    <circle cx="6" cy="18" r="3" stroke-width="2"/>
                    <circle cx="18" cy="16" r="3" stroke-width="2"/>
                  </svg>
                </div>
                <span class="menu-label">音频</span>
              </button>
            </div>
          </div>

          <!-- 聊天记录/媒体面板入口 -->
          <div class="menu-section">
            <div class="section-title">工具</div>
            <div class="menu-grid">
              <button class="menu-item" @click="handleOpenHistory">
                <div class="menu-icon menu-icon-history">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
                    <path d="M3 3v5h5" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                    <path d="M3.05 13A9 9 0 106 5.3L3 8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                    <path d="M12 7v5l4 2" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                  </svg>
                </div>
                <span class="menu-label">聊天记录</span>
              </button>

              <button v-if="currentRoom?.isPrivate && !currentRoom?.isKaraoke" class="menu-item" type="button"
                @click="handleOpenNotes">
                <span class="menu-icon menu-icon-history">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="5" y="3" width="15" height="18" rx="2" />
                    <path d="M3 8h4m-4 4h4m-4 4h4m4-8h5m-5 4h5m-5 4h3" />
                  </svg>
                </span>
                <span class="menu-label">双人笔记</span>
              </button>

              <button class="menu-item" @click="$emit('voice-call')">
                <div class="menu-icon menu-icon-call">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
                    <path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                  </svg>
                </div>
                <span class="menu-label">语音通话</span>
              </button>
            </div>
          </div>

          <!-- 管理员功能区域 -->
          <div v-if="isAdmin && currentRoom" class="menu-section">
            <div class="section-title">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"/>
              </svg>
              管理功能
            </div>
            <div class="menu-grid">
              <button class="menu-item" @click="handleToggleLock">
                <div class="menu-icon menu-icon-lock" :class="{ 'is-locked': currentRoom.lock === 1 }">
                  <svg v-if="currentRoom.lock === 1" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" stroke-width="2"/>
                    <path d="M7 11V7a5 5 0 0110 0v4" stroke-width="2"/>
                  </svg>
                  <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor">
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" stroke-width="2"/>
                    <path d="M7 11V7a5 5 0 019.9-1" stroke-width="2"/>
                  </svg>
                </div>
                <span class="menu-label">{{ currentRoom.lock === 1 ? '解锁' : '锁定' }}</span>
              </button>

              <button class="menu-item" title="把正常消息标记为软删除，可在之后恢复" @click="handleClearSoft">
                <div class="menu-icon menu-icon-clear">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
                    <path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                  </svg>
                </div>
                <span class="menu-label">软清空</span>
              </button>

              <button class="menu-item danger-item" title="仅物理清理已焚毁或已软删除的消息" :disabled="deletedCount === 0" @click="handleClearHard">
                <div class="menu-icon menu-icon-danger">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
                    <path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2M10 11v6M14 11v6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                  </svg>
                </div>
                <span class="menu-label">清理已焚毁</span>
              </button>

              <button
                class="menu-item"
                title="仅恢复软清空消息，不包含主动焚毁或撤回的消息"
                @click="handleRestore"
                :disabled="softClearCount === 0"
              >
                <div class="menu-icon menu-icon-restore">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
                    <path d="M3 12a9 9 0 019-9 9.75 9.75 0 016.74 2.74L21 8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                    <path d="M21 3v5h-5" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                    <path d="M21 12a9 9 0 01-9 9 9.75 9.75 0 01-6.74-2.74L3 16" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                    <path d="M3 21v-5h5" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                  </svg>
                </div>
                <span class="menu-label">恢复软清空 ({{ softClearCount }})</span>
              </button>
            </div>
          </div>
        </div>
      </Transition>

      <!-- 表情面板 -->
      <Transition
        enter-active-class="animate__animated animate__zoomIn"
        leave-active-class="animate__animated animate__zoomOut"
        :duration="400"
      >
        <div v-if="showEmojiPicker" class="emoji-picker-wrapper">
          <EmojiPicker
            @select="handleSelectEmoji"
            @close="showEmojiPicker = false"
          />
        </div>
      </Transition>

      <!-- 隐藏的文件输入 -->
      <input ref="imageInput" type="file" accept="image/*" hidden @change="handleImageSelect">
      <input ref="videoInput" type="file" accept="video/*" hidden @change="handleVideoSelect">
      <input ref="audioInput" type="file" accept="audio/*" hidden @change="handleAudioSelect">
      <input ref="fileInput" type="file" accept="*/*" hidden @change="handleFileSelect">
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, nextTick, watch, onBeforeUnmount } from 'vue'
import { getVideoDuration, formatDuration, validateVideoFile } from '@/utils/video'
import { getAudioDuration, validateAudioFile } from '@/utils/audio'
import { message } from 'ant-design-vue'
import EmojiPicker from '@/components/emoji/EmojiPicker.vue'

interface ReplyMessage {
  id: string | number
  type: 'text' | 'image' | 'voice' | 'video' | 'file' | 'audio' | 'system'
  text?: string
  content?: string
  sender?: {
    id?: number
    nickname: string
    avatar?: string
  }
}

interface Props {
  disabled?: boolean
  placeholder?: string
  replyTo?: ReplyMessage | null
  isAdmin?: boolean
  currentRoom?: any
  deletedCount?: number
  softClearCount?: number
  recordingLevel?: number
  recordingSeconds?: number
  recordingReady?: boolean
  recordingActive?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  disabled: false,
  placeholder: '说点什么...',
  replyTo: null,
  isAdmin: false,
  currentRoom: null,
  deletedCount: 0,
  softClearCount: 0,
  recordingLevel: 0,
  recordingSeconds: 0,
  recordingReady: false,
  recordingActive: false
})

const emit = defineEmits<{
  send: [text: string]
  sendImage: [file: File]
  sendVideo: [file: File]
  sendAudio: [file: File]
  sendFile: [file: File]
  startRecording: []
  stopRecording: []
  cancelRecording: []
  typing: []
  cancelReply: []
  toggleLock: []
  clearRoom: [hardDelete: boolean]
  restoreRoom: []
  openHistory: []
  openNotes: []
  'voice-call': []
}>()

const inputText = ref('')
const showAttachMenu = ref(false)
const showEmojiPicker = ref(false)
const voiceMode = ref(false)
const isRecording = computed(() => props.recordingActive)
const cancelArmed = ref(false)
let recordPointer: number | null = null
let recordOrigin = { x: 0, y: 0 }
let keyboardRecording = false

// 图片预览相关
const imagePreview = ref('')
const selectedImageFile = ref<File | null>(null)

// 视频预览相关
const videoPreview = ref('')
const selectedVideoFile = ref<File | null>(null)
const videoDuration = ref(0)

// 音频预览相关
const audioPreview = ref('')
const selectedAudioFile = ref<File | null>(null)
const audioDuration = ref(0)

const inputRef = ref<HTMLInputElement>()
const imageInput = ref<HTMLInputElement>()
const videoInput = ref<HTMLInputElement>()
const audioInput = ref<HTMLInputElement>()
const fileInput = ref<HTMLInputElement>()

// 是否可以发送
const canSend = computed(() => inputText.value.trim().length > 0 || selectedImageFile.value !== null || selectedVideoFile.value !== null || selectedAudioFile.value !== null)

// 输入框占位符
const inputPlaceholder = computed(() => {
  if (props.disabled && props.currentRoom?.lock === 1 && !props.isAdmin) {
    return '房间已锁定，无法发送消息'
  }
  return props.placeholder
})

// 引用预览文本
const replyPreviewText = computed(() => {
  if (!props.replyTo) return ''
  
  if (props.replyTo.type === 'image') return '[图片]'
  if (props.replyTo.type === 'video') return '[视频]'
  if (props.replyTo.type === 'audio') return '[音频]'
  if (props.replyTo.type === 'file') return '[文件]'
  
  const text = props.replyTo.text || props.replyTo.content || ''
  return text.length > 30 ? text.substring(0, 30) + '...' : text
})

// 切换附件菜单
const toggleAttachMenu = () => {
  showAttachMenu.value = !showAttachMenu.value
  showEmojiPicker.value = false
}

// 关闭附件菜单
const closeAttachMenu = () => {
  showAttachMenu.value = false
}

// 打开聊天记录/媒体面板
const handleOpenHistory = () => {
  showAttachMenu.value = false
  emit('openHistory')
}

const handleOpenNotes = () => {
  showAttachMenu.value = false
  emit('openNotes')
}

// 切换表情选择器
const toggleEmojiPicker = () => {
  showEmojiPicker.value = !showEmojiPicker.value
  showAttachMenu.value = false
}

// 选择表情
const handleSelectEmoji = (emoji: string) => {
  inputText.value += emoji
  emit('typing')
}

// 发送消息
const handleSend = () => {
  if (!canSend.value || props.disabled) return
  
  // 如果有图片预览，发送图片
  if (selectedImageFile.value) {
    emit('sendImage', selectedImageFile.value)
    clearImagePreview()
    return
  }
  
  // 如果有视频预览，发送视频
  if (selectedVideoFile.value) {
    emit('sendVideo', selectedVideoFile.value)
    clearVideoPreview()
    return
  }

  // 如果有音频预览，发送音频
  if (selectedAudioFile.value) {
    emit('sendAudio', selectedAudioFile.value)
    clearAudioPreview()
    return
  }
  
  // 否则发送文本
  if (inputText.value.trim()) {
    emit('send', inputText.value.trim())
    inputText.value = ''
  }
  
  showAttachMenu.value = false
  showEmojiPicker.value = false
}

// 输入事件
const handleInput = () => {
  emit('typing')
}

// 粘贴：支持直接粘贴图片/截图（很多聊天应用都有此体验）
const handlePaste = (e: ClipboardEvent) => {
  if (props.disabled) return
  const items = e.clipboardData?.items
  if (!items) return

  // 从剪贴板中找出第一个文件（优先图片，其次视频/音频）
  let picked: File | null = null
  let pickedIsImage = false
  for (const item of Array.from(items)) {
    if (item.kind !== 'file') continue
    const file = item.getAsFile()
    if (!file) continue
    if (!picked) {
      picked = file
      pickedIsImage = file.type.startsWith('image/')
    }
    // 图片优先——找到图片就直接用
    if (file.type.startsWith('image/')) {
      picked = file
      pickedIsImage = true
      break
    }
  }

  if (!picked) return // 纯文本粘贴交给浏览器默认行为

  // 剪贴板图片常常没有文件名，补一个
  let file = picked
  if (!file.name) {
    const ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg')
    file = new File([file], `粘贴图片_${Date.now()}.${ext}`, { type: file.type })
  }

  if (pickedIsImage) {
    e.preventDefault() // 阻止把图片当文本/路径粘进输入框
    applyImageFile(file)
  } else if (file.type.startsWith('video/')) {
    e.preventDefault()
    applyVideoFile(file)
  } else if (file.type.startsWith('audio/')) {
    e.preventDefault()
    applyAudioFile(file)
  }
  // 其它类型：不拦截，走默认（避免把任意文件塞进聊天）
}

const handleFocus = () => {
  // 聚焦时可以做一些处理
}

const handleBlur = () => {
  // 失焦时可以做一些处理
}

// 选择图片
const selectImage = () => {
  imageInput.value?.click()
  showAttachMenu.value = false
}

// 选择视频
const selectVideo = () => {
  videoInput.value?.click()
  showAttachMenu.value = false
}

// 选择音频
const selectAudio = () => {
  audioInput.value?.click()
  showAttachMenu.value = false
}

// 选择文件
const selectFile = () => {
  fileInput.value?.click()
  showAttachMenu.value = false
}

// 处理文件选择
const handleImageSelect = (e: Event) => {
  const target = e.target as HTMLInputElement
  const file = target.files?.[0]
  if (file) {
    applyImageFile(file)
    target.value = ''
  }
}

// 应用图片文件（选择/粘贴共用）：设置预览 + 暂存待发送
const applyImageFile = (file: File) => {
  if (!file.type.startsWith('image/')) return
  selectedImageFile.value = file
  const reader = new FileReader()
  reader.onload = (ev) => {
    imagePreview.value = ev.target?.result as string
  }
  reader.readAsDataURL(file)
}

// 应用视频文件（选择/粘贴共用）
const applyVideoFile = (file: File) => {
  const validation = validateVideoFile(file)
  if (!validation.valid) {
    message.error(validation.error || '视频文件无效')
    return
  }
  selectedVideoFile.value = file
  videoPreview.value = URL.createObjectURL(file)
  getVideoDuration(file)
    .then((d) => { videoDuration.value = d })
    .catch((err) => { console.error('[视频] 获取时长失败:', err); videoDuration.value = 0 })
}

// 应用音频文件（选择/粘贴共用）
const applyAudioFile = (file: File) => {
  const validation = validateAudioFile(file)
  if (!validation.valid) {
    message.error(validation.error || '音频文件无效')
    return
  }
  selectedAudioFile.value = file
  audioPreview.value = URL.createObjectURL(file)
  getAudioDuration(file)
    .then((d) => { audioDuration.value = d })
    .catch((err) => { console.error('[音频] 获取时长失败:', err); audioDuration.value = 0 })
}

// 清除图片预览
const clearImagePreview = () => {
  if (imagePreview.value) {
    URL.revokeObjectURL(imagePreview.value)
  }
  imagePreview.value = ''
  selectedImageFile.value = null
}

// 清除视频预览
const clearVideoPreview = () => {
  if (videoPreview.value) {
    URL.revokeObjectURL(videoPreview.value)
  }
  videoPreview.value = ''
  selectedVideoFile.value = null
  videoDuration.value = 0
}

// 清除音频预览
const clearAudioPreview = () => {
  if (audioPreview.value) {
    URL.revokeObjectURL(audioPreview.value)
  }
  audioPreview.value = ''
  selectedAudioFile.value = null
  audioDuration.value = 0
}

// 格式化文件大小
const formatFileSize = (bytes: number): string => {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i]
}

const handleVideoSelect = (e: Event) => {
  const target = e.target as HTMLInputElement
  const file = target.files?.[0]
  if (!file) return
  applyVideoFile(file)
  target.value = ''
}

const handleFileSelect = (e: Event) => {
  const target = e.target as HTMLInputElement
  const file = target.files?.[0]
  if (file) {
    emit('sendFile', file)
    target.value = ''
  }
}

// 音频选择（与视频一致：先校验，再进入预览，发送时统一由 handleSend 处理）
const handleAudioSelect = (e: Event) => {
  const target = e.target as HTMLInputElement
  const file = target.files?.[0]
  if (!file) return
  applyAudioFile(file)
  target.value = ''
}

// 录音相关
const waveScale = (i: number) => {
  const wave = 0.55 + 0.45 * Math.abs(Math.sin(i * 1.37 + props.recordingSeconds * 2.4))
  const value = props.recordingLevel * wave
  return Math.max(0.12, Math.min(1, 0.12 + value * 0.88))
}

const toggleVoiceMode = () => {
  finishRecording(true)
  voiceMode.value = !voiceMode.value
  showEmojiPicker.value = false
  closeAttachMenu()
  if (!voiceMode.value) focusInput()
}

const startRecording = (event: PointerEvent) => {
  if (props.disabled || recordPointer !== null || isRecording.value || (event.pointerType === 'mouse' && event.button !== 0)) return
  event.preventDefault()
  recordPointer = event.pointerId
  recordOrigin = { x: event.clientX, y: event.clientY }
  cancelArmed.value = false
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  emit('startRecording')
}

const moveRecording = (event: PointerEvent) => {
  if (event.pointerId !== recordPointer) return
  cancelArmed.value = event.clientY < recordOrigin.y - 48 || event.clientX < recordOrigin.x - 64
}

const finishRecording = (cancel: boolean) => {
  if (recordPointer === null && !keyboardRecording) return
  recordPointer = null
  keyboardRecording = false
  cancelArmed.value = false
  if (cancel) emit('cancelRecording')
  else emit('stopRecording')
}

const stopRecording = (event: PointerEvent) => {
  if (event.pointerId !== recordPointer) return
  moveRecording(event)
  finishRecording(cancelArmed.value)
}
const cancelRecording = () => finishRecording(true)
const startKeyboardRecording = (event: KeyboardEvent) => {
  if (event.repeat || props.disabled || isRecording.value) return
  keyboardRecording = true
  emit('startRecording')
}
watch(() => props.recordingActive, (active) => {
  if (!active) {
    recordPointer = null
    keyboardRecording = false
    cancelArmed.value = false
  }
})
watch(() => props.disabled, (disabled) => { if (disabled) cancelRecording() })
onBeforeUnmount(cancelRecording)
// 取消引用
const cancelReply = () => {
  emit('cancelReply')
}

// 管理功能处理
const handleToggleLock = () => {
  closeAttachMenu()
  emit('toggleLock')
}

const handleClearSoft = () => {
  closeAttachMenu()
  emit('clearRoom', false)
}

const handleClearHard = () => {
  closeAttachMenu()
  emit('clearRoom', true)
}

const handleRestore = () => {
  closeAttachMenu()
  emit('restoreRoom')
}

// 聚焦输入框
const focusInput = () => {
  nextTick(() => {
    inputRef.value?.focus()
  })
}

// 暴露方法给父组件
defineExpose({
  focusInput
})
</script>

<style lang="scss" scoped>
@use 'sass:list';
// 变量已通过 vite.config.ts 全局导入

.input-section {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 0;
}

// ==================== 附件预览 ====================
.upload-preview {
  padding: $spacing-sm 0;
  margin-bottom: $spacing-sm;
  background: transparent;
}

.preview-card {
  display: flex;
  align-items: center;
  gap: $spacing-sm + $spacing-xs;

  img {
    width: $avatar-size-lg;
    height: $avatar-size-lg;
    object-fit: cover;
    border-radius: $border-radius-sm;
    flex-shrink: 0;
  }

  .video-preview-icon,
  .audio-preview-icon {
    width: $avatar-size-lg;
    height: $avatar-size-lg;
    display: flex;
    align-items: center;
    justify-content: center;
    color: $text-tertiary;
    flex-shrink: 0;

    svg {
      width: $icon-control;
      height: $icon-control;
    }
  }

  .file-info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: $spacing-xs;

    .fname {
      font-size: $font-size-sm;
      font-weight: $font-weight-medium;
      color: $text-primary;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .fsize,
    .video-meta {
      font-size: $font-size-xs;
      color: $text-tertiary;
      font-variant-numeric: tabular-nums;
    }

    .video-meta {
      display: flex;
      align-items: center;
      gap: $spacing-sm;
      flex-wrap: wrap;
    }
  }

  .remove-btn {
    width: $control-height-sm;
    height: $control-height-sm;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    background: transparent;
    color: $text-tertiary;
    border: none;
    border-radius: $border-radius-sm;
    cursor: pointer;
    flex-shrink: 0;
    transition: background-color $transition-fast, color $transition-fast;

    svg {
      width: $icon-inline;
      height: $icon-inline;
    }

    &:hover {
      background: $surface-hover;
      color: $text-secondary;
    }
  }
}

.dark-mode .preview-card {
  .video-preview-icon,
  .audio-preview-icon,
  .remove-btn {
    color: $text-tertiary-dark;
  }

  .remove-btn:hover {
    background: $surface-hover-dark;
    color: $text-secondary-dark;
  }

  .file-info {
    .fname {
      color: $text-primary-dark;
    }

    .fsize,
    .video-meta {
      color: $text-tertiary-dark;
    }
  }
}

// 预览动画
.preview-slide-enter-active,
.preview-slide-leave-active {
  transition: opacity $transition-base, transform $transition-base;
}

.preview-slide-enter-from,
.preview-slide-leave-to {
  opacity: 0;
  transform: translateY($spacing-sm);
}

// ==================== 引用预览条 ====================
.reply-preview-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: $spacing-sm ($spacing-sm + $spacing-xs);
  margin-bottom: $spacing-sm;
  background: transparent;
  border-left: 2px solid $border-hairline;
}

.reply-preview-content {
  display: flex;
  align-items: center;
  gap: $spacing-sm;
  flex: 1;
  min-width: 0;
}

.reply-icon {
  width: $icon-inline;
  height: $icon-inline;
  color: $text-tertiary;
  flex-shrink: 0;
}

.reply-preview-info {
  display: flex;
  flex-direction: column;
  gap: $spacing-xs;
  min-width: 0;
}

.reply-preview-nickname {
  font-size: $font-size-xs;
  font-weight: $font-weight-semibold;
  color: $text-primary;
}

.reply-preview-text {
  font-size: $font-size-sm;
  color: $text-secondary;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.reply-cancel-btn {
  width: $control-height-sm;
  height: $control-height-sm;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  background: transparent;
  border: none;
  border-radius: $border-radius-sm;
  color: $text-tertiary;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color $transition-fast, color $transition-fast;

  svg {
    width: $icon-inline;
    height: $icon-inline;
  }

  &:hover {
    background: $surface-hover;
    color: $text-secondary;
  }
}

// 引用预览动画
.reply-slide-enter-active,
.reply-slide-leave-active {
  transition: opacity $transition-base, transform $transition-base;
}

.reply-slide-enter-from,
.reply-slide-leave-to {
  opacity: 0;
  transform: translateY($spacing-sm);
}

.input-bar {
  display: flex;
  align-items: center;
  gap: $spacing-md;
  position: relative;
}

// ==================== 工具栏 ====================
.input-toolbar {
  display: flex;
  flex-shrink: 0;
  gap: $spacing-xs;
}

.tool-btn {
  width: $control-height-md;
  height: $control-height-md;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  padding: 0;
  background: transparent;
  color: $text-tertiary;
  border: none;
  border-radius: $border-radius-sm;
  cursor: pointer;
  transition: background-color $transition-fast, color $transition-fast;

  svg {
    width: $icon-control;
    height: $icon-control;
  }

  &:hover:not(:disabled) {
    background: $surface-hover;
    color: $text-secondary;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  &.voice-mode,
  &.voice-mode:hover:not(:disabled) {
    color: $primary-color;
  }
}

// 深色模式 - 引用预览
.dark-mode .reply-preview-bar {
  border-left-color: $border-hairline-dark;
}

.dark-mode .reply-icon {
  color: $text-tertiary-dark;
}

.dark-mode .reply-preview-nickname {
  color: $text-primary-dark;
}

.dark-mode .reply-preview-text {
  color: $text-secondary-dark;
}

.dark-mode .reply-cancel-btn {
  color: $text-tertiary-dark;

  &:hover {
    background: $surface-hover-dark;
    color: $text-secondary-dark;
  }
}

.dark-mode .tool-btn {
  color: $text-tertiary-dark;

  &:hover:not(:disabled) {
    background: $surface-hover-dark;
    color: $text-secondary-dark;
  }

  &.voice-mode,
  &.voice-mode:hover:not(:disabled) {
    color: $primary-light;
  }
}

// ==================== 输入区域 ====================
.input-wrapper {
  flex: 1;
  min-width: 0;
  position: relative;
}

.text-input {
  box-sizing: border-box;
  width: 100%;
  height: $control-height-lg;
  padding: 0 $control-height-xl 0 $spacing-md;
  background: $bg-color-elevated;
  color: $text-primary;
  border: 1px solid $border-hairline;
  border-radius: $border-radius-base;
  font-family: $font-family-body;
  font-size: $font-size-base;
  outline: none;
  transition: border-color $transition-fast;

  &::placeholder {
    color: $text-placeholder;
  }

  &:focus {
    border-color: $primary-color;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.dark-mode .text-input {
  background: $bg-color-page-dark;
  color: $text-primary-dark;
  border-color: $border-hairline-dark;

  &::placeholder {
    color: $text-placeholder-dark;
  }

  &:focus {
    border-color: $primary-light;
  }
}

.emoji-btn {
  position: absolute;
  right: $spacing-xs;
  top: 50%;
  transform: translateY(-50%);
  width: $control-height-sm;
  height: $control-height-sm;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  background: transparent;
  color: $text-tertiary;
  border: none;
  border-radius: $border-radius-sm;
  cursor: pointer;
  transition: background-color $transition-fast, color $transition-fast;

  svg {
    width: $icon-control;
    height: $icon-control;
  }

  &:hover:not(:disabled) {
    background: $surface-hover;
    color: $text-secondary;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.dark-mode .emoji-btn {
  color: $text-tertiary-dark;

  &:hover:not(:disabled) {
    background: $surface-hover-dark;
    color: $text-secondary-dark;
  }
}

// ==================== 发送按钮 ====================
.send-btn {
  width: $control-height-lg;
  height: $control-height-lg;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  padding: 0;
  background: $primary-color;
  color: $bg-color-elevated;
  border: none;
  border-radius: $border-radius-sm;
  cursor: pointer;
  transition: background-color $transition-fast;

  svg {
    width: $icon-control;
    height: $icon-control;
  }

  &:hover:not(:disabled) {
    background: $primary-hover;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

// ==================== 附件菜单 ====================
.attach-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: $z-index-dropdown - 1;
}

.attach-menu {
  position: absolute;
  bottom: 100%;
  left: 0;
  box-sizing: border-box;
  margin-bottom: $spacing-md;
  width: $app-side-width;
  min-width: 0;
  max-width: 100%;
  padding: $spacing-md;
  background: $bg-color-elevated;
  border: 1px solid $border-hairline;
  border-radius: $border-radius-lg;
  box-shadow: $box-shadow-base;
  z-index: $z-index-dropdown;
  --animate-duration: #{list.nth($transition-base, 1)};
}

// ==================== 表情面板 ====================
.emoji-picker-wrapper {
  position: absolute;
  bottom: 100%;
  left: 0;
  right: 0;
  margin-bottom: $spacing-md;
  z-index: $z-index-dropdown;
  --animate-duration: #{list.nth($transition-base, 1)};
}

.dark-mode .attach-menu {
  background: $bg-color-elevated-dark;
  border-color: $border-hairline-dark;
  box-shadow: $box-shadow-base-dark;
}

// 菜单分区
.menu-section {
  &:not(:last-child) {
    margin-bottom: $spacing-md;
    padding-bottom: $spacing-md;
    border-bottom: 1px solid $border-hairline;
  }
}

.dark-mode .menu-section {
  &:not(:last-child) {
    border-bottom-color: $border-hairline-dark;
  }
}

// 分区标题
.section-title {
  display: flex;
  align-items: center;
  gap: $spacing-xs;
  font-size: $font-size-xs;
  font-weight: $font-weight-semibold;
  color: $text-tertiary;
  margin-bottom: $spacing-sm + $spacing-xs;

  svg {
    width: $icon-inline;
    height: $icon-inline;
  }
}

.dark-mode .section-title {
  color: $text-tertiary-dark;
}

// 菜单网格
.menu-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: $spacing-sm;
}

// 菜单项
.menu-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  min-width: 0;
  gap: $spacing-xs;
  padding: $spacing-sm $spacing-xs;
  background: transparent;
  border: none;
  border-radius: $border-radius-sm;
  cursor: pointer;
  transition: background-color $transition-fast;

  &:hover:not(:disabled) {
    background: $surface-hover;
  }

  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
}

.dark-mode .menu-item:hover:not(:disabled) {
  background: $surface-hover-dark;
}

// 菜单图标
.menu-icon {
  width: $control-height-lg;
  height: $control-height-lg;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: $border-radius-base;
  color: #fff;

  svg {
    width: $icon-control;
    height: $icon-control;
  }

  &.menu-icon-image,
  &.menu-icon-call {
    background: $menu-gradient-green;
  }

  &.menu-icon-video {
    background: $menu-gradient-blue;
  }

  &.menu-icon-file {
    background: $menu-gradient-amber;
  }

  &.menu-icon-audio,
  &.menu-icon-lock {
    background: $menu-gradient-violet;
  }

  &.menu-icon-history {
    background: $menu-gradient-cyan;
  }

  &.menu-icon-clear {
    background: $menu-gradient-indigo;
  }

  &.menu-icon-danger,
  &.menu-icon-lock.is-locked {
    background: $menu-gradient-red;
  }

  &.menu-icon-restore {
    background: $menu-gradient-teal;
  }
}

// 菜单标签
.menu-label {
  max-width: 100%;
  font-size: $font-size-xs;
  font-weight: $font-weight-medium;
  font-variant-numeric: tabular-nums;
  color: $text-secondary;
  overflow-wrap: anywhere;
}

.dark-mode .menu-label {
  color: $text-secondary-dark;
}

.danger-item .menu-label {
  color: $danger-color;
}

// ==================== 移动端适配 ====================
@media (max-width: 768px) {
  .input-bar {
    gap: $spacing-sm;
  }

  .tool-btn,
  .emoji-btn,
  .send-btn,
  .preview-card .remove-btn,
  .reply-cancel-btn {
    width: $control-height-touch;
    height: $control-height-touch;
  }

  .text-input {
    height: $control-height-touch;
    padding-left: $spacing-sm + $spacing-xs;
    font-size: $font-size-lg;
  }

  .emoji-btn {
    right: 0;
  }

  .attach-menu {
    width: 100%;
    padding: $spacing-sm + $spacing-xs;
  }
}

.voice-input {
  width: 100%;
  min-height: $control-height-xl;
  border: 1px solid $border-hairline;
  border-radius: $border-radius-sm;
  background: $bg-color-elevated;
  color: $text-primary;
  font: inherit;
  font-size: $font-size-sm;
  font-weight: $font-weight-medium;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  cursor: pointer;

  &.is-recording { border-color: $primary-color; color: $primary-color; }
  &.is-cancelling { border-color: $danger-color; color: $danger-color; }
  &:disabled { opacity: 0.5; cursor: not-allowed; }
}

.recording-bar {
  display: flex;
  align-items: center;
  gap: $spacing-sm;
  min-height: $control-height-md;
  padding: $spacing-xs $spacing-sm;
  margin-bottom: $spacing-sm;
  color: $text-tertiary;

  &.is-cancelling { color: $danger-color; }
}

.rec-dot {
  width: $spacing-xs;
  height: $spacing-xs;
  flex-shrink: 0;
  border-radius: $border-radius-round;
  background: $danger-color;
}

.rec-time {
  flex-shrink: 0;
  min-width: $control-height-md;
  font-size: $font-size-xs;
  color: $text-primary;
  font-variant-numeric: tabular-nums;
}

.rec-wave {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: $spacing-xs;
  height: $icon-control;
  overflow: hidden;

  i {
    flex: 0 1 $spacing-xs;
    height: 100%;
    border-radius: $border-radius-round;
    background: currentColor;
    transform: scaleY(0.12);
    transform-origin: center;
    transition: transform 90ms linear;
  }
}

.rec-hint {
  flex-shrink: 0;
  font-size: $font-size-xs;
}

.dark-mode .voice-input {
  border-color: $border-hairline-dark;
  background: $bg-color-page-dark;
  color: $text-primary-dark;

  &.is-recording { border-color: $primary-light; color: $primary-light; }
  &.is-cancelling { border-color: $danger-color; color: $danger-color; }
}

.dark-mode .recording-bar {
  color: $text-tertiary-dark;
  &.is-cancelling { color: $danger-color; }
}

.dark-mode .rec-time {
  color: $text-primary-dark;
}

.input-section button:focus-visible {
  outline: 2px solid $primary-color;
  outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
  .rec-wave i { transition: none; }
}
</style>
