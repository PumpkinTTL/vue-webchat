import axios from 'axios'
import request, { keepSessionAlive } from '@/utils/request'
import { getUserInfo } from '@/utils/storage'
import type { MessageDeleteSource } from '@/types/messageDeletion'

export type AdminTime = string | number | null
export type MessageAction = 'delete' | 'restore' | 'purge'
export type { MessageDeleteSource } from '@/types/messageDeletion'
export interface AdminSession { id: number; nick_name: string; role?: 'admin' }
export interface AdminOverview {
  users: number; rooms: number; messages: number; deleted_messages: number
  active_tokens: number; active_token_users: number
}
export interface AdminPage<T> { list: T[]; total: number; page: number; page_size: number }
export interface PageQuery { page: number; page_size: number }
export interface MessageQuery extends PageQuery {
  keyword?: string; room_id?: number; user_id?: number; type?: number
  deleted: 'active' | 'deleted' | 'all'; from?: string; to?: string
  deleted_by?: number; delete_source?: MessageDeleteSource
  delete_group?: 'other'
}
export interface AdminMessage {
  id: number; room_id: number; room_name: string; user_id: number; nick_name: string
  message_type: number; content: unknown; file_info: unknown; extra_data: unknown
  create_time: AdminTime; delete_time: AdminTime; read_count: number
  deleted_by?: number | null; deleted_by_name?: string | null; delete_source?: MessageDeleteSource | null
}
export interface AdminUser {
  id: number; nick_name: string; avatar: string; sign: string
  status: number; is_ban: number | boolean; create_time: AdminTime
  role?: 'user' | 'admin'
  active_token_count?: number
  latest_token_ref?: string | null
  latest_token_label?: string | null
  latest_token_source?: 'login' | 'renew' | 'legacy' | string | null
  latest_token_issued_at?: AdminTime
  latest_token_expires_at?: AdminTime
  latest_token_last_seen_at?: AdminTime
  latest_token_renewable?: boolean
  latest_token_current?: boolean
  recent_token_ref?: string | null
  recent_token_label?: string | null
  recent_token_source?: 'login' | 'renew' | 'legacy' | string | null
  recent_token_issued_at?: AdminTime
  recent_token_expires_at?: AdminTime
  recent_token_last_seen_at?: AdminTime
  recent_token_renewable?: boolean
  recent_token_current?: boolean
}
export interface TokenQuery extends PageQuery {
  user_id?: number; state: 'all' | 'active' | 'inactive'
}
export interface AdminToken {
  ref: string; label: string; user_id: number; nick_name: string
  source: 'login' | 'renew' | 'legacy' | string
  status: 'active' | 'expired' | 'revoked' | string
  effective_status: 'active' | 'inactive' | string
  ip: string; user_agent?: string
  create_time: AdminTime; expire_time: AdminTime; last_seen_at?: AdminTime
  current: boolean | number; latest: boolean | number
  replaced_by_ref?: string | null; revoked_reason?: string | null
  renewable?: boolean; session_ref?: string | null
}
export interface AdminRoom {
  id: number; name: string; description: string; avatar?: string; owner_id: number; owner_name: string
  private: number | boolean; room_type: number | string; lock: number | boolean; status: number
  create_time: AdminTime; member_count: number; message_count: number; deleted_count: number
}
export interface AdminRoomMember {
  user_id: number; nick_name: string; status: number; join_time: AdminTime
}
export interface AdminRoomDetail extends AdminRoom {
  members: AdminRoomMember[]
  counts: {
    messages: number; reads: number; members: number; notes: number
    intimacy: number; sessions: number; recordings: number
  }
}
export interface MessageDeleteOptions { reads: boolean; karaoke_links: boolean }
export interface RoomDeleteOptions {
  messages: boolean; reads: boolean; members: boolean; notes: boolean
  intimacy: boolean; karaoke_sessions: boolean; karaoke_recordings: boolean
}
export type RoomCountKey = keyof AdminRoomDetail['counts']
export interface RelatedDeleteCounts {
  reads?: number; karaoke_links?: number
}
export type AdminMutationResult = { affected?: number } & Record<string, unknown>
export interface AdminEvent {
  id: number; admin_id: number; action: string; target_type: string; target_id: string | number
  payload: unknown; ip: string; create_time: AdminTime
}
export interface AdminBackupSettings {
  enabled: boolean; interval_minutes: number; retention_count: number
  next_run_at: AdminTime; last_run_at: AdminTime
  last_status: string | null; last_error: string | null; encryption_configured: boolean
}
export interface AdminBackupJob {
  id: number; trigger_type: string; status: string; requested_by: number | null; attempts: number
  file_name: string | null; object_url: string | null; size_bytes: number | null
  sha256: string | null; plain_sha256: string | null; key_version: number | null; stats: unknown
  verified_at: AdminTime; started_at: AdminTime; finished_at: AdminTime
  error_message: string | null; create_time: AdminTime; verified: boolean; retained: boolean
}
export interface AdminBackupPage extends AdminPage<AdminBackupJob> {
  settings: AdminBackupSettings; retention_count: number
}
export interface AdminRecoveryDownload {
  blob: Blob
  fileName: string
  sha256: string
}
interface Envelope<T> { code: number; msg: string; data: T }

