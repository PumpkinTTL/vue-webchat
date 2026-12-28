/**
 * 消息相关 API
 */
import request from '@/utils/request'
import type { IntimacyInfo } from '@/types/intimacy'
import type { ClearRoomMessageOptions } from '@/types/messageDeletion'
import { getVideoMetadata } from '@/utils/video'

export interface Message {
  id: number | string
  room_id: number
  type: 'normal' | 'text' | 'image' | 'voice' | 'video' | 'file' | 'audio' | 'system' | 'reply'
  text: string
  time: string
  isOwn: boolean
  sender?: {
    id: number
    nickname: string
    avatar?: string
  }
  // 图片消息
  imageUrl?: string
  // 视频消息
  videoUrl?: string
  videoThumbnail?: string
  videoDuration?: number
  // 音频消息
  audioUrl?: string
  audioDuration?: number
  audioName?: string
  // 文件消息
  fileName?: string
  fileSize?: number
  fileExtension?: string
  fileUrl?: string
  // 通话记录（系统消息）
  call?: {
    duration: number
    status: 'ended' | 'failed' | 'canceled' | 'declined' | 'missed' | 'disconnected' | 'left_room'
  }
  // 引用回复
  reply_to?: {
    message_id: number
    content: string
    user_id: number
    nickname: string
    message_type: string
    deleted?: boolean
  }
  // 已读信息
  is_read?: boolean
  read_count?: number
  read_users?: Array<{
    user_id: number
    nickname: string
    read_at: string
  }>
  // 编辑信息
  edited?: boolean
  edited_at?: string
}

export interface MessageListResponse {
  code: number
  msg: string
  data: {
    messages: Message[]
    has_more: boolean
  }
}

export interface SendMessageResponse {
  code: number
  msg: string
  message?: string
  intimacy?: {
    code: number
    data: IntimacyInfo
  }
  data: {
    id: number | string  // 后端返回的是 id，可能是数字或字符串
    type?: string
    text?: string
    time?: string
    reply_to?: any
    imageUrl?: string   // 图片URL（后端返回的字段名）
    image_url?: string  // 备用字段
    videoUrl?: string   // 视频URL
    video_url?: string  // 备用字段
    videoThumbnail?: string  // 视频缩略图
    video_thumbnail?: string // 备用字段
    videoDuration?: number   // 视频时长
    video_duration?: number  // 备用字段
    audioUrl?: string   // 音频URL
    audio_url?: string  // 备用字段
    audioDuration?: number   // 音频时长
    audio_duration?: number  // 备用字段
    audioName?: string  // 音频文件名
    audio_name?: string // 备用字段
    content?: string    // 内容（可能包含图片/视频路径）
    fileName?: string   // 文件名
    fileSize?: number   // 文件大小
    fileExtension?: string // 文件扩展名
    fileUrl?: string    // 文件URL
  }
}

interface VideoUploadSession {
  upload_id: string
  chunk_size: number
  total_chunks: number
}

interface VideoUploadInitResponse {
  code: number
  msg?: string
  data?: VideoUploadSession
}

interface VideoUploadMutationResponse {
  code: number
  msg?: string
  data?: { chunk_index?: number }
}

interface SendVideoOptions {
  onProgress?: (progress: number) => void
}

const VIDEO_DIRECT_UPLOAD_MAX_BYTES = 32 * 1024 * 1024
const VIDEO_CHUNK_TIMEOUT = 600000
const VIDEO_COMPLETE_TIMEOUT = 600000

/**
 * 获取房间消息列表
 */
export interface MessageCursor {
  beforeTime: string
  beforeId: number
}

export function getMessageList(roomId: number, page: number = 1, limit: number = 20, lastTime?: string, cursor?: MessageCursor) {
  return request<MessageListResponse>({
    url: '/message/list',
    method: 'get',
    params: {
      room_id: roomId,
      page,
      limit,
      last_time: lastTime,
      before_time: cursor?.beforeTime,
      before_id: cursor?.beforeId
    }
  })
}

