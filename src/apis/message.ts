/**
 * 消息相关 API
 */
import request from '@/utils/request'
import type { IntimacyInfo } from '@/types/intimacy'
import type { ClearRoomMessageOptions } from '@/types/messageDeletion'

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
    status: 'ended' | 'canceled' | 'declined' | 'missed' | 'disconnected' | 'left_room'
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

/**
 * 发送文本消息
 */
export function sendTextMessage(roomId: number, content: string, replyTo?: number) {
  return request<SendMessageResponse>({
    url: '/message/sendText',
    method: 'post',
    data: {
      room_id: roomId,
      content,
      reply_to: replyTo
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

/**
 * 发送视频消息
 */
export function sendVideoMessage(roomId: number, video: File) {
  const formData = new FormData()
  formData.append('room_id', String(roomId))
  formData.append('video', video)
  
  return request<SendMessageResponse>({
    url: '/message/sendVideo',
    method: 'post',
    data: formData,
    // 不要手动设置 Content-Type，让 Axios 自动设置正确的 multipart/form-data (带 boundary)
    timeout: 600000 // 600秒超时（10分钟），匹配旧版HTML配置，适配内网穿透慢速网络
  })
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
