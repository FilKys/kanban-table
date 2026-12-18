package com.brello.adapter.realtime

import com.brello.adapter.rest.toResponse
import com.brello.application.BoardBroadcaster
import com.brello.application.BoardFilter
import com.brello.application.BoardService
import com.brello.domain.Board
import com.fasterxml.jackson.databind.ObjectMapper
import jakarta.annotation.PreDestroy
import org.apache.tomcat.websocket.WsSession
import org.springframework.context.annotation.Lazy
import org.springframework.stereotype.Component
import org.springframework.web.socket.CloseStatus
import org.springframework.web.socket.TextMessage
import org.springframework.web.socket.WebSocketSession
import org.springframework.web.socket.adapter.standard.StandardWebSocketSession
import org.springframework.web.socket.handler.TextWebSocketHandler
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Живой канал /ws по contracts/realtime.md. Принимает watch {boardId, revision},
 * регистрирует подписчика доски и отсылает снимок, если ревизия клиента отстала.
 * Реализует порт BoardBroadcaster: рассылает подписчикам доски свежий снимок
 * после каждой зафиксированной записи.
 *
 * Согласование ревизий: подписка, чтение снимка и приём задач рассылки идут
 * под локом на доску, поэтому параллельная запись не оставляет подписчика
 * на устаревшей ревизии и снимок не «откатывается».
 */
