export type RoomAvatarId =
  | 'auto' | 'chat' | 'heart' | 'moon' | 'leaf'
  | 'music' | 'coffee' | 'star' | 'planet' | 'book'

export interface RoomAvatarPreset {
  id: RoomAvatarId
  label: string
  tone: 'stone' | 'sage' | 'rose' | 'slate' | 'ochre'
}

export const ROOM_AVATAR_PRESETS: readonly RoomAvatarPreset[] = [
  { id: 'auto', label: '首字', tone: 'stone' },
  { id: 'chat', label: '闲聊', tone: 'sage' },
  { id: 'heart', label: '心动', tone: 'rose' },
  { id: 'moon', label: '月夜', tone: 'slate' },
  { id: 'leaf', label: '青叶', tone: 'sage' },
  { id: 'music', label: '音乐', tone: 'rose' },
  { id: 'coffee', label: '咖啡', tone: 'ochre' },
  { id: 'star', label: '星光', tone: 'ochre' },
  { id: 'planet', label: '星球', tone: 'slate' },
  { id: 'book', label: '书页', tone: 'stone' },
]

export function normalizeRoomAvatar(value?: unknown): RoomAvatarId {
  return ROOM_AVATAR_PRESETS.some(preset => preset.id === value)
    ? value as RoomAvatarId
    : 'auto'
}

export function roomAvatarPreset(value?: unknown): RoomAvatarPreset {
  const id = normalizeRoomAvatar(value)
  return ROOM_AVATAR_PRESETS.find(preset => preset.id === id) || ROOM_AVATAR_PRESETS[0]
}
