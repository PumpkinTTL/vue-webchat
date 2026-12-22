import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { getUserInfo, saveUserInfo, clearUserInfo } from '@/utils/storage'
import type { UserInfo } from '@/utils/storage'

export type { UserInfo } from '@/utils/storage'

export const useUserStore = defineStore('user', () => {
  // 状态
  const userInfo = ref<UserInfo | null>(null)

  // 计算属性
  const isLoggedIn = computed(() => !!userInfo.value)
  const userId = computed(() => userInfo.value?.id || 0)
  const nickname = computed(() => userInfo.value?.nick_name || '')
  const avatar = computed(() => userInfo.value?.avatar || '')
  const token = computed(() => userInfo.value?.token || '')
  const isAdmin = computed(() => userInfo.value?.role === 'admin')

  // 初始化用户信息（从本地存储加载）
  const initUserInfo = () => {
    const savedUserInfo = getUserInfo()
    if (savedUserInfo) {
      userInfo.value = savedUserInfo
    }
  }

  // 设置用户信息
  const setUserInfo = (info: UserInfo) => {
    // 处理头像URL
    if (info.avatar) {
      info.avatar = processAvatarUrl(info.avatar)
    }
    
    userInfo.value = info
    saveUserInfo(info)
  }
  
  // 处理头像URL（内网穿透）
  const processAvatarUrl = (avatar: string): string => {
    if (!avatar) return ''
    
    // 如果已经是完整URL，直接返回
    if (avatar.startsWith('http://') || avatar.startsWith('https://')) {
      return avatar
    }
    
    // 如果是相对路径，拼接服务器URL
    const serverUrl = import.meta.env.VITE_SERVER_URL || ''
    return serverUrl + (avatar.startsWith('/') ? avatar : '/' + avatar)
  }

  // 清除用户信息
  const clearUser = () => {
    userInfo.value = null
    clearUserInfo()
  }

  // 更新用户信息（部分更新）
  const updateUserInfo = (updates: Partial<UserInfo>) => {
    if (userInfo.value) {
      const saved = getUserInfo()
      const latestAuth = saved && saved.id === userInfo.value.id
        ? { token: saved.token, tokenDeadline: saved.tokenDeadline }
        : {}
      userInfo.value = { ...userInfo.value, ...latestAuth, ...updates }
      saveUserInfo(userInfo.value)
    }
  }

  return {
    // 状态
    userInfo,
    // 计算属性
    isLoggedIn,
    userId,
    nickname,
    avatar,
    token,
    isAdmin,
    // 方法
    initUserInfo,
    setUserInfo,
    clearUser,
    updateUserInfo
  }
})
