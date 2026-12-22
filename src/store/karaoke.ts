import { defineStore } from 'pinia'
import { ref, computed, shallowRef } from 'vue'
import { v2Toast as message } from '@/v2/composables/useV2Feedback'
import { useWebSocketStore } from '@/store/websocket'
import { useVoiceCallStore } from '@/store/voiceCall'
import { useUserStore } from '@/store/user'
import { KaraokeEngine } from '@/audio/karaokeEngine'
import { KaraokePeer } from '@/audio/karaokePeer'
import { ClockSync } from '@/audio/clockSync'
import { parseLrc, findLineIndex, lineCharProgress, type LrcLine } from '@/audio/lrc'
import { collectMicDiagnostic, reportMicDiagnostic } from '@/utils/micDiagnostics'
import { requestMicStream, restoreAudioSession } from '@/utils/audioSession'
import type { ReverbPreset } from '@/audio/reverbIR'
import type {
  KaraokeRoomSongPayload,
  KaraokeRoomSeatState,
  KaraokeRoomSongResponse,
} from '@/types/websocket'

function detectIframe(): boolean {
  try {
    return window.self !== window.top
  } catch (e) {
    return true
  }
}

export type KaraokePhase = 'idle' | 'loading' | 'countdown' | 'singing' | 'paused'
export type KaraokePeerState = 'idle' | 'connecting' | 'connected' | 'failed'

export interface KaraokeRoomSong {
  id: number
  title: string
  artist?: string
  duration_ms?: number
  intro_end_ms?: number
  accompaniment_url: string
  original_url?: string
  cover_url?: string
  lyrics_url?: string
  lyrics_text?: string
  lyrics_format?: 'lrc' | 'a2'
  lyrics_offset_ms?: number
}

interface PreparedSongState {
  key: string
  promise: Promise<void>
}

