/**
 * 已读状态管理组合式函数
 * 使用 IntersectionObserver API 自动检测消息可见性并标记已读
 */
import { nextTick, watch } from 'vue'
import { useChatStore } from '@/store/chat'
import { useWebSocketStore } from '@/store/websocket'

export function useReadStatus(roomIdSource: () => number = () => 0) {
  const chatStore = useChatStore()
  const wsStore = useWebSocketStore()

  // IntersectionObserver 实例
  let messageObserver: IntersectionObserver | null = null

  const pendingReads = new Map<number, Set<number>>()
  const awaitingAck = new Map<number, Set<number>>()
  const sendingRooms = new Set<number>()

  let batchReadTimer: ReturnType<typeof setTimeout> | null = null
  const BATCH_READ_DELAY = 300 // 300ms 聚合窗口
  const ACK_TIMEOUT = 5000
  const READ_RETRY_DELAYS = [1000, 2000, 4000, 8000]
  const MAX_READ_BATCH_SIZE = 100
  const ackTimeoutTimers = new Map<number, ReturnType<typeof setTimeout>>()
  const retryReadTimers = new Map<number, ReturnType<typeof setTimeout>>()
  const readRetryCounts = new Map<number, number>()
  const inFlightBatches = new Map<number, { requestId: string; ids: Set<number> }>()
  let readBatchSequence = 0

  const activeRoomId = () => Number(roomIdSource()) || 0

  const isMessageForRoom = (messageId: number, roomId: number) => {
    const message = chatStore.messages.find(m => Number(m.id) === messageId)
    if (!message) return true
    return !message.roomId || Number(message.roomId) === roomId
  }

  const addQueuedIds = (queue: Map<number, Set<number>>, roomId: number, ids: number[]) => {
    if (!queue.has(roomId)) queue.set(roomId, new Set())
    const roomIds = queue.get(roomId)!
    ids.forEach(id => roomIds.add(id))
  }

  const clearAckTimeout = (roomId: number) => {
    const timeout = ackTimeoutTimers.get(roomId)
    if (timeout) clearTimeout(timeout)
    ackTimeoutTimers.delete(roomId)
  }

  const armAckTimeout = (roomId: number, requestId: string) => {
    clearAckTimeout(roomId)
    const timeout = setTimeout(() => {
      ackTimeoutTimers.delete(roomId)
      const batch = inFlightBatches.get(roomId)
      if (batch?.requestId !== requestId) return

      inFlightBatches.delete(roomId)
      sendingRooms.delete(roomId)
      if (activeRoomId() !== roomId) return

      scheduleReadRetry(roomId)
    }, ACK_TIMEOUT)
    ackTimeoutTimers.set(roomId, timeout)
  }

  const clearRetryState = (roomId: number) => {
    clearAckTimeout(roomId)
    const retryTimer = retryReadTimers.get(roomId)
    if (retryTimer) clearTimeout(retryTimer)
    retryReadTimers.delete(roomId)
    readRetryCounts.delete(roomId)
    inFlightBatches.delete(roomId)
  }

  const scheduleReadRetry = (roomId: number) => {
    if (retryReadTimers.has(roomId)) return

    const retryCount = readRetryCounts.get(roomId) || 0
    const delay = READ_RETRY_DELAYS[Math.min(retryCount, READ_RETRY_DELAYS.length - 1)]
    const retryTimer = setTimeout(() => {
      retryReadTimers.delete(roomId)
      sendingRooms.delete(roomId)
      if (activeRoomId() !== roomId) return

      readRetryCounts.set(roomId, retryCount + 1)
      flushReadBatch()
    }, delay)
    retryReadTimers.set(roomId, retryTimer)
  }

  /**
   * 实际发送已读标记请求
   */
  const flushReadBatch = () => {
    // 连接恢复/回执驱动的即时 flush 可能早于 300ms 聚合定时器；先取消旧定时器，避免稍后重复发送同一批已读。
    if (batchReadTimer) {
      clearTimeout(batchReadTimer)
      batchReadTimer = null
    }
    const roomId = activeRoomId()
    if (!roomId || !wsStore.isAuthed || !wsStore.joinedThisSession
      || Number(wsStore.currentRoomId) !== roomId || sendingRooms.has(roomId)) return

    const queuedIds = Array.from(new Set([
      ...(pendingReads.get(roomId) || []),
      ...(awaitingAck.get(roomId) || []),
    ]))
    if (queuedIds.length === 0) return

    const retryTimer = retryReadTimers.get(roomId)
    if (retryTimer) clearTimeout(retryTimer)
    retryReadTimers.delete(roomId)

    const idsToSend = queuedIds.slice(0, MAX_READ_BATCH_SIZE)
    const remainingIds = queuedIds.slice(MAX_READ_BATCH_SIZE)

    pendingReads.delete(roomId)
    addQueuedIds(awaitingAck, roomId, idsToSend)
    if (remainingIds.length > 0) {
      addQueuedIds(pendingReads, roomId, remainingIds)
    }
    sendingRooms.add(roomId)
    const requestId = `${roomId}-${Date.now()}-${++readBatchSequence}`
    inFlightBatches.set(roomId, { requestId, ids: new Set(idsToSend) })

    if (wsStore.markMessagesAsRead(idsToSend, requestId)) {
      armAckTimeout(roomId, requestId)
    } else {
      inFlightBatches.delete(roomId)
      sendingRooms.delete(roomId)
      scheduleReadRetry(roomId)
    }
  }

  watch(
    [() => wsStore.isAuthed, () => wsStore.joinedThisSession, () => wsStore.currentRoomId, activeRoomId],
    ([authed, joined, joinedRoomId, roomId]) => {
      if (!authed || !joined) {
        sendingRooms.clear()
        ackTimeoutTimers.forEach(timeout => clearTimeout(timeout))
        ackTimeoutTimers.clear()
        inFlightBatches.clear()
        return
      }
      if (Number(joinedRoomId) === roomId) flushReadBatch()
    },
  )

  watch(() => wsStore.lastMarkReadSuccess, (event) => {
    const roomId = Number(event?.room_id)
    if (!roomId) return

    const awaiting = awaitingAck.get(roomId)
    const acceptedIds = event?.message_ids
    const rejectedIds = event?.rejected_ids
    if (awaiting && Array.isArray(acceptedIds)) {
      acceptedIds.forEach(id => awaiting.delete(Number(id)))
      if (Array.isArray(rejectedIds)) {
        rejectedIds.forEach(id => awaiting.delete(Number(id)))
      }
      if (awaiting.size === 0) awaitingAck.delete(roomId)
    } else if (awaiting && !Array.isArray(acceptedIds)) {
      awaitingAck.delete(roomId)
    }

    if (activeRoomId() === roomId) {
      acceptedIds?.forEach(id => chatStore.markMessageAsRead(Number(id)))
    }
    const currentBatch = inFlightBatches.get(roomId)
    const isCurrentBatch = !event?.request_id
      || !currentBatch
      || currentBatch.requestId === event.request_id
    if (!isCurrentBatch) return

    clearAckTimeout(roomId)
    inFlightBatches.delete(roomId)
    sendingRooms.delete(roomId)
    if (awaitingAck.get(roomId)?.size || pendingReads.get(roomId)?.size) {
      scheduleReadRetry(roomId)
    } else {
      clearRetryState(roomId)
    }
    if (pendingReads.get(roomId)?.size
      && ((Array.isArray(acceptedIds) && acceptedIds.length > 0)
        || (Array.isArray(rejectedIds) && rejectedIds.length > 0))) {
      flushReadBatch()
    }
  })

  // 同账号其它标签页已把这些消息标为已读：本地同步状态，并停止等待/重试这批回执
  watch(() => wsStore.lastRoomReadSync, (event) => {
    const roomId = Number(event?.room_id)
    const syncedIds = Array.isArray(event?.message_ids) ? event.message_ids.map(Number) : []
    if (!roomId || syncedIds.length === 0) return

    const awaiting = awaitingAck.get(roomId)
    const pending = pendingReads.get(roomId)
    syncedIds.forEach(id => {
      awaiting?.delete(id)
      pending?.delete(id)
    })
    if (awaiting?.size === 0) awaitingAck.delete(roomId)
    if (pending?.size === 0) pendingReads.delete(roomId)

    if (activeRoomId() === roomId) {
      syncedIds.forEach(id => chatStore.markMessageAsRead(id))
    }

    const batch = inFlightBatches.get(roomId)
    if (!batch || !syncedIds.some(id => batch.ids.has(id))) return
    if (awaitingAck.get(roomId)?.size) return

    clearAckTimeout(roomId)
    const retryTimer = retryReadTimers.get(roomId)
    if (retryTimer) clearTimeout(retryTimer)
    retryReadTimers.delete(roomId)
    readRetryCounts.delete(roomId)
    inFlightBatches.delete(roomId)
    sendingRooms.delete(roomId)
    if (pendingReads.get(roomId)?.size) flushReadBatch()
  })

  /**
   * 标记指定消息为已读（批量聚合版）
   */
  const markMessagesAsRead = (messageIds: number[]) => {
    if (!messageIds || messageIds.length === 0) return

    const roomId = activeRoomId()
    if (!roomId) return

    const retryTimer = retryReadTimers.get(roomId)
    if (retryTimer) clearTimeout(retryTimer)
    retryReadTimers.delete(roomId)

    const pending = pendingReads.get(roomId)
    const awaiting = awaitingAck.get(roomId)
    // 过滤掉已经标记过的消息
    const validIds = messageIds.filter(id => {
      if (!id || isNaN(id)) return false
      if (chatStore.isMessageRead(id)) return false
      if (pending?.has(id)) return false
      if (sendingRooms.has(roomId) && awaiting?.has(id)) return false
      if (!isMessageForRoom(id, roomId)) return false
      return true
    })

    if (validIds.length === 0) {
      if (!sendingRooms.has(roomId)
        && (awaiting?.size || pendingReads.get(roomId)?.size)) {
        scheduleReadRetry(roomId)
      }
      return
    }

    addQueuedIds(pendingReads, roomId, validIds)

    // 重置批量发送定时器
    if (batchReadTimer) {
      clearTimeout(batchReadTimer)
    }
    batchReadTimer = setTimeout(() => {
      batchReadTimer = null
      flushReadBatch()
    }, BATCH_READ_DELAY)
  }

  /**
   * 初始化 IntersectionObserver
   */
  const initObserver = (container: HTMLElement) => {
    // 清理旧的 observer
    if (messageObserver) {
      messageObserver.disconnect()
    }

    // 检查浏览器支持
    if (!('IntersectionObserver' in window)) {
      console.warn('[已读] 浏览器不支持 IntersectionObserver')
      return
    }

    if (!container) return

    messageObserver = new IntersectionObserver(
      (entries) => {
        // 只在页面可见时处理
        if (document.visibilityState !== 'visible') return

        const visibleUnreadIds: number[] = []
        const viewportHeight = window.innerHeight || document.documentElement.clientHeight

        entries.forEach((entry) => {
          if (!entry.isIntersecting) return

          const el = entry.target as HTMLElement
          const msgId = el.getAttribute('data-msg-id')
          if (!msgId) return

          const numericMsgId = Number(msgId)
          if (isNaN(numericMsgId)) return
          if (chatStore.isMessageRead(numericMsgId)) {
            // 已读后停止观察该元素
            messageObserver?.unobserve(el)
            return
          }

          // 查找消息数据，只处理别人的消息
          const msg = chatStore.messages.find(m => m.id == numericMsgId)
          if (!msg || msg.isOwn) {
            messageObserver?.unobserve(el)
            return
          }

          // 智能可见性判断：
          // 1. 元素可见比例超过 50%
          // 2. 或者元素高度超过视口高度的一半，且可见区域高度也超过视口高度的一半（针对超长消息）
          const isVisible = 
            entry.intersectionRatio >= 0.5 || 
            (entry.boundingClientRect.height > viewportHeight * 0.5 && entry.intersectionRect.height > viewportHeight * 0.5)

          if (isVisible) {

            visibleUnreadIds.push(numericMsgId)
            
            // 已读后停止观察该元素
            messageObserver?.unobserve(el)
          }
        })

        if (visibleUnreadIds.length > 0) {
          markMessagesAsRead(visibleUnreadIds)
        }
      },
      {
        root: container,
        rootMargin: '0px',
        threshold: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0] // 细粒度阈值，确保长消息在滚动过程中能触发可见性检查
      }
    )
  }

  /**
   * 观察新消息元素
   */
  const observeMessageElement = (msgId: number, container: HTMLElement) => {
    if (!messageObserver || !container) return

    nextTick(() => {
      const roomId = activeRoomId()
      if (!roomId || chatStore.isMessageRead(msgId) || !isMessageForRoom(msgId, roomId)) return
      const msg = chatStore.messages.find(m => Number(m.id) === msgId)
      if (!msg || msg.isOwn) return
      const el = container.querySelector(`[data-msg-id="${msgId}"]`)
      if (el) {
        messageObserver?.unobserve(el)
        messageObserver?.observe(el)
      }
    })
  }

  /**
   * 批量观察消息元素（高效版）
   */
  const observeMessages = (msgIds: number[], container: HTMLElement) => {
    if (!messageObserver || !container) return
    if (!msgIds || msgIds.length === 0) return

    nextTick(() => {
      const roomId = activeRoomId()
      if (!roomId) return
      msgIds.forEach(id => {
        // 二次检查是否已读
        if (chatStore.isMessageRead(id)) return
        if (!isMessageForRoom(id, roomId)) return
        
        // 只观察别人的消息 (Store lookup is cheap if we trust the store)
        const msg = chatStore.messages.find(m => Number(m.id) === Number(id))
        if (!msg || msg.isOwn) return

        const el = container.querySelector(`[data-msg-id="${id}"]`)
        if (el) {
          messageObserver?.unobserve(el)
          messageObserver?.observe(el)
        }
      })
    })
  }

  /**
   * 观察所有未读消息（加载消息后调用）
   */
  const observeAllUnreadMessages = (container: HTMLElement) => {
    if (!container) return

    nextTick(() => {
      const roomId = activeRoomId()
      if (!roomId || !container.isConnected) return
      const msgElements = container.querySelectorAll('[data-msg-id]')
      msgElements.forEach((el) => {
        const msgId = el.getAttribute('data-msg-id')
        if (!msgId) return

        const numericMsgId = Number(msgId)
        if (!Number.isFinite(numericMsgId) || numericMsgId <= 0) return
        if (chatStore.isMessageRead(numericMsgId) || !isMessageForRoom(numericMsgId, roomId)) {
          messageObserver?.unobserve(el)
          return
        }

        // 只观察别人的消息
        const msg = chatStore.messages.find(m => Number(m.id) === numericMsgId)
        if (!msg || msg.isOwn) {
          messageObserver?.unobserve(el)
          return
        }

        messageObserver?.unobserve(el)
        messageObserver?.observe(el)
      })
    })
  }

  /**
   * 页面恢复可见时主动核对当前视口内的未读消息。
   * IntersectionObserver 在后台挂起期间可能已错过交叉变化，不能只依赖它重新回调。
   */
  const rescanVisibleMessages = (container: HTMLElement) => {
    if (!container || !container.isConnected || document.visibilityState !== 'visible') return

    nextTick(() => {
      if (!container.isConnected || document.visibilityState !== 'visible') return
      const roomId = activeRoomId()
      if (!roomId) return
      const containerRect = container.getBoundingClientRect()
      if (containerRect.width <= 0 || containerRect.height <= 0) return

      const viewportHeight = window.innerHeight || document.documentElement.clientHeight
      const visibleIds: number[] = []
      container.querySelectorAll('[data-msg-id]').forEach(el => {
        const numericMsgId = Number((el as HTMLElement).getAttribute('data-msg-id'))
        if (!Number.isFinite(numericMsgId) || numericMsgId <= 0) return
        if (chatStore.isMessageRead(numericMsgId) || !isMessageForRoom(numericMsgId, roomId)) {
          messageObserver?.unobserve(el)
          return
        }
        const msg = chatStore.messages.find(m => Number(m.id) === numericMsgId)
        if (!msg || msg.isOwn) {
          messageObserver?.unobserve(el)
          return
        }

        const rect = el.getBoundingClientRect()
        if (rect.height <= 0) return
        const visibleTop = Math.max(rect.top, containerRect.top, 0)
        const visibleBottom = Math.min(rect.bottom, containerRect.bottom, viewportHeight)
        const visibleHeight = Math.max(0, visibleBottom - visibleTop)
        const ratio = visibleHeight / rect.height
        const isVisible = ratio >= 0.5
          || (rect.height > viewportHeight * 0.5 && visibleHeight > viewportHeight * 0.5)

        if (isVisible) {
          visibleIds.push(numericMsgId)
          messageObserver?.unobserve(el)
        } else {
          messageObserver?.unobserve(el)
          messageObserver?.observe(el)
        }
      })

      if (visibleIds.length > 0) markMessagesAsRead(visibleIds)
    })
  }

  /**
   * 清理 observer
   */
  const cleanup = () => {
    // 卸载/切页前尝试把已经进入聚合窗口的已读请求发出去，避免看完消息离开后仍残留未读。
    if (batchReadTimer) {
      clearTimeout(batchReadTimer)
      batchReadTimer = null
    }
    try {
      flushReadBatch()
    } catch {
      // 连接已关闭时无法发送，下面的清理逻辑会释放所有队列与定时器。
    }
    if (messageObserver) {
      messageObserver.disconnect()
      messageObserver = null
    }
    pendingReads.clear()
    awaitingAck.clear()
    sendingRooms.clear()
    ackTimeoutTimers.forEach(timeout => clearTimeout(timeout))
    ackTimeoutTimers.clear()
    retryReadTimers.forEach(timer => clearTimeout(timer))
    retryReadTimers.clear()
    readRetryCounts.clear()
    inFlightBatches.clear()
  }

  return {
    initObserver,
    observeMessageElement,
    observeMessages,
    observeAllUnreadMessages,
    rescanVisibleMessages,
    markMessagesAsRead,
    cleanup
  }
}
