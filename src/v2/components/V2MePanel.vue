<template>
  <section class="v2-me">
    <!-- 桌面端保持 60px 基准顶栏与左侧「消息」齐平；移动端隐藏硬顶栏，把空间还给通透人物头图 -->
    <header class="v2-me__head">
      <button v-if="showBack" type="button" class="v2-me__back" @click="emit('back')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
          <path d="m15 18-6-6 6-6" />
        </svg>
        <span>返回</span>
      </button>
      <h1>我的</h1>
    </header>

    <div class="v2-me__body">
      <div class="v2-me__stream">
        <!-- 1. 开放式居中人物头图（无方框束缚，视觉焦点鲜明） -->
        <section class="v2-hero">
          <button
            type="button"
            class="v2-hero__edit"
            @click="showProfileEdit = true"
          >
            编辑资料
          </button>

          <button
            type="button"
            class="v2-hero__avatar"
            title="点击更换头像"
            aria-label="更换头像"
            @click="triggerAvatarUpload"
          >
            <V2Avatar :src="avatarUrl" :name="userInfo.nick_name || '用户'" :size="82" :radius="26" tone="warm" />
            <span class="v2-hero__cam" :class="{ 'is-busy': uploadingAvatar }">
              <template v-if="uploadingAvatar">…</template>
              <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                <circle cx="12" cy="13" r="3.8" />
              </svg>
            </span>
          </button>
          <input ref="avatarInput" type="file" accept="image/*" hidden @change="handleAvatarChange" />

          <div class="v2-hero__name-row">
            <h2>{{ userInfo.nick_name || '未命名用户' }}</h2>
            <span v-if="userStore.isAdmin" class="v2-role-pill">管理员</span>
          </div>

          <div class="v2-hero__meta tabular">
            <span>ID {{ userInfo.id || '---' }}</span>
            <i class="v2-sep" />
            <span>{{ roomCount }} 个房间</span>
            <i class="v2-sep" />
            <span class="v2-hero__conn" :class="{ 'is-online': wsConnected }">
              <em />{{ wsConnected ? '实时在线' : '备用同步' }}
            </span>
          </div>

          <p v-if="userInfo.sign" class="v2-hero__sign">{{ userInfo.sign }}</p>
        </section>

        <!-- 2. 外观分组（严格单行对齐：滑动深浅切换 + 3 颗精致主色色珠） -->
        <div class="v2-group">
          <div class="v2-group__label">外观</div>
          <section class="v2-card">
            <div class="v2-row">
              <span class="v2-row__ic" aria-hidden="true">
                <svg v-if="isDark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z" />
                </svg>
                <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="4.5" />
                  <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
                </svg>
              </span>
              <span class="v2-row__label">深浅模式</span>
              <div class="v2-seg" role="radiogroup" aria-label="深浅模式">
                <span class="v2-seg__thumb" :class="{ 'is-dark': isDark }" aria-hidden="true" />
                <button
                  type="button"
                  role="radio"
                  :aria-checked="!isDark"
                  class="v2-seg__btn"
                  :class="{ 'is-active': !isDark }"
                  @click="isDark && emit('toggle-theme')"
                >
                  浅色
                </button>
                <button
                  type="button"
                  role="radio"
                  :aria-checked="isDark"
                  class="v2-seg__btn"
                  :class="{ 'is-active': isDark }"
                  @click="!isDark && emit('toggle-theme')"
                >
                  深色
                </button>
              </div>
            </div>

            <div class="v2-row">
              <span class="v2-row__ic" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="9" />
                  <circle cx="9.5" cy="10" r="1" fill="currentColor" stroke="none" />
                  <circle cx="14.5" cy="10" r="1" fill="currentColor" stroke="none" />
                  <circle cx="12" cy="14.5" r="1" fill="currentColor" stroke="none" />
                </svg>
              </span>
              <span class="v2-row__label">气泡主色</span>
              <div class="v2-orbs-wrap">
                <span class="v2-orbs-name">{{ currentAccentLabel }}</span>
                <div class="v2-orbs" role="radiogroup" aria-label="气泡主色">
                  <button
                    v-for="item in accentOptions"
                    :key="item.key"
                    type="button"
                    role="radio"
                    :aria-checked="accent === item.key"
                    :aria-label="item.label"
                    :title="item.label"
                    class="v2-orb"
                    :class="{ 'is-active': accent === item.key }"
                    :style="{ '--orb-color': item.swatch }"
                    @click="setAccent(item.key)"
                  >
                    <svg v-if="accent === item.key" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>

        <!-- 3. 通用分组（完全统一的图标微底 + 常规字重 + 文字起始缩进发丝线） -->
        <div class="v2-group">
          <div class="v2-group__label">通用</div>
          <section class="v2-card">
            <div class="v2-row">
              <span class="v2-row__ic" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M21 3v6h-6M3 21v-6h6" />
                  <path d="M3.5 11A8.5 8.5 0 0 1 18.7 6.3L21 9M20.5 13A8.5 8.5 0 0 1 5.3 17.7L3 15" />
                </svg>
              </span>
              <span class="v2-row__label">列表自动刷新</span>
              <button
                type="button"
                class="v2-switch"
                :class="{ 'is-on': autoRefresh }"
                role="switch"
                :aria-checked="autoRefresh"
                aria-label="切换自动刷新"
                @click="emit('toggle-auto-refresh')"
              >
                <span />
              </button>
            </div>

            <button type="button" class="v2-row is-btn" @click="showVersionLog = true">
              <span class="v2-row__ic" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <path d="M14 2v6h6M8 13h8M8 17h5" />
                </svg>
              </span>
              <span class="v2-row__label">版本日志</span>
              <span class="v2-row__val tabular">
                v{{ currentVersion || '2.3.8' }}
                <svg class="v2-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </span>
            </button>

            <router-link v-if="adminAllowed" class="v2-row is-btn" to="/admin" target="_blank" rel="noopener">
              <span class="v2-row__ic" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                </svg>
              </span>
              <span class="v2-row__label">运营管理后台</span>
              <span class="v2-row__val">
                打开
                <svg class="v2-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M7 17 17 7M7 7h10v10" />
                </svg>
              </span>
            </router-link>

            <router-link class="v2-row is-btn" to="/v1">
              <span class="v2-row__ic" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="3" y="4" width="18" height="16" rx="2.5" />
                  <path d="M9 4v16" />
                </svg>
              </span>
              <span class="v2-row__label">经典 v1 界面</span>
              <span class="v2-row__val">
                切换
                <svg class="v2-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </span>
            </router-link>
          </section>
        </div>

        <!-- 4. 独立沉底退出登录 -->
        <button type="button" class="v2-logout" @click="handleLogout">
          退出登录
        </button>
      </div>
    </div>

    <V2VersionLog v-model:open="showVersionLog" />
    <V2ProfileEditModal v-model:open="showProfileEdit" @saved="handleProfileSaved" />
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { adminApi } from '@/apis/admin'
import { uploadAvatar } from '@/apis/auth'
import { clearUserInfo } from '@/utils/storage'
import { useUserStore } from '@/store/user'
import { useWebSocketStore } from '@/store/websocket'
import { useChatStore } from '@/store/chat'
import { useListenStore } from '@/store/listen'
import { useVoiceCallStore } from '@/store/voiceCall'
import V2VersionLog from '@/v2/components/V2VersionLog.vue'
import V2ProfileEditModal from '@/v2/components/V2ProfileEditModal.vue'
import V2Avatar from '@/v2/components/base/V2Avatar.vue'
import versionLogsData from '@/data/version-logs.json'
import { useV2Accent } from '@/v2/composables/useV2Accent'
import { v2Confirm, v2Toast } from '@/v2/composables/useV2Feedback'

