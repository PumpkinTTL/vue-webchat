<template>
  <Transition name="v2-info-slide" :duration="{ enter: 240, leave: 220 }">
    <div v-if="open && room" class="v2-info-layer" @click.self="close">
      <aside class="v2-info-panel" role="dialog" aria-modal="true" aria-label="房间信息">
        <span class="v2-info-grabber" aria-hidden="true" />

        <header class="v2-info-head">
          <h3>房间信息</h3>
          <button type="button" class="v2-info-close" aria-label="关闭房间信息" @click="close">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </header>

        <div ref="bodyRef" class="v2-info-body">
          <!-- 1. 房间身份概览 -->
          <section class="v2-info-hero">
            <V2RoomAvatar :avatar="room.avatar" :name="room.name" :size="56" :radius="17" class="v2-info-av" />

            <div class="v2-info-name-row">
              <h4>{{ room.name }}</h4>
              <span v-if="room.lock === 1" class="v2-info-lock">已锁定</span>
            </div>

            <button type="button" class="v2-info-id-pill tabular" title="点击复制房间 ID" @click="copyRoomId">
              <span>房间 ID · {{ room.id }}</span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
                <rect x="9" y="9" width="13" height="13" rx="2" />
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              </svg>
            </button>

            <p v-if="roomDescription" class="v2-info-desc">{{ roomDescription }}</p>
          </section>

          <!-- 房间外观：房主与管理员可切换内置 SVG 头像 -->
          <div v-if="isOwner || isAdmin" class="v2-info-group">
            <div class="v2-info-label">房间外观</div>
            <section class="v2-info-card">
              <button
                type="button"
                class="v2-info-row is-btn"
                :aria-expanded="showAvatarPicker"
                @click="showAvatarPicker = !showAvatarPicker"
              >
                <span class="v2-info-ic" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="3" y="3" width="18" height="18" rx="4" />
                    <circle cx="9" cy="9" r="1.5" />
                    <path d="m21 15-4.5-4.5L7 20" />
                  </svg>
                </span>
                <span class="v2-info-row__label">房间头像</span>
                <span class="v2-info-val is-summary">{{ avatarPreset.label }}</span>
                <svg class="v2-info-chev" :class="{ 'is-open': showAvatarPicker }" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </button>
              <div v-if="showAvatarPicker" class="v2-info-avatar-picker">
                <V2RoomAvatarPicker
                  :model-value="room.avatar"
                  :name="room.name"
                  :disabled="avatarUpdating"
                  @update:model-value="emit('update-avatar', $event)"
                />
                <p>选择内置图标，在线成员会自动同步。</p>
              </div>
            </section>
          </div>

          <!-- 2. 在线与连接状态 -->
          <div class="v2-info-group">
            <div class="v2-info-label">实时状态</div>
            <section class="v2-info-card">
              <div class="v2-info-row">
                <span class="v2-info-ic" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                </span>
                <span class="v2-info-row__label">成员与在线</span>
                <span class="v2-info-val tabular">
                  <i class="v2-live-dot" :class="{ 'is-online': onlineUsers > 0 }" />
                  {{ totalUsers }} 人 · {{ onlineUsers }} 在线
                </span>
              </div>

              <div class="v2-info-row">
                <span class="v2-info-ic" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M5 12.55a11 11 0 0 1 14.08 0" />
                    <path d="M8.53 16.11a6 6 0 0 1 6.95 0" />
                    <circle cx="12" cy="20" r="1" fill="currentColor" stroke="none" />
                  </svg>
                </span>
                <span class="v2-info-row__label">连接通道</span>
                <span class="v2-info-val" :class="{ 'is-sage': wsConnected }">
                  {{ wsConnected ? '实时连接' : '备用同步' }}
                </span>
              </div>

              <div class="v2-info-row">
                <span class="v2-info-ic" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                  </svg>
                </span>
                <span class="v2-info-row__label">房间类型</span>
                <span class="v2-info-val">{{ roomTypeLabel }}</span>
              </div>
            </section>
          </div>

          <!-- 3. 加密状态 -->
          <div class="v2-info-group">
            <div class="v2-info-label">隐私与加密</div>
            <section class="v2-info-card">
              <div class="v2-info-row">
                <span class="v2-info-ic" :class="encryptionStatus?.enabled ? 'is-sage' : 'is-rose'" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="4" y="10" width="16" height="11" rx="2" />
                    <path d="M8 10V7a4 4 0 0 1 8 0v3" />
                  </svg>
                </span>
                <span class="v2-info-row__label">消息加密</span>
                <span class="v2-info-val" :class="{ 'is-sage': encryptionStatus?.enabled, 'is-danger': !encryptionStatus?.enabled }">
                  {{
                    encryptionStatus?.enabled
                      ? '已生效（服务端）'
                      : encryptionStatus?.state === 'error'
                        ? '状态异常，暂不能发送'
                        : encryptionStatus?.state === 'missing'
                          ? '未生效，暂不能发送'
                          : '检查中'
                  }}
                </span>
              </div>
              <button
                v-if="!encryptionStatus?.enabled"
                type="button"
                class="v2-info-row is-btn v2-encryption-repair"
                :disabled="encryptionRepairing"
                @click="emit('repair-encryption')"
              >
                <span class="v2-info-ic" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M20 11a8 8 0 1 0 1 4" /><path d="M20 4v7h-7" />
                  </svg>
                </span>
                <span class="v2-info-row__label">{{ encryptionRepairing ? '正在检查…' : '检查服务端配置' }}</span>
                <span class="v2-info-val is-danger">{{ encryptionRepairing ? '' : '刷新' }}</span>
              </button>
              <button
                v-else
                type="button"
                class="v2-info-row is-btn v2-encryption-repair"
                :disabled="encryptionRepairing"
                @click="emit('repair-encryption')"
              >
                <span class="v2-info-ic" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M20 11a8 8 0 1 0 1 4" /><path d="M20 4v7h-7" />
                  </svg>
                </span>
                <span class="v2-info-row__label">{{ encryptionRepairing ? '正在迁移旧消息…' : '迁移我的旧版加密消息' }}</span>
                <span class="v2-info-val">{{ encryptionRepairing ? '' : '仅本人旧密文' }}</span>
              </button>
              <div class="v2-info-row is-with-sub">
                <span class="v2-info-ic" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="12" cy="12" r="8" /><path d="M12 4v16M4 12h16" />
                  </svg>
                </span>
                <div class="v2-info-row__text">
                  <span class="v2-info-row__label">加密引擎</span>
                  <span class="v2-info-row__sub">{{ encryptionStatus?.engine || 'AES-256-GCM（服务端静态加密）' }}</span>
                </div>
              </div>
              <div class="v2-info-row is-with-sub">
                <span class="v2-info-ic" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M4 7h16M4 12h16M4 17h16" />
                  </svg>
                </span>
                <div class="v2-info-row__text">
                  <span class="v2-info-row__label">语音与屏幕共享</span>
                  <span class="v2-info-row__sub">{{ encryptionStatus?.media_engine || 'WebRTC DTLS-SRTP' }} · P2P 优先</span>
                </div>
              </div>
              <div v-if="encryptionStatus?.fingerprint" class="v2-info-row is-with-sub">
                <span class="v2-info-ic" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M4 4h16v16H4zM8 8h8v8H8z" />
                  </svg>
                </span>
                <div class="v2-info-row__text">
                  <span class="v2-info-row__label">当前密钥指纹</span>
                  <span class="v2-info-row__sub tabular">{{ encryptionStatus.fingerprint }}</span>
                </div>
              </div>
            </section>
          </div>

          <!-- 3. 常用功能 -->
          <div class="v2-info-group">
            <div class="v2-info-label">房间功能</div>
            <section class="v2-info-card">
              <button type="button" class="v2-info-row is-btn" @click="runAndClose('open-history')">
                <span class="v2-info-ic" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="11" cy="11" r="7" />
                    <path d="m20 20-3.5-3.5" />
                  </svg>
                </span>
                <span class="v2-info-row__label">查找聊天记录</span>
                <svg class="v2-info-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </button>

              <button type="button" class="v2-info-row is-btn" @click="runAndClose('voice-call')">
                <span class="v2-info-ic" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92z" />
                  </svg>
                </span>
                <span class="v2-info-row__label">发起语音通话</span>
                <svg class="v2-info-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </button>

              <button
                v-if="isPrivate && !room.isKaraoke"
                type="button"
                class="v2-info-row is-btn"
                @click="runAndClose('open-notes')"
              >
                <span class="v2-info-ic" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                    <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                  </svg>
                </span>
                <span class="v2-info-row__label">双人笔记</span>
                <svg class="v2-info-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </button>

              <button
                v-if="isPrivate"
                type="button"
                class="v2-info-row is-btn"
                @click="runAndClose('open-intimacy')"
              >
                <span class="v2-info-ic is-rose" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 21s-7-4.5-9.3-8.6C.8 9.1 2.4 5 6.3 5c2.1 0 3.7 1.1 4.7 2.6C12 6.1 13.6 5 15.7 5c3.9 0 5.5 4.1 3.6 7.4C17 16.5 12 21 12 21z" />
                  </svg>
                </span>
                <span class="v2-info-row__label">亲密度详情</span>
                <span class="v2-info-val tabular">
                  {{ intimacyInfo ? `Lv.${intimacyInfo.current_level}` : '查看' }}
                  <svg class="v2-info-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                    <path d="m9 18 6-6-6-6" />
                  </svg>
                </span>
              </button>
            </section>
          </div>

          <!-- 3.5 房主设置（仅房间创建者可见） -->
          <div v-if="isOwner && !room.isKaraoke" class="v2-info-group">
            <div class="v2-info-label">房主设置</div>
            <section class="v2-info-card">
              <div class="v2-info-row is-with-sub">
                <span class="v2-info-ic" :class="{ 'is-rose': isPrivate }" aria-hidden="true">
                  <svg viewBox="0 0 24 24" :fill="isPrivate ? 'currentColor' : 'none'" :stroke="isPrivate ? 'none' : 'currentColor'" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 21s-7-4.5-9.3-8.6C.8 9.1 2.4 5 6.3 5c2.1 0 3.7 1.1 4.7 2.6C12 6.1 13.6 5 15.7 5c3.9 0 5.5 4.1 3.6 7.4C17 16.5 12 21 12 21z" />
                  </svg>
                </span>
                <div class="v2-info-row__text">
                  <span class="v2-info-row__label">亲密房间</span>
                  <span class="v2-info-row__sub">
                    {{
                      !isPrivate && totalUsers > 2
                        ? '当前超过 2 人，无法设为亲密房间'
                        : '仅 2 人房间可开启，解锁亲密度与双人笔记'
                    }}
                  </span>
                </div>
                <button
                  type="button"
                  class="v2-switch"
                  :class="{ 'is-on': isPrivate, 'is-disabled': !isPrivate && totalUsers > 2 }"
                  role="switch"
                  :aria-checked="isPrivate"
                  aria-label="切换亲密房间"
                  @click="emit('toggle-private')"
                >
                  <span />
                </button>
              </div>
            </section>
          </div>

          <!-- 4. 管理员工具 -->
          <div v-if="isAdmin" class="v2-info-group">
            <div class="v2-info-label">房间管理</div>
            <section class="v2-info-card">
              <div class="v2-info-row">
                <span class="v2-info-ic" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="4" y="11" width="16" height="10" rx="2" />
                    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                  </svg>
                </span>
                <span class="v2-info-row__label">锁定房间</span>
                <button
                  type="button"
                  class="v2-switch"
                  :class="{ 'is-on': room.lock === 1 }"
                  role="switch"
                  :aria-checked="room.lock === 1"
                  aria-label="切换房间锁定"
                  @click="emit('toggle-lock')"
                >
                  <span />
                </button>
              </div>

              <button
                type="button"
                class="v2-info-row is-btn"
                @click="emit('open-message-manager')"
              >
                <span class="v2-info-ic" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                    <path d="M8 9h8M8 13h5" />
                  </svg>
                </span>
                <span class="v2-info-row__label">消息管理</span>
                <span class="v2-info-val tabular is-summary">{{ messageSummary }}</span>
                <svg class="v2-info-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </button>

              <button
                type="button"
                class="v2-info-row is-btn"
                @click="emit('open-member-manager')"
              >
                <span class="v2-info-ic" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                </span>
                <span class="v2-info-row__label">成员管理</span>
                <span class="v2-info-val tabular is-summary">{{ totalUsers }} 人</span>
                <svg class="v2-info-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </button>
            </section>
          </div>

          <!-- 5. 退出房间 -->
          <button type="button" class="v2-info-leave" @click="handleLeave">
            退出房间
          </button>
        </div>
      </aside>
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import type { IntimacyInfo } from '@/types/intimacy'
import type { DeletedMessageStats } from '@/types/messageDeletion'
import { v2Confirm, v2Toast } from '@/v2/composables/useV2Feedback'
import { roomAvatarPreset } from '@/utils/roomAvatars'
import V2RoomAvatar from '@/v2/components/base/V2RoomAvatar.vue'
import V2RoomAvatarPicker from '@/v2/components/base/V2RoomAvatarPicker.vue'

