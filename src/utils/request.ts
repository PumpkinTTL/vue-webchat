import axios from 'axios'
import type { AxiosInstance, AxiosResponse, InternalAxiosRequestConfig } from 'axios'
import { message } from 'ant-design-vue'
import { clearUserInfo, getUserInfo, saveUserInfo } from '@/utils/storage'
import type { UserInfo } from '@/utils/storage'
import { appPath } from '@/utils/appPath'

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/+$/, '')
const RENEW_WINDOW_MS = 30 * 60 * 1000
const RENEW_RETRY_DELAY_MS = 60_000
const RENEW_EXCLUDED_PATHS = new Set([
  '/user/login',
  '/user/session',
  '/auth/refresh',
  '/auth/logout',
  '/logAccess',
  '/checkAccess',
])

const service: AxiosInstance = axios.create({
  baseURL: API_BASE,
  timeout: 10000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json;charset=UTF-8'
  }
})

// 续签使用不带拦截器的独立实例，避免 request interceptor 再次进入续签逻辑。
const renewalClient: AxiosInstance = axios.create({
  baseURL: API_BASE,
  timeout: 10000,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json;charset=UTF-8' }
})

const requestTokens = new WeakMap<InternalAxiosRequestConfig, string | undefined>()
let sessionCheck: Promise<void> | undefined
let sessionRetry: { token: string; after: number } | undefined

function requestPath(url?: string) {
  const path = (url || '').split('?')[0].split('#')[0]
  return path.startsWith('/api/') ? path.slice(4) : path
}

function canAutoRenew(path: string) {
  return path.startsWith('/') && !path.startsWith('//') && !RENEW_EXCLUDED_PATHS.has(path)
}

function jwtPayload(token?: string): { exp?: number; jti?: string } {
  if (!token) return {}
  const parts = token.split('.')
  if (parts.length !== 3) return {}
  try {
    const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, '='))) as { exp?: number; jti?: string }
  } catch {
    return {}
  }
}

function jwtExpiryMs(token?: string) {
  const exp = Number(jwtPayload(token).exp)
  return Number.isFinite(exp) && exp > 0 ? exp * 1000 : 0
}

function deadlineOf(user: UserInfo) {
  if (typeof user.tokenDeadline === 'number' && Number.isFinite(user.tokenDeadline) && user.tokenDeadline > 0) {
    return user.tokenDeadline
  }
  return jwtExpiryMs(user.token)
}

function expireCurrentSession(expectedToken: string) {
  if (getUserInfo()?.token !== expectedToken) return
  clearUserInfo()
  message.error('登录已过期，请重新登录')
  setTimeout(() => {
    if (!getUserInfo()) window.location.href = appPath('/login')
  }, 1500)
}

function needsRenewal(user: UserInfo) {
  const deadline = deadlineOf(user)
  return deadline <= 0 || deadline - Date.now() <= RENEW_WINDOW_MS
}

function rememberSession(response: AxiosResponse, expectedToken: string) {
  const user = getUserInfo()
  if (!user || user.token !== expectedToken) return
  const nextToken = String(response.headers['x-new-token'] || '')
  const remaining = Number(response.headers['x-token-remaining'])
  const headerDeadline = Number.isFinite(remaining) && remaining > 0 ? Date.now() + remaining * 1000 : 0

  if (nextToken && nextToken.split('.').length === 3) {
    const deadline = jwtExpiryMs(nextToken) || headerDeadline
    if (deadline > Date.now()) {
      saveUserInfo({ ...user, token: nextToken, tokenDeadline: deadline })
    }
    return
  }
  if (headerDeadline > Date.now()) {
    saveUserInfo({ ...user, tokenDeadline: Math.max(deadlineOf(user), headerDeadline) })
  }
}

function rememberRefreshResponse(response: AxiosResponse, expectedToken: string) {
  const user = getUserInfo()
  if (!user || user.token !== expectedToken) return false
  const body = response.data as {
    code?: number
    data?: { token?: string; access_token?: string; token_expires_at?: number }
    server_time?: number
  }
  if (body?.code !== 0) return false
  const nextToken = String(body.data?.token || body.data?.access_token || '')
  const expiresAt = Number(body.data?.token_expires_at)
  if (!nextToken || nextToken.split('.').length !== 3 || !Number.isFinite(expiresAt) || expiresAt <= 0) return false
  const serverNow = Number(body.server_time)
  const deadline = jwtExpiryMs(nextToken)
    || (Number.isFinite(serverNow) ? Date.now() + (expiresAt - serverNow) * 1000 : expiresAt * 1000)
  if (deadline <= Date.now()) return false
  saveUserInfo({ ...user, token: nextToken, tokenDeadline: deadline })
  return true
}

function wait(ms: number) {
  return new Promise<void>(resolve => window.setTimeout(resolve, ms))
}

