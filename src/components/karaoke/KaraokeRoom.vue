<script setup lang="ts">
import { computed, ref, nextTick, watch, onUnmounted } from 'vue'
import { storeToRefs } from 'pinia'
import { v2Toast as message } from '@/v2/composables/useV2Feedback'
import { useKaraokeStore } from '@/store/karaoke'
import { useWebSocketStore } from '@/store/websocket'
import { useUserStore } from '@/store/user'
import { useChatStore } from '@/store/chat'
import { sendTextMessage } from '@/apis/message'
import { findLineIndex, lineCharProgress } from '@/audio/lrc'
import KaraokeLyrics from './KaraokeLyrics.vue'
import type { ReverbPreset } from '@/audio/reverbIR'
import { useV2Accent } from '@/v2/composables/useV2Accent'

interface Props {
  roomName?: string
  showBack?: boolean
}

const props = withDefaults(defineProps<Props>(), { showBack: false })
const emit = defineEmits<{
  back: []
}>()

const karaoke = useKaraokeStore()
const { accent } = useV2Accent()
const mixerOpen = ref(false)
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
  linkReady,
  backingOffsetMs,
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
  roomSilent,
  monitorTone,
  invitation,
  audienceStatus,
  remoteVolume,
  syncQuality,
  audioBlocked,
  remoteLevel,
  scoreTotal,
  scores,
  queue,
  takeSeatLoading,
  errorMessage,
  songList,
  songLoading,
  songLoadingMore,
  songHasMore,
  songManageUrl,
} = storeToRefs(karaoke)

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

watch(isOnSeat, seated => { if (!seated) mixerOpen.value = false })
watch(mixerOpen, open => { if (!open) karaoke.confirmHeadphones = false })

onUnmounted(() => {
  if (songSearchTimer) clearTimeout(songSearchTimer)
})

watch(() => karaoke.roomId, (roomId) => {
  if (!roomId) return
  songKeyword.value = ''
  void karaoke.loadSongs('')
}, { immediate: true })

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

const invitees = computed(() => onlineUsers.value.filter(u => Number(u.user_id) !== myId.value && !isSeated(u.user_id)))
const invited = computed(() => invitation.value?.to === myId.value)
const performanceMode = computed(() => seats.value.filter(s => s.user_id).length === 2 ? '合唱' : '独唱')
const canTakeSeat = computed(
  () => linkReady.value && !isOnSeat.value && !takeSeatLoading.value && !isSeated(myId.value) && ((!song.value && !invitation.value) || invited.value)
)
const canPickSong = computed(
  () => isOnSeat.value && phase.value === 'idle' && !loadingSong.value
)

const durationMs = computed(() => song.value?.duration_ms || 0)
const previewMs = ref<number | null>(null)
const canSeek = computed(() => isOnSeat.value && durationMs.value > 0
  && ['singing', 'paused', 'countdown'].includes(phase.value))
const shownMs = computed(() => previewMs.value ?? positionMs.value)
const lyricOffset = computed(() => Number(song.value?.lyrics_offset_ms || 0))
const shownLine = computed(() => previewMs.value === null ? currentLineIndex.value
  : findLineIndex(lines.value, shownMs.value - lyricOffset.value))
const shownProgress = computed(() => {
  if (previewMs.value === null) return currentProgress.value
  const line = lines.value[shownLine.value]
  return line ? lineCharProgress(line, shownMs.value - lyricOffset.value) : 0
})
watch([song, canSeek], () => { previewMs.value = null })
const timeText = computed(() => formatMs(shownMs.value))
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
    default: return linkReady.value ? '已连接' : '连接中'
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
  if (phase.value === 'loading') return loadingSong.value ? '伴奏准备中' : '等待就绪'
  if (phase.value === 'countdown') return '准备开始'
  if (karaoke.waitingForSinger && phase.value === 'singing') return '等待歌手起播'
  if (phase.value === 'singing') return performanceMode.value + '中'
  if (phase.value === 'paused') return '已暂停'
  return seats.value.some(s => s.user_id) ? '自由说话' : '待点歌'
})

