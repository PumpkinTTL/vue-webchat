<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import type { Ref } from 'vue'
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'
import {
  faArrowLeft, faArrowRotateRight, faBars, faChartPie, faCheckCircle, faChevronRight,
  faCircleCheck, faClockRotateLeft, faCloudArrowDown, faCommentDots, faDatabase, faDownload,
  faEye, faHouse, faKey, faLock, faMoon, faPlusCircle, faRefresh, faRightFromBracket,
  faSave, faShieldHalved, faSun, faSyncAlt, faTimes, faTrash, faTriangleExclamation, faUsers,
} from '@fortawesome/free-solid-svg-icons'
import { useDarkMode } from '@/composables/useDarkMode'
import { adminApi, AdminApiError } from '@/apis/admin'
import V2Select from '@/v2/components/base/V2Select.vue'
import V2RoomAvatar from '@/v2/components/base/V2RoomAvatar.vue'
import V2RoomAvatarPicker from '@/v2/components/base/V2RoomAvatarPicker.vue'
import { v2Toast } from '@/v2/composables/useV2Feedback'
import type {
  AdminSession, AdminOverview, AdminPage, AdminMessage, AdminUser, AdminToken,
  AdminRoom, AdminRoomDetail, AdminEvent, AdminMutationResult, MessageAction, MessageDeleteSource, MessageQuery, TokenQuery,
  AdminBackupSettings, AdminBackupJob, AdminRecoveryDownload, MessageDeleteOptions, RoomDeleteOptions,
} from '@/apis/admin'

type Tab = 'overview' | 'messages' | 'users' | 'rooms' | 'tokens' | 'events' | 'backups'
type MutationOutcome = AdminMutationResult | Record<string, unknown> | void | null
interface SelectOption { label: string; value: string | number; description?: string; disabled?: boolean }
interface TabItem {
  key: Tab
  label: string
  description: string
  icon: IconDefinition
  group: '运营中心' | '安全与数据'
}
interface ConfirmChoice {
  key: string
  label: string
  description?: string
  count?: number
  checked?: boolean
  disabled?: boolean
  dependsOn?: string[]
}
interface Confirmation {
  title: string; description: string; note?: string; detail?: string
  danger?: boolean; required?: string; twoStep?: boolean; keepDetail?: boolean
  confirmLabel?: string; submitLabel?: string
  successMessage?: string | ((result: MutationOutcome) => string)
  choices?: ConfirmChoice[]
  choicesHint?: string
  run: (choices: Record<string, boolean>) => Promise<MutationOutcome>
}
const { isDarkMode, toggle: toggleTheme, init: initDarkMode } = useDarkMode()
const tabs: TabItem[] = [
  { key: 'overview', label: '概览', description: '查看站点规模、消息与令牌运行概况', icon: faChartPie, group: '运营中心' },
  { key: 'messages', label: '消息管理', description: '检索、审核、恢复与清理聊天记录', icon: faCommentDots, group: '运营中心' },
  { key: 'users', label: '用户管理', description: '查看账号状态并控制登录令牌', icon: faUsers, group: '运营中心' },
  { key: 'rooms', label: '房间管理', description: '检查房间配置与成员关系', icon: faHouse, group: '运营中心' },
  { key: 'tokens', label: '令牌管理', description: '查看每个账号的 JWT 登录会话与最近使用状态', icon: faKey, group: '安全与数据' },
  { key: 'events', label: '操作记录', description: '追踪管理员操作与服务端审计记录', icon: faClockRotateLeft, group: '安全与数据' },
  { key: 'backups', label: '数据库备份', description: '配置定时加密备份，并验证或导出本地恢复包', icon: faDatabase, group: '安全与数据' },
]
const tabGroups = computed(() => (['运营中心', '安全与数据'] as const).map(group => ({
  label: group,
  items: tabs.filter(item => item.group === group),
})))
const currentTab = computed(() => tabs.find(item => item.key === tab.value) || tabs[0])
const metrics: { key: keyof AdminOverview; label: string; icon: IconDefinition; tone: string }[] = [
  { key: 'users', label: '注册用户', icon: faUsers, tone: 'sage' },
  { key: 'rooms', label: '房间总数', icon: faHouse, tone: 'slate' },
  { key: 'messages', label: '消息总数', icon: faCommentDots, tone: 'ochre' },
  { key: 'deleted_messages', label: '已删除消息', icon: faTrash, tone: 'rose' },
  { key: 'active_tokens', label: '有效 JWT 会话', icon: faLock, tone: 'sage' },
  { key: 'active_token_users', label: '活跃登录账号', icon: faUsers, tone: 'slate' },
]
const countLabels: [keyof AdminRoomDetail['counts'], string][] = [
  ['messages', '消息'], ['reads', '已读记录'], ['members', '成员'], ['notes', '双人笔记'], ['intimacy', '亲密度'],
  ['sessions', 'K 歌会话'], ['recordings', 'K 歌录音记录'],
]
const tokenNotice = '当前登录会话自动续签；每次登录会签发独立 JWT，新登录不会主动撤销旧会话，旧令牌到期后自然失效。后台可按会话撤销或清理过期记录。'
const messageTypeOptions: SelectOption[] = [
  { label: '全部类型', value: '' },
  ...[1, 2, 3, 4, 5, 6].map(value => ({ label: messageType(value), value: String(value) })),
]
const messageStatusOptions: SelectOption[] = [
  { label: '正常消息', value: 'active' },
  { label: '回收站', value: 'deleted' },
  { label: '全部消息', value: 'all' },
]
const userRoleOptions: SelectOption[] = [
  { label: '全部角色', value: '' },
  { label: '普通用户', value: 'user' },
  { label: '管理员', value: 'admin' },
]
const deleteSourceOptions: SelectOption[] = [
  { label: '全部来源', value: 'all' },
  { label: '用户焚毁', value: 'burn' },
  { label: '用户撤回', value: 'recall' },
  { label: '房间软清空', value: 'soft_clear' },
  { label: '后台软删除', value: 'admin_delete' },
  { label: '历史软删除', value: 'legacy' },
]
const tokenStateOptions: SelectOption[] = [
  { label: '全部状态', value: 'all' },
  { label: '仅有效会话', value: 'active' },
  { label: '已过期 / 已撤销', value: 'inactive' },
]
const pageSizeOptions: SelectOption[] = [
  { label: '每页 20 条', value: 20 },
  { label: '每页 50 条', value: 50 },
  { label: '每页 100 条', value: 100 },
]
const session = ref<AdminSession | null>(null)
const auth = ref<'checking' | 'allowed' | 'denied' | 'error'>('checking')
const authError = ref('')
const mobileNavOpen = ref(false)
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
const loading = ref(false), refreshing = ref(false), busy = ref(false)
const loadError = ref(''), backupError = ref('')
const selected = ref<number[]>([])
const defaults = () => ({
  keyword: '', room_id: '', user_id: '', deleted_by: '', id: '', role: '', type: '', from: '', to: '',
  deleted: 'active' as MessageQuery['deleted'], deleteSource: 'all' as 'all' | MessageDeleteSource,
  state: 'all' as TokenQuery['state'],
})
const filters = reactive(defaults())
const appliedFilters = reactive(defaults())
const filtersDirty = computed(() => (Object.keys(filters) as Array<keyof typeof filters>)
  .some(key => String(filters[key]) !== String(appliedFilters[key])))
const lastPage = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)))
const selectedRows = computed(() => messages.value.filter(row => selected.value.includes(row.id)))
const allSelected = computed(() => messages.value.length > 0 && selectedRows.value.length === messages.value.length)
const canDelete = computed(() => selectedRows.value.some(row => !isDeleted(row)))
const canRestore = computed(() => selectedRows.value.some(isDeleted))
const detailMode = ref<'message' | 'room' | 'user' | 'event' | null>(null)
const detailMessage = ref<AdminMessage | null>(null), detailUser = ref<AdminUser | null>(null)
const detailRoom = ref<AdminRoomDetail | null>(null), detailEvent = ref<AdminEvent | null>(null)
const detailRoomId = ref(0), detailLoading = ref(false), detailError = ref('')
const roomEdit = reactive({ name: '', description: '', avatar: 'auto', lock: false })
const roomMessages = ref<AdminMessage[]>([])
const roomMessageTotal = ref(0), roomMessagePage = ref(1), roomMessageLoading = ref(false)
const roomMessageError = ref(''), roomMessageStatus = ref<string>('all'), roomMessageType = ref<string>('')
const expandedRoomMessageId = ref<number | null>(null)
const roomMessageLastPage = computed(() => Math.max(1, Math.ceil(roomMessageTotal.value / 8)))
let roomMessageSeq = 0
const confirmation = shallowRef<Confirmation | null>(null)
const confirmStep = ref(1), confirmInput = ref(''), actionError = ref(''), confirmationChoices = ref<Record<string, boolean>>({})
const loadedTabs = reactive<Record<Tab, boolean>>({
  overview: false, messages: false, users: false, rooms: false, tokens: false, events: false, backups: false,
})
const hasCurrentData = computed(() => loadedTabs[tab.value])
const confirmReady = computed(() => !confirmation.value?.required ||
  (confirmation.value.twoStep && confirmStep.value === 1) || confirmInput.value === confirmation.value.required)
