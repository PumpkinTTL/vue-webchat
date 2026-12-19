/**
 * 视频处理工具函数
 */

export interface VideoMetadata {
  duration: number
  width: number
  height: number
  thumbnail: File | null
}

const metadataCache = new WeakMap<File, Promise<VideoMetadata>>()

/**
 * 读取视频时长、分辨率和首帧封面。只读取本地 File/Blob，不上传或播放整段视频。
 * 某些 Safari 编解码器无法绘制 canvas 时仍会返回时长/尺寸，封面为 null，不影响发送。
 */
export const getVideoMetadata = (file: File): Promise<VideoMetadata> => {
  const cached = metadataCache.get(file)
  if (cached) return cached

  const pending = new Promise<VideoMetadata>((resolve, reject) => {
    const video = document.createElement('video')
    const objectUrl = URL.createObjectURL(file)
    let settled = false
    let metadataReady = false
    let loadTimer: ReturnType<typeof setTimeout> | null = null
    let coverTimer: ReturnType<typeof setTimeout> | null = null

    const cleanup = () => {
      if (loadTimer) clearTimeout(loadTimer)
      if (coverTimer) clearTimeout(coverTimer)
      loadTimer = null
      coverTimer = null
      video.onloadedmetadata = null
      video.onloadeddata = null
      video.onseeked = null
      video.onerror = null
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(objectUrl)
    }

    const finish = (metadata: VideoMetadata) => {
      if (settled) return
      settled = true
      cleanup()
      resolve(metadata)
    }

    const fail = () => {
      if (settled) return
      settled = true
      cleanup()
      reject(new Error('无法读取视频信息'))
    }

    video.preload = 'metadata'
    video.muted = true
    video.playsInline = true
    loadTimer = setTimeout(fail, 6000)

    video.onerror = fail
    video.onloadedmetadata = () => {
      if (settled || metadataReady) return
      metadataReady = true
      if (loadTimer) clearTimeout(loadTimer)
      loadTimer = null

      const rawDuration = Number(video.duration)
      const duration = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : 0
      const width = Number.isFinite(video.videoWidth) ? video.videoWidth : 0
      const height = Number.isFinite(video.videoHeight) ? video.videoHeight : 0
      const metadata: VideoMetadata = { duration, width, height, thumbnail: null }

      if (!width || !height || typeof document.createElement('canvas').toBlob !== 'function') {
        finish(metadata)
        return
      }

      let coverSettled = false
      const finishWithCover = (thumbnail: File | null) => {
        if (coverSettled || settled) return
        coverSettled = true
        finish({ ...metadata, thumbnail })
      }

      const captureFrame = () => {
        if (coverSettled || settled) return
        try {
          const scale = Math.min(1, 720 / Math.max(width, height))
          const canvas = document.createElement('canvas')
          canvas.width = Math.max(1, Math.round(width * scale))
          canvas.height = Math.max(1, Math.round(height * scale))
          const context = canvas.getContext('2d')
          if (!context) {
            finishWithCover(null)
            return
          }
          context.drawImage(video, 0, 0, canvas.width, canvas.height)
          canvas.toBlob(
            (blob) => finishWithCover(
              blob ? new File([blob], `video-cover-${Date.now()}.jpg`, { type: 'image/jpeg' }) : null
            ),
            'image/jpeg',
            0.82
          )
        } catch {
          finishWithCover(null)
        }
      }

      coverTimer = setTimeout(() => finishWithCover(null), 1800)
      const seekTarget = duration > 0.2 ? Math.min(0.25, duration / 2) : 0
      if (seekTarget <= 0) {
        if (video.readyState >= 2) captureFrame()
        else video.onloadeddata = captureFrame
        return
      }

      video.onseeked = captureFrame
      try {
        video.currentTime = seekTarget
      } catch {
        if (video.readyState >= 2) captureFrame()
        else video.onloadeddata = captureFrame
      }
    }

    video.src = objectUrl
  })

  metadataCache.set(file, pending)
  return pending
}

/**
 * 获取视频时长
 * @param file 视频文件
 * @returns Promise<number> 视频时长（秒）
 */
export const getVideoDuration = (file: File): Promise<number> => {
  return getVideoMetadata(file).then(metadata => Math.floor(metadata.duration))
}

/**
 * 格式化视频时长
 * @param seconds 秒数
 * @returns 格式化后的时长字符串（如 "1:23" 或 "12:34"）
 */
export const formatDuration = (seconds: number): string => {
  if (!seconds || seconds < 0) return '0:00'
  
  const minutes = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  
  return `${minutes}:${secs.toString().padStart(2, '0')}`
}

/**
 * 验证视频文件
 * @param file 文件对象
 * @returns 验证结果
 */
export const validateVideoFile = (file: File): { valid: boolean; error?: string } => {
  // 检查文件类型：MIME 或扩展名任一命中即通过
  // （部分浏览器对 .mp4 可能给出 video/x-m4v 或空 type，用扩展名兜底避免误拒）
  const allowedTypes = ['video/mp4', 'video/webm', 'video/ogg', 'video/quicktime', 'video/x-m4v']
  const allowedExts = ['mp4', 'webm', 'ogv', 'ogg', 'mov', 'm4v']
  const ext = (file.name.split('.').pop() || '').toLowerCase()
  if (!allowedTypes.includes(file.type) && !allowedExts.includes(ext)) {
    return {
      valid: false,
      error: '不支持的视频格式，请上传 MP4、WebM、OGG 或 MOV 格式的视频'
    }
  }
  
  // 检查文件大小（200MB）
  const maxSize = 200 * 1024 * 1024
  if (file.size > maxSize) {
    return {
      valid: false,
      error: '视频文件过大，最大支持 200MB'
    }
  }
  
  return { valid: true }
}
