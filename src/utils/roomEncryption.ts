import { getRoomEncryption, getRoomEncryptionStatus, type RoomEncryptionBundle } from '@/apis/encryption'
import { getMessageList, migrateEncryptedMessages } from '@/apis/message'
import { getAccountEncryptionSession, tryRestoreAccountEncryption } from '@/utils/accountEncryption'
import { getUserInfo } from '@/utils/storage'

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const roomKeys = new Map<string, { version: number; key: CryptoKey }>()
const roomBundles = new Map<string, { bundle: RoomEncryptionBundle; fetchedAt: number }>()
const pendingBundleLoads = new Map<string, Promise<RoomEncryptionBundle | null>>()
const serverStatusCache = new Map<number, { status: NonNullable<RoomEncryptionBundle['server_message_encryption']>; fetchedAt: number }>()
const pendingServerStatus = new Map<number, Promise<NonNullable<RoomEncryptionBundle['server_message_encryption']>>>()
const SERVER_STATUS_TTL_MS = 15_000
let cacheGeneration = 0

type LegacyAccountSession = NonNullable<ReturnType<typeof getAccountEncryptionSession>>

function bytes(value: string) {
  const text = atob(value)
  const output = new Uint8Array(text.length)
  for (let index = 0; index < text.length; index++) output[index] = text.charCodeAt(index)
  return output
}

async function deriveWrapKey(session: LegacyAccountSession, publicJwk: JsonWebKey, roomId: number, version: number) {
  const publicKey = await crypto.subtle.importKey('jwk', publicJwk, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: publicKey }, session.privateKey, 256)
  const material = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: encoder.encode(`room:${roomId}:v${version}`), info: encoder.encode('account-room-key-wrap') },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  )
}

async function unwrapRoomKey(session: LegacyAccountSession, roomId: number, version: number, senderPublicKey: JsonWebKey, envelope: { iv: string; ciphertext: string }) {
  const wrapper = await deriveWrapKey(session, senderPublicKey, roomId, version)
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(envelope.iv) }, wrapper, bytes(envelope.ciphertext)))
}

async function unwrapWithAnyAccountKey(session: LegacyAccountSession, roomId: number, version: number, senderPublicKey: JsonWebKey, envelope: { iv: string; ciphertext: string }) {
  const candidates = session.privateKeys?.length ? session.privateKeys : [{ keyVersion: session.keyVersion, publicKey: session.publicKey, privateKey: session.privateKey }]
  for (const candidate of candidates) {
    try {
      return await unwrapRoomKey({ ...session, privateKey: candidate.privateKey }, roomId, version, senderPublicKey, envelope)
    } catch {
      // 尝试下一个旧账号密钥版本。
    }
  }
  throw new Error('没有可用的旧账号密钥版本')
}

function ownerKey(roomId: number, userId: number) {
  return `${userId}:${roomId}`
}

function cacheKey(roomId: number, version: number, userId: number) {
  return `${ownerKey(roomId, userId)}:${version}`
}

async function loadLegacyRoomBundle(roomId: number, userId: number): Promise<RoomEncryptionBundle | null> {
  const owner = ownerKey(roomId, userId)
  const cached = roomBundles.get(owner)
  if (cached) return cached.bundle
  const inFlight = pendingBundleLoads.get(owner)
  if (inFlight) return inFlight

  const generation = cacheGeneration
  const request = getRoomEncryption(roomId)
    .then(result => {
      if (result.code !== 0 || !result.data) return null
      if (generation === cacheGeneration) roomBundles.set(owner, { bundle: result.data, fetchedAt: Date.now() })
      return result.data
    })
    .catch(() => null)
  pendingBundleLoads.set(owner, request)
  try {
    return await request
  } finally {
    if (pendingBundleLoads.get(owner) === request) pendingBundleLoads.delete(owner)
  }
}

/** 旧版 e2ee:v1 只读/迁移路径：只解包已存在的旧私钥，不创建新浏览器密钥。 */
async function resolveLegacyRoomKey(roomId: number, version: number) {
  let session = getAccountEncryptionSession()
  if (!session) {
    const userId = Number(getUserInfo()?.id || 0)
    if (userId) session = await tryRestoreAccountEncryption(userId)
  }
  if (!session) return null

  const keyId = cacheKey(roomId, version, session.userId)
  const cached = roomKeys.get(keyId)
  if (cached) return cached
  const bundle = await loadLegacyRoomBundle(roomId, session.userId)
  if (!bundle) return null
  const keys = bundle.room_keys?.length ? bundle.room_keys : (bundle.room_key ? [bundle.room_key] : [])
  const wanted = keys.find(item => Number(item.version) === version)
  const envelope = wanted?.envelopes[String(session.userId)]
  if (!wanted || !envelope) return null
  try {
    const raw = await unwrapWithAnyAccountKey(session, roomId, wanted.version, wanted.sender_public_key, envelope)
    const key = await crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['decrypt'])
    const value = { version: wanted.version, key }
    roomKeys.set(keyId, value)
    return value
  } catch {
    return null
  }
}

