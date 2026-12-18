import { createRouter, createWebHistory } from 'vue-router'
import type { RouteRecordRaw } from 'vue-router'
import { getUserInfo } from '@/utils/storage'

const routes: RouteRecordRaw[] = [
  {
    path: '/login',
    name: 'Login',
    component: () => import('@/views/login/LoginOfficial.vue'),
    meta: {
      title: '登录',
      requiresAuth: false
    }
  },
  {
    path: '/',
    ...(import.meta.env.BASE_URL === '/' ? { alias: '/v2' } : {}),
    name: 'HomeV2',
    component: () => import('@/v2/views/V2Index.vue'),
    meta: {
      title: '聊天',
      requiresAuth: true
    }
  },
  {
    path: '/v1',
    name: 'Home',
    component: () => import('@/views/Index.vue'),
    meta: {
      title: '经典聊天 V1',
      requiresAuth: true
    }
  },
  {
    path: '/admin',
    name: 'Admin',
    component: () => import('@/views/Admin.vue'),
    meta: {
      title: '后台管理',
      requiresAuth: true
    }
  },
  {
    path: '/test',
    name: 'Test',
    component: () => import('@/views/Test.vue'),
    meta: {
      title: '测试页面',
      requiresAuth: false
    }
  }
]

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes
})

// 路由守卫
router.beforeEach((to, _from, next) => {
  // 设置页面标题
  if (to.meta?.title) {
    document.title = `${to.meta.title} - 端对端聊天室`
  }

  // 检查是否需要登录
  const requiresAuth = to.meta?.requiresAuth !== false
  const userInfo = getUserInfo()

  if (requiresAuth && !userInfo) {
    // 需要登录但未登录，跳转到登录页
    next('/login')
  } else if (to.path === '/login' && userInfo) {
    // 已登录但访问登录页，跳转到首页
    next('/')
  } else {
    next()
  }
})

export default router
