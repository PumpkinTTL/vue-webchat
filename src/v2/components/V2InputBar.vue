<template>
  <div class="v2-composer">
    <!-- 录音实时反馈条 -->
    <Transition name="v2-reply-morph">
      <div v-if="isRecording" class="v2-rec-bar" :class="{ 'is-cancelling': cancelArmed }">
        <span class="v2-rec-dot" />
        <span class="v2-rec-time tabular">{{ formatDuration(recordingSeconds) }}</span>
        <span class="v2-rec-wave" aria-hidden="true">
          <i v-for="i in 16" :key="i" :style="{ transform: `scaleY(${waveScale(i)})` }" />
        </span>
        <span class="v2-rec-hint" role="status">
          {{ !recordingReady ? '正在打开麦克风…' : cancelArmed ? '松开取消发送' : '上滑取消' }}
        </span>
      </div>
    </Transition>

    <!-- 待发送预览卡：图片 / 视频 / 音频 -->
    <Transition name="v2-reply-morph">
      <div v-if="imagePreview" class="v2-preview-strip">
        <div class="v2-preview-card">
          <img :src="imagePreview" alt="图片预览" class="v2-preview-thumb" />
          <div class="v2-preview-info">
            <div class="v2-preview-name">{{ selectedImageFile?.name }}</div>
            <div class="v2-preview-size tabular">{{ formatFileSize(selectedImageFile?.size || 0) }}</div>
          </div>
          <button type="button" class="v2-preview-del" aria-label="取消图片" @click="clearImagePreview">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>
      </div>
    </Transition>

    <Transition name="v2-reply-morph">
      <div v-if="videoPreview" class="v2-preview-strip">
        <div class="v2-preview-card">
          <img
            v-if="videoCoverPreview"
            :src="videoCoverPreview"
            alt="视频封面预览"
            class="v2-preview-thumb"
          />
          <span v-else class="v2-preview-icon tile--ochre">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="14" height="14" rx="2.5" /><path d="m16 10 6-3v10l-6-3z" /></svg>
          </span>
          <div class="v2-preview-info">
            <div class="v2-preview-name">{{ selectedVideoFile?.name }}</div>
            <div class="v2-preview-size tabular">
              {{ formatFileSize(selectedVideoFile?.size || 0) }}
              <span v-if="videoDuration > 0"> · {{ formatDuration(videoDuration) }}</span>
            </div>
          </div>
          <button type="button" class="v2-preview-del" aria-label="取消视频" @click="clearVideoPreview">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>
      </div>
    </Transition>

    <Transition name="v2-reply-morph">
      <div v-if="audioPreview" class="v2-preview-strip">
        <div class="v2-preview-card">
          <span class="v2-preview-icon tile--rose">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></svg>
          </span>
          <div class="v2-preview-info">
            <div class="v2-preview-name">{{ selectedAudioFile?.name }}</div>
            <div class="v2-preview-size tabular">
              {{ formatFileSize(selectedAudioFile?.size || 0) }}
              <span v-if="audioDuration > 0"> · {{ formatDuration(audioDuration) }}</span>
            </div>
          </div>
          <button type="button" class="v2-preview-del" aria-label="取消音频" @click="clearAudioPreview">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>
      </div>
    </Transition>

    <!-- 引用预览条（丝滑形变浮起，无侧边竖线） -->
    <Transition name="v2-reply-morph">
      <div v-if="replyTo" class="v2-reply-bar">
        <span class="v2-reply-bar__ic" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="9 14 4 9 9 4" />
            <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
          </svg>
        </span>
        <div class="v2-reply-bar__body">
          <span class="v2-reply-bar__author">回复 {{ replyTo.sender?.nickname || '用户' }}</span>
          <span class="v2-reply-bar__text">{{ replyPreviewText }}</span>
        </div>
        <button type="button" class="v2-preview-del" aria-label="取消回复" @click="emit('cancelReply')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
        </button>
      </div>
    </Transition>

    <!-- 主输入盒（同心 22px 胶囊，外部点击自动关闭弹层） -->
    <div ref="composerBoxRef" class="v2-composer-box">
      <!-- 集成式「选择文件与工具」弹出面板 -->
      <Transition name="v2-pop">
        <div v-if="showAttachMenu" class="v2-attach-popover" @click.stop>
          <div class="v2-pop-label">发送文件与媒体</div>
          <div class="v2-pop-grid">
            <button type="button" class="v2-pop-item" @click="selectImage">
              <span class="v2-pop-tile tile--sage">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="m21 15-5-5L5 21" /></svg>
              </span>
              <span>图片</span>
            </button>

            <button type="button" class="v2-pop-item" @click="selectVideo">
              <span class="v2-pop-tile tile--ochre">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="14" height="14" rx="2.5" /><path d="m16 10 6-3v10l-6-3z" /></svg>
              </span>
              <span>视频</span>
            </button>

            <button type="button" class="v2-pop-item" @click="selectAudio">
              <span class="v2-pop-tile tile--rose">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></svg>
              </span>
              <span>音频</span>
            </button>

            <button type="button" class="v2-pop-item" @click="selectFile">
              <span class="v2-pop-tile tile--slate">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /></svg>
              </span>
              <span>文件</span>
            </button>
          </div>

          <div class="v2-pop-sep" />

          <div class="v2-pop-label">房间互动与工具</div>
          <div class="v2-pop-grid">
            <button type="button" class="v2-pop-item" @click="handleVoiceCall">
              <span class="v2-pop-tile tile--sage">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92z" /></svg>
              </span>
              <span>语音通话</span>
            </button>

            <button type="button" class="v2-pop-item" @click="handleOpenHistory">
              <span class="v2-pop-tile">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              </span>
              <span>聊天记录</span>
            </button>

            <button
              v-if="currentRoom?.isPrivate && !currentRoom?.isKaraoke"
              type="button"
              class="v2-pop-item"
              @click="handleOpenNotes"
            >
              <span class="v2-pop-tile tile--rose">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" /></svg>
              </span>
              <span>双人笔记</span>
            </button>
          </div>

        </div>
      </Transition>

      <!-- Emoji 表情面板 -->
      <Transition name="v2-pop">
        <div v-if="showEmojiPicker" class="v2-emoji-wrap">
          <V2EmojiPicker @select="handleSelectEmoji" @close="showEmojiPicker = false" />
        </div>
      </Transition>

      <!-- 左侧工具键：附件 + 语音切换 -->
      <button
        type="button"
        class="v2-cbtn"
        :class="{ 'is-active': showAttachMenu }"
        :disabled="disabled"
        title="文件与更多工具"
        aria-label="打开文件与工具面板"
        @click.stop="toggleAttachMenu"
      >
        <svg class="v2-plus-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round">
          <path d="M12 5v14M5 12h14" />
        </svg>
      </button>

      <button
        type="button"
        class="v2-cbtn"
        :class="{ 'is-active': voiceMode }"
        :disabled="disabled"
        :title="voiceMode ? '切换键盘输入' : '按住说话'"
        :aria-label="voiceMode ? '切换键盘输入' : '切换语音输入'"
        @click="toggleVoiceMode"
      >
        <svg v-if="!voiceMode" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
          <rect x="9" y="2" width="6" height="12" rx="3" />
          <path d="M5 10a7 7 0 0 0 14 0M12 19v3" />
        </svg>
        <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
          <rect x="2" y="5" width="20" height="14" rx="2.5" />
          <path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M7 14h10" />
        </svg>
      </button>

      <!-- 中央输入区：按住说话 / 无滚动条自适应输入框 -->
      <button
        v-if="voiceMode"
        type="button"
        class="v2-voice-hold"
        :class="{ 'is-recording': isRecording, 'is-cancelling': cancelArmed }"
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
      >
        {{ isRecording ? (cancelArmed ? '松开取消发送' : recordingReady ? '松开发送' : '正在打开麦克风…') : '按住说话' }}
      </button>

      <textarea
        v-else
        ref="inputRef"
        v-model="inputText"
        rows="1"
        class="v2-textarea"
        :placeholder="inputPlaceholder"
        :disabled="disabled"
        @input="handleInput"
        @keydown="handleKeydown"
        @paste="handlePaste"
      />

      <!-- 右侧：表情 + 发送 -->
      <button
        v-if="!voiceMode"
        type="button"
        class="v2-cbtn"
        :class="{ 'is-active': showEmojiPicker }"
        :disabled="disabled"
        title="表情"
        aria-label="打开表情面板"
        @click.stop="toggleEmojiPicker"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round">
          <circle cx="12" cy="12" r="9" />
          <path d="M8.5 14.5s1.3 2 3.5 2 3.5-2 3.5-2" />
          <circle cx="9" cy="10" r=".8" fill="currentColor" />
          <circle cx="15" cy="10" r=".8" fill="currentColor" />
        </svg>
      </button>

      <button
        v-if="!voiceMode"
        type="button"
        class="v2-send-btn"
        :class="{ 'is-ready': canSend && !disabled }"
        :disabled="!canSend || disabled"
        title="发送"
        aria-label="发送消息"
        @click="handleSend"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 19V5M5 12l7-7 7 7" />
        </svg>
      </button>

      <!-- 隐藏原生文件输入 -->
      <input ref="imageInput" type="file" accept="image/*" hidden @change="handleImageSelect" />
      <input ref="videoInput" type="file" accept="video/*" hidden @change="handleVideoSelect" />
      <input ref="audioInput" type="file" accept="audio/*" hidden @change="handleAudioSelect" />
      <input ref="fileInput" type="file" accept="*/*" hidden @change="handleFileSelect" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { formatDuration, getVideoMetadata, validateVideoFile } from '@/utils/video'
