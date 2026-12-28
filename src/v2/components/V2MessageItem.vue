<template>
  <div
    class="v2-msg-item"
    :class="[
      `v2-group-${groupPos}`,
      {
        'is-me': message.isOwn,
        'is-grouped': isGrouped,
        'is-system': message.type === 'system',
        'is-menu-open': menuOpen
      }
    ]"
    :data-msg-id="message.id"
  >
    <!-- 系统消息 / 语音通话记录 -->
    <div v-if="message.type === 'system'" class="v2-system-wrap">
      <span v-if="message.call" class="v2-call-pill tabular">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92z" />
        </svg>
        <span>语音通话 · {{ callDetailText }}</span>
      </span>
      <span v-else class="v2-system-pill">{{ message.text }}</span>
    </div>

    <!-- 普通消息：双方均展示清晰头像（每组首条顶对齐，连发自动占位保持直线） -->
    <template v-else>
      <div class="v2-msg-line">
        <!-- 头像：对方在左，自己在右（破图自动降级暖色首字，零溢出） -->
        <div class="v2-avatar-slot" :class="{ 'is-hidden': !showAvatar }" :title="senderName">
          <V2Avatar
            :src="avatarUrl"
            :name="senderName"
            :size="34"
            :radius="11"
            :tone="message.isOwn ? 'warm' : 'rose'"
          />
        </div>

        <div class="v2-msg-col">
          <!-- 每组首条顶部轻昵称行（对方显示昵称，自己保持干净） -->
          <div v-if="!message.isOwn && showAvatar" class="v2-sender-head">
            <span class="v2-sender-name">{{ senderName }}</span>
          </div>

          <div ref="bubbleWrapRef" class="v2-bubble-wrap">
            <!-- 纯原生手写点击/右键操作子菜单（自动判断顶部空间防裁切） -->
            <Transition name="v2-menu-pop">
              <div
                v-if="menuOpen"
                class="v2-msg-menu"
                :class="{ 'is-own': message.isOwn, 'is-below': menuBelow }"
                @click.stop
              >
                <button v-if="!message.decryptionFailed" type="button" class="v2-msg-menu__btn" @click="handleReply">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="9 14 4 9 9 4" />
                    <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
                  </svg>
                  <span>回复</span>
                </button>

                <button v-if="canCopy" type="button" class="v2-msg-menu__btn" @click="handleCopy">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="9" y="9" width="13" height="13" rx="2" />
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                  </svg>
                  <span>复制</span>
                </button>

                <button v-if="hasLink" type="button" class="v2-msg-menu__btn" @click="handleCopyLink">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                  </svg>
                  <span>复制链接</span>
                </button>

                <button v-if="!message.isOwn" type="button" class="v2-msg-menu__btn" @click="handleVoiceCall">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92z" />
                  </svg>
                  <span>通话</span>
                </button>

                <button v-if="canEdit" type="button" class="v2-msg-menu__btn" @click="handleEdit">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                    <path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                  </svg>
                  <span>编辑</span>
                </button>

                <span v-if="message.isOwn" class="v2-msg-menu__sep" aria-hidden="true" />
                <button v-if="message.isOwn" type="button" class="v2-msg-menu__btn is-danger" @click="handleBurn">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z" />
                  </svg>
                  <span>焚毁</span>
                </button>
              </div>
            </Transition>

            <div
              class="v2-bubble"
              :class="bubbleMediaClass"
              @click.stop="toggleMenu"
              @contextmenu.prevent.stop="openMenu"
            >
              <!-- 图片 -->
              <div v-if="message.type === 'image'" class="v2-img-box" @click.stop="openV2Lightbox(imageUrl)">
                <button
                  type="button"
                  class="v2-media-menu-btn"
                  title="消息操作"
                  aria-label="消息操作"
                  @click.stop="toggleMenu"
                >
                  <svg viewBox="0 0 24 24" fill="currentColor">
                    <circle cx="6" cy="12" r="1.7" />
                    <circle cx="12" cy="12" r="1.7" />
                    <circle cx="18" cy="12" r="1.7" />
                  </svg>
                </button>
                <img :src="imageUrl" alt="图片" class="v2-img-el" loading="lazy" />
                <div v-if="message.status === 'sending' && uploadProgress !== undefined" class="v2-upload-mask">
                  <UploadProgress :progress="uploadProgress" :size="64" on-media />
                </div>
              </div>

              <!-- 视频 -->
              <div v-else-if="message.type === 'video'" class="v2-video-box" @click.stop>
                <button
                  type="button"
                  class="v2-media-menu-btn"
                  title="消息操作"
                  aria-label="消息操作"
                  @click.stop="toggleMenu"
                >
                  <svg viewBox="0 0 24 24" fill="currentColor">
                    <circle cx="6" cy="12" r="1.7" />
                    <circle cx="12" cy="12" r="1.7" />
                    <circle cx="18" cy="12" r="1.7" />
                  </svg>
                </button>
                <div v-if="message.status === 'sending' && uploadProgress !== undefined" class="v2-video-uploading">
                  <UploadProgress :progress="uploadProgress" :size="64" />
                  <span>视频上传中</span>
                </div>
                <template v-else>
                  <div v-if="videoThumbnailUrl" class="v2-video-thumb" @click="handleVideoClick">
                    <img :src="videoThumbnailUrl" alt="视频封面" />
                    <span class="v2-video-play">
                      <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
                    </span>
                    <span v-if="message.videoDuration" class="v2-video-dur tabular">
                      {{ formatDuration(message.videoDuration) }}
                    </span>
                  </div>
                  <video v-else :src="videoUrl" controls preload="metadata" class="v2-video-player" @play="onVideoPlay" />
                </template>
              </div>

              <!-- 音频 / 语音消息 -->
              <div v-else-if="message.type === 'audio'" class="v2-audio-box" @click.stop>
                <AudioPlayer
                  :src="audioUrl"
                  :name="message.audioName"
                  :duration-hint="message.audioDuration"
                  :voice="isVoiceMessage"
                  :show-sync="!isVoiceMessage"
                  @sync="emit('sync', $event)"
                />
              </div>

              <!-- 文件 -->
              <div
                v-else-if="message.type === 'file'"
                class="v2-file-box"
                :class="{ 'is-audio': isAudioFile }"
                @click.stop="isAudioFile ? null : handleFileAction()"
              >
                <AudioPlayer v-if="isAudioFile" :src="fileActionUrl" :name="message.fileName" @sync="emit('sync', $event)" />
                <template v-else>
                  <div class="v2-file-tile">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                      <path d="M14 2v6h6" />
                    </svg>
                  </div>
                  <div class="v2-file-info">
                    <div class="v2-file-name">{{ message.fileName || '未知文件' }}</div>
                    <div class="v2-file-size tabular">
                      <template v-if="message.status === 'sending' && uploadProgress !== undefined">
                        上传中 {{ Math.round(uploadProgress) }}%
                      </template>
                      <template v-else>{{ formatFileSize(message.fileSize) }}</template>
                    </div>
                  </div>
                  <UploadProgress
                    v-if="message.status === 'sending' && uploadProgress !== undefined"
                    :progress="uploadProgress"
                    :size="24"
                    :show-label="false"
                  />
                </template>
              </div>

              <!-- 文本 + 引用 + 链接 -->
              <div v-else class="v2-text-box">
                <button v-if="message.replyTo" type="button" class="v2-quote" @click.stop="handleScrollToReply">
                  <svg class="v2-quote__ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <polyline points="9 14 4 9 9 4" />
                    <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
                  </svg>
                  <span class="v2-quote__body">
                    <span class="v2-quote__author">{{ replyNickname }}</span>
                    <span class="v2-quote__text">{{ replyQuoteText }}</span>
                  </span>
                </button>

                <div v-if="displayUrls.length > 0 && linkData.text" class="v2-text">{{ linkData.text }}</div>
                <div v-else-if="displayUrls.length === 0" class="v2-text">{{ messageText }}</div>

                <div v-if="displayUrls.length > 0" class="v2-links">
                  <a
                    v-for="(url, idx) in displayUrls"
                    :key="idx"
                    :href="url"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="v2-link"
                    @click.stop.prevent="handleLinkClick(url)"
                  >
                    {{ url }}
                  </a>
                </div>
              </div>
            </div>
          </div>

          <!-- 底行元信息（紧贴气泡下方，与气泡同列自动对齐） -->
          <div v-if="showFooter" class="v2-msg-foot tabular">
            <template v-if="!message.isOwn">
              <span>{{ formatTime(message.time) }}</span>
              <span v-if="message.edited" class="v2-foot-edited">已编辑 {{ formatTime(message.editedAt || message.time) }}</span>
            </template>
            <template v-else>
              <span v-if="message.edited" class="v2-foot-edited">已编辑 {{ formatTime(message.editedAt || message.time) }}</span>
              <span class="v2-foot-read" :class="{ 'is-read': message.readCount && message.readCount > 0 }">
                {{ message.readCount && message.readCount > 0 ? `${message.readCount}人已读` : '未读' }}
              </span>
              <span>{{ formatTime(message.time) }}</span>

              <span v-if="message.status === 'sending'" class="v2-status-spin" title="发送中" />
              <button
                v-else-if="message.status === 'failed'"
                type="button"
                class="v2-resend-btn"
                title="发送失败，点击重发"
                @click.stop="emit('resend', message)"
              >
                重发
              </button>
            </template>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { formatDuration } from '@/utils/video'
