/**
 * LRC 歌词解析器
 * 支持基础 LRC 与增强 LRC（A2 逐字标签）
 *
 * 依据 docs/karaoke-research.md §4.3 的 12 条脏数据兜底规则实现
 */

/** 单个词（逐字歌词） */
export interface LrcWord {
  /** 起始时间（毫秒） */
  start: number
  text: string
}

/** 一行歌词 */
export interface LrcLine {
  /** 起始时间（毫秒） */
  start: number
  /** 结束时间（毫秒），由下一行推算 */
  end: number
  /** 整行文本 */
  text: string
  /** 逐字数据（无逐字标签时为空数组） */
  words: LrcWord[]
  /** 演唱角色（对唱用，从行首 [A]/[B]/[AB] 解析） */
  role?: 'a' | 'b' | 'both'
}

export interface LrcMeta {
  title?: string
  artist?: string
  album?: string
  by?: string
  /** 全局偏移（毫秒），正值表示歌词整体延后 */
  offset: number
}

export interface LrcResult {
  meta: LrcMeta
  lines: LrcLine[]
  /** 是否有逐字数据 */
  hasWordLevel: boolean
}

/** 行时间标签：兼容 [mm:ss] / [mm:ss.x] / [mm:ss.xx] / [mm:ss.xxx] / [mm:ss:xx] */
const LINE_TAG_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g

/** 词时间标签：<mm:ss.xx> */
const WORD_TAG_RE = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g

/** 元数据标签 */
const META_RE = /^\[(ti|ar|al|by|offset):(.*)\]$/i

/** 对唱角色前缀：[A] / [B] / [AB] */
const ROLE_RE = /^\[(A|B|AB)\]\s*/

/**
 * 把时间片段转成毫秒
 * 小数位可能是 1/2/3 位，需要按位数补齐
 */
function toMs(min: string, sec: string, frac?: string): number {
  const m = parseInt(min, 10) || 0
  const s = parseInt(sec, 10) || 0
  let ms = 0
  if (frac) {
    // 「5」→500ms，「55」→550ms，「555」→555ms
    ms = parseInt(frac.padEnd(3, '0').slice(0, 3), 10) || 0
  }
  return m * 60000 + s * 1000 + ms
}

/** 解析单行中的逐字标签 */
function parseWords(text: string): LrcWord[] {
  const words: LrcWord[] = []
  const matches: Array<{ index: number; endIndex: number; time: number }> = []

  WORD_TAG_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = WORD_TAG_RE.exec(text)) !== null) {
    matches.push({
      index: m.index,
      endIndex: m.index + m[0].length,
      time: toMs(m[1], m[2], m[3]),
    })
  }

  if (matches.length === 0) return words

  for (let i = 0; i < matches.length; i++) {
    const start = matches[i].endIndex
    const end = i + 1 < matches.length ? matches[i + 1].index : text.length
    const wordText = text.slice(start, end)
    if (wordText) {
      words.push({ start: matches[i].time, text: wordText })
    }
  }

  return words
}

/** 去掉所有标签，只留纯文本 */
function stripTags(text: string): string {
  return text
    .replace(WORD_TAG_RE, '')
    .replace(LINE_TAG_RE, '')
    .trim()
}

/**
 * 解析 LRC 文本
 */