withDefaults(
  defineProps<{
    wsConnected?: boolean
    isDark?: boolean
    autoRefresh?: boolean
    roomCount?: number
    showBack?: boolean
  }>(),
  { wsConnected: false, isDark: false, autoRefresh: false, roomCount: 0, showBack: false }
)

const emit = defineEmits<{
  back: []
  'toggle-theme': []
  'toggle-auto-refresh': []
}>()

const router = useRouter()
const userStore = useUserStore()
const wsStore = useWebSocketStore()
const chatStore = useChatStore()
const listenStore = useListenStore()
const voiceCallStore = useVoiceCallStore()
const { accent, setAccent, accentOptions } = useV2Accent()

const serverUrl = import.meta.env.VITE_SERVER_URL || ''
const currentVersion = versionLogsData.versions.find(entry => entry.isCurrent)?.version
const userInfo = computed(() => userStore.userInfo || ({} as any))
const currentAccentLabel = computed(
  () => accentOptions.find(opt => opt.key === accent.value)?.label || '松烟青'
)

const avatarInput = ref<HTMLInputElement>()
const uploadingAvatar = ref(false)
const showVersionLog = ref(false)
const showProfileEdit = ref(false)
const adminAllowed = ref(false)

onMounted(async () => {
  if (!userStore.isAdmin) return
  try {
    await adminApi.session()
    adminAllowed.value = true
  } catch {
    adminAllowed.value = false
  }
})

