import { ref } from 'vue'

export type V2AccentKey = 'sage' | 'mist' | 'ink'

export interface V2AccentOption {
  key: V2AccentKey
  label: string
  swatch: string
}

export const V2_ACCENT_OPTIONS: V2AccentOption[] = [
  { key: 'sage', label: '抹茶绿', swatch: '#67895A' },
  { key: 'mist', label: 'Claude 橙', swatch: '#D97757' },
  { key: 'ink', label: '暖炭墨', swatch: '#433C35' }
]

const STORAGE_KEY = 'v2AccentColor'

function readSavedAccent(): V2AccentKey {
  if (typeof window === 'undefined') return 'sage'
  const val = localStorage.getItem(STORAGE_KEY)
  return val === 'mist' || val === 'ink' ? val : 'sage'
}

const accent = ref<V2AccentKey>(readSavedAccent())

export function useV2Accent() {
  const setAccent = (next: V2AccentKey) => {
    accent.value = next
    localStorage.setItem(STORAGE_KEY, next)
  }

  return {
    accent,
    setAccent,
    accentOptions: V2_ACCENT_OPTIONS
  }
}