export function getUnreadCount(roomId: number) {
  return request<{ code: number; msg?: string; data: { unread_count: number } }>({
    url: '/message/unreadCount',
    method: 'get',
    params: { room_id: roomId },
  })
}

export function getMissingMessageIds(roomId: number, messageIds: number[]) {
  return request<{ code: number; data?: { missing_ids: number[] } }>({
    url: '/message/missingIds',
    method: 'post',
    data: { room_id: roomId, message_ids: messageIds }
  })
}

export type MessageMigrationItem =
  | { id: number | string; plaintext: string; legacy_content: string }
  | { id: number | string; content: string; encryption: Record<string, unknown> }

export function migrateEncryptedMessages(roomId: number, messages: MessageMigrationItem[]) {
  return request<{ code: number; data?: { updated: number; skipped?: number }; msg?: string }>({
    url: '/message/migrateEncrypted',
    method: 'post',
    data: { room_id: roomId, messages }
  })
}

/**
 * 发送文本消息
 */
export function sendTextMessage(roomId: number, content: string, replyTo?: number, encryption?: Record<string, unknown>) {
  return request<SendMessageResponse>({
    url: '/message/sendText',
    method: 'post',
    data: {
      room_id: roomId,
      content,
      reply_to: replyTo,
      encryption
    }
  })
}

/**
 * 发送图片消息
 */
export function sendImageMessage(roomId: number, image: File) {
  const formData = new FormData()
  formData.append('room_id', String(roomId))
  formData.append('image', image)

  return request<SendMessageResponse>({
    url: '/message/sendImage',
    method: 'post',
    data: formData,
    // 不要手动设置 Content-Type，让 Axios 自动设置正确的 multipart/form-data (带 boundary)
    timeout: 180000 // 180秒超时（3分钟），适配内网穿透慢速网络上传
  })
}

function initVideoUpload(roomId: number, video: File, metadata: {
  duration: number
  width: number
  height: number
}) {
  return request<VideoUploadInitResponse>({
    url: '/message/videoUpload/init',
    method: 'post',
    timeout: 60000,
    data: {
      room_id: roomId,
      file_name: video.name || 'video',
      file_size: video.size,
      mime_type: video.type || '',
      duration: metadata.duration,
      width: metadata.width,
      height: metadata.height
    }
  })
}

function uploadVideoChunk(uploadId: string, chunkIndex: number, chunk: Blob, onProgress?: (ratio: number) => void) {
  const formData = new FormData()
  formData.append('upload_id', uploadId)
  formData.append('chunk_index', String(chunkIndex))
  formData.append('chunk', chunk, `chunk_${chunkIndex}.part`)

  return request<VideoUploadMutationResponse>({
    url: '/message/videoUpload/chunk',
    method: 'post',
    data: formData,
    timeout: VIDEO_CHUNK_TIMEOUT,
    onUploadProgress: (event: { loaded: number; total?: number }) => {
      const ratio = event.total && event.total > 0 ? event.loaded / event.total : 0
      onProgress?.(Math.max(0, Math.min(1, ratio)))
    }
  })
}

function completeVideoUpload(uploadId: string, thumbnail: File | null) {
  const formData = new FormData()
  formData.append('upload_id', uploadId)
  if (thumbnail) {
    formData.append('cover', thumbnail, thumbnail.name || 'video-cover.jpg')
  }

  return request<SendMessageResponse>({
    url: '/message/videoUpload/complete',
    method: 'post',
    data: formData,
    timeout: VIDEO_COMPLETE_TIMEOUT
  })
}

function abortVideoUpload(uploadId: string) {
  return request<{ code: number; msg?: string }>({
    url: '/message/videoUpload/abort',
    method: 'post',
    data: { upload_id: uploadId },
    timeout: 20000
  })
}

function videoUploadFailure(message: string): Error {
  return new Error(message || '视频发送失败')
}

function assertVideoResponse<T extends { code: number; msg?: string; message?: string }>(
  response: T,
  fallback: string
): T {
  if (!response || response.code !== 0) {
    throw videoUploadFailure(response?.msg || response?.message || fallback)
  }
  return response
}