const confirmChoices = computed(() => (confirmation.value?.choices || []).map(choice => ({
  ...choice,
  checked: confirmationChoices.value[choice.key] ?? Boolean(choice.checked),
  disabled: Boolean(choice.disabled || choice.dependsOn?.some(key => confirmationChoices.value[key])),
})))
const detailTitle = computed(() => ({ message: '消息详情', room: `房间详情 · ${detailRoomId.value}`, user: '用户详情', event: '操作记录详情' })[detailMode.value || 'message'])
let listSeq = 0, sessionSeq = 0, detailSeq = 0, alive = true
let dataLoadTimer: ReturnType<typeof setTimeout> | null = null
let backupPollTimer: ReturnType<typeof setTimeout> | null = null
let pendingTokenUserFilter: number | null = null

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
  return ({ active: '有效', inactive: '已失效', expired: '已过期', revoked: '已撤销', 1: '有效', 0: '已失效' } as Record<string, string>)[String(value)] ?? String(value)
}
function tokenStatusLabel(row: AdminToken) {
  if (row.status === 'revoked' && ['renewed', 'refresh_rotated'].includes(String(row.revoked_reason))) return '已续签'
  if (row.status === 'expired' && row.renewable) return '已过期 · 可续签'
  return tokenState(row.status)
}
function tokenSourceLabel(value: string) {
  return ({ login: '登录签发', renew: '自动续签', legacy: '历史会话' } as Record<string, string>)[value] ?? value
}
function shortRef(value: string | null | undefined, head = 8, tail = 6) {
  if (!value) return '—'
  return value.length > head + tail + 1 ? `${value.slice(0, head)}…${value.slice(-tail)}` : value
}
function deviceSummary(value: string | null | undefined) {
  if (!value) return '未记录设备'
  const clean = value.replace(/\s+/g, ' ').trim()
  return clean.length > 34 ? `${clean.slice(0, 33)}…` : clean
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
function stopDataLoadTimer() {
  if (dataLoadTimer) clearTimeout(dataLoadTimer)
  dataLoadTimer = null
}
function stopBackupPoll() {
  if (backupPollTimer) clearTimeout(backupPollTimer)
  backupPollTimer = null
}
function clearData() {
  overview.value = null; messages.value = []; users.value = []; rooms.value = []; tokens.value = []; events.value = []
  backups.value = []; backupSettings.value = null
  selected.value = []; total.value = 0
  stopDataLoadTimer()
  stopBackupPoll()
  for (const key of Object.keys(loadedTabs) as Tab[]) loadedTabs[key] = false
}
function handleDenied(error: unknown) {
  if (!(error instanceof AdminApiError) || !error.forbidden) return false
  auth.value = 'denied'; session.value = null; loading.value = false; refreshing.value = false; backupError.value = ''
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
function scheduleDataLoad() {
  stopDataLoadTimer()
  dataLoadTimer = setTimeout(() => {
    dataLoadTimer = null
    void loadData()
  }, 0)
}
function scheduleBackupPoll() {
  stopBackupPoll()
  if (tab.value !== 'backups' || !backups.value.some(row => ['pending', 'running'].includes(row.status))) return
  backupPollTimer = setTimeout(() => { void pollBackupTasks() }, 2600)
}
async function pollBackupTasks() {
  backupPollTimer = null
  if (!alive || auth.value !== 'allowed' || tab.value !== 'backups') return
  const seq = listSeq
  try {
    const result = await adminApi.backups({ page: page.value, page_size: pageSize.value })
    if (!alive || seq !== listSeq || tab.value !== 'backups') return
    backups.value = result.list
    total.value = result.total
    backupSettings.value = result.settings
    scheduleBackupPoll()
  } catch (error) {
    if (alive && !handleDenied(error)) scheduleBackupPoll()
  }
}
async function loadData(quiet = false) {
  if (auth.value !== 'allowed') return
  stopDataLoadTimer()
  const seq = ++listSeq
  const silent = quiet || loadedTabs[tab.value]
  loading.value = !silent
  refreshing.value = silent
  loadError.value = ''
  backupError.value = ''
  const query = { page: page.value, page_size: pageSize.value }
  const loadingTab = tab.value
  try {
    switch (loadingTab) {
      case 'overview': {
        const result = await adminApi.overview()
        if (alive && seq === listSeq) overview.value = result
        break
      }
      case 'messages':
        if (appliedFilters.from && appliedFilters.to && appliedFilters.from > appliedFilters.to) throw new Error('开始日期不能晚于结束日期')
        acceptPage(await adminApi.messages({ ...query, keyword: appliedFilters.keyword || undefined,
          room_id: optionalId(appliedFilters.room_id), user_id: optionalId(appliedFilters.user_id),
          deleted_by: optionalId(appliedFilters.deleted_by), type: appliedFilters.type ? Number(appliedFilters.type) : undefined,
          deleted: appliedFilters.deleted, delete_source: appliedFilters.deleteSource === 'all' ? undefined : appliedFilters.deleteSource,
          from: appliedFilters.from || undefined, to: appliedFilters.to || undefined }), messages, seq)
        break
      case 'users':
        acceptPage(await adminApi.users({
          ...query, keyword: appliedFilters.keyword || undefined,
          id: optionalId(appliedFilters.id),
          role: appliedFilters.role ? appliedFilters.role as 'user' | 'admin' : undefined,
        }), users, seq)
        break
      case 'rooms':
        acceptPage(await adminApi.rooms({ ...query, keyword: appliedFilters.keyword || undefined }), rooms, seq)
        break
      case 'tokens':
        acceptPage(await adminApi.tokens({ ...query, user_id: optionalId(appliedFilters.user_id), state: appliedFilters.state }), tokens, seq)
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
    if (alive && seq === listSeq) {
      loadedTabs[loadingTab] = true
      if (loadingTab === 'backups') scheduleBackupPoll()
    }
  } catch (error) {
    if (alive && seq === listSeq && !handleDenied(error)) loadError.value = errorText(error)
  } finally {
    if (alive && seq === listSeq) {
      loading.value = false
      refreshing.value = false
    }
  }
}
function refreshCurrent() { void loadData(true) }
function applyFilters() {
  Object.assign(appliedFilters, { ...filters })
  selected.value = []
  if (page.value !== 1) page.value = 1
  else scheduleDataLoad()
}
function resetFilters() {
  const next = defaults()
  Object.assign(filters, next)
  Object.assign(appliedFilters, next)
  selected.value = []
  if (page.value !== 1) page.value = 1
  else scheduleDataLoad()
}
function selectPage() { selected.value = allSelected.value ? [] : messages.value.map(row => row.id) }
function closeDetail() { if (!busy.value) { detailMode.value = null; ++detailSeq; ++roomMessageSeq } }
async function loadRoomMessages(roomId = detailRoomId.value) {
  if (!roomId) return
  const seq = ++roomMessageSeq
  roomMessageLoading.value = true
  roomMessageError.value = ''
  try {
    const result = await adminApi.messages({
      page: roomMessagePage.value,
      page_size: 8,
      room_id: roomId,
      deleted: roomMessageStatus.value as MessageQuery['deleted'],
      ...(roomMessageType.value ? { type: Number(roomMessageType.value) } : {}),
    })
    if (!alive || seq !== roomMessageSeq || detailMode.value !== 'room' || detailRoomId.value !== roomId) return
    roomMessages.value = result.list
    roomMessageTotal.value = result.total
  } catch (error) {
    if (alive && seq === roomMessageSeq && !handleDenied(error)) roomMessageError.value = errorText(error)
  } finally {
    if (seq === roomMessageSeq) roomMessageLoading.value = false
  }
}
function reloadRoomMessages() {
  roomMessagePage.value = 1
  expandedRoomMessageId.value = null
  void loadRoomMessages()
}
function changeRoomMessagePage(delta: number) {
  const next = roomMessagePage.value + delta
  if (next < 1 || next > roomMessageLastPage.value || roomMessageLoading.value) return
  roomMessagePage.value = next
  expandedRoomMessageId.value = null
  void loadRoomMessages()
}
async function openRoom(id: number) {
  const seq = ++detailSeq
  ++roomMessageSeq
  detailMode.value = 'room'; detailRoomId.value = id; detailRoom.value = null
  detailLoading.value = true; detailError.value = ''
  roomMessages.value = []; roomMessageTotal.value = 0; roomMessagePage.value = 1
  expandedRoomMessageId.value = null
  roomMessageStatus.value = 'all'; roomMessageType.value = ''; roomMessageError.value = ''
  roomMessageLoading.value = true
  void loadRoomMessages(id)
  try {
    const result = await adminApi.room(id)
    if (!alive || seq !== detailSeq) return
    detailRoom.value = result
    Object.assign(roomEdit, {
      name: result.name, description: result.description || '',
      avatar: result.avatar || 'auto', lock: !!result.lock,
    })
  } catch (error) {
    if (alive && seq === detailSeq && !handleDenied(error)) detailError.value = errorText(error)
  } finally { if (alive && seq === detailSeq) detailLoading.value = false }
}
function ask(config: Confirmation) {
  if (busy.value || auth.value !== 'allowed') return
  confirmation.value = config
  confirmInput.value = ''
  confirmStep.value = 1
  actionError.value = ''
  confirmationChoices.value = Object.fromEntries((config.choices || []).map(choice => [choice.key, Boolean(choice.checked)]))
}
function cancelConfirm() {
  if (busy.value) return
  confirmation.value = null
  confirmationChoices.value = {}
}
function toggleConfirmationChoice(key: string, checked: boolean) {
  const next = { ...confirmationChoices.value, [key]: checked }
  const choices = confirmation.value?.choices || []
  if (checked) {
    let changed = true
    while (changed) {
      changed = false
      for (const choice of choices) {
        if (!next[choice.key] && choice.dependsOn?.some(parent => next[parent])) {
          next[choice.key] = true
          changed = true
        }
      }
    }
  }
  confirmationChoices.value = next
}
function selectTab(next: Tab) {
  if (busy.value || tab.value === next) return
  mobileNavOpen.value = false
  stopBackupPoll()
  tab.value = next
}
function viewUserTokens(user: AdminUser) {
  if (busy.value) return
  if (tab.value === 'tokens') {
    filters.user_id = String(user.id)
    filters.state = 'all'
    applyFilters()
    return
  }
  pendingTokenUserFilter = user.id
  tab.value = 'tokens'
}
function saveRecoveryFile(download: AdminRecoveryDownload) {
  const url = URL.createObjectURL(download.blob)
  const link = document.createElement('a')
  link.href = url
  link.download = download.fileName
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}
async function performAction() {
  const config = confirmation.value
  if (!config || busy.value || !confirmReady.value || auth.value !== 'allowed') return
  if (config.twoStep && confirmStep.value === 1) { confirmStep.value = 2; return }
  busy.value = true; actionError.value = ''
  try {
    const result = await config.run({ ...confirmationChoices.value })
    if (!alive) return
    confirmation.value = null
    confirmationChoices.value = {}
    if (!config.keepDetail) { detailMode.value = null; ++detailSeq }
    const affected = result && typeof result === 'object' && 'affected' in result
      ? Number(result.affected) : undefined
    v2Toast.success((typeof config.successMessage === 'function'
      ? config.successMessage(result)
      : config.successMessage)
      || (affected === undefined ? '操作已完成' : `操作已完成，影响 ${affected} 条记录`))
  } catch (error) {
    if (alive && !handleDenied(error)) actionError.value = errorText(error)
  } finally { if (alive) busy.value = false }
}
function adjustOverview(delta: Partial<Record<keyof AdminOverview, number>>) {
  if (!overview.value) return
  for (const [key, value] of Object.entries(delta)) {
    const field = key as keyof AdminOverview
    overview.value[field] = Math.max(0, Number(overview.value[field] ?? 0) + Number(value || 0))
  }
}
function invalidateOverview() {
  overview.value = null
  loadedTabs.overview = false
}
function reconcilePageAfterRemoval(visibleRows: number) {
  const last = lastPage.value
  if (page.value > last) {
    page.value = last
    return
  }
  const remaining = total.value - (page.value - 1) * pageSize.value
  if (visibleRows < pageSize.value && remaining > visibleRows) scheduleDataLoad()
}
function messageMatchesQuery(row: AdminMessage) {
  const keyword = appliedFilters.keyword.trim().toLocaleLowerCase()
  if (keyword) {
    const haystack = [
      String(row.content ?? ''),
      JSON.stringify(row.file_info ?? null),
      row.nick_name || '',
      row.deleted_by_name || '',
    ].join('\n').toLocaleLowerCase()
    if (!haystack.includes(keyword)) return false
  }
  if (appliedFilters.room_id.trim() && String(row.room_id) !== appliedFilters.room_id.trim()) return false
  if (appliedFilters.user_id.trim() && String(row.user_id) !== appliedFilters.user_id.trim()) return false
  if (appliedFilters.deleted_by.trim() && String(row.deleted_by ?? '') !== appliedFilters.deleted_by.trim()) return false
  if (appliedFilters.type && String(row.message_type) !== appliedFilters.type) return false
  const deleted = isDeleted(row)
  if (appliedFilters.deleted === 'active' && deleted) return false
  if (appliedFilters.deleted === 'deleted' && !deleted) return false
  if (appliedFilters.deleteSource !== 'all') {
    const source = row.delete_source || 'legacy'
    if (source !== appliedFilters.deleteSource) return false
  }
  const date = String(row.create_time || '').slice(0, 10)
  if (appliedFilters.from && date && date < appliedFilters.from) return false
  if (appliedFilters.to && date && date > appliedFilters.to) return false
  return true
}
function tokenMatchesQuery(row: AdminToken) {
  if (appliedFilters.user_id.trim() && String(row.user_id) !== appliedFilters.user_id.trim()) return false
  if (appliedFilters.state === 'active') return row.effective_status === 'active'
  if (appliedFilters.state === 'inactive') return row.effective_status !== 'active'
  return true
}
function actOnMessages(action: MessageAction) {
  if (action === 'purge' && appliedFilters.deleted !== 'deleted') return
  const targets = selectedRows.value.filter(row => action === 'delete' ? !isDeleted(row) : isDeleted(row))
  const ids = targets.map(row => row.id)
  if (!ids.length || ids.length > 100) return
  const label = { delete: '软删除', restore: '恢复', purge: '永久清理已软删除消息' }[action]
  ask({ title: `${label} ${ids.length} 条消息`, danger: action !== 'restore',
    description: `仅处理本次勾选的${ids.length}条${action === 'delete' ? '正常' : '已删除'}消息，不包含其他页。`,
    detail: `消息 ID：${ids.join('、')}`,
    note: action === 'purge' ? '仅永久删除所选的已软删除消息，无法恢复；请选择一并处理的关联记录。外部存储文件不会自动删除。' :
      action === 'delete' ? '消息移入回收站并记录当前管理员为删除人，可在回收站恢复；不会删除存储文件。' : '恢复后会清除删除人、删除来源和删除时间，消息重新出现在聊天中。',
    twoStep: action === 'purge', required: action === 'purge' ? '永久删除' : undefined,
    choices: action === 'purge' ? [
      { key: 'reads', label: '同时清理已读记录', description: '删除这些消息关联的已读回执', checked: true },
      { key: 'karaoke_links', label: '解除 K 歌录音关联', description: '把录音的 message_id 置空，录音本身继续保留', checked: true },
    ] : undefined,
    choicesHint: action === 'purge' ? '未勾选的已读记录/关联数据会保留，不会自动清理。' : undefined,
    successMessage: result => {
      const affected = Number((result as Record<string, unknown> | null)?.affected || ids.length)
      return `${label}完成，影响 ${affected} 条消息；当前列表已同步更新`
    },
    run: async selectedChoices => {
      const options: MessageDeleteOptions | undefined = action === 'purge'
        ? { reads: selectedChoices.reads !== false, karaoke_links: selectedChoices.karaoke_links !== false }
        : undefined
      const result = await adminApi.messageAction(ids, action, action === 'purge' ? '永久删除' : undefined, options)
      const affected = Math.max(0, Number(result.affected) || ids.length)
      const now = new Date().toISOString().slice(0, 19).replace('T', ' ')
      const targetMap = new Map(targets.map(row => [row.id, row]))
      let removed = 0
      if (action === 'purge') {
        messages.value = messages.value.filter(row => !ids.includes(row.id))
        removed = ids.length
        selected.value = []
      } else {
        for (const id of ids) {
          const row = messages.value.find(item => item.id === id) || targetMap.get(id)
          if (!row) continue
          if (action === 'delete') {
            row.delete_time = now
            row.deleted_by = session.value?.id ?? null
            row.deleted_by_name = session.value?.nick_name ?? null
            row.delete_source = 'admin_delete'
          } else {
            row.delete_time = null
            row.deleted_by = null
            row.deleted_by_name = null
            row.delete_source = null
          }
          if (!messageMatchesQuery(row)) removed++
        }
        messages.value = messages.value.filter(row => !ids.includes(row.id) || messageMatchesQuery(row))
        selected.value = selected.value.filter(id => !ids.includes(id))
      }
      total.value = Math.max(0, total.value - removed)
      if (action === 'delete') adjustOverview({ messages: -affected, deleted_messages: affected })
      else if (action === 'restore') adjustOverview({ messages: affected, deleted_messages: -affected })
      else adjustOverview({ deleted_messages: -affected })
      reconcilePageAfterRemoval(messages.value.length)
      if (detailMessage.value && ids.includes(detailMessage.value.id)) detailMessage.value = null
      return result
    },
  })
}
function changeUserStatus(user: AdminUser) {
  const status = user.status === 1 ? 0 : 1
  if (status === 0 && user.role === 'admin') return
  ask({ title: `${status ? '启用' : '禁用'}用户`, danger: status === 0,
    description: `将用户「${user.nick_name}」（ID ${user.id}）状态改为${status ? '启用' : '禁用'}。`,
    note: user.id === session.value?.id ? '这是当前管理员账号，修改状态可能影响你自己的访问。' : '仅修改此账号状态，不删除用户记录。',
    successMessage: `用户「${user.nick_name}」已${status ? '启用' : '禁用'}${status ? '' : '，其已签发 JWT 会话同时失效'}`,
    run: async () => {
      const result = await adminApi.userStatus(user.id, status)
      const target = users.value.find(row => row.id === user.id) || user
      target.status = status
      if (status === 0) target.latest_token_current = false
      if (status === 1) target.is_ban = 0
      if (status === 0) {
        target.active_token_count = 0
        target.latest_token_renewable = false
        target.recent_token_renewable = false
        target.recent_token_current = false
        for (const token of tokens.value) {
          if (token.user_id !== user.id) continue
          if (token.effective_status === 'active' || token.renewable) {
            if (token.effective_status === 'active') {
              token.status = 'revoked'
              token.effective_status = 'inactive'
              token.latest = false
            }
            token.renewable = false
            token.revoked_reason = 'user_disabled'
          }
        }
        invalidateOverview()
      }
      return result
    } })
}
function changeUserRole(user: AdminUser) {
  const role = user.role === 'admin' ? 'user' : 'admin'
  if (user.id === session.value?.id) return
  ask({
    title: role === 'admin' ? '授予管理员角色' : '取消管理员角色',
    danger: role === 'user',
    description: `将用户「${user.nick_name}」（ID ${user.id}）设为${role === 'admin' ? '管理员' : '普通用户'}。`,
    note: role === 'admin'
      ? '管理员可进入运营后台并使用权限接口；角色保存在账号的 role 字段，不创建额外账号表。'
      : '取消管理员角色后会立即撤销该账号的全部登录会话，管理入口随之下线。',
    successMessage: `用户「${user.nick_name}」已设为${role === 'admin' ? '管理员' : '普通用户'}${role === 'user' ? '，关联会话已撤销' : ''}`,
    run: async () => {
      const result = await adminApi.userRole(user.id, role)
      const target = users.value.find(row => row.id === user.id) || user
      target.role = role
      if (role === 'user') {
        target.active_token_count = 0
        target.latest_token_renewable = false
        target.latest_token_current = false
        target.recent_token_renewable = false
        target.recent_token_current = false
        for (const token of tokens.value) {
          if (token.user_id !== user.id) continue
          if (token.effective_status === 'active' || token.renewable) {
            if (token.effective_status === 'active') {
              token.status = 'revoked'
              token.effective_status = 'inactive'
              token.latest = false
            }
            token.renewable = false
            token.revoked_reason = 'role_changed'
          }
        }
        invalidateOverview()
      }
      return result
    },
  })
}
function revokeUser(user: AdminUser) {
  if (user.id === session.value?.id) return
  ask({ title: '撤销用户全部登录令牌', danger: true,
    description: `撤销「${user.nick_name}」（ID ${user.id}）当前全部有效 JWT 会话，影响该用户已登录的所有设备。旧会话不会被主动撤销，除非在这里人工撤权。`, note: tokenNotice,
    successMessage: result => {
      const payload = (result || {}) as Record<string, unknown>
      const access = Number(payload.access_affected ?? payload.affected ?? 0)
      const refreshing = Number(payload.refresh_affected ?? 0)
      return `已撤销 ${access} 个有效 JWT 会话${refreshing > 0 ? `，并停止 ${refreshing} 个自动续签会话` : ''}`
    },
    run: async () => {
      if (user.id === session.value?.id) throw new Error('不能整批撤销当前管理员自己的令牌')
      const result = await adminApi.revokeUser(user.id)
      const accessAffected = Math.max(0, Number(result.access_affected ?? result.affected) || 0)
      const target = users.value.find(row => row.id === user.id) || user
      target.active_token_count = 0
      target.latest_token_renewable = false
      target.latest_token_current = false
      target.recent_token_renewable = false
      target.recent_token_current = false
      for (const token of tokens.value) {
        if (token.user_id !== user.id) continue
        if (token.effective_status === 'active' || token.renewable) {
          if (token.effective_status === 'active') {
            token.status = 'revoked'
            token.effective_status = 'inactive'
            token.latest = false
          }
          token.renewable = false
          token.revoked_reason = 'admin_revoke_user'
        }
      }
      adjustOverview({ active_tokens: -accessAffected, active_token_users: accessAffected > 0 ? -1 : 0 })
      if (tab.value === 'tokens') reconcilePageAfterRemoval(tokens.value.length)
      return result
    } })
}
function revokeToken(token: AdminToken) {
  const wasActive = token.effective_status === 'active'
  const wasRenewable = token.renewable === true
  const canRevoke = wasActive || wasRenewable
  ask({ title: '撤销当前 JWT 会话', danger: true,
    description: `撤销用户 ${token.nick_name}（ID ${token.user_id}）的登录会话「${token.label}」。`,
    note: `${token.current ? '这是你当前浏览器正在使用的令牌，撤销后下一次管理请求会要求重新登录。' : ''}${tokenNotice}`,
    successMessage: `JWT 会话「${token.label}」已撤销，列表状态已同步`,
    run: async () => {
      const result = await adminApi.revokeToken(token.ref)
      if (canRevoke) {
        const wasLatest = Boolean(token.latest)
        if (wasActive) {
          token.status = 'revoked'
          token.effective_status = 'inactive'
        }
        token.renewable = false
        token.latest = false
        token.revoked_reason = String(result.revoked_reason || 'admin_revoke')
        if (wasLatest) {
          const nextLatest = tokens.value
            .filter(row => row.ref !== token.ref && row.user_id === token.user_id && row.effective_status === 'active')
            .sort((left, right) => String(right.create_time || '').localeCompare(String(left.create_time || '')))[0]
          if (nextLatest) nextLatest.latest = true
        }
        if (wasActive) invalidateOverview()
      }
      if (!tokenMatchesQuery(token)) {
        tokens.value = tokens.value.filter(row => row.ref !== token.ref)
        total.value = Math.max(0, total.value - 1)
        reconcilePageAfterRemoval(tokens.value.length)
      }
      return result
    } })
}
function cleanupTokens() {
  ask({ title: '清理已过期 JWT 记录', danger: true,
    description: '清理所有用户的已过期 JWT 审计记录。不会撤销仍在有效期内的令牌，撤权后的令牌也会保留到自然到期后才清理。',
    note: '仅删除已经自然到期的历史记录；当前请求只刷新受影响列表，不会重新加载整个后台。',
    successMessage: result => {
      const payload = (result || {}) as Record<string, unknown>
      const access = Number(payload.affected || 0)
      const refreshing = Number(payload.refresh_affected || 0)
      return `已清理 ${access} 条过期 JWT 记录${refreshing > 0 ? `，并清理 ${refreshing} 条过期续签记录` : ''}`
    },
    run: async () => {
      const result = await adminApi.cleanupTokens()
      const now = Date.now()
      const removable = (row: AdminToken) => {
        const expired = row.status === 'expired'
          || (row.expire_time !== null && row.expire_time !== ''
            && new Date(typeof row.expire_time === 'number' && row.expire_time < 1e12 ? row.expire_time * 1000 : row.expire_time).getTime() <= now)
        return expired && !row.renewable
      }
      tokens.value = tokens.value.filter(row => !removable(row))
      const affected = Math.max(0, Number(result.affected) || 0)
      const userFiltered = Boolean(appliedFilters.user_id.trim())
      total.value = Math.max(0, total.value - affected)
      if ((userFiltered || appliedFilters.state === 'active') && affected > 0) scheduleDataLoad()
      else reconcilePageAfterRemoval(tokens.value.length)
      invalidateOverview()
      return result
    } })
}
function saveRoom() {
  const room = detailRoom.value
  if (!room || !roomEdit.name.trim()) return
  const data = {
    name: roomEdit.name.trim(), description: roomEdit.description,
    avatar: roomEdit.avatar, lock: (roomEdit.lock ? 1 : 0) as 0 | 1,
  }
  ask({ title: '保存房间设置', description: `更新房间「${room.name}」（ID ${room.id}）。`,
    detail: text({ 名称: data.name, 简介: data.description, 房间头像: data.avatar, 锁定: data.lock ? '是' : '否' }),
    keepDetail: true,
    successMessage: `房间「${data.name}」配置已更新，列表与详情已同步`,
    run: async () => {
      const result = await adminApi.updateRoom(room.id, data)
      Object.assign(room, data)
      const listRow = rooms.value.find(row => row.id === room.id)
      if (listRow) Object.assign(listRow, data)
      Object.assign(roomEdit, { name: data.name, description: data.description, avatar: data.avatar, lock: Boolean(data.lock) })
      return result
    } })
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
      const listRow = rooms.value.find(row => row.id === room.id)
      if (listRow && member.status === 1) listRow.member_count = Math.max(0, listRow.member_count - Math.max(0, Number(result?.affected) || 0))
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
    note: '请选择需要一并永久清理的关联数据。取消勾选的记录会保留为无房间归属的数据，可在对应管理页继续查看或单独处理；双人笔记受数据库外键约束会随房间强制删除。不删除用户、全局曲库、收藏或外部物理文件。',
    choices: [
      { key: 'messages', label: '消息记录', count: room.counts.messages, checked: true, description: '包含正常消息与已软删除消息' },
      { key: 'reads', label: '已读记录', count: room.counts.reads, checked: true, dependsOn: ['messages'], description: '清理消息时一并清理，避免孤立回执' },
      { key: 'members', label: '房间成员关系', count: room.counts.members, checked: true, description: '保留后将成为无房间归属的历史成员行' },
      { key: 'notes', label: '双人笔记', count: room.counts.notes, checked: true, disabled: true, description: '数据库外键随房间强制删除，无法保留' },
      { key: 'intimacy', label: '亲密度记录', count: room.counts.intimacy, checked: true },
      { key: 'karaoke_sessions', label: 'K 歌会话', count: room.counts.sessions, checked: true },
      { key: 'karaoke_recordings', label: 'K 歌录音记录', count: room.counts.recordings, checked: true, dependsOn: ['karaoke_sessions'], description: '仅删除数据库记录，不删除外部音频文件' },
    ],
    choicesHint: '取消勾选的数据会保留，成为无房间归属记录；双人笔记仍会随房间强制删除。',
    successMessage: '房间及其勾选的关联数据已永久删除，列表已同步更新',
    run: async selectedChoices => {
      const options: RoomDeleteOptions = {
        messages: selectedChoices.messages !== false,
        reads: selectedChoices.reads !== false,
        members: selectedChoices.members !== false,
        notes: true,
        intimacy: selectedChoices.intimacy !== false,
        karaoke_sessions: selectedChoices.karaoke_sessions !== false,
        karaoke_recordings: selectedChoices.karaoke_recordings !== false,
      }
      const result = await adminApi.deleteRoom(room.id, room.id, options)
      rooms.value = rooms.value.filter(row => row.id !== room.id)
      total.value = Math.max(0, total.value - 1)
      if (detailRoom.value?.id === room.id) detailRoom.value = null
      selected.value = selected.value.filter(id => id !== room.id)
      invalidateOverview()
      reconcilePageAfterRemoval(rooms.value.length)
      return result
    } })
}
function saveBackupSettings() {
  const data = {
    enabled: backupForm.enabled,
    interval_minutes: Number(backupForm.interval_minutes),
    retention_count: Number(backupForm.retention_count),
  }
  if (!Number.isInteger(data.interval_minutes) || data.interval_minutes < 15 || data.interval_minutes > 43200) {
    backupError.value = '备份周期必须是 15–43200 分钟的整数'; return
  }
  if (!Number.isInteger(data.retention_count) || data.retention_count < 1 || data.retention_count > 365) {
    backupError.value = '保留数量必须是 1–365 的整数'; return
  }
  backupError.value = ''
  ask({
    title: '保存数据库备份设置',
    description: `${data.enabled ? '启用' : '停用'}定时备份，每 ${data.interval_minutes} 分钟触发一次，保留最近 ${data.retention_count} 份为可恢复备份。`,
    note: '备份先 gzip 压缩，再使用独立密钥加密后上传图床；服务器不保存明文数据库备份或备份密钥。超出保留数的记录只标记归档，不自动删除远端密文。',
    successMessage: `备份策略已更新：${data.enabled ? `每 ${data.interval_minutes} 分钟运行一次` : '定时备份已停用'}`,
    run: async () => {
      const settings = await adminApi.saveBackupSettings(data)
      backupSettings.value = settings
      Object.assign(backupForm, {
        enabled: settings.enabled,
        interval_minutes: settings.interval_minutes,
        retention_count: settings.retention_count,
      })
      return { affected: 0 }
    },
  })
}
function runBackupNow() {
  ask({
    title: '立即创建加密备份',
    description: '创建一份完整数据库备份任务：一致性导出、gzip 压缩、libsodium 加密、上传图床并回下载校验。',
    note: '任务会进入后台队列，由独立 Workerman 调度进程执行，不阻塞当前聊天/通话进程；执行前必须已配置备份加密密钥。',
    successMessage: result => `备份任务 #${Number((result as Record<string, unknown> | null)?.id || 0)} 已进入队列，完成后会自动更新本页状态`,
    run: async () => {
      const created = await adminApi.runBackup()
      const row: AdminBackupJob = {
        id: created.id,
        trigger_type: created.trigger_type,
        status: created.status,
        requested_by: session.value?.id ?? null,
        attempts: 0,
        file_name: null,
        object_url: null,
        size_bytes: null,
        sha256: null,
        plain_sha256: null,
        key_version: null,
        stats: null,
        verified_at: null,
        started_at: null,
        finished_at: null,
        error_message: null,
        create_time: created.created_at,
        verified: false,
        retained: true,
      }
      if (page.value === 1) backups.value = [row, ...backups.value.filter(item => item.id !== row.id)]
      total.value += 1
      loadedTabs.backups = true
      scheduleBackupPoll()
      return { affected: 0, id: row.id }
    },
  })
}
function verifyBackup(row: AdminBackupJob) {
  ask({
    title: '重新校验远端备份',
    description: `下载备份 #${row.id} 的密文，核对 SHA-256，再解密和解压校验数据库明文摘要。`,
    note: `${row.file_name || '备份文件'} · ${formatBytes(row.size_bytes)} · 需要当前版本对应的备份密钥可用。`,
    successMessage: `备份 #${row.id} 已重新校验通过，任务行已同步更新`,
    run: async () => {
      const result = await adminApi.verifyBackup(row.id)
      row.verified = Boolean(result.verified)
      row.verified_at = result.verified_at
      if (result.sha256) row.sha256 = result.sha256
      return { affected: 0 }
    },
  })
}
function downloadRecoveryPackage(row: AdminBackupJob) {
  const required = `导出恢复包 #${row.id}`
  ask({
    title: '下载本地恢复包',
    description: `从备份 #${row.id} 生成可移植的本地恢复文件（.sql.gz）。`,
    detail: text({
      文件: row.file_name || `备份 #${row.id}`,
      大小: formatBytes(row.size_bytes),
      密文校验值: row.sha256 || '—',
    }),
    note: '服务器会先回下载密文、核对 SHA-256、解密并验证数据库摘要，再通过 HTTPS 返回压缩 SQL。'
      + '该文件仅保存到当前设备，不会覆盖线上数据库。恢复包包含数据库内容，请妥善保管。',
    required,
    confirmLabel: `输入“${required}”以确认`,
    submitLabel: '下载恢复包',
    successMessage: `恢复包 #${row.id} 已开始下载，请妥善保存到离线安全位置`,
    run: async () => {
      const download = await adminApi.downloadBackupRecovery(row.id, required)
      saveRecoveryFile(download)
      return null
    },
  })
}
watch(tab, () => {
  mobileNavOpen.value = false
  const next = defaults()
  Object.assign(filters, next)
  Object.assign(appliedFilters, next)
  if (tab.value === 'tokens' && pendingTokenUserFilter) {
    filters.user_id = String(pendingTokenUserFilter)
    filters.state = 'all'
    appliedFilters.user_id = String(pendingTokenUserFilter)
    appliedFilters.state = 'all'
  }
  pendingTokenUserFilter = null
  selected.value = []
  closeDetail()
  backupError.value = ''
  stopBackupPoll()
  if (page.value !== 1) page.value = 1
  else scheduleDataLoad()
})
watch(page, () => {
  selected.value = []
  scheduleDataLoad()
})
watch(pageSize, () => {
  selected.value = []
  if (page.value !== 1) page.value = 1
  else scheduleDataLoad()
})
onMounted(() => {
  initDarkMode()
  void checkSession()
})
onUnmounted(() => {
  alive = false
  ++listSeq
  ++sessionSeq
  ++detailSeq
  stopDataLoadTimer()
  stopBackupPoll()
})
</script>

<template>
  <main class="admin-page" :class="{ 'is-nav-open': mobileNavOpen }">
    <button
      v-if="mobileNavOpen"
      type="button"
      class="nav-backdrop"
      aria-label="关闭管理导航"
      @click="mobileNavOpen = false"
    />

    <aside id="admin-sidebar" class="admin-sidebar" aria-label="管理后台导航">
      <div class="sidebar-brand">
        <span class="brand-mark" aria-hidden="true"><font-awesome-icon :icon="faShieldHalved" /></span>
        <div>
          <strong>聊天室</strong>
          <small>运营管理控制台</small>
        </div>
        <button type="button" class="sidebar-close" aria-label="关闭侧边导航" @click="mobileNavOpen = false">
          <font-awesome-icon :icon="faTimes" />
        </button>
      </div>

      <div class="sidebar-account" :class="{ 'is-online': auth === 'allowed' }">
        <span class="account-avatar" aria-hidden="true">{{ (session?.nick_name || '管').slice(0, 1) }}</span>
        <span class="account-copy">
          <strong>{{ session?.nick_name || '管理员' }}</strong>
          <small>{{ session ? `账号 ID ${session.id}` : '正在验证身份…' }}</small>
        </span>
        <span class="account-state" :title="auth === 'allowed' ? '管理会话已连接' : '等待权限验证'" />
      </div>

      <nav class="admin-nav">
        <section v-for="group in tabGroups" :key="group.label" class="nav-group">
          <p class="nav-group__label">{{ group.label }}</p>
          <button
            v-for="item in group.items"
            :key="item.key"
            type="button"
            class="nav-item"
            :class="{ 'is-active': tab === item.key }"
            :aria-current="tab === item.key ? 'page' : undefined"
            :disabled="busy || auth !== 'allowed'"
            @click="selectTab(item.key)"
          >
            <span class="nav-item__icon" aria-hidden="true"><font-awesome-icon :icon="item.icon" /></span>
            <span class="nav-item__label">{{ item.label }}</span>
            <font-awesome-icon v-if="tab === item.key" class="nav-item__chevron" :icon="faChevronRight" aria-hidden="true" />
          </button>
        </section>
      </nav>

      <div class="sidebar-footer">
        <div class="sidebar-security">
          <span class="sidebar-security__icon" aria-hidden="true"><font-awesome-icon :icon="faCheckCircle" /></span>
          <span><strong>安全会话</strong><small>Bearer 鉴权与审计已启用</small></span>
        </div>
        <button type="button" class="sidebar-link" :aria-pressed="isDarkMode" @click="toggleTheme">
          <font-awesome-icon :icon="isDarkMode ? faSun : faMoon" aria-hidden="true" />
          <span>{{ isDarkMode ? '切换浅色模式' : '切换深色模式' }}</span>
        </button>
        <RouterLink class="sidebar-link" to="/">
          <font-awesome-icon :icon="faArrowLeft" aria-hidden="true" />
          <span>返回聊天室</span>
        </RouterLink>
      </div>
    </aside>

    <section class="admin-workspace">
      <header class="admin-topbar">
        <button
          type="button"
          class="mobile-menu-btn"
          aria-label="打开管理导航"
          aria-controls="admin-sidebar"
          :aria-expanded="mobileNavOpen"
          @click="mobileNavOpen = true"
        >
          <font-awesome-icon :icon="faBars" />
        </button>
        <div class="page-heading">
          <span class="page-eyebrow">ADMIN WORKSPACE</span>
          <h1>{{ currentTab.label }}</h1>
          <p>{{ currentTab.description }}</p>
        </div>
        <div class="topbar-actions">
          <button class="btn icon-label" type="button" :disabled="loading || refreshing || busy || auth !== 'allowed'" @click="refreshCurrent">
            <font-awesome-icon :icon="faRefresh" :class="{ 'is-spin': loading || refreshing }" aria-hidden="true" />
            <span>刷新</span>
          </button>
          <button class="btn icon-label" type="button" :aria-pressed="isDarkMode" @click="toggleTheme">
            <font-awesome-icon :icon="isDarkMode ? faSun : faMoon" aria-hidden="true" />
            <span>{{ isDarkMode ? '浅色' : '深色' }}</span>
          </button>
          <RouterLink class="btn icon-label topbar-chat-link" to="/">
            <font-awesome-icon :icon="faRightFromBracket" aria-hidden="true" />
            <span>聊天室</span>
          </RouterLink>
        </div>
      </header>

      <section v-if="auth !== 'allowed'" class="auth-panel" aria-live="polite">
        <div class="auth-card">
          <span class="auth-card__icon" :class="{ 'is-spinning': auth === 'checking' }" aria-hidden="true">
            <font-awesome-icon :icon="auth === 'checking' ? faRefresh : auth === 'denied' ? faShieldHalved : faTriangleExclamation" />
          </span>
          <template v-if="auth === 'checking'">
            <h2>正在验证管理权限</h2>
            <p>正在确认当前账号与登录状态，请稍候…</p>
          </template>
          <template v-else-if="auth === 'denied'">
            <h2>无管理权限</h2>
            <p>当前会话无法访问后台，请返回聊天室或使用获授权的管理员账号。</p>
            <button class="btn primary" type="button" @click="checkSession">重新验证</button>
          </template>
          <template v-else>
            <h2>暂时无法验证权限</h2>
            <p class="danger" role="alert">{{ authError }}</p>
            <button class="btn primary" type="button" @click="checkSession">重试</button>
          </template>
        </div>
      </section>

      <section v-else class="admin-content" :aria-label="currentTab.label">
        <div v-if="tab === 'messages'" class="bulk-card">
          <div class="bulk-copy">
            <span>已选 <strong>{{ selected.length }}</strong> 条 · 仅当前页</span>
            <small>仅操作当前页勾选记录；永久清理只处理已软删除的消息，不删除存储文件。</small>
          </div>
          <div class="action-group">
            <button class="btn danger-soft" type="button" :disabled="busy || loading || !canDelete" @click="actOnMessages('delete')">
              <font-awesome-icon :icon="faTrash" aria-hidden="true" /><span>软删除</span>
            </button>
            <button class="btn" type="button" :disabled="busy || loading || !canRestore" @click="actOnMessages('restore')">
              <font-awesome-icon :icon="faArrowRotateRight" aria-hidden="true" /><span>恢复</span>
            </button>
            <button v-if="appliedFilters.deleted === 'deleted'" class="btn danger-soft" type="button" :disabled="busy || loading || !canRestore" @click="actOnMessages('purge')">
              <font-awesome-icon :icon="faTrash" aria-hidden="true" /><span>永久清理</span>
            </button>
          </div>
        </div>
        <div v-if="tab === 'tokens'" class="bulk-card">
          <div class="bulk-copy"><span>单 JWT 登录会话 · 凭证原文不会出现在列表中</span><small>{{ tokenNotice }}</small></div>
          <button class="btn danger-soft" type="button" :disabled="busy || loading" @click="cleanupTokens">
            <font-awesome-icon :icon="faTrash" aria-hidden="true" /><span>清理已到期记录</span>
          </button>
        </div>
        <div v-if="tab === 'users'" class="info-strip">
          <font-awesome-icon :icon="faLock" aria-hidden="true" />
          <span>“撤销全部登录令牌”会让该用户当前所有设备退出，不可对当前管理员自己执行。{{ tokenNotice }}</span>
        </div>

        <form v-if="tab !== 'overview' && tab !== 'events' && tab !== 'backups'" class="filter-card" @submit.prevent="applyFilters">
          <fieldset class="filters" :disabled="busy || loading">
            <label v-if="tab !== 'tokens'" class="field keyword">
              <span>关键词</span><input v-model="filters.keyword" type="search" placeholder="搜索昵称、内容或房间" />
            </label>
            <label v-if="tab === 'messages'" class="field">
              <span>房间 ID</span><input v-model="filters.room_id" inputmode="numeric" placeholder="全部房间" />
            </label>
            <label v-if="tab === 'messages'" class="field">
              <span>发送者 ID</span><input v-model="filters.user_id" inputmode="numeric" placeholder="全部发送者" />
            </label>
            <label v-if="tab === 'messages'" class="field">
              <span>删除者 ID</span><input v-model="filters.deleted_by" inputmode="numeric" placeholder="全部删除者" />
            </label>
            <label v-if="tab === 'tokens'" class="field">
              <span>用户 ID</span><input v-model="filters.user_id" inputmode="numeric" placeholder="全部用户" />
            </label>
            <label v-if="tab === 'users'" class="field">
              <span>用户 ID</span><input v-model="filters.id" inputmode="numeric" placeholder="全部用户" />
            </label>
            <label v-if="tab === 'users'" class="field">
              <span>账号角色</span>
              <V2Select v-model="filters.role" class="admin-select" :options="userRoleOptions" aria-label="账号角色" />
            </label>
            <template v-if="tab === 'messages'">
              <label class="field">
                <span>消息类型</span>
                <V2Select v-model="filters.type" class="admin-select" :options="messageTypeOptions" aria-label="消息类型" />
              </label>
              <label class="field">
                <span>消息状态</span>
                <V2Select v-model="filters.deleted" class="admin-select" :options="messageStatusOptions" aria-label="消息状态" />
              </label>
              <label class="field">
                <span>删除来源</span>
                <V2Select v-model="filters.deleteSource" class="admin-select" :options="deleteSourceOptions" aria-label="删除来源" />
              </label>
              <label class="field">
                <span>开始日期</span><input v-model="filters.from" type="date" :max="filters.to || undefined" />
              </label>
              <label class="field">
                <span>结束日期</span><input v-model="filters.to" type="date" :min="filters.from || undefined" />
              </label>
            </template>
            <template v-if="tab === 'tokens'">
              <label class="field">
                <span>会话状态</span>
                <V2Select v-model="filters.state" class="admin-select" :options="tokenStateOptions" aria-label="JWT 会话状态" />
              </label>
            </template>
            <div class="filter-actions">
              <span v-if="filtersDirty" class="filter-dirty">筛选已修改，点击“应用筛选”后更新表格</span>
              <button class="btn primary" type="submit"><font-awesome-icon icon="search" aria-hidden="true" /><span>应用筛选</span></button>
              <button class="btn" type="button" @click="resetFilters"><font-awesome-icon :icon="faArrowRotateRight" aria-hidden="true" /><span>重置</span></button>
            </div>
          </fieldset>
        </form>

        <div v-if="loading && !hasCurrentData" class="page-state" role="status">
          <font-awesome-icon :icon="faRefresh" class="is-spin" aria-hidden="true" />
          <p>正在加载管理数据…</p>
        </div>
        <div v-else-if="loadError && !hasCurrentData" class="page-state error-state">
          <font-awesome-icon :icon="faTriangleExclamation" aria-hidden="true" />
          <p class="danger" role="alert">{{ loadError }}</p>
          <button class="btn primary" type="button" @click="refreshCurrent">重试</button>
        </div>

        <template v-else>
          <p v-if="loadError" class="alert-row danger" role="alert">
            <font-awesome-icon :icon="faTriangleExclamation" aria-hidden="true" />
            <span>后台同步失败，当前仍显示上次数据：{{ loadError }}</span>
            <button class="btn small" type="button" @click="refreshCurrent">重试</button>
          </p>
          <template v-if="tab === 'overview'">
            <div v-if="overview" class="metrics">
              <article v-for="metric in metrics" :key="metric.key" class="metric" :class="`tone-${metric.tone}`">
                <span class="metric__icon" aria-hidden="true"><font-awesome-icon :icon="metric.icon" /></span>
                <span class="metric__copy">
                  <span>{{ metric.label }}</span>
                  <strong>{{ overview[metric.key].toLocaleString('zh-CN') }}</strong>
                </span>
              </article>
            </div>
            <div v-else class="page-state muted">暂无概览数据</div>
            <div class="info-strip overview-strip">
              <font-awesome-icon :icon="faShieldHalved" aria-hidden="true" />
              <span>数据来自服务端实时查询。管理操作全部写入审计记录，涉及删除或封禁的操作均需再次确认。</span>
            </div>
          </template>

          <template v-else-if="tab === 'backups'">
            <div v-if="backupSettings" class="backup-summary">
              <article class="backup-stat" :class="backupSettings.encryption_configured ? 'is-success' : 'is-danger'">
                <span class="backup-stat__icon" aria-hidden="true"><font-awesome-icon :icon="faShieldHalved" /></span>
                <span>
                  <small>加密密钥</small>
                  <strong>{{ backupSettings.encryption_configured ? '安全配置完成' : '密钥未配置' }}</strong>
                  <small>{{ backupSettings.encryption_configured ? 'libsodium secretstream 已启用' : '禁止创建未加密备份' }}</small>
                </span>
              </article>
              <article class="backup-stat" :class="backupSettings.enabled ? 'is-success' : 'is-neutral'">
                <span class="backup-stat__icon" aria-hidden="true"><font-awesome-icon :icon="backupSettings.enabled ? faCheckCircle : faClockRotateLeft" /></span>
                <span>
                  <small>自动调度</small>
                  <strong>{{ backupSettings.enabled ? '定时运行中' : '当前已停用' }}</strong>
                  <small>独立 Workerman 调度进程</small>
                </span>
              </article>
              <article class="backup-stat" :class="backupSettings.last_status === 'success' ? 'is-success' : backupSettings.last_status === 'failed' ? 'is-danger' : 'is-neutral'">
                <span class="backup-stat__icon" aria-hidden="true"><font-awesome-icon :icon="backupSettings.last_status === 'failed' ? faTriangleExclamation : faCircleCheck" /></span>
                <span>
                  <small>最近结果</small>
                  <strong>{{ backupSettings.last_status ? backupStatus(backupSettings.last_status) : '尚无记录' }}</strong>
                  <small>{{ time(backupSettings.last_run_at ?? null) }}</small>
                </span>
              </article>
              <article class="backup-stat is-neutral">
                <span class="backup-stat__icon" aria-hidden="true"><font-awesome-icon :icon="faDatabase" /></span>
                <span>
                  <small>下次定时</small>
                  <strong>{{ backupSettings.enabled ? time(backupSettings.next_run_at ?? null) : '等待启用' }}</strong>
                  <small>保留最近 {{ backupSettings.retention_count }} 份</small>
                </span>
              </article>
            </div>

            <section v-if="backupSettings" class="backup-panel" aria-label="数据库备份设置">
              <div class="card-heading">
                <span class="card-heading__icon" aria-hidden="true"><font-awesome-icon :icon="faDatabase" /></span>
                <span>
                  <strong>自动备份策略</strong>
                  <small>修改后会在当前容器重建或重启时继续保留</small>
                </span>
                <span class="status-pill" :class="backupSettings.enabled ? 'is-success' : 'is-neutral'">{{ backupSettings.enabled ? '已启用' : '已停用' }}</span>
              </div>
              <p v-if="backupSettings.last_error" class="alert-row danger" role="alert">
                <font-awesome-icon :icon="faTriangleExclamation" aria-hidden="true" /><span>最近错误：{{ backupSettings.last_error }}</span>
              </p>
              <p v-if="backupError" class="alert-row danger" role="alert">
                <font-awesome-icon :icon="faTriangleExclamation" aria-hidden="true" /><span>{{ backupError }}</span>
              </p>
              <form @submit.prevent="saveBackupSettings">
                <fieldset class="backup-form" :disabled="busy || loading || !backupSettings">
                  <label class="backup-toggle">
                    <input v-model="backupForm.enabled" type="checkbox" />
                    <span class="backup-toggle__control" aria-hidden="true"><i /></span>
                    <span class="backup-toggle__copy">
                      <strong>启用定时备份</strong>
                      <small>{{ backupForm.enabled ? '后台会按周期自动创建并校验新的加密备份' : '关闭后仅保留管理员手动备份能力' }}</small>
                    </span>
                  </label>
                  <label class="field">
                    <span>备份周期</span>
                    <span class="input-suffix"><input v-model.number="backupForm.interval_minutes" type="number" min="15" max="43200" step="1" required /><em>分钟</em></span>
                  </label>
                  <label class="field">
                    <span>保留最近份数</span>
                    <span class="input-suffix"><input v-model.number="backupForm.retention_count" type="number" min="1" max="365" step="1" required /><em>份</em></span>
                  </label>
                  <div class="backup-form__actions">
                    <button class="btn primary" type="submit" :disabled="busy || loading || !backupSettings">
                      <font-awesome-icon :icon="faSave" aria-hidden="true" /><span>保存设置</span>
                    </button>
                    <button class="btn" type="button" :disabled="busy || loading || !backupSettings.encryption_configured" @click="runBackupNow">
                      <font-awesome-icon :icon="faPlusCircle" aria-hidden="true" /><span>立即执行一次</span>
                    </button>
                  </div>
                </fieldset>
              </form>
              <div class="info-strip backup-policy">
                <font-awesome-icon :icon="faLock" aria-hidden="true" />
                <span>数据库先导出并以 gzip + libsodium secretstream 加密后上传图床，密钥只保存在服务器受保护文件中，不写入数据库或返回浏览器。超出保留数的旧任务只标记归档，不自动删除远端密文。</span>
              </div>
            </section>
          </template>

          <div v-if="tab === 'overview'" />
          <div v-else-if="!total" class="page-state muted">
            <font-awesome-icon :icon="tab === 'backups' ? faDatabase : faCircleCheck" aria-hidden="true" />
            <p>{{ tab === 'backups' ? '尚无备份任务，可点击“立即执行一次”' : '没有符合条件的记录' }}</p>
          </div>
          <div v-else class="table-card">
            <div v-if="tab === 'backups'" class="card-heading table-heading">
              <span class="card-heading__icon" aria-hidden="true"><font-awesome-icon :icon="faCloudArrowDown" /></span>
              <span>
                <strong>备份任务记录</strong>
                <small>可打开加密密文、重新校验，或生成用于本地恢复的 .sql.gz</small>
              </span>
            </div>
            <div class="table-scroll" tabindex="0" role="region" aria-label="管理数据表，可水平滚动">
              <table v-if="tab === 'messages'">
                <thead>
                  <tr>
                    <th><label class="check"><input type="checkbox" :checked="allSelected" :indeterminate="selected.length > 0 && !allSelected" :disabled="busy" aria-label="选择当前页全部消息" @change="selectPage" /></label></th>
                    <th>ID / 状态 / 删除人</th><th>房间 / 发送者</th><th>类型 / 内容</th><th>时间 / 已读</th><th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in messages" :key="row.id">
                    <td><label class="check"><input v-model="selected" type="checkbox" :value="row.id" :disabled="busy" :aria-label="`选择消息 ${row.id}`" /></label></td>
                    <td>
                      <strong class="row-id">#{{ row.id }}</strong>
                      <span class="status-pill" :class="isDeleted(row) ? 'is-danger' : 'is-success'">{{ deleteSourceLabel(row) }}</span>
                      <small v-if="isDeleted(row)">{{ deleterLabel(row) }}</small>
                    </td>
                    <td><span class="clip">{{ row.room_name }} · {{ row.room_id }}</span><small class="clip">{{ row.nick_name }} · {{ row.user_id }}</small></td>
                    <td><small>{{ messageType(row.message_type) }}</small><span class="clip">{{ text(row.content).slice(0, 120) }}</span></td>
                    <td>{{ time(row.create_time) }}<small>已读 {{ row.read_count }}<template v-if="isDeleted(row)"> · 删除于 {{ time(row.delete_time) }}</template></small></td>
                    <td><button class="btn small" type="button" :disabled="busy" @click="detailMessage = row; detailMode = 'message'"><font-awesome-icon :icon="faEye" aria-hidden="true" /><span>详情</span></button></td>
                  </tr>
                </tbody>
              </table>
              <table v-else-if="tab === 'users'" class="users-table">
                <thead><tr><th>用户 / ID</th><th>角色 / 状态 / 封禁</th><th>有效会话 / 最新签发 / 最近使用</th><th>注册时间</th><th>操作</th></tr></thead>
                <tbody>
                  <tr v-for="row in users" :key="row.id">
                    <td><strong class="clip">{{ row.nick_name }}</strong><small>{{ row.id }} {{ row.id === session?.id ? '· 当前账号' : '' }}</small></td>
                    <td>
                      <span class="status-pill" :class="row.role === 'admin' ? 'is-neutral' : 'is-success'">{{ row.role === 'admin' ? '管理员' : '普通用户' }}</span>
                      <span class="status-pill" :class="row.status === 1 ? 'is-success' : 'is-danger'">{{ row.status === 1 ? '启用' : '禁用' }}</span>
                      <small>{{ row.is_ban ? '已封禁' : '未封禁' }}</small>
                    </td>
                    <td>
                      <span class="status-pill" :class="Number(row.active_token_count || 0) > 0 ? 'is-success' : 'is-neutral'">{{ Number(row.active_token_count || 0) }} 个有效会话</span>
                      <template v-if="row.latest_token_ref">
                        <small class="clip">最新签发：会话 #{{ shortRef(row.latest_token_ref, 6, 4) }} · {{ tokenSourceLabel(row.latest_token_source || 'legacy') }}</small>
                        <small>{{ row.latest_token_renewable ? '可自动续签' : '仅历史记录' }} · 签发 {{ time(row.latest_token_issued_at ?? null) }}<template v-if="row.latest_token_current"> · 当前浏览器</template></small>
                        <small v-if="row.recent_token_ref">最近使用：会话 #{{ shortRef(row.recent_token_ref, 6, 4) }} · {{ tokenSourceLabel(row.recent_token_source || 'legacy') }} · {{ row.recent_token_last_seen_at ? time(row.recent_token_last_seen_at) : '尚无实际使用记录' }}<template v-if="row.recent_token_current"> · 当前浏览器</template></small>
                        <small v-else>{{ row.latest_token_last_seen_at ? `最近使用：${time(row.latest_token_last_seen_at)}` : '尚无实际使用记录' }}</small>
                      </template>
                      <small v-else>未登录</small>
                    </td>
                    <td>{{ time(row.create_time) }}</td>
                    <td>
                      <div class="action-group">
                        <button class="btn small" type="button" :disabled="busy" @click="viewUserTokens(row)"><font-awesome-icon :icon="faKey" aria-hidden="true" /><span>查看令牌</span></button>
                        <button class="btn small" type="button" :disabled="busy" @click="detailUser = row; detailMode = 'user'"><font-awesome-icon :icon="faEye" aria-hidden="true" /><span>详情</span></button>
                        <button class="btn small" :class="{ 'danger-soft': row.status === 1 }" type="button" :disabled="busy || (row.status === 1 && row.role === 'admin')" :title="row.status === 1 && row.role === 'admin' ? '请先取消管理员角色再禁用' : ''" @click="changeUserStatus(row)"><font-awesome-icon :icon="faLock" aria-hidden="true" /><span>{{ row.status === 1 ? '禁用' : '启用' }}</span></button>
                        <button class="btn small" type="button" :disabled="busy || row.id === session?.id" @click="changeUserRole(row)"><font-awesome-icon :icon="faShieldHalved" aria-hidden="true" /><span>{{ row.role === 'admin' ? '设为普通用户' : '设为管理员' }}</span></button>
                        <button class="btn small danger-soft" type="button" :disabled="busy || row.id === session?.id" :title="row.id === session?.id ? '不能整批撤销自己的令牌' : '撤销该用户全部有效 JWT 登录会话'" @click="revokeUser(row)"><font-awesome-icon :icon="faKey" aria-hidden="true" /><span>撤销全部登录令牌</span></button>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
              <table v-else-if="tab === 'rooms'">
                <thead><tr><th>房间 / ID</th><th>房主</th><th>属性</th><th>成员 / 消息 / 已删除</th><th>创建时间</th><th>操作</th></tr></thead>
                <tbody>
                  <tr v-for="row in rooms" :key="row.id">
                    <td>
                      <span class="room-name-cell">
                        <V2RoomAvatar :avatar="row.avatar" :name="row.name" :size="30" :radius="9" />
                        <span><strong class="clip">{{ row.name }}</strong><small>ID {{ row.id }}</small></span>
                      </span>
                    </td>
                    <td><span class="clip">{{ row.owner_name }}</span><small>{{ row.owner_id }}</small></td>
                    <td><span class="status-pill" :class="row.status === 1 ? 'is-success' : 'is-danger'">{{ roomStatus(row.status) }}</span><small>{{ row.private ? '私密' : '公开' }} · {{ row.lock ? '锁定' : '未锁定' }} · {{ roomType(row.room_type) }}</small></td>
                    <td><span class="number-pair">{{ row.member_count }} / {{ row.message_count }} / {{ row.deleted_count }}</span><small>成员 / 消息 / 已删除</small></td>
                    <td>{{ time(row.create_time) }}</td>
                    <td><button class="btn small" type="button" :disabled="busy" @click="openRoom(row.id)"><font-awesome-icon :icon="faEye" aria-hidden="true" /><span>详情 / 管理</span></button></td>
                  </tr>
                </tbody>
              </table>
              <table v-else-if="tab === 'tokens'" class="token-table">
                <thead><tr><th>JWT 会话</th><th>用户 / ID</th><th>状态 / 最近使用</th><th>IP / 设备</th><th>签发 / 到期时间</th><th>操作</th></tr></thead>
                <tbody>
                  <tr v-for="row in tokens" :key="row.ref">
                    <td>
                      <strong class="row-id token-ref" :title="row.ref">登录会话 #{{ shortRef(row.session_ref || row.ref, 6, 4) }}</strong>
                      <span class="status-pill" :class="row.source === 'renew' ? 'is-neutral' : 'is-success'">{{ tokenSourceLabel(row.source) }}</span>
                      <small>{{ row.renewable ? '可自动续签' : '仅历史记录' }}</small>
                      <small v-if="row.current" class="token-tag is-current">当前浏览器</small>
                      <small v-else-if="row.latest" class="token-tag is-latest">该账号最新签发</small>
                      <small v-if="row.replaced_by_ref">续签至 {{ shortRef(row.replaced_by_ref) }}</small>
                    </td>
                    <td><span class="clip">{{ row.nick_name }}</span><small>{{ row.user_id }}</small></td>
                    <td>
                      <span class="status-pill" :class="row.effective_status === 'active' ? 'is-success' : (row.renewable || ['renewed', 'refresh_rotated'].includes(String(row.revoked_reason))) ? 'is-neutral' : 'is-danger'">{{ tokenStatusLabel(row) }}</span>
                      <small>{{ row.last_seen_at ? `最近使用 ${time(row.last_seen_at)}` : '尚未记录使用时间' }}</small>
                      <small v-if="row.revoked_reason && !['renewed', 'refresh_rotated'].includes(String(row.revoked_reason))">原因：{{ row.revoked_reason }}</small>
                    </td>
                    <td><code>{{ row.ip || '—' }}</code><small class="clip" :title="row.user_agent || ''">{{ deviceSummary(row.user_agent) }}</small></td>
                    <td>{{ time(row.create_time) }}<small>到期 {{ time(row.expire_time) }}</small></td>
                    <td><button class="btn small danger-soft" type="button" :disabled="busy || (row.effective_status !== 'active' && !row.renewable)" :title="row.effective_status === 'active' || row.renewable ? '立即撤销这个 JWT 会话并停止自动续签' : '该会话已失效'" @click="revokeToken(row)"><font-awesome-icon :icon="faTrash" aria-hidden="true" /><span>撤销会话</span></button></td>
                  </tr>
                </tbody>
              </table>
              <table v-else-if="tab === 'events'">
                <thead><tr><th>ID / 管理员</th><th>操作</th><th>目标类型 / ID</th><th>IP</th><th>时间</th><th>详情</th></tr></thead>
                <tbody>
                  <tr v-for="row in events" :key="row.id">
                    <td><strong class="row-id">#{{ row.id }}</strong><small>管理员 {{ row.admin_id }}</small></td>
                    <td><code>{{ row.action }}</code></td>
                    <td>{{ row.target_type }}<small>{{ row.target_id }}</small></td>
                    <td><code>{{ row.ip || '—' }}</code></td>
                    <td>{{ time(row.create_time) }}</td>
                    <td><button class="btn small" type="button" :disabled="busy" @click="detailEvent = row; detailMode = 'event'"><font-awesome-icon :icon="faEye" aria-hidden="true" /><span>查看</span></button></td>
                  </tr>
                </tbody>
              </table>
              <table v-else-if="tab === 'backups'" class="backup-table">
                <thead><tr><th>ID / 状态</th><th>触发方式</th><th>文件 / 大小</th><th>校验与保留</th><th>时间</th><th>操作</th></tr></thead>
                <tbody>
                  <tr v-for="row in backups" :key="row.id">
                    <td>
                      <strong class="row-id">#{{ row.id }}</strong>
                      <span class="status-pill" :class="row.status === 'success' ? 'is-success' : row.status === 'failed' ? 'is-danger' : 'is-neutral'">{{ backupStatus(row.status) }}</span>
                      <small v-if="row.error_message" class="danger">{{ row.error_message }}</small>
                    </td>
                    <td><span>{{ backupTrigger(row.trigger_type) }}</span><small v-if="row.requested_by">管理员 {{ row.requested_by }}</small><small v-else>自动调度</small></td>
                    <td><span class="clip">{{ row.file_name || '—' }}</span><small>{{ formatBytes(row.size_bytes) }}</small></td>
                    <td>
                      <span class="status-pill" :class="row.verified ? 'is-success' : 'is-neutral'">{{ row.verified ? '三层校验通过' : '未校验' }}</span>
                      <small v-if="row.sha256" class="clip" :title="row.sha256">密文 {{ row.sha256.slice(0, 12) }}…</small>
                      <small v-if="row.status === 'success'">{{ row.retained ? '保留范围内' : '已超出保留数（远端未删）' }} · 密钥 v{{ row.key_version ?? '—' }}</small>
                    </td>
                    <td>{{ time(row.create_time) }}<small v-if="row.finished_at">完成 {{ time(row.finished_at) }}</small><small v-if="row.verified_at">校验 {{ time(row.verified_at) }}</small></td>
                    <td>
                      <div class="action-group backup-actions">
                        <button v-if="row.status === 'success' && row.verified" class="btn small primary" type="button" :disabled="busy || loading" title="解密并下载可在本地恢复的 SQL 压缩包" @click="downloadRecoveryPackage(row)">
                          <font-awesome-icon :icon="faCloudArrowDown" aria-hidden="true" /><span>下载恢复包</span>
                        </button>
                        <a v-if="row.object_url" class="btn small" :href="row.object_url" target="_blank" rel="noopener noreferrer">
                          <font-awesome-icon :icon="faCloudArrowDown" aria-hidden="true" /><span>打开密文</span>
                        </a>
                        <button v-if="row.status === 'success'" class="btn small" type="button" :disabled="busy || loading" @click="verifyBackup(row)">
                          <font-awesome-icon :icon="faSyncAlt" aria-hidden="true" /><span>重新校验</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <footer v-if="tab !== 'overview'" class="pagination" aria-label="分页">
            <span class="muted">{{ loading ? '加载中' : refreshing ? '后台同步中…' : loadError && !hasCurrentData ? '加载失败' : `共 ${total} 条 · 第 ${page} / ${lastPage} 页` }}</span>
            <label class="page-size">每页
              <V2Select v-model.number="pageSize" class="admin-page-size" :options="pageSizeOptions" :disabled="busy" aria-label="每页数量" />
            </label>
            <button class="btn small" :disabled="busy || loading || refreshing || (!!loadError && !hasCurrentData) || page <= 1" @click="page--"><font-awesome-icon :icon="faArrowLeft" aria-hidden="true" /><span>上一页</span></button>
            <button class="btn small" :disabled="busy || loading || refreshing || (!!loadError && !hasCurrentData) || page >= lastPage" @click="page++"><span>下一页</span><font-awesome-icon :icon="faChevronRight" aria-hidden="true" /></button>
          </footer>
        </template>
      </section>
    </section>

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
          <p>{{ detailUser.nick_name }} · ID {{ detailUser.id }} · {{ detailUser.role === 'admin' ? '管理员' : '普通用户' }}</p><p class="muted">状态：{{ detailUser.status === 1 ? '启用' : '禁用' }} · {{ detailUser.is_ban ? '已封禁' : '未封禁' }} · 注册：{{ time(detailUser.create_time) }}</p>
          <h3>签名</h3><pre>{{ text(detailUser.sign) }}</pre><h3>头像地址（纯文本）</h3><pre>{{ text(detailUser.avatar) }}</pre>
        </template>
        <template v-else-if="detailMode === 'event' && detailEvent">
          <p>记录 {{ detailEvent.id }} · 管理员 {{ detailEvent.admin_id }}</p><p>{{ detailEvent.action }} · {{ detailEvent.target_type }} / {{ detailEvent.target_id }}</p><p class="muted">{{ time(detailEvent.create_time) }} · {{ detailEvent.ip }}</p><h3>操作载荷</h3><pre>{{ text(detailEvent.payload) }}</pre>
        </template>
        <template v-else-if="detailMode === 'room'">
          <p v-if="detailLoading" role="status">正在加载房间与关联记录…</p>
          <div v-else-if="detailError"><p class="danger" role="alert">{{ detailError }}</p><button class="btn" @click="openRoom(detailRoomId)">重试</button></div>
          <template v-else-if="detailRoom">
            <div class="room-detail-heading">
              <V2RoomAvatar :avatar="detailRoom.avatar" :name="detailRoom.name" :size="42" :radius="13" />
              <div><strong>{{ detailRoom.name }}</strong><small>房间 ID {{ detailRoom.id }} · 房主 {{ detailRoom.owner_name }}（{{ detailRoom.owner_id }}）</small></div>
            </div>
            <p class="muted">{{ detailRoom.private ? '私密' : '公开' }} · {{ roomType(detailRoom.room_type) }} · {{ roomStatus(detailRoom.status) }} · 创建 {{ time(detailRoom.create_time) }}</p>
            <form class="room-form" @submit.prevent="saveRoom"><fieldset :disabled="busy">
              <div class="room-form-grid">
                <label class="field">房间名称<input v-model="roomEdit.name" required /></label>
                <label class="field">房间简介<textarea v-model="roomEdit.description" rows="3" /></label>
              </div>
              <div class="field">
                <span>房间头像</span>
                <V2RoomAvatarPicker v-model="roomEdit.avatar" :name="roomEdit.name" aria-label="选择房间头像" />
              </div>
              <label class="check"><input v-model="roomEdit.lock" type="checkbox" />锁定房间</label><button class="btn primary" :disabled="busy || !roomEdit.name.trim()">保存设置</button>
            </fieldset></form>
            <h3>关联记录（加载时快照）</h3><dl class="counts"><div v-for="[key, label] in countLabels" :key="key"><dt>{{ label }}</dt><dd>{{ detailRoom.counts[key] }}</dd></div></dl>
            <section class="room-history" aria-label="房间全部聊天记录">
              <div class="room-history-head">
                <div>
                  <h3>全部聊天记录</h3>
                  <p class="muted">共 {{ roomMessageTotal }} 条，包含正常消息和已软删除记录，可直接查看全文。</p>
                </div>
              </div>
              <div class="room-history-filters">
                <label class="field">
                  <span>消息类型</span>
                  <V2Select
                    v-model="roomMessageType"
                    class="admin-select"
                    :options="messageTypeOptions"
                    aria-label="房间消息类型"
                    @update:model-value="reloadRoomMessages"
                  />
                </label>
                <label class="field">
                  <span>消息状态</span>
                  <V2Select
                    v-model="roomMessageStatus"
                    class="admin-select"
                    :options="messageStatusOptions"
                    aria-label="房间消息状态"
                    @update:model-value="reloadRoomMessages"
                  />
                </label>
              </div>
              <p v-if="roomMessageLoading" class="room-history-state">正在加载聊天记录…</p>
              <p v-else-if="roomMessageError" class="room-history-state danger" role="alert">
                {{ roomMessageError }}
                <button type="button" class="btn small" @click="loadRoomMessages()">重试</button>
              </p>
              <div v-else-if="roomMessages.length" class="table-scroll room-history-table-wrap" tabindex="0" role="region" aria-label="房间全部聊天记录，可水平滚动">
                <table class="room-history-table">
                  <thead><tr><th>ID / 状态 / 删除人</th><th>发送者</th><th>类型 / 内容</th><th>时间 / 已读</th><th>操作</th></tr></thead>
                  <tbody>
                    <template v-for="item in roomMessages" :key="item.id">
                      <tr>
                        <td>
                          <strong class="row-id">#{{ item.id }}</strong>
                          <span class="status-pill" :class="isDeleted(item) ? 'is-danger' : 'is-success'">{{ deleteSourceLabel(item) }}</span>
                          <small v-if="isDeleted(item)">{{ deleterLabel(item) }}</small>
                        </td>
                        <td>{{ item.nick_name || '未知用户' }}<small>ID {{ item.user_id }}</small></td>
                        <td><small>{{ messageType(item.message_type) }}</small><span class="clip">{{ text(item.content).slice(0, 100) }}</span></td>
                        <td>{{ time(item.create_time) }}<small>已读 {{ item.read_count }}</small></td>
                        <td>
                          <button type="button" class="btn small" :aria-expanded="expandedRoomMessageId === item.id" @click="expandedRoomMessageId = expandedRoomMessageId === item.id ? null : item.id">
                            {{ expandedRoomMessageId === item.id ? '收起' : '全文' }}
                          </button>
                        </td>
                      </tr>
                      <tr v-if="expandedRoomMessageId === item.id" class="room-history-detail">
                        <td colspan="5">
                          <pre>{{ text(item.content) }}</pre>
                          <p v-if="item.file_info" class="muted">文件 / 媒体元数据：{{ text(item.file_info) }}</p>
                          <p v-if="item.extra_data" class="muted">扩展数据：{{ text(item.extra_data) }}</p>
                        </td>
                      </tr>
                    </template>
                  </tbody>
                </table>
              </div>
              <p v-else class="room-history-state">没有符合条件的聊天记录</p>
              <div v-if="roomMessageTotal > 8" class="pagination room-history-pager">
                <span class="muted">第 {{ roomMessagePage }} / {{ roomMessageLastPage }} 页 · 共 {{ roomMessageTotal }} 条</span>
                <button type="button" class="btn small" :disabled="roomMessageLoading || roomMessagePage <= 1" @click="changeRoomMessagePage(-1)">上一页</button>
                <button type="button" class="btn small" :disabled="roomMessageLoading || roomMessagePage >= roomMessageLastPage" @click="changeRoomMessagePage(1)">下一页</button>
              </div>
            </section>
            <h3>成员</h3><div v-if="detailRoom.members.length" class="table-scroll" tabindex="0" role="region" aria-label="房间成员，可水平滚动"><table><thead><tr><th>用户 / ID</th><th>状态</th><th>加入时间</th><th>操作</th></tr></thead><tbody><tr v-for="member in detailRoom.members" :key="member.user_id"><td>{{ member.nick_name }}<small>{{ member.user_id }}</small></td><td>{{ member.status === 1 ? '在房' : '已离开' }}</td><td>{{ time(member.join_time) }}</td><td><button class="btn danger-soft small" :disabled="busy" @click="removeRoomMember(member)"><font-awesome-icon :icon="faTrash" aria-hidden="true" /><span>移除</span></button></td></tr></tbody></table></div><p v-else class="muted">暂无成员</p>
            <h3 class="danger">删除房间</h3><p class="muted">连带删除消息、已读、成员、亲密度、K 歌会话及录音记录。不删除用户、全局曲库与收藏或物理文件。</p><button class="btn danger-soft" :disabled="busy" @click="deleteRoom"><font-awesome-icon :icon="faTrash" aria-hidden="true" /><span>永久删除此房间</span></button>
          </template>
        </template>
      </div>
      <template #footer><button class="btn" :disabled="busy" @click="closeDetail">关闭</button></template>
    </a-modal>
    <a-modal :open="!!confirmation" :title="confirmation?.twoStep ? `${confirmation.title} · ${confirmStep}/2` : confirmation?.title" :get-container="false" wrap-class-name="admin-modal" :closable="!busy" :mask-closable="false" :keyboard="!busy" transition-name="" mask-transition-name="" @cancel="cancelConfirm">
      <div v-if="confirmation" class="admin-dialog">
        <p>{{ confirmation.description }}</p><pre v-if="confirmation.detail">{{ confirmation.detail }}</pre><p :class="confirmation.danger ? 'danger' : 'muted'">{{ confirmation.note }}</p>
        <div v-if="confirmChoices.length" class="confirm-choices" role="group" aria-label="关联数据清理选项">
          <div class="confirm-choices__head">
            <strong>选择一并清理的关联数据</strong>
            <small>{{ confirmation.choicesHint || '未勾选的关联数据会保留，不会自动清理。' }}</small>
          </div>
          <label v-for="choice in confirmChoices" :key="choice.key" class="confirm-choice" :class="{ 'is-disabled': choice.disabled }">
            <input
              type="checkbox"
              :checked="choice.checked"
              :disabled="busy || choice.disabled"
              @change="toggleConfirmationChoice(choice.key, ($event.target as HTMLInputElement).checked)"
            />
            <span class="confirm-choice__copy">
              <strong>{{ choice.label }}</strong>
              <small v-if="choice.description">{{ choice.description }}</small>
            </span>
            <em v-if="choice.count !== undefined">{{ choice.count }} 条</em>
          </label>
        </div>
        <template v-if="confirmation.twoStep && confirmStep === 2"><h3 class="danger">最后确认：此操作无法撤销</h3><p>将永久删除以上消息及勾选的关联记录，不删除外部存储文件。</p></template>
        <label v-if="confirmation.required && (!confirmation.twoStep || confirmStep === 2)" class="field">
          {{ confirmation.confirmLabel || (confirmation.twoStep ? '输入“永久删除”以确认' : `输入完整房间 ID：${confirmation.required}`) }}
          <input v-model="confirmInput" :disabled="busy" autocomplete="off" :inputmode="confirmation.required && /^\d+$/.test(confirmation.required) ? 'numeric' : 'text'" @keyup.enter="performAction" />
        </label>
        <p v-if="actionError" class="danger" role="alert">{{ actionError }}</p>
      </div>
      <template #footer><div class="actions confirm-actions"><button class="btn" :disabled="busy" @click="cancelConfirm">取消</button><button class="btn" :class="confirmation?.danger ? 'destructive' : 'primary'" :disabled="busy || !confirmReady" @click="performAction"><font-awesome-icon v-if="confirmation?.submitLabel" :icon="faDownload" aria-hidden="true" /><span>{{ busy ? '处理中…' : confirmation?.submitLabel || (confirmation?.twoStep && confirmStep === 1 ? '继续永久删除' : confirmation?.danger ? '确认执行' : '确认保存') }}</span></button></div></template>
    </a-modal>
  </main>
</template>

<style scoped lang="scss">
@use '@/styles/variables.scss' as *;

.admin-page {
  --admin-frame: #F4F4F2;
  --admin-canvas: #FFFFFF;
  --admin-surface: #FFFFFF;
  --admin-elevated: #F6F6F4;
  --admin-text: #1C1C1B;
  --admin-text-2: #5F5F5C;
  --admin-text-3: #8E8E89;
  --admin-line: rgba(0, 0, 0, 0.068);
  --admin-line-soft: rgba(0, 0, 0, 0.045);
  --admin-hover: rgba(0, 0, 0, 0.028);
  --admin-accent: #67895A;
  --admin-accent-hover: #5A7A4E;
  --admin-accent-soft: rgba(103, 137, 90, 0.12);
  --admin-accent-ink: #4E6F42;
  --admin-success: #47856A;
  --admin-success-soft: rgba(71, 133, 106, 0.12);
  --admin-danger: #C25151;
  --admin-danger-soft: rgba(194, 81, 81, 0.11);
  --admin-ochre: #A97942;
  --admin-ochre-soft: rgba(169, 121, 66, 0.12);
  --admin-slate: #4F687D;
  --admin-slate-soft: rgba(79, 104, 125, 0.11);
  --admin-shadow: 0 10px 28px rgba(0, 0, 0, 0.11);
  --admin-font: "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  position: relative;
  display: grid;
  grid-template-columns: 252px minmax(0, 1fr);
  width: 100%;
  height: 100vh;
  height: 100dvh;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--admin-frame);
  color: var(--admin-text);
  font-family: var(--admin-font);
  font-size: $font-size-sm;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
  -webkit-tap-highlight-color: transparent;

  h1, h2, h3, p { margin: 0; }
  h1, h2, h3 { color: var(--admin-text); font-weight: $font-weight-semibold; }
  small { color: var(--admin-text-3); font-size: $font-size-xs; }
  .muted { color: var(--admin-text-3); }
  .danger { color: var(--admin-danger); }
  button, input, textarea, a {
    font: inherit;
    &:focus-visible { outline: 2px solid var(--admin-accent); outline-offset: 2px; }
  }
  fieldset { min-width: 0; margin: 0; padding: 0; border: 0; }
  input:not([type='checkbox']), textarea {
    width: 100%;
    min-width: 0;
    min-height: 40px;
    padding: 0 11px;
    border: 1px solid var(--admin-line);
    border-radius: 10px;
    background: var(--admin-surface);
    color: var(--admin-text);
    transition: border-color 140ms ease, box-shadow 140ms ease, background-color 140ms ease;
    &::placeholder { color: var(--admin-text-3); }
    &:hover:not(:disabled) { border-color: rgba(0, 0, 0, 0.14); }
    &:focus { border-color: var(--admin-accent); box-shadow: 0 0 0 3px var(--admin-accent-soft); outline: none; }
    &:disabled { opacity: 0.55; cursor: not-allowed; }
  }
  textarea { padding-top: 9px; padding-bottom: 9px; resize: vertical; }
  input[type='checkbox'] { width: 16px; height: 16px; accent-color: var(--admin-accent); }
  code {
    padding: 2px 6px;
    border-radius: 6px;
    background: rgba(0, 0, 0, 0.045);
    color: var(--admin-text-2);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12px;
  }
}

