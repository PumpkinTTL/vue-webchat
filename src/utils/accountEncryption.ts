import { getAccountEncryptionKey, getAccountEncryptionKeyVersions, saveAccountEncryptionKey, type AccountEncryptionKey } from '@/apis/encryption'
import { getLoginCredentials } from '@/utils/storage'

const KDF_ITERATIONS = 310_000
const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

function bytesToBase64(bytes: Uint8Array): string {
  let text = ''
  for (let index = 0; index < bytes.length; index += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  }
  return btoa(text)
}

function base64ToBytes(value: string): Uint8Array {
  const text = atob(value)
  const bytes = new Uint8Array(text.length)
  for (let index = 0; index < text.length; index++) bytes[index] = text.charCodeAt(index)
  return bytes
}

async function derivePasswordKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', textEncoder.encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: KDF_ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

async function protectPrivateKey(privateKey: JsonWebKey, password: string, salt: Uint8Array) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await derivePasswordKey(password, salt)
  const plaintext = textEncoder.encode(JSON.stringify(privateKey))
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext)
  return `${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(ciphertext))}`
}

async function unlockPrivateKey(wrapped: string, password: string, salt: Uint8Array): Promise<JsonWebKey> {
  const [ivText, ciphertextText] = wrapped.split('.')
  if (!ivText || !ciphertextText) throw new Error('账号加密密钥格式无效')
  const key = await derivePasswordKey(password, salt)
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(ivText) }, key, base64ToBytes(ciphertextText),
  )
  return JSON.parse(textDecoder.decode(plaintext)) as JsonWebKey
}

export interface AccountEncryptionSession {
  protocol: string
  engine: string
  userId: number
  publicKey: JsonWebKey
  privateKey: CryptoKey
  keyVersion: number
  privateKeys: Array<{ keyVersion: number; publicKey: JsonWebKey; privateKey: CryptoKey }>
}

let session: AccountEncryptionSession | null = null
const restoreRequests = new Map<number, Promise<AccountEncryptionSession | null>>()

export function getAccountEncryptionSession() {
  return session
}

export async function initializeAccountEncryption(userId: number, password: string): Promise<AccountEncryptionSession> {
  if (!password) throw new Error('账号密码不能为空')
  if (session?.userId === userId) return session
  const existing = await getAccountEncryptionKey()
  let record = existing.data
  if (!record) {
    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey', 'deriveBits']) as CryptoKeyPair
    const publicKey = await crypto.subtle.exportKey('jwk', pair.publicKey)
    const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
    const salt = crypto.getRandomValues(new Uint8Array(16))
    const wrapped = await protectPrivateKey(privateJwk, password, salt)
    const saved = await saveAccountEncryptionKey({
      public_key: publicKey, salt: bytesToBase64(salt), wrapped_private_key: wrapped, key_version: 1
    })
    if (saved.code !== 0 || !saved.data) throw new Error(saved.msg || '账号加密密钥初始化失败')
    record = saved.data
  }
  const privateJwk = await unlockPrivateKey(record.wrapped_private_key, password, base64ToBytes(record.salt))
  const privateKey = await crypto.subtle.importKey('jwk', privateJwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey', 'deriveBits'])
  const versionsResult = await getAccountEncryptionKeyVersions().catch(() => ({ code: 1, data: [] as AccountEncryptionKey[] }))
  const versionRecords = versionsResult.code === 0 && versionsResult.data.length ? versionsResult.data : [record]
  const privateKeys: Array<{ keyVersion: number; publicKey: JsonWebKey; privateKey: CryptoKey }> = []
  for (const versionRecord of versionRecords) {
    try {
      const versionJwk = versionRecord.key_version === record.key_version
        ? privateJwk
        : await unlockPrivateKey(versionRecord.wrapped_private_key, password, base64ToBytes(versionRecord.salt))
      privateKeys.push({
        keyVersion: versionRecord.key_version,
        publicKey: versionRecord.public_key,
        privateKey: versionRecord.key_version === record.key_version
          ? privateKey
          : await crypto.subtle.importKey('jwk', versionJwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey', 'deriveBits']),
      })
    } catch (error) {
      console.warn('[Encryption] 旧账号密钥版本无法解锁', versionRecord.key_version, error)
    }
  }
  session = {
    protocol: record.protocol,
    engine: 'AES-256-GCM + P-256 ECDH',
    userId,
    publicKey: record.public_key,
    privateKey,
    keyVersion: record.key_version,
    privateKeys,
  }
  return session
}

/** 使用当前登录态中已保存的“记住我”凭证恢复密钥，不改变登录态。 */
export async function tryRestoreAccountEncryption(userId: number): Promise<AccountEncryptionSession | null> {
  if (session?.userId === userId) return session
  const pending = restoreRequests.get(userId)
  if (pending) return pending
  const request = (async () => {
    const credentials = getLoginCredentials()
    if (!credentials?.password) return null
    try {
      return await initializeAccountEncryption(userId, credentials.password)
    } catch (error) {
      console.warn('[Encryption] 登录态存在，但账号密钥暂时无法解锁', error)
      return null
    }
  })()
  restoreRequests.set(userId, request)
  try {
    return await request
  } finally {
    if (restoreRequests.get(userId) === request) restoreRequests.delete(userId)
  }
}

export function clearAccountEncryptionSession() {
  session = null
  restoreRequests.clear()
}
