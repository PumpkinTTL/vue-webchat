<template>
  <V2Modal
    :open="open"
    :title="`消息管理${room?.name ? ` · ${room.name}` : ''}`"
    width="720px"
    @close="close"
  >
    <div class="v2-mm">
      <div class="v2-mm-summary">
        <template v-for="item in summaryItems" :key="item.key">
          <span class="v2-mm-summary__item">
            <i :class="`is-${item.key}`" />
            {{ item.label }}
            <b class="tabular">{{ item.count }}</b>
          </span>
        </template>
      </div>

      <p class="v2-mm-hint">
        恢复按来源区分：软清空可全部恢复；主动焚毁、撤回等记录不会被连带恢复，明确勾选后才会处理。
      </p>

      <div class="v2-mm-tabs" role="tablist" aria-label="消息分类">
        <button
          v-for="tab in tabs"
          :key="tab.key"
          type="button"
          role="tab"
          class="v2-mm-tab"
          :class="{ 'is-active': activeTab === tab.key }"
          :aria-selected="activeTab === tab.key"
          :disabled="busy"
          @click="switchTab(tab.key)"
        >
          <span>{{ tab.label }}</span>
          <em class="tabular">{{ tab.count }}</em>
        </button>
      </div>

      <div class="v2-mm-toolbar">
        <label class="v2-mm-check">
          <input
            type="checkbox"
            :checked="allPageSelected"
            :indeterminate="pageIndeterminate"
            :disabled="busy || loading || !messages.length"
            aria-label="选择当前页全部消息"
            @change="togglePageSelection"
          />
          <span>本页全选</span>
        </label>
        <span v-if="selectedIds.length" class="v2-mm-selected tabular">
          已选 {{ selectedIds.length }} 条
        </span>

        <div class="v2-mm-actions">
          <template v-if="activeTab === 'active'">
            <button
              type="button"
              class="v2-mm-action"
              :disabled="busy || !selectedIds.length"
              @click="deleteSelected"
            >
              软删除选中
            </button>
            <button
              type="button"
              class="v2-mm-action is-danger"
              :disabled="busy || stats.active === 0"
              @click="softClearAll"
            >
              软清空正常消息
            </button>
          </template>

          <template v-else>
            <button
              v-if="activeTab === 'soft_clear'"
              type="button"
              class="v2-mm-action is-primary"
              :disabled="busy || stats.soft_clear === 0"
              @click="restoreAllSoftClear"
            >
              恢复全部软清空
            </button>
            <button
              type="button"
              class="v2-mm-action"
              :disabled="busy || !selectedIds.length"
              @click="restoreSelected"
            >
              恢复选中
            </button>
            <button
              type="button"
              class="v2-mm-action is-danger"
              :disabled="busy || !selectedIds.length"
              @click="purgeSelected"
            >
              永久清理选中
            </button>
          </template>
        </div>
      </div>

      <div class="v2-mm-list">
        <div v-if="loading && !messages.length" class="v2-mm-state">
          正在读取消息记录…
        </div>
        <div v-else-if="loadError" class="v2-mm-state is-error">
          <p>{{ loadError }}</p>
          <button type="button" class="v2-mm-retry" @click="loadMessages()">重新加载</button>
        </div>
        <div v-else-if="!messages.length" class="v2-mm-state">
          {{ emptyText }}
        </div>

        <template v-else>
          <label
            v-for="row in messages"
            :key="row.id"
            class="v2-mm-item"
            :class="{ 'is-selected': selectedIds.includes(row.id) }"
          >
            <input
              v-model="selectedIds"
              type="checkbox"
              :value="row.id"
              :disabled="busy"
              :aria-label="`选择消息 ${row.id}`"
            />
            <span class="v2-mm-item__body">
              <span class="v2-mm-item__top">
                <span class="v2-mm-type">{{ messageTypeLabel(row.message_type) }}</span>
                <span class="v2-mm-sender">
                  {{ row.nick_name || '未知用户' }}
                  <i class="tabular">#{{ row.user_id }}</i>
                </span>
                <time class="tabular">{{ formatTime(row.create_time) }}</time>
              </span>
              <span class="v2-mm-content">{{ messagePreview(row) }}</span>
              <span v-if="isDeleted(row)" class="v2-mm-item__meta">
                <span class="v2-mm-source" :class="`is-${row.delete_source || 'legacy'}`">
                  {{ deleteSourceLabel(row.delete_source) }}
                </span>
                <span>删除人：{{ deleterLabel(row) }}</span>
                <span class="tabular">删除于 {{ formatTime(row.delete_time) }}</span>
                <span class="tabular">消息 ID {{ row.id }}</span>
              </span>
            </span>
          </label>
        </template>
      </div>

      <div v-if="!loadError && total > 0" class="v2-mm-pager">
        <span class="tabular">共 {{ total }} 条 · 第 {{ page }} / {{ lastPage }} 页</span>
        <div>
          <button
            type="button"
            class="v2-mm-page-btn"
            :disabled="busy || loading || page <= 1"
            @click="changePage(-1)"
          >
            上一页
          </button>
          <button
            type="button"
            class="v2-mm-page-btn"
            :disabled="busy || loading || page >= lastPage"
            @click="changePage(1)"
          >
            下一页
          </button>
        </div>
      </div>
    </div>

    <template #footer>
      <span class="v2-mm-foot-note">
        {{ activeTab === 'active' ? '软删除后可恢复' : '恢复或清理仅作用于所选记录' }}
      </span>
      <button type="button" class="v2-btn v2-btn--ghost" :disabled="busy" @click="close">
        关闭
      </button>
    </template>
  </V2Modal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import V2Modal from '@/v2/components/base/V2Modal.vue'
