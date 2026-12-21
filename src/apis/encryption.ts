import request from '@/utils/request'

export interface AccountEncryptionKey {
  user_id: number
  protocol: string
  public_key: JsonWebKey
  salt: string
  wrapped_private_key: string
  key_version: number
}

export interface RoomEncryptionBundle {
  protocol: string
  engine: string
  media_engine: string
  enabled: boolean
  members: Array<{ user_id: number; protocol: string; public_key: JsonWebKey; key_version: number }>
  member_ids?: number[]
  ready_member_ids?: number[]
  missing_member_ids?: number[]
  room_key: {
    version: number
    sender_user_id: number
    sender_public_key: JsonWebKey
    envelopes: Record<string, { iv: string; ciphertext: string }>
    envelope_member_ids?: number[]
    complete?: boolean
  } | null
  room_keys?: Array<NonNullable<RoomEncryptionBundle['room_key']>>
  fingerprint?: string | null
}

export function getAccountEncryptionKey() {
  return request<{ code: number; data: AccountEncryptionKey | null }>({ url: '/user/encryption/key', method: 'get' })
}

export function saveAccountEncryptionKey(data: {
  public_key: JsonWebKey
  salt: string
  wrapped_private_key: string
  key_version: number
}) {
  return request<{ code: number; data?: AccountEncryptionKey; msg?: string }>({
    url: '/user/encryption/key', method: 'post', data
  })
}

export function getAccountEncryptionKeyVersions() {
  return request<{ code: number; data: AccountEncryptionKey[] }>({ url: '/user/encryption/keys', method: 'get' })
}

export function getRoomEncryption(roomId: number) {
  return request<{ code: number; data?: RoomEncryptionBundle; msg?: string }>({
    url: `/room/${roomId}/encryption`, method: 'get'
  })
}

export function saveRoomEncryption(roomId: number, data: {
  version: number
  sender_public_key: JsonWebKey
  envelopes: Record<string, { iv: string; ciphertext: string }>
}) {
  return request<{ code: number; data?: { version: number; created?: boolean }; msg?: string }>({
    url: `/room/${roomId}/encryption`, method: 'post', data
  })
}
