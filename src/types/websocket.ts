/**
 * WebSocket 消息类型定义
 * 与 server.php 完全对应
 */

// ==================== 基础类型 ====================

export interface OnlineUser {
  user_id: number
  nick_name: string
  avatar?: string
}

export interface IntimacyInfo {
  current_exp: number
  current_level: number
}

// ==================== 客户端发送的消息 ====================

export interface AuthMessage {
  type: 'auth'
  token: string
}

export interface JoinRoomMessage {
  type: 'join_room'
  room_id: number
}

export interface LeaveRoomMessage {
  type: 'leave_room'
}

export interface ChatMessage {
  type: 'message'
  message_id: number
  message_type: 'text' | 'image' | 'voice' | 'video' | 'file' | 'audio'
  content: string
  encryption?: { version?: number; key_version?: number; algorithm?: string }
  // 视频消息
  video_url?: string
  video_thumbnail?: string
  video_duration?: number
  // 音频消息
  audio_url?: string
  audio_duration?: number
  audio_name?: string
  // 文件消息
  file_name?: string
  file_size?: number
  file_extension?: string
  file_url?: string
  // 引用回复（支持数字ID或完整对象）
  reply_to?: number | {
    message_id: number
    content: string
    user_id: number
    nickname: string
    message_type: number | string
    deleted?: boolean
  }
  // 好感度信息
  intimacy?: IntimacyInfo
}

export interface TypingMessage {
  type: 'typing'
  typing: boolean
}

export interface MarkReadMessage {
  type: 'mark_read'
  message_ids: number[]
  request_id?: string
}

export interface MessageBurnedMessage {
  type: 'message_burned'
  message_id: number
}

export interface MessageEditedMessage {
  type: 'message_edited'
  message_id: number
  content: string
  edited_at: string
}

export interface RoomClearedMessage {
  type: 'room_cleared'
  hard_delete?: boolean
  is_restore?: boolean // 是否是恢复操作
}

export interface RoomLockChangedMessage {
  type: 'room_lock_changed'
  lock: number
}

export interface RoomAvatarChangedMessage {
  type: 'room_avatar_changed'
  avatar: string
}

export interface ProfileUpdatedMessage {
  type: 'profile_updated'
  user_id: number
  nickname?: string
  avatar?: string
}

export interface IntimacyRestartMessage {
  type: 'intimacy_restart'
  room_id: number
}

export interface PingMessage {
  type: 'ping'
}

// ==================== 一起听（同步播放）客户端发送 ====================

export interface ListenInviteMessage {
  type: 'listen_invite'
  audio_url: string
  audio_name?: string
  audio_duration?: number | null
  position?: number
  playing?: boolean
}

export interface ListenAcceptMessage {
  type: 'listen_accept'
}

export interface ListenDeclineMessage {
  type: 'listen_decline'
}

export interface ListenSyncMessage {
  type: 'listen_sync'
  position: number
  playing: boolean
}

export interface ListenEndMessage {
  type: 'listen_end'
}

// ==================== 语音通话（客户端发） ====================

export interface VoiceInviteMessage {
  type: 'voice_invite'
  target_user_id: number
  participant_id: string
  media_ack?: boolean
}

export interface VoiceAcceptMessage {
  type: 'voice_accept'
  call_id?: string
  participant_id: string
  media_ack?: boolean
}

export interface VoiceDeclineMessage {
  type: 'voice_decline'
  call_id?: string
}

export interface VoiceSignalMessage {
  type: 'voice_signal'
  call_id?: string
  /** SDP 或 ICE candidate，服务端不解析，原样转发 */
  payload: unknown
}

export interface VoiceConnectedMessage {
  type: 'voice_connected'
  call_id?: string
}

export interface VoiceResumeMessage {
  type: 'voice_resume'
  call_id: string
  participant_id: string
}

export interface VoiceEndMessage {
  type: 'voice_end'
  call_id?: string
}

// ==================== 语音通话（服务端推送） ====================