const avatarUrl = computed(() => {
  const avatar = userInfo.value.avatar
  if (!avatar) return ''
  if (avatar.startsWith('http://') || avatar.startsWith('https://')) return avatar
  return serverUrl + (avatar.startsWith('/') ? avatar : '/' + avatar)
})

const triggerAvatarUpload = () => {
  if (!uploadingAvatar.value) avatarInput.value?.click()
}

const handleAvatarChange = async (e: Event) => {
  const target = e.target as HTMLInputElement
  const file = target.files?.[0]
  target.value = ''
  if (!file) return

  uploadingAvatar.value = true
  try {
    const result = await uploadAvatar(file)
    if (result.code === 0 && result.data) {
      const url = result.data.url || result.data.avatar
      userStore.updateUserInfo({ avatar: url })
      const uid = userStore.userInfo?.id
      if (uid) {
        chatStore.updateUserProfile(uid, userStore.userInfo?.nick_name || '', url)
        wsStore.broadcastProfileUpdated({
          user_id: uid,
          nickname: userStore.userInfo?.nick_name || '',
          avatar: url
        })
      }
      v2Toast.success('头像更新成功')
    } else {
      v2Toast.error(result.msg || '头像上传失败')
    }
  } catch (error: any) {
    v2Toast.error(error?.message || '头像上传失败')
  } finally {
    uploadingAvatar.value = false
  }
}

const handleProfileSaved = (info: { nickname: string; avatar: string; sign?: string }) => {
  const uid = userStore.userInfo?.id
  if (uid) {
    chatStore.updateUserProfile(uid, info.nickname, info.avatar)
  }
  wsStore.broadcastProfileUpdated({
    user_id: uid || 0,
    nickname: info.nickname,
    avatar: info.avatar
  })
}

const handleLogout = async () => {
  const ok = await v2Confirm({
    title: '退出登录',
    content: '确定要退出当前账号吗？',
    okText: '退出',
    cancelText: '取消',
    danger: true
  })
  if (!ok) return
  if (voiceCallStore.isBusy) voiceCallStore.endCall()
  try { listenStore.end() } catch { /* ignore */ }
  listenStore.reset()
  try { wsStore.disconnect() } catch { /* ignore */ }
  userStore.clearUser()
  clearUserInfo()
  v2Toast.success('已退出登录')
  router.push('/login')
}
</script>

<style scoped lang="scss">
.v2-me {
  flex: 1;
  min-width: 0;
  height: 100%;
  background: var(--v2-bg-canvas);
  display: flex;
  flex-direction: column;
}

.v2-me__head {
  height: var(--v2-header-h);
  padding: 0 var(--v2-chat-px);
  border-bottom: 1px solid var(--v2-line);
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;

  h1 {
    font-size: 16.5px;
    font-weight: 600;
    color: var(--v2-ink-1);
    letter-spacing: 0.01em;
  }
}

.v2-me__back {
  height: 30px;
  padding: 0 10px 0 6px;
  border: none;
  border-radius: 9px;
  background: var(--v2-bg-pill);
  color: var(--v2-ink-1);
  font-size: 12.5px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  cursor: pointer;

  svg {
    width: 15px;
    height: 15px;
  }

  &:hover {
    background: var(--v2-bg-pill-hover);
  }
}