const props = withDefaults(
  defineProps<{
    open: boolean
    room: any
    totalUsers?: number
    onlineUsers?: number
    wsConnected?: boolean
    isAdmin?: boolean
    isOwner?: boolean
    avatarUpdating?: boolean
    messageStats?: DeletedMessageStats
    intimacyInfo?: IntimacyInfo | null
    encryptionRepairing?: boolean
    encryptionStatus?: {
      enabled?: boolean
      state?: 'ready' | 'locked' | 'missing' | 'waiting' | 'error'
      engine?: string
      media_engine?: string
      fingerprint?: string | null
    } | null
  }>(),
  {
    totalUsers: 0,
    onlineUsers: 0,
    wsConnected: false,
    isAdmin: false,
    isOwner: false,
    avatarUpdating: false,
    messageStats: () => ({
      count: 0,
      active: 0,
      soft_clear: 0,
      burn: 0,
      recall: 0,
      admin_delete: 0,
      legacy: 0,
      other_deleted: 0
    }),
    intimacyInfo: null,
    encryptionStatus: null,
    encryptionRepairing: false
  }
)

const emit = defineEmits<{
  'update:open': [val: boolean]
  'voice-call': []
  'open-history': []
  'open-notes': []
  'open-intimacy': []
  'toggle-lock': []
  'toggle-private': []
  'open-message-manager': []
  'open-member-manager': []
  'update-avatar': [avatar: string]
  'repair-encryption': []
  'leave-room': [room: any]
}>()

