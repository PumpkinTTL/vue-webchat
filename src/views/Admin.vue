<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import type { Ref } from 'vue'
import { useDarkMode } from '@/composables/useDarkMode'
import { adminApi, AdminApiError } from '@/apis/admin'
import type {
  AdminSession, AdminOverview, AdminPage, AdminMessage, AdminUser, AdminToken,
  AdminRoom, AdminRoomDetail, AdminEvent, AdminMutationResult, MessageAction, MessageDeleteSource, MessageQuery, TokenKind, TokenQuery,
  AdminBackupSettings, AdminBackupJob,
} from '@/apis/admin'

type Tab = 'overview' | 'messages' | 'users' | 'rooms' | 'tokens' | 'events' | 'backups'
interface Confirmation {
  title: string; description: string; note?: string; detail?: string
  danger?: boolean; required?: string; twoStep?: boolean; keepDetail?: boolean
  run: () => Promise<AdminMutationResult>
}
const { isDarkMode, toggle: toggleTheme } = useDarkMode()
const tabs: { key: Tab; label: string }[] = [
  { key: 'overview', label: '概览' }, { key: 'messages', label: '消息' }, { key: 'users', label: '用户' },
  { key: 'rooms', label: '房间' }, { key: 'tokens', label: 'Token' }, { key: 'events', label: '操作记录' },
  { key: 'backups', label: '数据库备份' },
]
const metrics: [keyof AdminOverview, string][] = [
  ['users', '用户'], ['rooms', '房间'], ['messages', '消息'], ['deleted_messages', '已删除消息'],
  ['active_tokens', '有效访问令牌'], ['active_refresh_tokens', '有效刷新令牌'],
]
const countLabels: [keyof AdminRoomDetail['counts'], string][] = [
  ['messages', '消息'], ['reads', '已读记录'], ['members', '成员'], ['intimacy', '亲密度'],
  ['sessions', 'K 歌会话'], ['recordings', 'K 歌录音记录'],
]
const tokenNotice = '撤销后 HTTP 立即失效，WebSocket 最长 5 秒失效。撤销刷新令牌会停止续签，并撤销已关联的访问令牌。'
const session = ref<AdminSession | null>(null)
const auth = ref<'checking' | 'allowed' | 'denied' | 'error'>('checking')
const authError = ref('')
const tab = ref<Tab>('overview')
const overview = ref<AdminOverview | null>(null)
const messages = ref<AdminMessage[]>([])
const users = ref<AdminUser[]>([])
const rooms = ref<AdminRoom[]>([])
const tokens = ref<AdminToken[]>([])
const events = ref<AdminEvent[]>([])
const backups = ref<AdminBackupJob[]>([])
const backupSettings = ref<AdminBackupSettings | null>(null)
const backupForm = reactive({ enabled: false, interval_minutes: 1440, retention_count: 14 })
const page = ref(1), pageSize = ref(20), total = ref(0)
const loading = ref(false), busy = ref(false), loadError = ref(''), backupError = ref(''), notice = ref('')
const selected = ref<number[]>([])
const defaults = () => ({
  keyword: '', room_id: '', user_id: '', deleted_by: '', id: '', type: '', from: '', to: '',
  deleted: 'active' as MessageQuery['deleted'], deleteSource: 'all' as 'all' | MessageDeleteSource,
  kind: 'access' as TokenKind, state: 'all' as TokenQuery['state'],
})
const filters = reactive(defaults())
const lastPage = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)))
const selectedRows = computed(() => messages.value.filter(row => selected.value.includes(row.id)))
const allSelected = computed(() => messages.value.length > 0 && selectedRows.value.length === messages.value.length)
const canDelete = computed(() => selectedRows.value.some(row => !isDeleted(row)))
const canRestore = computed(() => selectedRows.value.some(isDeleted))
const detailMode = ref<'message' | 'room' | 'user' | 'event' | null>(null)
const detailMessage = ref<AdminMessage | null>(null), detailUser = ref<AdminUser | null>(null)
const detailRoom = ref<AdminRoomDetail | null>(null), detailEvent = ref<AdminEvent | null>(null)
const detailRoomId = ref(0), detailLoading = ref(false), detailError = ref('')
const roomEdit = reactive({ name: '', description: '', lock: false })
const confirmation = shallowRef<Confirmation | null>(null)
const confirmStep = ref(1), confirmInput = ref(''), actionError = ref('')
const confirmReady = computed(() => !confirmation.value?.required ||
  (confirmation.value.twoStep && confirmStep.value === 1) || confirmInput.value === confirmation.value.required)
const detailTitle = computed(() => ({ message: '消息详情', room: `房间详情 · ${detailRoomId.value}`, user: '用户详情', event: '操作记录详情' })[detailMode.value || 'message'])
let listSeq = 0, sessionSeq = 0, detailSeq = 0, alive = true

