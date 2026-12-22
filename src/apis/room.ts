/**
 * 房间相关 API
 */
import request from '@/utils/request'
import type {
  ClearRoomMessageOptions,
  DeletedMessageStats,
  MessageDeleteSource
} from '@/types/messageDeletion'

export interface Room {
  id: number
  name: string
  description?: string
  avatar?: string
  private?: number
  password?: string
  owner_id?: number
  room_type?: 'chat' | 'karaoke'
  lock?: number
  status?: number
  create_time?: string
}

export interface CreateRoomParams {
  name: string
  description?: string
  avatar?: string
  password?: string
  private?: 0 | 1
  room_type?: 'chat' | 'karaoke'
}

export interface JoinRoomParams {
  room_id: number
  password?: string
}

export interface RoomListResponse {
  total: number
  list: Room[]
}

export interface RoomNoteDraft {
  title: string
  content: string
  link: string
}

export interface RoomNote extends Omit<RoomNoteDraft, 'link'> {
  id: number
  author_id: number
  author_name: string | null
  link: string | null
  created_at: string
}

export function getRoomNotes(roomId: number, before: number | null, signal: AbortSignal) {
  return request<{ code: number; msg?: string; data?: { notes: RoomNote[]; next: number | null } }>({
    url: `/room/${roomId}/notes`,
    method: 'get',
    params: { before },
    signal,
  })
}

export function createRoomNote(roomId: number, data: RoomNoteDraft) {
  return request<{ code: number; msg?: string }>({ url: `/room/${roomId}/notes`, method: 'post', data })
}

export function updateRoomNote(roomId: number, noteId: number, data: RoomNoteDraft) {
  return request<{ code: number; msg?: string }>({ url: `/room/${roomId}/notes/${noteId}`, method: 'put', data })
}

/**
 * 获取房间列表
 */
export function getRoomList(params?: { page?: number; limit?: number; name?: string }) {
  return request<RoomListResponse>({
    url: '/room/index',
    method: 'get',
    params
  })
}

/**
 * 获取用户加入的房间列表
 */
export function getUserRooms() {
  return request<{ code: number; msg: string; data: Room[] }>({
    url: '/roomUser/userRooms',
    method: 'get'
  })
}

/**
 * 创建房间
 */
export function createRoom(data: CreateRoomParams) {
  return request<{ code: number; msg: string; data: any }>({
    url: '/room/create',
    method: 'post',
    data
  })
}

/** 更换内置房间头像预设；仅房主或管理员可用。 */
export function setRoomAvatar(roomId: number, avatar: string) {
  return request<{ code: number; msg?: string; data?: { room_id: number; avatar: string } }>({
    url: `/room/${roomId}/avatar`,
    method: 'post',
    data: { avatar }
  })
}

/**
 * 加入房间
 */
export function joinRoom(data: JoinRoomParams) {
  return request<{ code: number; msg: string; data?: any }>({
    url: '/roomUser/join',
    method: 'post',
    data
  })
}

/**
 * 退出房间
 */
export function leaveRoom(roomId: number) {
  return request<{ code: number; msg: string }>({
    url: '/roomUser/leave',
    method: 'post',
    data: { room_id: roomId }
  })
}

/**
 * 获取房间详情
 */
export function getRoomInfo(roomId: number) {
  return request<Room>({
    url: `/room/read/${roomId}`,
    method: 'get'
  })
}

/**
 * 获取房间在线人数
 */
export function getRoomUserCount(roomId: number) {
  return request<{ code: number; msg: string; data: { room_id: number; total_count: number; online_count: number } }>({
    url: `/roomUser/count/${roomId}`,
    method: 'get'
  })
}

/**
 * 获取房间成员列表
 */
export function getRoomUserList(roomId: number) {
  return request<{ code: number; msg: string; data: { room_id: number; users: any[] } }>({
    url: `/roomUser/list/${roomId}`,
    method: 'get'
  })
}

/**
 * 检查用户是否在房间内
 */
export function checkUserInRoom(roomId: number) {
  return request<{ code: number; msg: string; data: { room_id: number; user_id: number; is_in_room: boolean } }>({
    url: '/roomUser/check',
    method: 'get',
    params: { room_id: roomId }
  })
}

/**
 * 更新房间信息
 */
export function updateRoom(roomId: number, data: Partial<CreateRoomParams>) {
  return request<{ code: number; msg: string; data?: any }>({
    url: `/room/${roomId}`,
    method: 'put',
    data
  })
}

/**
 * 删除房间
 */
export function deleteRoom(roomId: number) {
  return request<{ code: number; msg: string }>({
    url: `/room/${roomId}`,
    method: 'delete'
  })
}

/**
 * 锁定/解锁房间
 */
export function toggleRoomLock(roomId: number, lock: 0 | 1) {
  return request<{ code: number; msg: string; data: { lock: number } }>({
    url: '/room/toggleLock',
    method: 'post',
    data: { room_id: roomId, lock }
  })
}

/**
 * 设置/取消亲密房间（仅房间创建者）
 */
export function toggleRoomPrivate(roomId: number, isPrivate: 0 | 1) {
  return request<{ code: number; msg: string; data: { private: number } }>({
    url: '/room/togglePrivate',
    method: 'post',
    data: { room_id: roomId, private: isPrivate }
  })
}

/**
 * 清理房间消息
 */
export function clearRoomMessages(roomId: number, hardDelete: boolean = false, options?: ClearRoomMessageOptions) {
  return request<{ code: number; msg: string; data: { deleted_messages: number; deleted_files: number; hard_delete: boolean } }>({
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
 * 恢复房间消息
 */
export function restoreRoomMessages(roomId: number, deleteSource: MessageDeleteSource = 'soft_clear') {
  return request<{ code: number; msg: string; data: { restored_messages: number } }>({
    url: '/message/restoreRoom',
    method: 'post',
    data: { room_id: roomId, delete_source: deleteSource }
  })
}

/**
 * 获取房间软删除消息数量
 */
export function getDeletedMessagesCount(roomId: number) {
  return request<{ code: number; data: DeletedMessageStats }>({
    url: '/message/deletedCount',
    method: 'get',
    params: { room_id: roomId }
  })
}