.admin-sidebar {
  position: relative;
  z-index: 20;
  display: flex;
  flex-direction: column;
  width: 252px;
  min-width: 0;
  height: 100%;
  padding: 18px 12px 14px;
  overflow-y: auto;
  background: var(--admin-frame);
}

.sidebar-brand {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 2px 8px 18px;

  > div {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  strong { font-size: 16px; font-weight: 650; letter-spacing: 0.02em; }
  small { margin-top: 1px; white-space: nowrap; }
}

.brand-mark {
  display: grid;
  flex: 0 0 38px;
  width: 38px;
  height: 38px;
  place-items: center;
  border-radius: 12px;
  background: var(--admin-accent);
  color: #fff;
  box-shadow: 0 4px 12px rgba(103, 137, 90, 0.2);

  svg { width: 18px; height: 18px; }
}

.sidebar-close,
.mobile-menu-btn {
  display: none;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--admin-text-2);
  cursor: pointer;

  &:hover { background: var(--admin-hover); color: var(--admin-text); }
}

.sidebar-account {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 2px 18px;
  padding: 10px;
  border: 1px solid var(--admin-line-soft);
  border-radius: 13px;
  background: rgba(255, 255, 255, 0.58);

  &.is-online .account-state { background: var(--admin-success); box-shadow: 0 0 0 3px var(--admin-success-soft); }
}

