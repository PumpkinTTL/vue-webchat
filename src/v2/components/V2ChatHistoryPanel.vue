<template>
  <Teleport to="body">
    <Transition name="v2-drawer-fade" :duration="{ enter: 240, leave: 220 }">
      <div
        v-if="open"
        class="v2-root v2-archive-mask"
        :data-v2-accent="accent"
        @click.self="emit('update:open', false)"
      >
        <aside class="v2-archive" role="dialog" aria-modal="true" aria-label="聊天归档">
          <!-- 顶部 60px 对齐标题栏 -->
          <header class="v2-archive__head">
            <div class="v2-archive__title">
              <h3>聊天归档</h3>
              <span v-if="activeTab === 'search' && searchDone" class="tabular">共 {{ searchTotal }} 条</span>
            </div>
            <button type="button" class="v2-archive__close" aria-label="关闭归档" @click="emit('update:open', false)">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </header>

          <!-- 三段式弹性滑动顶部切换条 -->
          <div class="v2-archive__tabs" :style="{ '--tab-idx': activeTabIndex }">
            <span class="v2-archive__thumb" aria-hidden="true" />
            <button
              v-for="tab in TABS"
              :key="tab.key"
              type="button"
              class="v2-archive__tab"
              :class="{ 'is-active': activeTab === tab.key }"
              @click="switchTab(tab.key)"
            >
              {{ tab.label }}
            </button>
          </div>

          <!-- 1. 消息检索 -->
          <div v-if="activeTab === 'search'" key="pane-search" class="v2-archive__pane">
            <form class="v2-search-bar" @submit.prevent="runSearch(1)">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
              <input
                v-model="keyword"
                type="text"
                placeholder="搜索聊天内容或文件名…"
                autocomplete="off"
              />
              <button v-if="keyword" type="button" class="v2-search-clear" aria-label="清空" @click="clearKeyword">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
              <button type="submit" class="v2-search-submit" :disabled="searchLoading">搜索</button>
            </form>

            <!-- 筛选行：类型 + 快捷时间 -->
            <div class="v2-filter-stack">
              <div class="v2-pill-row">
                <button
                  v-for="opt in TYPE_OPTIONS"
                  :key="opt.value"
                  type="button"
                  class="v2-chip"
                  :class="{ 'is-active': typeFilter === opt.value }"
                  @click="selectType(opt.value)"
                >
                  {{ opt.label }}
                </button>
              </div>

              <div class="v2-pill-row">
                <button
                  v-for="rng in DATE_PRESETS"
                  :key="rng.key"
                  type="button"
                  class="v2-chip is-soft"
                  :class="{ 'is-active': datePreset === rng.key }"
                  @click="applyDatePreset(rng.key)"
                >
                  {{ rng.label }}
                </button>
              </div>

              <div v-if="datePreset === 'custom'" class="v2-custom-dates">
                <input v-model="dateFrom" type="date" aria-label="开始日期" @change="runSearch(1)" />
                <span>至</span>
                <input v-model="dateTo" type="date" aria-label="结束日期" @change="runSearch(1)" />
              </div>
            </div>

            <!-- 按天分组的搜索结果 -->
            <div class="v2-archive__scroll">
              <div v-if="searchLoading && !searchResults.length" class="v2-archive__empty">正在检索记录…</div>
              <div v-else-if="searchDone && !searchResults.length" class="v2-archive__empty">
                <p>没有找到匹配的聊天记录</p>
                <span>换个关键词或放宽筛选条件试试</span>
              </div>
              <template v-else>
                <div v-for="group in groupedSearch" :key="group.day" class="v2-day-group">
                  <div class="v2-day-label tabular">{{ group.day }}</div>
                  <ul class="v2-hit-list">
                    <li
                      v-for="m in group.items"
                      :key="m.id"
                      class="v2-hit-card"
                      @click="jumpTo(Number(m.id))"
                    >
                      <V2Avatar
                        :src="avatarOf(m)"
                        :name="m.call ? '通话记录' : (m.sender?.nickname || '用户')"
                        :size="34"
                        :radius="10"
                        tone="rose"
                      />

                      <div class="v2-hit-body">
                        <div class="v2-hit-top">
                          <span class="v2-hit-name">{{ m.call ? '通话记录' : (m.sender?.nickname || '用户') }}</span>
                          <span class="v2-hit-time tabular">{{ formatHM(m.time) }}</span>
                        </div>

                        <div class="v2-hit-content">
                          <img
                            v-if="m.type === 'image' && resolveUrl(m.imageUrl || m.text)"
                            :src="resolveUrl(m.imageUrl || m.text)"
                            alt="图片"
                            class="v2-hit-thumb"
                            loading="lazy"
                          />
                          <p class="v2-hit-text">
                            <template v-for="(seg, idx) in highlightParts(previewText(m))" :key="idx">
                              <mark v-if="seg.hit" class="v2-mark">{{ seg.text }}</mark>
                              <template v-else>{{ seg.text }}</template>
                            </template>
                          </p>
                        </div>
                      </div>

                      <span class="v2-hit-jump">定位 ↗</span>
                    </li>
                  </ul>
                </div>

                <button
                  v-if="searchHasMore"
                  type="button"
                  class="v2-load-btn"
                  :disabled="searchLoading"
                  @click="runSearch(searchPage + 1)"
                >
                  {{ searchLoading ? '加载中…' : '加载更早记录' }}
                </button>
              </template>
            </div>
          </div>

          <!-- 2. 媒体画廊 -->
          <div v-else-if="activeTab === 'media'" key="pane-media" class="v2-archive__pane">
            <div class="v2-pill-row">
              <button
                v-for="opt in MEDIA_TYPES"
                :key="opt.value"
                type="button"
                class="v2-chip"
                :class="{ 'is-active': mediaType === opt.value }"
                @click="selectMediaType(opt.value)"
              >
                {{ opt.label }}
              </button>
            </div>

            <div class="v2-archive__scroll">
              <div v-if="mediaLoading && !mediaItems.length" class="v2-archive__empty">正在加载媒体…</div>
              <div v-else-if="mediaDone && !mediaItems.length" class="v2-archive__empty">
                <p>暂无{{ currentMediaLabel }}</p>
                <span>发送过的{{ currentMediaLabel }}会自动归档在这里</span>
              </div>
              <template v-else>
                <div v-if="mediaType === 'image'" class="v2-gallery">
                  <div
                    v-for="m in mediaItems"
                    :key="m.id"
                    class="v2-gallery-item"
                    @click="openV2Lightbox(resolveUrl(m.imageUrl || m.text))"
                  >
                    <img :src="resolveUrl(m.imageUrl || m.text)" alt="图片" loading="lazy" />
                    <div class="v2-gallery-item__foot">
                      <span class="tabular">{{ formatDay(m.time) }}</span>
                      <button type="button" title="定位到聊天位置" @click.stop="jumpTo(Number(m.id))">↗</button>
                    </div>
                  </div>
                </div>

                <ul v-else class="v2-hit-list">
                  <li v-for="m in mediaItems" :key="m.id" class="v2-media-row" @click="openMedia(m)">
                    <span class="v2-media-badge" :class="`is-${mediaType}`">
                      {{ mediaExt(m) }}
                    </span>
                    <div class="v2-hit-body">
                      <div class="v2-hit-name">{{ m.fileName || m.audioName || previewText(m) }}</div>
                      <div class="v2-media-sub tabular">
                        {{ m.sender?.nickname || '用户' }} · {{ formatDay(m.time) }}
                        <span v-if="m.fileSize"> · {{ formatFileSize(m.fileSize) }}</span>
                      </div>
                    </div>
                    <button type="button" class="v2-hit-jump-btn" @click.stop="jumpTo(Number(m.id))">定位</button>
                  </li>
                </ul>

                <button
                  v-if="mediaHasMore"
                  type="button"
                  class="v2-load-btn"
                  :disabled="mediaLoading"
                  @click="loadMedia(mediaPage + 1)"
                >
                  {{ mediaLoading ? '加载中…' : '加载更多' }}
                </button>
              </template>
            </div>
          </div>

          <!-- 3. 互动概览（真实统计 + 类型堆叠条 + 近期活跃柱图 + 成员排行） -->
          <div v-else key="pane-stats" class="v2-archive__pane">
            <div class="v2-archive__scroll">
              <div v-if="statsLoading" class="v2-archive__empty">正在生成统计…</div>
              <div v-else-if="!statistics" class="v2-archive__empty">暂无统计数据</div>
              <div v-else class="v2-stats">
                <!-- 总览大字卡 -->
                <div class="v2-stats-hero">
                  <div>
                    <span class="v2-stats-hero__label">累计消息</span>
                    <strong class="v2-stats-hero__num tabular">{{ statistics.total }}</strong>
                  </div>
                  <div class="v2-stats-hero__span tabular">
                    <span v-if="statistics.first_time">始于 {{ formatDay(statistics.first_time) }}</span>
                    <span v-if="statistics.last_time">最近 {{ formatDay(statistics.last_time) }}</span>
                  </div>
                </div>

                <!-- 类型占比堆叠条 -->
                <div class="v2-stats-card">
                  <h4>消息构成</h4>
                  <div class="v2-stack-bar">
                    <span
                      v-for="seg in activeTypeBreakdown"
                      :key="seg.key"
                      :style="{ width: seg.pct + '%', background: seg.color }"
                      :title="`${seg.label} ${seg.count} 条`"
                    />
                  </div>
                  <div class="v2-legend">
                    <div v-for="seg in typeBreakdown" :key="seg.key" class="v2-legend-item">
                      <i :style="{ background: seg.color }" />
                      <span>{{ seg.label }}</span>
                      <strong class="tabular">{{ seg.count }}</strong>
                    </div>
                  </div>
                </div>

                <!-- 近期活跃柱状图（真实 by_day 数据） -->
                <div v-if="recentDays.length > 0" class="v2-stats-card">
                  <div class="v2-stats-card__head">
                    <h4>近期活跃趋势</h4>
                    <span class="tabular">近 {{ recentDays.length }} 个活跃日</span>
                  </div>
                  <div class="v2-bars">
                    <div v-for="d in recentDays" :key="d.date" class="v2-bar-col" :title="`${d.date}：${d.count} 条`">
                      <div class="v2-bar-col__track">
                        <span class="v2-bar-col__fill" :style="{ height: `${Math.max(10, Math.round((d.count / maxDayCount) * 100))}%` }" />
                      </div>
                      <em class="tabular">{{ d.date.slice(5) }}</em>
                    </div>
                  </div>
                </div>

                <!-- 成员发言排行 -->
                <div v-if="statistics.by_sender?.length" class="v2-stats-card">
                  <h4>成员参与度</h4>
                  <div class="v2-senders">
                    <div v-for="(s, sIdx) in statistics.by_sender" :key="`${s.user_id ?? 'u'}-${sIdx}`" class="v2-sender-item">
                      <V2Avatar :src="resolveUrl(s.avatar)" :name="s.nickname || '用户'" :size="28" :radius="8" tone="warm" />
                      <div class="v2-sender-item__body">
                        <div class="v2-sender-item__top">
                          <span>{{ s.nickname || '用户' }}</span>
                          <span class="tabular">{{ s.count }} 条 · {{ senderPct(s.count) }}%</span>
                        </div>
                        <div class="v2-sender-track">
                          <span :style="{ width: `${Math.max(4, senderPct(s.count))}%` }" />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { getMessageStatistics, searchMessages } from '@/apis/message'