export interface VoiceInvitedResponse {
  type: 'voice_invited'
  from_user_id: number
  from_nickname: string
  from_avatar?: string
  call_id?: string
}

export interface VoiceAcceptedResponse {
  type: 'voice_accepted'
  by_user_id: number
  by_nickname: string
  by_avatar?: string
  call_id?: string
}

export interface VoiceDeclinedResponse {
  type: 'voice_declined'
  by_user_id: number
  by_nickname: string
  call_id?: string
}

export interface VoiceSignalResponse {
  type: 'voice_signal'
  from_user_id: number
  call_id?: string
  payload: unknown
}

export interface VoiceEndedResponse {
  type: 'voice_ended'
  call_id?: string
  by_user_id?: number
  by_nickname?: string
  reason?: string
  /** 通话时长（秒），仅主动挂断且曾接通时有值 */
  duration?: number
  /** 挂断时是否处于通话中（false 表示还在呼叫/响铃阶段就被挂断） */
  was_active?: boolean
}

export interface VoiceTimeoutResponse {
  type: 'voice_timeout'
  call_id?: string
  caller_id: number
  caller_nickname: string
}

export interface VoiceBusyResponse {
  type: 'voice_busy'
  msg: string
}

export interface VoicePeerReconnectingResponse {
  type: 'voice_peer_reconnecting'
  user_id: number
  nickname?: string
  call_id?: string
  timeout?: number
}

export interface VoiceResumedResponse {
  type: 'voice_resumed'
  call_id: string
  resume_user_id: number
  resume_nickname?: string
  resume_avatar?: string
  started_at: number
  resume_generation?: number
  target_connection_id?: number
}

export type ClientMessage =
  | AuthMessage
  | JoinRoomMessage
  | LeaveRoomMessage
  | ChatMessage
  | TypingMessage
  | MarkReadMessage
  | MessageBurnedMessage
  | MessageEditedMessage
  | RoomClearedMessage
  | RoomLockChangedMessage
  | RoomAvatarChangedMessage
  | ProfileUpdatedMessage
  | IntimacyRestartMessage
  | ListenInviteMessage
  | ListenAcceptMessage
  | ListenDeclineMessage
  | ListenSyncMessage
  | ListenEndMessage
  | VoiceInviteMessage
  | VoiceAcceptMessage
  | VoiceDeclineMessage
  | VoiceSignalMessage
  | VoiceConnectedMessage
  | VoiceResumeMessage
  | VoiceEndMessage
  | KaraokeInviteMessage
  | KaraokeAcceptMessage
  | KaraokeDeclineMessage
  | KaraokeReadyMessage
  | KaraokeSyncMessage
  | KaraokePauseMessage
  | KaraokeResumeMessage
  | KaraokeSeekMessage
  | KaraokeEndMessage
  | KaraokeStateMessage
  | KaraokeRoomOpenMessage
  | KaraokeRoomStateMessage
  | KaraokeRoomSeatMessage
  | KaraokeRoomMicMessage
  | KaraokeRoomSignalMessage
  | KaraokeRoomSongMessage
  | KaraokeRoomReadyMessage
  | KaraokeRoomPauseMessage
  | KaraokeRoomResumeMessage
  | KaraokeRoomSeekMessage
  | KaraokeRoomEndMessage
  | KaraokeRoomScoreMessage
  | KaraokeRoomQueueMessage
  | PingMessage

// ==================== 服务端推送的消息 ====================

export interface ConnectedResponse {
  type: 'connected'
  conn_id: number
  msg: string
}

export interface AuthSuccessResponse {
  type: 'auth_success'
  connection_id?: number
  user_id: number
  nickname: string
  avatar: string
}

export interface RoomJoinedResponse {
  type: 'room_joined'
  room_id: number
  users: OnlineUser[]
  online_count: number
}

export interface CallRecordInfo {
  duration: number
  status: 'ended' | 'failed' | 'canceled' | 'declined' | 'missed' | 'disconnected' | 'left_room'
}

