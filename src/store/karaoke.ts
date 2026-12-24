import { defineStore } from 'pinia'
import { ref, computed, shallowRef, watch } from 'vue'
import { v2Toast as message } from '@/v2/composables/useV2Feedback'
import { useWebSocketStore } from '@/store/websocket'
import { useVoiceCallStore } from '@/store/voiceCall'
import { useUserStore } from '@/store/user'
import { KaraokeEngine, type MonitorTone } from '@/audio/karaokeEngine'
import { KaraokePeer } from '@/audio/karaokePeer'
import { ClockSync } from '@/audio/clockSync'
import { parseLrc, findLineIndex, lineCharProgress, type LrcLine } from '@/audio/lrc'
import { collectMicDiagnostic, reportMicDiagnostic } from '@/utils/micDiagnostics'
import {
  isIOSDevice,
  lowLatencyInput,
  MONITOR_BUFFER_SECONDS,
  setKaraokeSession,
  audioSessionType,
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
  const reverb = ref<ReverbPreset>('off')
  const accompVolume = ref(0.6)
  const monitorVolume = ref(0.8)
  const monitorOn = ref(false)
  const monitorTone = ref<MonitorTone>('direct')
  const compatibility = ref(true)
  const canSelectSession = isIOS && 'audioSession' in navigator
  const skipIntro = ref(true)
  const remoteVolume = ref(1.4)
  const invitation = ref<KaraokeRoomStateResponse['invitation']>(null)
  const audienceStatus = ref<KaraokePeerState>('idle')
  const singerLevels = shallowRef<Record<number, number>>({})
  const headphones = ref(false)
  const speakerOutput = ref(false)
  const confirmHeadphones = ref(false)
  const roomSilent = ref(false)
  let locallyMuted = false
  let routeChange = 0
  let requestedRaw = false
  const headsetLabel = /耳机|耳麦|headphones?|headset|earbuds?|earphones?|airpods|earpods/i

  function syncLocalAudio() {
    const track = micStream?.getAudioTracks()[0]
    const off = locallyMuted || muted.value || track?.readyState !== 'live'
    // 申请麦位时发送和监听均已关闭。避免对刚启动的 iOS 采集做一次额外停启。
    if (track && (mySeat.value || !takeSeatLoading.value) && track.enabled !== !off) track.enabled = !off
    engine?.setSendMuted(off)
    if (off) vocalLevel.value = 0
    const active = !off && headphones.value
      && monitorPreferred && !roomSilent.value
    if (active !== monitorOn.value) {
      monitorOn.value = active
      engine?.setMonitorVolume(active ? monitorVolume.value : 0)
    }
    if (off) confirmHeadphones.value = false
  }

  function captureOptions(raw: boolean): MediaTrackConstraints {
    return {
      ...lowLatencyInput(),
      echoCancellation: !raw,
      noiseSuppression: !raw,
      autoGainControl: false,
      channelCount: 1,
      sampleRate: audioCtx?.sampleRate || 48000,
    }
  }

  // 只看当前轨与默认输出。Android 枚举出的 Headset earpiece 也可能只是可选的听筒。
  async function checkAudioRoute(changed = false) {
    const track = micStream?.getAudioTracks()[0]
    if (!track) return
    const seq = ++routeChange
    if (changed) {
      speakerOutput.value = true
      headphones.value = false
      confirmHeadphones.value = false
      syncLocalAudio()
    }
    const devices = await navigator.mediaDevices.enumerateDevices?.().catch(() => []) || []
    if (seq !== routeChange || track !== micStream?.getAudioTracks()[0]) return
    const output = devices.find(d => d.kind === 'audiooutput' && d.deviceId === 'default')?.label || ''
    const speaker = /speaker|扬声器|外放|earpiece/i.test(output)
    speakerOutput.value = speaker
    const currentId = track.getSettings().deviceId
    const inputStillPresent = changed && !!currentId && devices.some(device =>
      device.kind === 'audioinput' && device.deviceId === currentId && headsetLabel.test(device.label))
    const headset = !speaker && (headsetLabel.test(output)
      || ((!changed || inputStillPresent) && !/earpiece|speaker/i.test(track.label) && headsetLabel.test(track.label)))
    await setAudioRoute(track, headset, seq)
  }

  async function setAudioRoute(track: MediaStreamTrack, headset: boolean, seq: number) {
    const actual = track.getSettings()
    if (requestedRaw !== headset || actual.echoCancellation === headset
      || (headset && (actual.noiseSuppression || actual.autoGainControl))) {
      try {
        await track.applyConstraints(captureOptions(headset))
        requestedRaw = headset
      } catch { /* 不支持动态采集参数时仍由本地开关阻止外放耳返 */ }
    }
    if (seq !== routeChange || track !== micStream?.getAudioTracks()[0]) return
    headphones.value = headset
    if (canSelectSession) setKaraokeSession(headset && compatibility.value)
    engine?.setHeadphones(headset)
    const latency = (track.getSettings() as { latency?: number }).latency
    inputLatencyMs = Math.min(300, Math.max(0, (latency || 0) * 1000))
    syncLocalAudio()
    if (mySeat.value) traceAudio('route', 800)
  }

  function onDeviceChange() {
    void checkAudioRoute(true)
  }

  async function enableWithHeadphones() {
    const track = micStream?.getAudioTracks()[0]
    if (!track || !mySeat.value || speakerOutput.value || muted.value || !confirmHeadphones.value) return
    confirmHeadphones.value = false
    monitorPreferred = true
    await setAudioRoute(track, true, ++routeChange)
    if (track === micStream?.getAudioTracks()[0]) saveMix()
  }

  let monitorPreferred = false
  let settingsKey = ''
  function volume(v: unknown, max: number, fallback: number) {
    return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : fallback
  }
  function readMix() {
    settingsKey = myId.value ? 'karaoke:mix:' + myId.value : ''
    let prefs: Record<string, unknown> = {}
    try { prefs = JSON.parse(localStorage.getItem(settingsKey) || '{}') || {} } catch {}
    accompVolume.value = volume(prefs.backing, 1.5, 0.6)
    remoteVolume.value = volume(prefs.voice, 3, 1.4)
    monitorVolume.value = volume(prefs.monitor, 1.5, 0.8)
    monitorPreferred = typeof prefs.enabled === 'boolean' ? prefs.enabled : isIOS
    monitorTone.value = prefs.tone === 'warm' || prefs.tone === 'studio'
      ? prefs.tone : prefs.direct === false ? 'studio' : 'direct'
    // 2.4.12 的默认录放导致部分 iPhone 耳返静音，恢复已验证过的耳机播放模式。
    // 新字段只保存用户此后明确选择的模式，旧默认 false 不再覆盖修复。
    compatibility.value = prefs.iosSessionMode !== 'record'
    skipIntro.value = prefs.skipIntro !== false
    // 旧版会把默认 KTV 连同普通音量自动保存，只有明确选过的效果才自动恢复。
    reverb.value = prefs.effectSelected === true && (['ktv', 'small', 'hall', 'studio'] as unknown[]).includes(prefs.reverb)
      ? prefs.reverb as ReverbPreset : 'off'
  }
  function saveMix() {
    if (!settingsKey || settingsKey !== 'karaoke:mix:' + myId.value) return
    try {
      localStorage.setItem(settingsKey, JSON.stringify({
        backing: accompVolume.value, voice: remoteVolume.value, monitor: monitorVolume.value,
        enabled: monitorPreferred, tone: monitorTone.value, iosSessionMode: compatibility.value ? 'playback' : 'record',
        skipIntro: skipIntro.value, reverb: reverb.value, effectSelected: true,
      }))
    } catch { /* 无持久化权限时保留当前会话设置 */ }
  }
  function setMonitorTone(tone: MonitorTone) {
    monitorTone.value = tone
    engine?.setMonitorTone(tone)
    saveMix()
    traceAudio('tone', 500)
  }

  function setCompatibility(enabled: boolean) {
    if (!canSelectSession || !headphones.value || !mySeat.value || !audioCtx) return
    if (!setKaraokeSession(enabled)) return showKaraokeError('当前浏览器无法切换音频模式')
    compatibility.value = enabled
    saveMix()
    void resumeAudioContext(audioCtx).catch(() => { audioBlocked.value = true })
    traceAudio('session', 800)
  }

  function toggleSkipIntro() {
    skipIntro.value = !skipIntro.value
    saveMix()
  }

  const remoteLevel = ref(0)
  let meterTimer: ReturnType<typeof setInterval> | null = null
  const backingOffsetMs = ref(0)
  const followingFirst = ref(false)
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
  let inputLatencyMs = 0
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
  let timingTimer: ReturnType<typeof setInterval> | null = null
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
    cancelAnchor?.()
    clearTimeout(diagnosticTimer)
    if (timingTimer) clearInterval(timingTimer)
    timingTimer = null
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

  function audioSnapshot() {
    const ctx = audioCtx
    const track = micStream?.getAudioTracks()[0]
    const settings = track?.getSettings() as (MediaTrackSettings & { latency?: number }) | undefined
    const ms = (sec?: number) => sec != null && Number.isFinite(sec) ? Math.round(sec * 10000) / 10 : null
    const stamp = ctx?.getOutputTimestamp?.()
    const age = stamp?.performanceTime ? performance.now() - stamp.performanceTime : Infinity
    const outputQueue = ctx && stamp?.contextTime && stamp.contextTime > 0 && age >= 0 && age < 250
      ? Math.round((ctx.currentTime - stamp.contextTime) * 1000 - age) : null
    const elapsed = trackStart ? clock.serverNow() - trackStart : null
    return {
      version: '2.4.13', room: roomId.value, seat: mySeat.value?.seat ?? 0,
      phase: phase.value, song: song.value?.id, epoch: trackStart,
      session: audioSessionType(), context: ctx?.state, sampleRate: ctx?.sampleRate,
      inputRate: settings?.sampleRate, channels: settings?.channelCount,
      captureMs: ms(settings?.latency), baseMs: ms(ctx?.baseLatency), outputMs: ms(ctx?.outputLatency),
      outputQueueMs: outputQueue, inputLive: track?.readyState, inputEnabled: track?.enabled,
      inputMuted: track?.muted, ec: settings?.echoCancellation, ns: settings?.noiseSuppression,
      agc: settings?.autoGainControl, headphones: headphones.value,
      monitor: monitorOn.value ? monitorTone.value : 'off', monitorVolume: monitorVolume.value,
      muted: muted.value, reverb: reverb.value, backingVolume: accompVolume.value,
      audioGraph: engine?.diagnosticAudio(),
      source: engine?.playbackMode, playbackMs: engine?.isStarted ? Math.round(engine.currentPosition() * 1000) : null,
      timelineMs: elapsed === null ? null : Math.round(trackOffset + elapsed),
      offsetMs: trackOffset, shownMs: positionMs.value,
      mixDelayMs, playbackAnchorMs: Math.round(playbackAnchorMs), manualMs: backingOffsetMs.value,
      followingFirst: followingFirst.value, peer: peerState.value, audience: audienceStatus.value,
    }
  }

  // 只在关键事件采样，不上传 PCM、歌词、逐帧电平或设备标识。
  let diagnosticTimer: ReturnType<typeof setTimeout> | undefined
  function traceAudio(event: string, delay = 0) {
    if (!engine || !roomOpen.value) return
    if (delay) {
      clearTimeout(diagnosticTimer)
      diagnosticTimer = setTimeout(() => traceAudio(event), delay)
      return
    }
    try {
      void reportMicDiagnostic('karaoke-' + event, JSON.stringify(audioSnapshot()))
    } catch { /* 设备不支持诊断字段时仍照常播放 */ }
  }

  async function showMicDiagnostic(error?: any, action = 'manual') {
    micLog.value = await collectMicDiagnostic(action, error, {
      inIframe, inApp: inAppBrowser, ...audioSnapshot(),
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
        if (mySeat.value) traceAudio('interrupted')
        audioBlocked.value = true
      } else {
        if (mySeat.value) traceAudio('running', 600)
        if (!trackStart || engine?.playing) audioBlocked.value = false
        if (waitingToSing) announceReady()
      }
    }
    if (context.state !== 'running') audioBlocked.value = true
    void resumeAudioContext(context).then(() => {
      if (audioCtx === context && context.state === 'running' && !trackStart) audioBlocked.value = false
    }).catch(() => { if (audioCtx === context) audioBlocked.value = true })
    engine.setMonitorTone(monitorTone.value)
    engine.setLocalSilent(roomSilent.value)
    engine.setAccompanimentVolume(accompVolume.value)
    engine.setReverb(reverb.value)
    engine.setSinging(isOnSeat.value && phase.value === 'singing')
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

      // iOS 保留有线耳机的首次低延迟采集，其他设备先按外放保护模式申请。
      requestedRaw = isIOS
      const fullConstraints = { audio: captureOptions(requestedRaw), video: false }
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

      const input = micStream.getAudioTracks()[0]
      if (!input || input.readyState !== 'live') return false
      input.addEventListener('ended', () => {
        if (!isCurrent() || input !== micStream?.getAudioTracks()[0]) return
        syncLocalAudio()
        if (mySeat.value) leaveSeat()
        showKaraokeError('麦克风已断开，请重新上麦')
      }, { once: true })
      await checkAudioRoute()
      if (!isCurrent()) return false
      const eng = ensureEngine()
      if (!eng) {
        destroyAudio()
        return false
      }
      void resumeAudioContext(eng.ctx).catch(() => { if (isCurrent()) audioBlocked.value = true })
      if (!isCurrent()) return false
      eng.setMicStream(micStream)
      navigator.mediaDevices.addEventListener?.('devicechange', onDeviceChange)
      syncLocalAudio()
      if (eng.ctx.state !== 'running') audioBlocked.value = true
      return true
    } finally {
      if (generation === audioGeneration) micRequestPending = false
    }
  }

  function destroyAudio() {
    audioGeneration++
    clearTimeout(diagnosticTimer)
    routeChange++
    navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange)
    headphones.value = false
    speakerOutput.value = false
    confirmHeadphones.value = false
    locallyMuted = false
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
    stopFollowing()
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
        if (document.visibilityState === 'visible') remoteLevel.value = peerSeat.value?.muted ? 0 : next.getLevel()
      }, 90)
      next.setRemoteVolume(receiveVolume(targetId))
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
  // 先等待主唱的播放器实际出声。中途进房也用同一轮 start_at，旧曲进度无效。
  const waitingForSinger = ref(false)
  let playbackAnchorMs = 0
  let cancelAnchor: (() => void) | null = null

  function waitForSinger(epoch: number, offset: number): Promise<number> {
    waitingForSinger.value = true
    const began = performance.now()
    return new Promise(resolve => {
      let timer: ReturnType<typeof setTimeout>
      const finish = (anchor: number) => {
        clearTimeout(timer)
        waitingForSinger.value = false
        cancelAnchor = null
        resolve(anchor)
      }
      cancelAnchor = () => finish(0)
      const poll = () => {
        if (trackStart !== epoch || mySeat.value || !roomOpen.value) return finish(0)
        const elapsed = clock.serverNow() - epoch
        const singer = seats.value.find(s => s.user_id && !s.muted) || seats.value.find(s => s.user_id)
        const pc = audienceLinks.get(Number(singer?.connection_id))?.pc
        const sample = pc?.playbackClock(epoch, offset + elapsed)
        if (sample && sample.position >= offset - 350) {
          // 主唱相对房间时钟落后多少，旁听端的播放起点就相应后移。
          return finish(Math.max(0, Math.min(3500, sample.at - sample.position)))
        }
        // 老客户端没有播放时钟，保留原有房间对时。已支持的设备在系统阻止播放时继续等。
        if (!pc?.hasPlaybackClock && elapsed >= 800 && performance.now() - began >= 1100) return finish(0)
        timer = setTimeout(poll, elapsed < -100 ? Math.min(250, -elapsed) : elapsed < 3500 ? 12 : 200)
      }
      poll()
    })
  }

  let mixDelayMs = 0
  let lastEstimate = 0
  let estimating = false
  function resetAlignment() {
    mixDelayMs = 0
    playbackAnchorMs = 0
    engine?.setBackingDelay(0)
    for (const link of audienceLinks.values()) link.pc?.setAlignmentDelay(0)
    lastEstimate = 0
  }

  function clearAudience() {
    for (const link of audienceLinks.values()) link.pc?.close()
    audienceLinks.clear()
    singerLevels.value = {}
    audienceStatus.value = 'idle'
    resetAlignment()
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
    if (!song.value || sending || !mine) {
      if (!followingFirst.value && mixDelayMs) {
        mixDelayMs = 0
        eng?.setBackingDelay(0)
      }
    } else if (!mixDelayMs) {
      // 首包到达前先留出一段播放余量，随后按实际收包统计平滑调整。
      mixDelayMs = 70
      eng?.setBackingDelay(mixDelayMs)
    }
    if (!eng || !roomId.value) return refreshAudienceStatus()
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
        if (!sending) next.setRemoteVolume(receiveVolume(link.uid))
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

  // 按同一首歌、同一轮起播采样，旁听者只接收。闭麦时不发本地电平。
  function sampleTimeline(elapsed: number) {
    if (!engine?.playing || elapsed < 0) return
    const now = trackOffset + elapsed
    const sending = !!mySeat.value && !mySeat.value.muted
    const meter = sending ? engine.sendMeter.read() : null
    const audible = engine.currentPosition() * 1000 - outputLeadMs(engine.ctx) - mixDelayMs
    const position = audible - inputLatencyMs - 6
    if (mySeat.value && audible >= trackOffset - 350) {
      const cue = Math.max(trackOffset, audible)
      peer?.sendPlaybackClock(trackStart, now, cue)
      for (const link of audienceLinks.values()) link.pc?.sendPlaybackClock(trackStart, now, cue)
    }
    peer?.sampleTiming(trackStart, now, position, meter)
    for (const link of audienceLinks.values()) link.pc?.sampleTiming(trackStart, now, position, meter)
  }

  async function alignPlayback() {
    const leader = mySeat.value?.seat === 2 ? peer : null
    if (estimating || waitingForSinger.value || !engine?.playing || performance.now() - lastEstimate < 900) return
    if (mySeat.value ? (!leader || !followingFirst.value) : !audienceLinks.size) return
    estimating = true
    lastEstimate = performance.now()
    const epoch = trackStart
    const generation = playGeneration
    const now = trackOffset + clock.serverNow() - epoch
    try {
      if (leader) {
        const lag = await leader.estimateSongLag(epoch, now)
        if (generation !== playGeneration || leader !== peer || !followingFirst.value || lag === null || !engine) return
        const target = Math.max(0, Math.min(2500, Math.round(lag - playbackAnchorMs)))
        if (Math.abs(target - mixDelayMs) >= 45) {
          mixDelayMs = target
          engine.setBackingDelay(target)
        }
        return
      }
      const estimates = await Promise.all([...audienceLinks.entries()].map(async ([id, link]) => ({
        id, link, lag: await link.pc?.estimateSongLag(epoch, now),
      })))
      if (generation !== playGeneration || mySeat.value || !engine) return
      const valid = estimates.filter(x => Number.isFinite(x.lag) && audienceLinks.get(x.id) === x.link
        && seats.value.some(seat => seat.user_id === x.link.uid && !seat.muted))
      if (!valid.length) return
      // 人声可能领先也可能落后，按最慢的声部对齐。保留手动微调，并过滤小抖动。
      const slow = Math.min(3500, Math.max(0, ...valid.map(x => x.lag!)))
      // 计入本机实际起播误差，避免把播放器本就有的延迟补第二次。
      const localLag = trackOffset + clock.serverNow() - epoch + outputLeadMs(engine.ctx)
        + backingOffsetMs.value - engine.currentPosition() * 1000
      const extra = Math.min(3000, Math.max(0, slow - localLag))
      if (Math.abs(extra - mixDelayMs) >= 75) {
        mixDelayMs = Math.round(extra)
        engine.setBackingDelay(mixDelayMs)
      }
      for (const { link, lag } of valid) link.pc?.setAlignmentDelay(valid.length === 1 ? 0 : slow - lag!)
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
    stopFollowing()
    playGeneration++
    loadGeneration++
    trackStart = 0
    waitingToSing = false
    prepared = null
    timeline = null
    loadingSong.value = false
    resetAlignment()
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
    roomSilent.value = false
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
    // 在上麦手势内先启动渲染时钟，避免音频输入先启动并累积待播放样本。
    if (!ensureEngine()) return showKaraokeError('音频引擎初始化失败')
    takeSeatLoading.value = true
    const generation = audioGeneration
    const inviteId = invitation.value?.to === myId.value ? invitation.value.id : undefined
    const ok = await ensureMic().catch(() => false)
    if (generation !== audioGeneration) return
    if (!ok || !linkReady.value || !useWebSocketStore().karaokeRoomSeat('take', seat, undefined, inviteId)) {
      if (!ok && engine && peerSeat.value && !micStream) {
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
    const sent = useWebSocketStore().karaokeRoomMic(next)
    if (!sent && !next) return showKaraokeError('连接恢复后再开麦')
    locallyMuted = next
    me.muted = next
    syncLocalAudio()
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
    useWebSocketStore().karaokeRoomSong(songId, skipIntro.value)
  }

  function addToQueue(songId: number) {
    if (!mySeat.value) {
      message.warning('请先上麦')
      return
    }
    useWebSocketStore().karaokeRoomQueue('add', songId, skipIntro.value)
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
    if (useWebSocketStore().karaokeRoomReady(song.value?.id)) waitingToSing = false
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
        for (const link of audienceLinks.values()) link.pc?.flushAlignment()
        stopPositionLoop()
      }
      trackStart = 0
      trackOffset = Number(next.position_ms ?? next.offset_ms ?? 0)
      phase.value = 'paused'
      positionMs.value = Number(next.position_ms ?? next.offset_ms ?? 0)
      updateLyrics()
      traceAudio('paused', 300)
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
    if (trackStart && trackStart !== startAt) {
      for (const link of audienceLinks.values()) link.pc?.flushAlignment()
    }
    if (!mySeat.value) {
      mixDelayMs = 70
      activeEngine.setBackingDelay(mixDelayMs)
      for (const link of audienceLinks.values()) link.pc?.setAlignmentDelay(0)
    }
    trackStart = startAt
    trackOffset = offsetMs
    positionMs.value = offsetMs
    updateLyrics()
    clearCountdown()
    stopPositionLoop()
    const remaining = startAt - clock.serverNow()
    playbackAnchorMs = 0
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
      if (!mySeat.value) {
        activeEngine.pause()
        const anchor = await waitForSinger(startAt, offsetMs)
        if (generation !== playGeneration || activeEngine !== engine) return
        playbackAnchorMs = anchor
      }
      const advance = outputLeadMs(context) + backingOffsetMs.value
      const when = context.currentTime + (startAt + playbackAnchorMs - clock.serverNow() - advance) / 1000
      await activeEngine.start(when, offsetMs / 1000)
      if (generation !== playGeneration) return
      if (!mySeat.value) return
      const elapsed = clock.serverNow() - startAt
      if (activeEngine.playing && elapsed >= 0) {
        // 以播放器首次真正起播的偏移为准，避免迟启动后又按原倒计时跳过前奏。
        if (!peerSeat.value) {
          playbackAnchorMs = Math.min(3500, Math.max(0,
            elapsed + offsetMs + advance - activeEngine.currentPosition() * 1000))
        }
        sampleTimeline(elapsed)
      }
    } catch {
      if (generation !== playGeneration) return
      clearCountdown()
      audioBlocked.value = true
    }
  }

  function setBackingOffset(value: number) {
    if (!Number.isFinite(value)) return
    stopFollowing()
    if (value === backingOffsetMs.value) return
    backingOffsetMs.value = Math.max(-2500, Math.min(2500, Math.round(value)))
    if (trackStart && (phase.value === 'singing' || phase.value === 'countdown')) {
      void scheduleStart(trackStart, trackOffset)
    }
  }

  function stopFollowing() {
    if (!followingFirst.value) return
    followingFirst.value = false
    mixDelayMs = 0
    engine?.setBackingDelay(0)
  }

  // 二麦可单向跟随一麦。双方互相追赶会让伴奏越来越慢。
  function followFirstSeat() {
    if (followingFirst.value) return stopFollowing()
    if (!peer || mySeat.value?.seat !== 2 || peerState.value !== 'connected') return
    if (backingOffsetMs.value) setBackingOffset(0)
    followingFirst.value = true
    lastEstimate = -Infinity
    void alignPlayback()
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
    if (!mySeat.value || !song.value || !Number.isFinite(value) || !['paused', 'singing', 'countdown'].includes(phase.value)) return
    if (!useWebSocketStore().karaokeRoomSeek(Math.max(0, Math.round(value)), song.value.id)) {
      showKaraokeError('未能同步进度，请在房间重连后重试')
    }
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
    let tracedStart = false
    let meterAt = 0
    let nextSample = 0
    let lead = engine ? outputLeadMs(engine.ctx) : 0
    timingTimer = setInterval(() => {
      if (!trackStart || (!peer && !audienceLinks.size) || phase.value !== 'singing') return
      const elapsed = clock.serverNow() - trackStart
      if (elapsed < nextSample) return
      nextSample = elapsed + (elapsed < 500 ? 35 : 145)
      sampleTimeline(elapsed)
      void alignPlayback()
    }, 40)
    const tick = () => {
      if (!engine) return
      const elapsed = clock.serverNow() - trackStart
      if (!tracedStart && elapsed >= 0 && engine.playing) {
        tracedStart = true
        traceAudio(trackOffset ? 'position' : 'start')
        traceAudio('playing', 3800)
      }
      const actual = engine.playing
        ? engine.currentPosition() * 1000 - lead : trackOffset
      positionMs.value = Math.round(Math.max(trackOffset, actual - mixDelayMs))
      if (elapsed >= meterAt) {
        meterAt = elapsed + 100
        if (!mySeat.value) {
          singerLevels.value = Object.fromEntries(Array.from(audienceLinks.values(), link =>
            [link.uid, receiveVolume(link.uid) ? link.pc?.getLevel() ?? 0 : 0]))
        }
        const remote = mySeat.value
          ? (peerSeat.value?.muted || !remoteVolume.value ? 0 : remoteLevel.value)
          : Math.max(0, ...Object.values(singerLevels.value))
        engine.balanceBacking(Math.max(remote, muted.value ? 0 : vocalLevel.value))
      }
      if (elapsed >= nextCheck && engine.ctx.state === 'running') {
        nextCheck = elapsed + 1000
        lead = outputLeadMs(engine.ctx)
        if (!mySeat.value) {
          const primary = seats.value.find(s => s.user_id && !s.muted) || seats.value.find(s => s.user_id)
          const cue = audienceLinks.get(Number(primary?.connection_id))?.pc?.playbackClock(trackStart, trackOffset + elapsed)
          if (cue && Math.abs(cue.at - cue.position - playbackAnchorMs) > 350) {
            playbackAnchorMs = Math.min(3500, Math.max(0, cue.at - cue.position))
          }
        }
        const expected = trackOffset + elapsed + lead + backingOffsetMs.value - playbackAnchorMs
        if (mySeat.value && (!peerSeat.value || mySeat.value.seat === 1)) {
          // 主唱实际播放器是时间基准，缓冲或设备漂移不能导致歌手被强制跳过歌词。
          if (engine.playing) {
            playbackAnchorMs = Math.max(0, trackOffset + elapsed + lead + backingOffsetMs.value
              - engine.currentPosition() * 1000)
          }
        } else if (engine.alignPosition(expected / 1000)) {
          traceAudio('drift-correction')
        }
        if (mySeat.value && engine.duration && engine.currentPosition() * 1000 >= engine.duration * 1000 - 50) {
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
  function receiveVolume(uid: number) {
    const seat = seats.value.find(s => Number(s.user_id) === uid)
    return roomSilent.value || !seat || seat.muted ? 0 : remoteVolume.value
  }

  function syncPlaybackVolumes() {
    if (peer && peerId) peer.setRemoteVolume(receiveVolume(peerId))
    if (!mySeat.value) {
      for (const link of audienceLinks.values()) link.pc?.setRemoteVolume(receiveVolume(link.uid))
    }
  }

  function toggleRoomSound() {
    roomSilent.value = !roomSilent.value
    engine?.setLocalSilent(roomSilent.value)
    syncLocalAudio()
    syncPlaybackVolumes()
  }

  function setRemoteVolume(value: number) {
    const safe = volume(value, 3, remoteVolume.value)
    remoteVolume.value = safe
    syncPlaybackVolumes()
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
    traceAudio('volume', 800)
    saveMix()
  }

  function toggleMonitor() {
    if (!mySeat.value || !engine || muted.value || roomSilent.value) return
    if (speakerOutput.value) return
    if (!headphones.value) {
      confirmHeadphones.value = !confirmHeadphones.value
      return
    }
    monitorPreferred = !monitorOn.value
    saveMix()
    syncLocalAudio()
    traceAudio('monitor', 500)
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

  watch([isOnSeat, phase], ([seated, state]) => {
    engine?.setSinging(seated && state === 'singing')
  }, { flush: 'sync' })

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
        if (locallyMuted) mySeat.value.muted = true
        syncLocalAudio()
      }
      if (previouslySeated && !mySeat.value && !takeSeatLoading.value) destroyAudio()
      if (!previouslySeated && mySeat.value) {
        const reschedule = trackStart && waitingForSinger.value
        const previousAnchor = playbackAnchorMs
        clearAudience()
        traceAudio('seat', 650)
        playbackAnchorMs = previousAnchor
        if (reschedule) void scheduleStart(trackStart, trackOffset)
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
      } else if (data.state === 'idle' && song.value) resetSong()
      const listening = !mySeat.value && peerSeat.value
        && data.listeners?.some(l => ws.isCurrentConnection(l.connection_id))
      if (listening && !engine) ensureEngine()
      if (!listening && !mySeat.value && !takeSeatLoading.value && engine && !song.value) destroyAudio()
      syncAudience(data.listeners)
      syncPeerFromSeats()
      syncPlaybackVolumes()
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
        if (locallyMuted && target) target.muted = true
        syncLocalAudio()
      } else syncPlaybackVolumes()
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
        if (ctx && ctx.state !== 'running') {
          audioBlocked.value = true
          void resumeAudioContext(ctx).catch(() => {})
        }
        if (ctx) traceAudio('foreground', 900)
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
    followingFirst,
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
    waitingForSinger,
    // 控制
    reverb,
    accompVolume,
    monitorVolume,
    monitorTone,
    setMonitorTone,
    compatibility,
    canSelectSession,
    setCompatibility,
    skipIntro,
    toggleSkipIntro,
    invitation,
    audienceStatus,
    singerLevels,
    monitorOn,
    confirmHeadphones,
    enableWithHeadphones,
    headphones,
    speakerOutput,
    roomSilent,
    toggleRoomSound,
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