export class AdminApiError extends Error {
  readonly status: number
  readonly code?: number
  constructor(msg: string, status = 0, code?: number) {
    super(msg)
    this.name = 'AdminApiError'
    this.status = status
    this.code = code
  }
  get forbidden() { return [401, 403].includes(this.status) || [401, 403].includes(this.code ?? 0) }
}

// 管理接口自己处理 HTTP 错误，避免 session 探测触发全局提示、清登录或跳转。
// 保留现有 axios JSON 转换；记录 HTTP 状态，因为 request 的响应拦截器只返回 body。
async function adminRequest<T>(url: string, method: 'get' | 'post', payload?: object): Promise<T> {
  await keepSessionAlive()
  const token = getUserInfo()?.token
  let status = 0
  const transforms = axios.defaults.transformResponse
  const result = await request<Envelope<T>>({
    url: `/admin${url}`,
    method,
    ...(method === 'get' ? { params: payload } : { data: payload }),
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    withCredentials: true,
    validateStatus: () => true,
    transformResponse: [
      ...(Array.isArray(transforms) ? transforms : transforms ? [transforms] : []),
      (body: Envelope<T>, _headers: unknown, httpStatus?: number) => {
        status = httpStatus ?? 0
        return body
      },
    ],
  })
  if (!result || result.code !== 0 || status >= 400) {
    throw new AdminApiError(result?.msg || '管理请求失败，请稍后重试', status, result?.code)
  }
  return result.data
}

function apiEndpoint(url: string): string {
  const base = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/+$/, '')
  return `${base}/admin${url}`
}

