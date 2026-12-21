import axios from 'axios'
import type { AxiosInstance, InternalAxiosRequestConfig, AxiosResponse } from 'axios'
import { message } from 'ant-design-vue'
import { clearUserInfo, getUserInfo, saveUserInfo } from '@/utils/storage'
import type { UserInfo } from '@/utils/storage'
import { appPath } from '@/utils/appPath'

// 创建axios实例
const service: AxiosInstance = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  timeout: 10000,
  withCredentials: true, // 允许携带 cookie
  headers: {
    'Content-Type': 'application/json;charset=UTF-8'
  }
})

const RENEW_WINDOW_MS = 30 * 60 * 1000
const renewalRequests = new WeakMap<InternalAxiosRequestConfig, string>()
const requestTokens = new WeakMap<InternalAxiosRequestConfig, string | undefined>()
let sessionCheck: Promise<void> | undefined
let sessionRetry: { token: string; after: number } | undefined

function needsRenewal(user: UserInfo) {
  const deadline = user.tokenDeadline
  return typeof deadline !== 'number' || !Number.isFinite(deadline) || deadline - Date.now() <= RENEW_WINDOW_MS
}

function rememberExpiry(response: AxiosResponse) {
  const token = renewalRequests.get(response.config)
  const remaining = Number(response.headers['x-token-remaining'])
  if (!token) return
  const user = getUserInfo()
  if (user?.token !== token) return

  const newToken = String(response.headers['x-new-token'] || '')
  if (newToken && newToken.split('.').length === 3) {
    const newDeadline = Number.isFinite(remaining) && remaining > 0
      ? Date.now() + remaining * 1000
      : user.tokenDeadline
    saveUserInfo({ ...user, token: newToken, tokenDeadline: newDeadline })
    return
  }
  if (!Number.isFinite(remaining) || remaining <= 0) return

  const tokenDeadline = Date.now() + remaining * 1000
  saveUserInfo({ ...user, tokenDeadline: Math.max(user.tokenDeadline || 0, tokenDeadline) })
}

/** 调用方复用连接心跳。普通时段只读本地时间，不发送 HTTP。 */
export function keepSessionAlive(): Promise<void> {
  if (sessionCheck) return sessionCheck
  const user = getUserInfo()
  if (!user?.token || !needsRenewal(user) || navigator.onLine === false
    || (sessionRetry?.token === user.token && Date.now() < sessionRetry.after)) return Promise.resolve()

  sessionRetry = { token: user.token, after: Date.now() + 60_000 }
  sessionCheck = service.post('/user/session').then(() => {}).catch(() => {}).finally(() => {
    sessionCheck = undefined
  })
  return sessionCheck
}

// 请求拦截器
service.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    // 在发送请求之前做些什么

    // 如果是FormData请求，删除Content-Type让Axios自动设置（带boundary）
    if (config.data instanceof FormData) {
      if (config.headers) {
        delete config.headers['Content-Type']
      }
    }

    const user = getUserInfo()
    requestTokens.set(config, user?.token)
    const path = config.url?.split('?')[0]
    if (user?.token && path?.startsWith('/') && !path.startsWith('//')
      && !['/user/login', '/logAccess', '/checkAccess'].includes(path) && needsRenewal(user)) {
      config.headers.set('X-Renew-Token', '1')
      renewalRequests.set(config, user.token)
    }

    return config
  },
  (error) => {
    // 对请求错误做些什么
    console.error('Request error:', error)
    return Promise.reject(error)
  }
)

// 响应拦截器
service.interceptors.response.use(
  (response: AxiosResponse) => {
    rememberExpiry(response)
    // 直接返回响应的 data 部分（后端返回的 JSON 数据）
    return response.data
  },
  (error) => {
    if (axios.isCancel(error)) return Promise.reject(error)
    // 对响应错误做点什么
    console.error('Response error:', error)
    
    if (error.response) {
      const { status, data } = error.response
      
      // 优先处理 401 未授权错误
      if (status === 401) {
        const token = getUserInfo()?.token
        if (!token || token !== requestTokens.get(error.config)) return Promise.reject(error)
        console.error('登录已过期，请重新登录')
        // 清除token并跳转到登录页
        clearUserInfo()
        // 显示提示
        message.error('登录已过期，请重新登录')
        // 延迟跳转，让用户看到提示
        setTimeout(() => {
          if (!getUserInfo()) window.location.href = appPath('/login')
        }, 1500)
        return Promise.reject(error)
      }
      rememberExpiry(error.response)
      
      // 如果后端返回了结构化的错误信息（包含 code 和 msg/message），直接返回
      // 这样前端可以通过 result.code 判断，而不是进入 catch 块
      if (data && typeof data === 'object' && ('code' in data || 'msg' in data || 'message' in data)) {
        console.error('后端业务错误:', data.msg || data.message)
        // 返回 resolved promise，让业务代码通过 result.code 判断
        return Promise.resolve(data)
      }
      
      // 否则根据 HTTP 状态码处理
      switch (status) {
        case 400:
          // 业务错误，返回后端的响应数据（包含code和msg）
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
          // 如果有后端返回的数据，返回它
          if (data) {
            return Promise.resolve(data)
          }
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

// 导出类型安全的request函数
export default function request<T = any>(config: any): Promise<T> {
  return service(config)
}