.v2-me__body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 28px 20px 44px;

  &::-webkit-scrollbar {
    width: 5px;
  }

  &::-webkit-scrollbar-thumb {
    background: rgba(128, 120, 108, 0.2);
    border-radius: 999px;
  }
}

.v2-me__stream {
  width: 100%;
  max-width: 520px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 22px;
}

// 1. 开放式居中人物头图（Apple Account / Telegram iOS 质感）
.v2-hero {
  position: relative;
  padding: 12px 12px 6px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}

.v2-hero__edit {
  position: absolute;
  top: 0;
  right: 0;
  height: 30px;
  padding: 0 12px;
  border: none;
  border-radius: 999px;
  background: var(--v2-bg-pill);
  color: var(--v2-ink-2);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease, transform 140ms ease;

  &:hover {
    background: var(--v2-bg-pill-hover);
    color: var(--v2-ink-1);
  }

  &:active {
    transform: scale(0.95);
  }
}

.v2-hero__avatar {
  position: relative;
  padding: 4px;
  border: none;
  border-radius: 30px;
  background: var(--v2-bg-surface);
  box-shadow: none;
  display: inline-flex;
  cursor: pointer;
  margin-bottom: 14px;
  transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1);

  &:active {
    transform: scale(0.95);
  }
}

.v2-hero__cam {
  position: absolute;
  right: -2px;
  bottom: -2px;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--v2-bg-surface);
  border: 1px solid var(--v2-line-strong);
  color: var(--v2-ink-2);
  display: grid;
  place-items: center;
  box-shadow: none;

  svg {
    width: 13px;
    height: 13px;
  }

  &.is-busy {
    font-size: 13px;
  }
}

.v2-hero__name-row {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  margin-bottom: 6px;

  h2 {
    font-family: var(--v2-font-serif);
    font-size: 22px;
    font-weight: 600;
    line-height: 1.25;
    letter-spacing: 0.02em;
    color: var(--v2-ink-1);
  }
}

.v2-role-pill {
  height: 19px;
  padding: 0 7px;
  border-radius: 999px;
  background: var(--v2-ochre-soft);
  color: var(--v2-ochre);
  font-size: 11px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
}

.v2-hero__meta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 7px;
  font-size: 12.5px;
  color: var(--v2-ink-3);
}

.v2-sep {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: var(--v2-ink-3);
  opacity: 0.5;
}

.v2-hero__conn {
  display: inline-flex;
  align-items: center;
  gap: 5px;

  em {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--v2-ink-3);
  }

  &.is-online {
    color: var(--v2-sage);

    em {
      background: var(--v2-sage);
    }
  }
}

.v2-hero__sign {
  margin-top: 8px;
  max-width: 320px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--v2-ink-2);
}