function errorText(error: unknown) { return error instanceof Error ? error.message : '请求失败，请稍后重试' }
function text(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2)
}
function time(value: string | number | null) {
  if (!value || value === '0') return '—'
  const numeric = typeof value === 'number' || /^\d+$/.test(value)
  const n = numeric ? Number(value) : 0
  const date = new Date(numeric ? (n < 1e12 ? n * 1000 : n) : value)
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('zh-CN', { hour12: false })
}
function isDeleted(row: AdminMessage) { return !!row.delete_time && row.delete_time !== '0' }
function deleteSourceLabel(row: AdminMessage) {
  if (!isDeleted(row)) return '正常消息'
  return ({
    burn: '已焚毁',
    recall: '已撤回',
    soft_clear: '已软清空',
    admin_delete: '后台软删除',
    legacy: '历史软删除',
  } as Record<string, string>)[String(row.delete_source || 'legacy')] || '已删除'
}
function deleterLabel(row: AdminMessage) {
  if (!isDeleted(row)) return '—'
  if (!row.deleted_by) return '历史记录，未记录操作人'
  return `${row.deleted_by_name || '未知用户'}（ID ${row.deleted_by}）`
}
function tokenState(value: string | number) {
  return ({ active: '有效', inactive: '失效', expired: '已到期', revoked: '已撤销', 1: '有效', 0: '失效' } as Record<string, string>)[String(value)] ?? String(value)
}
function backupStatus(value: string) {
  return ({ pending: '等待调度', running: '执行中', success: '成功并已校验', failed: '失败' } as Record<string, string>)[value] ?? value
}
function backupTrigger(value: string) {
  return ({ manual: '管理员手动', scheduled: '定时任务' } as Record<string, string>)[value] ?? value
}
function formatBytes(value: number | null) {
  if (value === null || value === undefined) return '—'
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / 1024 / 1024).toFixed(2)} MB`
}
function messageType(value: string | number) {
  return ({ 1: '文本', 2: '图片', 3: '文件', 4: '系统', 5: '视频', 6: '音频' } as Record<string, string>)[String(value)] ?? '未知'
}
function roomType(value: string | number) {
  return ({ chat: '聊天房', karaoke: 'K 歌房' } as Record<string, string>)[String(value)] ?? String(value)
}
function roomStatus(value: string | number) {
  return ({ 1: '正常', 0: '禁用' } as Record<string, string>)[String(value)] ?? String(value)
}
function optionalId(value: string) {
  if (!value.trim()) return undefined
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error('ID 必须是完整的正整数')
  return Number(value)
}
function clearData() {
  overview.value = null; messages.value = []; users.value = []; rooms.value = []; tokens.value = []; events.value = []
  backups.value = []; backupSettings.value = null
  selected.value = []; total.value = 0
}
function handleDenied(error: unknown) {
  if (!(error instanceof AdminApiError) || !error.forbidden) return false
  auth.value = 'denied'; session.value = null; loading.value = false; notice.value = ''; backupError.value = ''
  detailMode.value = null; confirmation.value = null; ++listSeq; ++detailSeq; clearData()
  return true
}
async function checkSession() {
  const seq = ++sessionSeq
  auth.value = 'checking'; authError.value = ''; clearData()
  try {
    const result = await adminApi.session()
    if (!alive || seq !== sessionSeq) return
    session.value = result; auth.value = 'allowed'
    await loadData()
  } catch (error) {
    if (!alive || seq !== sessionSeq || handleDenied(error)) return
    auth.value = 'error'; authError.value = errorText(error)
  }
}
function acceptPage<T>(result: AdminPage<T>, target: Ref<T[]>, seq: number) {
  if (!alive || seq !== listSeq) return
  target.value = result.list; total.value = result.total
  const last = Math.max(1, Math.ceil(result.total / pageSize.value))
  if (page.value > last) page.value = last
}
async function loadData() {
  if (auth.value !== 'allowed') return
  const seq = ++listSeq
  loading.value = true; loadError.value = ''; backupError.value = ''; clearData()
  const query = { page: page.value, page_size: pageSize.value }
  try {
    switch (tab.value) {
      case 'overview': {
        const result = await adminApi.overview()
        if (alive && seq === listSeq) overview.value = result
        break
      }
      case 'messages':
        if (filters.from && filters.to && filters.from > filters.to) throw new Error('开始日期不能晚于结束日期')
        acceptPage(await adminApi.messages({ ...query, keyword: filters.keyword || undefined,
          room_id: optionalId(filters.room_id), user_id: optionalId(filters.user_id),
          deleted_by: optionalId(filters.deleted_by), type: filters.type ? Number(filters.type) : undefined,
          deleted: filters.deleted, delete_source: filters.deleteSource === 'all' ? undefined : filters.deleteSource,
          from: filters.from || undefined, to: filters.to || undefined }), messages, seq)
        break
      case 'users':
        acceptPage(await adminApi.users({ ...query, keyword: filters.keyword || undefined, id: optionalId(filters.id) }), users, seq)
        break
      case 'rooms':
        acceptPage(await adminApi.rooms({ ...query, keyword: filters.keyword || undefined }), rooms, seq)
        break
      case 'tokens':
        acceptPage(await adminApi.tokens({ ...query, kind: filters.kind, user_id: optionalId(filters.user_id), state: filters.state }), tokens, seq)
        break
      case 'events': acceptPage(await adminApi.events(query), events, seq); break
      case 'backups': {
        const result = await adminApi.backups(query)
        if (!alive || seq !== listSeq) break
        backups.value = result.list; total.value = result.total; backupSettings.value = result.settings
        Object.assign(backupForm, {
          enabled: result.settings.enabled,
          interval_minutes: result.settings.interval_minutes,
          retention_count: result.settings.retention_count,
        })
        const last = Math.max(1, Math.ceil(result.total / pageSize.value))
        if (page.value > last) page.value = last
        break
      }
    }
  } catch (error) {
    if (alive && seq === listSeq && !handleDenied(error)) loadError.value = errorText(error)
  } finally {
    if (alive && seq === listSeq) loading.value = false
  }
}
function resetFilters() { Object.assign(filters, defaults()); page.value = 1 }
function selectPage() { selected.value = allSelected.value ? [] : messages.value.map(row => row.id) }
function closeDetail() { if (!busy.value) { detailMode.value = null; ++detailSeq } }
async function openRoom(id: number) {
  const seq = ++detailSeq
  detailMode.value = 'room'; detailRoomId.value = id; detailRoom.value = null
  detailLoading.value = true; detailError.value = ''
  try {
    const result = await adminApi.room(id)
    if (!alive || seq !== detailSeq) return
    detailRoom.value = result
    Object.assign(roomEdit, { name: result.name, description: result.description || '', lock: !!result.lock })
  } catch (error) {
    if (alive && seq === detailSeq && !handleDenied(error)) detailError.value = errorText(error)
  } finally { if (alive && seq === detailSeq) detailLoading.value = false }
}
function ask(config: Confirmation) {
  if (busy.value || auth.value !== 'allowed') return
  confirmation.value = config; confirmInput.value = ''; confirmStep.value = 1; actionError.value = ''
}
function cancelConfirm() { if (!busy.value) confirmation.value = null }
async function performAction() {
  const config = confirmation.value
  if (!config || busy.value || !confirmReady.value || auth.value !== 'allowed') return
  if (config.twoStep && confirmStep.value === 1) { confirmStep.value = 2; return }
  busy.value = true; actionError.value = ''
  try {
    const result = await config.run()
    if (!alive) return
    confirmation.value = null
    if (!config.keepDetail) { detailMode.value = null; ++detailSeq }
    notice.value = result?.affected === undefined ? '操作已完成' : `操作已完成，影响 ${result.affected} 条记录`
    await loadData()
  } catch (error) {
    if (alive && !handleDenied(error)) actionError.value = errorText(error)
  } finally { if (alive) busy.value = false }
}
function actOnMessages(action: MessageAction) {
  if (action === 'purge' && filters.deleted !== 'deleted') return
  const ids = selectedRows.value.filter(row => action === 'delete' ? !isDeleted(row) : isDeleted(row)).map(row => row.id)
  if (!ids.length || ids.length > 100) return
  const label = { delete: '软删除', restore: '恢复', purge: '永久清理已软删除消息' }[action]
  ask({ title: `${label} ${ids.length} 条消息`, danger: action !== 'restore',
    description: `仅处理本次勾选的${ids.length}条${action === 'delete' ? '正常' : '已删除'}消息，不包含其他页。`,
    detail: `消息 ID：${ids.join('、')}`,
    note: action === 'purge' ? '仅永久删除所选的已软删除消息及对应已读记录，无法恢复；不会删除存储文件。' :
      action === 'delete' ? '消息移入回收站并记录当前管理员为删除人，可在回收站恢复；不会删除存储文件。' : '恢复后会清除删除人、删除来源和删除时间，消息重新出现在聊天中。',
    twoStep: action === 'purge', required: action === 'purge' ? '永久删除' : undefined,
    run: () => adminApi.messageAction(ids, action, action === 'purge' ? '永久删除' : undefined),
  })
}
function changeUserStatus(user: AdminUser) {
  const status = user.status === 1 ? 0 : 1
  ask({ title: `${status ? '启用' : '禁用'}用户`, danger: status === 0,
    description: `将用户「${user.nick_name}」（ID ${user.id}）状态改为${status ? '启用' : '禁用'}。`,
    note: user.id === session.value?.id ? '这是当前管理员账号，修改状态可能影响你自己的访问。' : '仅修改此账号状态，不删除用户记录。',
    run: () => adminApi.userStatus(user.id, status) })
}
function revokeUser(user: AdminUser) {
  if (user.id === session.value?.id) return
  ask({ title: '撤销用户全部令牌', danger: true,
    description: `撤销「${user.nick_name}」（ID ${user.id}）的全部访问令牌和刷新令牌，影响该用户所有设备。`, note: tokenNotice,
    run: () => {
      if (user.id === session.value?.id) throw new Error('不能整批撤销当前管理员自己的令牌')
      return adminApi.revokeUser(user.id)
    } })
}
function revokeToken(token: AdminToken) {
  const kind = filters.kind
  ask({ title: '撤销单个令牌', danger: true,
    description: `撤销用户 ${token.nick_name}（ID ${token.user_id}）的${kind === 'access' ? '访问' : '刷新'}令牌「${token.label}」。`,
    note: `${token.current ? '这是当前会话令牌，撤销后管理访问也可能立即失效。' : ''}${tokenNotice}`,
    run: () => adminApi.revokeToken(kind, token.ref) })
}
function cleanupTokens() {
  const kind = filters.kind
  ask({ title: '清理已到期令牌', danger: true,
    description: `清理所有用户的已到期${kind === 'access' ? '访问' : '刷新'}令牌记录，不受当前用户或状态筛选限制。`,
    note: '仅删除已到期记录，未到期记录（包括已撤销记录）不会删除。', run: () => adminApi.cleanupTokens(kind) })
}
function saveRoom() {
  const room = detailRoom.value
  if (!room || !roomEdit.name.trim()) return
  const data = { name: roomEdit.name.trim(), description: roomEdit.description, lock: (roomEdit.lock ? 1 : 0) as 0 | 1 }
  ask({ title: '保存房间设置', description: `更新房间「${room.name}」（ID ${room.id}）。`,
    detail: text({ 名称: data.name, 简介: data.description, 锁定: data.lock ? '是' : '否' }),
    run: () => adminApi.updateRoom(room.id, data) })
}
function removeRoomMember(member: AdminRoomDetail['members'][number]) {
  const room = detailRoom.value
  if (!room) return
  ask({
    title: '移除房间成员',
    danger: true,
    description: `将「${member.nick_name}」（ID ${member.user_id}）从房间「${room.name}」（ID ${room.id}）移除。`,
    detail: text({ 房间: `${room.name}（${room.id}）`, 成员: `${member.nick_name}（${member.user_id}）`, 状态: member.status === 1 ? '在房' : '已离开' }),
    note: `${member.user_id === room.owner_id ? '该成员是房主，移除成员关系后房间及房主记录仍会保留。' : '仅删除成员关系，不删除房间、消息、已读记录等历史数据。'}${member.user_id === session.value?.id ? '这是你当前的账号，移除后将立即退出该房间。' : ''}`,
    keepDetail: true,
    run: async () => {
      const result = await adminApi.removeRoomMember(room.id, member.user_id)
      if (detailRoom.value?.id === room.id) {
        const affected = Math.max(0, Number(result?.affected) || 0)
        detailRoom.value.members = detailRoom.value.members.filter(row => row.user_id !== member.user_id)
        detailRoom.value.member_count = Math.max(0, detailRoom.value.member_count - (member.status === 1 ? affected : 0))
        detailRoom.value.counts.members = Math.max(0, detailRoom.value.counts.members - affected)
      }
      return result
    },
  })
}
function deleteRoom() {
  const room = detailRoom.value
  if (!room) return
  ask({ title: '永久删除房间', danger: true, required: String(room.id),
    description: `将删除房间「${room.name}」（ID ${room.id}），房主：${room.owner_name}（ID ${room.owner_id}）。`,
    detail: countLabels.map(([key, label]) => `${label}：${room.counts[key]}`).join('\n'),
    note: '连带删除该房间的消息、已读、成员、亲密度、K 歌会话及录音记录，无法恢复。不删除用户、全局曲库与收藏，也不删除物理文件。数量为本次加载时的快照。',
    run: () => adminApi.deleteRoom(room.id, room.id) })
}
function saveBackupSettings() {
  const data = {
    enabled: backupForm.enabled,
    interval_minutes: Number(backupForm.interval_minutes),
    retention_count: Number(backupForm.retention_count),
  }
  if (!Number.isInteger(data.interval_minutes) || data.interval_minutes < 15 || data.interval_minutes > 43200) {
    notice.value = ''; backupError.value = '备份周期必须是 15–43200 分钟的整数'; return
  }
  if (!Number.isInteger(data.retention_count) || data.retention_count < 1 || data.retention_count > 365) {
    notice.value = ''; backupError.value = '保留数量必须是 1–365 的整数'; return
  }
  backupError.value = ''
  ask({
    title: '保存数据库备份设置',
    description: `${data.enabled ? '启用' : '停用'}定时备份，每 ${data.interval_minutes} 分钟触发一次，保留最近 ${data.retention_count} 份为可恢复备份。`,
    note: '备份先 gzip 压缩，再使用独立密钥加密后上传图床；服务器不保存明文数据库备份或备份密钥。超出保留数的记录只标记归档，不自动删除远端密文。',
    run: async () => { await adminApi.saveBackupSettings(data); return null },
  })
}
function runBackupNow() {
  ask({
    title: '立即创建加密备份',
    description: '创建一份完整数据库备份任务：一致性导出、gzip 压缩、libsodium 加密、上传图床并回下载校验。',
    note: '任务会进入后台队列，由独立 Workerman 调度进程执行，不阻塞当前聊天/通话进程；执行前必须已配置备份加密密钥。',
    run: async () => { await adminApi.runBackup(); return null },
  })
}
function verifyBackup(row: AdminBackupJob) {
  ask({
    title: '重新校验远端备份',
    description: `下载备份 #${row.id} 的密文，核对 SHA-256，再解密和解压校验数据库明文摘要。`,
    note: `${row.file_name || '备份文件'} · ${formatBytes(row.size_bytes)} · 需要当前版本对应的备份密钥可用。`,
    run: async () => { await adminApi.verifyBackup(row.id); return null },
  })
}
watch(filters, () => { page.value = 1; selected.value = []; notice.value = '' }, { flush: 'sync' })
watch(pageSize, () => { page.value = 1; selected.value = [] }, { flush: 'sync' })
watch(tab, () => { resetFilters(); closeDetail(); notice.value = ''; backupError.value = '' }, { flush: 'sync' })
watch([tab, page, pageSize, filters], () => { void loadData() }, { deep: true })
onMounted(checkSession)
onUnmounted(() => { alive = false; ++listSeq; ++sessionSeq; ++detailSeq })
</script>

