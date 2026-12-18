import { reactive, ref } from 'vue'

export type V2ToastType = 'info' | 'success' | 'warning' | 'error'

export interface V2ToastItem {
  id: number
  type: V2ToastType
  text: string
}

export interface V2ConfirmOptions {
  title: string
  content: string
  okText?: string
  cancelText?: string
  danger?: boolean
}

let toastSeq = 0
const toasts = ref<V2ToastItem[]>([])

const confirmState = reactive<{
  open: boolean
  title: string
  content: string
  okText: string
  cancelText: string
  danger: boolean
  resolve: ((ok: boolean) => void) | null
}>({
  open: false,
  title: '',
  content: '',
  okText: '确定',
  cancelText: '取消',
  danger: false,
  resolve: null
})

const lightboxSrc = ref('')

export function pushV2Toast(type: V2ToastType, text: string, duration = 2600) {
  const id = ++toastSeq
  toasts.value.push({ id, type, text })
  setTimeout(() => {
    toasts.value = toasts.value.filter(t => t.id !== id)
  }, duration)
}

export const v2Toast = {
  info: (text: string, duration?: number) => pushV2Toast('info', text, duration ? duration * 1000 : 2600),
  success: (text: string, duration?: number) => pushV2Toast('success', text, duration ? duration * 1000 : 2600),
  warning: (text: string, duration?: number) => pushV2Toast('warning', text, duration ? duration * 1000 : 2600),
  error: (text: string, duration?: number) => pushV2Toast('error', text, duration ? duration * 1000 : 2600),
  loading: (text: string, duration?: number) => {
    pushV2Toast('info', text, duration === 0 ? 15000 : (duration ? duration * 1000 : 2600))
    return () => { toasts.value = [] }
  },
  destroy: (_key?: string) => {
    toasts.value = []
  }
}

export function v2Confirm(opts: V2ConfirmOptions): Promise<boolean> {
  return new Promise(resolve => {
    confirmState.title = opts.title
    confirmState.content = opts.content
    confirmState.okText = opts.okText || '确定'
    confirmState.cancelText = opts.cancelText || '取消'
    confirmState.danger = !!opts.danger
    confirmState.resolve = resolve
    confirmState.open = true
  })
}

export function resolveV2Confirm(ok: boolean) {
  const fn = confirmState.resolve
  confirmState.open = false
  confirmState.resolve = null
  fn?.(ok)
}

export function openV2Lightbox(src: string) {
  if (!src) return
  lightboxSrc.value = src
}

export function closeV2Lightbox() {
  lightboxSrc.value = ''
}

export function useV2FeedbackState() {
  return {
    toasts,
    confirmState,
    lightboxSrc
  }
}