import {
  adminApi,
  AdminApiError,
  type AdminMessage,
  type MessageAction,
  type MessageQuery
} from '@/apis/admin'
import {
  clearRoomMessages,
  getDeletedMessagesCount,
  restoreRoomMessages
} from '@/apis/room'
import type {
  DeletedMessageStats,
  MessageManagerChange,
  MessageManagerOperation
} from '@/types/messageDeletion'
import { v2Confirm, v2Toast } from '@/v2/composables/useV2Feedback'

interface RoomSummary {
  id: number
  name?: string
}

type ManagerTab = 'active' | 'soft_clear' | 'burn' | 'other'

const props = defineProps<{
  open: boolean
  room: RoomSummary | null
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  changed: [change: MessageManagerChange]
}>()

const PAGE_SIZE = 20

const emptyStats = (): DeletedMessageStats => ({
  count: 0,
  active: 0,
  soft_clear: 0,
  burn: 0,
  recall: 0,
  admin_delete: 0,
  legacy: 0,
  other_deleted: 0
})

const activeTab = ref<ManagerTab>('active')
const stats = ref<DeletedMessageStats>(emptyStats())
const messages = ref<AdminMessage[]>([])
const page = ref(1)
const total = ref(0)
const loading = ref(false)
const busy = ref(false)
const loadError = ref('')
const selectedIds = ref<number[]>([])
let loadSeq = 0

const tabs = computed(() => [
  { key: 'active' as const, label: '正常消息', count: stats.value.active },
  { key: 'soft_clear' as const, label: '软清空', count: stats.value.soft_clear },
  { key: 'burn' as const, label: '已焚毁', count: stats.value.burn },
  { key: 'other' as const, label: '其他删除', count: stats.value.other_deleted }
])

const summaryItems = computed(() => [
  { key: 'active', label: '正常', count: stats.value.active },
  { key: 'soft_clear', label: '软清空', count: stats.value.soft_clear },
  { key: 'burn', label: '已焚毁', count: stats.value.burn },
  { key: 'other', label: '其他删除', count: stats.value.other_deleted }
])

const lastPage = computed(() => Math.max(1, Math.ceil(total.value / PAGE_SIZE)))
const allPageSelected = computed(
  () => messages.value.length > 0 && messages.value.every(row => selectedIds.value.includes(row.id))
)
const pageIndeterminate = computed(
  () => selectedIds.value.length > 0 && messages.value.some(row => selectedIds.value.includes(row.id)) && !allPageSelected.value
)

const emptyText = computed(() => {
  if (activeTab.value === 'active') return '当前房间没有正常消息'
  if (activeTab.value === 'soft_clear') return '没有软清空的消息记录'
  if (activeTab.value === 'burn') return '没有主动焚毁的消息记录'
  return '没有撤回、后台删除或历史软删除记录'
})

const close = () => emit('update:open', false)

function normalizeStats(data?: Partial<DeletedMessageStats>): DeletedMessageStats {
  const next = emptyStats()
  for (const key of Object.keys(next) as (keyof DeletedMessageStats)[]) {
    next[key] = Number(data?.[key]) || 0
  }
  return next
}