import { separateTextAndUrls } from '@/utils/linkParser'
import { formatMessageClock } from '@/utils/messageTimeline'
import AudioPlayer from '@/components/index/AudioPlayer.vue'
import UploadProgress from '@/components/common/UploadProgress.vue'
import { claimPlayback } from '@/utils/mediaPlayback'
import { useUserStore } from '@/store/user'
import type { ChatMessageItem as Message } from '@/store/chat'
import V2Avatar from './base/V2Avatar.vue'
import { openV2Lightbox, v2Confirm, v2Toast } from '@/v2/composables/useV2Feedback'
import { activeMessageMenuId, bindV2MenuAutoClose, closeV2MessageMenu } from '@/v2/composables/useV2Menu'

const props = withDefaults(
  defineProps<{
    message: Message
    uploadProgress?: number
    groupPos?: 'single' | 'first' | 'mid' | 'last'
    isGrouped?: boolean
  }>(),
  {
    groupPos: 'single',
    isGrouped: false
  }
)

const emit = defineEmits<{
  reply: [message: Message]
  burn: [messageId: string | number]
  scrollToMessage: [messageId: number]
  edit: [messageId: string | number, content: string]
  resend: [message: Message]
  sync: [{ src: string; name: string; position: number; playing: boolean; duration: number }]
  voiceCall: [{ userId: number; nickname: string; avatar?: string }]
}>()

