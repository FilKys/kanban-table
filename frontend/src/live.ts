import type { Board } from './api'

export type LiveHandlers = {
  /** Ревизия, которую клиент уже показывает; уходит в каждом `watch`. */
  getRevision: () => number
  /** Полный снимок доски от сервера — доска подменяется целиком. */
  onSnapshot: (board: Board) => void
  /** Сокет закрыт: баннер отказа, доска не закрывается. */
  onDisconnect: () => void
  /** Соединение восстановлено: баннер отказа убирается. */
  onConnect: () => void
  /** Сервер отказал в подписке (доступ отозван): канал закрывается без повторов. */
  onDenied?: () => void
  /** Помощник начал или закончил менять доску: фраза «Это делает Брелло» над колонками. */
  onAssistant?: (active: boolean) => void
}

export type LiveConnection = { close: () => void }

type SnapshotMessage = { type: 'snapshot'; revision: number; board: Board }

type DeniedMessage = { type: 'denied' }

type AssistantMessage = { type: 'assistant'; active: boolean }

function socketUrl(): string {
  const schema = window.location.protocol === 'https:' ? 'wss' : 'ws'
  return `${schema}://${window.location.host}/ws`
}

/**
 * Подписка на живой канал /ws. Кука сессии уходит браузером сама.
 * После обрыва переподключается и снова шлёт `watch` с текущей ревизией:
 * сервер догоняет клиент снимком, если ревизия в базе ушла вперёд.
 */
export function connectLive(boardId: string, handlers: LiveHandlers): LiveConnection {
  let socket: WebSocket | null = null
  let reconnectTimer: number | null = null
  let closed = false
  let attempts = 0

  function scheduleReconnect() {
    if (closed) return
    const delay = Math.min(1000 * 2 ** attempts, 8000)
    attempts += 1
    reconnectTimer = window.setTimeout(connect, delay)
  }

  function connect() {
    if (closed) return
    socket = new WebSocket(socketUrl())
    socket.onopen = () => {
      attempts = 0
      socket?.send(JSON.stringify({ type: 'watch', boardId, revision: handlers.getRevision() }))
      // Соединение восстановлено — баннер отказа убирается сразу,
      // даже если ревизия равна и снимок по contracts/realtime.md не придёт.
      handlers.onConnect()
    }
    socket.onmessage = (event) => {
      const message = JSON.parse(String(event.data)) as Partial<SnapshotMessage> &
        Partial<DeniedMessage> &
        Partial<AssistantMessage>
      if (message.type === 'denied') {
        // Допуска больше нет: переподключение бессмысленно — закрываем канал окончательно.
        closed = true
        if (reconnectTimer !== null) window.clearTimeout(reconnectTimer)
        socket?.close()
        handlers.onDenied?.()
        return
      }
      if (message.type === 'assistant' && typeof message.active === 'boolean') {
        handlers.onAssistant?.(message.active)
        return
      }
      if (message.type === 'snapshot' && message.board) {
        handlers.onSnapshot(message.board)
      }
    }
    socket.onclose = () => {
      handlers.onDisconnect()
      scheduleReconnect()
    }
    socket.onerror = () => {
      socket?.close()
    }
  }

  connect()

  return {
    close() {
      closed = true
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer)
      if (socket) {
        socket.onclose = null
        socket.close()
      }
    },
  }
}