function currentQuery(roomId: number): MessageQuery {
  const base = { room_id: roomId, page: page.value, page_size: PAGE_SIZE }
  if (activeTab.value === 'active') {
    return { ...base, deleted: 'active' }
  }
  if (activeTab.value === 'soft_clear') {
    return { ...base, deleted: 'deleted', delete_source: 'soft_clear' }
  }
  if (activeTab.value === 'burn') {
    return { ...base, deleted: 'deleted', delete_source: 'burn' }
  }
  return { ...base, deleted: 'deleted', delete_group: 'other' }
}

async function refreshStats() {
  const roomId = props.room?.id
  if (!roomId) return
  try {
    const result = await getDeletedMessagesCount(roomId)
    if (result.code === 0 && props.room?.id === roomId) {
      stats.value = normalizeStats(result.data)
    }
  } catch {
    // 列表请求会给出可见的错误状态，这里静默避免重复提示。
  }
}

async function loadMessages() {
  const roomId = props.room?.id
  if (!roomId) return
  const seq = ++loadSeq
  loading.value = true
  loadError.value = ''

  try {
    const result = await adminApi.messages(currentQuery(roomId))
    if (seq !== loadSeq || props.room?.id !== roomId) return
    const nextLastPage = Math.max(1, Math.ceil(result.total / PAGE_SIZE))
    if (page.value > nextLastPage) {
      page.value = nextLastPage
      loading.value = false
      await loadMessages()
      return
    }
    messages.value = result.list
    total.value = result.total
  } catch (error) {
    if (seq !== loadSeq || props.room?.id !== roomId) return
    messages.value = []
    total.value = 0
    loadError.value = error instanceof AdminApiError && error.forbidden
      ? '当前账号没有消息管理权限'
      : error instanceof Error
        ? error.message
        : '读取消息记录失败，请稍后重试'
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

async function resetAndLoad() {
  activeTab.value = 'active'
  page.value = 1
  selectedIds.value = []
  messages.value = []
  total.value = 0
  stats.value = emptyStats()
  loadError.value = ''
  await Promise.all([refreshStats(), loadMessages()])
}

function switchTab(tab: ManagerTab) {
  if (activeTab.value === tab || busy.value) return
  activeTab.value = tab
  page.value = 1
  selectedIds.value = []
  void loadMessages()
}

function changePage(delta: number) {
  const next = page.value + delta
  if (next < 1 || next > lastPage.value || busy.value) return
  page.value = next
  void loadMessages()
}

function togglePageSelection(event: Event) {
  const checked = (event.target as HTMLInputElement).checked
  const pageIds = messages.value.map(row => row.id)
  if (checked) {
    selectedIds.value = Array.from(new Set([...selectedIds.value, ...pageIds]))
  } else {
    const remove = new Set(pageIds)
    selectedIds.value = selectedIds.value.filter(id => !remove.has(id))
  }
}

async function refreshAfterChange() {
  selectedIds.value = []
  await Promise.all([refreshStats(), loadMessages()])
}

function emitChange(operation: MessageManagerOperation, ids: number[], affected: number) {
  emit('changed', { operation, ids, affected })
}

async function softClearAll() {
  const roomId = props.room?.id
  if (!roomId || busy.value || stats.value.active === 0) return
  const ok = await v2Confirm({
    title: '软清空正常消息？',
    content: `会将当前 ${stats.value.active} 条正常消息标记为“软清空”。已焚毁和撤回的消息保持原状态，之后可在“软清空”分类里恢复。`,
    okText: '确认软清空',
    cancelText: '取消',
    danger: true
  })
  if (!ok) return

  busy.value = true
  try {
    const result = await clearRoomMessages(roomId, false)
    if (result.code !== 0) {
      v2Toast.error(result.msg || '软清空失败')
      return
    }
    const affected = Number(result.data?.deleted_messages) || 0
    v2Toast.success(affected > 0 ? `已软清空 ${affected} 条正常消息` : '没有可软清空的正常消息')
    emitChange('soft_clear', [], affected)
  } catch (error) {
    v2Toast.error(error instanceof Error ? error.message : '软清空失败')
  } finally {
    busy.value = false
    await refreshAfterChange()
  }
}

async function restoreAllSoftClear() {
  const roomId = props.room?.id
  if (!roomId || busy.value || stats.value.soft_clear === 0) return
  const ok = await v2Confirm({
    title: '恢复全部软清空消息？',
    content: `将恢复 ${stats.value.soft_clear} 条“软清空”消息，不会恢复主动焚毁、撤回或其他删除来源的记录。`,
    okText: '确认恢复',
    cancelText: '取消'
  })
  if (!ok) return

  busy.value = true
  try {
    const result = await restoreRoomMessages(roomId, 'soft_clear')
    if (result.code !== 0) {
      v2Toast.error(result.msg || '恢复失败')
      return
    }
    const restored = Number(result.data?.restored_messages) || 0
    v2Toast.success(`已恢复 ${restored} 条软清空消息`)
    emitChange('restore_soft_clear', [], restored)
  } catch (error) {
    v2Toast.error(error instanceof Error ? error.message : '恢复失败')
  } finally {
    busy.value = false
    await refreshAfterChange()
  }
}

async function runAdminAction(action: MessageAction, ids: number[]) {
  let affected = 0
  const completedIds: number[] = []
  for (let index = 0; index < ids.length; index += 100) {
    const chunk = ids.slice(index, index + 100)
    try {
      const result = await adminApi.messageAction(
        chunk,
        action,
        action === 'purge' ? '永久删除' : undefined
      )
      affected += Number(result?.affected) || 0
      completedIds.push(...chunk)
    } catch (error) {
      if (completedIds.length) {
        emitChange(action, completedIds, affected)
      }
      throw error
    }
  }
  return { affected, completedIds }
}

async function deleteSelected() {
  if (busy.value || !selectedIds.value.length || activeTab.value !== 'active') return
  const ids = [...selectedIds.value]
  const ok = await v2Confirm({
    title: '软删除所选消息？',
    content: `将把所选的 ${ids.length} 条正常消息标记为软删除，之后可在“其他删除”或对应删除来源中恢复。`,
    okText: '确认软删除',
    cancelText: '取消',
    danger: true
  })
  if (!ok) return

  busy.value = true
  try {
    const { affected, completedIds } = await runAdminAction('delete', ids)
    v2Toast.success(`已软删除 ${affected} 条消息`)
    emitChange('delete', completedIds, affected)
  } catch (error) {
    v2Toast.error(error instanceof Error ? error.message : '软删除失败')
  } finally {
    busy.value = false
    await refreshAfterChange()
  }
}

async function restoreSelected() {
  if (busy.value || !selectedIds.value.length || activeTab.value === 'active') return
  const ids = [...selectedIds.value]
  const targetedBurn = activeTab.value === 'burn'
  const ok = await v2Confirm({
    title: targetedBurn ? '恢复所选已焚毁消息？' : '恢复所选消息？',
    content: targetedBurn
      ? `主动焚毁记录不会随“全部恢复”自动恢复；这里只会恢复你明确选中的 ${ids.length} 条，确认后将重新出现在聊天中。`
      : `将恢复明确选中的 ${ids.length} 条消息，其他未选中的删除记录保持不变。`,
    okText: '确认恢复',
    cancelText: '取消'
  })
  if (!ok) return

  busy.value = true
  try {
    const { affected, completedIds } = await runAdminAction('restore', ids)
    v2Toast.success(`已恢复 ${affected} 条消息`)
    emitChange('restore', completedIds, affected)
  } catch (error) {
    v2Toast.error(error instanceof Error ? error.message : '恢复失败')
  } finally {
    busy.value = false
    await refreshAfterChange()
  }
}

async function purgeSelected() {
  if (busy.value || !selectedIds.value.length || activeTab.value === 'active') return
  const ids = [...selectedIds.value]
  const ok = await v2Confirm({
    title: '永久清理所选消息？',
    content: `将永久删除所选的 ${ids.length} 条已软删除记录及其已读记录，无法恢复；正常消息不受影响。`,
    okText: '永久清理',
    cancelText: '取消',
    danger: true
  })
  if (!ok) return

  busy.value = true
  try {
    const { affected, completedIds } = await runAdminAction('purge', ids)
    v2Toast.success(`已永久清理 ${affected} 条软删除记录`)
    emitChange('purge', completedIds, affected)
  } catch (error) {
    v2Toast.error(error instanceof Error ? error.message : '永久清理失败')
  } finally {
    busy.value = false
    await refreshAfterChange()
  }
}

function isDeleted(row: AdminMessage) {
  return row.delete_time !== null && row.delete_time !== undefined && row.delete_time !== ''
}

function messageTypeLabel(value: string | number) {
  return ({
    1: '文本',
    2: '图片',
    3: '文件',
    4: '系统',
    5: '视频',
    6: '音频'
  } as Record<string, string>)[String(value)] || '消息'
}

function parseObject(value: unknown): Record<string, any> {
  if (!value) return {}
  if (typeof value === 'object') return value as Record<string, any>
  if (typeof value !== 'string') return {}
  try {
    const parsed = JSON.parse(value)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function messagePreview(row: AdminMessage) {
  const type = Number(row.message_type)
  const raw = typeof row.content === 'string' ? row.content.trim() : ''
  if (type === 1 || type === 4) {
    if (!raw) return '（空消息）'
    return raw.length > 180 ? `${raw.slice(0, 180)}…` : raw
  }

  const fileInfo = parseObject(row.file_info)
  const extra = parseObject(row.extra_data)
  const fileName = String(
    fileInfo.original_name ||
    fileInfo.file_name ||
    fileInfo.name ||
    extra.file_name ||
    ''
  ).trim()
  const typeLabel = messageTypeLabel(type)

  if (fileName) return `[${typeLabel}] ${fileName}`
  if (type === 6 && extra.audio_name) return `[音频] ${extra.audio_name}`
  if (raw && !/^(https?:\/\/|blob:|\/)/i.test(raw)) {
    return `[${typeLabel}] ${raw.length > 120 ? `${raw.slice(0, 120)}…` : raw}`
  }
  return `[${typeLabel}]`
}

function deleteSourceLabel(source: AdminMessage['delete_source']) {
  return ({
    burn: '主动焚毁',
    recall: '主动撤回',
    soft_clear: '软清空',
    admin_delete: '后台软删除',
    legacy: '历史软删除'
  } as Record<string, string>)[String(source || 'legacy')] || '已删除'
}

function deleterLabel(row: AdminMessage) {
  if (!row.deleted_by) return '历史记录，未记录操作人'
  return `${row.deleted_by_name || '未知用户'}（ID ${row.deleted_by}）`
}

function formatTime(value: AdminMessage['create_time']) {
  if (value === null || value === undefined || value === '') return '—'
  let date: Date
  if (typeof value === 'number') {
    date = new Date(value < 1e12 ? value * 1000 : value)
  } else {
    const normalized = /^\d{10}$/.test(value)
      ? Number(value) * 1000
      : /^\d{13}$/.test(value)
        ? Number(value)
        : value.replace(' ', 'T')
    date = new Date(normalized)
  }
  if (Number.isNaN(date.getTime())) return String(value)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

watch(
  () => [props.open, props.room?.id] as const,
  ([open]) => {
    if (open && props.room) {
      void resetAndLoad()
    }
  },
  { immediate: true }
)
</script>

<style scoped lang="scss">
.v2-mm {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
}

.v2-mm-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  padding: 0 2px;
  font-size: 11.5px;
  color: var(--v2-ink-3);
}

.v2-mm-hint {
  padding: 8px 10px;
  border-radius: 9px;
  background: var(--v2-accent-soft);
  color: var(--v2-ink-2);
  font-size: 11.5px;
  line-height: 1.5;
}

.v2-mm-summary__item {
  display: inline-flex;
  align-items: center;
  gap: 5px;

  i {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--v2-ink-3);
    flex-shrink: 0;

    &.is-active { background: var(--v2-sage); }
    &.is-soft_clear { background: var(--v2-ochre); }
    &.is-burn { background: var(--v2-danger); }
  }

  b {
    margin-left: 1px;
    color: var(--v2-ink-1);
    font-weight: 500;
  }
}

.v2-mm-tabs {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
  padding: 4px;
  border-radius: 12px;
  background: var(--v2-bg-pill);
}

.v2-mm-tab {
  min-width: 0;
  height: 32px;
  padding: 0 6px;
  border: none;
  border-radius: 9px;
  background: transparent;
  color: var(--v2-ink-2);
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;

  em {
    padding: 1px 5px;
    border-radius: 999px;
    background: rgba(0, 0, 0, 0.045);
    font-size: 10.5px;
    font-style: normal;
  }

  &:hover:not(:disabled) {
    color: var(--v2-ink-1);
  }

  &.is-active {
    background: var(--v2-bg-surface);
    color: var(--v2-ink-1);
    font-weight: 500;
    box-shadow: 0 1px 4px rgba(48, 39, 27, 0.06);
  }

  &:disabled {
    opacity: 0.55;
    cursor: default;
  }
}

.v2-mm-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 10px;
  min-height: 30px;
  padding: 0 2px;
}

.v2-mm-check {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--v2-ink-2);
  cursor: pointer;
  user-select: none;
}

.v2-mm-check input,
.v2-mm-item > input {
  width: 15px;
  height: 15px;
  margin: 0;
  accent-color: var(--v2-accent);
  flex-shrink: 0;
}

.v2-mm-selected {
  font-size: 11.5px;
  color: var(--v2-accent-ink);
}

.v2-mm-actions {
  margin-left: auto;
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
}

.v2-mm-action,
.v2-mm-page-btn,
.v2-mm-retry {
  height: 30px;
  padding: 0 10px;
  border: none;
  border-radius: 8px;
  background: var(--v2-bg-pill);
  color: var(--v2-ink-1);
  font-size: 11.5px;
  font-family: var(--v2-font-sans);
  cursor: pointer;
  transition: background-color 130ms ease, opacity 130ms ease;

  &:hover:not(:disabled) {
    background: var(--v2-bg-pill-hover);
  }

  &:disabled {
    opacity: 0.45;
    cursor: default;
  }

  &.is-primary {
    background: var(--v2-accent);
    color: var(--v2-ink-on-accent);

    &:hover:not(:disabled) {
      background: var(--v2-accent-hover);
    }
  }

  &.is-danger {
    background: var(--v2-danger-soft);
    color: var(--v2-danger);

    &:hover:not(:disabled) {
      background: rgba(181, 74, 67, 0.16);
    }
  }
}

.v2-mm-list {
  display: flex;
  flex-direction: column;
  min-height: 184px;
  max-height: min(52dvh, 460px);
  overflow-y: auto;
  border-radius: 12px;
  background: var(--v2-bg-canvas);
  border: 1px solid var(--v2-line);

  &::-webkit-scrollbar {
    width: 5px;
  }
  &::-webkit-scrollbar-thumb {
    background: rgba(128, 120, 108, 0.22);
    border-radius: 999px;
  }
}

.v2-mm-state {
  min-height: 184px;
  padding: 20px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  text-align: center;
  font-size: 12.5px;
  color: var(--v2-ink-3);

  &.is-error {
    color: var(--v2-danger);
  }
}

.v2-mm-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 11px 12px;
  cursor: pointer;
  transition: background-color 130ms ease;
  position: relative;

  & + .v2-mm-item::before {
    content: '';
    position: absolute;
    top: 0;
    left: 37px;
    right: 12px;
    height: 1px;
    background: var(--v2-line);
    transform: scaleY(0.5);
    transform-origin: top;
  }

  &:hover {
    background: var(--v2-bg-hover);
  }

  &.is-selected {
    background: var(--v2-accent-soft);
  }

  > input {
    margin-top: 2px;
  }
}