const isPrivate = computed(() => !!(props.room?.isPrivate || props.room?.private === 1))

const messageStats = computed<DeletedMessageStats>(() => {
  const raw = props.messageStats
  return {
    count: raw?.count ?? 0,
    active: raw?.active ?? 0,
    soft_clear: raw?.soft_clear ?? 0,
    burn: raw?.burn ?? 0,
    recall: raw?.recall ?? 0,
    admin_delete: raw?.admin_delete ?? 0,
    legacy: raw?.legacy ?? 0,
    other_deleted: raw?.other_deleted ?? 0
  }
})

const messageSummary = computed(() => {
  const stats = messageStats.value
  if (stats.soft_clear > 0 || stats.burn > 0) {
    return `软清空 ${stats.soft_clear} · 已焚毁 ${stats.burn}`
  }
  if (stats.other_deleted > 0) {
    return `其他删除 ${stats.other_deleted} 条`
  }
  return `正常 ${stats.active} 条`
})

const avatarPreset = computed(() => roomAvatarPreset(props.room?.avatar))
const showAvatarPicker = ref(false)
watch(() => props.room?.id, () => { showAvatarPicker.value = false })

const roomDescription = computed(() => {
  const desc = typeof props.room?.description === 'string' ? props.room.description.trim() : ''
  if (!desc || desc === props.room?.name) return ''
  return desc
})

