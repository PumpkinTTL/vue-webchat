import { ref } from 'vue'

export const activeMessageMenuId = ref<string | number | null>(null)

export function closeV2MessageMenu() {
  activeMessageMenuId.value = null
}

let bound = false
export function bindV2MenuAutoClose() {
  if (bound || typeof document === 'undefined') return
  bound = true
  document.addEventListener('click', closeV2MessageMenu)
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeV2MessageMenu()
  })
}