export interface MessageResponse {
  type: 'message'
  room_id: number
  message_id: number
  message_type: 'text' | 'image' | 'voice' | 'video' | 'file' | 'audio' | 'system'
  from_user_id: number
  from_nickname: string
  from_avatar: string
  content: string
  decryption_failed?: boolean
  encryption?: { version?: number; key_version?: number; algorithm?: string }
  time: string
  create_time?: string
  // 视频消息
  video_url?: string
  video_thumbnail?: string
  video_duration?: number
  // 音频消息
  audio_url?: string
  audio_duration?: number
  audio_name?: string
  // 文件消息
  file_name?: string
  file_size?: number
  file_extension?: string
  file_url?: string
  // 通话记录（系统消息）
  call?: CallRecordInfo
  // 引用回复
  reply_to?: {
    message_id: number
    content: string
    user_id: number
    nickname: string
    message_type: number | string
    deleted?: boolean
  }
  // 好感度信息
  intimacy?: IntimacyInfo
}

export interface UserJoinedResponse {
  type: 'user_joined'
  room_id: number
  user_id: number
  nickname: string
  avatar: string
  online_count: number
}

export interface UserLeftResponse {
  type: 'user_left'
  room_id: number
  user_id: number
  nickname: string
  online_count: number
}

export interface TypingResponse {
  type: 'typing'
  user_id: number
  nickname: string
  typing: boolean
}

export interface MessageReadResponse {
  type: 'message_read'
  room_id?: number
  message_ids: number[]
  read_counts?: Record<string, number>
  reader_id: number
  reader_nickname: string
  read_at: string
}

export interface MarkReadSuccessResponse {
  type: 'mark_read_success'
  count: number
  room_id?: number
  message_ids?: number[]
  rejected_ids?: number[]
  request_id?: string
  unread_count?: number | null
}

export interface RoomUnreadChangedResponse {
  type: 'room_unread_changed'
  room_id: number
  unread_count: number
}

export interface RoomReadSyncResponse {
  type: 'room_read_sync'
  room_id: number
  message_ids: number[]
}

export interface MessageBurnedResponse {
  type: 'message_burned'
  room_id?: number
  message_id: number
  burned_by: number
  burned_by_nickname: string
}

export interface MessageEditedResponse {
  type: 'message_edited'
  message_id: number
  content: string
  edited_at: string
  edited_by: number
  edited_by_nickname: string
}

export interface RoomClearedResponse {
  type: 'room_cleared'
  room_id?: number
  cleared_by: number
  cleared_by_nickname: string
  hard_delete: boolean
  is_restore?: boolean // 是否是恢复操作
}

export interface RoomLockChangedResponse {
  type: 'room_lock_changed'
  lock: number
}

export interface RoomAvatarChangedResponse {
  type: 'room_avatar_changed'
  room_id: number
  avatar: string
}

export interface ProfileUpdatedResponse {
  type: 'profile_updated'
  user_id: number
  nickname?: string
  avatar?: string
}

// ==================== 一起听（同步播放）服务端推送 ====================

export interface ListenInvitedResponse {
  type: 'listen_invited'
  from_user_id: number
  from_nickname: string
  audio_url: string
  audio_name?: string
  audio_duration?: number | null
  position: number
  playing: boolean
}

export interface ListenStartedResponse {
  type: 'listen_started'
  audio_url: string
  audio_name?: string
  audio_duration?: number | null
  position: number
  playing: boolean
  server_at: number
  initiator_id: number
  initiator_name: string
  responder_id: number
  responder_name: string
}

export interface ListenDeclinedResponse {
  type: 'listen_declined'
  by_user_id: number
  by_nickname: string
}

export interface ListenSyncResponse {
  type: 'listen_sync'
  position: number
  playing: boolean
  by_user_id: number
  server_at: number
}

export interface ListenEndedResponse {
  type: 'listen_ended'
  reason: 'ended' | 'cancelled' | 'disconnect' | 'left' | 'cleared' | string
  by_user_id?: number
  by_nickname?: string
}

