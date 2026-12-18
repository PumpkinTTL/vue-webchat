<script setup lang="ts">
import { computed, ref, nextTick, watch, onMounted } from 'vue'
import { storeToRefs } from 'pinia'
import { message } from 'ant-design-vue'
import { useKaraokeStore } from '@/store/karaoke'
import { useWebSocketStore } from '@/store/websocket'
import { useUserStore } from '@/store/user'
import { useChatStore } from '@/store/chat'
import { sendTextMessage } from '@/apis/message'
import KaraokeLyrics from './KaraokeLyrics.vue'
import SongUpload from './SongUpload.vue'
import OnlineSongImport from './OnlineSongImport.vue'
import type { ReverbPreset } from '@/audio/reverbIR'

interface Props {
  roomName?: string
  ui?: 'v1' | 'v2'
}

defineProps<Props>()
const emit = defineEmits<{
  close: []
}>()

const karaoke = useKaraokeStore()
const wsStore = useWebSocketStore()
const userStore = useUserStore()
const chatStore = useChatStore()

const {
  roomOpen,
  phase,
  seats,
  peerSeat,
  peerUserId,
  peerNickname,
  peerState,
  muted,
  isOnSeat,
  song,
  lines,
  currentLineIndex,
  currentProgress,
  hasWordLevel,
  positionMs,
  countdown,
  loadingSong,
  reverb,
  accompVolume,
  monitorVolume,
  monitorOn,
  remoteVolume,
  syncQuality,
  audioBlocked,
  vocalLevel,
  scoreTotal,
  scores,
  queue,
  takeSeatLoading,
  errorMessage,
  songList,
  songLoading,
} = storeToRefs(karaoke)

const showUpload = ref(false)
const showOnline = ref(false)
const songKeyword = ref('')
const songMenuRef = ref<HTMLElement | null>(null)
const barrageText = ref('')
const barrageRef = ref<HTMLElement | null>(null)
let songSearchTimer: ReturnType<typeof setTimeout> | null = null

const barrage = computed(() =>
  chatStore.messages.filter((m) => m.type === 'text' && m.text).slice(-40)
)

watch(
  () => barrage.value.length,
  () => {
    nextTick(() => {
      if (barrageRef.value) barrageRef.value.scrollTop = barrageRef.value.scrollHeight
    })
  }
)

watch(roomOpen, (open) => {
  if (open) void karaoke.loadSongs(songKeyword.value)
})

onMounted(() => {
  if (roomOpen.value) void karaoke.loadSongs(songKeyword.value)
})

const myId = computed(() => Number(userStore.userId))
const onlineUsers = computed(() => wsStore.onlineUsers || [])
const audienceCount = computed(() => onlineUsers.value.length)

const reverbOptions: Array<{ value: ReverbPreset; label: string }> = [
  { value: 'off', label: '清唱' },
  { value: 'studio', label: '录音棚' },
  { value: 'small', label: '小房间' },
  { value: 'ktv', label: 'KTV' },
  { value: 'hall', label: '大包厢' },
]

const canTakeSeat = computed(
  () => !isOnSeat.value && !takeSeatLoading.value
)
const canPickSong = computed(
  () => isOnSeat.value && phase.value !== 'singing' && phase.value !== 'paused' && !loadingSong.value
)

const durationMs = computed(() => song.value?.duration_ms || 0)
const progressPercent = computed(() => {
  const total = durationMs.value
  if (total <= 0) return 0
  return Math.min(100, (positionMs.value / total) * 100)
})

const timeText = computed(() => formatMs(positionMs.value))
const durationText = computed(() => formatMs(durationMs.value))

const myScore = computed(() => {
  const own = Number(scores.value[String(myId.value)]?.total || 0)
  return Math.max(scoreTotal.value, own)
})
const peerScore = computed(() => {
  if (!peerUserId.value) return null
  const value = scores.value[String(peerUserId.value)]?.total
  return typeof value === 'number' ? value : null
})

const syncLabel = computed(() => {
  switch (syncQuality.value) {
    case 'good': return '同步良好'
    case 'fair': return '同步一般'
    case 'poor': return '网络较差'
    default: return '同步中'
  }
})

const syncClass = computed(() => ({
  'is-good': syncQuality.value === 'good',
  'is-fair': syncQuality.value === 'fair',
  'is-poor': syncQuality.value === 'poor',
}))

const peerStatus = computed(() => {
  if (!peerSeat.value?.user_id) return '单人麦位'
  if (peerState.value === 'connected') return '已连麦'
  if (peerState.value === 'connecting') return '连麦中…'
  if (peerState.value === 'failed') return '连麦失败'
  return '等待连麦'
})

const stageStateText = computed(() => {
  if (phase.value === 'loading') return '伴奏准备中'
  if (phase.value === 'countdown') return '准备开始'
  if (phase.value === 'singing') return '演唱中'
  if (phase.value === 'paused') return '已暂停'
  return '待点歌'
})

const levelPercent = computed(() => Math.min(100, Math.round(vocalLevel.value * 600)))