import { getAudioDuration, validateAudioFile } from '@/utils/audio'
import V2EmojiPicker from './V2EmojiPicker.vue'
import { v2Toast } from '@/v2/composables/useV2Feedback'
import { closeV2MessageMenu } from '@/v2/composables/useV2Menu'

interface ReplyMessage {
  id: string | number
  type: 'text' | 'image' | 'voice' | 'video' | 'file' | 'audio' | 'system'
  text?: string
  content?: string
  sender?: { id?: number; nickname: string; avatar?: string }
}

interface Props {
  disabled?: boolean
  placeholder?: string
  replyTo?: ReplyMessage | null
  isAdmin?: boolean
  currentRoom?: any
  recordingLevel?: number
  recordingSeconds?: number
  recordingReady?: boolean
  recordingActive?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  disabled: false,
  placeholder: '发消息…',
  replyTo: null,
  isAdmin: false,
  currentRoom: null,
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

const imagePreview = ref('')
const selectedImageFile = ref<File | null>(null)
const videoPreview = ref('')
const videoCoverPreview = ref('')
const selectedVideoFile = ref<File | null>(null)
const videoDuration = ref(0)
const audioPreview = ref('')
const selectedAudioFile = ref<File | null>(null)
const audioDuration = ref(0)

const composerBoxRef = ref<HTMLElement>()
const inputRef = ref<HTMLTextAreaElement>()
const imageInput = ref<HTMLInputElement>()
const videoInput = ref<HTMLInputElement>()
const audioInput = ref<HTMLInputElement>()
const fileInput = ref<HTMLInputElement>()

const canSend = computed(() =>
  inputText.value.trim().length > 0 ||
  selectedImageFile.value !== null ||
  selectedVideoFile.value !== null ||
  selectedAudioFile.value !== null
)

const inputPlaceholder = computed(() => {
  if (props.disabled && props.currentRoom?.lock === 1 && !props.isAdmin) {
    return '房间已锁定'
  }
  return props.placeholder
})

const replyPreviewText = computed(() => {
  if (!props.replyTo) return ''
  if (props.replyTo.type === 'image') return '[图片]'
  if (props.replyTo.type === 'video') return '[视频]'
  if (props.replyTo.type === 'audio') return '[音频]'
  if (props.replyTo.type === 'file') return '[文件]'
  const text = props.replyTo.text || props.replyTo.content || ''
  return text.length > 36 ? text.slice(0, 36) + '…' : text
})

// 无滚动条自适应高度
const syncTextareaHeight = () => {
  const el = inputRef.value
  if (!el) return
  el.style.height = '36px'
  const next = Math.min(Math.max(el.scrollHeight, 36), 124)
  el.style.height = `${next}px`
  el.style.overflowY = el.scrollHeight > 124 ? 'auto' : 'hidden'
}

const handleInput = () => {
  syncTextareaHeight()
  emit('typing')
}

const handleKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    handleSend()
  }
}