function levelPercent(id: number) {
  const level = isOnSeat.value ? remoteLevel.value : karaoke.singerLevels[id] || 0
  return Math.min(100, Math.round(level * 600))
}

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
  if (!isOnSeat.value) return phase.value === 'singing' ? '演唱中' : '麦开'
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

function previewSeek(e: Event) {
  if (canSeek.value) previewMs.value = (e.target as HTMLInputElement).valueAsNumber
}

function handleSeek(e: Event) {
  if (canSeek.value) karaoke.seek((e.target as HTMLInputElement).valueAsNumber)
  previewMs.value = null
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
      <div v-if="roomOpen" class="k-room v2-root" :data-v2-accent="accent">
        <div class="k-room__panel">
          <header class="k-top">
            <button v-if="props.showBack" class="k-back" aria-label="返回房间列表" @click="emit('back')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M15 18l-6-6 6-6" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
                <span>房间列表</span>
            </button>

            <div class="k-title">
              <span class="k-badge">K 歌房</span>
              <strong>{{ roomName || 'K歌房' }}</strong>
              <span class="k-room-id">#{{ karaoke.roomId }}</span>
            </div>

            <div class="k-online">
              <span class="k-dot" />
              {{ audienceCount }} 人在线
            </div>

            <div class="k-sync" :class="syncClass">{{ syncLabel }}</div>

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
                <button v-if="audienceStatus === 'failed'" class="k-small" @click="karaoke.retryPeer()">重连人声</button>
                <button v-else-if="peerState === 'failed'" class="k-small" @click="karaoke.retryPeer()">重新连麦</button>
                <div v-else-if="peerSeat?.user_id && isOnSeat" class="k-peer-chip">{{ peerStatus }}</div>
              </div>

              <div v-if="invited && invitation" class="k-invite">
                <span>{{ peerNickname }} 邀请你合唱</span>
                <button class="k-small" :disabled="!canTakeSeat" @click="handleTakeSeat(invitation.seat)">接受并上麦</button>
                <button class="k-link" @click="karaoke.declineInvitation()">婉拒</button>
              </div>
              <div v-else-if="isOnSeat && !peerSeat && (invitation || invitees.length)" class="k-invite">
                <template v-if="invitation">
                  <span>等待对方接受合唱邀请</span>
                  <button class="k-link" @click="karaoke.declineInvitation()">取消邀请</button>
                </template>
                <template v-else>
                  <span>邀请合唱</span>
                  <button v-for="u in invitees" :key="u.user_id" class="k-chip" @click="karaoke.inviteSinger(Number(u.user_id))">{{ u.nick_name }}</button>
                </template>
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
                      <em>{{ seat.seat === 1 ? '一麦' : '二麦' }}{{ Number(seat.user_id) === myId ? ' · 我' : '' }}</em>
                    </div>
                    <div class="k-seat__state">{{ seatStateText(seat) }}</div>
                    <div v-if="Number(seat.user_id) === myId && isOnSeat" class="k-seat__actions">
                      <button class="k-small" @click="handleMic">{{ seat.muted ? '开麦' : '闭麦' }}</button>
                      <button class="k-small is-danger" @click="handleLeaveSeat">下麦</button>
                    </div>
                    <div v-else class="k-level" :title="`对方音量 ${levelPercent(Number(seat.user_id))}%`">
                      <span :style="{ width: `${seat.muted ? 0 : levelPercent(Number(seat.user_id))}%` }" />
                    </div>
                  </template>
                  <template v-else>
                    <div class="k-avatar is-empty">+</div>
                    <div class="k-seat__name">空麦位</div>
                    <div class="k-seat__state">{{ song || invitation ? '受邀后可加入合唱' : '上麦即可独唱或合唱' }}</div>
                    <button v-if="!song && !invitation" class="k-take" :disabled="!canTakeSeat" @click="handleTakeSeat(seat.seat)">
                      {{ takeSeatLoading ? '上麦中…' : '上麦' }}
                    </button>
                  </template>
                </div>
              </div>

              <div class="k-stage__body">
                <div v-if="!linkReady" class="k-hint">正在连接歌房…</div>
                <div v-else-if="loadingSong" class="k-hint">正在准备伴奏…</div>
                <div v-else-if="!song" class="k-empty">
                  <div class="k-empty__title">{{ isOnSeat ? '唱一首吧' : '独唱或合唱' }}</div>
                  <div class="k-empty__desc">{{ isOnSeat ? '已上麦，房内成员可以听你说话。点歌开始演唱。' : '进房即可旁听，上麦可以说话或点歌。' }}</div>
                  <button v-if="isOnSeat" class="k-primary" :disabled="!canPickSong" @click="focusSongMenu">点歌开始</button>
                </div>
                <template v-else>
                  <div class="k-lyrics">
                    <KaraokeLyrics v-if="lines.length"
                      :lines="lines"
                      :current-index="shownLine"
                      :progress="shownProgress"
                      :seekable="canSeek"
                      :preview="previewMs !== null"
                      @seek="karaoke.seek($event + lyricOffset)"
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
                      aria-label="歌曲进度"
                      :aria-valuetext="timeText"
                      :max="durationMs"
                      step="100"
                      :value="shownMs"
                      :disabled="!canSeek"
                      @input="previewSeek"
                      @pointercancel="previewMs = null"
                      @blur="previewMs = null"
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
                <button v-if="isOnSeat && song && !loadingSong" class="k-small" @click="karaoke.clearError(); karaoke.handleResync()">重新同步</button>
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
                    <a class="k-link" :href="songManageUrl" target="_blank" rel="noopener noreferrer">曲库管理</a>
                  </span>
                </div>
                <button class="k-chip k-intro" :class="{ 'is-on': karaoke.skipIntro }" role="switch"
                  :aria-checked="karaoke.skipIntro" aria-label="自动跳过前奏" @click="karaoke.toggleSkipIntro()">
                  {{ karaoke.skipIntro ? '自动跳过前奏 · 留 4 秒' : '从头播放 · 保留前奏' }}
                </button>
                <input
                  v-model="songKeyword"
                  class="k-search"
                  type="text"
                  placeholder="搜索歌名 / 歌手"
                  @input="handleSongSearch"
                />
                <div class="k-song-list">
                  <div v-if="songLoading" class="k-hint">加载中…</div>
                  <div v-else-if="!songList.length" class="k-hint">暂无可唱歌曲</div>
                  <div v-for="item in songList" :key="item.id" class="k-song-item">
                    <div class="k-song-item__main">
                      <div class="k-song-item__title">{{ item.title }}</div>
                      <div class="k-song-item__artist">{{ item.artist || '未知歌手' }}</div>
                    </div>
                    <button class="k-small" :disabled="!isOnSeat || !item.accompaniment_url" @click="handlePickSong(item.id)">
                      {{ !item.accompaniment_url ? '无伴奏' : (phase === 'idle' && !song ? '点歌' : '排队') }}
                    </button>
                  </div>
                  <button v-if="songHasMore" class="k-small k-small--block" :disabled="songLoadingMore" @click="karaoke.loadMoreSongs()">
                    {{ songLoadingMore ? '加载中…' : '加载更多' }}
                  </button>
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
                <div class="k-hint">根据演唱时长统计参与度</div>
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

            <button class="k-pill" :aria-pressed="roomSilent" :title="roomSilent ? '恢复本机声音' : '仅静音本机播放，不影响麦克风'" @click="karaoke.toggleRoomSound()">
              <svg width="15" height="15" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true">
                <path d="M11 4 5 9H2v6h3l6 5z"/>
                <path v-if="roomSilent" d="m16 9 6 6m0-6-6 6"/>
                <path v-else d="M15 9a5 5 0 0 1 0 6m3-10a9 9 0 0 1 0 14"/>
              </svg>
              {{ roomSilent ? '恢复声音' : '本机静音' }}
            </button>
            <button class="k-pill" :disabled="!isOnSeat && !peerSeat && !song" :aria-expanded="mixerOpen" @click="mixerOpen = !mixerOpen">
              <svg width="15" height="15" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none" aria-hidden="true">
                <path d="M4 4v5m0 6v5M12 4v10m0 5v1M20 4v1m0 6v9"/><circle cx="4" cy="12" r="2.5"/><circle cx="12" cy="16.5" r="2.5"/><circle cx="20" cy="8" r="2.5"/>
              </svg>
              调音
            </button>
            <div v-if="mixerOpen && (isOnSeat || peerSeat || song)" class="k-mixer-mask" @click.self="mixerOpen = false" @keydown.esc="mixerOpen = false">
              <section class="k-mixer" role="dialog" aria-modal="true" aria-label="合唱调音">
                <header><strong>合唱调音</strong><button class="k-link" @click="mixerOpen = false">完成</button></header>
                <div class="k-mixer__line">
                  <span>伴奏</span>
                  <input aria-label="伴奏音量" class="k-range" type="range" min="0" max="1.5" step="0.05" :value="accompVolume" @input="setAccompVolume" />
                  <output>{{ Math.round(accompVolume * 100) }}%</output>
                </div>
                <div class="k-mixer__line">
                  <span>{{ isOnSeat ? '对方人声' : '歌手人声' }}</span>
                  <input aria-label="对方人声音量" class="k-range" type="range" min="0" max="3" step="0.05" :value="remoteVolume" @input="setRemoteVolume" />
                  <output>{{ Math.round(remoteVolume * 100) }}%</output>
                </div>
                <div v-if="isOnSeat" class="k-mixer__line">
                  <button class="k-chip" role="switch" :disabled="muted || roomSilent || karaoke.speakerOutput" :aria-checked="monitorOn" :class="{ 'is-on': monitorOn }" @click="karaoke.toggleMonitor()">
                    耳返{{ monitorOn ? '开' : '关' }}
                  </button>
                  <input aria-label="耳返音量" class="k-range" type="range" min="0" max="1.5" step="0.05" :value="monitorVolume" :disabled="!monitorOn" @input="setMonitorVolume" />
                  <output>{{ Math.round(monitorVolume * 100) }}%</output>
                </div>
                <div v-if="isOnSeat" class="k-reverb">
                  <button v-for="tone in (['direct', 'warm', 'studio'] as const)" :key="tone" class="k-chip"
                    :class="{ 'is-on': monitorTone === tone }" :aria-pressed="monitorTone === tone" @click="karaoke.setMonitorTone(tone)">
                    {{ { direct: '直通耳返', warm: '温暖耳返', studio: '录音棚耳返' }[tone] }}
                  </button>
                </div>
                <div v-if="isOnSeat && karaoke.canSelectSession && karaoke.headphones" class="k-reverb">
                  <button class="k-chip" :class="{ 'is-on': !karaoke.compatibility }" :aria-pressed="!karaoke.compatibility"
                    @click="karaoke.setCompatibility(false)">系统录放</button>
                  <button class="k-chip" :class="{ 'is-on': karaoke.compatibility }" :aria-pressed="karaoke.compatibility"
                    @click="karaoke.setCompatibility(true)">耳机播放</button>
                </div>
                <div v-if="isOnSeat && karaoke.confirmHeadphones" class="k-invite">
                  <span>未识别到耳机。外放开启耳返会啸叫。</span>
                  <button class="k-small" @click="karaoke.enableWithHeadphones()">已戴耳机，开启耳返</button>
                  <button class="k-link" @click="karaoke.confirmHeadphones = false">取消</button>
                </div>
                <small v-else-if="isOnSeat">{{ muted ? '闭麦期间耳返暂停' : roomSilent ? '本机已静音，耳返暂停' : karaoke.headphones ? '耳机模式 · 耳返音色仅自己可听' : '外放保护 · 戴好耳机再开耳返' }}</small>
                <small v-else>{{ audienceStatus === 'connected' ? (song ? '正在旁听 · 人声自动对齐' : '正在旁听 · 麦克风未开启') : '正在连接麦位' }}</small>
                <div v-if="isOnSeat" class="k-mixer__section">
                  <span>演唱时的人声 · {{ reverb === 'off' ? '无混响' : '混响' }}</span>
                  <div class="k-reverb">
                    <button v-for="opt in reverbOptions" :key="opt.value" class="k-chip" :aria-pressed="reverb === opt.value" :class="{ 'is-on': reverb === opt.value }" @click="karaoke.setReverb(opt.value)">{{ opt.label }}</button>
                  </div>
                </div>
                <div class="k-mixer__section">
                  <header>
                    <span>本机伴奏微调</span>
                    <button class="k-link" @click="karaoke.setBackingOffset(0)">恢复自动</button>
                  </header>
                  <div class="k-mixer__line">
                    <span>延后</span>
                    <input aria-label="伴奏偏移" class="k-range" type="range" min="-2500" max="2500" step="10" :value="backingOffsetMs"
                      @change="karaoke.setBackingOffset(Number(($event.target as HTMLInputElement).value))" />
                    <span>提前</span>
                  </div>
                  <small>{{ backingOffsetMs ? `已${backingOffsetMs > 0 ? '提前' : '延后'} ${Math.abs(backingOffsetMs)} ms` : '自动补偿设备输出延迟' }} · 仅调整这台设备</small>
                  <button v-if="karaoke.mySeat?.seat === 2 && peerState === 'connected'" class="k-chip"
                    :class="{ 'is-on': karaoke.followingFirst }" :aria-pressed="karaoke.followingFirst" @click="karaoke.followFirstSeat()">
                    {{ karaoke.followingFirst ? '跟唱中 · 取消跟随' : '跟唱 · 持续对齐一麦' }}
                  </button>
                </div>
                <button v-if="isOnSeat" class="k-link" @click="mixerOpen = false; karaoke.showMicDiagnostic()">麦克风诊断</button>
              </section>
            </div>

            <div class="k-flex" />

            <button
              v-if="isOnSeat && (phase === 'singing' || phase === 'paused')"
              class="k-pill"
              @click="handlePause"
            >
              {{ phase === 'singing' ? '暂停' : '继续' }}
            </button>
            <button class="k-pill k-pill--back" @click="focusSongMenu">点歌</button>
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

  position: relative;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  display: flex;
  overflow: hidden;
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
  --k-card: var(--v2-bg-surface);
  --k-border: var(--v2-line-strong);
  --k-border-light: var(--v2-line);
  --k-text: var(--v2-ink-1);
  --k-text-2: var(--v2-ink-2);
  --k-text-3: var(--v2-ink-3);
  --k-shadow: var(--v2-shadow-popover);
  background: transparent;
  &, * { box-sizing: border-box; }
}