import type { Message, MessageStatistics } from '@/apis/message'
import { parseMessageTime } from '@/utils/messageTimeline'
import { useV2Accent } from '@/v2/composables/useV2Accent'
import { openV2Lightbox, v2Toast } from '@/v2/composables/useV2Feedback'
import V2Avatar from './base/V2Avatar.vue'

const props = defineProps<{ open: boolean; roomId: number }>()
const emit = defineEmits<{ 'update:open': [v: boolean]; jump: [messageId: number] }>()

const { accent } = useV2Accent()
const serverUrl = import.meta.env.VITE_SERVER_URL || ''

const TABS = [
  { key: 'search', label: '消息检索' },
  { key: 'media', label: '媒体画廊' },
  { key: 'stats', label: '互动概览' }
] as const

const TYPE_OPTIONS = [
  { value: '', label: '全部' },
  { value: 'text', label: '文本' },
  { value: 'image', label: '图片' },
  { value: 'video', label: '视频' },
  { value: 'audio', label: '音频' },
  { value: 'file', label: '文件' },
  { value: 'call', label: '通话' }
]

const DATE_PRESETS = [
  { key: 'all', label: '全部时间' },
  { key: 'today', label: '今天' },
  { key: '7d', label: '近 7 天' },
  { key: '30d', label: '近 30 天' },
  { key: 'custom', label: '自定义' }
] as const

