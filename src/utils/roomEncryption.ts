import { getRoomEncryption, saveRoomEncryption, type RoomEncryptionBundle } from '@/apis/encryption'
import { getMessageList, migrateEncryptedMessages } from '@/apis/message'
import { getAccountEncryptionSession, tryRestoreAccountEncryption } from '@/utils/accountEncryption'
import { getUserInfo } from '@/utils/storage'

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const roomKeys = new Map<string, { version: number; key: CryptoKey }>()
const roomBundles = new Map<string, { bundle: RoomEncryptionBundle; fetchedAt: number }>()
const pendingBundleLoads = new Map<string, Promise<RoomEncryptionBundle | null>>()
const pendingKeyResolutions = new Map<string, Promise<RoomEncryptionKey | null>>()
let cacheGeneration = 0
const WRITE_BUNDLE_TTL_MS = 5_000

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

async function unwrapWithAnyAccountKey(session: NonNullable<ReturnType<typeof getAccountEncryptionSession>>, roomId: number, version: number, senderPublicKey: JsonWebKey, envelope: { iv: string; ciphertext: string }) {
  const candidates = session.privateKeys?.length ? session.privateKeys : [{ keyVersion: session.keyVersion, publicKey: session.publicKey, privateKey: session.privateKey }]
  for (const candidate of candidates) {
    try {
      const candidateSession = { ...session, privateKey: candidate.privateKey }
      return await unwrapRoomKey(candidateSession, roomId, version, senderPublicKey, envelope)
    } catch {
      // 尝试下一个账号密钥历史版本。
    }
  }
  throw new Error('没有可用的账号密钥版本')
}