const toggleAttachMenu = () => {
  closeV2MessageMenu()
  showAttachMenu.value = !showAttachMenu.value
  showEmojiPicker.value = false
}
const closeAttachMenu = () => { showAttachMenu.value = false }

const toggleEmojiPicker = () => {
  closeV2MessageMenu()
  showEmojiPicker.value = !showEmojiPicker.value
  showAttachMenu.value = false
}

const handleSelectEmoji = (emoji: string) => {
  inputText.value += emoji
  nextTick(syncTextareaHeight)
  emit('typing')
}

const handleSend = () => {
  if (!canSend.value || props.disabled) return

  if (selectedImageFile.value) {
    emit('sendImage', selectedImageFile.value)
    clearImagePreview()
    return
  }
  if (selectedVideoFile.value) {
    emit('sendVideo', selectedVideoFile.value)
    clearVideoPreview()
    return
  }
  if (selectedAudioFile.value) {
    emit('sendAudio', selectedAudioFile.value)
    clearAudioPreview()
    return
  }

  if (inputText.value.trim()) {
    emit('send', inputText.value.trim())
    inputText.value = ''
    nextTick(syncTextareaHeight)
  }

  showAttachMenu.value = false
  showEmojiPicker.value = false
}

const handlePaste = (e: ClipboardEvent) => {
  if (props.disabled) return
  const items = e.clipboardData?.items
  if (!items) return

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
    if (file.type.startsWith('image/')) {
      picked = file
      pickedIsImage = true
      break
    }
  }
  if (!picked) return

  let file = picked
  if (!file.name) {
    const ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg')
    file = new File([file], `粘贴图片_${Date.now()}.${ext}`, { type: file.type })
  }

  if (pickedIsImage) {
    e.preventDefault()
    applyImageFile(file)
  } else if (file.type.startsWith('video/')) {
    e.preventDefault()
    applyVideoFile(file)
  } else if (file.type.startsWith('audio/')) {
    e.preventDefault()
    applyAudioFile(file)
  }
}