type MediaType = 'image' | 'video' | 'audio' | 'file'
const MEDIA_TYPES: { value: MediaType; label: string }[] = [
  { value: 'image', label: '图片' },
  { value: 'video', label: '视频' },
  { value: 'audio', label: '音频' },
  { value: 'file', label: '文件' }
]

const activeTab = ref<'search' | 'media' | 'stats'>('search')
const activeTabIndex = computed(() => Math.max(0, TABS.findIndex(t => t.key === activeTab.value)))

const keyword = ref('')
const typeFilter = ref('')
const datePreset = ref<'all' | 'today' | '7d' | '30d' | 'custom'>('all')
const dateFrom = ref('')
const dateTo = ref('')
const searchResults = ref<Message[]>([])
const searchTotal = ref(0)
const searchHasMore = ref(false)
const searchPage = ref(1)
const searchDone = ref(false)
const searchLoading = ref(false)

const mediaType = ref<MediaType>('image')
const mediaItems = ref<Message[]>([])
const mediaHasMore = ref(false)
const mediaPage = ref(1)
const mediaDone = ref(false)
const mediaLoading = ref(false)

const statistics = ref<MessageStatistics | null>(null)
const statsLoading = ref(false)

const currentMediaLabel = computed(() => MEDIA_TYPES.find(t => t.value === mediaType.value)?.label || '媒体')