const userStore = useUserStore()
const bubbleWrapRef = ref<HTMLElement>()
const menuBelow = ref(false)

onMounted(bindV2MenuAutoClose)

const menuKey = computed(() => props.message.animationKey || props.message.id)
const menuOpen = computed(() => activeMessageMenuId.value === menuKey.value)

const computeMenuPlacement = () => {
  const rect = bubbleWrapRef.value?.getBoundingClientRect()
  menuBelow.value = !!rect && rect.top < 126
}

const toggleMenu = () => {
  if (menuOpen.value) {
    closeV2MessageMenu()
  } else {
    computeMenuPlacement()
    activeMessageMenuId.value = menuKey.value
  }
}

const openMenu = () => {
  computeMenuPlacement()
  activeMessageMenuId.value = menuKey.value
}

const closeMenu = closeV2MessageMenu

const serverUrl = import.meta.env.VITE_SERVER_URL || ''

// 每组首条展示头像（单条消息和连发第一条都展示，清晰醒目）
const showAvatar = computed(() => props.groupPos === 'first' || props.groupPos === 'single')
const showFooter = computed(() => {
  if (props.groupPos === 'last' || props.groupPos === 'single') return true
  if (props.message.edited || props.message.status === 'failed' || props.message.status === 'sending') return true
  return false
})

const processUrl = (url?: string): string => {
  if (!url) return ''
  if (url.startsWith('blob:') || url.startsWith('http://') || url.startsWith('https://')) return url
  return serverUrl + (url.startsWith('/') ? url : '/' + url)
}

const senderName = computed(() => {
  if (props.message.isOwn) {
    return props.message.sender?.nickname || userStore.userInfo?.nick_name || '我'
  }
  return props.message.sender?.nickname || props.message.username || '用户'
})

const avatarUrl = computed(() => {
  const raw = props.message.isOwn
    ? (props.message.sender?.avatar || userStore.userInfo?.avatar)
    : props.message.sender?.avatar
  return processUrl(raw)
})

