package com.brello.application

import com.brello.domain.AssistantDialog
import com.brello.domain.AssistantEntry
import com.brello.domain.AssistantRules
import com.brello.domain.DialogStatus
import com.brello.domain.EntryKind
import com.fasterxml.jackson.databind.ObjectMapper
import jakarta.annotation.PreDestroy
import org.springframework.stereotype.Service
import java.time.Instant
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/** Диалог со лентой и состоянием хода — то, что отдаёт API. Сводка и отложенный вызов сюда не входят. */
data class DialogView(
    val dialog: AssistantDialog,
    val entries: List<AssistantEntry>,
    val turn: TurnView,
    val openBoardId: UUID?,
    val contextTokens: Int,
    /** Время последней реплики человека или Брелло; null, если таких реплик нет. */
    val lastMessageAt: Instant?,
    /** Есть ответ Брелло новее последнего открытия диалога. */
    val unread: Boolean,
)

/**
 * Сценарий помощника: диалоги, очередь ходов и цикл «модель — инструменты».
 * Вызывается без веб-сервера. Доской управляет только BoardService от имени человека.
 */
@Service
class AssistantService(
    private val store: AssistantStore,
    private val model: ModelClient,
    private val promptLog: PromptLog,
    private val boards: BoardService,
    private val broadcaster: BoardBroadcaster,
    private val tools: AssistantTools,
    private val settings: AssistantSettings,
    private val json: ObjectMapper,
) {
    private val executor: ExecutorService =
        Executors.newCachedThreadPool { runnable ->
            Thread(runnable, "brello-assistant-turn").apply { isDaemon = true }
        }

    private val gate = AssistantGate(settings.maxConcurrent, settings.queueLimit, executor)

    /** Доска, созданная помощником и ещё не показанная странице: одно чтение диалога её забирает. */
    private val openBoards = ConcurrentHashMap<UUID, UUID>()

    @PreDestroy
    fun shutdown() {
        executor.shutdown()
    }

    // ----- Диалоги -----

    /**
     * Диалог без доски или сразу привязанный к доске с допуском человека;
     * без допуска доска выглядит несуществующей. С непустым [text] реплика человека
     * пишется вместе со строкой диалога, и ход начинается сразу.
     */
    fun createDialog(
        caller: Caller,
        boardId: UUID? = null,
        text: String? = null,
    ): DialogView {
        if (text != null && text.isBlank()) throw ValidationException("Текст сообщения не может быть пустым")
        if (boardId != null && !boards.hasAccess(boardId, caller.id)) throw NotFoundException("Доска не найдена")
        if (text == null) return view(store.createDialog(caller.id, boardId))

        val id = UUID.randomUUID()
        if (!model.isReachable()) throw ModelUnavailableException("Модель недоступна")
        val admission = gate.admit(id)
        if (admission.state == TurnState.REJECTED) throw TurnRejectedException("Запрос отклонён")
        try {
            store.startDialog(
                id = id,
                userId = caller.id,
                boardId = boardId,
                text = text,
                title = text.trim().take(AssistantRules.TITLE_MAX),
            )
        } catch (e: Exception) {
            gate.abandon(id)
            throw e
        }
        gate.start(id) { runTurn(caller, id, confirm = false) }
        return view(store.findDialog(id) ?: throw NotFoundException("Диалог не найден"), turn = admission)
    }

    fun listDialogs(
        caller: Caller,
        archived: Boolean,
        boardId: UUID? = null,
    ): List<DialogView> {
        if (boardId != null && !boards.hasAccess(boardId, caller.id)) throw NotFoundException("Доска не найдена")
        return store
            .listDialogs(caller.id, if (archived) DialogStatus.ARCHIVED else DialogStatus.ACTIVE, boardId)
            .map { view(it) }
    }

    /** Поиск по своим диалогам полки; пустой или пробельный текст ничего не находит. */
    fun searchDialogs(
        caller: Caller,
        archived: Boolean,
        query: String,
    ): List<AssistantSearchRow> {
        val text = query.trim()
        if (text.isEmpty()) return emptyList()
        return store.searchDialogs(caller.id, if (archived) DialogStatus.ARCHIVED else DialogStatus.ACTIVE, text)
    }

    /**
     * Чтение одного диалога: перед ответом отмечает диалог прочитанным,
     * поэтому непрочитанным в этом ответе он уже не бывает.
     */
    fun getDialog(
        caller: Caller,
        dialogId: UUID,
    ): DialogView {
        own(caller, dialogId)
        store.markRead(dialogId)
        return view(store.findDialog(dialogId) ?: throw NotFoundException("Диалог не найден"), takeOpenBoard = true)
    }

    fun archive(
        caller: Caller,
        dialogId: UUID,
    ): DialogView = changeStatus(caller, dialogId, DialogStatus.ARCHIVED)

    fun restore(
        caller: Caller,
        dialogId: UUID,
    ): DialogView = changeStatus(caller, dialogId, DialogStatus.ACTIVE)

    /**
     * Принимает реплику и сразу возвращает состояние хода; модель зовётся позже, в фоне.
     * Недоступная модель и переполненная очередь реплику не записывают и места не занимают.
     */
    fun postMessage(
        caller: Caller,
        dialogId: UUID,
        text: String,
    ): DialogView {
        if (text.isBlank()) throw ValidationException("Текст сообщения не может быть пустым")
        val dialog = own(caller, dialogId)
        val confirm = dialog.pendingAction != null && isConfirmation(text)

        // Подтверждение удаления модель не зовёт, поэтому доступность модели ему не нужна.
        if (!confirm && !model.isReachable()) return view(dialog, turn = TurnView(TurnState.UNAVAILABLE))

        val admission = gate.admit(dialogId)
        if (admission.state == TurnState.REJECTED) return view(dialog, turn = admission)

        try {
            store.appendEntry(dialogId, EntryKind.USER, text)
            store.setTitleIfBlank(dialogId, text.trim().take(AssistantRules.TITLE_MAX))
        } catch (e: Exception) {
            gate.abandon(dialogId)
            throw e
        }
        gate.start(dialogId) { runTurn(caller, dialogId, confirm) }
        return view(own(caller, dialogId), turn = admission)
    }

    /**
     * Привязка открытой сессии к доске: свободный диалог получает доску с допуском человека,
     * уже привязанный доску не меняет; без допуска доска выглядит несуществующей.
     */
    fun bindBoard(
        caller: Caller,
        dialogId: UUID,
        boardId: UUID,
    ): DialogView {
        val dialog = own(caller, dialogId)
        if (!boards.hasAccess(boardId, caller.id)) throw NotFoundException("Доска не найдена")
        when (dialog.boardId) {
            boardId -> return view(dialog)
            null -> store.setBoard(dialogId, boardId)
            else -> throw ValidationException("Диалог уже привязан к другой доске")
        }
        return view(own(caller, dialogId))
    }

    private fun changeStatus(
        caller: Caller,
        dialogId: UUID,
        status: DialogStatus,
    ): DialogView {
        own(caller, dialogId)
        store.setStatus(dialogId, status)
        return view(own(caller, dialogId))
    }

    private fun own(
        caller: Caller,
        dialogId: UUID,
    ): AssistantDialog =
        store.findDialog(dialogId)?.takeIf { it.userId == caller.id }
            ?: throw NotFoundException("Диалог не найден")

    private fun view(
        dialog: AssistantDialog,
        turn: TurnView = gate.state(dialog.id),
        takeOpenBoard: Boolean = false,
    ): DialogView {
        val entries = store.listEntries(dialog.id)
        val lastReply = entries.lastOrNull { it.kind == EntryKind.ASSISTANT }
        val read = dialog.lastReadAt
        return DialogView(
            dialog = dialog,
            entries = entries,
            turn = turn,
            openBoardId = if (takeOpenBoard) openBoards.remove(dialog.id) else openBoards[dialog.id],
            contextTokens = model.loadedContextTokens() ?: settings.contextTokens,
            lastMessageAt =
                entries.lastOrNull { it.kind == EntryKind.USER || it.kind == EntryKind.ASSISTANT }?.createdAt,
            unread = lastReply != null && (read == null || lastReply.createdAt > read),
        )
    }

    private fun isConfirmation(text: String): Boolean = text.trim().equals(CONFIRM_WORD, ignoreCase = true)

    // ----- Ход -----

    private fun runTurn(
        caller: Caller,
        dialogId: UUID,
        confirm: Boolean,
    ) {
        val context = LogContext(dialogId, caller.login, UUID.randomUUID())
        var activeBoard: UUID? = null
        val activate: (UUID?) -> Unit = { boardId ->
            if (boardId != activeBoard) {
                activeBoard?.let { runCatching { broadcaster.assistantActive(it, false) } }
                activeBoard = boardId
                boardId?.let { runCatching { broadcaster.assistantActive(it, true) } }
            }
        }
        try {
            val dialog = store.findDialog(dialogId) ?: return
            activate(dialog.boardId)

            val pending = dialog.pendingAction
            if (pending != null) {
                store.setPendingAction(dialogId, null)
                if (confirm) {
                    executePending(caller, dialogId, pending, activate)
                    return
                }
                store.appendEntry(dialogId, EntryKind.ASSISTANT, "Удаление отменено.")
            }
            converse(caller, dialogId, context, activate)
        } catch (e: Exception) {
            promptLog.failure(context, "Ход диалога $dialogId не удался", e)
            runCatching { store.appendEntry(dialogId, EntryKind.ASSISTANT, "Ход не удался: ${e.message ?: "внутренняя ошибка"}") }
        } finally {
            activate(null)
        }
    }

    private fun converse(
        caller: Caller,
        dialogId: UUID,
        context: LogContext,
        activate: (UUID?) -> Unit,
    ) {
        val dialog = store.findDialog(dialogId) ?: return
        val messages = promptMessages(dialog, store.listEntries(dialogId)).toMutableList()
        var toolReplies = 0
        var replied = false
        try {
            while (true) {
                val reply =
                    model.complete(ModelRequest(messages, AssistantTools.SPECS)) { direction, body ->
                        promptLog.record(context, direction, body)
                    }
                replied = true
                reply.promptTokens?.let { store.setPromptTokens(dialogId, it) }

                if (reply.toolCalls.isEmpty()) {
                    val answer = reply.content?.takeIf { it.isNotBlank() } ?: "Модель не вернула ответа."
                    store.appendEntry(dialogId, EntryKind.ASSISTANT, answer)
                    return
                }
                if (toolReplies >= AssistantRules.MAX_TOOL_REPLIES) {
                    store.appendEntry(
                        dialogId,
                        EntryKind.ASSISTANT,
                        "Ход остановлен: достигнут предел в ${AssistantRules.MAX_TOOL_REPLIES} вызовов инструментов.",
                    )
                    return
                }
                toolReplies++
                reply.content?.takeIf { it.isNotBlank() }?.let { store.appendEntry(dialogId, EntryKind.ASSISTANT, it) }
                messages += ModelMessage("assistant", reply.content, reply.toolCalls)

                for (call in reply.toolCalls) {
                    if (call.name in AssistantTools.DELETE_TOOLS) {
                        askConfirmation(caller, dialogId, call)
                        return
                    }
                    val result = tools.execute(call.name, call.arguments, caller.id)
                    recordTool(dialogId, call.name, call.arguments, result)
                    promptLog.record(context, "tool_result", result.content)
                    messages += ModelMessage("tool", result.content, toolCallId = call.id)
                    result.boardId?.let { boardId ->
                        bindBoard(dialogId, boardId, result.createdBoard, activate)
                        if (result.createdBoard) openBoards[dialogId] = boardId
                    }
                }
            }
        } catch (e: ModelException) {
            promptLog.failure(context, "Модель не ответила в диалоге $dialogId", e)
            store.appendEntry(dialogId, EntryKind.ASSISTANT, "Не удалось получить ответ модели: ${e.message}")
        } finally {
            if (replied) checkWindow(dialogId, context)
        }
    }

    private fun askConfirmation(
        caller: Caller,
        dialogId: UUID,
        call: ModelToolCall,
    ) {
        val pending = json.createObjectNode().put("name", call.name).put("arguments", call.arguments)
        store.setPendingAction(dialogId, json.writeValueAsString(pending))
        store.appendEntry(dialogId, EntryKind.ASSISTANT, tools.confirmationQuestion(call.name, call.arguments, caller.id))
    }

    private fun executePending(
        caller: Caller,
        dialogId: UUID,
        pending: String,
        activate: (UUID?) -> Unit,
    ) {
        val node = json.readTree(pending)
        val name = node["name"].asText()
        val arguments = node["arguments"].asText()
        val result = tools.execute(name, arguments, caller.id)
        recordTool(dialogId, name, arguments, result)
        result.boardId?.let { boardId -> bindBoard(dialogId, boardId, createdBoard = false, activate) }
    }

    /**
     * Привязка диалога к доске: создание новой доски перепривязывает всегда;
     * чтение или правка другой доски — только пока привязки ещё нет.
     */
    private fun bindBoard(
        dialogId: UUID,
        boardId: UUID,
        createdBoard: Boolean,
        activate: (UUID?) -> Unit,
    ) {
        if (!createdBoard) {
            val current = store.findDialog(dialogId)?.boardId
            if (current != null) {
                activate(boardId)
                return
            }
        }
        store.setBoard(dialogId, boardId)
        activate(boardId)
    }

    private fun recordTool(
        dialogId: UUID,
        name: String,
        arguments: String,
        result: ToolResult,
    ) {
        val args = json.createObjectNode().put("arguments", arguments).put("result", result.content)
        store.appendEntry(dialogId, EntryKind.TOOL, result.feed, toolName = name, toolArgs = json.writeValueAsString(args))
    }

    // ----- Окно -----

    /**
     * После ответа модели: при заполнении окна на 80% и больше трёх репликах человека — сжатие
     * (его увидит следующий запрос); иначе окно занято правилами, и ход заканчивается с пояснением.
     */
    private fun checkWindow(
        dialogId: UUID,
        context: LogContext,
    ) {
        val dialog = store.findDialog(dialogId) ?: return
        val window = model.loadedContextTokens() ?: settings.contextTokens
        if (!AssistantRules.windowFull(dialog.promptTokens, window)) return
        val entries = store.listEntries(dialogId)
        if (entries.count { it.kind == EntryKind.USER } > AssistantRules.VERBATIM_TURNS) {
            compact(dialog, entries, context)
        } else {
            store.appendEntry(
                dialogId,
                EntryKind.ASSISTANT,
                "Контекстное окно занято правилами помощника, сжимать пока нечего. Увеличьте окно модели.",
            )
        }
    }

    /**
     * Сводка заменяет ходы старше двух последних: следующая реплика станет третьей,
     * и вместе с ней дословно уйдут три последних хода. Уже сжатое не пересказывается заново.
     */
    private fun compact(
        dialog: AssistantDialog,
        entries: List<AssistantEntry>,
        context: LogContext,
    ) {
        val turns = groupTurns(entries)
        val lastMarker = entries.indexOfLast { it.kind == EntryKind.MARKER }
        val summarizedTurns =
            if (lastMarker < 0) 0 else (entries.subList(0, lastMarker).count { it.kind == EntryKind.USER } - 2).coerceAtLeast(0)
        val upTo = turns.size - (AssistantRules.VERBATIM_TURNS - 1)
        if (upTo <= summarizedTurns) return

        val transcript =
            turns
                .subList(summarizedTurns, upTo)
                .flatten()
                .filter {
                    it.kind != EntryKind.MARKER
                }.joinToString("\n") { transcriptLine(it) }
        val previous = dialog.summary?.let { "Previous summary:\n$it\n\n" } ?: ""
        val request =
            ModelRequest(
                messages =
                    listOf(
                        ModelMessage("system", "Ты сжимаешь историю диалога помощника Брелло для его собственной памяти."),
                        ModelMessage(
                            "user",
                            "Summarize the earlier part of this dialog. Keep: the goal, ids and names of boards, " +
                                "columns and cards already created, and what is still not done.\n\n$previous$transcript",
                        ),
                    ),
                tools = null,
            )
        val reply =
            try {
                model.complete(request) { _, body -> promptLog.record(context, "compact", body) }
            } catch (e: ModelException) {
                promptLog.failure(context, "Сжатие диалога ${dialog.id} не удалось", e)
                return
            }
        val summary = reply.content?.takeIf { it.isNotBlank() } ?: return
        store.setSummary(dialog.id, summary)
        store.appendEntry(dialog.id, EntryKind.MARKER, AssistantRules.COMPACTED_MARKER)
    }

    // ----- Запрос к модели -----

    /**
     * Системный текст, сводка и ход за ходом. Без сводки в запрос идёт вся лента;
     * после сжатия — только три последних хода дословно.
     */
    private fun promptMessages(
        dialog: AssistantDialog,
        entries: List<AssistantEntry>,
    ): List<ModelMessage> {
        val turns = groupTurns(entries)
        val included = if (dialog.summary != null) turns.takeLast(AssistantRules.VERBATIM_TURNS) else turns
        val system = StringBuilder(systemPrompt(dialog))
        dialog.summary?.let { system.append("\n\nСводка ранней части диалога:\n").append(it) }
        val messages = mutableListOf(ModelMessage("system", system.toString()))
        included.flatten().forEach { entry ->
            when (entry.kind) {
                EntryKind.USER -> messages += ModelMessage("user", entry.body)
                EntryKind.ASSISTANT -> messages += ModelMessage("assistant", entry.body)
                EntryKind.TOOL -> messages += ModelMessage("assistant", transcriptLine(entry))
                EntryKind.MARKER -> Unit
            }
        }
        return messages
    }

    private fun systemPrompt(dialog: AssistantDialog): String {
        val base =
            "Ты — Брелло (по-английски Brello), помощник канбан-доски. Отвечай на языке человека. " +
                "Доску меняй только инструментами и не выдумывай идентификаторы: бери их из результатов инструментов. " +
                "Не утверждай, что карточка перенесена, создана или изменена, пока инструмент не вернул успешный результат; " +
                "если инструмент вернул ошибку — говори о неудаче, а не об успехе. " +
                "Метки карточки видны в результате search_cards. Цвет новой метки — только cyan, magenta, green или amber. " +
                "Тебе доступны только доски этого человека. Удаление выполняется только после подтверждения человека: " +
                "просто вызови инструмент удаления, система сама спросит. " +
                "Карточки не приходят с чтением и созданием доски: read_board и create_board отдают только колонки. " +
                "Карточки искать только инструментом search_cards. " +
                "Идентификатор карточки бери из результата поиска, идентификатор колонки назначения — из read_board, id не выдумывай. " +
                "При нескольких совпадениях не выбирай сам — уточни у человека, какую карточку имелось в виду. " +
                "Метки называй только из результата поиска. " +
                "Если человек просит создать карточку или изменить её и называет метки, сравни названные слова с каталогом: " +
                "если среди них нет ни одного слова, похожего на метку из каталога, " +
                "не вызывай ни list_labels, ни attach_label — создавай карточку без меток. " +
                "Слово, лишь похожее на название метки каталога (например «баг» рядом с «Багфикс»), меткой не считается: " +
                "не прикрепляй её и не создавай метку через create_label. " +
                "После успешного вызова create_card или patch_card для каждой метки каталога, совпавшей по смыслу, " +
                "сначала вызови list_labels без аргументов, затем для каждой метки каталога, совпавшей по смыслу, " +
                "вызови attach_label с cardId и labelId из результата list_labels; совпавшие метки из каталога прикрепляй все, " +
                "в том числе метки, сделанные самим человеком. " +
                "labelId не выдумывай — бери только из результата list_labels. " +
                "Пока attach_label не вернул успешный результат, не утверждай, что метка прикреплена. " +
                "Если похожего слова в каталоге нет, не создавай метку через create_label, " +
                "если человек прямо не просил её создать; без совпадения в каталоге метку не прикрепляй. " +
                "Карточки текущей или названной доски: вызови search_cards с boardId этой доски и пустым query — " +
                "пустой query с boardId возвращает все карточки доски, полный перечень. " +
                "Не утверждай, что карточек нет, пока этот перечень не пуст. " +
                "Если человек просит проставить метки уже лежащим карточкам по названию или описанию, " +
                "после перечня вызови list_labels и для каждой подходящей карточки attach_label с cardId и labelId из результатов; " +
                "id не выдумывай. Сопоставь название и описание каждой карточки доски с каталогом меток. " +
                "Без совпадения не создавай метку. " +
                "Если ход остановился по пределу вызовов, не утверждай полный успех и что все метки проставлены. " +
                "Сессии называй только те, что вернул инструмент search_dialogs: никаких чужих диалогов " +
                "и диалогов досок без допуска."
        val board =
            dialog.boardId?.let { boardId ->
                val name = runCatching { boards.readBoard(boardId, NO_FILTER, dialog.userId).name }.getOrNull()
                name?.let { " Текущая доска диалога: id $boardId, название «$it»." }
            }
        return base + (board ?: "")
    }

    /** Ход — реплика человека и все записи до следующей реплики; записи до первой реплики отбрасываются. */
    private fun groupTurns(entries: List<AssistantEntry>): List<List<AssistantEntry>> {
        val turns = mutableListOf<MutableList<AssistantEntry>>()
        entries.forEach { entry ->
            if (entry.kind == EntryKind.USER) turns += mutableListOf(entry) else turns.lastOrNull()?.add(entry)
        }
        return turns
    }

    private fun transcriptLine(entry: AssistantEntry): String =
        when (entry.kind) {
            EntryKind.USER -> "Человек: ${entry.body}"
            EntryKind.ASSISTANT -> "Брелло: ${entry.body}"
            EntryKind.MARKER -> ""
            EntryKind.TOOL -> {
                val details = entry.toolArgs?.let { runCatching { json.readTree(it) }.getOrNull() }
                if (details == null) {
                    "Инструмент ${entry.toolName}: ${entry.body}"
                } else {
                    "Инструмент ${entry.toolName}(${details["arguments"]?.asText()}) вернул ${details["result"]?.asText()}"
                }
            }
        }

    private companion object {
        const val CONFIRM_WORD = "да"
        val NO_FILTER = BoardFilter(assigneeId = null, assigneeNone = false, labelIds = emptyList())
    }
}