export interface ListenStateResponse {
  type: 'listen_state'
  active: boolean
  audio_url?: string
  audio_name?: string
  audio_duration?: number | null
  position?: number
  playing?: boolean
  server_at?: number
  initiator_id?: number
  initiator_name?: string
  responder_id?: number
  responder_name?: string
}

export interface IntimacyStartResponse {
  type: 'intimacy_start'
  room_id: number
}

export interface IntimacyCompleteResponse {
  type: 'intimacy_complete'
  room_id: number
  exp_gain?: number
  intimacy?: {
    current_exp: number
    current_level: number
    level_name: string
    level_color: string
    level_icon: string
    total_messages: number
    next_level_exp: number
    progress_percent: number
  }
}

export interface IntimacyResetResponse {
  type: 'intimacy_reset'
  room_id: number
}

export interface PongResponse {
  type: 'pong'
}

export interface ErrorResponse {
  type: 'error'
  msg: string
}

export interface AdminChangedResponse {
  type: 'admin_changed'
  action: 'messages' | 'rooms'
  room_id?: number
  user_id?: number
  reason?: 'member_removed' | string
  operation?: 'messages.delete' | 'messages.restore' | 'messages.purge'
  ids?: number[]
}

export interface SessionRevokedResponse {
  type: 'session_revoked'
  msg: string
}

export type ServerMessage =
  | AdminChangedResponse
  | SessionRevokedResponse
  | ConnectedResponse
  | AuthSuccessResponse
  | RoomJoinedResponse
  | MessageResponse
  | UserJoinedResponse
  | UserLeftResponse
  | TypingResponse
  | MessageReadResponse
  | RoomUnreadChangedResponse
  | MarkReadSuccessResponse
  | RoomReadSyncResponse
  | MessageBurnedResponse
  | MessageEditedResponse
  | RoomClearedResponse
  | RoomLockChangedResponse
  | RoomAvatarChangedResponse
  | ProfileUpdatedResponse
  | IntimacyStartResponse
  | IntimacyCompleteResponse
  | IntimacyResetResponse
  | PongResponse
  | ErrorResponse
  | ListenInvitedResponse
  | ListenStartedResponse
  | ListenDeclinedResponse
  | ListenSyncResponse
  | ListenEndedResponse
  | ListenStateResponse
  | VoiceInvitedResponse
  | VoiceAcceptedResponse
  | VoiceDeclinedResponse
  | VoiceSignalResponse
  | VoiceEndedResponse
  | VoiceTimeoutResponse
  | VoiceBusyResponse
  | VoicePeerReconnectingResponse
  | VoiceResumedResponse
  | KaraokeInvitedResponse
  | KaraokeAcceptedResponse
  | KaraokeDeclinedResponse
  | KaraokeStartResponse
  | KaraokeSyncAckResponse
  | KaraokePausedResponse
  | KaraokeResumedResponse
  | KaraokeSeekedResponse
  | KaraokeEndedResponse
  | KaraokeReadyStateResponse
  | KaraokeStateResponse
  | KaraokeErrorResponse
  | KaraokeRoomStateResponse
  | KaraokePeerReadyResponse
  | KaraokePeerLeftResponse
  | KaraokeRoomMicResponse
  | KaraokeRoomSignalResponse
  | KaraokeRoomSongResponse
  | KaraokeRoomStartResponse
  | KaraokeRoomPausedResponse
  | KaraokeRoomResumedResponse
  | KaraokeRoomSeekedResponse
  | KaraokeRoomEndedResponse
  | KaraokeRoomScoreResponse

// ==================== WebSocket 状态 ====================

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'authed'

export interface WebSocketState {
  status: ConnectionStatus
  currentRoomId: number | null
  onlineUsers: OnlineUser[]
  typingUsers: Map<number, { nickname: string; timeout: ReturnType<typeof setTimeout> }>
  // 亲密互动
  intimacyActive: boolean
  intimacyStartTime: number | null
}