export const useKaraokeStore = defineStore('karaoke', () => {
  const userStore = useUserStore()
  const inIframe = detectIframe()
  const inAppBrowser = /MicroMessenger|QQ\/|Weibo|AlipayClient|Qoder|Electron/i.test(navigator.userAgent || '')
  const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent || '')
  const isSafari =
    isIOS &&
    /Version\//.test(navigator.userAgent || '') &&
    /Safari\//.test(navigator.userAgent || '') &&
    !/CriOS|FxiOS|EdgiOS|GSA|Qoder|Electron|MicroMessenger|QQ\//i.test(navigator.userAgent || '')

  // ==================== 房间/麦位 ====================
  const roomOpen = ref(false)
  const roomId = ref<number | null>(null)
  const hostId = ref(0)
  const seats = ref<KaraokeRoomSeatState[]>([
    { seat: 1, user_id: null, nickname: '', avatar: '', muted: false },
    { seat: 2, user_id: null, nickname: '', avatar: '', muted: false },
  ])
  const phase = ref<KaraokePhase>('idle')
  const queue = ref<Array<{ id: number; title: string; artist: string }>>([])
  const readyUsers = ref<number[]>([])
  const scores = ref<Record<string, { total: number; lines: number[] }>>({})
  const peerState = ref<KaraokePeerState>('idle')
  const takeSeatLoading = ref(false)
  const errorMessage = ref<string>('')
  let errorNoticeTimer: ReturnType<typeof setTimeout> | null = null
  let errorNoticeSeq = 0

  function cancelKaraokeErrorNotice() {
    if (errorNoticeTimer) {
      clearTimeout(errorNoticeTimer)
      errorNoticeTimer = null
    }
    errorNoticeSeq++
  }

  function showKaraokeError(text: string, duration = 6000) {
    cancelKaraokeErrorNotice()
    errorMessage.value = text
    if (duration <= 0) return
    const seq = errorNoticeSeq
    errorNoticeTimer = setTimeout(() => {
      if (seq !== errorNoticeSeq) return
      errorNoticeTimer = null
      errorMessage.value = ''
    }, duration)
  }

  function clearKaraokeError() {
    cancelKaraokeErrorNotice()
    errorMessage.value = ''
  }

  const myId = computed(() => Number(userStore.userId))
  const mySeat = computed(() => seats.value.find((s) => Number(s.user_id) === myId.value) || null)
  const peerSeat = computed(() => seats.value.find((s) => s.user_id && Number(s.user_id) !== myId.value) || null)
  const peerUserId = computed(() => (peerSeat.value?.user_id ? Number(peerSeat.value.user_id) : null))
  const peerNickname = computed(() => peerSeat.value?.nickname || '')
  const muted = computed(() => mySeat.value?.muted ?? true)
  const isOnSeat = computed(() => !!mySeat.value)
  const isSinging = computed(() => phase.value === 'singing')
  const isBusy = computed(() => phase.value !== 'idle')

  // ==================== 歌曲/歌词 ====================
  const song = ref<KaraokeRoomSong | null>(null)
  const lines = shallowRef<LrcLine[]>([])
  const hasWordLevel = ref(false)
  const currentLineIndex = ref(-1)
  const currentProgress = ref(0)
  const positionMs = ref(0)
  const countdown = ref(0)
  const loadingSong = ref(false)

  // ==================== 控制 ====================
  const reverb = ref<ReverbPreset>('ktv')
  const accompVolume = ref(1)
  const monitorVolume = ref(0.8)
  const monitorOn = ref(false)
  const remoteVolume = ref(1)
  const syncQuality = ref<'good' | 'fair' | 'poor' | 'unknown'>('unknown')
  const audioBlocked = ref(false)
  const micLog = ref('')
  const micLogVisible = ref(false)

  // ==================== 评分 ====================
  const vocalLevel = ref(0)
  const scoreTotal = ref(0)
  const scoreLines = ref<number[]>([])

  // ==================== 曲库 ====================
  const songList = ref<KaraokeRoomSong[]>([])
  const songLoading = ref(false)

  // ==================== 内部 ====================
  const clock = new ClockSync()
  let engine: KaraokeEngine | null = null
  let audioCtx: AudioContext | null = null
  let micStream: MediaStream | null = null
  let peer: KaraokePeer | null = null
  let peerId: number | null = null
  let pendingPeerSignals: Array<{ from: number; payload: any }> = []
  let prepared: PreparedSongState | null = null

  let rafId = 0
  let bound = false
  let countdownTimer: ReturnType<typeof setInterval> | null = null
  let startSwitchTimer: ReturnType<typeof setTimeout> | null = null
  let startCtxTime = 0
  let startOffsetSec = 0
  let micRequestPending = false
  let micSessionBoosted = false

  // 评分采样
  let lastScoreSample = 0
  let scoreLineIndex = -1
  let scoreFrames = 0
  let scoreVoiced = 0
  let songFrames = 0
  let songVoiced = 0
  let scoreSent = false

  function stopStartSwitchTimer() {
    if (startSwitchTimer) {
      clearTimeout(startSwitchTimer)
      startSwitchTimer = null
    }
  }

  function stopPositionLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId)
      rafId = 0
    }
  }

  /** 预览 iframe 在 iOS Safari 中不会弹麦克风权限，直接打开顶层页面 */
  function openTopLevel() {
    const url = window.location.href
    try {
      if (window.top && window.top !== window.self) {
        window.top.location.href = url
        return
      }
    } catch (e) {
      // 跨域 iframe 无法访问 top，走新窗口
    }
    const opened = window.open(url, '_blank')
    if (!opened) {
      message.warning('浏览器拦截了新窗口，请手动用 Safari 打开 ' + url)
    }
  }

  async function showMicDiagnostic(error?: any, action = 'manual') {
    micLog.value = await collectMicDiagnostic(action, error, {
      inIframe,
      inApp: inAppBrowser,
    })
    micLogVisible.value = true
    void reportMicDiagnostic(action, micLog.value, error)
  }

  function hideMicDiagnostic() {
    micLogVisible.value = false
  }

  async function copyMicLog() {
    try {
      await navigator.clipboard.writeText(micLog.value)
      message.success('麦克风日志已复制')
    } catch (e) {
      message.warning('复制失败，请手动选择日志文本')
    }
  }

  // ==================== 音频引擎 ====================
  async function ensureEngine(): Promise<KaraokeEngine | null> {
    if (engine) return engine
    const voiceCall = useVoiceCallStore()
    audioCtx = audioCtx || (await voiceCall.ensureAudioContextForKaraoke())
    if (!audioCtx) {
      showKaraokeError('音频引擎初始化失败')
      return null
    }
    engine = new KaraokeEngine(audioCtx, { preferElement: true })
    return engine
  }

  async function ensureMic(): Promise<boolean> {
    if (micStream && engine && micStream.getAudioTracks().some((t) => t.readyState === 'live')) {
      return true
    }
    if (micStream) {
      micStream.getTracks().forEach((t) => t.stop())
      micStream = null
    }
    if (micRequestPending) {
      message.warning('正在申请麦克风，请稍候')
      return false
    }
    micRequestPending = true

    const where = `${location.origin}${inIframe ? ' · iframe' : ''}`
    const fail = (e: any): false => {
      const name = e?.name || ''
      const env = `${isIOS ? 'iOS' : '当前环境'}${isSafari ? ' Safari' : ' WebView/预览'}`
      const notForeground = document.visibilityState !== 'visible' || !document.hasFocus()
      let msg: string
      if (name === 'InvalidStateError') {
        msg = inIframe
          ? `麦克风申请失败（InvalidStateError）：当前在预览 iframe 中，请点「新窗口打开」用 Safari 访问 ${location.origin}`
          : `麦克风申请失败（InvalidStateError）：${notForeground ? '页面当前不在前台；' : ''}当前是 ${env}，不是 Safari 或页面状态不允许。请用 Safari 顶层打开 ${location.origin}`
      } else if (name === 'NotAllowedError' || name === 'SecurityError') {
        msg = `麦克风权限被拒绝（${name} @ ${where}）。iPhone：设置 → Safari → 麦克风 → 允许，然后刷新重试${inAppBrowser ? '；请用 Safari 打开，不要用内置浏览器' : ''}`
      } else if (name === 'NotFoundError') {
        msg = '未检测到麦克风设备'
      } else if (name === 'NotReadableError') {
        msg = '麦克风被其他程序占用'
      } else if (!window.isSecureContext) {
        msg = '麦克风需要 HTTPS。iPhone 请用 https://webchat.bitlesu.com，不要用局域网 http 预览地址'
      } else {
        msg = `无法访问麦克风（${name || '未知错误'} @ ${where}）${inAppBrowser ? '；请改用 Safari 打开' : ''}`
      }
      showKaraokeError(msg, 8000)
      void showMicDiagnostic(e, 'getUserMedia')
      console.error('[Karaoke] getUserMedia failed', {
        name,
        message: e?.message,
        origin: location.origin,
        secureContext: window.isSecureContext,
        iframe: inIframe,
        isIOS,
        isSafari,
        visibility: document.visibilityState,
        hasFocus: document.hasFocus(),
        ua: navigator.userAgent,
      })
      return false
    }

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        const err = new Error(
          window.isSecureContext
            ? '当前浏览器不支持麦克风，iOS 请用 Safari 打开'
            : '麦克风需要 HTTPS。iPhone 请用 https://webchat.bitlesu.com，不要用局域网 http 预览地址'
        )
        showKaraokeError(err.message, 8000)
        void showMicDiagnostic(err, 'mediaDevices-unavailable')
        return false
      }

      const fullConstraints: MediaStreamConstraints = {
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1,
          sampleRate: 48000,
        },
        video: false,
      }
      // iOS 先用最小约束，成功率最高；拿到轨后再尝试应用 K 歌参数
      const firstConstraints: MediaStreamConstraints = isIOS
        ? { audio: true, video: false }
        : fullConstraints

      try {
        const req = await requestMicStream(firstConstraints)
        micStream = req.stream
        micSessionBoosted = req.boosted
      } catch (e: any) {
        if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') {
          return fail(e)
        }
        try {
          const retry = await requestMicStream(isIOS ? fullConstraints : { audio: true, video: false })
          micStream = retry.stream
          micSessionBoosted = retry.boosted
        } catch (e2: any) {
          return fail(e2 || e)
        }
      }

      if (isIOS && micStream) {
        const track = micStream.getAudioTracks()[0]
        if (track) {
          try {
            await track.applyConstraints(fullConstraints.audio as MediaTrackConstraints)
          } catch (e) {}
        }
      }

      const eng = await ensureEngine()
      if (!eng) {
        micStream?.getTracks().forEach((t) => t.stop())
        micStream = null
        return false
      }
      eng.setMicStream(micStream)
      void collectMicDiagnostic('request-success', undefined, {
        track: micStream.getAudioTracks()[0]?.label,
      }).then((log) => {
        console.info('[Karaoke mic] success', log)
        void reportMicDiagnostic('request-success', log)
      })
      return true
    } finally {
      micRequestPending = false
    }
  }

  function destroyAudio() {
    closePeer()
    if (engine) {
      void engine.dispose()
      engine = null
    }
    if (micStream) {
      micStream.getTracks().forEach((t) => t.stop())
      micStream = null
    }
    audioCtx = null
    vocalLevel.value = 0
    restoreAudioSession(micSessionBoosted)
    micSessionBoosted = false
  }

  // ==================== WebRTC ====================
  function closePeer() {
    if (peer) {
      peer.close()
      peer = null
    }
    peerId = null
    peerState.value = 'idle'
    pendingPeerSignals = []
  }

  async function connectPeer(targetId: number, initiator: boolean) {
    if (!engine || !audioCtx) return
    if (peer && peerId === targetId) return
    closePeer()

    peerId = targetId
    peerState.value = 'connecting'
    peer = new KaraokePeer({
      ctx: audioCtx,
      polite: !initiator,
      onSignal: (payload) => useWebSocketStore().karaokeRoomSignal(targetId, payload),
      onState: (state) => {
        peerState.value = state === 'connected' ? 'connected' : state === 'failed' ? 'failed' : 'connecting'
      },
      onRemoteStream: () => {},
    })
    peer.addLocalStream(engine.sendStream)
    if (initiator) await peer.start()

    const buffered = pendingPeerSignals.filter((s) => s.from === targetId)
    pendingPeerSignals = pendingPeerSignals.filter((s) => s.from !== targetId)
    for (const item of buffered) {
      await peer.handleSignal(item.payload)
    }
  }

  /** 根据麦位自动建立/关闭连接（服务端也会发 peer_ready，二者幂等） */
  function syncPeerFromSeats() {
    const me = mySeat.value
    const other = peerSeat.value
    if (!me || !other || !other.user_id) {
      closePeer()
      return
    }
    const otherId = Number(other.user_id)
    if (peer && peerId === otherId) return
    void connectPeer(otherId, myId.value < otherId)
  }

  // ==================== 时钟 ====================
  async function doClockSync(samples = 8): Promise<void> {
    const ws = useWebSocketStore()
    for (let i = 0; i < samples; i++) {
      ws.karaokeSync(Date.now())
      await new Promise((r) => setTimeout(r, 120))
    }
    syncQuality.value = clock.quality
  }

  // ==================== 曲库 ====================
  async function loadSongs(keyword = '') {
    songLoading.value = true
    try {
      const { karaokeSongs } = await import('@/apis/karaoke')
      const res = await karaokeSongs(keyword)
      if (res.code === 0) {
        songList.value = res.data.list || []
      }
    } catch (e) {
      console.error('[Karaoke] 加载曲库失败', e)
    } finally {
      songLoading.value = false
    }
  }

  // ==================== 房间生命周期 ====================
  function resetRoomState() {
    clearKaraokeError()
    phase.value = 'idle'
    song.value = null
    lines.value = []
    hasWordLevel.value = false
    currentLineIndex.value = -1
    currentProgress.value = 0
    positionMs.value = 0
    countdown.value = 0
    queue.value = []
    readyUsers.value = []
    scores.value = {}
    hostId.value = 0
    seats.value = [
      { seat: 1, user_id: null, nickname: '', avatar: '', muted: false },
      { seat: 2, user_id: null, nickname: '', avatar: '', muted: false },
    ]
    scoreTotal.value = 0
    scoreLines.value = []
    vocalLevel.value = 0
    scoreLineIndex = -1
    scoreFrames = 0
    scoreVoiced = 0
    songFrames = 0
    songVoiced = 0
    scoreSent = false
    prepared = null
    loadingSong.value = false
    peerState.value = 'idle'
    takeSeatLoading.value = false
  }

  function enterRoom(id: number) {
    bindEvents()
    if (roomOpen.value && roomId.value === id) {
      useWebSocketStore().karaokeRoomQuery()
      return
    }
    exitRoom()
    roomId.value = id
    roomOpen.value = true
    resetRoomState()
    useWebSocketStore().karaokeRoomOpen()
  }

  function exitRoom() {
    if (mySeat.value && roomId.value) {
      useWebSocketStore().karaokeRoomSeat('leave')
    }
    stopStartSwitchTimer()
    stopPositionLoop()
    if (countdownTimer) {
      clearInterval(countdownTimer)
      countdownTimer = null
    }
    finalizeScore()
    closePeer()
    destroyAudio()
    roomOpen.value = false
    roomId.value = null
    resetRoomState()
  }

  // ==================== 麦位 ====================
  async function takeSeat(seat: 1 | 2) {
    if (!roomOpen.value) return
    if (mySeat.value) return
    takeSeatLoading.value = true
    const ok = await ensureMic()
    if (!ok) {
      takeSeatLoading.value = false
      return
    }
    useWebSocketStore().karaokeRoomSeat('take', seat)
    setTimeout(() => {
      takeSeatLoading.value = false
    }, 2500)
  }

  function leaveSeat() {
    if (!mySeat.value) return
    const selfId = myId.value
    // 先本地释放麦位，服务端没响应（断线/重启）也不会卡死在麦上
    seats.value = seats.value.map((s) =>
      Number(s.user_id) === selfId
        ? { ...s, user_id: null, nickname: '', avatar: '', muted: false }
        : s
    )
    useWebSocketStore().karaokeRoomSeat('leave')
    closePeer()
    destroyAudio()
    stopPositionLoop()
    stopStartSwitchTimer()
    phase.value = 'idle'
    positionMs.value = 0
    countdown.value = 0
    song.value = null
    lines.value = []
  }

  function toggleMic() {
    const me = mySeat.value
    if (!me) return
    const next = !me.muted
    engine?.setSendMuted(next)
    useWebSocketStore().karaokeRoomMic(next)
    const target = seats.value.find((s) => Number(s.user_id) === myId.value)
    if (target) target.muted = next
    if (next) vocalLevel.value = 0
  }

  // ==================== 歌曲 ====================
  function requestSong(songId: number) {
    if (!mySeat.value) {
      message.warning('请先上麦')
      return
    }
    if (phase.value === 'singing' || phase.value === 'paused') {
      message.warning('正在演唱，请先结束本曲')
      return
    }
    useWebSocketStore().karaokeRoomSong(songId)
  }

  function addToQueue(songId: number) {
    if (!mySeat.value) {
      message.warning('请先上麦')
      return
    }
    useWebSocketStore().karaokeRoomQueue('add', songId)
  }

  function nextSong() {
    if (!mySeat.value) return
    useWebSocketStore().karaokeRoomQueue('next')
  }

  async function prepareRoomSong(data: KaraokeRoomSongResponse): Promise<void> {
    const full = data.song as KaraokeRoomSong
    if (!full || !full.accompaniment_url) return

    const key = `${full.id}:${data.state}:${data.start_at || 0}`
    if (prepared && prepared.key === key) {
      await prepared.promise
      return
    }

    const run = (async () => {
      loadingSong.value = true
      const isNewSong = !song.value || song.value.id !== full.id
      song.value = full
      phase.value = (data.state as KaraokePhase) || 'loading'

      const parsed = full.lyrics_text ? parseLrc(full.lyrics_text) : { lines: [], hasWordLevel: false }
      lines.value = parsed.lines
      hasWordLevel.value = parsed.hasWordLevel

      if (isNewSong) {
        scoreTotal.value = 0
        scoreLines.value = []
        scoreLineIndex = -1
        scoreFrames = 0
        scoreVoiced = 0
        songFrames = 0
        songVoiced = 0
        scoreSent = false
      }

      const eng = await ensureEngine()
      if (!eng) throw new Error('音频引擎初始化失败')
      if (mySeat.value && !(await ensureMic())) throw new Error('麦克风不可用')

      await eng.loadAccompaniment(full.accompaniment_url, true)
      eng.setReverb(reverb.value)
      eng.setMonitorVolume(monitorOn.value ? monitorVolume.value : 0)
      eng.setAccompanimentVolume(accompVolume.value)
      eng.setSendMuted(mySeat.value?.muted ?? false)

      if (data.state === 'loading') {
        clock.reset()
        await doClockSync(6)
        useWebSocketStore().karaokeRoomReady(3000, 0)
        phase.value = 'loading'
      } else if (data.state === 'singing') {
        clock.reset()
        await doClockSync(4)
        await scheduleStart(Number(data.start_at || 0), Number(data.offset_ms || 0))
      } else if (data.state === 'paused') {
        eng.pause()
        stopPositionLoop()
        phase.value = 'paused'
        positionMs.value = Number(data.position_ms || data.offset_ms || 0)
      }
      loadingSong.value = false
    })()

    prepared = { key, promise: run }
    await run
  }

  async function scheduleStart(startAt: number, offsetMs: number): Promise<void> {
    const eng = await ensureEngine()
    if (!eng) return
    const ctx = (eng as any).ctx as AudioContext

    const serverNow = clock.serverNow()
    const delayMs = clock.isSynced ? startAt - serverNow : 3000
    const lateMs = Math.max(0, -delayMs)
    const waitMs = Math.max(0, delayMs)
    const offsetSec = Math.max(0, offsetMs / 1000 + lateMs / 1000)
    const outputLatency = (ctx as any).outputLatency ?? ctx.baseLatency ?? 0
    const whenCtx = ctx.currentTime + waitMs / 1000 - outputLatency

    stopStartSwitchTimer()
    phase.value = 'countdown'
    countdown.value = Math.max(0, Math.ceil(waitMs / 1000))
    if (countdownTimer) clearInterval(countdownTimer)
    countdownTimer = setInterval(() => {
      countdown.value = Math.max(0, countdown.value - 1)
      if (countdown.value <= 0 && countdownTimer) {
        clearInterval(countdownTimer)
        countdownTimer = null
      }
    }, 1000)

    if (waitMs > 300) {
      startSwitchTimer = setTimeout(() => {
        startSwitchTimer = null
        if (phase.value === 'countdown') phase.value = 'singing'
      }, waitMs)
    }

    try {
      await eng.start(whenCtx, offsetSec)
    } catch (e: any) {
      stopStartSwitchTimer()
      if (countdownTimer) {
        clearInterval(countdownTimer)
        countdownTimer = null
      }
      phase.value = 'idle'
      showKaraokeError(e.message || '伴奏播放失败')
      return
    }

    startCtxTime = Math.max(ctx.currentTime, whenCtx)
    startOffsetSec = offsetSec
    if (waitMs <= 300) phase.value = 'singing'
    startPositionLoop()
  }

  function pause() {
    if (phase.value !== 'singing') return
    stopStartSwitchTimer()
    engine?.pause()
    stopPositionLoop()
    phase.value = 'paused'
    useWebSocketStore().karaokeRoomPause(positionMs.value)
  }

  function resume() {
    if (phase.value !== 'paused') return
    useWebSocketStore().karaokeRoomResume(positionMs.value)
  }

  function seek(value: number) {
    if (!mySeat.value) return
    useWebSocketStore().karaokeRoomSeek(Math.max(0, Math.round(value)))
  }

  function endSong() {
    if (!mySeat.value) return
    finalizeScore()
    useWebSocketStore().karaokeRoomEnd()
  }

  // ==================== 播放位置/歌词/评分 ====================
  function startPositionLoop() {
    stopPositionLoop()
    const tick = () => {
      if (!engine) return
      const ctx = (engine as any).ctx as AudioContext
      const elapsed = Math.max(0, ctx.currentTime - startCtxTime)
      positionMs.value = Math.round((startOffsetSec + elapsed) * 1000)

      if (lines.value.length > 0) {
        const idx = findLineIndex(lines.value, positionMs.value)
        if (idx !== currentLineIndex.value) currentLineIndex.value = idx
        if (idx >= 0 && idx < lines.value.length) {
          currentProgress.value = lineCharProgress(lines.value[idx], positionMs.value)
        }
      }

      sampleScore()
      rafId = requestAnimationFrame(tick)
    }
    rafId = requestAnimationFrame(tick)
  }

  function finalizeLine(nextIndex: number) {
    if (scoreLineIndex >= 0 && scoreFrames > 0) {
      const value = Math.round((scoreVoiced / scoreFrames) * 100)
      scoreLines.value = [...scoreLines.value, value]
      scoreTotal.value = Math.round(
        scoreLines.value.reduce((sum, item) => sum + item, 0) / scoreLines.value.length
      )
    }
    scoreLineIndex = nextIndex
    scoreFrames = 0
    scoreVoiced = 0
  }

  function sampleScore() {
    if (phase.value !== 'singing' || !engine || !mySeat.value || mySeat.value.muted) {
      vocalLevel.value = 0
      return
    }
    const now = performance.now()
    if (now - lastScoreSample < 50) return
    lastScoreSample = now

    const level = engine.getVocalLevel()
    vocalLevel.value = level
    const idx = lines.value.length > 0 ? findLineIndex(lines.value, positionMs.value) : -1

    if (idx !== scoreLineIndex) finalizeLine(idx)

    if (idx >= 0) {
      scoreFrames++
      songFrames++
      if (level > 0.02) {
        scoreVoiced++
        songVoiced++
      }
    } else {
      songFrames++
      if (level > 0.02) songVoiced++
    }

    const duration = song.value?.duration_ms || 0
    if (duration > 0 && positionMs.value >= duration - 200 && !scoreSent) {
      finalizeScore()
    }
  }

  function finalizeScore() {
    if (scoreSent || !song.value || !mySeat.value) return
    if (scoreLineIndex >= 0 && scoreFrames > 0) finalizeLine(-1)

    const total = scoreLines.value.length > 0
      ? Math.round(scoreLines.value.reduce((sum, item) => sum + item, 0) / scoreLines.value.length)
      : songFrames > 0
        ? Math.round((songVoiced / songFrames) * 100)
        : 0

    scoreTotal.value = total
    scoreSent = true
    useWebSocketStore().karaokeRoomScore(total, [...scoreLines.value])
  }

  // ==================== 远端音量 ====================
  function setRemoteVolume(value: number) {
    const safe = Math.max(0, Math.min(2, value))
    remoteVolume.value = safe
    peer?.setRemoteVolume(safe)
  }

  // ==================== 控制 ====================
  function setReverb(preset: ReverbPreset) {
    reverb.value = preset
    engine?.setReverb(preset)
  }

  function setAccompVolume(v: number) {
    accompVolume.value = v
    engine?.setAccompanimentVolume(v)
  }

  function setMonitorVolume(v: number) {
    monitorVolume.value = v
    engine?.setMonitorVolume(monitorOn.value ? v : 0)
  }

  function toggleMonitor() {
    monitorOn.value = !monitorOn.value
    engine?.setMonitorVolume(monitorOn.value ? monitorVolume.value : 0)
  }

  async function resumeAudio() {
    const voiceCall = useVoiceCallStore()
    const ctx = await voiceCall.ensureAudioContextForKaraoke()
    if (ctx) {
      try {
        await ctx.resume()
      } catch (e) {}
    }
    audioBlocked.value = !!ctx && ctx.state !== 'running'
    if (!audioBlocked.value) {
      useWebSocketStore().karaokeRoomQuery()
    }
  }

  function handleResync() {
    if (!roomOpen.value) return
    const ctx = engine ? ((engine as any).ctx as AudioContext) : null
    if (ctx && ctx.state !== 'running') audioBlocked.value = true
    useWebSocketStore().karaokeRoomQuery()
  }

  // ==================== 信令绑定 ====================
  function bindEvents() {
    if (bound) return
    bound = true
    const ws = useWebSocketStore()

    ws.setOnKaraokeRoomState((data) => {
      if (data.open === false) {
        if (roomOpen.value) {
          message.error('K 歌房未初始化', 6)
          exitRoom()
        }
        return
      }

      if (typeof data.host_id === 'number') hostId.value = data.host_id
      if (Array.isArray(data.seats)) {
        seats.value = [1, 2].map((seat) => {
          const found = data.seats?.find((s) => Number(s.seat) === seat)
          return found || { seat, user_id: null, nickname: '', avatar: '', muted: false }
        })
      }
      if (data.state) phase.value = data.state as KaraokePhase
      if (Array.isArray(data.ready_users)) readyUsers.value = data.ready_users.map(Number)
      if (Array.isArray(data.queue)) queue.value = data.queue
      if (data.scores) scores.value = data.scores

      const fullSong = data.song && 'accompaniment_url' in data.song && data.song.accompaniment_url
      if (fullSong && (data.state === 'loading' || data.state === 'singing' || data.state === 'paused')) {
        if (mySeat.value) {
          void prepareRoomSong({
            type: 'karaoke_room_song',
            song: data.song as KaraokeRoomSongPayload,
            state: data.state as string,
            start_at: data.start_at,
            offset_ms: data.offset_ms,
            position_ms: data.position_ms,
            lead_ms: data.lead_ms,
          }).catch((e) => {
            showKaraokeError(e?.message || '伴奏加载失败')
          })
        } else {
          // 观众只展示歌曲/歌词，不本地播放伴奏，否则会和麦上声音叠在一起
          const full = data.song as KaraokeRoomSongPayload
          song.value = full as KaraokeRoomSong
          const parsed = full.lyrics_text ? parseLrc(full.lyrics_text) : { lines: [], hasWordLevel: false }
          lines.value = parsed.lines
          hasWordLevel.value = parsed.hasWordLevel
          if (typeof data.position_ms === 'number') positionMs.value = data.position_ms
        }
      }

      if (!mySeat.value) {
        closePeer()
        if (engine) destroyAudio()
        if (phase.value === 'idle') {
          stopPositionLoop()
          song.value = null
          lines.value = []
          positionMs.value = 0
        }
      }
      syncPeerFromSeats()
    })

    ws.setOnKaraokePeerReady((data) => {
      if (!mySeat.value) return
      const target = Number(data.peer_user_id)
      if (!target) return
      void connectPeer(target, !!data.initiator)
    })

    ws.setOnKaraokePeerLeft(() => {
      closePeer()
    })

    ws.setOnKaraokeRoomMic((data) => {
      const target = seats.value.find((s) => Number(s.user_id) === Number(data.user_id))
      if (target) target.muted = !!data.muted
      if (Number(data.user_id) === myId.value) {
        engine?.setSendMuted(!!data.muted)
        if (data.muted) vocalLevel.value = 0
      }
    })

    ws.setOnKaraokeRoomSignal((data) => {
      const from = Number(data.from_user_id)
      if (peer && peerId === from) {
        void peer.handleSignal(data.payload)
      } else {
        pendingPeerSignals.push({ from, payload: data.payload })
      }
    })

    ws.setOnKaraokeRoomSong((data) => {
      void prepareRoomSong(data).catch((e) => {
        showKaraokeError(e?.message || '伴奏加载失败')
        loadingSong.value = false
      })
    })

    ws.setOnKaraokeRoomStart((data) => {
      void (async () => {
        if (prepared) await prepared.promise
        if (!mySeat.value) return
        await scheduleStart(Number(data.start_at), Number(data.offset_ms || 0))
      })()
    })

    ws.setOnKaraokeRoomPaused((data) => {
      engine?.pause()
      stopStartSwitchTimer()
      if (countdownTimer) {
        clearInterval(countdownTimer)
        countdownTimer = null
      }
      stopPositionLoop()
      phase.value = 'paused'
      positionMs.value = Number(data.position_ms || 0)
    })

    ws.setOnKaraokeRoomResumed((data) => {
      if (!mySeat.value) return
      void scheduleStart(Number(data.start_at), Number(data.offset_ms || 0))
    })

    ws.setOnKaraokeRoomSeeked((data) => {
      if (!mySeat.value) return
      void scheduleStart(Number(data.start_at), Number(data.offset_ms || 0))
    })

    ws.setOnKaraokeRoomEnded((data) => {
      finalizeScore()
      engine?.pause()
      stopStartSwitchTimer()
      if (countdownTimer) {
        clearInterval(countdownTimer)
        countdownTimer = null
      }
      stopPositionLoop()
      phase.value = 'idle'
      song.value = null
      lines.value = []
      positionMs.value = 0
      countdown.value = 0
      currentLineIndex.value = -1
      currentProgress.value = 0
      vocalLevel.value = 0
      if (data.reason === 'no_singer') {
        message.info('没有人在麦上了，本曲结束')
      }
    })

    ws.setOnKaraokeRoomScore((data) => {
      scores.value = {
        ...scores.value,
        [String(data.user_id)]: { total: Number(data.total || 0), lines: Array.isArray(data.lines) ? data.lines : [] },
      }
    })

    ws.setOnKaraokeError((data) => {
      showKaraokeError(data.msg || 'K 歌操作失败')
      if (data.code === 'seat_taken' || data.code === 'busy') {
        ws.karaokeRoomQuery()
      }
    })

    ws.setOnKaraokeSyncAck((data) => {
      clock.addSample(data.t1, data.t2, data.t3, Date.now())
      syncQuality.value = clock.quality
    })

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible' || !roomOpen.value) return
        const ctx = engine ? ((engine as any).ctx as AudioContext) : null
        if (ctx && ctx.state !== 'running') audioBlocked.value = true
      })
    }
  }

  return {
    // 房间/麦位
    roomOpen,
    roomId,
    inIframe,
    hostId,
    seats,
    phase,
    queue,
    readyUsers,
    scores,
    peerState,
    takeSeatLoading,
    errorMessage,
    clearError: clearKaraokeError,
    myId,
    mySeat,
    peerSeat,
    peerUserId,
    peerNickname,
    muted,
    isOnSeat,
    isSinging,
    isBusy,
    // 歌曲/歌词
    song,
    lines,
    hasWordLevel,
    currentLineIndex,
    currentProgress,
    positionMs,
    countdown,
    loadingSong,
    // 控制
    reverb,
    accompVolume,
    monitorVolume,
    monitorOn,
    remoteVolume,
    syncQuality,
    audioBlocked,
    micLog,
    micLogVisible,
    // 评分
    vocalLevel,
    scoreTotal,
    scoreLines,
    // 曲库
    songList,
    songLoading,
    // 方法
    bindEvents,
    enterRoom,
    exitRoom,
    takeSeat,
    leaveSeat,
    toggleMic,
    requestSong,
    addToQueue,
    nextSong,
    pause,
    resume,
    seek,
    endSong,
    setRemoteVolume,
    setReverb,
    setAccompVolume,
    setMonitorVolume,
    toggleMonitor,
    resumeAudio,
    handleResync,
    openTopLevel,
    showMicDiagnostic,
    hideMicDiagnostic,
    copyMicLog,
    loadSongs,
  }
})
