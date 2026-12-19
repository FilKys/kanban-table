package com.brello.application

import com.brello.domain.AssistantDialog
import com.brello.domain.AssistantEntry
import com.brello.domain.DialogStatus
import com.brello.domain.EntryKind
import java.util.UUID

/** Вошедший человек, от имени которого помощник вызывает BoardService. */
data class Caller(
    val id: UUID,
    val login: String,
)

/** Настройки помощника, которые нужны сценарию; остальное (адрес, модель) знает адаптер. */
data class AssistantSettings(
    val contextTokens: Int,
    val maxConcurrent: Int,
    val queueLimit: Int,
)

/** Порт хранилища диалогов и ленты. */
interface AssistantStore {
    fun createDialog(
        userId: UUID,
        boardId: UUID? = null,
    ): AssistantDialog

    /**
     * Начало диалога первой репликой: [id] задаёт вызывающий; строка диалога, реплика user
     * и заголовок (пока он пуст) пишутся вместе, [text] непустой обязателен.
     */
    fun startDialog(
        id: UUID,
        userId: UUID,
        boardId: UUID?,
        text: String,
        title: String,
    ): AssistantDialog

    fun listDialogs(
        userId: UUID,
        status: DialogStatus,
        boardId: UUID? = null,
    ): List<AssistantDialog>

    /**
     * Поиск по своим диалогам полки: заголовок или текст записей человека, помощника и инструмента.
     * Маркер сжатия и скрытая сводка не ищутся; диалог с доской без допуска не входит.
     */
    fun searchDialogs(
        userId: UUID,
        status: DialogStatus,
        query: String,
    ): List<AssistantSearchRow>

    fun findDialog(dialogId: UUID): AssistantDialog?

    fun setStatus(
        dialogId: UUID,
        status: DialogStatus,
    )

    /** Задаёт заголовок, только пока он пустой. */
    fun setTitleIfBlank(
        dialogId: UUID,
        title: String,
    )

    fun setBoard(
        dialogId: UUID,
        boardId: UUID?,
    )

    fun setSummary(
        dialogId: UUID,
        summary: String?,
    )

    fun setPendingAction(
        dialogId: UUID,
        pendingAction: String?,
    )

    fun setPromptTokens(
        dialogId: UUID,
        promptTokens: Int,
    )

    /** Отмечает диалог прочитанным: пишет текущее время в last_read_at. */
    fun markRead(dialogId: UUID)

    fun appendEntry(
        dialogId: UUID,
        kind: EntryKind,
        body: String,
        toolName: String? = null,
        toolArgs: String? = null,
    ): AssistantEntry

    /** Лента диалога: по времени, затем по id. */
    fun listEntries(dialogId: UUID): List<AssistantEntry>
}

/** Строка выдачи поиска: компактная, без ленты и openBoardId. */
data class AssistantSearchRow(
    val dialogId: UUID,
    val title: String,
    val status: String,
    val boardId: UUID?,
    val boardName: String?,
    val snippet: String,
)

/** Вызов инструмента, как его прислала модель. */
data class ModelToolCall(
    val id: String,
    val name: String,
    val arguments: String,
)

/** Сообщение запроса к модели; [role]: system, user, assistant, tool. */
data class ModelMessage(
    val role: String,
    val content: String?,
    val toolCalls: List<ModelToolCall> = emptyList(),
    val toolCallId: String? = null,
)

/** Описание инструмента для модели; [parameters] — JSON Schema объекта. */
data class ToolSpec(
    val name: String,
    val description: String,
    val parameters: Map<String, Any?>,
)

/** Запрос к модели; без [tools] это просьба о сжатии, поле tools в тело не попадает. */
data class ModelRequest(
    val messages: List<ModelMessage>,
    val tools: List<ToolSpec>?,
)

/** Ответ модели: текст, вызовы инструментов и размер посылки в токенах. */
data class ModelReply(
    val content: String?,
    val toolCalls: List<ModelToolCall>,
    val promptTokens: Int?,
)

/** Модель не ответила или ответила неразборчиво. */
class ModelException(
    override val message: String,
    cause: Throwable? = null,
) : RuntimeException(message, cause)

/** Модель недоступна: ход не начат, реплика не записана. */
class ModelUnavailableException(
    override val message: String,
) : RuntimeException(message)

/** Очередь не приняла ход: реплика не записана, места ход не занял. */
class TurnRejectedException(
    override val message: String,
) : RuntimeException(message)

/** Порт локальной модели (OpenAI-совместимый chat completions). */
interface ModelClient {
    /** Открывается ли TCP к адресу модели; проверка перед постановкой хода в очередь. */
    fun isReachable(): Boolean

    /**
     * Один вызов модели. [onWire] получает тела как они ушли ("request") и как пришли ("response"),
     * чтобы журнал писал их целиком.
     */
    fun complete(
        request: ModelRequest,
        onWire: (direction: String, body: String) -> Unit,
    ): ModelReply

    /** Окно посылки загруженной модели; null — модель не сообщила. Ноль и отрицательное окном не считаются. */
    fun loadedContextTokens(): Int?
}

/** Привязка записи журнала к диалогу, человеку и ходу. */
data class LogContext(
    val dialogId: UUID,
    val login: String,
    val turnId: UUID,
)

/** Порт журнала посылок: тело пишется целиком, пароли в него не попадают. */
interface PromptLog {
    /** [direction]: request, response, tool_result или compact. */
    fun record(
        context: LogContext,
        direction: String,
        body: String,
    )

    fun failure(
        context: LogContext,
        message: String,
        cause: Throwable,
    )
}