const selectImage = () => { imageInput.value?.click(); showAttachMenu.value = false }
const selectVideo = () => { videoInput.value?.click(); showAttachMenu.value = false }
const selectAudio = () => { audioInput.value?.click(); showAttachMenu.value = false }
const selectFile = () => { fileInput.value?.click(); showAttachMenu.value = false }

const applyImageFile = (file: File) => {
  if (!file.type.startsWith('image/')) return
  selectedImageFile.value = file
  const reader = new FileReader()
  reader.onload = ev => { imagePreview.value = (ev.target?.result as string) || '' }
  reader.readAsDataURL(file)
}

const applyVideoFile = (file: File) => {
  const v = validateVideoFile(file)
  if (!v.valid) { v2Toast.error(v.error || '视频文件无效'); return }
  if (videoPreview.value) URL.revokeObjectURL(videoPreview.value)
  if (videoCoverPreview.value) URL.revokeObjectURL(videoCoverPreview.value)
  selectedVideoFile.value = file
  videoPreview.value = URL.createObjectURL(file)
  videoCoverPreview.value = ''
  videoDuration.value = 0
  getVideoMetadata(file).then(metadata => {
    if (selectedVideoFile.value !== file) return
    videoDuration.value = Math.floor(metadata.duration)
    if (metadata.thumbnail) {
      videoCoverPreview.value = URL.createObjectURL(metadata.thumbnail)
    }
  }).catch(() => {
    if (selectedVideoFile.value === file) videoDuration.value = 0
  })
}

const applyAudioFile = (file: File) => {
  const v = validateAudioFile(file)
  if (!v.valid) { v2Toast.error(v.error || '音频文件无效'); return }
  selectedAudioFile.value = file
  audioPreview.value = URL.createObjectURL(file)
  getAudioDuration(file).then(d => { audioDuration.value = d }).catch(() => { audioDuration.value = 0 })
}

const clearImagePreview = () => {
  if (imagePreview.value.startsWith('blob:')) URL.revokeObjectURL(imagePreview.value)
  imagePreview.value = ''
  selectedImageFile.value = null
}
const clearVideoPreview = () => {
  if (videoPreview.value) URL.revokeObjectURL(videoPreview.value)
  if (videoCoverPreview.value) URL.revokeObjectURL(videoCoverPreview.value)
  videoPreview.value = ''
  videoCoverPreview.value = ''
  selectedVideoFile.value = null
  videoDuration.value = 0
}
const clearAudioPreview = () => {
  if (audioPreview.value) URL.revokeObjectURL(audioPreview.value)
  audioPreview.value = ''; selectedAudioFile.value = null; audioDuration.value = 0
}