const roomTypeLabel = computed(() => {
  if (props.room?.isKaraoke || props.room?.room_type === 'karaoke') return 'K 歌房'
  if (isPrivate.value) return '亲密双人房'
  return '普通房间'
})

const bodyRef = ref<HTMLElement>()

const close = () => emit('update:open', false)

const runAndClose = (event: 'voice-call' | 'open-history' | 'open-notes' | 'open-intimacy') => {
  if (window.innerWidth <= 768) close()
  if (event === 'voice-call') emit('voice-call')
  else if (event === 'open-history') emit('open-history')
  else if (event === 'open-notes') emit('open-notes')
  else if (event === 'open-intimacy') emit('open-intimacy')
}

const copyRoomId = async () => {
  if (!props.room?.id) return
  try {
    await navigator.clipboard.writeText(String(props.room.id))
    v2Toast.success('已复制房间 ID')
  } catch {
    v2Toast.info(`房间 ID：${props.room.id}`)
  }
}

const handleLeave = async () => {
  if (!props.room) return
  const ok = await v2Confirm({
    title: '退出房间',
    content: `确定要退出「${props.room.name}」吗？`,
    okText: '退出',
    cancelText: '取消',
    danger: true
  })
  if (ok) {
    close()
    emit('leave-room', props.room)
  }
}

const onKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && props.open) close()
}