export function parseLrc(raw: string): LrcResult {
  const meta: LrcMeta = { offset: 0 }

  // 1) 去 BOM
  let text = raw.replace(/^\uFEFF/, '')

  // 2) 统一换行
  text = text.replace(/\r\n?/g, '\n')

  const pending: Array<{ start: number; text: string; words: LrcWord[]; role?: 'a' | 'b' | 'both' }> = []
  let hasWordLevel = false

  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim()
    if (!line) continue

    // 元数据
    const metaMatch = line.match(META_RE)
    if (metaMatch) {
      const key = metaMatch[1].toLowerCase()
      const value = metaMatch[2].trim()
      if (key === 'ti') meta.title = value
      else if (key === 'ar') meta.artist = value
      else if (key === 'al') meta.album = value
      else if (key === 'by') meta.by = value
      else if (key === 'offset') meta.offset = parseInt(value, 10) || 0
      continue
    }

    // 3) 一行可能有多个行标签
    LINE_TAG_RE.lastIndex = 0
    const tags: number[] = []
    let tm: RegExpExecArray | null
    while ((tm = LINE_TAG_RE.exec(line)) !== null) {
      tags.push(toMs(tm[1], tm[2], tm[3]))
    }
    if (tags.length === 0) continue

    // 取最后一个标签之后的内容作为正文
    const lastTag = line.lastIndexOf(']')
    let content = lastTag >= 0 ? line.slice(lastTag + 1) : line

    // 对唱角色
    let role: 'a' | 'b' | 'both' | undefined
    const roleMatch = content.match(ROLE_RE)
    if (roleMatch) {
      const r = roleMatch[1]
      role = r === 'A' ? 'a' : r === 'B' ? 'b' : 'both'
      content = content.replace(ROLE_RE, '')
    }

    // 逐字
    const words = parseWords(content)
    if (words.length > 0) hasWordLevel = true

    const plain = stripTags(content)
    if (!plain && words.length === 0) continue

    // 每个行标签生成一条记录
    for (const start of tags) {
      pending.push({ start, text: plain, words, role })
    }
  }

  // 4) 稳定排序（相同时间保持原序）
  pending.sort((a, b) => a.start - b.start)

  // 5) 合并重复时间戳
  const merged: typeof pending = []
  for (const item of pending) {
    const prev = merged[merged.length - 1]
    if (prev && prev.start === item.start) {
      prev.text = prev.text ? `${prev.text} / ${item.text}` : item.text
      if (item.words.length > prev.words.length) prev.words = item.words
    } else {
      merged.push({ ...item })
    }
  }

  // 6) 应用全局偏移（正值 = 歌词延后）
  const offset = meta.offset
  const lines: LrcLine[] = merged.map((item, i) => {
    const next = merged[i + 1]
    const start = Math.max(0, item.start + offset)
    const end = next ? Math.max(start, next.start + offset) : start + 6000
    return {
      start,
      end,
      text: item.text,
      words: item.words.map((w) => ({ ...w, start: Math.max(0, w.start + offset) })),
      role: item.role,
    }
  })

  return { meta, lines, hasWordLevel }
}

/**
 * 按播放位置查找当前行索引（二分）
 * @returns 当前行索引；在首行之前返回 -1
 */
export function findLineIndex(lines: LrcLine[], positionMs: number): number {
  if (lines.length === 0) return -1
  if (positionMs < lines[0].start) return -1

  let lo = 0
  let hi = lines.length - 1
  let result = -1

  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid].start <= positionMs) {
      result = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }

  return result
}

/**
 * 计算某一行内当前词的进度
 * @returns 0~1；无逐字数据时按整行进度计算
 */
export function lineProgress(line: LrcLine, positionMs: number): number {
  if (line.words.length === 0) {
    const total = line.end - line.start
    if (total <= 0) return 0
    return Math.max(0, Math.min(1, (positionMs - line.start) / total))
  }

  // 逐字：找到当前词，计算该词内的进度
  for (let i = 0; i < line.words.length; i++) {
    const w = line.words[i]
    const nextStart = i + 1 < line.words.length ? line.words[i + 1].start : line.end
    if (positionMs < nextStart) {
      const span = nextStart - w.start
      if (span <= 0) return 1
      return Math.max(0, Math.min(1, (positionMs - w.start) / span))
    }
  }
  return 1
}

/**
 * 计算整行已经唱到的字符比例（用于逐字高亮渲染）
 */
export function lineCharProgress(line: LrcLine, positionMs: number): number {
  if (line.words.length === 0) return lineProgress(line, positionMs)

  let sungChars = 0
  let totalChars = 0

  for (let i = 0; i < line.words.length; i++) {
    const w = line.words[i]
    const nextStart = i + 1 < line.words.length ? line.words[i + 1].start : line.end
    totalChars += w.text.length

    if (positionMs >= nextStart) {
      sungChars += w.text.length
    } else if (positionMs > w.start) {
      const span = nextStart - w.start
      const ratio = span > 0 ? (positionMs - w.start) / span : 1
      sungChars += w.text.length * Math.max(0, Math.min(1, ratio))
      break
    } else {
      break
    }
  }

  return totalChars > 0 ? sungChars / totalChars : 0
}