.k-room__panel {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--k-card);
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
  background: var(--v2-accent-soft);
  color: var(--v2-accent-ink);
  font-size: $font-size-xs;
  font-weight: $font-weight-semibold;
  flex-shrink: 0;
}

.k-room-id {
  flex: none;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--k-text-3);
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
  background: var(--v2-accent-soft);
  color: var(--v2-accent-ink);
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
  background: var(--v2-accent-soft);
  color: var(--v2-accent-ink);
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

.k-invite {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 12px;
  color: var(--v2-accent-ink);
  background: var(--v2-accent-soft);
  font-size: 13px;
  > span { margin-right: auto; overflow-wrap: anywhere; }
  button { max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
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
    box-shadow: 0 0 0 3px var(--k-card), 0 0 0 4px var(--v2-accent);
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
  background: var(--v2-accent);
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
    background: var(--v2-accent-soft);
    color: var(--v2-accent-ink);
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
  background: var(--v2-accent);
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
  color: var(--v2-accent-ink);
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
    border-color: var(--v2-accent);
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
  background: var(--v2-accent);
  color: #fff;
  font-size: $font-size-sm;
  font-weight: $font-weight-medium;
  cursor: pointer;

  &:hover:not(:disabled) {
    background: var(--v2-accent-hover);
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
  color: var(--v2-accent-ink);
  background: var(--k-card);
  opacity: 0.92;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}

.k-intro { align-self: flex-start; margin-bottom: 8px; }

.k-progress {
  .k-range { min-width: 0; height: 28px; touch-action: pan-y; }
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
  accent-color: var(--v2-accent);
  height: 4px;
  cursor: pointer;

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
  color: var(--v2-accent-ink);
  font-size: $font-size-xs;
  cursor: pointer;
  padding: 0;
  text-decoration: none;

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
    border-color: var(--v2-accent);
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
    color: var(--v2-accent-ink);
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
    color: var(--v2-accent-ink);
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
    background: var(--v2-accent);
    border-color: var(--v2-accent);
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

.k-mixer-mask {
  position: absolute;
  inset: 0;
  z-index: 12;
  background: rgba(24, 22, 20, 0.32);
  display: grid;
  align-items: end;
  justify-items: center;
}

.k-mixer {
  box-sizing: border-box;
  width: min(100%, 440px);
  max-height: 94%;
  overflow: auto;
  background: var(--v2-bg-surface);
  border-radius: 20px 20px 0 0;
  padding: 20px 20px calc(20px + env(safe-area-inset-bottom, 0px));
  display: flex;
  flex-direction: column;
  gap: 14px;
  font-size: 13px;
  header { display: flex; align-items: center; justify-content: space-between; }
  strong { font-size: 16px; }
  small { color: var(--k-text-3); line-height: 1.6; }
  &__section { border-top: 1px solid var(--v2-line); padding-top: 14px; display: grid; gap: 10px; }
  &__line { display: grid; grid-template-columns: 60px 1fr 44px; align-items: center; gap: 12px; }
  &__line > :last-child { text-align: right; color: var(--k-text-2); font-variant-numeric: tabular-nums; }
  .k-range { width: 100%; min-width: 0; height: 26px; margin: 0; }
  .k-chip { height: 30px; padding: 0 7px; }
  .k-chip:disabled { opacity: .55; cursor: default; }
  .k-chip.is-on { color: var(--v2-accent-ink); background: var(--v2-accent-soft); }
}

.k-reverb {
  display: flex;
  flex-wrap: wrap;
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
    background: var(--v2-accent-soft);
    border-color: transparent;
    color: var(--v2-accent-ink);
    font-weight: $font-weight-medium;
  }
}

.k-flex {
  flex: 1;
}

.k-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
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
    color: var(--v2-accent-ink);
    border-color: transparent;
    background: var(--v2-accent-soft);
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

@media (max-width: 860px) {
  .k-main {
    flex-direction: column;
    overflow-y: auto;
  }

  .k-stage {
    overflow: visible;
    flex: none;
  }

  .k-side {
    flex: none;
    overflow: visible;
    width: 100%;
    border-left: none;
    border-top: 1px solid var(--k-border-light);
    flex-direction: row;
    flex-wrap: wrap;

    .k-panel {
      flex: 1 1 220px;
    }
  }

}

@media (max-width: 480px) {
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
    gap: 12px;
  }

  .k-seat {
    width: 132px;
    max-width: calc(50% - 6px);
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
    flex-wrap: wrap;
    padding: $spacing-sm $spacing-md;
    padding-bottom: calc(#{$spacing-sm} + env(safe-area-inset-bottom, 0px));
    gap: $spacing-sm;
  }

  .k-round {
    width: 42px;
    height: 42px;
  }

  .k-top { gap: 8px; }
  .k-badge, .k-back span { display: none; }
  .k-back { width: 32px; }
  .k-title strong { font-size: 15px; }
  .k-pill { padding: 0 9px; white-space: nowrap; }
}
</style>
