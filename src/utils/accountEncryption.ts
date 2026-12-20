import { getAccountEncryptionKey, saveAccountEncryptionKey } from '@/apis/encryption'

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
}

let session: AccountEncryptionSession | null = null

export function getAccountEncryptionSession() {
  return session
}

export async function initializeAccountEncryption(userId: number, password: string): Promise<AccountEncryptionSession> {
  if (!password) throw new Error('账号密码不能为空')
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
  session = {
    protocol: record.protocol,
    engine: 'AES-256-GCM + P-256 ECDH',
    userId,
    publicKey: record.public_key,
    privateKey,
    keyVersion: record.key_version,
  }
  return session
}

export function clearAccountEncryptionSession() {
  session = null
}