const handleImageSelect = (e: Event) => {
  const t = e.target as HTMLInputElement
  const f = t.files?.[0]
  if (f) { applyImageFile(f); t.value = '' }
}
const handleVideoSelect = (e: Event) => {
  const t = e.target as HTMLInputElement
  const f = t.files?.[0]
  if (f) { applyVideoFile(f); t.value = '' }
}
const handleAudioSelect = (e: Event) => {
  const t = e.target as HTMLInputElement
  const f = t.files?.[0]
  if (f) { applyAudioFile(f); t.value = '' }
}
const handleFileSelect = (e: Event) => {
  const t = e.target as HTMLInputElement
  const f = t.files?.[0]
  if (f) { emit('sendFile', f); t.value = '' }
}

const formatFileSize = (bytes: number) => {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(1024))
  return `${Math.round((bytes / Math.pow(1024, i)) * 100) / 100} ${units[i]}`
}

// 录音
const waveScale = (i: number) => {
  const wave = 0.55 + 0.45 * Math.abs(Math.sin(i * 1.37 + props.recordingSeconds * 2.4))
  return Math.max(0.14, Math.min(1, 0.14 + props.recordingLevel * wave * 0.86))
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

watch(() => props.recordingActive, active => {
  if (!active) { recordPointer = null; keyboardRecording = false; cancelArmed.value = false }
})
watch(() => props.disabled, d => { if (d) cancelRecording() })
const handleAttachOutside = (e: Event) => {
  const target = e.target as Node | null
  if (!target || composerBoxRef.value?.contains(target)) return
  showAttachMenu.value = false
}

const handleAttachEsc = (e: KeyboardEvent) => {
  if (e.key === 'Escape') showAttachMenu.value = false
}

watch(showAttachMenu, open => {
  if (open) {
    document.addEventListener('pointerdown', handleAttachOutside, true)
    window.addEventListener('keydown', handleAttachEsc)
  } else {
    document.removeEventListener('pointerdown', handleAttachOutside, true)
    window.removeEventListener('keydown', handleAttachEsc)
  }
})

onBeforeUnmount(() => {
  cancelRecording()
  clearImagePreview()
  clearVideoPreview()
  clearAudioPreview()
  document.removeEventListener('pointerdown', handleAttachOutside, true)
  window.removeEventListener('keydown', handleAttachEsc)
})

// 弹出面板动作
const handleVoiceCall = () => { closeAttachMenu(); emit('voice-call') }
const handleOpenHistory = () => { closeAttachMenu(); emit('openHistory') }
const handleOpenNotes = () => { closeAttachMenu(); emit('openNotes') }

const focusInput = () => {
  nextTick(() => inputRef.value?.focus())
}

defineExpose({ focusInput })
</script>

<style scoped lang="scss">
.v2-composer {
  width: 100%;
  max-width: calc(var(--v2-chat-max) + var(--v2-chat-px) * 2);
  margin: 0 auto;
  padding: 8px var(--v2-chat-px) calc(16px + env(safe-area-inset-bottom, 0px));
  background: transparent;
  flex-shrink: 0;
  position: relative;
  z-index: 20;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

// 录音反馈条
.v2-rec-bar {
  height: 36px;
  padding: 0 12px;
  border-radius: 12px;
  background: var(--v2-bg-surface);
  border: 1px solid var(--v2-line-strong);
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12.5px;
  color: var(--v2-ink-2);

  &.is-cancelling {
    border-color: var(--v2-danger);
    color: var(--v2-danger);
  }
}

.v2-rec-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--v2-danger);
  flex-shrink: 0;
  animation: v2-rec-pulse 1.2s ease-in-out infinite;
}

@keyframes v2-rec-pulse {
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.3); opacity: 0.45; }
}

.v2-rec-time {
  color: var(--v2-ink-1);
  font-weight: 500;
}

.v2-rec-wave {
  flex: 1;
  height: 18px;
  display: flex;
  align-items: center;
  gap: 3px;

  i {
    width: 2.5px;
    height: 100%;
    border-radius: 99px;
    background: var(--v2-accent-ink);
    transition: transform 80ms linear;
  }
}