const formatCallDuration = (seconds: number) => {
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

const callDetailText = computed(() => {
  const call = props.message.call
  if (!call) return ''
  if (call.status === 'ended' || call.status === 'disconnected' || call.status === 'left_room') {
    return call.duration > 0 ? formatCallDuration(call.duration) : '未接通'
  }
  if (call.status === 'failed') return '未接通'
  if (call.status === 'declined') return '已拒绝'
  if (call.status === 'missed') return '未接听'
  return '已取消'
})

const imageUrl = computed(() => processUrl(props.message.imageUrl || props.message.content))
const videoUrl = computed(() => processUrl(props.message.videoUrl))
const videoThumbnailUrl = computed(() => processUrl(props.message.videoThumbnail))
const fileActionUrl = computed(() => processUrl(props.message.fileUrl))
const audioUrl = computed(() => processUrl(props.message.audioUrl))
const isVoiceMessage = computed(() => /^语音_\d+\.(?:m4a|mp4|webm|ogg)$/i.test(props.message.audioName || ''))

const AUDIO_EXTS = ['mp3', 'wav', 'ogg', 'oga', 'm4a', 'aac', 'flac', 'opus', 'weba', 'mp4a', 'amr', 'wma']
const isAudioFile = computed(() => {
  if (props.message.type === 'audio') return true
  if (props.message.type !== 'file') return false
  const ext = (props.message.fileExtension || '').toLowerCase().replace(/^\./, '')
  if (ext && AUDIO_EXTS.includes(ext)) return true
  const name = props.message.fileName || props.message.fileUrl || ''
  const m = name.toLowerCase().match(/\.([a-z0-9]+)(?:\?|$)/)
  return !!(m && AUDIO_EXTS.includes(m[1]))
})

const bubbleMediaClass = computed(() => ({
  'is-image': props.message.type === 'image',
  'is-video': props.message.type === 'video',
  'is-audio': props.message.type === 'audio' || (props.message.type === 'file' && isAudioFile.value),
  'is-file': props.message.type === 'file' && !isAudioFile.value
}))

const messageText = computed(() => props.message.text || props.message.content || '')
const linkData = computed(() => separateTextAndUrls(messageText.value))
const displayUrls = computed(() => linkData.value.urls)
const hasLink = computed(() => displayUrls.value.length > 0)
const canCopy = computed(() => !props.message.decryptionFailed && (props.message.type === 'text' || !!props.message.text || !!props.message.content))
const canEdit = computed(() => !props.message.decryptionFailed && props.message.isOwn && props.message.type === 'text')

const replyNickname = computed(() => props.message.replyTo?.nickname || '用户')
const TYPE_MAP: Record<number | string, string> = {
  2: '[图片]', 5: '[视频]', 6: '[音频]', 3: '[文件]',
  image: '[图片]', video: '[视频]', audio: '[音频]', file: '[文件]'
}
const replyQuoteText = computed(() => {
  const r = props.message.replyTo
  if (!r) return ''
  if (r.deleted) return '原消息已撤回'
  if (r.message_type && TYPE_MAP[r.message_type]) return TYPE_MAP[r.message_type]
  const text = r.content || ''
  return text.length > 50 ? text.slice(0, 50) + '…' : text
})

const formatTime = (time: Date | string) => {
  return formatMessageClock(time)
}

const formatFileSize = (bytes?: number) => {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(1024))
  return `${Math.round((bytes / Math.pow(1024, i)) * 100) / 100} ${units[i]}`
}

const copyText = async (text: string, msg = '已复制') => {
  try {
    await navigator.clipboard.writeText(text)
    v2Toast.success(msg)
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    document.execCommand('copy')
    document.body.removeChild(ta)
    v2Toast.success(msg)
  }
}

const handleReply = () => { closeMenu(); if (!props.message.decryptionFailed) emit('reply', props.message) }
const handleCopy = async () => { closeMenu(); if (!props.message.decryptionFailed) await copyText(messageText.value) }
const handleCopyLink = async () => {
  closeMenu()
  if (displayUrls.value[0]) await copyText(displayUrls.value[0], '链接已复制')
}
const handleEdit = () => { closeMenu(); if (canEdit.value) emit('edit', props.message.id, messageText.value) }
const handleBurn = () => { closeMenu(); emit('burn', props.message.id) }
const handleVoiceCall = () => {
  closeMenu()
  const s = props.message.sender
  if (!s?.id) return
  emit('voiceCall', { userId: Number(s.id), nickname: s.nickname || '用户', avatar: s.avatar })
}
const handleScrollToReply = () => {
  if (props.message.replyTo?.message_id) emit('scrollToMessage', props.message.replyTo.message_id)
}

const handleLinkClick = async (url: string) => {
  const ok = await v2Confirm({
    title: '安全提示',
    content: '跳转的链接不受本站管控，请勿在外部网站输入敏感信息。确定打开吗？',
    okText: '打开链接',
    cancelText: '取消'
  })
  if (ok) window.open(url, '_blank', 'noopener,noreferrer')
}

const handleVideoClick = () => {
  if (videoUrl.value) window.open(videoUrl.value, '_blank', 'noopener,noreferrer')
}

const onVideoPlay = (e: Event) => {
  const el = e.target as HTMLMediaElement
  if (el) claimPlayback(el)
}