watch(
  () => props.open,
  val => {
    if (val) {
      window.addEventListener('keydown', onKeydown)
      showAvatarPicker.value = false
      nextTick(() => {
        if (bodyRef.value) bodyRef.value.scrollTop = 0
      })
    } else {
      window.removeEventListener('keydown', onKeydown)
    }
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<style scoped lang="scss">
// 桌面端：右侧平铺直出暖纸面板（无重阴影、无高斯模糊）
.v2-info-layer {
  width: 316px;
  flex-shrink: 0;
  height: 100%;
  display: flex;
}

.v2-info-panel {
  width: 100%;
  height: 100%;
  background: var(--v2-bg-canvas);
  border-left: 1px solid var(--v2-line);
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.v2-info-grabber {
  display: none;
}

.v2-info-head {
  height: var(--v2-header-h);
  padding: 0 12px 0 18px;
  border-bottom: 1px solid var(--v2-line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;

  h3 {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--v2-ink-1);
  }
}

.v2-info-close {
  width: 30px;
  height: 30px;
  border: none;
  border-radius: 9px;
  background: transparent;
  color: var(--v2-ink-3);
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease;

  svg {
    width: 16px;
    height: 16px;
  }

  &:hover {
    background: var(--v2-bg-hover);
    color: var(--v2-ink-1);
  }
}

.v2-info-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 18px 14px 22px;
  display: flex;
  flex-direction: column;
  gap: 18px;

  &::-webkit-scrollbar {
    width: 4px;
  }
  &::-webkit-scrollbar-thumb {
    background: rgba(128, 120, 108, 0.18);
    border-radius: 999px;
  }
}

// 1. 居中房间头图
.v2-info-hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  padding: 6px 8px 2px;
}

.v2-info-av {
  margin-bottom: 11px;
}

.v2-info-avatar-picker {
  padding: 4px 12px 12px;
  border-top: 1px solid var(--v2-line);

  p {
    margin: 8px 2px 0;
    color: var(--v2-ink-3);
    font-size: 11.5px;
    line-height: 1.5;
  }
}

.v2-info-name-row {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  max-width: 100%;
  margin-bottom: 7px;

  h4 {
    margin: 0;
    font-size: 16.5px;
    font-weight: 600;
    color: var(--v2-ink-1);
    line-height: 1.3;
    word-break: break-word;
  }
}

.v2-info-lock {
  height: 18px;
  padding: 0 7px;
  border-radius: 999px;
  background: var(--v2-ochre-soft);
  color: var(--v2-ochre);
  font-size: 10.5px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
}

.v2-info-id-pill {
  height: 26px;
  padding: 0 10px;
  border: none;
  border-radius: 999px;
  background: var(--v2-bg-pill);
  color: var(--v2-ink-2);
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease;

  svg {
    width: 12px;
    height: 12px;
    opacity: 0.72;
  }

  &:hover {
    background: var(--v2-bg-pill-hover);
    color: var(--v2-ink-1);
  }
}

.v2-info-desc {
  margin-top: 8px;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--v2-ink-2);
  max-width: 240px;
}

// 2-4. 分组暖纸卡片（与「我的」完全统一）
.v2-info-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.v2-info-label {
  padding: 0 10px;
  font-size: 11.5px;
  font-weight: 400;
  color: var(--v2-ink-3);
  letter-spacing: 0.04em;
}

.v2-info-card {
  border-radius: 14px;
  background: var(--v2-bg-surface);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.v2-info-row {
  position: relative;
  width: 100%;
  min-height: 46px;
  padding: 9px 14px;
  border: none;
  border-radius: 0;
  background: transparent;
  display: flex;
  align-items: center;
  gap: 10px;
  text-align: left;
  transition: background-color 130ms ease;

  & + .v2-info-row::before {
    content: '';
    position: absolute;
    left: 50px;
    right: 14px;
    top: 0;
    height: 1px;
    background: var(--v2-line);
    transform: scaleY(0.5);
    transform-origin: top;
    pointer-events: none;
  }

  &.is-btn {
    cursor: pointer;

    &:hover:not(:disabled),
    &:active:not(:disabled) {
      background: var(--v2-bg-hover);
    }

    &:disabled {
      opacity: 0.45;
      cursor: default;
    }
  }

}

.v2-info-ic {
  width: 26px;
  height: 26px;
  border-radius: 8px;
  background: var(--v2-bg-pill);
  color: var(--v2-ink-2);
  display: grid;
  place-items: center;
  flex-shrink: 0;

  svg {
    width: 14px;
    height: 14px;
  }

  &.is-rose {
    background: var(--v2-rose-soft);
    color: var(--v2-rose);
  }

}

.v2-info-row__label {
  flex: 1;
  min-width: 0;
  font-size: 13.5px;
  font-weight: 400;
  color: var(--v2-ink-1);
}

.v2-info-row.is-with-sub {
  min-height: 54px;
  padding-top: 8px;
  padding-bottom: 8px;
}

.v2-info-row__text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;

  .v2-info-row__label {
    flex: none;
    line-height: 1.3;
  }
}