.account-avatar {
  display: grid;
  flex: 0 0 34px;
  width: 34px;
  height: 34px;
  place-items: center;
  border-radius: 10px;
  background: var(--admin-accent-soft);
  color: var(--admin-accent-ink);
  font-weight: 650;
}

.account-copy {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
  small { margin-top: 1px; }
}

.account-state {
  flex: 0 0 7px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--admin-text-3);
}

.admin-nav {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.nav-group {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.nav-group__label {
  padding: 0 12px 6px;
  color: var(--admin-text-3);
  font-size: 10.5px;
  font-weight: 650;
  letter-spacing: 0.12em;
}

.nav-item {
  display: flex;
  align-items: center;
  width: 100%;
  min-height: 42px;
  gap: 10px;
  padding: 5px 10px;
  border: 0;
  border-radius: 11px;
  background: transparent;
  color: var(--admin-text-2);
  text-align: left;
  cursor: pointer;
  transition: background-color 130ms ease, color 130ms ease;

  &:hover:not(:disabled) { background: var(--admin-hover); color: var(--admin-text); }
  &:disabled { opacity: 0.5; cursor: not-allowed; }
  &.is-active {
    background: var(--admin-surface);
    color: var(--admin-text);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.035), 0 0 0 1px var(--admin-line-soft);
    font-weight: 600;
    .nav-item__icon { background: var(--admin-accent); color: #fff; }
    .nav-item__chevron { color: var(--admin-accent); }
  }
}

.nav-item__icon {
  display: grid;
  flex: 0 0 29px;
  width: 29px;
  height: 29px;
  place-items: center;
  border-radius: 9px;
  background: var(--admin-hover);
  color: var(--admin-text-2);
  transition: background-color 130ms ease, color 130ms ease;

  svg { width: 13px; height: 13px; }
}

.nav-item__label { flex: 1; font-size: 13px; }
.nav-item__chevron { width: 10px; height: 10px; }

.sidebar-footer {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: auto;
  padding-top: 18px;
}

.sidebar-security {
  display: flex;
  align-items: center;
  gap: 9px;
  margin-bottom: 8px;
  padding: 10px;
  border: 1px solid var(--admin-line-soft);
  border-radius: 11px;
  background: rgba(255, 255, 255, 0.46);

  > span:last-child { display: flex; flex-direction: column; min-width: 0; }
  strong { font-size: 12px; }
  small { margin-top: 1px; font-size: 10.5px; }
}

.sidebar-security__icon {
  display: grid;
  width: 25px;
  height: 25px;
  flex: 0 0 25px;
  place-items: center;
  border-radius: 8px;
  background: var(--admin-success-soft);
  color: var(--admin-success);
  svg { width: 12px; height: 12px; }
}

.sidebar-link {
  display: flex;
  align-items: center;
  width: 100%;
  min-height: 36px;
  gap: 9px;
  padding: 0 10px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--admin-text-2);
  font-size: 12.5px;
  text-align: left;
  text-decoration: none;
  cursor: pointer;

  svg { width: 12px; height: 12px; }
  &:hover { background: var(--admin-hover); color: var(--admin-text); }
}

.admin-workspace {
  display: flex;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  margin: 10px 10px 10px 0;
  overflow: hidden;
  border: 1px solid var(--admin-line);
  border-radius: 18px;
  background: var(--admin-canvas);
}

.admin-topbar {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 16px;
  min-height: 82px;
  padding: 16px 24px;
  border-bottom: 1px solid var(--admin-line-soft);
  background: var(--admin-canvas);
}

.page-heading {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;

  h1 { margin-top: 1px; font-size: 22px; font-weight: 620; letter-spacing: -0.025em; line-height: 1.25; }
  p { margin-top: 3px; overflow: hidden; color: var(--admin-text-3); font-size: 12.5px; text-overflow: ellipsis; white-space: nowrap; }
}

.page-eyebrow {
  color: var(--admin-accent-ink);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.14em;
}

.topbar-actions,
.action-group,
.filter-actions,
.bulk-card,
.pagination {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.topbar-actions { flex: 0 0 auto; justify-content: flex-end; }

.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  min-height: 36px;
  gap: 7px;
  padding: 0 12px;
  border: 1px solid var(--admin-line);
  border-radius: 10px;
  background: var(--admin-surface);
  color: var(--admin-text-2);
  font-size: 12.5px;
  font-weight: 520;
  line-height: 1;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 130ms ease, border-color 130ms ease, color 130ms ease, opacity 130ms ease;

  svg { width: 12px; height: 12px; flex-shrink: 0; }
  &:hover:not(:disabled) { border-color: rgba(0, 0, 0, 0.14); background: var(--admin-elevated); color: var(--admin-text); }
  &:disabled { opacity: 0.42; cursor: not-allowed; }
  &.primary { border-color: transparent; background: var(--admin-accent); color: #fff; font-weight: 600; }
  &.primary:hover:not(:disabled) { border-color: transparent; background: var(--admin-accent-hover); color: #fff; }
  &.danger-soft { border-color: transparent; background: var(--admin-danger-soft); color: var(--admin-danger); }
  &.danger-soft:hover:not(:disabled) { border-color: transparent; background: rgba(194, 81, 81, 0.18); color: var(--admin-danger); }
  &.destructive { border-color: transparent; background: var(--admin-danger); color: #fff; font-weight: 600; }
  &.destructive:hover:not(:disabled) { border-color: transparent; background: #ae4242; color: #fff; }
  &.small { min-height: 31px; gap: 6px; padding: 0 9px; border-radius: 8px; font-size: 11.5px; }
  &.icon-label { padding-inline: 10px; }
}

.admin-content {
  flex: 1;
  min-width: 0;
  min-height: 0;
  padding: 22px 24px 18px;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.info-strip,
.alert-row {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 10px 12px;
  border-radius: 11px;
  font-size: 12.5px;
  line-height: 1.55;
  svg { width: 13px; height: 13px; flex: 0 0 13px; margin-top: 1px; }
}

.info-strip {
  margin: 12px 0;
  background: var(--admin-elevated);
  color: var(--admin-text-2);
  svg { color: var(--admin-accent); }
}

.alert-row {
  margin-bottom: 12px;
  background: var(--admin-danger-soft);
  color: var(--admin-danger);
}

.admin-page .alert-row {
  margin: 12px 0;
}

.bulk-card {
  justify-content: space-between;
  margin-bottom: 12px;
  padding: 11px 13px;
  border: 1px solid var(--admin-line-soft);
  border-radius: 12px;
  background: var(--admin-elevated);
}

.bulk-copy {
  display: flex;
  flex: 1 1 260px;
  flex-direction: column;
  min-width: 0;
  color: var(--admin-text-2);
  font-size: 12.5px;
  strong { color: var(--admin-text); font-size: 14px; }
  small { margin-top: 2px; }
}

.filter-card {
  margin-bottom: 16px;
  padding: 14px;
  border: 1px solid var(--admin-line-soft);
  border-radius: 14px;
  background: var(--admin-elevated);
}

.filters {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  align-items: end;
  gap: 11px;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
  color: var(--admin-text-3);
  font-size: 11.5px;
  font-weight: 520;
}

.admin-select {
  --v2-select-height: 40px;
  --v2-select-radius: 10px;
  --v2-select-bg: var(--admin-surface);
  --v2-select-ink: var(--admin-text);
  --v2-select-border: var(--admin-line);
  --v2-select-border-hover: var(--admin-line-strong);
  --v2-select-focus: var(--admin-accent);
  --v2-select-focus-ring: var(--admin-accent-soft);
  --v2-select-placeholder: var(--admin-text-3);
  --v2-select-icon: var(--admin-text-3);
  --v2-select-padding-x: 11px;
  --v2-select-font-size: #{$font-size-sm};
}

.filter-actions {
  justify-content: flex-start;
  align-self: end;
  min-height: 40px;
}

.filter-dirty {
  flex: 1 0 auto;
  padding: 4px 8px;
  border-radius: 999px;
  background: var(--admin-ochre-soft);
  color: var(--admin-ochre);
  font-size: 10.5px;
  line-height: 1.4;
}

.page-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 9px;
  min-height: 230px;
  padding: 42px 18px;
  color: var(--admin-text-3);
  text-align: center;

  > svg { width: 27px; height: 27px; }
  p { margin: 0; }
}

.error-state > svg { color: var(--admin-danger); }

.metrics {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.metric {
  --metric-fg: var(--admin-accent);
  --metric-bg: var(--admin-accent-soft);
  display: flex;
  align-items: center;
  gap: 13px;
  min-width: 0;
  padding: 17px;
  border: 1px solid var(--admin-line-soft);
  border-radius: 14px;
  background: var(--admin-elevated);

  &.tone-sage { --metric-fg: var(--admin-success); --metric-bg: var(--admin-success-soft); }
  &.tone-slate { --metric-fg: var(--admin-slate); --metric-bg: var(--admin-slate-soft); }
  &.tone-ochre { --metric-fg: var(--admin-ochre); --metric-bg: var(--admin-ochre-soft); }
  &.tone-rose { --metric-fg: var(--admin-danger); --metric-bg: var(--admin-danger-soft); }
}

.metric__icon {
  display: grid;
  flex: 0 0 40px;
  width: 40px;
  height: 40px;
  place-items: center;
  border-radius: 12px;
  background: var(--metric-bg);
  color: var(--metric-fg);
  svg { width: 16px; height: 16px; }
}

.metric__copy {
  display: flex;
  flex-direction: column;
  min-width: 0;
  > span { color: var(--admin-text-3); font-size: 11.5px; }
  strong { margin-top: 2px; font-size: 25px; font-weight: 610; letter-spacing: -0.035em; line-height: 1.1; }
}

.overview-strip { margin-top: 16px; }

.backup-summary {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 11px;
  margin-bottom: 16px;
}

.backup-stat {
  --stat-fg: var(--admin-slate);
  --stat-bg: var(--admin-slate-soft);
  display: flex;
  align-items: flex-start;
  gap: 11px;
  min-width: 0;
  padding: 15px;
  border: 1px solid var(--admin-line-soft);
  border-radius: 14px;
  background: var(--admin-elevated);

  &.is-success { --stat-fg: var(--admin-success); --stat-bg: var(--admin-success-soft); }
  &.is-danger { --stat-fg: var(--admin-danger); --stat-bg: var(--admin-danger-soft); }
  &.is-neutral { --stat-fg: var(--admin-slate); --stat-bg: var(--admin-slate-soft); }

  > span:last-child { display: flex; flex-direction: column; min-width: 0; }
  strong { margin: 2px 0; overflow: hidden; font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }
  small { overflow: hidden; line-height: 1.45; text-overflow: ellipsis; white-space: nowrap; }
}

.backup-stat__icon {
  display: grid;
  flex: 0 0 36px;
  width: 36px;
  height: 36px;
  place-items: center;
  border-radius: 11px;
  background: var(--stat-bg);
  color: var(--stat-fg);
  svg { width: 14px; height: 14px; }
}

.backup-panel {
  margin-bottom: 16px;
  padding: 17px;
  border: 1px solid var(--admin-line-soft);
  border-radius: 16px;
  background: var(--admin-elevated);
}

.card-heading {
  display: flex;
  align-items: center;
  gap: 11px;
  margin-bottom: 14px;

  > span:nth-child(2) { display: flex; flex: 1; flex-direction: column; min-width: 0; }
  strong { font-size: 14px; }
  small { margin-top: 2px; }
}

.card-heading__icon {
  display: grid;
  flex: 0 0 36px;
  width: 36px;
  height: 36px;
  place-items: center;
  border-radius: 11px;
  background: var(--admin-accent-soft);
  color: var(--admin-accent-ink);
  svg { width: 14px; height: 14px; }
}

.status-pill {
  display: inline-flex;
  align-items: center;
  width: fit-content;
  min-height: 22px;
  margin-left: 5px;
  padding: 0 8px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.055);
  color: var(--admin-text-2);
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  vertical-align: middle;

  &.is-success { background: var(--admin-success-soft); color: var(--admin-success); }
  &.is-danger { background: var(--admin-danger-soft); color: var(--admin-danger); }
  &.is-neutral { background: var(--admin-slate-soft); color: var(--admin-slate); }
}

.backup-form {
  display: grid;
  grid-template-columns: minmax(240px, 1.35fr) minmax(145px, 0.7fr) minmax(145px, 0.7fr) auto;
  align-items: end;
  gap: 13px;
}

.backup-toggle {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 59px;
  padding: 10px 11px;
  border: 1px solid var(--admin-line-soft);
  border-radius: 11px;
  background: var(--admin-surface);
  cursor: pointer;

  > input { position: absolute; width: 1px; height: 1px; opacity: 0; }
  > input:focus-visible + .backup-toggle__control { outline: 2px solid var(--admin-accent); outline-offset: 2px; }
  > input:checked + .backup-toggle__control { background: var(--admin-accent); }
  > input:checked + .backup-toggle__control i { transform: translateX(18px); }
}

.backup-toggle__control {
  position: relative;
  display: block;
  flex: 0 0 42px;
  width: 42px;
  height: 24px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.18);
  transition: background-color 150ms ease;

  i {
    position: absolute;
    top: 3px;
    left: 3px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
    transition: transform 150ms ease;
  }
}

.backup-toggle__copy {
  display: flex;
  flex-direction: column;
  min-width: 0;
  strong { font-size: 12.5px; }
  small { margin-top: 1px; line-height: 1.4; }
}

.input-suffix {
  position: relative;
  display: block;
  em {
    position: absolute;
    top: 50%;
    right: 10px;
    color: var(--admin-text-3);
    font-size: 10.5px;
    font-style: normal;
    transform: translateY(-50%);
    pointer-events: none;
  }
  input { padding-right: 46px; }
}

.backup-form__actions { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.backup-policy { margin: 14px 0 0; }

.table-card {
  overflow: hidden;
  border: 1px solid var(--admin-line-soft);
  border-radius: 14px;
  background: var(--admin-surface);
}

.table-heading {
  margin: 0;
  padding: 13px 15px;
  border-bottom: 1px solid var(--admin-line-soft);
  background: var(--admin-elevated);
}

.table-scroll {
  width: 100%;
  max-width: 100%;
  overflow-x: auto;
  overscroll-behavior-x: contain;
}

table {
  width: 100%;
  min-width: 800px;
  border-collapse: collapse;
  text-align: left;
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
}

th, td {
  padding: 12px 13px;
  border-bottom: 1px solid var(--admin-line-soft);
  vertical-align: middle;
}

th {
  background: var(--admin-elevated);
  color: var(--admin-text-3);
  font-size: 10.5px;
  font-weight: 650;
  letter-spacing: 0.035em;
  white-space: nowrap;
}

tbody tr { transition: background-color 120ms ease; }
tbody tr:hover { background: var(--admin-hover); }
tbody tr:last-child td { border-bottom: 0; }
td small { display: block; margin-top: 3px; line-height: 1.45; }
.row-id { margin-right: 2px; font-size: 13px; font-weight: 620; }
.clip {
  display: block;
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.number-pair { font-weight: 550; font-variant-numeric: tabular-nums; }

.backup-table { min-width: 1130px; }
.backup-actions { flex-direction: column; align-items: stretch; min-width: 126px; }
.users-table { min-width: 1080px; }
.token-table { min-width: 1080px; }
.token-ref { display: block; max-width: 210px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.token-tag {
  display: inline-flex;
  width: fit-content;
  margin-top: 4px;
  padding: 2px 6px;
  border-radius: 999px;
  background: var(--admin-accent-soft);
  color: var(--admin-accent-ink) !important;
  font-size: 10px !important;
  font-weight: 600;

  &.is-current { background: var(--admin-slate-soft); color: var(--admin-slate) !important; }
}

.check {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 34px;
  min-height: 34px;
  cursor: pointer;
}

.pagination {
  justify-content: flex-end;
  padding: 14px 2px 0;

  > .muted { margin-right: auto; font-size: 12px; }
}

.page-size {
  display: flex;
  align-items: center;
  gap: 7px;
  color: var(--admin-text-3);
  font-size: 11.5px;
  white-space: nowrap;

  .admin-page-size {
    width: 116px;
    --v2-select-height: 33px;
    --v2-select-radius: 8px;
    --v2-select-bg: var(--admin-surface);
    --v2-select-ink: var(--admin-text);
    --v2-select-border: var(--admin-line);
    --v2-select-icon: var(--admin-text-3);
    --v2-select-font-size: 11.5px;
  }
}

.auth-panel {
  display: grid;
  flex: 1;
  min-height: 0;
  place-items: center;
  padding: 32px;
  overflow-y: auto;
  background: var(--admin-canvas);
}

.auth-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: min(430px, 100%);
  padding: 38px 28px;
  border: 1px solid var(--admin-line-soft);
  border-radius: 20px;
  background: var(--admin-elevated);
  text-align: center;

  h2 { margin-top: 16px; font-size: 19px; }
  p { max-width: 330px; margin: 7px 0 20px; color: var(--admin-text-3); font-size: 13px; }
}

.auth-card__icon {
  display: grid;
  width: 56px;
  height: 56px;
  place-items: center;
  border-radius: 17px;
  background: var(--admin-accent-soft);
  color: var(--admin-accent-ink);
  svg { width: 22px; height: 22px; }
  &.is-spinning svg { animation: admin-spin 0.9s linear infinite; }
}

.is-spin { animation: admin-spin 0.9s linear infinite; }

.admin-dialog {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  max-height: 65vh;
  overflow-y: auto;
  color: var(--admin-text);
  font-family: var(--admin-font);
  font-size: 13px;
  font-variant-numeric: tabular-nums;

  p { overflow-wrap: anywhere; }
  h3 { margin-top: 5px; font-size: 13px; }
  pre {
    margin: 0;
    padding: 13px;
    overflow-wrap: anywhere;
    border: 1px solid var(--admin-line-soft);
    border-radius: 10px;
    background: var(--admin-elevated);
    color: var(--admin-text);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11.5px;
    line-height: 1.55;
    white-space: pre-wrap;
  }
}

.room-form fieldset {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 12px;
  .check, .btn { align-self: flex-start; }
}

.room-form-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 11px;
}

.room-detail-heading {
  display: flex;
  align-items: center;
  gap: 12px;

  > div {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }
  strong { font-size: 15px; overflow-wrap: anywhere; }
}

.room-name-cell {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;

  > span:last-child {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
}

.room-history {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--admin-line-soft);
  border-radius: 12px;
  background: var(--admin-elevated);
}

.room-history-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;

  > div {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }
}

.room-history-filters {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.room-history-state {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 82px;
  padding: 14px 10px;
  color: var(--admin-text-3);
  text-align: center;
}

.room-history-table-wrap {
  border: 1px solid var(--admin-line-soft);
  border-radius: 10px;
  background: var(--admin-surface);
}

.room-history-table {
  min-width: 610px;

  small { display: block; margin-top: 3px; }
  .clip { display: block; max-width: 230px; overflow: hidden; text-overflow: ellipsis; }
}

.room-history-detail {
  background: var(--admin-elevated);

  td { padding: 12px; }
  pre { margin-bottom: 8px; }
  p + p { margin-top: 6px; }
}

.room-history-pager {
  padding-top: 0;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;

  > .muted { margin-right: auto; }
}

.counts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(105px, 1fr));
  gap: 9px;
  dt { color: var(--admin-text-3); font-size: 11px; }
  dd { margin: 2px 0 0; font-weight: 600; }
}

.check { gap: 7px; }
.confirm-actions { justify-content: flex-end; }

.confirm-choices {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin: 14px 0;
  padding: 10px;
  border-radius: 12px;
  background: var(--admin-elevated);
}

.confirm-choices__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  padding: 2px 4px 5px;
  strong { color: var(--admin-text); font-size: 12.5px; }
  small { text-align: right; }
}

.confirm-choice {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 10px;
  border-radius: 9px;
  background: var(--admin-surface);
  color: var(--admin-text);
  cursor: pointer;

  input { flex: 0 0 auto; }
  > em { margin-left: auto; color: var(--admin-text-3); font-size: 11px; font-style: normal; white-space: nowrap; }
  &.is-disabled { opacity: 0.62; cursor: not-allowed; }
}

.confirm-choice__copy {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  strong { font-size: 12px; }
  small { margin-top: 2px; line-height: 1.45; }
}

.alert-row > span { flex: 1; }
.alert-row > .btn { flex: 0 0 auto; }

.admin-page :deep(.admin-modal) {
  .ant-modal {
    width: min(680px, calc(100vw - 40px)) !important;
    max-width: calc(100vw - 40px);
  }
  .ant-modal-content {
    padding: 24px 22px 20px;
    border: 1px solid var(--admin-line);
    border-radius: 18px;
    background: var(--admin-canvas);
    box-shadow: var(--admin-shadow);
  }
  .ant-modal-header { margin-bottom: 14px; background: var(--admin-canvas); }
  .ant-modal-title, .ant-modal-close { color: var(--admin-text); }
  .ant-modal-title { padding-right: 24px; font-size: 16px; }
  .ant-modal-footer { margin-top: 16px; }
}

.dark-mode .admin-page {
  --admin-frame: #181818;
  --admin-canvas: #141414;
  --admin-surface: #1F1F1F;
  --admin-elevated: #1D1D1D;
  --admin-text: #ECECEC;
  --admin-text-2: #A0A0A0;
  --admin-text-3: #73736F;
  --admin-line: rgba(255, 255, 255, 0.078);
  --admin-line-soft: rgba(255, 255, 255, 0.052);
  --admin-hover: rgba(255, 255, 255, 0.035);
  --admin-accent: #5C7F50;
  --admin-accent-hover: #6B905E;
  --admin-accent-soft: rgba(103, 137, 90, 0.17);
  --admin-accent-ink: #A5C999;
  --admin-success: #69AE8E;
  --admin-success-soft: rgba(105, 174, 142, 0.15);
  --admin-danger: #E07878;
  --admin-danger-soft: rgba(224, 120, 120, 0.14);
  --admin-ochre: #CFA068;
  --admin-ochre-soft: rgba(207, 160, 104, 0.15);
  --admin-slate: #89ABC7;
  --admin-slate-soft: rgba(137, 171, 199, 0.15);
  --admin-shadow: 0 12px 34px rgba(0, 0, 0, 0.46);
  color-scheme: dark;

  .sidebar-account,
  .sidebar-security { background: rgba(255, 255, 255, 0.025); }
  .nav-item.is-active { box-shadow: 0 0 0 1px var(--admin-line-soft); }
  input:not([type='checkbox']):hover:not(:disabled),
  .btn:hover:not(:disabled) { border-color: rgba(255, 255, 255, 0.14); }
  code { background: rgba(255, 255, 255, 0.055); }
  .backup-toggle__control i { box-shadow: 0 1px 3px rgba(0, 0, 0, 0.45); }
}

.nav-backdrop { display: none; }

@keyframes admin-spin {
  to { transform: rotate(360deg); }
}

@media (max-width: 1140px) {
  .backup-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .backup-form { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .backup-toggle,
  .backup-form__actions { grid-column: 1 / -1; }
  .topbar-actions .icon-label span { display: none; }
}

@media (max-width: 980px) {
  .admin-page { grid-template-columns: minmax(0, 1fr); }
  .admin-sidebar {
    position: fixed;
    inset: 0 auto 0 0;
    z-index: 80;
    width: min(286px, 86vw);
    height: 100vh;
    height: 100dvh;
    box-shadow: var(--admin-shadow);
    transform: translateX(-104%);
    transition: transform 190ms ease;
  }
  .admin-page.is-nav-open .admin-sidebar { transform: translateX(0); }
  .nav-backdrop {
    position: fixed;
    inset: 0;
    z-index: 70;
    display: block;
    border: 0;
    background: rgba(0, 0, 0, 0.32);
    cursor: pointer;
  }
  .sidebar-close {
    display: grid;
    width: 32px;
    height: 32px;
    margin-left: auto;
    place-items: center;
    svg { width: 14px; height: 14px; }
  }
  .mobile-menu-btn {
    display: grid;
    flex: 0 0 38px;
    width: 38px;
    height: 38px;
    place-items: center;
    svg { width: 16px; height: 16px; }
  }
  .admin-workspace { margin: 0; border: 0; border-radius: 0; }
  .admin-topbar { padding: 13px 16px; }
  .admin-content { padding: 16px; }
}

@media (max-width: 640px) {
  .admin-topbar { flex-wrap: wrap; align-items: flex-start; gap: 10px; padding: 12px 14px; }
  .page-heading { flex: 1 1 calc(100% - 52px); }
  .page-heading h1 { font-size: 19px; }
  .page-heading p { white-space: normal; }
  .topbar-actions { width: 100%; justify-content: stretch; }
  .topbar-actions .icon-label { flex: 1 1 0; }
  .topbar-actions .icon-label span { display: inline; }
  .admin-content { padding: 14px; }
  .metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .metric { padding: 13px; }
  .metric__icon { flex-basis: 36px; width: 36px; height: 36px; }
  .metric__copy strong { font-size: 22px; }
  .backup-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .backup-form { grid-template-columns: minmax(0, 1fr); }
  .backup-toggle,
  .backup-form__actions { grid-column: auto; }
  .backup-form__actions .btn { flex: 1 1 130px; }
  .filters { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .filter-actions { grid-column: 1 / -1; }
  .filter-actions .btn { flex: 1; }
  .bulk-card { align-items: flex-start; flex-direction: column; }
  .bulk-card .action-group { width: 100%; }
  .bulk-card .action-group .btn { flex: 1 1 100px; }
  .pagination > .muted { flex-basis: 100%; }
  .page-size { margin-right: auto; }
  .counts { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .admin-dialog { max-height: 62vh; }
  .btn { min-height: 40px; }
  .btn.small { min-height: 36px; }
  .check { min-width: 40px; min-height: 40px; }
  input:not([type='checkbox']), textarea { min-height: 44px; font-size: 16px; }
  .admin-select { --v2-select-height: 44px; --v2-select-font-size: 16px; }
  .backup-toggle { min-height: 64px; }
  .admin-page :deep(.admin-modal) {
    .ant-modal {
      width: calc(100vw - 20px) !important;
      max-width: calc(100vw - 20px);
      margin: 10px auto;
    }
    .ant-modal-content { max-height: calc(100dvh - 20px); padding: 20px 16px 16px; overflow-y: auto; }
    .ant-modal-close { width: 40px; height: 40px; }
  }
}

@media (max-width: 430px) {
  .backup-summary { grid-template-columns: minmax(0, 1fr); }
  .filters { grid-template-columns: minmax(0, 1fr); }
  .metrics { grid-template-columns: minmax(0, 1fr); }
}
</style>