const handleFileAction = () => {
  const url = fileActionUrl.value
  if (!url) {
    v2Toast.warning('文件地址不可用')
    return
  }
  const a = document.createElement('a')
  a.href = url
  a.target = '_blank'
  a.rel = 'noopener noreferrer'
  if (url.startsWith(serverUrl) || url.startsWith(window.location.origin)) {
    a.download = props.message.fileName || ''
  }
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
}
</script>

<style scoped lang="scss">
.v2-msg-item {
  display: flex;
  flex-direction: column;
  margin-top: 14px;
  border-radius: 12px;
  position: relative;
  transition: background-color 240ms ease;

  &.is-grouped { margin-top: 4px; }
  &.is-me { align-items: flex-end; }
  &.is-system { align-items: center; margin: 14px 0 6px; }
  &.is-menu-open {
    z-index: 25;
  }

  // 引用跳转定位：去掉整行生硬底块，直接对气泡本体做丝滑阻尼晃动 + 贴合圆角的柔光轮廓
  &.v2-highlight-msg {
    .v2-bubble-wrap {
      animation: v2-jump-wobble 860ms cubic-bezier(0.22, 1, 0.36, 1) both;
      will-change: transform;
    }

    .v2-bubble {
      animation: v2-jump-contour 1400ms ease-out both;
    }

    .v2-system-pill,
    .v2-call-pill {
      animation: v2-jump-wobble 860ms cubic-bezier(0.22, 1, 0.36, 1) both, v2-jump-contour 1400ms ease-out both;
    }
  }
}

@keyframes v2-jump-wobble {
  0%   { transform: translate3d(0, 0, 0) scale(1) rotate(0deg); }
  14%  { transform: translate3d(-6px, -1px, 0) scale(1.035) rotate(-1.1deg); }
  30%  { transform: translate3d(5px, 0, 0) scale(1.028) rotate(0.9deg); }
  48%  { transform: translate3d(-3.5px, 0, 0) scale(1.016) rotate(-0.55deg); }
  66%  { transform: translate3d(2px, 0, 0) scale(1.007) rotate(0.3deg); }
  84%  { transform: translate3d(-0.8px, 0, 0) scale(1.002) rotate(-0.1deg); }
  100% { transform: translate3d(0, 0, 0) scale(1) rotate(0deg); }
}

@keyframes v2-jump-contour {
  0%   { box-shadow: 0 0 0 0 transparent; }
  18%  { box-shadow: 0 0 0 4px var(--v2-accent-soft); }
  52%  { box-shadow: 0 0 0 3px var(--v2-accent-soft); }
  100% { box-shadow: 0 0 0 0 transparent; }
}

@media (prefers-reduced-motion: reduce) {
  .v2-msg-item.v2-highlight-msg .v2-bubble-wrap {
    animation: none;
  }
}

.v2-system-wrap { display: flex; justify-content: center; }

.v2-system-pill,
.v2-call-pill {
  height: 26px;
  padding: 0 12px;
  border-radius: 999px;
  background: var(--v2-bg-pill);
  color: var(--v2-ink-2);
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.v2-call-pill svg { width: 13px; height: 13px; color: var(--v2-sage); }

.v2-msg-line {
  width: 100%;
  display: flex;
  align-items: flex-start;
  gap: var(--v2-avatar-gap);

  .is-me & { flex-direction: row-reverse; }
}

.v2-avatar-slot {
  flex-shrink: 0;
  line-height: 0;

  &.is-hidden { visibility: hidden; }
}

.v2-msg-col {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;

  .is-me & { align-items: flex-end; }
}

.v2-sender-head {
  margin-bottom: 4px;
  padding-left: 2px;
}

.v2-sender-name {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--v2-ink-3);
}

.v2-bubble-wrap {
  position: relative;
  max-width: min(540px, 84%);
  min-width: 0;
}

// 悬浮磨砂暖纸操作胶囊（点击气泡弹出，自动上下翻转防裁切）
.v2-msg-menu {
  position: absolute;
  bottom: calc(100% + 8px);
  left: 0;
  z-index: 30;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 5px;
  border-radius: 14px;
  background: color-mix(in srgb, var(--v2-bg-surface) 95%, transparent);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  border: 1px solid var(--v2-line-strong);
  box-shadow: var(--v2-shadow-popover);
  transform-origin: bottom left;

  &.is-own {
    left: auto;
    right: 0;
    transform-origin: bottom right;
  }

  &.is-below {
    bottom: auto;
    top: calc(100% + 8px);
    transform-origin: top left;

    &.is-own {
      transform-origin: top right;
    }
  }
}

.v2-msg-menu__sep {
  width: 1px;
  height: 14px;
  background: var(--v2-line-strong);
  margin: 0 2px;
  flex-shrink: 0;
}