<template>
  <main class="admin-page">
    <header class="admin-header">
      <div><h1>后台管理</h1><p class="muted">{{ session ? `${session.nick_name} · ID ${session.id}` : '管理员身份验证' }}</p></div>
      <div class="actions"><button class="btn" type="button" :aria-pressed="isDarkMode" @click="toggleTheme">{{ isDarkMode ? '切换浅色' : '切换深色' }}</button><RouterLink class="btn" to="/">返回聊天</RouterLink></div>
    </header>
    <section v-if="auth !== 'allowed'" class="page-state" aria-live="polite">
      <template v-if="auth === 'checking'"><h2>正在验证管理权限</h2><p class="muted">请稍候…</p></template>
      <template v-else-if="auth === 'denied'"><h2>无管理权限</h2><p class="muted">当前会话无法访问后台，请返回聊天或使用获授权的账号。</p><button class="btn" @click="checkSession">重新验证</button></template>
      <template v-else><h2>暂时无法验证权限</h2><p class="danger" role="alert">{{ authError }}</p><button class="btn" @click="checkSession">重试</button></template>
    </section>
    <template v-else>
      <nav class="admin-tabs" aria-label="管理栏目">
        <button v-for="item in tabs" :key="item.key" class="btn" :class="{ active: tab === item.key }" :aria-current="tab === item.key ? 'page' : undefined" :disabled="busy" @click="tab = item.key">{{ item.label }}</button>
      </nav>
      <section class="admin-content" :aria-label="tabs.find(item => item.key === tab)?.label">
        <div class="section-head"><h2>{{ tabs.find(item => item.key === tab)?.label }}</h2><button class="btn" :disabled="loading || busy" @click="loadData">刷新</button></div>
        <p v-if="notice" class="notice" role="status">{{ notice }}</p>
        <section v-if="tab === 'backups'" class="backup-panel" aria-label="数据库备份设置">
          <div class="backup-summary">
            <div><span class="muted">加密密钥</span><strong :class="backupSettings?.encryption_configured ? 'backup-ok' : 'danger'">{{ backupSettings?.encryption_configured ? '已配置' : '未配置（禁止创建备份）' }}</strong></div>
            <div><span class="muted">调度器</span><strong>Workerman 独立单实例</strong></div>
            <div><span class="muted">上次结果</span><strong>{{ backupSettings?.last_status ? backupStatus(backupSettings.last_status) : '尚无' }}</strong></div>
            <div><span class="muted">下次定时</span><strong>{{ time(backupSettings?.next_run_at ?? null) }}</strong></div>
          </div>
          <p v-if="backupSettings?.last_error" class="danger" role="alert">最近错误：{{ backupSettings.last_error }}</p>
          <p v-if="backupError" class="danger" role="alert">{{ backupError }}</p>
          <form class="filters" @submit.prevent="saveBackupSettings">
            <fieldset class="filters" :disabled="busy || loading || !backupSettings">
              <label class="check"><input v-model="backupForm.enabled" type="checkbox" />启用定时备份</label>
              <label class="field">周期（分钟）<input v-model.number="backupForm.interval_minutes" type="number" min="15" max="43200" step="1" required /></label>
              <label class="field">保留最近份数<input v-model.number="backupForm.retention_count" type="number" min="1" max="365" step="1" required /></label>
              <button class="btn primary" type="submit" :disabled="busy || loading || !backupSettings">保存设置</button>
              <button class="btn" type="button" :disabled="busy || loading || !backupSettings?.encryption_configured" @click="runBackupNow">立即执行一次</button>
            </fieldset>
          </form>
          <p class="hint muted">备份内容为 gzip 压缩后的数据库 SQL，再经 libsodium secretstream 加密上传图床；链接公开但只有密文。密钥只保存在受保护环境变量/文件中，不写入数据库、不返回浏览器。超过保留数的旧任务只标记为“已超出保留数”，不会自动删除远端密文。</p>
        </section>
        <form v-if="tab !== 'overview' && tab !== 'events' && tab !== 'backups'" @submit.prevent="loadData">
          <fieldset class="filters" :disabled="busy">
            <label v-if="tab !== 'tokens'" class="field keyword">关键词<input v-model="filters.keyword" type="search" placeholder="搜索关键词" /></label>
            <label v-if="tab === 'messages'" class="field">房间 ID<input v-model="filters.room_id" inputmode="numeric" placeholder="全部房间" /></label>
            <label v-if="tab === 'messages'" class="field">发送者 ID<input v-model="filters.user_id" inputmode="numeric" placeholder="全部发送者" /></label>
            <label v-if="tab === 'messages'" class="field">删除者 ID<input v-model="filters.deleted_by" inputmode="numeric" placeholder="全部删除者" /></label>
            <label v-if="tab === 'tokens'" class="field">用户 ID<input v-model="filters.user_id" inputmode="numeric" placeholder="全部用户" /></label>
            <label v-if="tab === 'users'" class="field">用户 ID<input v-model="filters.id" inputmode="numeric" placeholder="全部用户" /></label>
            <template v-if="tab === 'messages'">
              <label class="field">消息类型<select v-model="filters.type"><option value="">全部类型</option><option v-for="n in 6" :key="n" :value="String(n)">{{ messageType(n) }}</option></select></label>
              <label class="field">消息状态<select v-model="filters.deleted"><option value="active">正常消息</option><option value="deleted">回收站</option><option value="all">全部消息</option></select></label>
              <label class="field">删除来源
                <select v-model="filters.deleteSource">
                  <option value="all">全部来源</option>
                  <option value="burn">用户焚毁</option>
                  <option value="recall">用户撤回</option>
                  <option value="soft_clear">房间软清空</option>
                  <option value="admin_delete">后台软删除</option>
                  <option value="legacy">历史软删除</option>
                </select>
              </label>
              <label class="field">开始日期<input v-model="filters.from" type="date" :max="filters.to || undefined" /></label>
              <label class="field">结束日期<input v-model="filters.to" type="date" :min="filters.from || undefined" /></label>
            </template>
            <template v-if="tab === 'tokens'">
              <label class="field">令牌类型<select v-model="filters.kind"><option value="access">访问令牌</option><option value="refresh">刷新令牌</option></select></label>
              <label class="field">有效状态<select v-model="filters.state"><option value="all">全部</option><option value="active">有效</option><option value="inactive">失效</option></select></label>
            </template>
            <button class="btn" type="button" @click="resetFilters">重置筛选</button>
          </fieldset>
        </form>
        <div v-if="tab === 'messages'" class="bulk-bar">
          <span class="muted">已选 {{ selected.length }} 条 · 仅当前页</span>
          <button class="btn danger" :disabled="busy || loading || !canDelete" @click="actOnMessages('delete')">软删除</button>
          <button class="btn" :disabled="busy || loading || !canRestore" @click="actOnMessages('restore')">恢复</button>
          <button v-if="filters.deleted === 'deleted'" class="btn danger" :disabled="busy || loading || !canRestore" @click="actOnMessages('purge')">永久清理已软删除</button>
          <span class="muted">仅物理删除已软删除记录，不触碰正常消息，也不删除存储文件。</span>
        </div>
        <div v-if="tab === 'tokens'" class="bulk-bar"><p class="muted">仅展示令牌标签，不展示凭证。{{ tokenNotice }}</p><button class="btn danger" :disabled="busy || loading" @click="cleanupTokens">清理已到期记录</button></div>
        <p v-if="tab === 'users'" class="hint muted">整批撤销会同时撤销访问和刷新令牌；不可对当前管理员自己执行。{{ tokenNotice }}</p>
        <div v-if="loading" class="page-state" role="status">正在加载…</div>
        <div v-else-if="loadError" class="page-state"><p class="danger" role="alert">{{ loadError }}</p><button class="btn" @click="loadData">重试</button></div>
        <template v-else-if="tab === 'overview'">
          <div v-if="overview" class="metrics"><div v-for="[key, label] in metrics" :key="key" class="metric"><span class="muted">{{ label }}</span><strong>{{ overview[key] }}</strong></div></div>
          <p v-else class="page-state muted">暂无概览数据</p>
          <p class="hint muted">数据来自服务端实时查询。操作记录可追溯管理行为；所有写入都需明确确认。</p>
        </template>
        <div v-else-if="!total" class="page-state muted">没有符合条件的记录</div>
        <div v-else class="table-scroll" tabindex="0" role="region" aria-label="管理数据表，可水平滚动">
          <table v-if="tab === 'messages'">
            <thead><tr><th><label class="check"><input type="checkbox" :checked="allSelected" :indeterminate="selected.length > 0 && !allSelected" :disabled="busy" aria-label="选择当前页全部消息" @change="selectPage" /></label></th><th>ID / 状态 / 删除人</th><th>房间 / 发送者</th><th>类型 / 内容</th><th>时间 / 已读</th><th>操作</th></tr></thead>
            <tbody><tr v-for="row in messages" :key="row.id"><td><label class="check"><input v-model="selected" type="checkbox" :value="row.id" :disabled="busy" :aria-label="`选择消息 ${row.id}`" /></label></td>
              <td>{{ row.id }}<small :class="{ danger: isDeleted(row) }">{{ deleteSourceLabel(row) }}</small><small v-if="isDeleted(row)">{{ deleterLabel(row) }}</small></td>
              <td><span class="clip">{{ row.room_name }} · {{ row.room_id }}</span><small class="clip">{{ row.nick_name }} · {{ row.user_id }}</small></td>
              <td><small>{{ messageType(row.message_type) }}</small><span class="clip">{{ text(row.content).slice(0, 120) }}</span></td>
              <td>{{ time(row.create_time) }}<small>已读 {{ row.read_count }}<template v-if="isDeleted(row)"> · 删除于 {{ time(row.delete_time) }}</template></small></td>
              <td><button class="btn" :disabled="busy" @click="detailMessage = row; detailMode = 'message'">详情</button></td>
            </tr></tbody>
          </table>
          <table v-else-if="tab === 'users'">
            <thead><tr><th>用户 / ID</th><th>状态 / 封禁</th><th>注册时间</th><th>操作</th></tr></thead>
            <tbody><tr v-for="row in users" :key="row.id"><td><span class="clip">{{ row.nick_name }}</span><small>{{ row.id }} {{ row.id === session?.id ? '· 当前管理员' : '' }}</small></td>
              <td>{{ row.status === 1 ? '启用' : '禁用' }}<small>{{ row.is_ban ? '已封禁' : '未封禁' }}</small></td><td>{{ time(row.create_time) }}</td>
              <td><div class="actions"><button class="btn" :disabled="busy" @click="detailUser = row; detailMode = 'user'">详情</button><button class="btn" :class="{ danger: row.status === 1 }" :disabled="busy" @click="changeUserStatus(row)">{{ row.status === 1 ? '禁用' : '启用' }}</button><button class="btn danger" :disabled="busy || row.id === session?.id" :title="row.id === session?.id ? '不能整批撤销自己的令牌' : '撤销该用户全部访问和刷新令牌'" @click="revokeUser(row)">撤销全部令牌</button></div></td>
            </tr></tbody>
          </table>
          <table v-else-if="tab === 'rooms'">
            <thead><tr><th>房间 / ID</th><th>房主</th><th>属性</th><th>成员 / 消息 / 已删除</th><th>创建时间</th><th>操作</th></tr></thead>
            <tbody><tr v-for="row in rooms" :key="row.id"><td><span class="clip">{{ row.name }}</span><small>{{ row.id }}</small></td><td><span class="clip">{{ row.owner_name }}</span><small>{{ row.owner_id }}</small></td>
              <td>{{ row.private ? '私密' : '公开' }} · {{ row.lock ? '锁定' : '未锁定' }}<small>{{ roomType(row.room_type) }} · {{ roomStatus(row.status) }}</small></td>
              <td>{{ row.member_count }} / {{ row.message_count }} / {{ row.deleted_count }}</td><td>{{ time(row.create_time) }}</td><td><button class="btn" :disabled="busy" @click="openRoom(row.id)">详情 / 管理</button></td>
            </tr></tbody>
          </table>
          <table v-else-if="tab === 'tokens'">
            <thead><tr><th>令牌标签</th><th>用户 / ID</th><th>状态 / 有效状态</th><th>IP</th><th>创建 / 到期时间</th><th>操作</th></tr></thead>
            <tbody><tr v-for="row in tokens" :key="row.ref"><td><span class="clip">{{ row.label }}</span><small v-if="row.current">当前会话</small></td><td><span class="clip">{{ row.nick_name }}</span><small>{{ row.user_id }}</small></td><td>{{ tokenState(row.status) }}<small>{{ tokenState(row.effective_status) }}</small></td><td>{{ row.ip || '—' }}</td><td>{{ time(row.create_time) }}<small>{{ time(row.expire_time) }}</small></td><td><button class="btn danger" :disabled="busy" @click="revokeToken(row)">撤销</button></td></tr></tbody>
          </table>
          <table v-else-if="tab === 'events'">
            <thead><tr><th>ID / 管理员</th><th>操作</th><th>目标类型 / ID</th><th>IP</th><th>时间</th><th>详情</th></tr></thead>
            <tbody><tr v-for="row in events" :key="row.id"><td>{{ row.id }}<small>管理员 {{ row.admin_id }}</small></td><td>{{ row.action }}</td><td>{{ row.target_type }}<small>{{ row.target_id }}</small></td><td>{{ row.ip || '—' }}</td><td>{{ time(row.create_time) }}</td><td><button class="btn" :disabled="busy" @click="detailEvent = row; detailMode = 'event'">查看记录</button></td></tr></tbody>
          </table>
          <table v-else-if="tab === 'backups'">
            <thead><tr><th>ID / 状态</th><th>触发方式</th><th>文件 / 大小</th><th>校验与保留</th><th>时间</th><th>操作</th></tr></thead>
            <tbody><tr v-for="row in backups" :key="row.id">
              <td>{{ row.id }}<small :class="{ danger: row.status === 'failed' }">{{ backupStatus(row.status) }}</small><small v-if="row.error_message" class="danger">{{ row.error_message }}</small></td>
              <td>{{ backupTrigger(row.trigger_type) }}<small v-if="row.requested_by">管理员 {{ row.requested_by }}</small><small v-else>自动调度</small></td>
              <td><span class="clip">{{ row.file_name || '—' }}</span><small>{{ formatBytes(row.size_bytes) }}</small></td>
              <td><span :class="row.verified ? 'backup-ok' : 'muted'">{{ row.verified ? '三层校验通过' : '未校验' }}</span><small v-if="row.sha256" class="clip" :title="row.sha256">密文 {{ row.sha256.slice(0, 12) }}…</small><small v-if="row.status === 'success'">{{ row.retained ? '保留范围内' : '已超出保留数（远端未删）' }} · 密钥 v{{ row.key_version ?? '—' }}</small></td>
              <td>{{ time(row.create_time) }}<small v-if="row.finished_at">完成 {{ time(row.finished_at) }}</small><small v-if="row.verified_at">校验 {{ time(row.verified_at) }}</small></td>
              <td><div class="actions"><a v-if="row.object_url" class="btn" :href="row.object_url" target="_blank" rel="noopener noreferrer">打开密文</a><button v-if="row.status === 'success'" class="btn" :disabled="busy || loading" @click="verifyBackup(row)">重新校验</button></div></td>
            </tr></tbody>
          </table>
        </div>
        <footer v-if="tab !== 'overview'" class="pagination" aria-label="分页">
          <span class="muted">{{ loading ? '加载中' : loadError ? '加载失败' : `共 ${total} 条 · 第 ${page} / ${lastPage} 页` }}</span>
          <label class="page-size">每页<select v-model.number="pageSize" :disabled="busy"><option :value="20">20</option><option :value="50">50</option><option :value="100">100</option></select></label>
          <button class="btn" :disabled="busy || loading || !!loadError || page <= 1" @click="page--">上一页</button><button class="btn" :disabled="busy || loading || !!loadError || page >= lastPage" @click="page++">下一页</button>
        </footer>
      </section>
    </template>

    <a-modal :open="detailMode !== null" :title="detailTitle" :get-container="false" wrap-class-name="admin-modal" :closable="!busy" :mask-closable="false" :keyboard="!busy" transition-name="" mask-transition-name="" @cancel="closeDetail">
      <div class="admin-dialog">
        <template v-if="detailMode === 'message' && detailMessage">
          <p>消息 {{ detailMessage.id }} · {{ messageType(detailMessage.message_type) }} · {{ deleteSourceLabel(detailMessage) }}</p>
          <p class="muted">房间：{{ detailMessage.room_name }}（{{ detailMessage.room_id }}）<br />发送者：{{ detailMessage.nick_name }}（{{ detailMessage.user_id }}）</p>
          <p class="muted">创建：{{ time(detailMessage.create_time) }} · 已读：{{ detailMessage.read_count }}</p>
          <p v-if="isDeleted(detailMessage)" class="muted">删除人：{{ deleterLabel(detailMessage) }} · 删除时间：{{ time(detailMessage.delete_time) }}</p>
          <h3>内容</h3><pre>{{ text(detailMessage.content) }}</pre><h3>文件元数据</h3><pre>{{ text(detailMessage.file_info) }}</pre><h3>扩展数据</h3><pre>{{ text(detailMessage.extra_data) }}</pre>
        </template>
        <template v-else-if="detailMode === 'user' && detailUser">
          <p>{{ detailUser.nick_name }} · ID {{ detailUser.id }}</p><p class="muted">状态：{{ detailUser.status === 1 ? '启用' : '禁用' }} · {{ detailUser.is_ban ? '已封禁' : '未封禁' }} · 注册：{{ time(detailUser.create_time) }}</p>
          <h3>签名</h3><pre>{{ text(detailUser.sign) }}</pre><h3>头像地址（纯文本）</h3><pre>{{ text(detailUser.avatar) }}</pre>
        </template>
        <template v-else-if="detailMode === 'event' && detailEvent">
          <p>记录 {{ detailEvent.id }} · 管理员 {{ detailEvent.admin_id }}</p><p>{{ detailEvent.action }} · {{ detailEvent.target_type }} / {{ detailEvent.target_id }}</p><p class="muted">{{ time(detailEvent.create_time) }} · {{ detailEvent.ip }}</p><h3>操作载荷</h3><pre>{{ text(detailEvent.payload) }}</pre>
        </template>
        <template v-else-if="detailMode === 'room'">
          <p v-if="detailLoading" role="status">正在加载房间与关联记录…</p>
          <div v-else-if="detailError"><p class="danger" role="alert">{{ detailError }}</p><button class="btn" @click="openRoom(detailRoomId)">重试</button></div>
          <template v-else-if="detailRoom">
            <p>房间：{{ detailRoom.name }} · ID {{ detailRoom.id }}</p><p class="muted">房主：{{ detailRoom.owner_name }}（{{ detailRoom.owner_id }}）</p>
            <p class="muted">{{ detailRoom.private ? '私密' : '公开' }} · {{ roomType(detailRoom.room_type) }} · {{ roomStatus(detailRoom.status) }} · 创建 {{ time(detailRoom.create_time) }}</p>
            <form class="room-form" @submit.prevent="saveRoom"><fieldset :disabled="busy">
              <label class="field">房间名称<input v-model="roomEdit.name" required /></label><label class="field">房间简介<textarea v-model="roomEdit.description" rows="3" /></label>
              <label class="check"><input v-model="roomEdit.lock" type="checkbox" />锁定房间</label><button class="btn primary" :disabled="busy || !roomEdit.name.trim()">保存设置</button>
            </fieldset></form>
            <h3>关联记录（加载时快照）</h3><dl class="counts"><div v-for="[key, label] in countLabels" :key="key"><dt>{{ label }}</dt><dd>{{ detailRoom.counts[key] }}</dd></div></dl>
            <h3>成员</h3><div v-if="detailRoom.members.length" class="table-scroll" tabindex="0" role="region" aria-label="房间成员，可水平滚动"><table><thead><tr><th>用户 / ID</th><th>状态</th><th>加入时间</th><th>操作</th></tr></thead><tbody><tr v-for="member in detailRoom.members" :key="member.user_id"><td>{{ member.nick_name }}<small>{{ member.user_id }}</small></td><td>{{ member.status === 1 ? '在房' : '已离开' }}</td><td>{{ time(member.join_time) }}</td><td><button class="btn danger" :disabled="busy" @click="removeRoomMember(member)">移除</button></td></tr></tbody></table></div><p v-else class="muted">暂无成员</p>
            <h3 class="danger">删除房间</h3><p class="muted">连带删除消息、已读、成员、亲密度、K 歌会话及录音记录。不删除用户、全局曲库与收藏或物理文件。</p><button class="btn danger" :disabled="busy" @click="deleteRoom">永久删除此房间</button>
          </template>
        </template>
      </div>
      <template #footer><button class="btn" :disabled="busy" @click="closeDetail">关闭</button></template>
    </a-modal>
    <a-modal :open="!!confirmation" :title="confirmation?.twoStep ? `${confirmation.title} · ${confirmStep}/2` : confirmation?.title" :get-container="false" wrap-class-name="admin-modal" :closable="!busy" :mask-closable="false" :keyboard="!busy" transition-name="" mask-transition-name="" @cancel="cancelConfirm">
      <div v-if="confirmation" class="admin-dialog">
        <p>{{ confirmation.description }}</p><pre v-if="confirmation.detail">{{ confirmation.detail }}</pre><p :class="confirmation.danger ? 'danger' : 'muted'">{{ confirmation.note }}</p>
        <template v-if="confirmation.twoStep && confirmStep === 2"><h3 class="danger">最后确认：此操作无法撤销</h3><p>将永久删除以上消息记录和已读记录，不删除存储文件。</p></template>
        <label v-if="confirmation.required && (!confirmation.twoStep || confirmStep === 2)" class="field">{{ confirmation.twoStep ? '输入“永久删除”以确认' : `输入完整房间 ID：${confirmation.required}` }}<input v-model="confirmInput" :disabled="busy" autocomplete="off" :inputmode="confirmation.twoStep ? 'text' : 'numeric'" @keyup.enter="performAction" /></label>
        <p v-if="actionError" class="danger" role="alert">{{ actionError }}</p>
      </div>
      <template #footer><div class="actions confirm-actions"><button class="btn" :disabled="busy" @click="cancelConfirm">取消</button><button class="btn" :class="confirmation?.danger ? 'destructive' : 'primary'" :disabled="busy || !confirmReady" @click="performAction">{{ busy ? '处理中…' : confirmation?.twoStep && confirmStep === 1 ? '继续永久删除' : confirmation?.danger ? '确认执行' : '确认保存' }}</button></div></template>
    </a-modal>
  </main>