.v2-mm-item__body {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.v2-mm-item__top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 8px;
  font-size: 11.5px;
}

.v2-mm-type {
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--v2-bg-pill);
  color: var(--v2-ink-2);
  font-size: 10.5px;
  flex-shrink: 0;
}

.v2-mm-sender {
  color: var(--v2-ink-2);
  font-weight: 500;

  i {
    margin-left: 3px;
    color: var(--v2-ink-3);
    font-style: normal;
    font-weight: 400;
  }
}

.v2-mm-item__top time {
  margin-left: auto;
  color: var(--v2-ink-3);
  white-space: nowrap;
}

.v2-mm-content {
  color: var(--v2-ink-1);
  font-size: 12.5px;
  line-height: 1.45;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.v2-mm-item__meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 9px;
  font-size: 10.5px;
  color: var(--v2-ink-3);
}

.v2-mm-source {
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--v2-danger-soft);
  color: var(--v2-danger);

  &.is-soft_clear {
    background: var(--v2-ochre-soft);
    color: var(--v2-ochre);
  }

  &.is-recall,
  &.is-admin_delete,
  &.is-legacy {
    background: var(--v2-bg-pill);
    color: var(--v2-ink-2);
  }
}

.v2-mm-pager {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 11.5px;
  color: var(--v2-ink-3);

  > div {
    display: flex;
    gap: 5px;
  }
}

.v2-mm-foot-note {
  margin-right: auto;
  font-size: 11.5px;
  color: var(--v2-ink-3);
}

@media (max-width: 768px) {
  .v2-mm-tabs {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .v2-mm-tab {
    height: 34px;
  }

  .v2-mm-actions {
    width: 100%;
    margin-left: 0;
    justify-content: flex-start;
  }

  .v2-mm-action {
    height: 32px;
  }

  .v2-mm-list {
    max-height: 44dvh;
  }

  .v2-mm-pager {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>
