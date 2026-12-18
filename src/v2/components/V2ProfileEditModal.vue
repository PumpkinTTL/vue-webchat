<template>
  <V2Modal :open="open" title="编辑个人资料" width="420px" @close="emit('update:open', false)">
    <div class="v2-pe">
      <div class="v2-pe__avatar-row">
        <button type="button" class="v2-pe__avatar" title="点击更换头像" @click="triggerAvatar">
          <V2Avatar :src="displayAvatar" :name="form.nickname || '用户'" :size="58" :radius="15" tone="warm" />
          <span v-if="uploading" class="v2-pe__mask">上传中…</span>
        </button>
        <input ref="fileInput" type="file" accept="image/*" hidden @change="onAvatarChange" />

        <div class="v2-pe__meta">
          <button type="button" class="v2-btn v2-btn--ghost" :disabled="uploading" @click="triggerAvatar">
            {{ uploading ? '上传中…' : '更换头像' }}
          </button>
          <span class="v2-pe__uid tabular">用户 ID {{ userId }}</span>
        </div>
      </div>

      <label class="v2-field">
        <span>昵称</span>
        <input
          v-model="form.nickname"
          type="text"
          maxlength="30"
          placeholder="请输入昵称"
          autocomplete="off"
        />
      </label>

      <label class="v2-field">
        <span>个性签名</span>
        <textarea
          v-model="form.sign"
          rows="3"
          maxlength="120"
          placeholder="写一句简短介绍（选填）"
        />
      </label>
    </div>

    <template #footer>
      <button type="button" class="v2-btn v2-btn--ghost" :disabled="saving" @click="emit('update:open', false)">
        取消
      </button>
      <button type="button" class="v2-btn v2-btn--primary" :disabled="saving" @click="handleSave">
        {{ saving ? '保存中…' : '保存修改' }}
      </button>
    </template>
  </V2Modal>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { updateProfile, uploadAvatar } from '@/apis/auth'
import { useUserStore } from '@/store/user'
import V2Modal from './base/V2Modal.vue'
import V2Avatar from './base/V2Avatar.vue'
import { v2Toast } from '@/v2/composables/useV2Feedback'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{
  'update:open': [v: boolean]
  saved: [{ nickname: string; avatar: string; sign?: string }]
}>()

const userStore = useUserStore()
const serverUrl = import.meta.env.VITE_SERVER_URL || ''

const fileInput = ref<HTMLInputElement>()
const uploading = ref(false)
const saving = ref(false)
const form = reactive({ nickname: '', sign: '', avatar: '' })

const userId = computed(() => userStore.userInfo?.id || 0)
const displayAvatar = computed(() => {
  const a = form.avatar
  if (!a) return ''
  if (a.startsWith('http://') || a.startsWith('https://')) return a
  return serverUrl + (a.startsWith('/') ? a : '/' + a)
})

watch(
  () => props.open,
  v => {
    if (v && userStore.userInfo) {
      form.nickname = userStore.userInfo.nick_name || ''
      form.sign = (userStore.userInfo as any).sign || ''
      form.avatar = userStore.userInfo.avatar || ''
    }
  }
)

const triggerAvatar = () => {
  if (!uploading.value) fileInput.value?.click()
}

const onAvatarChange = async (e: Event) => {
  const target = e.target as HTMLInputElement
  const file = target.files?.[0]
  target.value = ''
  if (!file) return
  uploading.value = true
  try {
    const res = await uploadAvatar(file)
    if (res.code === 0 && res.data) {
      form.avatar = res.data.url || res.data.avatar
      v2Toast.success('头像已上传')
    } else {
      v2Toast.error(res.msg || '头像上传失败')
    }
  } catch (err: any) {
    v2Toast.error(err?.message || '头像上传失败')
  } finally {
    uploading.value = false
  }
}

const handleSave = async () => {
  if (!form.nickname.trim()) {
    v2Toast.warning('昵称不能为空')
    return
  }
  saving.value = true
  try {
    const res = await updateProfile({ nickname: form.nickname.trim(), sign: form.sign } as any)
    if (res.code === 0) {
      const nickname = res.data?.nickname || form.nickname.trim()
      const avatar = res.data?.avatar ?? form.avatar
      const sign = res.data?.sign
      userStore.updateUserInfo({ nick_name: nickname, avatar } as any)
      v2Toast.success('资料已更新')
      emit('saved', { nickname, avatar, sign })
      emit('update:open', false)
    } else {
      v2Toast.error(res.msg || '保存失败')
    }
  } catch (err: any) {
    v2Toast.error(err?.message || '保存失败')
  } finally {
    saving.value = false
  }
}
</script>

<style scoped lang="scss">
.v2-pe {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.v2-pe__avatar-row {
  display: flex;
  align-items: center;
  gap: 14px;
  padding-bottom: 4px;
}

.v2-pe__avatar {
  width: 58px;
  height: 58px;
  border-radius: 15px;
  border: 1px solid var(--v2-line);
  padding: 0;
  background: linear-gradient(145deg, #D9CBB8, #C2AE93);
  color: #3A3025;
  font-size: 22px;
  font-weight: 600;
  display: grid;
  place-items: center;
  position: relative;
  overflow: hidden;
  cursor: pointer;

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
}

.v2-pe__mask {
  position: absolute;
  inset: 0;
  background: rgba(20, 18, 15, 0.56);
  color: #FAF8F4;
  font-size: 11px;
  display: grid;
  place-items: center;
}

.v2-pe__meta {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}

.v2-pe__uid {
  font-size: 12px;
  color: var(--v2-ink-3);
}

.tabular { font-variant-numeric: tabular-nums; }
</style>