const waitBeforeChunkRetry = (attempt: number) =>
  new Promise<void>(resolve => setTimeout(resolve, 700 * attempt))

async function uploadChunkWithRetry(
  uploadId: string,
  chunkIndex: number,
  chunk: Blob,
  onProgress?: (ratio: number) => void
) {
  let lastError: unknown
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await uploadVideoChunk(uploadId, chunkIndex, chunk, onProgress)
      return assertVideoResponse(response, `第 ${chunkIndex + 1} 个视频分块上传失败`)
    } catch (error) {
      lastError = error
      const status = (error as { response?: { status?: number } })?.response?.status
      if (status === 400 || status === 401 || status === 403 || attempt === 3) {
        throw error
      }
      await waitBeforeChunkRetry(attempt)
    }
  }
  throw lastError instanceof Error ? lastError : new Error('视频分块上传失败')
}

async function uploadVideoDirect(roomId: number, video: File, options: SendVideoOptions, thumbnail: File | null) {
  const formData = new FormData()
  formData.append('room_id', String(roomId))
  formData.append('video', video)
  if (thumbnail) {
    formData.append('thumbnail', thumbnail, thumbnail.name || 'video-cover.jpg')
  }

  return request<SendMessageResponse>({
    url: '/message/sendVideo',
    method: 'post',
    data: formData,
    // 不要手动设置 Content-Type，让 Axios 自动设置正确的 multipart/form-data (带 boundary)
    timeout: 600000,
    onUploadProgress: (event: { loaded: number; total?: number }) => {
      if (!event.total || event.total <= 0) return
      options.onProgress?.(Math.min(99, (event.loaded / event.total) * 100))
    }
  })
}

/**
 * 发送视频消息：32MB 以内走单个请求；更大的文件自动拆成 16MB 分块，
 * 绕过 Cloudflare 100MB 单请求限制，并用真实上传事件更新进度。
 * 完成接口和每个分块都可安全重试，服务端会话会阻止重复合并和重复发消息。
 */
export async function sendVideoMessage(roomId: number, video: File, options: SendVideoOptions = {}) {
  const metadata = await getVideoMetadata(video).catch(() => ({
    duration: 0,
    width: 0,
    height: 0,
    thumbnail: null
  }))

  if (video.size <= VIDEO_DIRECT_UPLOAD_MAX_BYTES) {
    const result = await uploadVideoDirect(roomId, video, options, metadata.thumbnail)
    const checked = assertVideoResponse(result, '视频发送失败')
    options.onProgress?.(100)
    return checked
  }

  options.onProgress?.(0)
  const init = assertVideoResponse(
    await initVideoUpload(roomId, video, metadata),
    '初始化视频上传失败'
  )
  const session = init.data
  if (!session || !session.upload_id || !session.chunk_size || !session.total_chunks) {
    throw new Error('视频上传会话数据不完整')
  }

  let completedBytes = 0
  let completionStarted = false
  try {
    for (let chunkIndex = 0; chunkIndex < session.total_chunks; chunkIndex++) {
      const start = chunkIndex * session.chunk_size
      const end = Math.min(video.size, start + session.chunk_size)
      const chunk = video.slice(start, end, video.type || 'application/octet-stream')
      await uploadChunkWithRetry(session.upload_id, chunkIndex, chunk, (ratio) => {
        const currentBytes = start + (end - start) * ratio
        options.onProgress?.(Math.min(99, (currentBytes / video.size) * 100))
      })
      completedBytes = end
      options.onProgress?.(Math.min(99, (completedBytes / video.size) * 100))
    }

    completionStarted = true
    let lastCompleteError: unknown
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const result = assertVideoResponse(
          await completeVideoUpload(session.upload_id, metadata.thumbnail),
          '视频发送失败'
        )
        options.onProgress?.(100)
        return result
      } catch (error) {
        lastCompleteError = error
        if (attempt === 3) throw error
        await waitBeforeChunkRetry(attempt)
      }
    }
    throw lastCompleteError instanceof Error ? lastCompleteError : new Error('视频发送失败')
  } catch (error) {
    // 完成请求一旦发出就保留会话：服务端可能已经创建消息，重试必须走幂等结果。
    if (!completionStarted) {
      void abortVideoUpload(session.upload_id).catch(() => {})
    }
    throw error
  }
}