.v2-msg-menu__btn {
  height: 30px;
  padding: 0 9px;
  border: none;
  border-radius: 9px;
  background: transparent;
  color: var(--v2-ink-1);
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 4.5px;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 130ms ease, color 130ms ease, transform 130ms cubic-bezier(0.22, 1.15, 0.36, 1);

  svg { width: 13.5px; height: 13.5px; opacity: 0.82; }
  &:hover { background: var(--v2-bg-hover); }
  &:active { transform: scale(0.93); }

  &.is-danger {
    color: var(--v2-danger);
    &:hover { background: var(--v2-danger-soft); }
  }
}

.v2-menu-pop-enter-active,
.v2-menu-pop-leave-active {
  transition: opacity 150ms ease, transform 220ms cubic-bezier(0.22, 1.18, 0.36, 1);
}
.v2-menu-pop-enter-from,
.v2-menu-pop-leave-to {
  opacity: 0;
  transform: translate3d(0, 6px, 0) scale(0.9);
}

.v2-bubble {
  width: fit-content;
  max-width: 100%;
  padding: 9px 14px;
  font-size: 14.5px;
  line-height: 1.54;
  word-break: break-word;
  border-radius: 18px;
  cursor: pointer;
  background: var(--v2-bubble-other-bg);
  color: var(--v2-ink-1);
  border: none;
  box-shadow: none;
  transition: transform 150ms cubic-bezier(0.22, 1.15, 0.36, 1), background-color 140ms ease;

  &:active {
    transform: scale(0.985);
  }

  .is-me & {
    background: var(--v2-bubble-me-bg);
    color: var(--v2-bubble-me-ink);
    border: none;
    box-shadow: none;
  }

  &.is-image,
  &.is-video,
  .is-me &.is-image,
  .is-me &.is-video {
    padding: 0;
    border: none;
    box-shadow: none;
    background: transparent;
    overflow: hidden;
  }

  &.is-audio {
    padding: 8px 12px;
  }
}

// 柔和有机连发收角（7px/8px 温润过渡，不再出现生硬尖角）
.v2-msg-item:not(.is-me).v2-group-single .v2-bubble { border-top-left-radius: 7px; }
.v2-msg-item:not(.is-me).v2-group-first .v2-bubble  { border-top-left-radius: 7px; border-bottom-left-radius: 8px; }
.v2-msg-item:not(.is-me).v2-group-mid .v2-bubble    { border-top-left-radius: 8px; border-bottom-left-radius: 8px; }
.v2-msg-item:not(.is-me).v2-group-last .v2-bubble   { border-top-left-radius: 8px; }

.v2-msg-item.is-me.v2-group-single .v2-bubble { border-top-right-radius: 7px; }
.v2-msg-item.is-me.v2-group-first .v2-bubble  { border-top-right-radius: 7px; border-bottom-right-radius: 8px; }
.v2-msg-item.is-me.v2-group-mid .v2-bubble    { border-top-right-radius: 8px; border-bottom-right-radius: 8px; }
.v2-msg-item.is-me.v2-group-last .v2-bubble   { border-top-right-radius: 8px; }

// 内嵌同心圆角纸片引用块（无生硬左侧竖线）
.v2-quote {
  width: 100%;
  display: flex;
  align-items: flex-start;
  gap: 7px;
  text-align: left;
  font-size: 12px;
  line-height: 1.42;
  padding: 6px 10px;
  margin-bottom: 7px;
  border: none;
  border-radius: 11px;
  background: var(--v2-bg-pill);
  color: var(--v2-ink-2);
  cursor: pointer;
  transition: background-color 140ms ease, transform 140ms cubic-bezier(0.22, 1, 0.36, 1);

  &:hover {
    background: var(--v2-bg-pill-hover);
  }

  &:active {
    transform: scale(0.985);
  }

  .is-me & {
    background: var(--v2-bubble-me-surface);
    color: var(--v2-bubble-me-ink);

    &:hover {
      background: var(--v2-bubble-me-surface-hover);
    }
  }
}