.v2-rec-hint {
  font-size: 12px;
  flex-shrink: 0;
}

// 媒体预览条 & 引用条
.v2-preview-strip {
  display: flex;
}

.v2-preview-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 10px;
  border-radius: 12px;
  background: var(--v2-bg-surface);
  border: 1px solid var(--v2-line);
  max-width: 100%;
}

.v2-preview-thumb {
  width: 40px;
  height: 40px;
  border-radius: 8px;
  object-fit: cover;
  flex-shrink: 0;
}

.v2-preview-icon {
  width: 36px;
  height: 36px;
  border-radius: 9px;
  display: grid;
  place-items: center;
  flex-shrink: 0;

  svg {
    width: 17px;
    height: 17px;
  }
}

.v2-preview-info {
  min-width: 0;
  max-width: 240px;
}

.v2-preview-name {
  font-size: 13px;
  font-weight: 500;
  color: var(--v2-ink-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.v2-preview-size {
  font-size: 11.5px;
  color: var(--v2-ink-3);
}

.v2-preview-del {
  width: 26px;
  height: 26px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--v2-ink-3);
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;

  svg {
    width: 14px;
    height: 14px;
  }

  &:hover {
    background: var(--v2-bg-hover);
    color: var(--v2-ink-1);
  }
}

.v2-reply-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px 8px 11px;
  border-radius: 13px;
  background: var(--v2-bubble-other-bg);
  border: 1px solid var(--v2-bubble-other-border);
}

.v2-reply-bar__ic {
  width: 24px;
  height: 24px;
  border-radius: 8px;
  background: var(--v2-accent-soft);
  color: var(--v2-accent-ink);
  display: grid;
  place-items: center;
  flex-shrink: 0;

  svg {
    width: 13px;
    height: 13px;
  }
}

.v2-reply-bar__body {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.v2-reply-morph-enter-active,
.v2-reply-morph-leave-active {
  transition: opacity 180ms ease, transform 220ms cubic-bezier(0.22, 1.1, 0.36, 1);
}

.v2-reply-morph-enter-from,
.v2-reply-morph-leave-to {
  opacity: 0;
  transform: translate3d(0, 8px, 0) scale(0.98);
}

.v2-reply-bar__author {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--v2-accent-ink);
}