async function importRoomKey(raw: Uint8Array) {
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

type EnsureRoomEncryptionOptions = { repair?: boolean; refresh?: boolean; version?: number; writing?: boolean }
export interface RoomEncryptionKey {
  version: number
  key: CryptoKey
  canEncrypt: boolean
}

function ownerKey(roomId: number, userId: number) {
  return `${userId}:${roomId}`
}

function cacheKey(roomId: number, version: number, userId: number) {
  return `${ownerKey(roomId, userId)}:${version}`
}

function findCachedRoomKey(roomId: number, userId: number, version?: number) {
  if (version) return roomKeys.get(cacheKey(roomId, version, userId)) ?? null
  const prefix = `${ownerKey(roomId, userId)}:`
  let latest: { version: number; key: CryptoKey } | null = null
  for (const [key, value] of roomKeys) {
    if (key.startsWith(prefix) && (!latest || value.version > latest.version)) latest = value
  }
  return latest
}

function bundleKeySets(bundle: RoomEncryptionBundle) {
  const memberIds = (bundle.member_ids || bundle.members.map(member => Number(member.user_id))).map(Number)
  const readyMemberIds = (bundle.ready_member_ids || bundle.members.map(member => Number(member.user_id))).map(Number)
  return {
    memberIds,
    waitingForMembers: memberIds.some(memberId => !readyMemberIds.includes(memberId)),
  }
}

async function loadRoomBundle(roomId: number, userId: number, force = false) {
  const owner = ownerKey(roomId, userId)
  const cached = roomBundles.get(owner)
  if (!force && cached) return cached.bundle

  const inFlight = pendingBundleLoads.get(owner)
  if (inFlight) {
    if (!force) return inFlight
    try { await inFlight } catch { /* 强制刷新时忽略上一轮失败 */ }
  }

  const generation = cacheGeneration
  const request = getRoomEncryption(roomId)
    .then(result => {
      if (result.code !== 0 || !result.data) return null
      if (generation === cacheGeneration) {
        roomBundles.set(owner, { bundle: result.data, fetchedAt: Date.now() })
      }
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

async function saveNewRoomKey(roomId: number, session: NonNullable<ReturnType<typeof getAccountEncryptionSession>>, bundle: RoomEncryptionBundle) {
  if (!bundle.members.length || (bundle.member_ids?.length && bundle.members.length < bundle.member_ids.length)) return null
  const latestVersion = Math.max(0, ...(bundle.room_keys || []).map(item => Number(item.version) || 0), Number(bundle.room_key?.version) || 0)
  const version = latestVersion + 1
  const raw = crypto.getRandomValues(new Uint8Array(32))
  const envelopes: Record<string, { iv: string; ciphertext: string }> = {}
  for (const member of bundle.members) {
    envelopes[String(member.user_id)] = await wrapRoomKey(session, roomId, version, member.public_key, raw)
  }
  const saved = await saveRoomEncryption(roomId, { version, sender_public_key: session.publicKey, envelopes })
  if (saved.code !== 0) return null
  const authoritativeVersion = Number(saved.data?.version || 0)
  if (saved.data?.created !== true || authoritativeVersion !== version) {
    const fresh = await loadRoomBundle(roomId, session.userId, true)
    const latest = fresh?.room_key
    if (!fresh || !latest) return null
    const ownEnvelope = latest.envelopes[String(session.userId)]
    if (!ownEnvelope) return null
    try {
      const raw = await unwrapWithAnyAccountKey(session, roomId, latest.version, latest.sender_public_key, ownEnvelope)
      const recovered = { version: latest.version, key: await importRoomKey(raw) }
      roomKeys.set(cacheKey(roomId, latest.version, session.userId), recovered)
      return { ...recovered, canEncrypt: Boolean(fresh.enabled) }
    } catch {
      return null
    }
  }
  const value = { version, key: await importRoomKey(raw) }
  roomKeys.set(cacheKey(roomId, version, session.userId), value)
  const roomKey = {
    version,
    sender_user_id: session.userId,
    sender_public_key: session.publicKey,
    envelopes,
    envelope_member_ids: bundle.members.map(member => Number(member.user_id)),
    complete: true,
  }
  bundle.room_key = roomKey
  bundle.room_keys = [roomKey, ...(bundle.room_keys || []).filter(item => item.version !== version)]
  bundle.enabled = true
  roomBundles.set(ownerKey(roomId, session.userId), { bundle, fetchedAt: Date.now() })
  return { ...value, canEncrypt: true }
}

async function completeExistingRoomKey(roomId: number, session: NonNullable<ReturnType<typeof getAccountEncryptionSession>>, bundle: RoomEncryptionBundle, existing: NonNullable<RoomEncryptionBundle['room_key']>) {
  if (Number(existing.sender_user_id) !== session.userId) return null
  const envelope = existing.envelopes[String(session.userId)]
  if (!envelope) return null
  try {
    const raw = await unwrapWithAnyAccountKey(session, roomId, existing.version, existing.sender_public_key, envelope)
    const existingMemberIds = new Set((existing.envelope_member_ids || Object.keys(existing.envelopes).map(Number)).map(Number))
    const envelopes = { ...existing.envelopes }
    for (const member of bundle.members) {
      if (!existingMemberIds.has(Number(member.user_id))) {
        envelopes[String(member.user_id)] = await wrapRoomKey(session, roomId, existing.version, member.public_key, raw)
      }
    }
    const saved = await saveRoomEncryption(roomId, {
      version: existing.version,
      sender_public_key: existing.sender_public_key,
      envelopes,
    })
    if (saved.code !== 0 || Number(saved.data?.version || 0) !== existing.version) return null
    const value = { version: existing.version, key: await importRoomKey(raw) }
    roomKeys.set(cacheKey(roomId, existing.version, session.userId), value)
    existing.envelopes = envelopes
    existing.envelope_member_ids = bundle.members.map(member => Number(member.user_id))
    existing.complete = true
    bundle.room_key = existing
    const roomKeyIndex = (bundle.room_keys || []).findIndex(item => item.version === existing.version)
    if (roomKeyIndex >= 0) bundle.room_keys![roomKeyIndex] = existing
    bundle.enabled = true
    roomBundles.set(ownerKey(roomId, session.userId), { bundle, fetchedAt: Date.now() })
    return { ...value, canEncrypt: true }
  } catch {
    return null
  }
}

async function resolveRoomEncryptionKey(
  roomId: number,
  session: NonNullable<ReturnType<typeof getAccountEncryptionSession>>,
  options: EnsureRoomEncryptionOptions,
): Promise<RoomEncryptionKey | null> {
  const owner = ownerKey(roomId, session.userId)
  const cached = options.repair ? null : findCachedRoomKey(roomId, session.userId, options.version)
  const cachedBundle = roomBundles.get(owner)
  const canUseCachedKey = Boolean(cached) && !options.refresh && (
    Boolean(options.version)
    || (!options.writing && !options.repair)
    || (!options.repair && cachedBundle && Date.now() - cachedBundle.fetchedAt <= WRITE_BUNDLE_TTL_MS)
  )
  if (cached && canUseCachedKey) {
    return { ...cached, canEncrypt: Boolean(cachedBundle?.bundle.enabled) }
  }

  const hasBundleVersion = (bundle: RoomEncryptionBundle | undefined, version?: number) => {
    if (!bundle) return false
    if (!version) return Boolean(bundle.room_key)
    return Boolean(bundle.room_keys?.some(item => Number(item.version) === version) || Number(bundle.room_key?.version) === version)
  }
  const forceRefresh = Boolean(options.repair || options.refresh || (cachedBundle && options.version && !hasBundleVersion(cachedBundle.bundle, options.version)))
  const bundle = await loadRoomBundle(roomId, session.userId, forceRefresh)
  if (!bundle) return null

  const { memberIds, waitingForMembers } = bundleKeySets(bundle)
  const keys = bundle.room_keys?.length ? bundle.room_keys : (bundle.room_key ? [bundle.room_key] : [])
  const wanted = options.version ? keys.find(item => Number(item.version) === options.version) : keys[0]
  if (options.version && !wanted) return null
  const envelopeMemberIds = new Set((wanted?.envelope_member_ids || Object.keys(wanted?.envelopes || {}).map(Number)).map(Number))
  const complete = Boolean(wanted && memberIds.every(memberId => envelopeMemberIds.has(memberId)))

  if (!options.version && !waitingForMembers && !complete) {
    if (wanted && Number(wanted.sender_user_id) === session.userId) {
      const completed = await completeExistingRoomKey(roomId, session, bundle, wanted)
      if (completed) return completed
    }
    const created = await saveNewRoomKey(roomId, session, bundle)
    if (created) return created
  }
  if (options.repair && !waitingForMembers && bundle.members.length === memberIds.length) {
    const rotated = await saveNewRoomKey(roomId, session, bundle)
    if (rotated) return rotated
  }
  if (!wanted) return null

  let value = roomKeys.get(cacheKey(roomId, wanted.version, session.userId)) ?? null
  if (!value && wanted.envelopes[String(session.userId)]) {
    try {
      const raw = await unwrapWithAnyAccountKey(session, roomId, wanted.version, wanted.sender_public_key, wanted.envelopes[String(session.userId)])
      value = { version: wanted.version, key: await importRoomKey(raw) }
      roomKeys.set(cacheKey(roomId, wanted.version, session.userId), value)
    } catch {
      // 当前信封损坏时返回不可用；已成功解开的旧版本仍保留在缓存中。
    }
  }
  return value ? { ...value, canEncrypt: Boolean(bundle.enabled && complete && !waitingForMembers) } : null
}

export async function ensureRoomEncryptionKey(roomId: number, options: EnsureRoomEncryptionOptions = {}): Promise<RoomEncryptionKey | null> {
  let session = getAccountEncryptionSession()
  if (!session) {
    const userId = Number(getUserInfo()?.id || 0)
    if (userId) session = await tryRestoreAccountEncryption(userId)
  }
  if (!session) return null

  const key = `${ownerKey(roomId, session.userId)}:${options.repair ? 'repair' : options.refresh ? 'refresh' : options.version ?? 'latest'}:${options.writing ? 'write' : 'read'}`
  if (!options.repair && !options.refresh) {
    const pending = pendingKeyResolutions.get(key)
    if (pending) return pending
  }
  const task = resolveRoomEncryptionKey(roomId, session, options)
  if (!options.repair && !options.refresh) pendingKeyResolutions.set(key, task)
  try {
    return await task
  } finally {
    if (pendingKeyResolutions.get(key) === task) pendingKeyResolutions.delete(key)
  }
}

export function getCachedRoomEncryptionBundle(roomId: number, userId: number) {
  return roomBundles.get(ownerKey(roomId, userId))?.bundle ?? null
}

async function encryptTextWithKey(roomId: number, room: RoomEncryptionKey, text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const aad = encoder.encode(`room:${roomId}:text:v${room.version}`)
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, room.key, encoder.encode(text))
  return {
    content: `e2ee:v1:${b64(iv)}.${b64(new Uint8Array(ciphertext))}`,
    encryption: { version: 1, key_version: room.version, algorithm: 'AES-256-GCM' },
  }
}

export async function encryptRoomText(roomId: number, text: string) {
  const room = await ensureRoomEncryptionKey(roomId, { writing: true })
  if (!room?.canEncrypt) return null
  return encryptTextWithKey(roomId, room, text)
}

export async function decryptRoomText(roomId: number, content: string, encryption?: { version?: number; key_version?: number }) {
  if (!content.startsWith('e2ee:v1:')) return content
  const room = await ensureRoomEncryptionKey(roomId, { version: Number(encryption?.key_version || 0) || undefined })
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

/** 在浏览器端逐页读取历史文本，使用当前房间密钥后分批回写密文。 */
export async function migratePlaintextRoomMessages(roomId: number): Promise<number> {
  const room = await ensureRoomEncryptionKey(roomId, { writing: true })
  if (!room?.canEncrypt) return 0
  let page = 1
  let updated = 0
  while (page <= 1000) {
    const result = await getMessageList(roomId, page, 100)
    if (result.code !== 0 || !result.data?.messages?.length) break
    const batch: Array<{ id: number | string; content: string; encryption: Record<string, unknown> }> = []
    for (const message of result.data.messages) {
      if (!['normal', 'text', 'reply'].includes(message.type) || !message.text || message.text.startsWith('e2ee:v1:')) continue
      const encrypted = await encryptTextWithKey(roomId, room, message.text)
      batch.push({ id: message.id, content: encrypted.content, encryption: encrypted.encryption })
    }
    if (batch.length) {
      const saved = await migrateEncryptedMessages(roomId, batch)
      if (saved.code !== 0) throw new Error(saved.msg || '历史消息迁移失败')
      updated += Number(saved.data?.updated || 0)
    }
    if (!result.data.has_more) break
    page++
  }
  return updated
}

export function clearRoomEncryptionCache(roomId?: number) {
  cacheGeneration++
  if (roomId) {
    const match = (key: string) => key.includes(`:${roomId}:`) || key.endsWith(`:${roomId}`)
    for (const key of roomKeys.keys()) if (match(key)) roomKeys.delete(key)
    for (const key of roomBundles.keys()) if (key.endsWith(`:${roomId}`)) roomBundles.delete(key)
    for (const key of pendingBundleLoads.keys()) if (key.endsWith(`:${roomId}`)) pendingBundleLoads.delete(key)
    for (const key of pendingKeyResolutions.keys()) if (key.includes(`:${roomId}:`)) pendingKeyResolutions.delete(key)
  } else {
    roomKeys.clear()
    roomBundles.clear()
    pendingBundleLoads.clear()
    pendingKeyResolutions.clear()
  }
}