export async function getServerMessageEncryptionStatus(roomId: number, refresh = false) {
  const cached = serverStatusCache.get(roomId)
  if (!refresh && cached && Date.now() - cached.fetchedAt <= SERVER_STATUS_TTL_MS) return cached.status
  const pending = pendingServerStatus.get(roomId)
  if (pending) return pending
  const request = getRoomEncryptionStatus(roomId)
    .then(result => {
      const status = result.data?.server_message_encryption
      if (result.code !== 0 || !status) throw new Error(result.msg || '无法获取消息加密状态')
      if (pendingServerStatus.get(roomId) === request) serverStatusCache.set(roomId, { status, fetchedAt: Date.now() })
      return status
    })
    .finally(() => {
      if (pendingServerStatus.get(roomId) === request) pendingServerStatus.delete(roomId)
    })
  pendingServerStatus.set(roomId, request)
  return request
}

export async function assertServerMessageEncryption(roomId: number) {
  const status = await getServerMessageEncryptionStatus(roomId).catch(() => null)
  if (!status?.enabled) throw new Error('服务端消息加密尚未配置，暂时不能发送')
  return status
}

/** 旧版 e2ee:v1 的严格解密路径：失败必须抛出，绝不能把错误提示当明文迁移。 */
export async function decryptLegacyRoomTextStrict(roomId: number, content: string, encryption?: { version?: number; key_version?: number }) {
  if (!content.startsWith('e2ee:v1:')) return content
  const keyVersion = Math.max(1, Number(encryption?.key_version || 1))
  const room = await resolveLegacyRoomKey(roomId, keyVersion)
  if (!room) throw new Error('旧版消息密钥不可用')
  const value = content.slice('e2ee:v1:'.length).split('.')
  if (value.length !== 2) throw new Error('旧版加密消息格式无效')
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes(value[0]), additionalData: encoder.encode(`room:${roomId}:text:v${keyVersion}`) },
    room.key,
    bytes(value[1]),
  )
  return decoder.decode(plain)
}

export async function decryptRoomTextResult(roomId: number, content: string, encryption?: { version?: number; key_version?: number }) {
  if (!content.startsWith('e2ee:v1:')) return { text: content, failed: false }
  try {
    return { text: await decryptLegacyRoomTextStrict(roomId, content, encryption), failed: false }
  } catch {
    return { text: '此消息无法解密或旧版密钥尚未解锁', failed: true }
  }
}

export async function decryptRoomText(roomId: number, content: string, encryption?: { version?: number; key_version?: number }) {
  return (await decryptRoomTextResult(roomId, content, encryption)).text
}

export type LegacyMigrationPageResult = {
  code: number
  msg?: string
  data?: { messages?: Array<{ id: number | string; type: string; text: string; encryption?: { version?: number; key_version?: number } }>; has_more?: boolean }
}

export function parseLegacyMigrationPage(result: LegacyMigrationPageResult, page: number) {
  if (result.code !== 0) throw new Error(result.msg || `读取旧消息第 ${page} 页失败`)
  if (!result.data || !Array.isArray(result.data.messages)) throw new Error(`旧消息第 ${page} 页响应无效`)
  return { messages: result.data.messages, hasMore: Boolean(result.data.has_more) }
}

/**
 * 旧版 E2EE 无损迁移：浏览器解出明文后交给服务端，服务端校验旧密文未变并立即用
 * 服务端密钥重新落库。无法解开的消息保留原样，绝不发送伪造或错误文本。
 */
export async function migrateLegacyRoomMessages(roomId: number): Promise<{ updated: number; skipped: number }> {
  const userId = Number(getUserInfo()?.id || 0)
  let page = 1
  let updated = 0
  let skipped = 0
  while (page <= 1000) {
    const result = await getMessageList(roomId, page, 100)
    const pageData = parseLegacyMigrationPage(result, page)
    if (pageData.messages.length === 0) return { updated, skipped }
    const batch: Array<{ id: number | string; plaintext: string; legacy_content: string }> = []
    for (const message of pageData.messages) {
      if (!['normal', 'text', 'reply'].includes(message.type) || !message.text?.startsWith('e2ee:v1:')) continue
      if (!getAccountEncryptionSession()) {
        const restored = userId ? await tryRestoreAccountEncryption(userId) : null
        if (!restored) throw new Error('需要先解锁旧版消息密钥，才能迁移旧密文')
      }
      const plaintext = await decryptLegacyRoomTextStrict(roomId, message.text, (message as any).encryption)
      batch.push({ id: message.id, plaintext, legacy_content: message.text })
    }
    if (batch.length) {
      const saved = await migrateEncryptedMessages(roomId, batch)
      if (saved.code !== 0) throw new Error(saved.msg || '历史消息迁移失败')
      updated += Number(saved.data?.updated || 0)
      skipped += Number(saved.data?.skipped || 0)
      clearRoomEncryptionCache(roomId)
    }
    if (!pageData.hasMore) return { updated, skipped }
    page++
  }
  throw new Error('旧版消息页数超过迁移上限 1000 页')
}

export function clearRoomEncryptionCache(roomId?: number) {
  cacheGeneration++
  if (roomId) {
    for (const key of roomKeys.keys()) if (key.includes(`:${roomId}:`)) roomKeys.delete(key)
    for (const key of roomBundles.keys()) if (key.endsWith(`:${roomId}`)) roomBundles.delete(key)
    for (const key of pendingBundleLoads.keys()) if (key.endsWith(`:${roomId}`)) pendingBundleLoads.delete(key)
    serverStatusCache.delete(roomId)
    pendingServerStatus.delete(roomId)
  } else {
    roomKeys.clear()
    roomBundles.clear()
    pendingBundleLoads.clear()
    serverStatusCache.clear()
    pendingServerStatus.clear()
  }
}
