<template>
  <V2Modal
    :open="open"
    :title="`成员管理${room?.name ? ` · ${room.name}` : ''}`"
    width="560px"
    @close="close"
  >
    <div class="v2-member-manager">
      <p class="v2-member-manager__hint">
        仅移除成员关系，不会删除房间或历史消息。被移除的在线成员会立即退出当前房间。
      </p>

      <div v-if="loadError" class="v2-member-manager__error" role="alert">
        <span>{{ loadError }}</span>
        <button type="button" class="v2-member-manager__link" :disabled="loading" @click="loadMembers">
          重试
        </button>
      </div>

      <div v-if="loading && !members.length" class="v2-member-manager__state" role="status">
        正在加载房间成员…
      </div>
      <div v-else-if="!members.length && !loadError" class="v2-member-manager__state">
        当前房间暂无成员
      </div>
      <div v-else-if="members.length" class="v2-member-manager__list" role="list" aria-label="房间成员">
        <div
          v-for="member in members"
          :key="member.user_id"
          class="v2-member-manager__item"
          role="listitem"
        >
          <V2Avatar :name="memberDisplayName(member)" :size="34" :radius="11" />
          <div class="v2-member-manager__who">
            <strong>{{ memberDisplayName(member) }}</strong>
            <span>
              ID {{ member.user_id }} · {{ member.status === 1 ? '在房' : '已离开' }} ·
              加入 {{ formatTime(member.join_time) }}
            </span>
          </div>
          <button
            type="button"
            class="v2-member-manager__remove v2-btn v2-btn--ghost"
            :disabled="removingId !== null"
            :aria-label="`移除成员 ${memberDisplayName(member)}`"
            @click="removeMember(member)"
          >
            {{ removingId === member.user_id ? '移除中…' : '移除' }}
          </button>
        </div>
      </div>
    </div>

    <template #footer>
      <button type="button" class="v2-btn v2-btn--ghost" :disabled="removingId !== null" @click="close">
        关闭
      </button>
    </template>
  </V2Modal>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { adminApi, AdminApiError } from '@/apis/admin'
import type { AdminRoomMember, AdminTime } from '@/apis/admin'
import V2Modal from '@/v2/components/base/V2Modal.vue'
import V2Avatar from '@/v2/components/base/V2Avatar.vue'
import { v2Confirm, v2Toast } from '@/v2/composables/useV2Feedback'

const props = withDefaults(
  defineProps<{
    open: boolean
    room: { id: number; name?: string } | null
    currentUserId?: number
  }>(),
  {
    currentUserId: 0
  }
)

const emit = defineEmits<{
  'update:open': [value: boolean]
  changed: [roomId: number]
}>()

const members = ref<AdminRoomMember[]>([])
const loading = ref(false)
const loadError = ref('')
const removingId = ref<number | null>(null)
let loadSeq = 0

const close = () => emit('update:open', false)

function memberDisplayName(member: AdminRoomMember) {
  return member.nick_name?.trim() || `用户 ${member.user_id}`
}

function formatTime(value: AdminTime) {
  if (value === null || value === undefined || value === '' || value === 0 || value === '0') return '未知'
  const numeric = typeof value === 'number' || /^\d+$/.test(value)
  const date = new Date(
    numeric
      ? Number(value) < 1e12
        ? Number(value) * 1000
        : Number(value)
      : String(value).replace(' ', 'T')
  )
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('zh-CN', { hour12: false })
}

function errorText(error: unknown) {
  if (error instanceof AdminApiError && error.forbidden) return '当前账号没有成员管理权限'
  return error instanceof Error ? error.message : '读取房间成员失败，请稍后重试'
}