// ==================== K 歌（客户端发） ====================

export interface KaraokeInviteMessage {
  type: 'karaoke_invite'
  target_user_id: number
  song: any
}

export interface KaraokeAcceptMessage {
  type: 'karaoke_accept'
}

export interface KaraokeDeclineMessage {
  type: 'karaoke_decline'
}

export interface KaraokeReadyMessage {
  type: 'karaoke_ready'
  lead_ms?: number
  offset_ms?: number
}

export interface KaraokeSyncMessage {
  type: 'karaoke_sync'
  t1: number
}

export interface KaraokePauseMessage {
  type: 'karaoke_pause'
  position_ms: number
}

export interface KaraokeResumeMessage {
  type: 'karaoke_resume'
  position_ms: number
}

export interface KaraokeSeekMessage {
  type: 'karaoke_seek'
  position_ms: number
}

export interface KaraokeEndMessage {
  type: 'karaoke_end'
  reason?: 'hangup' | 'cancelled'
}

export interface KaraokeStateMessage {
  type: 'karaoke_state'
}

// ==================== K 歌（服务端推送） ====================

export interface KaraokeInvitedResponse {
  type: 'karaoke_invited'
  from_user_id: number
  from_nickname: string
  song: any
}

export interface KaraokeAcceptedResponse {
  type: 'karaoke_accepted'
  by_user_id: number
  by_nickname: string
}

export interface KaraokeDeclinedResponse {
  type: 'karaoke_declined'
  by_user_id: number
  by_nickname: string
}

export interface KaraokeStartResponse {
  type: 'karaoke_start'
  session_id: number
  song: any
  start_at: number
  offset_ms: number
  lead_ms: number
  resync?: boolean
}

export interface KaraokeSyncAckResponse {
  type: 'karaoke_sync_ack'
  t1: number
  t2: number
  t3: number
}

export interface KaraokePausedResponse {
  type: 'karaoke_paused'
  position_ms: number
  server_at: number
  by_user_id: number
}

export interface KaraokeResumedResponse {
  type: 'karaoke_resumed'
  start_at: number
  offset_ms: number
  lead_ms: number
}

export interface KaraokeSeekedResponse {
  type: 'karaoke_seeked'
  start_at: number
  offset_ms: number
  by_user_id: number
}

export interface KaraokeEndedResponse {
  type: 'karaoke_ended'
  reason: string
  by_user_id?: number
  by_nickname?: string
  duration?: number
}

export interface KaraokeReadyStateResponse {
  type: 'karaoke_ready_state'
  ready_users: number[]
}

export interface KaraokeStateResponse {
  type: 'karaoke_state'
  active: boolean
  session_id?: number
  song?: any
  state?: string
  initiator_id?: number
  partner_id?: number
  start_at?: number
  offset_ms?: number
  paused?: boolean
  position_ms?: number
}

export interface KaraokeErrorResponse {
  type: 'karaoke_error'
  code: string
  msg: string
}

// ==================== K 歌房（room_type=karaoke） ====================

export interface KaraokeRoomSongPayload {
  id: number
  title: string
  artist: string
  duration_ms: number
  intro_end_ms?: number
  accompaniment_url: string
  original_url?: string
  cover_url?: string
  lyrics_url?: string
  lyrics_text?: string
  lyrics_format?: 'lrc' | 'a2'
  lyrics_offset_ms?: number
}

export interface KaraokeRoomSeatState {
  seat: number
  connection_id?: number
  user_id: number | null
  nickname: string
  avatar: string
  muted: boolean
}

export interface KaraokeRoomQueueItem {
  id: number
  title: string
  artist: string
}

export interface KaraokeRoomOpenMessage {
  type: 'karaoke_room_open'
  listen?: boolean
  live_voice?: boolean
}

export interface KaraokeRoomStateMessage {
  type: 'karaoke_room_state'
}