const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`)
const toYmd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

const resolveUrl = (url?: string) => {
  if (!url) return ''
  if (/^(https?:|blob:|data:)/i.test(url)) return url
  return serverUrl + (url.startsWith('/') ? url : '/' + url)
}

const avatarOf = (m: Message) => resolveUrl(m.sender?.avatar)

const parseTime = (input?: string | number | null) => {
  return parseMessageTime(input)
}

const formatDay = (input?: string | number | null) => {
  const d = parseTime(input)
  if (!d) return '—'
  const now = new Date()
  if (toYmd(d) === toYmd(now)) return '今天'
  const yest = new Date(now); yest.setDate(now.getDate() - 1)
  if (toYmd(d) === toYmd(yest)) return '昨天'
  return d.getFullYear() === now.getFullYear()
    ? `${d.getMonth() + 1}月${d.getDate()}日`
    : `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`
}

const formatHM = (input?: string | number | null) => {
  const d = parseTime(input)
  return d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : ''
}

const formatFileSize = (bytes?: number) => {
  if (!bytes) return ''
  const units = ['B', 'KB', 'MB', 'GB']
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  return `${Math.round((bytes / Math.pow(1024, i)) * 100) / 100} ${units[i]}`
}

const previewText = (m: Message) => {
  if (m.call) return m.text || '语音通话'
  if (m.type === 'image') return '[图片]'
  if (m.type === 'video') return '[视频]'
  if (m.type === 'audio' || m.type === 'voice') return m.audioName ? `[音频] ${m.audioName}` : '[语音消息]'
  if (m.type === 'file') return m.fileName ? `[文件] ${m.fileName}` : '[文件]'
  return m.text || ''
}

const mediaExt = (m: Message) => {
  const name = m.fileName || m.audioName || ''
  const match = name.match(/\.([a-z0-9]{1,5})$/i)
  if (match) return match[1].toUpperCase()
  if (mediaType.value === 'video') return 'VID'
  if (mediaType.value === 'audio') return 'AUD'
  return 'FILE'
}

const highlightParts = (text: string) => {
  const q = keyword.value.trim()
  if (!q) return [{ text, hit: false }]
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`(${escaped})`, 'gi')
  return text.split(re).filter(Boolean).map(seg => ({
    text: seg,
    hit: seg.toLowerCase() === q.toLowerCase()
  }))
}

const groupedSearch = computed(() => {
  const groups: Array<{ day: string; items: Message[] }> = []
  for (const m of searchResults.value) {
    const day = formatDay(m.time)
    const last = groups[groups.length - 1]
    if (last && last.day === day) last.items.push(m)
    else groups.push({ day, items: [m] })
  }
  return groups
})

const applyDatePreset = (preset: 'all' | 'today' | '7d' | '30d' | 'custom') => {
  datePreset.value = preset
  if (preset === 'custom') return
  const now = new Date()
  if (preset === 'all') {
    dateFrom.value = ''
    dateTo.value = ''
  } else if (preset === 'today') {
    dateFrom.value = toYmd(now)
    dateTo.value = toYmd(now)
  } else {
    const start = new Date(now)
    start.setDate(now.getDate() - (preset === '7d' ? 6 : 29))
    dateFrom.value = toYmd(start)
    dateTo.value = toYmd(now)
  }
  void runSearch(1)
}

const clearKeyword = () => {
  keyword.value = ''
  void runSearch(1)
}

const runSearch = async (page = 1) => {
  if (!props.roomId) return
  searchLoading.value = true
  try {
    const res = await searchMessages({
      room_id: props.roomId,
      keyword: keyword.value.trim() || undefined,
      type: typeFilter.value || undefined,
      date_from: dateFrom.value || undefined,
      date_to: dateTo.value || undefined,
      page,
      limit: 20
    })
    if (!props.open) return
    if (res.code === 0 && res.data) {
      const list = res.data.messages || []
      searchResults.value = page === 1 ? list : [...searchResults.value, ...list]
      searchTotal.value = res.data.total ?? searchResults.value.length
      searchHasMore.value = !!res.data.has_more
      searchPage.value = page
      searchDone.value = true
    } else {
      v2Toast.error(res.msg || '检索失败')
    }
  } catch {
    v2Toast.error('检索失败，请稍后重试')
  } finally {
    searchLoading.value = false
  }
}

const loadMedia = async (page = 1) => {
  if (!props.roomId) return
  mediaLoading.value = true
  try {
    const res = await searchMessages({
      room_id: props.roomId,
      type: mediaType.value,
      page,
      limit: 24
    })
    if (!props.open) return
    if (res.code === 0 && res.data) {
      const list = res.data.messages || []
      mediaItems.value = page === 1 ? list : [...mediaItems.value, ...list]
      mediaHasMore.value = !!res.data.has_more
      mediaPage.value = page
      mediaDone.value = true
    }
  } catch {
    v2Toast.error('加载媒体失败')
  } finally {
    mediaLoading.value = false
  }
}

const loadStats = async () => {
  if (!props.roomId) return
  statsLoading.value = true
  try {
    const res = await getMessageStatistics(props.roomId)
    if (!props.open) return
    if (res.code === 0 && res.data) statistics.value = res.data
  } catch {
    v2Toast.error('加载统计失败')
  } finally {
    statsLoading.value = false
  }
}

const selectType = (val: string) => { typeFilter.value = val; void runSearch(1) }
const selectMediaType = (val: MediaType) => { mediaType.value = val; void loadMedia(1) }
const switchTab = (tab: 'search' | 'media' | 'stats') => {
  activeTab.value = tab
  if (tab === 'media' && !mediaDone.value) void loadMedia(1)
  if (tab === 'stats' && !statistics.value) void loadStats()
}

const openMedia = (m: Message) => {
  const url = resolveUrl(m.videoUrl || m.audioUrl || m.fileUrl)
  if (url) window.open(url, '_blank', 'noopener,noreferrer')
}

const jumpTo = (id: number) => {
  emit('update:open', false)
  emit('jump', id)
}

const typeBreakdown = computed(() => {
  const bt = statistics.value?.by_type || {}
  const pick = (keys: string[]) => keys.reduce((s, k) => s + (bt[k] || 0), 0)
  const items = [
    { key: 'text', label: '文本', count: pick(['text', 'normal']), color: 'var(--v2-accent)' },
    { key: 'image', label: '图片', count: pick(['image']), color: 'var(--v2-sage)' },
    { key: 'video', label: '视频', count: pick(['video']), color: 'var(--v2-ochre)' },
    { key: 'audio', label: '音频', count: pick(['audio', 'voice']), color: 'var(--v2-rose)' },
    { key: 'file', label: '文件', count: pick(['file']), color: 'var(--v2-slate)' }
  ]
  const sum = Math.max(1, items.reduce((s, i) => s + i.count, 0))
  return items.map(i => ({ ...i, pct: Math.round((i.count / sum) * 100) }))
})
const activeTypeBreakdown = computed(() => typeBreakdown.value.filter(s => s.count > 0))

const recentDays = computed(() => (statistics.value?.by_day || []).slice(-10))
const maxDayCount = computed(() => Math.max(1, ...recentDays.value.map(d => d.count)))
const senderPct = (count: number) => {
  const total = Math.max(1, statistics.value?.total || 1)
  return Math.round((count / total) * 100)
}

const onKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && props.open) emit('update:open', false)
}

watch(
  () => [props.open, props.roomId] as const,
  ([isOpen]) => {
    if (isOpen) {
      window.addEventListener('keydown', onKeydown)
      activeTab.value = 'search'
      searchResults.value = []
      searchDone.value = false
      mediaItems.value = []
      mediaDone.value = false
      statistics.value = null
      void runSearch(1)
    } else {
      window.removeEventListener('keydown', onKeydown)
    }
  }
)

onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<style scoped lang="scss">
.v2-archive-mask {
  position: fixed;
  inset: 0;
  z-index: 1040;
  background: rgba(20, 18, 15, 0.22);
  display: flex;
  justify-content: flex-end;
}

.v2-archive {
  width: min(460px, 100vw);
  height: 100%;
  background: var(--v2-bg-canvas);
  border-left: 1px solid var(--v2-line);
  color: var(--v2-ink-1);
  font-family: var(--v2-font-sans);
  display: flex;
  flex-direction: column;
}

.v2-archive__head {
  height: var(--v2-header-h);
  padding: 0 14px 0 20px;
  border-bottom: 1px solid var(--v2-line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
}

.v2-archive__title {
  display: flex;
  align-items: baseline;
  gap: 8px;

  h3 {
    font-family: var(--v2-font-serif);
    font-size: 17px;
    font-weight: 600;
    letter-spacing: 0.02em;
    color: var(--v2-ink-1);
  }

  span {
    font-size: 12px;
    color: var(--v2-ink-3);
  }
}

.v2-archive__close {
  width: 34px;
  height: 34px;
  border: none;
  border-radius: 10px;
  background: transparent;
  color: var(--v2-ink-2);
  display: grid;
  place-items: center;
  cursor: pointer;

  svg { width: 17px; height: 17px; }
  &:hover { background: var(--v2-bg-hover); color: var(--v2-ink-1); }
}

.v2-archive__tabs {
  position: relative;
  margin: 12px 18px 0;
  padding: 3px;
  border-radius: 11px;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  background: var(--v2-bg-pill);
  flex-shrink: 0;
}

.v2-archive__thumb {
  position: absolute;
  top: 3px;
  left: 3px;
  width: calc((100% - 6px) / 3);
  height: calc(100% - 6px);
  border-radius: 8.5px;
  background: var(--v2-bg-surface);
  transform: translate3d(calc(var(--tab-idx, 0) * 100%), 0, 0);
  transition: transform 280ms cubic-bezier(0.22, 1.12, 0.36, 1);
  pointer-events: none;
}

.v2-archive__tab {
  position: relative;
  z-index: 1;
  height: 30px;
  border: none;
  border-radius: 8.5px;
  background: transparent;
  color: var(--v2-ink-2);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: color 160ms ease;

  &:hover { color: var(--v2-ink-1); }

  &.is-active {
    color: var(--v2-ink-1);
  }
}

.v2-archive__pane {
  flex: 1;
  min-height: 0;
  padding: 14px 18px 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.v2-search-bar {
  height: 38px;
  padding: 0 5px 0 12px;
  border-radius: 11px;
  background: var(--v2-bg-surface);
  border: 1px solid var(--v2-line);
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--v2-ink-3);
  flex-shrink: 0;

  > svg { width: 15px; height: 15px; flex-shrink: 0; }

  input {
    flex: 1;
    min-width: 0;
    border: none;
    background: transparent;
    color: var(--v2-ink-1);
    font-size: 13.5px;
    outline: none;

    &::placeholder { color: var(--v2-ink-3); }
  }
}

.v2-search-clear {
  width: 24px;
  height: 24px;
  border: none;
  background: transparent;
  color: var(--v2-ink-3);
  display: grid;
  place-items: center;
  cursor: pointer;

  svg { width: 13px; height: 13px; }
}

.v2-search-submit {
  height: 28px;
  padding: 0 12px;
  border: none;
  border-radius: 8px;
  background: var(--v2-accent);
  color: var(--v2-ink-on-accent);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
}

.v2-filter-stack {
  display: flex;
  flex-direction: column;
  gap: 7px;
  flex-shrink: 0;
}

.v2-pill-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: nowrap;
  overflow-x: auto;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }
}

.v2-chip {
  height: 26px;
  padding: 0 11px;
  border-radius: 999px;
  border: none;
  flex-shrink: 0;
  background: var(--v2-bg-pill);
  color: var(--v2-ink-2);
  font-size: 12px;
  cursor: pointer;
  transition: background-color 130ms ease, color 130ms ease;

  &:hover { background: var(--v2-bg-pill-hover); color: var(--v2-ink-1); }

  &.is-active {
    background: var(--v2-accent);
    color: var(--v2-ink-on-accent);
  }

  &.is-soft.is-active {
    background: var(--v2-accent-soft);
    color: var(--v2-accent-ink);
    font-weight: 500;
  }
}

.v2-custom-dates {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--v2-ink-3);

  input {
    flex: 1;
    height: 30px;
    padding: 0 8px;
    border-radius: 8px;
    border: 1px solid var(--v2-line-strong);
    background: var(--v2-bg-canvas);
    color: var(--v2-ink-1);
    font-size: 12px;
  }
}

.v2-archive__scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding-bottom: 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;

  &::-webkit-scrollbar { width: 5px; }
  &::-webkit-scrollbar-thumb {
    background: rgba(128, 120, 108, 0.22);
    border-radius: 999px;
  }
}

.v2-archive__empty {
  margin: 56px 0;
  text-align: center;
  color: var(--v2-ink-3);
  font-size: 13px;

  p { color: var(--v2-ink-2); font-weight: 500; margin-bottom: 4px; }
}

.v2-day-group {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.v2-day-label {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--v2-ink-3);
  letter-spacing: 0.03em;
  padding-left: 2px;
}

.v2-hit-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.v2-hit-card,
.v2-media-row {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--v2-bg-canvas);
  cursor: pointer;
  transition: background-color 130ms ease;

  &:hover { background: var(--v2-bg-pill); }
}

.v2-hit-avatar {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: #E6D3CC;
  color: #5C3A33;
  font-size: 12.5px;
  font-weight: 600;
  display: grid;
  place-items: center;
  overflow: hidden;
  flex-shrink: 0;

  &.is-sm { width: 28px; height: 28px; border-radius: 8px; font-size: 11px; }
  img { width: 100%; height: 100%; object-fit: cover; }
}

.v2-hit-body {
  flex: 1;
  min-width: 0;
}

.v2-hit-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 3px;
}

.v2-hit-name {
  font-size: 13px;
  font-weight: 500;
  color: var(--v2-ink-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.v2-hit-time {
  font-size: 11px;
  color: var(--v2-ink-3);
  flex-shrink: 0;
}

.v2-hit-content {
  display: flex;
  align-items: center;
  gap: 8px;
}

.v2-hit-thumb {
  width: 36px;
  height: 36px;
  border-radius: 7px;
  object-fit: cover;
  flex-shrink: 0;
}

.v2-hit-text {
  font-size: 12.5px;
  line-height: 1.45;
  color: var(--v2-ink-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.v2-mark {
  background: var(--v2-ochre-soft);
  color: var(--v2-ochre);
  border-radius: 3px;
  padding: 0 2px;
  font-weight: 600;
}

.v2-hit-jump {
  font-size: 11.5px;
  color: var(--v2-accent-ink);
  flex-shrink: 0;
}

.v2-hit-jump-btn {
  height: 26px;
  padding: 0 9px;
  border-radius: 7px;
  border: 1px solid var(--v2-line);
  background: var(--v2-bg-surface);
  color: var(--v2-accent-ink);
  font-size: 11.5px;
  cursor: pointer;
  flex-shrink: 0;
}

.v2-load-btn {
  height: 34px;
  border-radius: 10px;
  border: 1px solid var(--v2-line);
  background: var(--v2-bg-canvas);
  color: var(--v2-ink-2);
  font-size: 12.5px;
  cursor: pointer;
  flex-shrink: 0;

  &:hover:not(:disabled) { border-color: var(--v2-line-strong); color: var(--v2-ink-1); }
}

// 画廊
.v2-gallery {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.v2-gallery-item {
  position: relative;
  aspect-ratio: 1;
  border-radius: 11px;
  overflow: hidden;
  border: none;
  background: var(--v2-bg-canvas);
  cursor: zoom-in;

  img { width: 100%; height: 100%; object-fit: cover; display: block; }
}

.v2-gallery-item__foot {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 4px 6px;
  background: linear-gradient(180deg, transparent, rgba(20, 18, 15, 0.62));
  color: #FAF8F4;
  font-size: 10.5px;
  display: flex;
  align-items: center;
  justify-content: space-between;

  button {
    width: 20px;
    height: 20px;
    border: none;
    border-radius: 5px;
    background: rgba(255, 255, 255, 0.18);
    color: #FAF8F4;
    font-size: 11px;
    cursor: pointer;
  }
}

.v2-media-badge {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  font-size: 10.5px;
  font-weight: 700;
  display: grid;
  place-items: center;
  flex-shrink: 0;

  &.is-video { background: var(--v2-ochre-soft); color: var(--v2-ochre); }
  &.is-audio { background: var(--v2-rose-soft);  color: var(--v2-rose); }
  &.is-file  { background: var(--v2-slate-soft); color: var(--v2-slate); }
}

.v2-media-sub {
  font-size: 11.5px;
  color: var(--v2-ink-3);
  margin-top: 2px;
}

// 统计概览
.v2-stats {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.v2-stats-hero {
  padding: 18px 20px;
  border-radius: 14px;
  background: var(--v2-bg-canvas);
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
}

.v2-stats-hero__label {
  display: block;
  font-size: 12px;
  color: var(--v2-ink-3);
  margin-bottom: 4px;
}

.v2-stats-hero__num {
  font-family: var(--v2-font-serif);
  font-size: 32px;
  font-weight: 600;
  line-height: 1;
  color: var(--v2-ink-1);
}

.v2-stats-hero__span {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
  font-size: 11.5px;
  color: var(--v2-ink-3);
}

.v2-stats-card {
  padding: 15px 16px;
  border-radius: 14px;
  background: var(--v2-bg-canvas);
  display: flex;
  flex-direction: column;
  gap: 12px;

  h4 {
    font-size: 13px;
    font-weight: 600;
    color: var(--v2-ink-1);
  }
}

.v2-stats-card__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;

  span { font-size: 11.5px; color: var(--v2-ink-3); }
}

.v2-stack-bar {
  height: 10px;
  border-radius: 999px;
  overflow: hidden;
  background: var(--v2-bg-pill);
  display: flex;
  gap: 2px;

  span { height: 100%; border-radius: 999px; }
}

.v2-legend {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.v2-legend-item {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--v2-ink-2);

  i { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
  strong { margin-left: auto; font-weight: 600; color: var(--v2-ink-1); }
}

.v2-bars {
  height: 108px;
  display: flex;
  align-items: flex-end;
  gap: 6px;
}

.v2-bar-col {
  flex: 1;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;

  em {
    font-style: normal;
    font-size: 10px;
    color: var(--v2-ink-3);
  }
}

.v2-bar-col__track {
  flex: 1;
  width: 100%;
  max-width: 24px;
  border-radius: 6px;
  background: var(--v2-bg-pill);
  display: flex;
  align-items: flex-end;
  overflow: hidden;
}

.v2-bar-col__fill {
  width: 100%;
  border-radius: 6px;
  background: var(--v2-accent);
}

.v2-senders {
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.v2-sender-item {
  display: flex;
  align-items: center;
  gap: 10px;
}

.v2-sender-item__body {
  flex: 1;
  min-width: 0;
}

.v2-sender-item__top {
  display: flex;
  justify-content: space-between;
  font-size: 12.5px;
  color: var(--v2-ink-2);
  margin-bottom: 5px;
}

.v2-sender-track {
  height: 6px;
  border-radius: 999px;
  background: var(--v2-bg-pill);
  overflow: hidden;

  span {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: var(--v2-accent);
  }
}

.v2-drawer-fade-enter-active,
.v2-drawer-fade-leave-active {
  transition: opacity 180ms ease;

  .v2-archive {
    transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
  }
}

.v2-drawer-fade-enter-from,
.v2-drawer-fade-leave-to {
  opacity: 0;

  .v2-archive {
    transform: translateX(100%);
  }
}

.tabular { font-variant-numeric: tabular-nums; }
</style>