async function withLocalStorageRefreshLock<T>(lockName: string, task: () => Promise<T>): Promise<T> {
  if (typeof localStorage === 'undefined') return task()
  const storageKey = `chat-room:${lockName}`
  const owner = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline) {
    let current: { owner?: string; expires?: number } | null = null
    try {
      current = JSON.parse(localStorage.getItem(storageKey) || 'null')
    } catch {
      current = null
    }
    if (!current?.owner || Number(current.expires || 0) <= Date.now()) {
      localStorage.setItem(storageKey, JSON.stringify({ owner, expires: Date.now() + 20_000 }))
      await wait(25)
      try {
        const confirmed = JSON.parse(localStorage.getItem(storageKey) || 'null')
        if (confirmed?.owner === owner) {
          try {
            return await task()
          } finally {
            try {
              const held = JSON.parse(localStorage.getItem(storageKey) || 'null')
              if (held?.owner === owner) localStorage.removeItem(storageKey)
            } catch {
              // ignore
            }
          }
        }
      } catch {
        // another tab replaced a malformed lock; retry
      }
    }
    await wait(100 + Math.floor(Math.random() * 100))
  }
  throw new Error('等待其他标签页续签超时')
}

async function withCrossTabRefreshLock<T>(token: string, task: () => Promise<T>): Promise<T> {
  const jti = String(jwtPayload(token).jti || '')
  const lockName = `jwt-refresh:${jti || jwtExpiryMs(token)}`
  const locks = typeof navigator !== 'undefined'
    ? (navigator as Navigator & { locks?: LockManager }).locks
    : undefined
  if (locks?.request) {
    return locks.request(lockName, { mode: 'exclusive' }, task)
  }
  return withLocalStorageRefreshLock(lockName, task)
}

/**
 * 在普通业务请求发出前合并续签。只改 HttpOnly token cookie 与本地登录态，
 * 不创建 refresh token；并发请求共享同一个续签 Promise。
 */
export function keepSessionAlive(): Promise<void> {
  if (sessionCheck) return sessionCheck
  const user = getUserInfo()
  if (!user?.token || !needsRenewal(user)) return Promise.resolve()
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve()
  if (sessionRetry?.token === user.token && Date.now() < sessionRetry.after) return Promise.resolve()

  const expectedToken = user.token
  sessionCheck = (async () => {
    try {
      await withCrossTabRefreshLock(expectedToken, async () => {
        const current = getUserInfo()
        // 另一个标签页可能已经完成轮转；直接复用共享 localStorage 中的新 JWT。
        if (!current || current.token !== expectedToken || !needsRenewal(current)) return
        const response = await renewalClient.post('/auth/refresh', {})
        if (!rememberRefreshResponse(response, expectedToken)) {
          throw new Error('刷新响应无效')
        }
      })
      sessionRetry = undefined
    } catch (error) {
      // 网络抖动时保留旧 JWT；若它确实已失效，随后业务请求的 401 会按原流程处理。
      if (axios.isAxiosError(error) && error.response?.status === 401) {
        expireCurrentSession(expectedToken)
      }
      sessionRetry = { token: expectedToken, after: Date.now() + RENEW_RETRY_DELAY_MS }
    } finally {
      sessionCheck = undefined
    }
  })()
  return sessionCheck
}

service.interceptors.request.use(
  async (config: InternalAxiosRequestConfig) => {
    if (config.data instanceof FormData && config.headers) {
      delete config.headers['Content-Type']
    }

    const path = requestPath(config.url)
    const before = getUserInfo()
    if (before?.token && canAutoRenew(path) && needsRenewal(before)) {
      await keepSessionAlive()
    }

    const user = getUserInfo()
    requestTokens.set(config, user?.token)
    if (user?.token && path.startsWith('/') && !path.startsWith('//')) {
      config.headers.set('Authorization', `Bearer ${user.token}`)
    }
    return config
  },
  (error) => {
    console.error('Request error:', error)
    return Promise.reject(error)
  }
)

service.interceptors.response.use(
  (response: AxiosResponse) => {
    const expected = requestTokens.get(response.config)
    if (expected) rememberSession(response, expected)
    return response.data
  },
  (error) => {
    if (axios.isCancel(error)) return Promise.reject(error)
    console.error('Response error:', error)

    if (error.response) {
      const { status, data } = error.response
      if (status === 401) {
        const token = getUserInfo()?.token
        if (!token || token !== requestTokens.get(error.config)) return Promise.reject(error)
        console.error('登录已过期，请重新登录')
        expireCurrentSession(token)
        return Promise.reject(error)
      }

      const expected = requestTokens.get(error.config)
      if (expected) rememberSession(error.response, expected)

      if (data && typeof data === 'object' && ('code' in data || 'msg' in data || 'message' in data)) {
        console.error('后端业务错误:', data.msg || data.message)
        return Promise.resolve(data)
      }

      switch (status) {
        case 400:
          console.error('业务错误:', data?.msg || '请求失败')
          return Promise.resolve(data)
        case 403:
          console.error('拒绝访问')
          break
        case 404:
          console.error('请求地址出错')
          break
        case 500:
          console.error('服务器内部错误:', data?.msg || data?.message || '服务器错误')
          if (data) return Promise.resolve(data)
          break
        default:
          console.error(data?.msg || data?.message || '请求失败')
      }
    } else if (error.request) {
      console.error('网络错误，请检查网络连接')
    } else {
      console.error('请求配置错误')
    }

    return Promise.reject(error)
  }
)

export default function request<T = any>(config: any): Promise<T> {
  return service(config)
}
