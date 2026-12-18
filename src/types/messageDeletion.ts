export type MessageDeleteSource = 'burn' | 'recall' | 'soft_clear' | 'admin_delete' | 'legacy'

export interface ClearRoomMessageOptions {
  deleted_by?: number
  delete_source?: MessageDeleteSource
}

export interface DeletedMessageStats {
  count: number
  active: number
  soft_clear: number
  burn: number
  recall: number
  admin_delete: number
  legacy: number
  other_deleted: number
}

export type MessageManagerOperation =
  | 'delete'
  | 'restore'
  | 'purge'
  | 'soft_clear'
  | 'restore_soft_clear'

export interface MessageManagerChange {
  operation: MessageManagerOperation
  ids: number[]
  affected?: number
}
