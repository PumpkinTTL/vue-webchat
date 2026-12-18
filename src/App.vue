<template>
  <a-config-provider :theme="themeConfig">
    <router-view />
    <V2VoiceCallModal v-if="route.name === 'HomeV2'" />
    <VoiceCallModal v-else ui="v1" />
  </a-config-provider>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, watch } from 'vue'
import { theme } from 'ant-design-vue'
import { useRoute } from 'vue-router'
import { useDarkMode } from '@/composables/useDarkMode'
import VoiceCallModal from '@/components/index/VoiceCallModal.vue'
import V2VoiceCallModal from '@/v2/components/V2VoiceCallModal.vue'
import { getCallSnapshot, useVoiceCallStore } from '@/store/voiceCall'
import { useWebSocketStore } from '@/store/websocket'

// 使用深色模式 composable
const { isDarkMode, init, handleStorageChange } = useDarkMode()
const route = useRoute()
const call = useVoiceCallStore()
const websocket = useWebSocketStore()

// 主题配置
const themeConfig = computed(() => ({
  algorithm: isDarkMode.value ? theme.darkAlgorithm : theme.defaultAlgorithm,
}))

onMounted(() => {
  // 初始化深色模式（会自动挂载到 html 元素）
  init()
  // 监听 storage 事件（跨标签页同步）
  window.addEventListener('storage', handleStorageChange)

  const snapshot = getCallSnapshot()
  if (snapshot && route.name !== 'Home' && route.name !== 'HomeV2' && route.name !== 'Login') {
    websocket.connect()
    websocket.joinRoom(snapshot.roomId)
  }
})

onUnmounted(() => {
  window.removeEventListener('storage', handleStorageChange)
})

watch(() => call.isBusy, busy => {
  if (!busy && route.name !== 'Home' && route.name !== 'HomeV2') websocket.disconnect()
})
</script>

<style>
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

html, body {
  width: 100%;
  height: 100%;
  overflow: hidden;
}

#app {
  width: 100%;
  height: 100%;
  overflow: hidden;
}
</style>