// 2 & 3. 轻柔无硬框分组卡片
.v2-group {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.v2-group__label {
  padding: 0 12px;
  font-size: 12px;
  font-weight: 400;
  color: var(--v2-ink-3);
  letter-spacing: 0.04em;
}

.v2-card {
  border-radius: 16px;
  background: var(--v2-bg-surface);
  box-shadow: none;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.v2-row {
  position: relative;
  width: 100%;
  min-height: 54px;
  padding: 10px 16px;
  border: none;
  background: transparent;
  display: flex;
  align-items: center;
  gap: 12px;
  text-align: left;
  transition: background-color 130ms ease;

  // 严格从文字起始位置（16px + 28px 图标块 + 12px 间距 = 56px）开始的内缩发丝线
  & + .v2-row::before {
    content: '';
    position: absolute;
    left: 56px;
    right: 16px;
    top: 0;
    height: 1px;
    background: var(--v2-line);
  }

  &.is-btn {
    cursor: pointer;

    &:hover,
    &:active {
      background: var(--v2-bg-hover);
    }
  }
}

// 统一克制的单色圆角图标微底
.v2-row__ic {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: var(--v2-bg-pill);
  color: var(--v2-ink-2);
  display: grid;
  place-items: center;
  flex-shrink: 0;

  svg {
    width: 15.5px;
    height: 15.5px;
  }
}

// 轻盈常规字重（400），消除生硬后台表单压迫感
.v2-row__label {
  flex: 1;
  min-width: 0;
  font-size: 15px;
  font-weight: 400;
  color: var(--v2-ink-1);
}

.v2-row__val {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 13.5px;
  color: var(--v2-ink-3);
  flex-shrink: 0;
}

.v2-chev {
  width: 15px;
  height: 15px;
  color: var(--v2-ink-3);
  opacity: 0.7;
}

// 弹性滑动深浅模式分段器
.v2-seg {
  position: relative;
  display: grid;
  grid-template-columns: 1fr 1fr;
  padding: 3px;
  border-radius: 9px;
  background: var(--v2-bg-canvas);
  flex-shrink: 0;
}

.v2-seg__thumb {
  position: absolute;
  top: 3px;
  left: 3px;
  width: calc(50% - 3px);
  height: calc(100% - 6px);
  border-radius: 7px;
  background: var(--v2-bg-surface);
  box-shadow: none;
  transform: translate3d(0, 0, 0);
  transition: transform 280ms cubic-bezier(0.22, 1.12, 0.36, 1);
  pointer-events: none;

  &.is-dark {
    transform: translate3d(100%, 0, 0);
  }
}

.v2-seg__btn {
  position: relative;
  z-index: 1;
  height: 26px;
  min-width: 46px;
  padding: 0 11px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--v2-ink-2);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: color 180ms ease;

  &.is-active {
    color: var(--v2-ink-1);
  }
}

// 3 颗精致单行色珠（永远不折行，内嵌白勾选中态）
.v2-orbs-wrap {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.v2-orbs-name {
  font-size: 12.5px;
  color: var(--v2-ink-3);
}

.v2-orbs {
  display: inline-flex;
  align-items: center;
  gap: 9px;
}

.v2-orb {
  width: 23px;
  height: 23px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: var(--orb-color);
  color: #FAF8F4;
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: transform 180ms cubic-bezier(0.22, 1.15, 0.36, 1), box-shadow 180ms ease;

  svg {
    width: 12px;
    height: 12px;
  }

  &:active {
    transform: scale(0.9);
  }

  &.is-active {
    transform: scale(1.06);
    box-shadow: 0 0 0 2.5px var(--v2-bg-surface), 0 0 0 4px var(--orb-color);
  }
}

// iOS 触感开关
.v2-switch {
  width: 46px;
  height: 27px;
  padding: 3px;
  border-radius: 999px;
  border: none;
  background: var(--v2-bg-pill-hover);
  cursor: pointer;
  display: flex;
  align-items: center;
  flex-shrink: 0;
  transition: background-color 180ms ease;

  span {
    width: 21px;
    height: 21px;
    border-radius: 50%;
    background: var(--v2-ink-on-accent);
    box-shadow: 0 1px 2px rgba(48, 39, 27, 0.08);
    transition: transform 240ms cubic-bezier(0.22, 1.12, 0.36, 1);
  }

  &.is-on {
    background: var(--v2-accent);

    span {
      transform: translateX(19px);
    }
  }
}

// 4. 独立轻盈沉底退出按钮
.v2-logout {
  width: 100%;
  height: 48px;
  border: none;
  border-radius: 16px;
  background: var(--v2-bg-surface);
  box-shadow: none;
  color: var(--v2-danger);
  font-size: 15px;
  font-weight: 400;
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background-color 140ms ease, transform 140ms ease;

  &:hover,
  &:active {
    background: var(--v2-danger-soft);
  }

  &:active {
    transform: scale(0.99);
  }
}

.tabular {
  font-variant-numeric: tabular-nums;
}

@media (max-width: 768px) {
  // 移动端隐藏硬顶栏，让居中人物头图自然呼吸
  .v2-me__head {
    display: none;
  }

  .v2-me__body {
    padding: calc(18px + env(safe-area-inset-top, 0px)) 16px calc(96px + env(safe-area-inset-bottom, 0px));
  }

  .v2-me__stream {
    gap: 20px;
  }

  .v2-hero {
    padding: 20px 8px 4px;
  }
}
</style>