function recoveryFileName(disposition: string | null, id: number, fallbackName: string): string {
  const encoded = disposition?.match(/filename\*\s*=\s*UTF-8''([^;]+)/i)?.[1]
  const quoted = disposition?.match(/filename\s*=\s*"([^"]+)"/i)?.[1]
    || disposition?.match(/filename\s*=\s*([^;]+)/i)?.[1]?.trim()
  const candidate = (() => {
    if (encoded) {
      try { return decodeURIComponent(encoded) } catch { return '' }
    }
    return quoted || ''
  })()
  const safe = candidate.replace(/[\u0000-\u001f\u007f\\/:*?"<>|]/g, '_').trim()
  return safe && /\.sql\.gz$/i.test(safe) ? safe : fallbackName || `recovery-backup-${id}.sql.gz`
}

async function adminBinaryRequest(url: string, payload: object, id: number, fallbackName: string): Promise<AdminRecoveryDownload> {
  await keepSessionAlive()
  const token = getUserInfo()?.token
  let response: Response
  try {
    response = await fetch(apiEndpoint(url), {
      method: 'POST',
      credentials: 'include',
      headers: {
        Accept: 'application/gzip, application/json',
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
    })
  } catch {
    throw new AdminApiError('网络连接失败，恢复包尚未下载')
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase()
  if (!response.ok || contentType.includes('application/json')) {
    let message = '恢复包生成失败，请稍后重试'
    let code: number | undefined
    try {
      const body = await response.json() as Partial<Envelope<unknown>>
      if (typeof body.msg === 'string' && body.msg.trim()) message = body.msg
      if (typeof body.code === 'number') code = body.code
    } catch {
      // 非 JSON 错误使用通用提示，避免把服务端内部响应直接展示给管理员。
    }
    throw new AdminApiError(message, response.status, code)
  }

  const blob = await response.blob()
  if (!blob.size) throw new AdminApiError('恢复包内容为空，请重新校验后重试', response.status)
  return {
    blob,
    fileName: recoveryFileName(response.headers.get('content-disposition'), id, fallbackName),
    sha256: (response.headers.get('x-backup-sha256') || '').trim().toLowerCase(),
  }
}

export const adminApi = {
  session: () => adminRequest<AdminSession>('/session', 'get'),
  overview: () => adminRequest<AdminOverview>('/overview', 'get'),
  messages: (params: MessageQuery) => adminRequest<AdminPage<AdminMessage>>('/messages', 'get', params),
  messageAction: (
    ids: number[],
    action: MessageAction,
    confirm?: string,
    options?: MessageDeleteOptions,
  ) => {
    if (!ids.length || ids.length > 100) throw new Error('请选择 1–100 条消息')
    if (action === 'purge' && confirm !== '永久删除') throw new Error('请明确确认永久删除')
    return adminRequest<{ affected: number; related?: RelatedDeleteCounts }>('/messages/action', 'post', {
      ids,
      action,
      ...(action === 'purge' ? { confirm, options } : {}),
    })
  },
  users: (params: PageQuery & { keyword?: string; id?: number; role?: 'user' | 'admin' }) =>
    adminRequest<AdminPage<AdminUser>>('/users', 'get', params),
  userStatus: (id: number, status: 0 | 1) =>
    adminRequest<AdminMutationResult & { user_id: number; status: number }>(`/users/${id}/status`, 'post', { status }),
  userRole: (id: number, role: 'user' | 'admin') =>
    adminRequest<AdminMutationResult & {
      user_id: number; role: 'user' | 'admin'; access_affected?: number; refresh_affected?: number
    }>(`/users/${id}/role`, 'post', { role }),
  revokeUser: (userId: number) =>
    adminRequest<AdminMutationResult & {
      user_id: number; affected: number
      access_affected?: number; refresh_affected?: number
    }>('/tokens/revoke-user', 'post', { user_id: userId }),
  tokens: (params: TokenQuery) => adminRequest<AdminPage<AdminToken>>('/tokens', 'get', params),
  revokeToken: (ref: string) =>
    adminRequest<AdminMutationResult & { affected: number }>('/tokens/revoke', 'post', { ref }),
  cleanupTokens: () => adminRequest<AdminMutationResult & {
    affected: number; refresh_affected?: number
  }>('/tokens/cleanup', 'post', {}),
  rooms: (params: PageQuery & { keyword?: string }) =>
    adminRequest<AdminPage<AdminRoom>>('/rooms', 'get', params),
  room: (id: number) => adminRequest<AdminRoomDetail>(`/rooms/${id}`, 'get'),
  updateRoom: (id: number, data: { name: string; description: string; lock: 0 | 1 }) =>
    adminRequest<AdminMutationResult & { room_id: number; affected: number }>(`/rooms/${id}/update`, 'post', data),
  removeRoomMember: (roomId: number, userId: number) =>
    adminRequest<AdminMutationResult>(`/rooms/${roomId}/members/remove`, 'post', { user_id: userId }),
  deleteRoom: (id: number, confirmId: number, options?: RoomDeleteOptions) =>
    adminRequest<AdminMutationResult & {
      room_id: number
      deleted: Partial<Record<RoomCountKey, number>>
      retained: Partial<Record<RoomCountKey, number>>
    }>(`/rooms/${id}/delete`, 'post', { confirm_id: confirmId, ...(options ? { options } : {}) }),
  events: (params: PageQuery) => adminRequest<AdminPage<AdminEvent>>('/events', 'get', params),
  backups: (params: PageQuery) => adminRequest<AdminBackupPage>('/backups', 'get', params),
  runBackup: () => adminRequest<{ id: number; status: string; trigger_type: string; created_at: string }>('/backups/run', 'post'),
  saveBackupSettings: (data: { enabled: boolean; interval_minutes: number; retention_count: number }) =>
    adminRequest<AdminBackupSettings>('/backups/settings', 'post', data),
  verifyBackup: (id: number) => adminRequest<{ id: number; verified: boolean; verified_at: string; sha256: string }>(`/backups/${id}/verify`, 'post'),
  downloadBackupRecovery: (id: number, confirm: string) => {
    if (!Number.isSafeInteger(id) || id < 1) throw new Error('备份 ID 无效')
    if (confirm !== `导出恢复包 #${id}`) throw new Error('恢复包导出确认文本不匹配')
    return adminBinaryRequest(`/backups/${id}/recovery`, { confirm }, id, `recovery-backup-${id}.sql.gz`)
  },
}