// 语音 / 音频气泡：紧凑播放钮 + 稳态不飘移时长 + 齐整细进度条
.v2-audio-box,
.v2-file-box.is-audio {
  :deep(.audio-bubble) {
    background: transparent !important;
    border: none !important;
    box-shadow: none !important;
    padding: 2px 2px !important;
    min-width: 176px;
    display: flex;
    align-items: center;
    gap: 10px;
  }

  :deep(.audio-bubble.is-voice) {
    min-width: 164px !important;
    max-width: 224px;
    padding: 2px 2px !important;
    gap: 10px !important;
    cursor: pointer;

    .ab-play {
      width: 30px !important;
      height: 30px !important;
      flex-shrink: 0;

      .ab-glyph {
        width: 13px !important;
        height: 13px !important;
      }
    }

    .ab-body {
      flex: 1;
      min-width: 108px;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 6px;
    }

    .ab-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      height: 16px;
      margin: 0 !important;
    }

    .ab-voice-icon {
      width: 16px;
      height: 16px;
      flex-shrink: 0;
      display: block;
    }

    .ab-time {
      display: inline-block;
      min-width: 28px;
      text-align: right;
      font-size: 12.5px !important;
      font-weight: 500;
      line-height: 1;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      color: var(--v2-ink-1) !important;
    }

    .ab-track {
      height: 4px !important;
      border-radius: 999px !important;
      margin: 0 !important;
      cursor: pointer;
    }

    .ab-bar {
      border-radius: 999px !important;
    }

    .ab-thumb {
      width: 9px !important;
      height: 9px !important;
      border-width: 1.5px !important;
    }

    &.is-playing .ab-voice-icon {
      animation: v2-voice-fade 1s ease-in-out infinite;
    }

    .ab-error {
      display: block;
      margin-top: 3px;
      font-size: 11px;
      color: var(--v2-danger);
    }
  }

  :deep(.ab-play) {
    width: 34px;
    height: 34px;
    border-radius: 50%;
    background: var(--v2-accent-soft) !important;
    color: var(--v2-accent-ink) !important;
    box-shadow: none !important;
    transition: transform 150ms cubic-bezier(0.22, 1.15, 0.36, 1), background-color 140ms ease;

    &:active { transform: scale(0.92); }
  }

  :deep(.ab-voice-icon),
  :deep(.ab-name),
  :deep(.ab-cur) {
    color: var(--v2-ink-1) !important;
  }

  :deep(.ab-time),
  :deep(.ab-sep),
  :deep(.ab-total) {
    color: var(--v2-ink-2) !important;
  }

  :deep(.ab-track) {
    background: var(--v2-bg-pill-hover) !important;
  }

  :deep(.ab-bar) {
    background: var(--v2-accent) !important;
  }

  :deep(.ab-thumb) {
    background: var(--v2-accent) !important;
    border-color: var(--v2-bubble-other-bg) !important;
  }

  :deep(.ab-sync) {
    background: var(--v2-bg-pill) !important;
    color: var(--v2-ink-2) !important;
    border: none !important;

    &:hover {
      background: var(--v2-bg-pill-hover) !important;
      color: var(--v2-ink-1) !important;
    }
  }
}

.v2-msg-item.is-me .v2-audio-box,
.v2-msg-item.is-me .v2-file-box.is-audio {
  :deep(.audio-bubble.is-voice .ab-time) {
    color: var(--v2-bubble-me-ink) !important;
  }

  :deep(.audio-bubble.is-voice .ab-error) {
    color: var(--v2-bubble-me-ink-muted);
  }

  :deep(.ab-play) {
    background: var(--v2-bubble-me-surface) !important;
    color: var(--v2-bubble-me-ink) !important;

    &:hover {
      background: var(--v2-bubble-me-surface-hover) !important;
    }
  }

  :deep(.ab-voice-icon),
  :deep(.ab-name),
  :deep(.ab-time),
  :deep(.ab-cur) {
    color: var(--v2-bubble-me-ink) !important;
  }

  :deep(.ab-sep),
  :deep(.ab-total) {
    color: var(--v2-bubble-me-ink-muted) !important;
  }

  :deep(.ab-track) {
    background: var(--v2-bubble-me-track) !important;
  }

  :deep(.ab-bar) {
    background: var(--v2-bubble-me-ink) !important;
  }

  :deep(.ab-thumb) {
    background: var(--v2-bubble-me-ink) !important;
    border-color: var(--v2-bubble-me-bg) !important;
  }

  :deep(.ab-sync) {
    background: var(--v2-bubble-me-surface) !important;
    color: var(--v2-bubble-me-ink) !important;

    &:hover {
      background: var(--v2-bubble-me-surface-hover) !important;
    }
  }
}

.v2-quote__ic {
  width: 12px;
  height: 12px;
  margin-top: 2px;
  flex-shrink: 0;
  opacity: 0.78;
}

.v2-quote__body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.v2-quote__author {
  font-weight: 600;
  font-size: 11.5px;
  opacity: 1;
}

.v2-quote__text {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  opacity: 0.88;
}