@Component
class BoardSocket(
    @Lazy private val boardService: BoardService,
    private val json: ObjectMapper,
) : TextWebSocketHandler(),
    BoardBroadcaster {
    /** Подписчики доски; сессия может смотреть только одну доску — последнюю из watch. */
    private val subscribers = ConcurrentHashMap<UUID, MutableSet<WebSocketSession>>()

    /** Пользователь сессии: из handshake-атрибутов, для отзыва допуска. */
    private val sessionUsers = ConcurrentHashMap<WebSocketSession, UUID>()

    /** Доски, на которых сейчас идёт ход помощника; меняется и читается под локом доски. */
    private val assistantBoards: MutableSet<UUID> = ConcurrentHashMap.newKeySet()

    /** Лок на доску: watch-подписка+снимок и boardChanged не перемешиваются. */
    private val locks = ConcurrentHashMap<UUID, Any>()

    /** Рассылка вне потока пишущего: однопоточный исполнитель, порядок задач сохраняется. */
    private val sender: ExecutorService =
        Executors.newSingleThreadExecutor { runnable ->
            Thread(runnable, "brello-board-broadcast").apply { isDaemon = true }
        }

    override fun afterConnectionEstablished(session: WebSocketSession) {
        // Ограничиваем блокирующую отправку таймаутом контейнера, чтобы отвалившийся
        // подписчик не держал поток рассылки до общего таймаута Tomcat.
        runCatching {
            val native =
                (session as? StandardWebSocketSession)?.nativeSession as? WsSession
            native?.userProperties?.put(BLOCKING_SEND_TIMEOUT, SEND_TIMEOUT_MS)
        }
    }

    override fun handleTextMessage(
        session: WebSocketSession,
        message: TextMessage,
    ) {
        val payload = runCatching { json.readTree(message.payload) }.getOrNull() ?: return
        if (payload["type"]?.asText() != "watch") return
        val boardId =
            runCatching { UUID.fromString(payload["boardId"]?.asText()) }.getOrNull() ?: return
        val requestedRevision =
            payload["revision"]?.takeIf { it.isNumber }?.asInt()
        val userId = session.attributes["userId"] as? UUID ?: return

        val lock = locks.computeIfAbsent(boardId) { Any() }
        synchronized(lock) {
            // Допуск решается до подписки: без доступа соединение не подписывается
            // и ведёт себя как неизвестная доска (contracts/access.md).
            val board =
                runCatching { boardService.readBoard(boardId, NO_FILTER, userId) }.getOrNull()
            if (board == null) {
                deny(session)
                return
            }

            // Подписка до чтения снимка: запись, зафиксированная параллельно,
            // разошлётся после коммита и не потеряется между снимком и подпиской.
            subscribers.values.forEach { it.remove(session) }
            subscribers.computeIfAbsent(boardId) { ConcurrentHashMap.newKeySet() }.add(session)
            sessionUsers[session] = userId

            // revision 0 — клиент ещё ничего не показывает, снимок нужен всегда;
            // равная ненулевая ревизия — снимок не шлётся (contracts/realtime.md).
            if (requestedRevision == null || requestedRevision <= 0 || requestedRevision < board.revision) {
                enqueue(session, snapshot(board))
            }

            // Страница открывает доску после create_board, когда ход помощника уже идёт:
            // новый подписчик узнаёт об этом сразу, а не при следующей смене состояния.
            if (boardId in assistantBoards) enqueue(session, assistantMessage(active = true))
        }
    }

    override fun afterConnectionClosed(
        session: WebSocketSession,
        status: CloseStatus,
    ) {
        subscribers.values.forEach { it.remove(session) }
        sessionUsers.remove(session)
    }

    /** Отзыв доступа: снимаем с доски сокеты отозванного пользователя и закрываем их. */
    override fun accessRevoked(
        boardId: UUID,
        userId: UUID,
    ) {
        val lock = locks.computeIfAbsent(boardId) { Any() }
        synchronized(lock) {
            subscribers[boardId].orEmpty().forEach { session ->
                if (sessionUsers[session] == userId) {
                    subscribers[boardId]?.remove(session)
                    sessionUsers.remove(session)
                    runCatching { session.close(CloseStatus.NORMAL) }
                }
            }
        }
    }

    /** Сообщение {"type":"assistant","active":…} подписчикам доски; порядок с снимками держит тот же исполнитель. */
    override fun assistantActive(
        boardId: UUID,
        active: Boolean,
    ) {
        val lock = locks.computeIfAbsent(boardId) { Any() }
        synchronized(lock) {
            if (active) assistantBoards.add(boardId) else assistantBoards.remove(boardId)
            val message = assistantMessage(active)
            subscribers[boardId].orEmpty().filter { it.isOpen }.forEach { enqueue(it, message) }
        }
    }

    private fun assistantMessage(active: Boolean): String = json.writeValueAsString(linkedMapOf("type" to "assistant", "active" to active))

    override fun boardChanged(boardId: UUID) {
        val lock = locks.computeIfAbsent(boardId) { Any() }
        synchronized(lock) {
            val current = subscribers[boardId].orEmpty().filter { it.isOpen }
            if (current.isEmpty()) return
            // Снимок читается в одной транзакции: ревизия и содержимое из одной ревизии.
            // Чтение через первого живого подписчика — у него есть допуск по построению.
            val reader = current.first()
            val board =
                runCatching { boardService.readBoard(boardId, NO_FILTER, sessionUsers[reader]!!) }.getOrNull() ?: return
            val message = snapshot(board)
            current.forEach { enqueue(it, message) }
        }
    }

    @PreDestroy
    fun shutdown() {
        sender.shutdown()
    }

    /** Отказ в подписке без допуска: клиент закрывает вид доски. */
    private fun deny(session: WebSocketSession) {
        subscribers.values.forEach { it.remove(session) }
        sessionUsers.remove(session)
        runCatching {
            synchronized(session) { session.sendMessage(TextMessage("""{"type":"denied"}""")) }
        }
        runCatching { session.close(CloseStatus.NORMAL) }
    }

    /** Тот же JSON, что отдаёт GET /api/boards/{id} без фильтра. */
    private fun snapshot(board: Board): String {
        val payload =
            linkedMapOf(
                "type" to "snapshot",
                "revision" to board.revision,
                "board" to board.toResponse(),
            )
        return json.writeValueAsString(payload)
    }

    /** Задача в очередь исполнителя; постановка под локом сохраняет порядок на доску. */
    private fun enqueue(
        session: WebSocketSession,
        payload: String,
    ) {
        if (session.isOpen) {
            sender.execute {
                runCatching {
                    synchronized(session) { session.sendMessage(TextMessage(payload)) }
                }
            }
        }
    }

    private companion object {
        val NO_FILTER = BoardFilter(assigneeId = null, assigneeNone = false, labelIds = emptyList())

        /** Свойство Tomcat: таймаут блокирующей отправки, мс. */
        const val BLOCKING_SEND_TIMEOUT = "org.apache.tomcat.websocket.BLOCKING_SEND_TIMEOUT"
        const val SEND_TIMEOUT_MS = 5_000L
    }
}