</template>

<style scoped lang="scss">
@use '@/styles/variables.scss' as *;

.admin-page {
  --admin-bg: #{$bg-color}; --admin-elevated: #{$bg-color-elevated}; --admin-surface: #{$bg-color-page};
  --admin-text: #{$text-primary}; --admin-muted: #{$text-tertiary}; --admin-border: #{$border-base};
  --admin-line: #{$border-hairline}; --admin-hover: #{$surface-hover}; --admin-selected: #{$surface-selected}; --admin-accent: #{$primary-color};
  height: 100%; width: 100%; min-width: 0; overflow-y: auto; overflow-x: hidden;
  background: var(--admin-bg); color: var(--admin-text); font-family: $font-family-body;
  font-size: $font-size-base; font-variant-numeric: tabular-nums; line-height: 1.5;
  h1, h2, h3 { color: var(--admin-text); font-weight: $font-weight-semibold; }
  h1 { font: $font-weight-semibold $font-size-xl $font-family-heading; }
  h2 { font-size: $font-size-lg; } h3 { font-size: $font-size-sm; }
  .muted, small { color: var(--admin-muted); font-size: $font-size-xs; }
  .danger { color: $danger-color; }
  button, input, select, textarea, a { &:focus-visible { outline: 2px solid var(--admin-accent); outline-offset: $spacing-xs; } }
  input:not([type='checkbox']), select, textarea {
    width: 100%; min-width: 0; min-height: $control-height-md; padding: $spacing-xs $spacing-sm;
    border: 1px solid var(--admin-border); border-radius: $border-radius-sm;
    background: var(--admin-elevated); color: var(--admin-text); font: inherit;
    &::placeholder { color: var(--admin-muted); } &:disabled { opacity: 0.5; }
  }
  textarea { resize: vertical; } input[type='checkbox'] { accent-color: var(--admin-accent); width: $icon-inline; height: $icon-inline; }
  fieldset { border: 0; min-width: 0; }
}
.admin-header, .admin-tabs, .admin-content { padding: $spacing-md $spacing-lg; }
.admin-header { display: flex; align-items: center; justify-content: space-between; gap: $spacing-md; border-bottom: 1px solid var(--admin-line); background: var(--admin-elevated); }
.admin-tabs { display: flex; flex-wrap: wrap; gap: $spacing-xs; padding-bottom: 0; }
.btn {
  display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; min-height: $control-height-md;
  gap: $spacing-xs; padding: $spacing-xs $spacing-sm; border: 0; border-radius: $border-radius-sm;
  background: transparent; color: var(--admin-accent); font: inherit; font-size: $font-size-xs; text-decoration: none; cursor: pointer;
  &:hover:not(:disabled) { background: var(--admin-hover); }
  &:disabled { opacity: 0.45; cursor: not-allowed; }
  &.active { background: var(--admin-selected); font-weight: $font-weight-semibold; }
  &.primary { background: $primary-color; color: $text-primary-dark; &:hover:not(:disabled) { background: $primary-hover; } }
  &.destructive { background: $danger-color; color: $text-primary-dark; &:hover:not(:disabled) { background: $danger-color; } }
}
.actions, .section-head, .bulk-bar, .pagination { display: flex; align-items: center; gap: $spacing-sm; flex-wrap: wrap; }
.section-head { justify-content: space-between; margin-bottom: $spacing-md; }
.filters { display: flex; gap: $spacing-sm; flex-wrap: wrap; align-items: end; margin-bottom: $spacing-md; }
.field { display: flex; flex-direction: column; gap: $spacing-xs; color: var(--admin-muted); font-size: $font-size-xs; min-width: 0; }
.filters .field { flex: 1 1 calc($app-side-width-compact / 2); max-width: $app-side-width; }
.filters .keyword { flex-basis: $app-side-width-compact; }
.bulk-bar { padding-bottom: $spacing-md; .muted { flex-shrink: 1; } }
.hint, .notice { margin: $spacing-sm 0 $spacing-md; }
.notice { color: var(--admin-accent); font-size: $font-size-sm; }
.backup-panel { margin-bottom: $spacing-lg; padding: $spacing-md; border: 1px solid var(--admin-border); border-radius: $border-radius-base; background: var(--admin-elevated); }
.backup-summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: $spacing-sm; margin-bottom: $spacing-md; > div { display: flex; flex-direction: column; gap: $spacing-xs; } strong { font-size: $font-size-sm; } }
.backup-ok { color: $success-color; }
.backup-panel .filters { margin-bottom: 0; align-items: center; .field { max-width: 180px; } .check { margin-right: $spacing-sm; } }
.page-state { padding: $spacing-2xl $spacing-md; text-align: center; p { margin: $spacing-sm 0; } }
.metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-top: 1px solid var(--admin-line); }
.metric { display: flex; flex-direction: column; gap: $spacing-sm; padding: $spacing-lg $spacing-md; border-bottom: 1px solid var(--admin-line); strong { font-size: $font-size-2xl; font-weight: $font-weight-medium; } }
.table-scroll { flex-shrink: 0; max-width: 100%; width: 100%; overflow-x: auto; overscroll-behavior-x: contain; }
table { width: 100%; min-width: $app-content-max; border-collapse: collapse; text-align: left; font-size: $font-size-sm; }
th, td { padding: $spacing-sm; border-bottom: 1px solid var(--admin-line); vertical-align: middle; }
th { font-size: $font-size-xs; font-weight: $font-weight-medium; color: var(--admin-muted); white-space: nowrap; }
tbody tr:hover { background: var(--admin-hover); }
td small { display: block; } .clip { display: block; max-width: $app-side-width; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.check { display: inline-flex; align-items: center; justify-content: center; min-height: $control-height-md; min-width: $control-height-md; gap: $spacing-sm; cursor: pointer; }
.pagination { justify-content: flex-end; padding-top: $spacing-md; > span { margin-right: auto; } }
.page-size { display: flex; align-items: center; gap: $spacing-sm; font-size: $font-size-xs; white-space: nowrap; }
.admin-dialog {
  display: flex; flex-direction: column; gap: $spacing-md; min-width: 0; max-height: 65vh; overflow-y: auto;
  color: var(--admin-text); font-family: $font-family-body; font-size: $font-size-sm; font-variant-numeric: tabular-nums;
  p { overflow-wrap: anywhere; } h3 { margin-top: $spacing-sm; }
  pre { margin: 0; padding: $spacing-md; border-radius: $border-radius-sm; background: var(--admin-surface); color: var(--admin-text); white-space: pre-wrap; overflow-wrap: anywhere; font-size: $font-size-xs; font-variant-numeric: tabular-nums; }
}
.room-form fieldset { display: flex; flex-direction: column; align-items: stretch; gap: $spacing-sm; .check, .btn { align-self: flex-start; } }
.counts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: $spacing-sm; dt { color: var(--admin-muted); font-size: $font-size-xs; } dd { margin: 0; } }
.confirm-actions { justify-content: flex-end; }
.admin-page :deep(.admin-modal) {
  .ant-modal { width: min($app-content-max, calc(100vw - #{$spacing-2xl})) !important; max-width: calc(100vw - #{$spacing-2xl}); }
  .ant-modal-content { background: var(--admin-elevated); border: 1px solid var(--admin-border); border-radius: $border-radius-xl; box-shadow: $box-shadow-lg; padding: $spacing-xl $spacing-lg $spacing-lg; }
  .ant-modal-header { background: var(--admin-elevated); margin-bottom: $spacing-md; }
  .ant-modal-title, .ant-modal-close { color: var(--admin-text); }
  .ant-modal-title { padding-right: $spacing-lg; font-size: $font-size-lg; }
}
.dark-mode .admin-page {
  --admin-bg: #{$bg-color-dark}; --admin-elevated: #{$bg-color-elevated-dark}; --admin-surface: #{$bg-color-dark};
  --admin-text: #{$text-primary-dark}; --admin-muted: #{$text-tertiary-dark}; --admin-border: #{$border-base-dark};
  --admin-line: #{$border-hairline-dark}; --admin-hover: #{$surface-hover-dark}; --admin-selected: #{$surface-selected-dark}; --admin-accent: #{$primary-light};
  color-scheme: dark;
  :deep(.ant-modal-content) { box-shadow: $box-shadow-lg-dark; }
}
@media (max-width: 480px) {
  .admin-header, .admin-content { padding: $spacing-md; } .admin-header { align-items: flex-start; flex-wrap: wrap; }
  .admin-tabs { padding: $spacing-sm $spacing-md 0; }
  .admin-page { .btn, .check { min-height: $control-height-touch; min-width: $control-height-touch; }
    input:not([type='checkbox']), select, textarea { min-height: $control-height-touch; font-size: $font-size-lg; }
  }
  .filters .field { max-width: none; } .filters .keyword { flex-basis: 100%; }
  .metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .metric { padding: $spacing-md $spacing-sm; } .counts { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .backup-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .backup-panel .filters .field { max-width: none; }
  .pagination > span { flex-basis: 100%; } .page-size { margin-right: auto; }
  .admin-page :deep(.ant-modal-close) { width: $control-height-touch; height: $control-height-touch; }
}
</style>