.v2-reply-bar__text {
  font-size: 12.5px;
  color: var(--v2-ink-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

// 主输入盒（纯平极简圆角胶囊，零浮雕投影）
.v2-composer-box {
  background: var(--v2-bg-elevated);
  border: 1px solid var(--v2-line);
  box-shadow: none;
  border-radius: 22px;
  padding: 6px;
  display: flex;
  align-items: flex-end;
  gap: 4px;
  position: relative;
  z-index: 28;
  transition: border-color 150ms ease, background-color 150ms ease;

  &:focus-within {
    background: var(--v2-bg-surface);
    border-color: var(--v2-line-strong);
  }
}

.v2-cbtn {
  width: 36px;
  height: 36px;
  border: none;
  border-radius: 15px;
  background: transparent;
  color: var(--v2-ink-2);
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 130ms ease, color 130ms ease;

  svg {
    width: 18px;
    height: 18px;
    display: block;
  }

  &:hover:not(:disabled) {
    background: var(--v2-bg-hover);
    color: var(--v2-ink-1);
  }

  &:active:not(:disabled) {
    transform: scale(0.92);
  }

  &.is-active {
    background: var(--v2-accent-soft);
    color: var(--v2-accent-ink);

    .v2-plus-icon {
      transform: rotate(45deg);
    }
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.v2-plus-icon {
  transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
}

// 零小滚动条输入框
.v2-textarea {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  color: var(--v2-ink-1);
  font-family: var(--v2-font-sans);
  font-size: 14.5px;
  line-height: 22px;
  height: 36px;
  min-height: 36px;
  max-height: 124px;
  padding: 7px 6px;
  resize: none;
  outline: none;
  overflow-y: hidden;
  scrollbar-width: none;
  -ms-overflow-style: none;

  &::-webkit-scrollbar {
    display: none;
    width: 0;
    height: 0;
  }

  &::placeholder {
    color: var(--v2-ink-3);
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }
}

.v2-voice-hold {
  flex: 1;
  height: 36px;
  border: 1px solid var(--v2-line);
  border-radius: 12px;
  background: var(--v2-bg-pill);
  color: var(--v2-ink-1);
  font-size: 13.5px;
  font-weight: 500;
  cursor: pointer;
  user-select: none;
  touch-action: none;
  transition: background-color 130ms ease, border-color 130ms ease, color 130ms ease;

  &.is-recording {
    background: var(--v2-accent-soft);
    border-color: var(--v2-accent-ink);
    color: var(--v2-accent-ink);
  }

  &.is-cancelling {
    background: var(--v2-danger-soft);
    border-color: var(--v2-danger);
    color: var(--v2-danger);
  }
}

.v2-send-btn {
  width: 36px;
  height: 36px;
  border: none;
  border-radius: 15px;
  background: var(--v2-bg-pill);
  color: var(--v2-ink-3);
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 140ms ease, color 140ms ease, transform 110ms ease;

  svg {
    width: 16px;
    height: 16px;
    display: block;
  }

  &.is-ready {
    background: var(--v2-accent);
    color: var(--v2-ink-on-accent);

    &:hover {
      background: var(--v2-accent-hover);
    }

    &:active {
      transform: scale(0.94);
    }
  }

  &:disabled {
    cursor: default;
  }
}

// 集成弹出面板：磨砂暖纸选择文件与工具
.v2-attach-popover {
  position: absolute;
  bottom: calc(100% + 10px);
  left: 0;
  width: 332px;
  border-radius: 18px;
  background: color-mix(in srgb, var(--v2-bg-surface) 95%, transparent);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  border: 1px solid var(--v2-line-strong);
  box-shadow: var(--v2-shadow-popover);
  padding: 12px;
  z-index: 30;
  transform-origin: bottom left;
}

.v2-pop-label {
  font-size: 11px;
  font-weight: 500;
  color: var(--v2-ink-3);
  letter-spacing: 0.04em;
  padding: 0 4px 8px;
}

.v2-pop-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 4px;
}

.v2-pop-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 8px 4px;
  border: none;
  border-radius: 11px;
  background: transparent;
  font-size: 11.5px;
  line-height: 14px;
  color: var(--v2-ink-2);
  cursor: pointer;
  transition: background-color 130ms ease, color 130ms ease, transform 140ms cubic-bezier(0.22, 1.15, 0.36, 1);

  &:hover {
    background: var(--v2-bg-hover);
    color: var(--v2-ink-1);
  }

  &:active {
    transform: scale(0.93);
  }
}

.v2-pop-tile {
  width: 40px;
  height: 40px;
  border-radius: 11px;
  background: var(--v2-bg-pill);
  color: var(--v2-ink-1);
  display: grid;
  place-items: center;

  svg {
    width: 18px;
    height: 18px;
  }
}

.tile--sage  { background: var(--v2-sage-soft);  color: var(--v2-sage); }
.tile--ochre { background: var(--v2-ochre-soft); color: var(--v2-ochre); }
.tile--rose  { background: var(--v2-rose-soft);  color: var(--v2-rose); }
.tile--slate { background: var(--v2-slate-soft); color: var(--v2-slate); }

.v2-pop-sep {
  height: 1px;
  background: var(--v2-line);
  margin: 10px 2px;
}

.v2-emoji-wrap {
  position: absolute;
  bottom: calc(100% + 10px);
  right: 0;
  z-index: 30;
}

.v2-pop-enter-active,
.v2-pop-leave-active {
  transition: opacity 150ms ease, transform 220ms cubic-bezier(0.22, 1.18, 0.36, 1);
}

.v2-pop-enter-from,
.v2-pop-leave-to {
  opacity: 0;
  transform: translate3d(0, 8px, 0) scale(0.94);
}

.tabular {
  font-variant-numeric: tabular-nums;
}

@media (max-width: 768px) {
  .v2-composer {
    padding: 8px 10px calc(12px + env(safe-area-inset-bottom, 0px));
  }

  .v2-textarea {
    font-size: 16px;
  }

  .v2-attach-popover,
  .v2-emoji-wrap {
    left: 0;
    right: 0;
    width: auto;
  }
}
</style>