@keyframes v2-voice-fade {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.45; }
}
.v2-text { white-space: pre-wrap; }
.v2-links { display: flex; flex-direction: column; gap: 4px; margin-top: 4px; }

.v2-link {
  color: var(--v2-accent-ink);
  text-decoration: underline;
  text-underline-offset: 3px;
  word-break: break-all;

  .is-me & { color: var(--v2-bubble-me-ink); }
}

.v2-img-box {
  position: relative;
  border-radius: 12px;
  overflow: hidden;
  max-width: 280px;
  cursor: zoom-in;
}

.v2-img-el {
  display: block;
  max-width: 280px;
  max-height: 300px;
  width: auto;
  height: auto;
  object-fit: cover;
  border-radius: 12px;
}

.v2-media-menu-btn {
  position: absolute;
  top: 6px;
  right: 6px;
  z-index: 3;
  width: 26px;
  height: 26px;
  border: none;
  border-radius: 8px;
  background: rgba(24, 21, 18, 0.44);
  color: #FAF8F4;
  display: grid;
  place-items: center;
  cursor: pointer;
  opacity: 0;
  transition: opacity 150ms ease, background-color 140ms ease;

  svg { width: 14px; height: 14px; }
  &:hover { background: rgba(24, 21, 18, 0.62); }
}

.v2-img-box:hover .v2-media-menu-btn,
.v2-video-box:hover .v2-media-menu-btn,
.v2-msg-item.is-menu-open .v2-media-menu-btn {
  opacity: 1;
}

@media (hover: none) {
  .v2-media-menu-btn {
    opacity: 0.82;
  }
}

.v2-upload-mask {
  position: absolute;
  inset: 0;
  background: rgba(20, 18, 15, 0.42);
  display: grid;
  place-items: center;
}

.v2-video-box {
  position: relative;
  border-radius: 12px;
  overflow: hidden;
  max-width: 280px;
}

.v2-video-uploading {
  width: min(220px, calc(100vw - 100px));
  min-width: 156px;
  height: 140px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-size: 12px;
  line-height: 1.2;
  color: var(--v2-bubble-me-ink);

  span {
    max-width: 100%;
    white-space: nowrap;
  }
}

.v2-video-thumb {
  position: relative;
  cursor: pointer;

  img {
    display: block;
    max-width: 280px;
    max-height: 220px;
    object-fit: cover;
    border-radius: 12px;
  }
}

.v2-video-play {
  position: absolute;
  inset: 0;
  margin: auto;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: rgba(20, 18, 15, 0.56);
  color: #FAF8F4;
  display: grid;
  place-items: center;

  svg { width: 18px; height: 18px; }
}

.v2-video-dur {
  position: absolute;
  right: 8px;
  bottom: 8px;
  padding: 2px 7px;
  border-radius: 6px;
  background: rgba(20, 18, 15, 0.62);
  color: #FAF8F4;
  font-size: 11px;
}

.v2-video-player {
  display: block;
  max-width: 280px;
  max-height: 240px;
  border-radius: 12px;
}

.v2-file-box {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 196px;

  &.is-audio { min-width: 0; }
}

.v2-file-tile {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: var(--v2-bg-pill);
  color: var(--v2-ink-1);
  display: grid;
  place-items: center;
  flex-shrink: 0;

  .is-me & {
    background: var(--v2-bubble-me-surface);
    color: var(--v2-bubble-me-ink);
  }

  svg { width: 18px; height: 18px; }
}

.v2-file-info { flex: 1; min-width: 0; }
.v2-file-name { font-size: 13.5px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.v2-file-size {
  font-size: 11.5px;
  color: var(--v2-ink-3);
  margin-top: 2px;

  .is-me & { color: var(--v2-bubble-me-ink-muted); }
}

.v2-msg-foot {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  padding: 0 2px;
  font-size: 11px;
  line-height: 14px;
  color: var(--v2-ink-3);
}

.v2-foot-edited { font-style: italic; }
.v2-foot-read.is-read { color: var(--v2-accent-ink); }

.v2-status-spin {
  width: 11px;
  height: 11px;
  border-radius: 50%;
  border: 1.5px solid var(--v2-line-strong);
  border-top-color: var(--v2-accent-ink);
  animation: v2-spin-sm 0.8s linear infinite;
}

@keyframes v2-spin-sm { to { transform: rotate(360deg); } }

.v2-resend-btn {
  border: none;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--v2-danger-soft);
  color: var(--v2-danger);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
}

.tabular { font-variant-numeric: tabular-nums; }

@media (max-width: 768px) {
  .v2-bubble-wrap { max-width: 86%; }
}
</style>