function formatMs(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function initial(name?: string): string {
  return (name || '?').slice(0, 1).toUpperCase()
}

function isSeated(userId: number | null | undefined): boolean {
  return seats.value.some((s) => s.user_id && Number(s.user_id) === Number(userId))
}

function seatScore(seat: { user_id: number | null }): number | null {
  if (!seat.user_id) return null
  const value = scores.value[String(seat.user_id)]?.total
  if (typeof value === 'number') return value
  if (Number(seat.user_id) === myId.value && scoreTotal.value > 0) return scoreTotal.value
  return null
}

function seatStateText(seat: { user_id: number | null; muted: boolean }): string {
  if (!seat.user_id) return ''
  if (Number(seat.user_id) === myId.value) {
    if (seat.muted) return '已闭麦'
    return phase.value === 'singing' ? '演唱中' : '麦开'
  }
  if (seat.muted) return '对方闭麦'
  if (peerState.value === 'connecting') return '连麦中…'
  if (peerState.value === 'connected') return '已连麦'
  return '等待连麦'
}

function handleTakeSeat(seat: number) {
  if (!canTakeSeat.value) return
  void karaoke.takeSeat(seat === 2 ? 2 : 1)
}

function handleLeaveSeat() {
  karaoke.leaveSeat()
}

function handleMic() {
  if (!isOnSeat.value) return
  karaoke.toggleMic()
}

function handlePause() {
  if (phase.value === 'singing') karaoke.pause()
  else if (phase.value === 'paused') karaoke.resume()
}

function handleEndSong() {
  if (!isOnSeat.value || phase.value === 'idle') return
  karaoke.endSong()
}

function handleSeek(e: Event) {
  const input = e.target as HTMLInputElement
  const percent = Number(input.value)
  if (durationMs.value > 0) {
    karaoke.seek(Math.round((percent / 100) * durationMs.value))
  }
}

function setAccompVolume(e: Event) {
  karaoke.setAccompVolume(Number((e.target as HTMLInputElement).value))
}

function setMonitorVolume(e: Event) {
  karaoke.setMonitorVolume(Number((e.target as HTMLInputElement).value))
}

function setRemoteVolume(e: Event) {
  karaoke.setRemoteVolume(Number((e.target as HTMLInputElement).value))
}

function focusSongMenu() {
  songMenuRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function handleSongSearch() {
  if (songSearchTimer) clearTimeout(songSearchTimer)
  songSearchTimer = setTimeout(() => {
    void karaoke.loadSongs(songKeyword.value)
  }, 300)
}

function handlePickSong(id: number) {
  if (!isOnSeat.value) {
    message.warning('请先上麦')
    return
  }
  if (phase.value === 'idle' && !song.value) {
    karaoke.requestSong(id)
  } else {
    karaoke.addToQueue(id)
  }
}

function handleUploadCreated() {
  void karaoke.loadSongs(songKeyword.value)
}

function handleOnlineImported(id: number) {
  void karaoke.loadSongs(songKeyword.value)
  if (id && isOnSeat.value) {
    handlePickSong(id)
  }
}

async function sendBarrage() {
  const text = barrageText.value.trim()
  const room = Number(karaoke.roomId || 0)
  if (!text || !room) return

  const tempId = Date.now()
  const animKey = `barrage-${tempId}`
  chatStore.addMessage({
    id: tempId,
    type: 'text',
    text,
    time: new Date(),
    isOwn: true,
    sender: {
      id: Number(userStore.userId),
      nickname: userStore.nickname,
      avatar: userStore.avatar,
    },
    username: userStore.nickname,
    status: 'sending',
    isNew: true,
    animationKey: animKey,
  })
  barrageText.value = ''

  try {
    const result = await sendTextMessage(room, text)
    if (result.code === 0 && result.data) {
      const msg = chatStore.messages.find((m) => m.id === tempId)
      if (msg) {
        msg.id = result.data.id
        ;(msg as any).realId = Number(result.data.id)
        msg.status = 'sent'
      }
      wsStore.sendChatMessage({
        message_id: Number(result.data.id),
        message_type: 'text',
        content: text,
      })
    } else {
      chatStore.updateMessageStatus(tempId, 'failed')
      message.error(result.msg || '弹幕发送失败')
    }
  } catch (e) {
    chatStore.updateMessageStatus(tempId, 'failed')
    message.error('弹幕发送失败')
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="k-room-fade">
      <div v-if="roomOpen" class="k-room" :class="{ 'v2-root': ui === 'v2' }">
        <div class="k-room__panel">
          <header class="k-top">
            <button class="k-back" @click="emit('close')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M15 18l-6-6 6-6" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
              <span>返回</span>
            </button>

            <div class="k-title">
              <span class="k-badge">K歌房</span>
              <strong>{{ roomName || 'K歌房' }}</strong>
            </div>

            <div class="k-online">
              <span class="k-dot" />
              {{ audienceCount }} 人在线
            </div>

            <div class="k-sync" :class="syncClass">{{ syncLabel }}</div>

            <button class="k-icon" aria-label="关闭" @click="emit('close')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M18 6L6 18M6 6l12 12" stroke-linecap="round" />
              </svg>
            </button>
          </header>

          <div v-if="karaoke.inIframe" class="k-iframe-tip">
            <span>当前在预览 iframe 中，iOS Safari 不会弹出麦克风权限</span>
            <button class="k-small" @click="karaoke.openTopLevel()">新窗口打开</button>
          </div>

          <main class="k-main">
            <section class="k-stage">
              <div class="k-song">
                <div class="k-song__cover">
                  <img v-if="song?.cover_url" :src="song.cover_url" :alt="song.title" />
                  <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M9 18V5l12-2v13" stroke-linecap="round" />
                    <circle cx="6" cy="18" r="3" />
                    <circle cx="18" cy="16" r="3" />
                  </svg>
                </div>
                <div class="k-song__info">
                  <div class="k-song__title">{{ song?.title || '还没有点歌' }}</div>
                  <div class="k-song__artist">{{ song?.artist || '上麦后点一首歌' }}</div>
                </div>
                <div class="k-state-chip">{{ stageStateText }}</div>
                <div v-if="peerSeat?.user_id" class="k-peer-chip">{{ peerStatus }}</div>
              </div>

              <div class="k-seats">
                <div
                  v-for="seat in seats"
                  :key="seat.seat"
                  class="k-seat"
                  :class="{ 'is-mine': seat.user_id && Number(seat.user_id) === myId, 'is-empty': !seat.user_id }"
                >
                  <template v-if="seat.user_id">
                    <div v-if="seatScore(seat) !== null" class="k-seat__score">{{ seatScore(seat) }}</div>
                    <div class="k-avatar">
                      <img v-if="seat.avatar" :src="seat.avatar" :alt="seat.nickname" />
                      <span v-else>{{ initial(seat.nickname) }}</span>
                      <span class="k-mic" :class="{ 'is-off': seat.muted }">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                          <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
                          <path d="M19 10v2a7 7 0 01-14 0v-2M12 19v4M8 23h8" stroke-linecap="round" />
                        </svg>
                      </span>
                    </div>
                    <div class="k-seat__name">
                      {{ seat.nickname }}
                      <em v-if="Number(seat.user_id) === myId">我</em>
                    </div>
                    <div class="k-seat__state">{{ seatStateText(seat) }}</div>
                    <div v-if="Number(seat.user_id) === myId" class="k-seat__actions">
                      <button class="k-small" @click="handleMic">{{ seat.muted ? '开麦' : '闭麦' }}</button>
                      <button class="k-small is-danger" @click="handleLeaveSeat">下麦</button>
                    </div>
                    <div v-else class="k-level" :title="`对方音量 ${levelPercent}%`">
                      <span :style="{ width: peerState === 'connected' ? '100%' : '0%' }" />
                    </div>
                  </template>
                  <template v-else>
                    <div class="k-avatar is-empty">+</div>
                    <div class="k-seat__name">空麦位</div>
                    <div class="k-seat__state">上麦后自动连麦</div>
                    <button class="k-take" :disabled="!canTakeSeat" @click="handleTakeSeat(seat.seat)">
                      {{ takeSeatLoading ? '上麦中…' : '上麦' }}
                    </button>
                  </template>
                </div>
              </div>

              <div class="k-stage__body">
                <div v-if="loadingSong" class="k-hint">正在准备伴奏…</div>
                <div v-else-if="!song" class="k-empty">
                  <div class="k-empty__title">还没有点歌</div>
                  <div class="k-empty__desc">上麦后点一首歌，另一个人上麦会自动连麦</div>
                  <button class="k-primary" :disabled="!canPickSong" @click="focusSongMenu">点歌开始</button>
                </div>
                <template v-else>
                  <div class="k-lyrics">
                    <KaraokeLyrics
                      :lines="lines"
                      :current-index="currentLineIndex"
                      :progress="currentProgress"
                      :has-word-level="hasWordLevel"
                    />
                    <div v-if="!lines.length" class="k-hint">这首歌没有歌词，直接唱吧</div>
                  </div>
                  <div v-if="phase === 'countdown'" class="k-countdown">{{ countdown }}</div>
                  <div class="k-progress">
                    <span class="k-time">{{ timeText }}</span>
                    <input
                      class="k-range"
                      type="range"
                      min="0"
                      max="100"
                      step="0.1"
                      :value="progressPercent"
                      :disabled="!isOnSeat"
                      @change="handleSeek"
                    />
                    <span class="k-time">{{ durationText }}</span>
                  </div>
                </template>
              </div>

              <div class="k-barrage">
                <div class="k-barrage__head">弹幕</div>
                <div ref="barrageRef" class="k-barrage__feed">
                  <div
                    v-for="item in barrage"
                    :key="item.animationKey || item.id"
                    class="k-barrage__item"
                    :class="{ 'is-own': item.isOwn }"
                  >
                    <span class="k-barrage__who">{{ item.sender?.nickname || item.username || '观众' }}</span>
                    <span class="k-barrage__text">{{ item.text }}</span>
                  </div>
                  <div v-if="!barrage.length" class="k-hint">还没有弹幕，说点什么</div>
                </div>
                <div class="k-barrage__input-row">
                  <input
                    v-model="barrageText"
                    class="k-barrage__input"
                    maxlength="100"
                    placeholder="发条弹幕…"
                    @keyup.enter="sendBarrage"
                  />
                  <button class="k-small" :disabled="!barrageText.trim()" @click="sendBarrage">发送</button>
                </div>
              </div>

              <div v-if="errorMessage" class="k-error" role="alert">
                <span>{{ errorMessage }}</span>
                <button type="button" class="k-error__close" aria-label="关闭提示" @click="karaoke.clearError()">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </section>

            <aside class="k-side">
              <div ref="songMenuRef" class="k-panel k-song-menu">
                <div class="k-panel__head">
                  点歌菜单
                  <span v-if="userStore.isAdmin" class="k-head-actions">
                    <button class="k-link" @click="showOnline = true">在线曲库</button>
                    <button class="k-link" @click="showUpload = true">上传歌曲</button>
                  </span>
                </div>
                <input
                  v-model="songKeyword"
                  class="k-search"
                  type="text"
                  placeholder="搜索歌名 / 歌手"
                  @input="handleSongSearch"
                />
                <div class="k-song-list">
                  <div v-if="songLoading" class="k-hint">加载中…</div>
                  <div v-else-if="!songList.length" class="k-hint">曲库为空，管理员可点右上角上传</div>
                  <div v-for="item in songList" :key="item.id" class="k-song-item">
                    <div class="k-song-item__main">
                      <div class="k-song-item__title">{{ item.title }}</div>
                      <div class="k-song-item__artist">{{ item.artist || '未知歌手' }}</div>
                    </div>
                    <button class="k-small" :disabled="!isOnSeat" @click="handlePickSong(item.id)">
                      {{ phase === 'idle' && !song ? '点歌' : '排队' }}
                    </button>
                  </div>
                </div>
              </div>

              <div class="k-panel">
                <div class="k-panel__head">
                  已点队列
                  <span>{{ queue.length }}</span>
                </div>
                <div v-if="!queue.length" class="k-hint">队列为空</div>
                <div v-for="(item, index) in queue" :key="item.id" class="k-queue">
                  <span class="k-queue__index">{{ index + 1 }}</span>
                  <span class="k-queue__title">{{ item.title }}</span>
                  <span class="k-queue__artist">{{ item.artist }}</span>
                </div>
                <button v-if="queue.length" class="k-small k-small--block" :disabled="!canPickSong" @click="karaoke.nextSong()">
                  唱下一首
                </button>
              </div>

              <div class="k-panel">
                <div class="k-panel__head">
                  本曲评分
                  <span>节奏 / 参与</span>
                </div>
                <div class="k-score-row">
                  <span>我</span>
                  <b>{{ myScore }}</b>
                </div>
                <div v-if="peerUserId" class="k-score-row">
                  <span>{{ peerNickname || '对方' }}</span>
                  <b>{{ peerScore ?? '—' }}</b>
                </div>
                <div class="k-hint">按歌词时间轴统计人声参与度，不伪造音准分</div>
              </div>

              <div class="k-panel">
                <div class="k-panel__head">
                  在线成员
                  <span>{{ audienceCount }}</span>
                </div>
                <div class="k-members">
                  <div v-for="u in onlineUsers" :key="u.user_id" class="k-member">
                    <span class="k-member__avatar">
                      <img v-if="u.avatar" :src="u.avatar" :alt="u.nick_name" />
                      <span v-else>{{ initial(u.nick_name) }}</span>
                    </span>
                    <span class="k-member__name">{{ u.nick_name }}</span>
                    <span class="k-member__tag" :class="{ 'is-mic': isSeated(u.user_id) }">
                      {{ isSeated(u.user_id) ? '麦上' : '观众' }}
                    </span>
                  </div>
                  <div v-if="!onlineUsers.length" class="k-hint">等待其他成员进入…</div>
                </div>
              </div>
            </aside>
          </main>

          <footer class="k-controls">
            <button class="k-pill k-pill--back" @click="emit('close')">返回聊天</button>
            <button class="k-pill" @click="karaoke.showMicDiagnostic()">诊断</button>
            <div class="k-mic-control">
              <button
                class="k-round"
                :class="{ 'is-on': isOnSeat && !muted, 'is-off': isOnSeat && muted }"
                :disabled="!isOnSeat"
                :title="muted ? '开麦' : '闭麦'"
                @click="handleMic"
              >
                <svg v-if="!muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
                  <path d="M19 10v2a7 7 0 01-14 0v-2M12 19v4M8 23h8" stroke-linecap="round" />
                </svg>
                <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
                  <path d="M19 10v2a7 7 0 01-14 0v-2M12 19v4M8 23h8" stroke-linecap="round" />
                  <path d="M3 3l18 18" stroke-linecap="round" />
                </svg>
              </button>
              <span class="k-mic-control__label">{{ isOnSeat ? (muted ? '闭麦' : '麦开') : '未上麦' }}</span>
            </div>

            <div class="k-control">
              <span>伴奏</span>
              <input
                class="k-range k-range--short"
                type="range"
                min="0"
                max="1.5"
                step="0.05"
                :value="accompVolume"
                @input="setAccompVolume"
              />
            </div>

            <div class="k-control">
              <button class="k-chip" :class="{ 'is-on': monitorOn }" @click="karaoke.toggleMonitor()">
                耳返{{ monitorOn ? '开' : '关' }}
              </button>
              <input
                class="k-range k-range--short"
                type="range"
                min="0"
                max="1.5"
                step="0.05"
                :value="monitorVolume"
                :disabled="!monitorOn"
                @input="setMonitorVolume"
              />
            </div>

            <div class="k-reverb">
              <button
                v-for="opt in reverbOptions"
                :key="opt.value"
                class="k-chip"
                :class="{ 'is-on': reverb === opt.value }"
                @click="karaoke.setReverb(opt.value)"
              >
                {{ opt.label }}
              </button>
            </div>

            <div v-if="peerUserId" class="k-control">
              <span>对方</span>
              <input
                class="k-range k-range--short"
                type="range"
                min="0"
                max="2"
                step="0.05"
                :value="remoteVolume"
                @input="setRemoteVolume"
              />
            </div>

            <div class="k-flex" />

            <button v-if="isOnSeat" class="k-pill is-danger" @click="handleLeaveSeat">下麦</button>
            <button
              v-if="phase === 'singing' || phase === 'paused'"
              class="k-pill"
              @click="handlePause"
            >
              {{ phase === 'singing' ? '暂停' : '继续' }}
            </button>
            <button class="k-pill" :disabled="!canPickSong" @click="focusSongMenu">点歌</button>
            <button class="k-round is-danger" :disabled="!isOnSeat || phase === 'idle'" title="结束本曲" @click="handleEndSong">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </button>
          </footer>

          <div v-if="audioBlocked" class="k-blocked">
            <span>音频被系统暂停</span>
            <button class="k-small" @click="karaoke.resumeAudio()">点击继续</button>
          </div>
        </div>

        <SongUpload v-model:visible="showUpload" @created="handleUploadCreated" />
        <OnlineSongImport v-model:visible="showOnline" @imported="handleOnlineImported" />

        <div v-if="karaoke.micLogVisible" class="k-diag">
          <div class="k-diag__mask" @click="karaoke.hideMicDiagnostic()" />
          <div class="k-diag__panel">
            <header class="k-diag__header">
              <strong>麦克风诊断</strong>
              <button class="k-icon" aria-label="关闭" @click="karaoke.hideMicDiagnostic()">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M18 6L6 18M6 6l12 12" stroke-linecap="round" />
                </svg>
              </button>
            </header>
            <pre class="k-diag__log">{{ karaoke.micLog }}</pre>
            <footer class="k-diag__footer">
              <button class="k-small" @click="karaoke.copyMicLog()">复制日志</button>
              <button class="k-small" @click="karaoke.hideMicDiagnostic()">关闭</button>
            </footer>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped lang="scss">
@import '@/styles/variables.scss';

.k-room {
  --k-page: #{$bg-color-page};
  --k-card: #{$bg-color-elevated};
  --k-border: #{$border-base};
  --k-border-light: #{$border-light};
  --k-text: #{$text-primary};
  --k-text-2: #{$text-secondary};
  --k-text-3: #{$text-tertiary};
  --k-shadow: #{$box-shadow-xl};

  position: fixed;
  inset: 0;
  z-index: $z-index-modal;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(15, 23, 42, 0.55);
  backdrop-filter: blur(6px);
  color: var(--k-text);
}

.dark-mode .k-room {
  --k-page: #{$bg-color-dark};
  --k-card: #{$bg-color-elevated-dark};
  --k-border: #{$border-base-dark};
  --k-border-light: #{$border-base-dark};
  --k-text: #{$text-primary-dark};
  --k-text-2: #{$text-secondary-dark};
  --k-text-3: #{$text-tertiary-dark};
  --k-shadow: #{$box-shadow-lg-dark};
}

.k-room.v2-root {
  --k-page: var(--v2-bg-canvas);
  --k-card: var(--v2-bg-elevated);
  --k-border: var(--v2-line-strong);
  --k-border-light: var(--v2-line);
  --k-text: var(--v2-ink-1);
  --k-text-2: var(--v2-ink-2);
  --k-text-3: var(--v2-ink-3);
  --k-shadow: var(--v2-shadow-popover);
  background: rgba(28, 24, 20, 0.46);
  backdrop-filter: blur(12px);
}

.k-room__panel {
  position: relative;
  width: min(1120px, calc(100vw - 48px));
  height: min(760px, calc(100vh - 48px));
  display: flex;
  flex-direction: column;
  background: var(--k-card);
  border: 1px solid var(--k-border);
  border-radius: $border-radius-xl;
  box-shadow: var(--k-shadow);
  overflow: hidden;
}

.k-top {
  display: flex;
  align-items: center;
  gap: $spacing-md;
  padding: $spacing-md $spacing-lg;
  padding-top: calc(#{$spacing-md} + env(safe-area-inset-top, 0px));
  border-bottom: 1px solid var(--k-border-light);
  flex-shrink: 0;
}

.k-back {
  height: 34px;
  padding: 0 $spacing-sm 0 6px;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  border: 1px solid var(--k-border);
  border-radius: $border-radius-round;
  background: transparent;
  color: var(--k-text-2);
  font-size: $font-size-xs;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color $transition-fast, color $transition-fast, border-color $transition-fast;

  svg {
    width: 16px;
    height: 16px;
  }

  &:hover {
    background: var(--k-page);
    color: var(--k-text);
  }
}

.k-iframe-tip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: $spacing-sm;
  padding: 8px $spacing-lg;
  background: rgba($warning-color, 0.1);
  border-bottom: 1px solid rgba($warning-color, 0.2);
  color: $warning-color;
  font-size: $font-size-xs;
  flex-shrink: 0;
}

.k-icon {
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  border: 1px solid var(--k-border);
  border-radius: $border-radius-round;
  background: transparent;
  color: var(--k-text-2);
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color $transition-fast, color $transition-fast, border-color $transition-fast;

  svg {
    width: 17px;
    height: 17px;
  }

  &:hover {
    background: var(--k-page);
    color: var(--k-text);
  }
}

.k-title {
  display: flex;
  align-items: center;
  gap: $spacing-sm;
  min-width: 0;

  strong {
    font-family: $font-family-heading;
    font-size: $font-size-lg;
    font-weight: $font-weight-semibold;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}

.k-badge {
  padding: 2px 7px;
  border-radius: $border-radius-sm;
  background: rgba($primary-color, 0.1);
  color: $primary-color;
  font-size: $font-size-xs;
  font-weight: $font-weight-semibold;
  flex-shrink: 0;
}

.k-online {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: $font-size-xs;
  color: var(--k-text-3);
  font-variant-numeric: tabular-nums;
}

.k-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: $success-color;
}

.k-sync {
  padding: 3px 8px;
  border-radius: $border-radius-round;
  background: var(--k-page);
  color: var(--k-text-3);
  font-size: $font-size-xs;
  white-space: nowrap;

  &.is-good { color: $success-color; background: rgba($success-color, 0.1); }
  &.is-fair { color: $warning-color; background: rgba($warning-color, 0.1); }
  &.is-poor { color: $danger-color; background: rgba($danger-color, 0.1); }
}

.k-main {
  flex: 1;
  min-height: 0;
  display: flex;
}

.k-stage {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: $spacing-md;
  padding: $spacing-lg;
  overflow-y: auto;
}

.k-song {
  display: flex;
  align-items: center;
  gap: $spacing-md;
  flex-shrink: 0;
}

.k-song__cover {
  width: 48px;
  height: 48px;
  border-radius: $border-radius-base;
  background: rgba($primary-color, 0.1);
  color: $primary-color;
  display: grid;
  place-items: center;
  overflow: hidden;
  flex-shrink: 0;

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  svg {
    width: 20px;
    height: 20px;
  }
}

.k-song__info {
  min-width: 0;
  flex: 1;
}

.k-song__title {
  font-size: $font-size-lg;
  font-weight: $font-weight-semibold;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.k-song__artist {
  margin-top: 2px;
  font-size: $font-size-xs;
  color: var(--k-text-3);
}

.k-state-chip {
  flex-shrink: 0;
  padding: 3px 9px;
  border-radius: $border-radius-round;
  background: rgba($primary-color, 0.1);
  color: $primary-color;
  font-size: $font-size-xs;
  font-weight: $font-weight-medium;
}

.k-peer-chip {
  flex-shrink: 0;
  padding: 3px 9px;
  border-radius: $border-radius-round;
  background: var(--k-page);
  color: var(--k-text-3);
  font-size: $font-size-xs;
}

.k-seats {
  display: flex;
  align-items: flex-start;
  justify-content: center;
  gap: 56px;
  padding: 4px 0;
  flex-shrink: 0;
}

.k-seat {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  width: 168px;
  text-align: center;

  &.is-mine .k-avatar {
    box-shadow: 0 0 0 3px var(--k-card), 0 0 0 4px $primary-color;
  }
}

.k-seat__score {
  position: absolute;
  top: -2px;
  right: 18px;
  z-index: 1;
  padding: 2px 7px;
  border-radius: $border-radius-round;
  background: rgba($success-color, 0.12);
  color: $success-color;
  font-size: $font-size-xs;
  font-weight: $font-weight-semibold;
  font-variant-numeric: tabular-nums;
}

.k-avatar {
  position: relative;
  width: 84px;
  height: 84px;
  border-radius: $border-radius-round;
  background: $primary-color;
  color: #fff;
  display: grid;
  place-items: center;
  font-size: 28px;
  font-weight: $font-weight-semibold;
  overflow: visible;
  box-shadow: 0 0 0 3px var(--k-card), 0 0 0 4px var(--k-border);

  img {
    width: 100%;
    height: 100%;
    border-radius: inherit;
    object-fit: cover;
  }

  &.is-empty {
    background: transparent;
    border: 1px dashed var(--k-border);
    color: var(--k-text-3);
    font-size: $font-size-2xl;
    font-weight: $font-weight-normal;
    box-shadow: none;
  }
}

.k-mic {
  position: absolute;
  right: -2px;
  bottom: -2px;
  width: 24px;
  height: 24px;
  border-radius: $border-radius-round;
  background: $success-color;
  color: #fff;
  display: grid;
  place-items: center;
  border: 2px solid var(--k-page);

  svg {
    width: 12px;
    height: 12px;
  }

  &.is-off {
    background: var(--k-text-3);
  }
}

.k-seat__name {
  font-size: $font-size-sm;
  font-weight: $font-weight-semibold;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;

  em {
    margin-left: 4px;
    padding: 1px 5px;
    border-radius: $border-radius-sm;
    background: rgba($primary-color, 0.1);
    color: $primary-color;
    font-size: 10px;
    font-style: normal;
  }
}

.k-seat__state {
  font-size: $font-size-xs;
  color: var(--k-text-3);
}

.k-seat__actions {
  display: flex;
  gap: $spacing-xs;
  margin-top: 2px;
}

.k-level {
  width: 72px;
  height: 3px;
  border-radius: $border-radius-round;
  background: var(--k-border);
  overflow: hidden;

  span {
    display: block;
    height: 100%;
    background: $success-color;
    border-radius: inherit;
    transition: width $transition-fast;
  }
}

.k-small {
  height: 26px;
  padding: 0 $spacing-sm;
  border-radius: $border-radius-sm;
  border: 1px solid var(--k-border);
  background: transparent;
  color: var(--k-text-2);
  font-size: $font-size-xs;
  cursor: pointer;
  transition: background-color $transition-fast, color $transition-fast, border-color $transition-fast;

  &:hover:not(:disabled) {
    background: var(--k-card);
    color: var(--k-text);
  }

  &.is-danger {
    color: $danger-color;
    border-color: transparent;
    background: rgba($danger-color, 0.08);
  }

  &.k-small--block {
    width: 100%;
    margin-top: $spacing-sm;
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.k-take {
  height: 28px;
  padding: 0 $spacing-md;
  border: none;
  border-radius: $border-radius-sm;
  background: $primary-color;
  color: #fff;
  font-size: $font-size-xs;
  font-weight: $font-weight-medium;
  cursor: pointer;

  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
}

.k-stage__body {
  position: relative;
  flex: 1;
  min-height: 170px;
  display: flex;
  flex-direction: column;
  justify-content: center;
}

.k-barrage {
  flex-shrink: 0;
  height: 150px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  border: 1px solid var(--k-border);
  border-radius: $border-radius-base;
  background: var(--k-page);
}

.k-barrage__head {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--k-text-3);
}

.k-barrage__feed {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.k-barrage__item {
  font-size: 12px;
  color: var(--k-text-2);
  line-height: 1.4;
  word-break: break-word;
}

.k-barrage__who {
  margin-right: 6px;
  color: $primary-color;
  font-weight: $font-weight-medium;
}

.k-barrage__item.is-own .k-barrage__who {
  color: $success-color;
}

.k-barrage__input-row {
  display: flex;
  gap: 6px;
  flex-shrink: 0;
}

.k-barrage__input {
  flex: 1;
  min-width: 0;
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--k-border);
  border-radius: $border-radius-sm;
  background: var(--k-card);
  color: var(--k-text);
  font-size: 12px;
  outline: none;

  &:focus {
    border-color: $primary-color;
  }
}

.k-lyrics {
  flex: 1;
  min-height: 150px;
  display: flex;
  flex-direction: column;
  justify-content: center;
}

.k-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: $spacing-sm;
  text-align: center;
  padding: $spacing-xl 0;
}

.k-empty__title {
  font-family: $font-family-heading;
  font-size: $font-size-xl;
  font-weight: $font-weight-semibold;
}

.k-empty__desc {
  font-size: $font-size-sm;
  color: var(--k-text-3);
}

.k-primary {
  height: 36px;
  padding: 0 $spacing-lg;
  border: none;
  border-radius: $border-radius-base;
  background: $primary-color;
  color: #fff;
  font-size: $font-size-sm;
  font-weight: $font-weight-medium;
  cursor: pointer;

  &:hover:not(:disabled) {
    background: $primary-hover;
  }

  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
}

.k-countdown {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-family: $font-family-heading;
  font-size: 64px;
  font-weight: $font-weight-bold;
  color: $primary-color;
  background: var(--k-card);
  opacity: 0.92;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}

.k-progress {
  display: flex;
  align-items: center;
  gap: $spacing-sm;
  flex-shrink: 0;
}

.k-time {
  font-size: $font-size-xs;
  color: var(--k-text-3);
  font-variant-numeric: tabular-nums;
  min-width: 40px;
  text-align: center;
}

.k-range {
  flex: 1;
  accent-color: $primary-color;
  height: 4px;
  cursor: pointer;

  &--short {
    width: 64px;
    flex: none;
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }
}

.k-hint {
  font-size: $font-size-xs;
  color: var(--k-text-3);
  text-align: center;
  line-height: 1.5;
}

.k-error {
  flex-shrink: 0;
  padding: $spacing-sm $spacing-md;
  padding-right: 7px;
  border-radius: $border-radius-base;
  background: rgba($danger-color, 0.08);
  color: $danger-color;
  font-size: $font-size-xs;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  text-align: left;
}

.k-error__close {
  width: 26px;
  height: 26px;
  padding: 6px;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: inherit;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  cursor: pointer;
  transition: background-color $transition-fast;

  svg {
    width: 14px;
    height: 14px;
  }

  &:hover {
    background: rgba($danger-color, 0.12);
  }

  &:focus-visible {
    outline: 2px solid $danger-color;
    outline-offset: 1px;
  }
}

.k-side {
  width: 272px;
  flex-shrink: 0;
  border-left: 1px solid var(--k-border-light);
  background: var(--k-page);
  padding: $spacing-md;
  display: flex;
  flex-direction: column;
  gap: $spacing-sm;
  overflow-y: auto;
}

.k-panel {
  background: var(--k-card);
  border: 1px solid var(--k-border);
  border-radius: $border-radius-base;
  padding: $spacing-sm $spacing-md;
}

.k-panel__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: $font-size-xs;
  font-weight: $font-weight-semibold;
  color: var(--k-text-2);
  margin-bottom: $spacing-sm;

  span {
    font-size: $font-size-xs;
    color: var(--k-text-3);
    font-weight: $font-weight-normal;
  }
}

.k-link {
  border: none;
  background: transparent;
  color: $primary-color;
  font-size: $font-size-xs;
  cursor: pointer;
  padding: 0;

  &:disabled {
    color: var(--k-text-3);
    cursor: not-allowed;
  }
}

.k-head-actions {
  display: flex;
  align-items: center;
  gap: $spacing-sm;
}

.k-song-menu {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.k-search {
  width: 100%;
  height: 30px;
  padding: 0 10px;
  border: 1px solid var(--k-border);
  border-radius: $border-radius-sm;
  background: var(--k-page);
  color: var(--k-text);
  font-size: 12px;
  outline: none;

  &:focus {
    border-color: $primary-color;
  }
}

.k-song-list {
  max-height: 230px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}

.k-song-item {
  display: flex;
  align-items: center;
  gap: $spacing-sm;
  padding: 6px 0;
  border-bottom: 1px solid var(--k-border-light);

  &:last-child {
    border-bottom: none;
  }
}

.k-song-item__main {
  flex: 1;
  min-width: 0;
}

.k-song-item__title {
  font-size: $font-size-xs;
  color: var(--k-text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.k-song-item__artist {
  margin-top: 1px;
  font-size: 10px;
  color: var(--k-text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.k-members {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 150px;
  overflow-y: auto;
}

.k-member {
  display: flex;
  align-items: center;
  gap: $spacing-sm;
  font-size: $font-size-xs;
  color: var(--k-text-2);
}

.k-member__avatar {
  width: 24px;
  height: 24px;
  border-radius: $border-radius-round;
  background: var(--k-page);
  color: var(--k-text-2);
  display: grid;
  place-items: center;
  font-size: 10px;
  font-weight: $font-weight-semibold;
  flex-shrink: 0;
  overflow: hidden;

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
}

.k-member__name {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.k-member__tag {
  font-size: 10px;
  color: var(--k-text-3);

  &.is-mic {
    color: $primary-color;
  }
}

.k-queue {
  display: flex;
  align-items: center;
  gap: $spacing-sm;
  padding: 6px 0;
  border-bottom: 1px solid var(--k-border-light);
  font-size: $font-size-xs;
  color: var(--k-text-2);

  &:last-of-type {
    border-bottom: none;
  }
}

.k-queue__index {
  width: 18px;
  height: 18px;
  border-radius: $border-radius-sm;
  background: var(--k-page);
  color: var(--k-text-3);
  display: grid;
  place-items: center;
  font-size: 10px;
  flex-shrink: 0;
}

.k-queue__title {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.k-queue__artist {
  color: var(--k-text-3);
  max-width: 72px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.k-score-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 0;
  font-size: $font-size-xs;
  color: var(--k-text-2);

  b {
    font-size: $font-size-lg;
    color: $primary-color;
    font-variant-numeric: tabular-nums;
  }
}

.k-controls {
  display: flex;
  align-items: center;
  gap: $spacing-md;
  padding: $spacing-md $spacing-lg;
  padding-bottom: calc(#{$spacing-md} + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--k-border-light);
  flex-shrink: 0;
  overflow-x: auto;
}

.k-mic-control {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.k-mic-control__label {
  font-size: 10px;
  color: var(--k-text-3);
  white-space: nowrap;
}

.k-round {
  width: 48px;
  height: 48px;
  border-radius: $border-radius-round;
  border: 1px solid var(--k-border);
  background: var(--k-page);
  color: var(--k-text-2);
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color $transition-fast, color $transition-fast, border-color $transition-fast;

  svg {
    width: 20px;
    height: 20px;
  }

  &.is-on {
    background: $primary-color;
    border-color: $primary-color;
    color: #fff;
  }

  &.is-off {
    background: var(--k-page);
    color: var(--k-text-3);
  }

  &.is-danger {
    color: $danger-color;
    background: rgba($danger-color, 0.08);
    border-color: transparent;
  }

  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
}

.k-control {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: $font-size-xs;
  color: var(--k-text-3);
  flex-shrink: 0;
}

.k-reverb {
  display: flex;
  gap: 4px;
  flex-shrink: 0;
}

.k-chip {
  height: 26px;
  padding: 0 $spacing-sm;
  border-radius: $border-radius-round;
  border: 1px solid var(--k-border);
  background: transparent;
  color: var(--k-text-3);
  font-size: $font-size-xs;
  cursor: pointer;
  white-space: nowrap;

  &.is-on {
    background: rgba($primary-color, 0.1);
    border-color: transparent;
    color: $primary-color;
    font-weight: $font-weight-medium;
  }
}

.k-flex {
  flex: 1;
}

.k-pill {
  height: 32px;
  padding: 0 $spacing-md;
  border-radius: $border-radius-sm;
  border: 1px solid var(--k-border);
  background: transparent;
  color: var(--k-text-2);
  font-size: $font-size-xs;
  cursor: pointer;
  flex-shrink: 0;

  &.is-danger {
    color: $danger-color;
    background: rgba($danger-color, 0.08);
    border-color: transparent;
  }

  &.k-pill--back {
    color: $primary-color;
    border-color: transparent;
    background: rgba($primary-color, 0.08);
  }

  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
}

.k-blocked {
  position: absolute;
  top: 76px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 10;
  display: flex;
  align-items: center;
  gap: $spacing-sm;
  padding: 8px 12px;
  border: 1px solid var(--k-border);
  border-radius: $border-radius-round;
  background: var(--k-card);
  box-shadow: $box-shadow-base;
  color: var(--k-text-2);
  font-size: $font-size-xs;
}

.k-room-fade-enter-active,
.k-room-fade-leave-active {
  transition: opacity $transition-base;
}

.k-diag {
  position: fixed;
  inset: 0;
  z-index: $z-index-popover;
  display: flex;
  align-items: center;
  justify-content: center;
}

.k-diag__mask {
  position: absolute;
  inset: 0;
  background: rgba(15, 23, 42, 0.55);
  backdrop-filter: blur(4px);
}

.k-diag__panel {
  position: relative;
  width: min(600px, calc(100vw - 32px));
  max-height: 82vh;
  display: flex;
  flex-direction: column;
  background: var(--k-card);
  border: 1px solid var(--k-border);
  border-radius: $border-radius-xl;
  box-shadow: $box-shadow-xl;
  overflow: hidden;
}

.k-diag__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: $spacing-md $spacing-lg;
  border-bottom: 1px solid var(--k-border-light);
  color: var(--k-text);
}

.k-diag__log {
  margin: 0;
  padding: $spacing-md;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-all;
  background: var(--k-page);
  color: var(--k-text-2);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.6;
}

.k-diag__footer {
  display: flex;
  justify-content: flex-end;
  gap: $spacing-sm;
  padding: $spacing-sm $spacing-md;
  border-top: 1px solid var(--k-border-light);
}

.k-room-fade-enter-from,
.k-room-fade-leave-to {
  opacity: 0;
}

@media (max-width: 860px) {
  .k-room__panel {
    width: calc(100vw - 24px);
    height: calc(100vh - 24px);
    height: calc(100dvh - 24px);
  }

  .k-main {
    flex-direction: column;
    overflow-y: auto;
  }

  .k-stage {
    overflow: visible;
  }

  .k-side {
    width: 100%;
    border-left: none;
    border-top: 1px solid var(--k-border-light);
    flex-direction: row;
    flex-wrap: wrap;

    .k-panel {
      flex: 1 1 220px;
    }
  }

  .k-reverb {
    display: none;
  }
}

@media (max-width: 480px) {
  .k-room {
    align-items: stretch;
    justify-content: flex-start;
    height: 100dvh;
  }

  .k-room__panel {
    width: 100vw;
    height: 100vh;
    height: 100dvh;
    max-height: 100dvh;
    border-radius: 0;
    box-sizing: border-box;
  }

  .k-top {
    padding: $spacing-sm $spacing-md;
    padding-top: calc(#{$spacing-sm} + env(safe-area-inset-top, 0px));
  }

  .k-sync {
    display: none;
  }

  .k-stage {
    padding: $spacing-md;
  }

  .k-seats {
    gap: 24px;
  }

  .k-seat {
    width: 132px;
  }

  .k-avatar {
    width: 64px;
    height: 64px;
    font-size: $font-size-xl;
  }

  .k-barrage {
    height: 120px;
  }

  .k-controls {
    padding: $spacing-sm $spacing-md;
    padding-bottom: calc(#{$spacing-sm} + env(safe-area-inset-bottom, 0px));
    gap: $spacing-sm;
  }

  .k-round {
    width: 42px;
    height: 42px;
  }

  .k-control span {
    display: none;
  }
}
</style>
