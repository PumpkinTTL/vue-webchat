import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Ref } from 'vue'

export function useCallScreenFullscreen(stage: Ref<HTMLElement | null>) {
  const screenExpanded = ref(false)
  const screenLandscape = ref(false)
  const screenFill = ref(false)
  let fullscreenStage: HTMLElement | null = null
  let enteredNativeFullscreen = false
  let orientationLocked = false

  function unlockOrientation() {
    if (!orientationLocked) return
    orientationLocked = false
    try { screen.orientation?.unlock?.() } catch { /* 浏览器已解锁。 */ }
  }

  function closeScreenFullscreen() {
    const current = fullscreenStage
    fullscreenStage = null
    enteredNativeFullscreen = false
    screenExpanded.value = false
    screenLandscape.value = false
    unlockOrientation()
    if (current && document.fullscreenElement === current) {
      void document.exitFullscreen().catch(() => {})
    }
  }

  function syncFullscreenState() {
    if (!fullscreenStage) return
    if (document.fullscreenElement === fullscreenStage) enteredNativeFullscreen = true
    else if (enteredNativeFullscreen) closeScreenFullscreen()
  }

  async function lockLandscape() {
    const current = fullscreenStage
    const orientation = screen.orientation as (ScreenOrientation & {
      lock?: (type: 'landscape') => Promise<void>
    }) | undefined
    if (!current || document.fullscreenElement !== current || !screenLandscape.value || !orientation?.lock) return
    try {
      await orientation.lock('landscape')
      orientationLocked = true
      if (!screenExpanded.value || !screenLandscape.value) unlockOrientation()
    } catch { /* iPhone 等环境使用页面内横屏。 */ }
  }

  async function openScreenFullscreen(landscape: boolean) {
    const current = stage.value
    if (!current) return
    fullscreenStage = current
    screenExpanded.value = true
    screenLandscape.value = landscape
    screenFill.value = landscape

    try {
      if (document.fullscreenEnabled && !document.fullscreenElement) {
        await current.requestFullscreen()
        if (fullscreenStage !== current && document.fullscreenElement === current) {
          await document.exitFullscreen()
          return
        }
        syncFullscreenState()
      }
    } catch { /* 当前环境留在页面内全屏。 */ }
    await lockLandscape()
  }

  function toggleScreenFullscreen() {
    if (screenExpanded.value) closeScreenFullscreen()
    else void openScreenFullscreen(window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0)
  }

  function toggleLandscape() {
    if (!screenExpanded.value) {
      void openScreenFullscreen(true)
      return
    }
    screenLandscape.value = !screenLandscape.value
    if (screenLandscape.value) void lockLandscape()
    else unlockOrientation()
  }

  watch(stage, element => {
    if (fullscreenStage && fullscreenStage !== element) closeScreenFullscreen()
  })
  onMounted(() => document.addEventListener('fullscreenchange', syncFullscreenState))
  onBeforeUnmount(() => {
    document.removeEventListener('fullscreenchange', syncFullscreenState)
    closeScreenFullscreen()
  })

  return { screenExpanded, screenLandscape, screenFill, closeScreenFullscreen, toggleScreenFullscreen, toggleLandscape }
}
