import { getRoomEncryption, saveRoomEncryption } from '@/apis/encryption'
import { getAccountEncryptionSession } from '@/utils/accountEncryption'

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const roomKeys = new Map<number, { version: number; key: CryptoKey }>()

function b64(bytes: Uint8Array) {
  let text = ''
  for (let index = 0; index < bytes.length; index += 0x8000) text += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  return btoa(text)
}

function bytes(value: string) {
  const text = atob(value)
  const output = new Uint8Array(text.length)
  for (let index = 0; index < text.length; index++) output[index] = text.charCodeAt(index)
  return output
}

async function deriveWrapKey(session: NonNullable<ReturnType<typeof getAccountEncryptionSession>>, publicJwk: JsonWebKey, roomId: number, version: number) {
  const publicKey = await crypto.subtle.importKey('jwk', publicJwk, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: publicKey }, session.privateKey, 256)
  const material = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: encoder.encode(`room:${roomId}:v${version}`), info: encoder.encode('account-room-key-wrap') },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

async function wrapRoomKey(session: NonNullable<ReturnType<typeof getAccountEncryptionSession>>, roomId: number, version: number, publicJwk: JsonWebKey, roomKey: Uint8Array) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const wrapper = await deriveWrapKey(session, publicJwk, roomId, version)
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrapper, roomKey)
  return { iv: b64(iv), ciphertext: b64(new Uint8Array(encrypted)) }
}

async function unwrapRoomKey(session: NonNullable<ReturnType<typeof getAccountEncryptionSession>>, roomId: number, version: number, senderPublicKey: JsonWebKey, envelope: { iv: string; ciphertext: string }) {
  const wrapper = await deriveWrapKey(session, senderPublicKey, roomId, version)
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(envelope.iv) }, wrapper, bytes(envelope.ciphertext)))
}

async function importRoomKey(raw: Uint8Array) {
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

export async function ensureRoomEncryptionKey(roomId: number): Promise<{ version: number; key: CryptoKey } | null> {
  const cached = roomKeys.get(roomId)
  if (cached) return cached
  const session = getAccountEncryptionSession()
  if (!session) return null
  const bundle = await getRoomEncryption(roomId)
  if (bundle.code !== 0 || !bundle.data) return null
  const existing = bundle.data.room_key
  if (existing) {
    const envelope = existing.envelopes[String(session.userId)]
    if (!envelope) return null
    const raw = await unwrapRoomKey(session, roomId, existing.version, existing.sender_public_key, envelope)
    const value = { version: existing.version, key: await importRoomKey(raw) }
    roomKeys.set(roomId, value)
    return value
  }
  if (!bundle.data.members.length || bundle.data.members.some(member => !member.public_key)) return null
  const version = 1
  const raw = crypto.getRandomValues(new Uint8Array(32))
  const envelopes: Record<string, { iv: string; ciphertext: string }> = {}
  for (const member of bundle.data.members) {
    envelopes[String(member.user_id)] = await wrapRoomKey(session, roomId, version, member.public_key, raw)
  }
  const saved = await saveRoomEncryption(roomId, { version, sender_public_key: session.publicKey, envelopes })
  if (saved.code !== 0) return null
  const value = { version, key: await importRoomKey(raw) }
  roomKeys.set(roomId, value)
  return value
}

export async function encryptRoomText(roomId: number, text: string) {
  const room = await ensureRoomEncryptionKey(roomId)
  if (!room) return null
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const aad = encoder.encode(`room:${roomId}:text:v${room.version}`)
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, room.key, encoder.encode(text))
  return {
    content: `e2ee:v1:${b64(iv)}.${b64(new Uint8Array(ciphertext))}`,
    encryption: { version: 1, key_version: room.version, algorithm: 'AES-256-GCM' },
  }
}

export async function decryptRoomText(roomId: number, content: string, encryption?: { version?: number; key_version?: number }) {
  if (!content.startsWith('e2ee:v1:')) return content
  const room = await ensureRoomEncryptionKey(roomId)
  if (!room) return '此消息已加密，当前账号无法解密'
  const value = content.slice('e2ee:v1:'.length).split('.')
  if (value.length !== 2) return '加密消息格式无效'
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytes(value[0]), additionalData: encoder.encode(`room:${roomId}:text:v${encryption?.key_version || room.version}`) },
      room.key,
      bytes(value[1]),
    )
    return decoder.decode(plain)
  } catch {
    return '此消息无法解密'
  }
}

export function clearRoomEncryptionCache(roomId?: number) {
  if (roomId) roomKeys.delete(roomId)
  else roomKeys.clear()
}
