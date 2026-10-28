export interface MicDiagnosticExtra {
  [key: string]: unknown
}

export async function collectMicDiagnostic(
  action: string,
  error?: any,
  extra?: MicDiagnosticExtra
): Promise<string> {
  const ua = navigator.userAgent || ''
  const isIOS = /iPhone|iPad|iPod/i.test(ua)
  const isSafari =
    isIOS &&
    /Version\//.test(ua) &&
    /Safari\//.test(ua) &&
    !/CriOS|FxiOS|EdgiOS|GSA|Qoder|Electron|MicroMessenger|QQ\//i.test(ua)

  let iframe = false
  try {
    iframe = window.self !== window.top
  } catch (e) {
    iframe = true
  }

  let standalone = false
  try {
    standalone =
      (navigator as any).standalone === true ||
      (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches)
  } catch (e) {}

  let permission = 'unknown'
  try {
    if (navigator.permissions?.query) {
      const status = await navigator.permissions.query({ name: 'microphone' as PermissionName })
      permission = status.state
    } else {
      permission = 'unsupported'
    }
  } catch (e: any) {
    permission = `query-failed:${e?.name || 'unknown'}`
  }

  let audioInputs = 'n/a'
  try {
    if (navigator.mediaDevices?.enumerateDevices) {
      const devices = await navigator.mediaDevices.enumerateDevices()
      const list = devices.filter((d) => d.kind === 'audioinput')
      audioInputs = list.length
        ? list.map((d) => d.label || '(label-unavailable)').join(' | ')
        : '(none)'
    }
  } catch (e: any) {
    audioInputs = `error:${e?.name || 'unknown'}`
  }

  const audioSession = (navigator as any).audioSession?.type || 'n/a'
  const lines = [
    `time: ${new Date().toISOString()}`,
    `action: ${action}`,
    `error: ${error ? `${error.name || 'Error'}: ${error.message || ''}` : '(none)'}`,
    `origin: ${location.origin}`,
    `secureContext: ${window.isSecureContext}`,
    `iframe: ${iframe}`,
    `standalone: ${standalone}`,
    `visibility: ${document.visibilityState} hasFocus: ${document.hasFocus()}`,
    `isIOS: ${isIOS} isSafari: ${isSafari}`,
    `mediaDevices: ${!!navigator.mediaDevices} getUserMedia: ${typeof navigator.mediaDevices?.getUserMedia}`,
    `permission: ${permission}`,
    `audioSession: ${audioSession}`,
    `audioInputs: ${audioInputs}`,
    `ua: ${ua}`,
  ]
  if (extra) {
    lines.push(`extra: ${JSON.stringify(extra)}`)
  }
  return lines.join('\n')
}

/** 把诊断日志上报到服务器，方便直接 tail 容器日志 */
export async function reportMicDiagnostic(action: string, log: string, error?: any): Promise<void> {
  try {
    let token = ''
    try {
      const raw = localStorage.getItem('userInfo')
      token = raw ? JSON.parse(raw)?.token || '' : ''
    } catch (e) {}
    await fetch('/api/log/mic', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        action,
        log,
        error: error ? `${error.name || 'Error'}: ${error.message || ''}` : '',
        origin: location.origin,
      }),
    })
  } catch (e) {
    // 日志上报失败不影响主流程
  }
}
