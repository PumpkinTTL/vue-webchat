import { defineStore } from 'pinia'
import { ref, computed, shallowRef, watch } from 'vue'
import { v2Toast as message } from '@/v2/composables/useV2Feedback'
import { useWebSocketStore } from '@/store/websocket'
import { useVoiceCallStore } from '@/store/voiceCall'
import { useUserStore } from '@/store/user'
import { KaraokeEngine } from '@/audio/karaokeEngine'
import { KaraokePeer } from '@/audio/karaokePeer'
import { ClockSync } from '@/audio/clockSync'
import { parseLrc, findLineIndex, lineCharProgress, type LrcLine } from '@/audio/lrc'
import { collectMicDiagnostic, reportMicDiagnostic } from '@/utils/micDiagnostics'
import {
  isIOSDevice,
  lowLatencyInput,
  MONITOR_BUFFER_SECONDS,
  preferPlaybackDuringCapture,
  requestMicStream,
  restoreAudioSession,
  resumeAudioContext,
} from '@/utils/audioSession'
import { loadCallIceServers } from '@/utils/callIce'
import type { ReverbPreset } from '@/audio/reverbIR'
import type {
  KaraokeRoomStateResponse,
  KaraokeRoomSignalResponse,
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
  accompaniment_url?: string
  original_url?: string
  cover_url?: string
  lyrics_url?: string
  lyrics_text?: string
  lyrics_format?: 'lrc' | 'a2'
  lyrics_offset_ms?: number
}