export interface KaraokeRoomSeatMessage {
  type: 'karaoke_room_seat'
  action: 'take' | 'leave' | 'invite' | 'decline'
  to_user_id?: number
  invite_id?: string
  seat?: 1 | 2
}

export interface KaraokeRoomMicMessage {
  type: 'karaoke_room_mic'
  muted: boolean
}

export interface KaraokeRoomSignalMessage {
  type: 'karaoke_room_signal'
  listener_id?: number
  target_connection_id?: number
  to_user_id: number
  payload: any
}

export interface KaraokeRoomSongMessage {
  type: 'karaoke_room_song'
  song_id: number
  skip_intro: boolean
}

export interface KaraokeRoomReadyMessage {
  type: 'karaoke_room_ready'
  song_id?: number
}

export interface KaraokeRoomPauseMessage {
  type: 'karaoke_room_pause'
  position_ms: number
}

export interface KaraokeRoomResumeMessage {
  type: 'karaoke_room_resume'
  position_ms: number
}

export interface KaraokeRoomSeekMessage {
  type: 'karaoke_room_seek'
  song_id: number
  position_ms: number
}

export interface KaraokeRoomEndMessage {
  type: 'karaoke_room_end'
}

export interface KaraokeRoomScoreMessage {
  type: 'karaoke_room_score'
  total: number
  lines: number[]
}

export interface KaraokeRoomQueueMessage {
  type: 'karaoke_room_queue'
  skip_intro?: boolean
  action: 'add' | 'next'
  song_id?: number
}

export interface KaraokeRoomStateResponse {
  type: 'karaoke_room_state'
  room_id?: number
  open?: boolean
  host_id?: number
  seats?: KaraokeRoomSeatState[]
  listeners?: { connection_id: number; user_id: number }[]
  invitation?: { id: string; from: number; to: number; seat: 1 | 2 } | null
  song?: KaraokeRoomSongPayload | {
    id: number
    title: string
    artist: string
    cover_url?: string
    duration_ms: number
  } | null
  state?: string
  start_at?: number
  offset_ms?: number
  position_ms?: number
  lead_ms?: number
  ready_users?: number[]
  queue?: KaraokeRoomQueueItem[]
  scores?: Record<string, { total: number; lines: number[] }>
}

export interface KaraokePeerReadyResponse {
  type: 'karaoke_peer_ready'
  peer_user_id: number
  initiator: boolean
}

export interface KaraokePeerLeftResponse {
  type: 'karaoke_peer_left'
  user_id: number
}

export interface KaraokeRoomMicResponse {
  type: 'karaoke_room_mic'
  user_id: number
  muted: boolean
}

export interface KaraokeRoomSignalResponse {
  type: 'karaoke_room_signal'
  listener_id?: number
  from_connection_id?: number
  from_user_id: number
  payload: any
}

export interface KaraokeRoomSongResponse {
  type: 'karaoke_room_song'
  song: KaraokeRoomSongPayload
  state: string
  start_at?: number
  offset_ms?: number
  position_ms?: number
  lead_ms?: number
}

export interface KaraokeRoomStartResponse {
  type: 'karaoke_room_start'
  song: KaraokeRoomSongPayload | { id: number; title: string; artist: string; duration_ms: number }
  start_at: number
  offset_ms: number
  lead_ms: number
}

export interface KaraokeRoomPausedResponse {
  type: 'karaoke_room_paused'
  position_ms: number
  server_at: number
  by_user_id: number
}

export interface KaraokeRoomResumedResponse {
  type: 'karaoke_room_resumed'
  start_at: number
  offset_ms: number
  lead_ms: number
  by_user_id: number
}

export interface KaraokeRoomSeekedResponse {
  type: 'karaoke_room_seeked'
  start_at: number
  offset_ms: number
  by_user_id: number
}

export interface KaraokeRoomEndedResponse {
  type: 'karaoke_room_ended'
  reason: string
  by_user_id?: number
}

export interface KaraokeRoomScoreResponse {
  type: 'karaoke_room_score'
  user_id: number
  total: number
  lines: number[]
}