async function loadMembers() {
  const roomId = Number(props.room?.id)
  if (!props.open || !roomId) return
  const seq = ++loadSeq
  loading.value = true
  loadError.value = ''

  try {
    const result = await adminApi.room(roomId)
    if (seq !== loadSeq || !props.open || Number(props.room?.id) !== roomId) return
    if (!result || !Array.isArray(result.members)) {
      throw new Error('房间成员数据格式异常，请稍后重试')
    }
    members.value = result.members
  } catch (error) {
    if (seq !== loadSeq || !props.open || Number(props.room?.id) !== roomId) return
    loadError.value = errorText(error)
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

async function removeMember(member: AdminRoomMember) {
  const roomId = Number(props.room?.id)
  if (!roomId || removingId.value !== null) return
  const name = memberDisplayName(member)
  const isCurrentUser = member.user_id === Number(props.currentUserId)
  const ok = await v2Confirm({
    title: '移除房间成员？',
    content: isCurrentUser
      ? `将把「${name}」（ID ${member.user_id}）从当前房间移除。这是你当前使用的账号，确认后会立即退出房间；房间和历史消息不会被删除。`
      : `将把「${name}」（ID ${member.user_id}）从当前房间移除。在线成员会立即退出；房间和历史消息不会被删除。`,
    okText: '确认移除',
    cancelText: '取消',
    danger: true
  })
  if (!ok || !props.open || Number(props.room?.id) !== roomId || removingId.value !== null) return

  removingId.value = member.user_id
  try {
    const result = await adminApi.removeRoomMember(roomId, member.user_id)
    if ((Number(result?.affected) || 0) < 1) throw new Error('移除未生效，请刷新后重试')
    if (props.room?.id === roomId) {
      members.value = members.value.filter(row => row.user_id !== member.user_id)
      emit('changed', roomId)
    }
    v2Toast.success(`已将「${name}」移出房间`)
  } catch (error) {
    v2Toast.error(error instanceof Error ? error.message : '移除成员失败')
  } finally {
    removingId.value = null
    if (props.open && Number(props.room?.id) === roomId) void loadMembers()
  }
}

watch(
  () => [props.open, props.room?.id] as const,
  ([open]) => {
    ++loadSeq
    loadError.value = ''
    loading.value = false
    if (open && props.room) {
      members.value = []
      void loadMembers()
    } else {
      members.value = []
    }
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  ++loadSeq
})
</script>

<style scoped lang="scss">
.v2-member-manager {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
}

.v2-member-manager__hint {
  margin: 0;
  padding: 9px 11px;
  border-radius: 10px;
  background: var(--v2-accent-soft);
  color: var(--v2-ink-2);
  font-size: 12px;
  line-height: 1.55;
}

.v2-member-manager__error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 11px;
  border-radius: 10px;
  background: var(--v2-danger-soft);
  color: var(--v2-danger);
  font-size: 12px;
}

.v2-member-manager__link {
  border: 0;
  padding: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

.v2-member-manager__state {
  min-height: 148px;
  display: grid;
  place-items: center;
  border-radius: 12px;
  background: var(--v2-bg-canvas);
  border: 1px solid var(--v2-line);
  color: var(--v2-ink-3);
  font-size: 12.5px;
}

.v2-member-manager__list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: min(52dvh, 440px);
  overflow-y: auto;
}

.v2-member-manager__item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px;
  border-radius: 12px;
  background: var(--v2-bg-canvas);
  border: 1px solid var(--v2-line);
}

.v2-member-manager__who {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 3px;

  strong {
    overflow: hidden;
    color: var(--v2-ink-1);
    font-size: 13px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  span {
    color: var(--v2-ink-3);
    font-size: 11px;
    line-height: 1.35;
  }
}

.v2-member-manager__remove {
  flex-shrink: 0;
  height: 30px;
  padding: 0 10px;
  color: var(--v2-danger);
  font-size: 11.5px;

  &:hover:not(:disabled) {
    background: var(--v2-danger-soft);
  }
}

@media (max-width: 480px) {
  .v2-member-manager__item {
    gap: 8px;
    padding: 9px;
  }

  .v2-member-manager__who span {
    font-size: 10.5px;
  }
}
</style>