.v2-info-row__sub {
  font-size: 11.5px;
  line-height: 1.35;
  color: var(--v2-ink-3);
}

.v2-info-val {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12.5px;
  color: var(--v2-ink-3);
  flex-shrink: 0;

  &.is-summary {
    font-size: 11.5px;
    white-space: nowrap;
  }

  &.is-sage {
    color: var(--v2-sage);
  }

  &.is-danger {
    color: var(--v2-rose);
  }
}

.v2-live-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--v2-ink-3);
  flex-shrink: 0;

  &.is-online {
    background: var(--v2-sage);
  }
}

.v2-info-chev {
  width: 14px;
  height: 14px;
  color: var(--v2-ink-3);
  opacity: 0.7;
  flex-shrink: 0;
  transition: transform 160ms ease;

  &.is-open {
    transform: rotate(90deg);
  }
}

.v2-switch {
  width: 42px;
  height: 24px;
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
    width: 19px;
    height: 19px;
    border-radius: 50%;
    background: var(--v2-ink-on-accent);
    box-shadow: 0 1px 2px rgba(48, 39, 27, 0.08);
    transition: transform 240ms cubic-bezier(0.22, 1.12, 0.36, 1);
  }

  &.is-on {
    background: var(--v2-accent);

    span {
      transform: translateX(18px);
    }
  }

  &.is-disabled {
    opacity: 0.45;
  }
}

// 5. 独立底部退出卡
.v2-info-leave {
  width: 100%;
  height: 44px;
  border: none;
  border-radius: 14px;
  background: var(--v2-bg-surface);
  color: var(--v2-danger);
  font-size: 14px;
  font-weight: 400;
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 140ms ease;

  &:hover,
  &:active {
    background: var(--v2-danger-soft);
  }
}

.tabular {
  font-variant-numeric: tabular-nums;
}

// 桌面滑入动画
.v2-info-slide-enter-active,
.v2-info-slide-leave-active {
  transition: opacity 160ms ease, transform 200ms cubic-bezier(0.22, 1, 0.36, 1);
}

.v2-info-slide-enter-from,
.v2-info-slide-leave-to {
  opacity: 0;
  transform: translateX(16px);
}

// 移动端：与 V2Modal 一致的温润底部弹出抽屉
@media (max-width: 768px) {
  .v2-info-layer {
    position: fixed;
    inset: 0;
    width: auto;
    height: auto;
    z-index: 60;
    background: rgba(20, 18, 15, 0.42);
    align-items: flex-end;
    justify-content: center;
  }

  .v2-info-panel {
    width: 100%;
    height: auto;
    max-height: 86dvh;
    border-left: none;
    border-radius: 22px 22px 0 0;
    background: var(--v2-bg-canvas);
    overflow: hidden;
  }

  .v2-info-grabber {
    display: block;
    width: 36px;
    height: 4px;
    margin: 10px auto 2px;
    border-radius: 999px;
    background: var(--v2-line-strong);
    flex-shrink: 0;
  }

  .v2-info-head {
    height: 44px;
    padding: 0 12px 0 18px;
    border-bottom: none;
  }

  .v2-info-body {
    padding: 4px 16px calc(22px + env(safe-area-inset-bottom, 0px));
  }

  .v2-info-row {
    min-height: 50px;
  }

  .v2-info-row__label {
    font-size: 14.5px;
  }

  .v2-info-slide-enter-active,
  .v2-info-slide-leave-active {
    transition: opacity 180ms ease;

    .v2-info-panel {
      transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
    }
  }

  .v2-info-slide-enter-from,
  .v2-info-slide-leave-to {
    opacity: 0;
    transform: none;

    .v2-info-panel {
      transform: translateY(36px);
    }
  }
}
</style>
