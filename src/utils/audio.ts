/**
 * 音频处理工具函数
 */

/**
 * 获取音频时长
 * @param file 音频文件
 * @returns Promise<number> 音频时长（秒）
 */
export const decodeAudioDuration = async (blob: Blob): Promise<number> => {
  const Ctx = window.OfflineAudioContext || (window as any).webkitOfflineAudioContext
  if (!Ctx) throw new Error('当前浏览器无法读取音频时长')
  const ctx: OfflineAudioContext = new Ctx(1, 1, 44100)
  const buffer = await ctx.decodeAudioData(await blob.arrayBuffer())
  if (!Number.isFinite(buffer.duration) || buffer.duration <= 0) throw new Error('音频时长无效')
  return buffer.duration
}

export const getAudioDuration = (file: File): Promise<number> => {
  return new Promise((resolve, reject) => {
    const audio = document.createElement('audio')
    audio.preload = 'metadata'
    const url = URL.createObjectURL(file)
    let finished = false
    const cleanup = () => {
      clearTimeout(timeout)
      audio.onloadedmetadata = null
      audio.onerror = null
      audio.removeAttribute('src')
      audio.load()
      URL.revokeObjectURL(url)
    }
    const decode = () => {
      if (finished) return
      finished = true
      cleanup()
      decodeAudioDuration(file).then(resolve, reject)
    }
    const timeout = setTimeout(decode, 5000)
    audio.onloadedmetadata = () => {
      if (!Number.isFinite(audio.duration) || audio.duration <= 0) { decode(); return }
      finished = true
      const seconds = audio.duration
      cleanup()
      resolve(seconds)
    }

    audio.onerror = () => {
      decode()
    }

    audio.src = url
  })
}

/**
 * 验证音频文件
 * @param file 文件对象
 * @returns 验证结果
 */
export const validateAudioFile = (file: File): { valid: boolean; error?: string } => {
  // 检查文件类型
  const allowedTypes = [
    'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav',
    'audio/ogg', 'audio/aac', 'audio/mp4', 'audio/webm'
  ]
  if (!allowedTypes.includes(file.type.split(';')[0].trim())) {
    return {
      valid: false,
      error: '不支持的音频格式，请上传 MP3、WAV、OGG、AAC、M4A 或 WebM 格式的音频'
    }
  }

  // 检查文件大小（50MB）
  const maxSize = 50 * 1024 * 1024
  if (file.size > maxSize) {
    return {
      valid: false,
      error: '音频文件过大，最大支持 50MB'
    }
  }

  return { valid: true }
}
