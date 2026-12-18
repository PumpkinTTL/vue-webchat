export type MessageGroupPosition = 'single' | 'first' | 'mid' | 'last'

export interface TimelineMessageLike {
  id: string | number
  type?: string
  time: Date | string | number | null | undefined
  isOwn?: boolean
  sender?: { id?: string | number }
  username?: string
}

export interface MessageTimelineItem<T extends TimelineMessageLike> {
  msg: T
  dividerLabel: string
  groupPos: MessageGroupPosition
  isGrouped: boolean
}

export const MESSAGE_TIME_GAP_MS = 5 * 60 * 1000

const pad2 = (value: number) => String(value).padStart(2, '0')

/**
 * 兼容 Safari 的服务端时间解析：
 * - Date / 毫秒 / 秒时间戳
 * - MySQL 的 YYYY-MM-DD HH:mm:ss（按本地时间解析，不依赖 Safari 对空格格式的支持）
 * - ISO 8601（含 Z 或显式时区时保留时区语义）
 */
export function parseMessageTime(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    const ms = Math.abs(value) < 1e11 ? value * 1000 : value
    const date = new Date(ms)
    return Number.isNaN(date.getTime()) ? null : date
  }

  if (typeof value !== 'string') return null
  const text = value.trim()
  if (!text) return null

  if (/^\d{10,13}$/.test(text)) {
    const numeric = Number(text)
    const ms = text.length === 10 ? numeric * 1000 : numeric
    const date = new Date(ms)
    return Number.isNaN(date.getTime()) ? null : date
  }

  const localMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?$/.exec(text)
  if (localMatch) {
    const [, y, month, day, hour = '0', minute = '0', second = '0', fraction = '0'] = localMatch
    const ms = Number(fraction.padEnd(3, '0'))
    const date = new Date(Number(y), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second), ms)
    return Number.isNaN(date.getTime()) ? null : date
  }

  const date = new Date(text)
  return Number.isNaN(date.getTime()) ? null : date
}

export function localDayKey(value: unknown): string {
  const date = parseMessageTime(value)
  if (!date) return ''
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

function calendarDayNumber(date: Date): number {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000)
}

export function formatMessageClock(value: unknown, fallback = '--:--'): string {
  const date = parseMessageTime(value)
  if (!date) return fallback
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

export function formatTimelineDivider(value: unknown, now = new Date()): string {
  const date = parseMessageTime(value)
  if (!date) return '时间未知'

  const diff = calendarDayNumber(now) - calendarDayNumber(date)
  const time = formatMessageClock(date)
  if (diff === 0) return `今天 · ${time}`
  if (diff === 1) return `昨天 · ${time}`
  if (diff === -1) return `明天 · ${time}`
  if (date.getFullYear() === now.getFullYear()) {
    return `${date.getMonth() + 1}月${date.getDate()}日 · ${time}`
  }
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()} · ${time}`
}

function senderKey(message: TimelineMessageLike): string {
  if (message.type === 'system') return '__system__'
  if (message.isOwn) return '__own__'
  return `u:${message.sender?.id ?? message.username ?? 'other'}`
}

function needsTimeBreak(previous: Date | null, current: Date | null, previousKey: string, currentKey: string): boolean {
  if (!previous || !current) return (previous === null) !== (current === null)
  if (previousKey !== currentKey) return true
  const gap = current.getTime() - previous.getTime()
  return gap > MESSAGE_TIME_GAP_MS || gap < 0
}

export function buildMessageTimeline<T extends TimelineMessageLike>(
  messages: T[],
  now = new Date()
): MessageTimelineItem<T>[] {
  if (messages.length === 0) return []

  const parsed = messages.map(message => parseMessageTime(message.time))
  const keys = parsed.map(date => date
    ? `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
    : '')
  const breaks = parsed.map((current, index) => {
    if (index === 0) return true
    return needsTimeBreak(parsed[index - 1], current, keys[index - 1], keys[index])
  })

  return messages.map((msg, index) => {
    const previous = index > 0 ? messages[index - 1] : null
    const next = index < messages.length - 1 ? messages[index + 1] : null
    const isSystem = msg.type === 'system'
    const samePrevious = !!previous && !breaks[index] && previous.type !== 'system' && senderKey(previous) === senderKey(msg)
    const sameNext = !!next && !breaks[index + 1] && next.type !== 'system' && senderKey(next) === senderKey(msg)

    let groupPos: MessageGroupPosition = 'single'
    if (!isSystem) {
      if (samePrevious && sameNext) groupPos = 'mid'
      else if (!samePrevious && sameNext) groupPos = 'first'
      else if (samePrevious && !sameNext) groupPos = 'last'
    }

    return {
      msg,
      dividerLabel: breaks[index] ? formatTimelineDivider(msg.time, now) : '',
      groupPos,
      isGrouped: samePrevious
    }
  })
}