/**
 * 发送音频消息
 */
export function sendAudioMessage(roomId: number, audio: File, duration = 0) {
  const formData = new FormData()
  formData.append('room_id', String(roomId))
  formData.append('audio', audio)
  if (Number.isFinite(duration) && duration > 0) formData.append('duration', String(duration))

  return request<SendMessageResponse>({
    url: '/message/sendAudio',
    method: 'post',
    data: formData,
    // 不要手动设置 Content-Type，让 Axios 自动设置正确的 multipart/form-data (带 boundary)
    timeout: 600000 // 600秒超时（10分钟），与视频一致，适配内网穿透慢速网络
  })
}

/**
 * 发送文件消息
 */
export function sendFileMessage(roomId: number, file: File) {
  const formData = new FormData()
  formData.append('room_id', String(roomId))
  formData.append('file', file)
  
  return request<SendMessageResponse>({
    url: '/message/sendFile',
    method: 'post',
    data: formData,
    // 不要手动设置 Content-Type，让 Axios 自动设置正确的 multipart/form-data (带 boundary)
    timeout: 300000 // 300秒超时（5分钟），匹配旧版HTML配置，适配内网穿透慢速网络
  })
}

/**
 * 撤回消息
 */
export function recallMessage(messageId: number) {
  return request<{ code: number; msg: string }>({
    url: '/message/recall',
    method: 'post',
    data: { message_id: messageId }
  })
}

/**
 * 焚毁消息
 */
export function burnMessage(messageId: number) {
  return request<{ code: number; msg: string }>({
    url: '/message/burn',
    method: 'post',
    data: { message_id: messageId }
  })
}

/**
 * 标记消息已读
 */
export function markMessagesRead(messageIds: number[]) {
  return request<{ code: number; msg: string; data: { count: number } }>({
    url: '/message/markRead',
    method: 'post',
    data: { message_ids: messageIds }
  })
}

/**
 * 清理房间消息
 */
export function clearRoomMessages(roomId: number, hardDelete: boolean = false, options?: ClearRoomMessageOptions) {
  return request<{ code: number; msg: string }>({
    url: '/message/clearRoom',
    method: 'post',
    data: {
      room_id: roomId,
      hard_delete: hardDelete,
      ...(hardDelete && options ? options : {})
    }
  })
}

/**
 * 编辑文本消息
 */
export function editMessage(messageId: number, content: string) {
  return request<SendMessageResponse>({
    url: '/message/edit',
    method: 'put',
    data: {
      message_id: messageId,
      content
    }
  })
}

/**
 * 搜索聊天记录参数
 */
export interface SearchMessagesParams {
  room_id: number
  keyword?: string
  type?: string        // '' | 'text' | 'image' | 'video' | 'audio' | 'file'
  date_from?: string
  date_to?: string
  page?: number
  limit?: number
}

/**
 * 聊天统计数据
 */
export interface MessageStatistics {
  total: number
  by_type: Record<string, number>
  by_day: { date: string; count: number }[]
  by_sender: { user_id: number; nickname: string; avatar?: string; count: number }[]
  first_time?: string | null
  last_time?: string | null
}

/** 搜索聊天记录 */
export function searchMessages(params: SearchMessagesParams) {
  return request<{ code: number; msg: string; data: { messages: Message[]; total: number; has_more: boolean; page: number; limit: number } }>({
    url: '/message/search', method: 'get', params
  })
}

/** 聊天统计 */
export function getMessageStatistics(roomId: number) {
  return request<{ code: number; msg: string; data: MessageStatistics }>({
    url: '/message/statistics', method: 'get', params: { room_id: roomId }
  })
}