export const useKaraokeStore = defineStore('karaoke', () => {
  const userStore = useUserStore()
  const inIframe = detectIframe()
  const inAppBrowser = /MicroMessenger|QQ\/|Weibo|AlipayClient|Qoder|Electron/i.test(navigator.userAgent || '')
  const isIOS = isIOSDevice()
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
  const mySeat = computed(() => seats.value.find(seat => Number(seat.user_id) === myId.value
    && (!seat.connection_id || useWebSocketStore().isCurrentConnection(seat.connection_id))) || null)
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
  const accompVolume = ref(0.7)
  const monitorVolume = ref(0.8)
  const monitorOn = ref(false)
  const directMonitor = ref(true)
  const remoteVolume = ref(1.4)
  const invitation = ref<KaraokeRoomStateResponse['invitation']>(null)
  const audienceStatus = ref<KaraokePeerState>('idle')
  const singerLevels = shallowRef<Record<number, number>>({})
  let monitorPreferred = true
  let settingsKey = ''
  function volume(v: unknown, max: number, fallback: number) {
    return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : fallback
  }
  function readMix() {
    settingsKey = myId.value ? 'karaoke:mix:' + myId.value : ''
    let prefs: Record<string, unknown> = {}
    try { prefs = JSON.parse(localStorage.getItem(settingsKey) || '{}') || {} } catch {}
    accompVolume.value = volume(prefs.backing, 1.5, 0.7)
    remoteVolume.value = volume(prefs.voice, 3, 1.4)
    monitorVolume.value = volume(prefs.monitor, 1.5, 0.8)
    monitorPreferred = prefs.enabled !== false
    directMonitor.value = prefs.direct !== false
    reverb.value = (['ktv', 'small', 'hall', 'studio', 'off'] as unknown[]).includes(prefs.reverb)
      ? prefs.reverb as ReverbPreset : 'ktv'
  }
  function saveMix() {
    if (!settingsKey || settingsKey !== 'karaoke:mix:' + myId.value) return
    try {
      localStorage.setItem(settingsKey, JSON.stringify({
        backing: accompVolume.value, voice: remoteVolume.value, monitor: monitorVolume.value,
        enabled: monitorPreferred, direct: directMonitor.value, reverb: reverb.value,
      }))
    } catch { /* 无持久化权限时保留当前会话设置 */ }
  }
  function setDirectMonitor(direct: boolean) {
    directMonitor.value = direct
    engine?.setDirectMonitor(direct)
    engine?.setMonitorVolume(monitorOn.value ? monitorVolume.value : 0)
    saveMix()
  }
  const remoteLevel = ref(0)
  let meterTimer: ReturnType<typeof setInterval> | null = null
  const backingOffsetMs = ref(0)
  const linkReady = ref(false)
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
  const songLoadingMore = ref(false)
  const songHasMore = ref(false)
  const songNextCursor = ref<number | null>(null)
  const songManageUrl = ref('https://sing.bitlesu.com/admin/songs')
  let activeSongKeyword = ''
  let songRequestSeq = 0

  // ==================== 内部 ====================
  const clock = new ClockSync()
  let engine: KaraokeEngine | null = null
  let audioCtx: AudioContext | null = null
  let micStream: MediaStream | null = null
  let peer: KaraokePeer | null = null
  let peerId: number | null = null
  let peerGeneration = 0
  let playGeneration = 0
  let trackStart = 0
  let trackOffset = 0
  let waitingToSing = false
  let openingRoom = false
  let seatTimer: ReturnType<typeof setTimeout> | null = null
  let pendingPeerSignals: Array<{ from: number; payload: any }> = []
  let prepared: string | null = null
  let timeline: Pick<KaraokeRoomSongResponse, 'state' | 'start_at' | 'offset_ms' | 'position_ms'> | null = null
  let loadGeneration = 0

  let rafId = 0
  let bound = false
  let countdownTimer: ReturnType<typeof setInterval> | null = null
  let startSwitchTimer: ReturnType<typeof setTimeout> | null = null
  let micRequestPending = false
  let audioGeneration = 0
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
      track: micStream?.getAudioTracks()[0]?.label,
      direct: directMonitor.value,
      context: audioCtx?.state,
      sampleRate: audioCtx?.sampleRate,
      inputLatency: (micStream?.getAudioTracks()[0]?.getSettings() as { latency?: number } | undefined)?.latency,
      baseLatency: audioCtx?.baseLatency,
      outputLatency: audioCtx?.outputLatency,
      listenerDelayMs: audienceDelayMs,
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
  function ensureEngine(): KaraokeEngine | null {
    if (engine) return engine
    if (!roomOpen.value || useVoiceCallStore().isBusy) return null
    const Context = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Context) return null
    try {
      try { audioCtx = new Context({ latencyHint: MONITOR_BUFFER_SECONDS }) }
      catch { audioCtx = new Context() }
      engine = new KaraokeEngine(audioCtx)
    } catch {
      if (audioCtx) void audioCtx.close().catch(() => {})
      audioCtx = null
      return null
    }
    const context = audioCtx
    context.onstatechange = () => {
      if (audioCtx !== context) return
      if (context.state !== 'running') {
        audioBlocked.value = true
      } else if (waitingToSing) {
        audioBlocked.value = false
        announceReady()
      }
    }
    if (context.state !== 'running') audioBlocked.value = true
    void resumeAudioContext(context).then(() => {
      if (audioCtx === context && context.state === 'running' && !trackStart) audioBlocked.value = false
    }).catch(() => { if (audioCtx === context) audioBlocked.value = true })
    if (!directMonitor.value) engine.setDirectMonitor(false)
    engine.setMonitorVolume(monitorOn.value ? monitorVolume.value : 0)
    engine.setAccompanimentVolume(accompVolume.value)
    engine.setReverb(reverb.value)
    return engine
  }

  async function ensureMic(): Promise<boolean> {
    if (micRequestPending) {
      message.warning('正在申请麦克风，请稍候')
      return false
    }
    if (micStream && engine && micStream.getAudioTracks().some((t) => t.readyState === 'live')) {
      return true
    }
    if (micStream) {
      micStream.getTracks().forEach((t) => t.stop())
      micStream = null
    }
    micRequestPending = true
    const generation = audioGeneration
    const isCurrent = () => generation === audioGeneration && roomOpen.value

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
          ...lowLatencyInput(),
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1,
          sampleRate: audioCtx?.sampleRate || 48000,
        },
        video: false,
      }
      // 首次申请即请求原声，避免先启动通话处理再切换采集格式。
      let capture
      try {
        capture = await requestMicStream(fullConstraints)
      } catch (e: any) {
        if (!isCurrent()) return false
        if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') {
          return fail(e)
        }
        try {
          capture = await requestMicStream({ audio: true, video: false })
        } catch (e2: any) {
          if (!isCurrent()) return false
          return fail(e2 || e)
        }
      }
      if (!isCurrent()) {
        capture.stream.getTracks().forEach(track => track.stop())
        restoreAudioSession(capture.boosted)
        return false
      }
      micStream = capture.stream
      micSessionBoosted = capture.boosted

      if (isIOS) {
        const track = micStream.getAudioTracks()[0]
        if (track?.getSettings().echoCancellation === true) {
          try {
            await track.applyConstraints(fullConstraints.audio as MediaTrackConstraints)
          } catch (e) {}
        }
        // K 歌是“人声采集 + 媒体伴奏”同时进行，不能一直停留在通话会话。
        // Safari 只切换会话类型，麦克风轨道仍保持采集；普通通话不调用这里。
        if (isCurrent()) preferPlaybackDuringCapture()
      }

      if (!isCurrent()) return false
      const eng = ensureEngine()
      if (!eng) {
        destroyAudio()
        return false
      }
      void resumeAudioContext(eng.ctx).catch(() => { if (isCurrent()) audioBlocked.value = true })
      if (!isCurrent()) return false
      eng.setMicStream(micStream)
      monitorOn.value = monitorPreferred
      eng.setMonitorVolume(monitorOn.value ? monitorVolume.value : 0)
      if (eng.ctx.state !== 'running') audioBlocked.value = true
      void collectMicDiagnostic('request-success', undefined, {
        track: micStream.getAudioTracks()[0]?.label,
      }).then((log) => {
        console.info('[Karaoke mic] success', log)
        void reportMicDiagnostic('request-success', log)
      })
      return true
    } finally {
      if (generation === audioGeneration) micRequestPending = false
    }
  }

  function destroyAudio() {
    audioGeneration++
    loadGeneration++
    timeline = null
    clearAudience()
    playGeneration++
    waitingToSing = false
    trackStart = 0
    backingOffsetMs.value = 0
    prepared = null
    if (seatTimer) clearTimeout(seatTimer)
    seatTimer = null
    clearCountdown()
    stopPositionLoop()
    micRequestPending = false
    takeSeatLoading.value = false
    monitorOn.value = false
    closePeer()
    if (engine) {
      engine.dispose()
      engine = null
    }
    if (micStream) {
      micStream.getTracks().forEach((t) => t.stop())
      micStream = null
    }
    if (audioCtx) {
      audioCtx.onstatechange = null
      void audioCtx.close().catch(() => {})
      audioCtx = null
    }
    audioBlocked.value = false
    loadingSong.value = false
    vocalLevel.value = 0
    restoreAudioSession(micSessionBoosted)
    micSessionBoosted = false
  }

  // ==================== WebRTC ====================
  function closePeer() {
    peerGeneration++
    if (meterTimer) clearInterval(meterTimer)
    meterTimer = null
    remoteLevel.value = 0
    if (peer) {
      peer.close()
      peer = null
    }
    peerId = null
    peerState.value = 'idle'
    pendingPeerSignals = []
  }

  async function connectPeer(targetId: number, initiator: boolean, retry = false) {
    if (!engine || !audioCtx || !mySeat.value || targetId !== peerUserId.value || !roomId.value) return
    if (peerId === targetId && !retry) return
    const buffered = pendingPeerSignals.filter(item => item.from === targetId)
    closePeer()
    const generation = peerGeneration
    peerId = targetId
    pendingPeerSignals = buffered
    peerState.value = 'connecting'
    const servers = await loadCallIceServers(roomId.value)
    if (generation !== peerGeneration || !engine || !audioCtx || !mySeat.value || peerUserId.value !== targetId) return
    try {
      const next = new KaraokePeer({
        ctx: audioCtx,
        output: engine.localMix,
        iceServers: servers,
        polite: !initiator,
        onSignal: payload => {
          if (generation === peerGeneration) useWebSocketStore().karaokeRoomSignal(targetId, payload)
        },
        onState: state => {
          if (generation !== peerGeneration) return
          peerState.value = state === 'connected' ? 'connected' : state === 'failed' ? 'failed' : 'connecting'
          if (state === 'connected') announceReady()
        },
        onPlaybackBlocked: () => { if (generation === peerGeneration) audioBlocked.value = true },
      })
      peer = next
      meterTimer = setInterval(() => {
        if (document.visibilityState === 'visible') remoteLevel.value = next.getLevel()
      }, 90)
      next.setRemoteVolume(remoteVolume.value)
      next.addLocalStream(engine.sendStream)
      if (initiator) await next.start()
      else if (retry) useWebSocketStore().karaokeRoomSignal(targetId, { type: 'restart' })
      if (generation !== peerGeneration) return
      for (const item of pendingPeerSignals.splice(0)) {
        if (item.from === targetId) void next.handleSignal(item.payload)
      }
    } catch {
      if (generation === peerGeneration) peerState.value = 'failed'
    }
  }

  function retryPeer() {
    const target = peerUserId.value
    if (!mySeat.value) {
      for (const link of audienceLinks.values()) {
        if (link.state === 'failed') useWebSocketStore().karaokeRoomSignal(link.uid, { type: 'restart' }, link.listener)
      }
      return
    }
    if (target && mySeat.value) void connectPeer(target, myId.value < target, true)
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

  // 每个旁听连接只接收各麦位的人声。只有上麦者会创建发送轨。
  type AudienceLink = {
    uid: number
    listener: number
    pc?: KaraokePeer
    pending: unknown[]
    state: KaraokePeerState
  }
  const audienceLinks = new Map<number, AudienceLink>()
  let audienceDelayMs = 0
  let lastEstimate = 0
  let estimating = false
  function clearAudience() {
    for (const link of audienceLinks.values()) link.pc?.close()
    audienceLinks.clear()
    singerLevels.value = {}
    audienceStatus.value = 'idle'
    audienceDelayMs = 0
    engine?.setListenerDelay(0)
    lastEstimate = 0
  }

  function refreshAudienceStatus() {
    const links = [...audienceLinks.values()]
    audienceStatus.value = mySeat.value || !links.length ? 'idle'
      : links.some(item => item.state === 'failed') ? 'failed'
      : links.every(item => item.state === 'connected') ? 'connected' : 'connecting'
  }

  function syncAudience(listeners: KaraokeRoomStateResponse['listeners']) {
    const eng = engine
    const ws = useWebSocketStore()
    const sending = !!mySeat.value
    const mine = listeners?.find(x => ws.isCurrentConnection(x.connection_id))
    const targets = sending ? listeners || [] : mine ? seats.value.filter(x => x.user_id) : []
    const wanted = new Set(targets.map(x => x.connection_id))
    for (const [id, link] of audienceLinks) {
      if (!wanted.has(id) || sending !== (id === link.listener)) {
        link.pc?.close()
        audienceLinks.delete(id)
      }
    }
    if (sending || !mine) {
      if (audienceDelayMs) eng?.setListenerDelay(0)
      audienceDelayMs = 0
    } else if (!audienceDelayMs) {
      // 首包到达前先留出一段播放余量，随后按实际收包统计平滑调整。
      audienceDelayMs = 70
      eng?.setListenerDelay(audienceDelayMs)
    }
    if (!eng || !roomId.value) return
    let ice: Promise<RTCIceServer[]> | undefined
    for (const target of targets) {
      const id = target.connection_id
      if (!id || !target.user_id || audienceLinks.has(id)) continue
      const link: AudienceLink = {
        uid: target.user_id, listener: sending ? id : mine!.connection_id, pending: [], state: 'connecting',
      }
      audienceLinks.set(id, link)
      const live = () => audienceLinks.get(id) === link && engine === eng
      ice ??= loadCallIceServers(roomId.value)
      void ice.then(async servers => {
        if (!live()) return
        const next = new KaraokePeer({
          ctx: eng.ctx, output: eng.localMix, iceServers: servers,
          direction: sending ? 'sendonly' : 'recvonly', polite: !sending,
          onSignal: payload => {
            if (live()) ws.karaokeRoomSignal(link.uid, payload, link.listener, id)
          },
          onState: state => {
            if (!live()) return
            link.state = state === 'connected' ? 'connected' : state === 'failed' ? 'failed' : 'connecting'
            refreshAudienceStatus()
          },
          onPlaybackBlocked: () => { if (live()) audioBlocked.value = true },
        })
        link.pc = next
        next.setRemoteVolume(remoteVolume.value)
        if (sending) {
          next.addLocalStream(eng.sendStream)
          await next.start()
        }
        for (const signal of link.pending.splice(0)) void next.handleSignal(signal)
      }).catch(() => {
        if (live()) { link.state = 'failed'; refreshAudienceStatus() }
      })
    }
    refreshAudienceStatus()
  }

  function handleAudienceSignal(data: KaraokeRoomSignalResponse) {
    const link = audienceLinks.get(Number(data.from_connection_id))
    if (!link || link.uid !== Number(data.from_user_id) || link.listener !== data.listener_id) return
    if (link.pc) void link.pc.handleSignal(data.payload)
    else if (link.pending.length < 128) link.pending.push(data.payload)
  }

  async function alignAudience() {
    if (estimating || mySeat.value || !audienceLinks.size || performance.now() - lastEstimate < 3000) return
    estimating = true
    lastEstimate = performance.now()
    try {
      const estimates = await Promise.all([...audienceLinks.entries()].map(async ([id, link]) => ({
        id, link, lag: await link.pc?.estimateVocalLagMs().catch(() => null),
      })))
      const valid = estimates.filter(x => x.lag && Number.isFinite(x.lag) && audienceLinks.get(x.id) === x.link)
      if (!valid.length || mySeat.value) return
      // 只让听众端等待较慢的人声。较快的声部补差，歌手本地耳返不经过 DelayNode。
      const slow = Math.min(350, Math.max(...valid.map(x => x.lag!)))
      if (Math.abs(slow - audienceDelayMs) >= 8) {
        audienceDelayMs = Math.round(slow)
        engine?.setListenerDelay(audienceDelayMs)
      }
      for (const { link, lag } of valid) link.pc?.setAlignmentDelay(slow - lag!)
    } finally {
      estimating = false
    }
  }

  // ==================== 时钟 ====================
  async function doClockSync(samples = 8): Promise<void> {
    const ws = useWebSocketStore()
    const generation = loadGeneration
    for (let i = 0; i < samples; i++) {
      if (generation !== loadGeneration || !roomOpen.value) return
      ws.karaokeSync(Date.now())
      await new Promise((r) => setTimeout(r, 120))
    }
    syncQuality.value = clock.quality
  }

  // ==================== 曲库 ====================
  async function loadSongs(keyword = '') {
    const request = ++songRequestSeq
    activeSongKeyword = keyword.trim()
    songLoading.value = true
    songLoadingMore.value = false
    songHasMore.value = false
    songNextCursor.value = null
    songList.value = []
    try {
      const { karaokeSongs } = await import('@/apis/karaoke')
      const res = await karaokeSongs({ keyword: activeSongKeyword })
      if (request !== songRequestSeq) return
      if (res.code === 0 && res.data) {
        songList.value = Array.isArray(res.data.list) ? res.data.list : []
        const next = Number(res.data.next_cursor)
        songNextCursor.value = Number.isInteger(next) && next > 0 ? next : null
        songHasMore.value = Boolean(res.data.has_more && songNextCursor.value !== null)
        if (typeof res.data.manage_url === 'string' && /^https:\/\//.test(res.data.manage_url)) {
          songManageUrl.value = res.data.manage_url
        }
      } else {
        showKaraokeError(res.msg || '曲库加载失败，请稍后重试')
      }
    } catch (e) {
      console.error('[Karaoke] 加载曲库失败', e)
      if (request === songRequestSeq) showKaraokeError('曲库服务暂时不可用，请稍后重试')
    } finally {
      if (request === songRequestSeq) songLoading.value = false
    }
  }

  async function loadMoreSongs() {
    if (!songHasMore.value || songNextCursor.value === null || songLoading.value || songLoadingMore.value) return
    const request = songRequestSeq
    const cursor = songNextCursor.value
    songLoadingMore.value = true
    try {
      const { karaokeSongs } = await import('@/apis/karaoke')
      const res = await karaokeSongs({ keyword: activeSongKeyword, cursor })
      if (request !== songRequestSeq) return
      if (res.code !== 0 || !res.data) {
        showKaraokeError(res.msg || '加载更多歌曲失败')
        return
      }
      const existing = new Set(songList.value.map(item => item.id))
      const nextItems: KaraokeRoomSong[] = Array.isArray(res.data.list) ? res.data.list : []
      songList.value.push(...nextItems.filter((item: KaraokeRoomSong) => !existing.has(item.id)))
      const next = Number(res.data.next_cursor)
      songNextCursor.value = Number.isInteger(next) && next > 0 ? next : null
      songHasMore.value = Boolean(res.data.has_more && songNextCursor.value !== null)
    } catch (e) {
      console.error('[Karaoke] 加载更多歌曲失败', e)
      if (request === songRequestSeq) showKaraokeError('加载更多歌曲失败，请稍后重试')
    } finally {
      if (request === songRequestSeq) songLoadingMore.value = false
    }
  }

  // ==================== 房间生命周期 ====================
  function resetSong() {
    playGeneration++
    loadGeneration++
    trackStart = 0
    waitingToSing = false
    prepared = null
    timeline = null
    loadingSong.value = false
    clearAudience()
    engine?.stopAccompaniment()
    clearCountdown()
    stopPositionLoop()
    phase.value = 'idle'
    song.value = null
    lines.value = []
    positionMs.value = 0
    currentLineIndex.value = -1
    currentProgress.value = 0
    vocalLevel.value = 0
  }

  function resetRoomState() {
    clearKaraokeError()
    invitation.value = null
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
      handleResync()
      return
    }
    exitRoom()
    readMix()
    roomId.value = id
    roomOpen.value = true
    resetRoomState()
    handleResync()
  }

  function exitRoom() {
    if (!roomOpen.value) return
    finalizeScore()
    if (roomId.value && useWebSocketStore().currentRoomId === roomId.value) {
      useWebSocketStore().karaokeRoomOpen(false)
    }
    destroyAudio()
    linkReady.value = false
    openingRoom = false
    clock.reset()
    roomOpen.value = false
    roomId.value = null
    resetRoomState()
  }

  // ==================== 麦位 ====================
  async function takeSeat(seat: 1 | 2) {
    if (!roomOpen.value || !linkReady.value || mySeat.value || takeSeatLoading.value) return
    if (useVoiceCallStore().isBusy) return showKaraokeError('请先结束语音通话再上麦')
    if (!ensureEngine()) return showKaraokeError('音频引擎初始化失败')
    takeSeatLoading.value = true
    const generation = audioGeneration
    const inviteId = invitation.value?.to === myId.value ? invitation.value.id : undefined
    const ok = await ensureMic().catch(() => false)
    if (generation !== audioGeneration) return
    if (!ok || !linkReady.value || !useWebSocketStore().karaokeRoomSeat('take', seat, undefined, inviteId)) {
      if (!ok && engine && song.value && !micStream) {
        takeSeatLoading.value = false
        return
      }
      destroyAudio()
      handleResync()
      if (ok) showKaraokeError('房间连接已断开，请稍后重新上麦')
      return
    }
    seatTimer = setTimeout(() => {
      if (generation !== audioGeneration || mySeat.value) return
      useWebSocketStore().karaokeRoomSeat('leave')
      destroyAudio()
      showKaraokeError('上麦超时，请重试')
    }, 8000)
  }

  function inviteSinger(id: number) {
    if (mySeat.value && !peerSeat.value && !invitation.value) useWebSocketStore().karaokeRoomSeat('invite', undefined, id)
  }
  function declineInvitation() {
    if (invitation.value) useWebSocketStore().karaokeRoomSeat('decline', undefined, undefined, invitation.value.id)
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

  function announceReady() {
    if (!waitingToSing || !mySeat.value || !roomOpen.value || !engine) return
    if (audioCtx?.state !== 'running') {
      audioBlocked.value = true
      return
    }
    if (peerUserId.value && peerState.value !== 'connected') return
    if (useWebSocketStore().karaokeRoomReady(3000, 0, song.value?.id)) waitingToSing = false
  }

  function applyTimeline(next: NonNullable<typeof timeline>) {
    timeline = next
    if (!engine || loadingSong.value || !prepared) return
    if (next.state === 'loading') {
      waitingToSing = !!mySeat.value && !readyUsers.value.includes(myId.value)
      announceReady()
      return
    }
    waitingToSing = false
    if (next.state === 'paused') {
      if (phase.value !== 'paused' || trackStart) {
        playGeneration++
        clearCountdown()
        engine.pause()
        stopPositionLoop()
      }
      trackStart = 0
      phase.value = 'paused'
      positionMs.value = Number(next.position_ms ?? next.offset_ms ?? 0)
      updateLyrics()
    } else if (next.state === 'singing') {
      const start = Number(next.start_at)
      const offset = Number(next.offset_ms || 0)
      if (start !== trackStart || trackOffset !== offset) void scheduleStart(start, offset)
    }
  }

  async function prepareRoomSong(data: KaraokeRoomSongResponse): Promise<void> {
    const full = data.song
    if (!roomOpen.value || !full?.accompaniment_url || useVoiceCallStore().isBusy) return
    const activeEngine = ensureEngine()
    if (!activeEngine) return showKaraokeError('音频引擎初始化失败')
    const url = full.accompaniment_url
    const key = `${full.id}:${url}`
    if (prepared === key) {
      applyTimeline(data)
      return
    }
    prepared = key
    timeline = data
    const generation = ++loadGeneration
    playGeneration++
    waitingToSing = false
    trackStart = 0
    const current = () => generation === loadGeneration && activeEngine === engine
    loadingSong.value = true
    phase.value = 'loading'
    song.value = full
    const parsed = full.lyrics_text ? parseLrc(full.lyrics_text) : { lines: [], hasWordLevel: false }
    lines.value = parsed.lines
    hasWordLevel.value = parsed.hasWordLevel
    scoreTotal.value = 0
    scoreLines.value = []
    scoreLineIndex = -1
    scoreFrames = scoreVoiced = songFrames = songVoiced = 0
    scoreSent = false
    stopPositionLoop()
    clearCountdown()
    clock.reset()
    try {
      await Promise.all([
        activeEngine.loadAccompaniment(url, Number(full.duration_ms || 0)),
        doClockSync(data.state === 'loading' ? 6 : 4),
      ])
      if (!current()) return
      if (!clock.isSynced) throw new Error('未完成对时')
      if (!full.duration_ms && Number.isFinite(activeEngine.duration)) {
        song.value = { ...full, duration_ms: Math.round(activeEngine.duration * 1000) }
      }
      loadingSong.value = false
      if (timeline) applyTimeline(timeline)
    } catch {
      if (!current()) return
      loadingSong.value = false
      prepared = null
      activeEngine.stopAccompaniment()
      showKaraokeError('伴奏加载或对时失败，请重新同步')
    }
  }

  function outputLeadMs(ctx: AudioContext) {
    const stamp = ctx.getOutputTimestamp?.()
    const elapsed = stamp?.performanceTime ? performance.now() - stamp.performanceTime : Infinity
    const measured = stamp?.contextTime && elapsed >= 0 && elapsed < 250
      ? (ctx.currentTime - stamp.contextTime) * 1000 - elapsed : 0
    const reported = ((ctx.baseLatency || 0) + (ctx.outputLatency || 0)) * 1000
    return Math.min(350, measured > 0 ? measured : reported) + 6
  }

  function clearCountdown() {
    stopStartSwitchTimer()
    if (countdownTimer) clearInterval(countdownTimer)
    countdownTimer = null
    countdown.value = 0
  }

  async function scheduleStart(startAt: number, offsetMs: number): Promise<void> {
    const activeEngine = engine
    if (!activeEngine || !Number.isFinite(startAt) || !startAt || !Number.isFinite(offsetMs)) return
    const generation = ++playGeneration
    const context = activeEngine.ctx
    trackStart = startAt
    trackOffset = offsetMs
    clearCountdown()
    stopPositionLoop()
    const remaining = startAt - clock.serverNow()
    const advance = outputLeadMs(context) + backingOffsetMs.value
    const when = context.currentTime + (remaining - advance) / 1000
    phase.value = remaining > 0 ? 'countdown' : 'singing'
    if (remaining > 0) {
      const tick = () => { countdown.value = Math.max(0, Math.ceil((startAt - clock.serverNow()) / 1000)) }
      tick()
      countdownTimer = setInterval(tick, 200)
      startSwitchTimer = setTimeout(() => {
        if (playGeneration !== generation) return
        clearCountdown()
        phase.value = 'singing'
      }, remaining)
    }
    startPositionLoop()
    if (context.state !== 'running') {
      audioBlocked.value = true
      return
    }
    try {
      await activeEngine.start(when, offsetMs / 1000)
    } catch {
      if (generation !== playGeneration) return
      clearCountdown()
      audioBlocked.value = true
    }
  }

  function setBackingOffset(value: number) {
    if (!Number.isFinite(value)) return
    backingOffsetMs.value = Math.max(-250, Math.min(250, Math.round(value)))
    if (trackStart && (phase.value === 'singing' || phase.value === 'countdown')) {
      void scheduleStart(trackStart, trackOffset)
    }
  }

  async function followFirstSeat() {
    const connection = peer
    if (!connection || !audioCtx || mySeat.value?.seat !== 2) return
    const estimate = await connection.estimateVocalLagMs().catch(() => null)
    if (connection !== peer || !audioCtx) return
    if (!estimate) {
      showKaraokeError('还没有足够的人声数据，请稍后再试或手动微调')
      return
    }
    const delay = estimate + outputLeadMs(audioCtx) - 6
    setBackingOffset(-Math.round(delay / 5) * 5)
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
  function updateLyrics() {
    if (!lines.value.length) return
    const lyricTime = positionMs.value - Number(song.value?.lyrics_offset_ms || 0)
    const idx = findLineIndex(lines.value, lyricTime)
    currentLineIndex.value = idx
    currentProgress.value = idx < 0 ? 0 : lineCharProgress(lines.value[idx], lyricTime)
  }

  function startPositionLoop() {
    stopPositionLoop()
    let nextCheck = 0
    let meterAt = 0
    const tick = () => {
      if (!engine) return
      const elapsed = clock.serverNow() - trackStart
      positionMs.value = Math.round(trackOffset + Math.max(0, elapsed - audienceDelayMs))
      if (!mySeat.value && elapsed >= meterAt) {
        meterAt = elapsed + 100
        singerLevels.value = Object.fromEntries(Array.from(audienceLinks.values(), link => [link.uid, link.pc?.getLevel() ?? 0]))
      }
      if (elapsed >= nextCheck && engine.ctx.state === 'running') {
        nextCheck = elapsed + 1000
        if (!mySeat.value) void alignAudience()
        const expected = trackOffset + elapsed + outputLeadMs(engine.ctx) + backingOffsetMs.value
        engine.alignPosition(expected / 1000)
        if (mySeat.value && engine.duration && positionMs.value >= engine.duration * 1000 + 300) {
          if (!peerUserId.value || myId.value < peerUserId.value) endSong()
          return
        }
      }

      updateLyrics()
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
    const safe = volume(value, 3, remoteVolume.value)
    remoteVolume.value = safe
    peer?.setRemoteVolume(safe)
    for (const link of audienceLinks.values()) link.pc?.setRemoteVolume(safe)
    saveMix()
  }

  // ==================== 控制 ====================
  function setReverb(preset: ReverbPreset) {
    reverb.value = preset
    engine?.setReverb(preset)
    saveMix()
  }

  function setAccompVolume(v: number) {
    accompVolume.value = volume(v, 1.5, accompVolume.value)
    engine?.setAccompanimentVolume(accompVolume.value)
    saveMix()
  }

  function setMonitorVolume(v: number) {
    monitorVolume.value = volume(v, 1.5, monitorVolume.value)
    engine?.setMonitorVolume(monitorOn.value ? monitorVolume.value : 0)
    saveMix()
  }

  function toggleMonitor() {
    if (!mySeat.value || !engine) return
    monitorOn.value = !monitorOn.value
    monitorPreferred = monitorOn.value
    saveMix()
    engine?.setMonitorVolume(monitorOn.value ? monitorVolume.value : 0)
  }

  async function resumeAudio() {
    const ctx = audioCtx
    if (!ctx) return
    audioBlocked.value = false
    void peer?.resume()
    for (const link of audienceLinks.values()) void link.pc?.resume()
    await resumeAudioContext(ctx).catch(() => {})
    if (ctx !== audioCtx) return
    if (ctx.state !== 'running') audioBlocked.value = true
    else if (waitingToSing) announceReady()
    else if (trackStart && (phase.value === 'singing' || phase.value === 'countdown')) {
      await scheduleStart(trackStart, trackOffset)
    } else handleResync()
  }

  function handleResync() {
    const ws = useWebSocketStore()
    if (!roomOpen.value || ws.currentRoomId !== roomId.value || openingRoom || useVoiceCallStore().isBusy) return
    if (audioCtx && audioCtx.state !== 'running') audioBlocked.value = true
    if (engine && prepared && !loadingSong.value && clock.syncAge > 30000) void doClockSync(3)
    openingRoom = ws.karaokeRoomOpen()
  }

  watch(() => useWebSocketStore().currentRoomId, joined => {
    if (!roomOpen.value) return
    if (joined === roomId.value) handleResync()
    else {
      linkReady.value = false
      openingRoom = false
      if (engine || micRequestPending) destroyAudio()
      resetRoomState()
    }
  })

  watch(() => useVoiceCallStore().isBusy, busy => {
    if (!roomOpen.value) return
    if (busy) {
      if (mySeat.value || takeSeatLoading.value) exitRoom()
      else {
        if (useWebSocketStore().currentRoomId === roomId.value) useWebSocketStore().karaokeRoomOpen(false)
        destroyAudio()
        resetSong()
      }
    } else handleResync()
  })

  // ==================== 信令绑定 ====================
  function bindEvents() {
    if (bound) return
    bound = true
    const ws = useWebSocketStore()

    ws.setOnKaraokeRoomState((data) => {
      if (!roomOpen.value || Number(data.room_id) !== roomId.value) return
      openingRoom = false
      if (data.open === false) {
        message.error('K 歌房未初始化', 6)
        exitRoom()
        return
      }

      linkReady.value = true
      const previouslySeated = !!mySeat.value
      invitation.value = data.invitation || null
      if (typeof data.host_id === 'number') hostId.value = data.host_id
      if (Array.isArray(data.seats)) {
        seats.value = [1, 2].map((seat) => {
          const found = data.seats?.find((s) => Number(s.seat) === seat)
          return found || { seat, user_id: null, nickname: '', avatar: '', muted: false }
        })
      }
      if (mySeat.value) {
        if (seatTimer) clearTimeout(seatTimer)
        seatTimer = null
        takeSeatLoading.value = false
        engine?.setSendMuted(mySeat.value.muted)
      }
      if (previouslySeated && !mySeat.value && !takeSeatLoading.value) destroyAudio()
      if (!previouslySeated && mySeat.value) {
        clearAudience()
      }
      if (Array.isArray(data.ready_users)) readyUsers.value = data.ready_users.map(Number)
      if (Array.isArray(data.queue)) queue.value = data.queue
      if (data.scores) scores.value = data.scores

      if (data.song && data.state && data.state !== 'idle') {
        if ('accompaniment_url' in data.song && data.song.accompaniment_url) {
          void prepareRoomSong({
            type: 'karaoke_room_song', song: data.song as KaraokeRoomSongPayload,
            state: data.state, start_at: data.start_at, offset_ms: data.offset_ms, position_ms: data.position_ms,
          })
        } else if (prepared && song.value?.id === data.song.id) {
          applyTimeline({ ...data, state: data.state })
        }
        syncAudience(data.listeners)
      } else if (data.state === 'idle') {
        clearAudience()
        if (song.value) resetSong()
        if (!mySeat.value && !takeSeatLoading.value && engine) destroyAudio()
      }
      syncPeerFromSeats()
      announceReady()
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
      if (!roomOpen.value) return
      const target = seats.value.find((s) => Number(s.user_id) === Number(data.user_id))
      if (target) target.muted = !!data.muted
      if (Number(data.user_id) === myId.value) {
        engine?.setSendMuted(!!data.muted)
        if (data.muted) vocalLevel.value = 0
      }
    })

    ws.setOnKaraokeRoomSignal((data) => {
      if (data.listener_id) return handleAudienceSignal(data)
      const from = Number(data.from_user_id)
      if (!roomOpen.value || !mySeat.value || from !== peerUserId.value) return
      if (peer && peerId === from) {
        void peer.handleSignal(data.payload)
      } else if (pendingPeerSignals.length < 128) {
        pendingPeerSignals.push({ from, payload: data.payload })
      }
    })

    ws.setOnKaraokeRoomSong((data) => {
      void prepareRoomSong(data).catch((e) => {
        showKaraokeError(e?.message || '伴奏加载失败')
        loadingSong.value = false
      })
    })

    ws.setOnKaraokeRoomStart(data => {
      if (roomOpen.value && Number(data.song.id) === Number(song.value?.id)) applyTimeline({ ...data, state: 'singing' })
    })
    ws.setOnKaraokeRoomPaused(data => {
      if (roomOpen.value && song.value) applyTimeline({ ...data, state: 'paused' })
    })
    ws.setOnKaraokeRoomResumed(data => {
      if (roomOpen.value && song.value) applyTimeline({ ...data, state: 'singing' })
    })
    ws.setOnKaraokeRoomSeeked(data => {
      if (roomOpen.value && song.value) applyTimeline({ ...data, state: 'singing' })
    })

    ws.setOnKaraokeRoomEnded((data) => {
      if (!roomOpen.value) return
      finalizeScore()
      resetSong()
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
      if (!roomOpen.value) return
      openingRoom = false
      showKaraokeError(data.msg || 'K 歌操作失败')
      if (takeSeatLoading.value && !mySeat.value) {
        ws.karaokeRoomOpen(false)
        destroyAudio()
        handleResync()
        return
      }
      if (data.code === 'seat_taken' || data.code === 'busy' || data.code === 'invite_required') {
        ws.karaokeRoomQuery()
      }
    })

    ws.setOnKaraokeSyncAck((data) => {
      if (!roomOpen.value || !engine) return
      clock.addSample(data.t1, data.t2, data.t3, Date.now())
      syncQuality.value = clock.quality
    })

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible' || !roomOpen.value) return
        const ctx = audioCtx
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
    linkReady,
    backingOffsetMs,
    setBackingOffset,
    followFirstSeat,
    retryPeer,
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
    directMonitor,
    setDirectMonitor,
    invitation,
    audienceStatus,
    singerLevels,
    monitorOn,
    remoteVolume,
    remoteLevel,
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
    songLoadingMore,
    songHasMore,
    songManageUrl,
    // 方法
    bindEvents,
    enterRoom,
    exitRoom,
    takeSeat,
    leaveSeat,
    inviteSinger,
    declineInvitation,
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
    loadMoreSongs,
  }
})
