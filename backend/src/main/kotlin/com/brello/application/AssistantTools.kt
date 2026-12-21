package com.brello.application

import com.brello.domain.Board
import com.brello.domain.BoardSummary
import com.brello.domain.Card
import com.brello.domain.Column
import com.brello.domain.DialogStatus
import com.fasterxml.jackson.core.JsonProcessingException
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.databind.node.ObjectNode
import org.springframework.stereotype.Component
import java.util.UUID

/**
 * Итог вызова инструмента. [content] — одна строка JSON, она же уходит модели и в журнал;
 * [feed] — короткая фраза для ленты. [boardId] заполнен, если результат — доска.
 */
data class ToolResult(
    val content: String,
    val feed: String,
    val ok: Boolean,
    val boardId: UUID? = null,
    val createdBoard: Boolean = false,
)

/** Инструменты помощника: тонкая обёртка над BoardService от имени вошедшего человека. */
@Component
class AssistantTools(
    private val boards: BoardService,
    private val dialogs: AssistantStore,
    private val json: ObjectMapper,
) {
    private val handlers: Map<String, (JsonNode, UUID) -> ToolResult> =
        mapOf(
            "list_boards" to this::listBoards,
            "read_board" to this::readBoard,
            "search_cards" to this::searchCards,
            "create_board" to this::createBoard,
            "rename_board" to this::renameBoard,
            "create_column" to this::createColumn,
            "rename_column" to this::renameColumn,
            "move_column" to this::moveColumn,
            "create_card" to this::createCard,
            "patch_card" to this::patchCard,
            "move_card" to this::moveCard,
            "list_labels" to this::listLabels,
            "create_label" to this::createLabel,
            "attach_label" to this::attachLabel,
            "detach_label" to this::detachLabel,
            "search_dialogs" to this::searchDialogs,
            "list_users" to this::listUsers,
            "delete_board" to this::deleteBoard,
            "delete_column" to this::deleteColumn,
            "delete_card" to this::deleteCard,
            "delete_label" to this::deleteLabel,
        )

    /** Выполняет инструмент по имени; неизвестное имя не вызывается, модель получает ошибку. */
    fun execute(
        name: String,
        rawArguments: String,
        userId: UUID,
    ): ToolResult {
        val handler = handlers[name] ?: return failure("Неизвестный инструмент: $name", "неизвестный инструмент «$name» не выполнен")
        // Сломанный JSON от модели — такая же ошибка аргументов, ход продолжается.
        val arguments =
            try {
                parseArguments(rawArguments)
            } catch (e: JsonProcessingException) {
                return failure("Некорректные аргументы: ${e.originalMessage}")
            } catch (e: IllegalArgumentException) {
                return failure("Некорректные аргументы: ${e.message}")
            }
        return try {
            handler(arguments, userId)
        } catch (e: ValidationException) {
            failure(e.message)
        } catch (e: NotFoundException) {
            failure(e.message)
        } catch (e: ForbiddenException) {
            failure(e.message)
        } catch (e: IllegalArgumentException) {
            failure("Некорректные аргументы: ${e.message}")
        }
    }

    /** Вопрос человеку перед удалением: что именно будет удалено. */
    fun confirmationQuestion(
        name: String,
        rawArguments: String,
        userId: UUID,
    ): String {
        val target =
            runCatching {
                val args = parseArguments(rawArguments)
                when (name) {
                    "delete_board" -> "доску «${boards.readBoard(uuid(args, "boardId"), NO_FILTER, userId).name}»"
                    "delete_column" -> "колонку «${locateColumn(uuid(args, "columnId"), userId)?.second?.name}»"
                    "delete_card" -> "карточку «${locateCard(uuid(args, "cardId"), userId)?.third?.title}»"
                    "delete_label" -> "метку «${boards.listLabels().firstOrNull { it.id == uuid(args, "labelId") }?.name}»"
                    else -> null
                }
            }.getOrNull()
        return "Удалить ${target ?: "объект ($name $rawArguments)"}? Ответьте «да», чтобы подтвердить."
    }

    private fun parseArguments(raw: String): JsonNode {
        val node = json.readTree(raw.ifBlank { "{}" })
        require(node != null && node.isObject) { "аргументы должны быть JSON-объектом" }
        return node
    }

    // ----- Чтение -----

    private fun listBoards(
        args: JsonNode,
        userId: UUID,
    ): ToolResult {
        val node = json.createObjectNode()
        val array = node.putArray("boards")
        boards.listBoards(userId).forEach { array.addObject().put("id", it.id.toString()).put("name", it.name) }
        return success(node, "список досок получен")
    }

    private fun readBoard(
        args: JsonNode,
        userId: UUID,
    ): ToolResult {
        val board = boards.readBoard(uuid(args, "boardId"), NO_FILTER, userId)
        return boardResult(board, "доска «${board.name}» прочитана")
    }

    /**
     * Поиск карточек по подстроке без учёта регистра в названии или описании.
     * Пустой запрос без boardId — пустой результат, не ошибка; пустой запрос с boardId — все карточки этой доски
     * (колонки как на доске, карточки по позиции). Имена меток, колонок и людей не ищутся.
     */
    private fun searchCards(
        args: JsonNode,
        userId: UUID,
    ): ToolResult {
        val query = optionalText(args, "query") ?: throw ValidationException("Нужен параметр query")
        val boardId = args["boardId"]?.takeIf { it.isTextual && !it.isNull }?.let { uuid(args, "boardId") }
        val trimmed = query.trim()
        val node = json.createObjectNode()
        val cards = node.putArray("cards")
        if (trimmed.isNotEmpty() || boardId != null) {
            val needle = trimmed.lowercase()
            val labels = boards.listLabels().associateBy { it.id }
            val summaries = boardId?.let { listOf(BoardSummary(it, "", 0)) } ?: boards.listBoards(userId)
            summaries.forEach { summary ->
                val board = boards.readBoard(summary.id, NO_FILTER, userId)
                board.columns.forEach { column ->
                    column.cards.forEach { card ->
                        val matches =
                            trimmed.isEmpty() ||
                                card.title.lowercase().contains(needle) ||
                                card.description.lowercase().contains(needle)
                        if (matches) {
                            cards.addObject().apply {
                                put("cardId", card.id.toString())
                                put("title", card.title)
                                put("description", card.description)
                                put("index", card.position)
                                put("boardId", board.id.toString())
                                put("boardName", board.name)
                                put("columnId", column.id.toString())
                                put("columnName", column.name)
                                put("assigneeId", card.assigneeId?.toString())
                                val cardLabels = putArray("labels")
                                card.labelIds.forEach { labelId ->
                                    labels[labelId]?.let {
                                        cardLabels
                                            .addObject()
                                            .put("id", it.id.toString())
                                            .put("name", it.name)
                                            .put("color", it.color.value)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        return success(node, "поиск карточек выполнен: найдено ${cards.size()}")
    }

    private fun listLabels(
        args: JsonNode,
        userId: UUID,
    ): ToolResult {
        val node = json.createObjectNode()
        val array = node.putArray("labels")
        boards.listLabels().forEach {
            array
                .addObject()
                .put("id", it.id.toString())
                .put("name", it.name)
                .put("color", it.color.value)
        }
        return success(node, "список меток получен")
    }

    /** Поиск по своим диалогам обеих полок: заголовок и записи человека, помощника и инструментов. */
    private fun searchDialogs(
        args: JsonNode,
        userId: UUID,
    ): ToolResult {
        val query = optionalText(args, "query")?.trim() ?: ""
        val node = json.createObjectNode()
        val array = node.putArray("dialogs")
        if (query.isNotEmpty()) {
            listOf(DialogStatus.ACTIVE, DialogStatus.ARCHIVED).forEach { status ->
                dialogs.searchDialogs(userId, status, query).forEach { row ->
                    array
                        .addObject()
                        .put("id", row.dialogId.toString())
                        .put("title", row.title)
                        .put("status", row.status)
                        .put("boardId", row.boardId?.toString())
                        .put("boardName", row.boardName)
                        .put("snippet", row.snippet)
                }
            }
        }
        return success(node, "поиск диалогов выполнен")
    }

    private fun listUsers(
        args: JsonNode,
        userId: UUID,
    ): ToolResult {
        val node = json.createObjectNode()
        val array = node.putArray("users")
        boards.listUsers().forEach { array.addObject().put("id", it.id.toString()).put("displayName", it.displayName) }
        return success(node, "список людей получен")
    }

    // ----- Доски и колонки -----

    private fun createBoard(
        args: JsonNode,
        userId: UUID,
    ): ToolResult {
        val board = boards.createBoard(text(args, "name"), userId)
        return boardResult(board, "доска «${board.name}» создана", createdBoard = true)
    }

    private fun renameBoard(
        args: JsonNode,
        userId: UUID,
    ): ToolResult {
        val board = boards.renameBoard(uuid(args, "boardId"), text(args, "name"), userId)
        return boardResult(board, "доска переименована в «${board.name}»")
    }

    private fun createColumn(
        args: JsonNode,
        userId: UUID,
    ): ToolResult {
        val board = boards.createColumn(uuid(args, "boardId"), text(args, "name"), userId)
        return boardResult(board, "колонка «${text(args, "name").trim()}» добавлена")
    }

    private fun renameColumn(
        args: JsonNode,
        userId: UUID,
    ): ToolResult {
        val board = boards.renameColumn(uuid(args, "columnId"), text(args, "name"), userId)
        return boardResult(board, "колонка переименована в «${text(args, "name").trim()}»")
    }

    private fun moveColumn(
        args: JsonNode,
        userId: UUID,
    ): ToolResult = boardResult(boards.moveColumn(uuid(args, "columnId"), index(args), userId), "колонка перемещена")

    private fun deleteBoard(
        args: JsonNode,
        userId: UUID,
    ): ToolResult {
        val boardId = uuid(args, "boardId")
        boards.deleteBoard(boardId, userId)
        return success(json.createObjectNode().put("deleted", boardId.toString()), "доска удалена")
    }

    private fun deleteColumn(
        args: JsonNode,
        userId: UUID,
    ): ToolResult = boardResult(boards.deleteColumn(uuid(args, "columnId"), userId), "колонка удалена")

    // ----- Карточки и метки -----

    private fun createCard(
        args: JsonNode,
        userId: UUID,
    ): ToolResult {
        val columnId = uuid(args, "columnId")
        val card = boards.createCard(columnId, text(args, "title"), optionalText(args, "description"), userId)
        return cardResult(card, columnId, "карточка «${card.title}» создана")
    }

    private fun patchCard(
        args: JsonNode,
        userId: UUID,
    ): ToolResult {
        val cardId = uuid(args, "cardId")
        val title = optionalText(args, "title")
        // Отсутствующее поле не меняется; description: null очищает описание, как в REST.
        val description = if (args.has("description") && args["description"].isNull) "" else optionalText(args, "description")
        val assignee =
            when {
                !args.has("assigneeId") -> AssigneePatch.Keep
                args["assigneeId"].isNull -> AssigneePatch.Clear
                else -> AssigneePatch.Set(uuid(args, "assigneeId"))
            }
        if (title == null && description == null && assignee is AssigneePatch.Keep) {
            throw ValidationException("Нужно хотя бы одно поле: title, description или assigneeId")
        }
        val card = boards.patchCard(cardId, title, description, assignee, userId)
        return cardResult(card, locateCard(cardId, userId)?.second?.id, "карточка изменена")
    }

    private fun moveCard(
        args: JsonNode,
        userId: UUID,
    ): ToolResult {
        val cardId = uuid(args, "cardId")
        val columnId = uuid(args, "columnId")
        val board = boards.moveCard(cardId, columnId, index(args), userId)
        val card = board.columns.flatMap { it.cards }.first { it.id == cardId }
        return cardResult(card, columnId, "карточка перемещена")
    }

    private fun deleteCard(
        args: JsonNode,
        userId: UUID,
    ): ToolResult {
        val cardId = uuid(args, "cardId")
        boards.deleteCard(cardId, userId)
        return success(json.createObjectNode().put("deleted", cardId.toString()), "карточка удалена")
    }

    private fun createLabel(
        args: JsonNode,
        userId: UUID,
    ): ToolResult {
        val label = boards.createLabel(text(args, "name"), text(args, "color"))
        val node =
            json
                .createObjectNode()
                .put("id", label.id.toString())
                .put("name", label.name)
                .put("color", label.color.value)
        return success(node, "метка «${label.name}» создана")
    }

    private fun attachLabel(
        args: JsonNode,
        userId: UUID,
    ): ToolResult {
        val cardId = uuid(args, "cardId")
        val labelId = uuid(args, "labelId")
        boards.attachLabel(cardId, labelId, userId)
        return success(
            json.createObjectNode().put("cardId", cardId.toString()).put("labelId", labelId.toString()),
            "метка добавлена к карточке",
        )
    }

    private fun detachLabel(
        args: JsonNode,
        userId: UUID,
    ): ToolResult {
        val cardId = uuid(args, "cardId")
        val labelId = uuid(args, "labelId")
        boards.detachLabel(cardId, labelId, userId)
        return success(
            json.createObjectNode().put("cardId", cardId.toString()).put("labelId", labelId.toString()),
            "метка снята с карточки",
        )
    }

    private fun deleteLabel(
        args: JsonNode,
        userId: UUID,
    ): ToolResult {
        val labelId = uuid(args, "labelId")
        boards.deleteLabel(labelId)
        return success(json.createObjectNode().put("deleted", labelId.toString()), "метка удалена")
    }

    // ----- Результаты -----

    private fun success(
        node: ObjectNode,
        feed: String,
        boardId: UUID? = null,
        createdBoard: Boolean = false,
    ): ToolResult = ToolResult(json.writeValueAsString(node), feed, ok = true, boardId = boardId, createdBoard = createdBoard)

    private fun failure(
        message: String,
        feed: String = "ошибка: $message",
    ): ToolResult = ToolResult(json.writeValueAsString(mapOf("error" to message)), feed, ok = false)

    /** {"boardId","name","columns":[{"id","name"}]} — не весь снимок доски. */
    private fun boardResult(
        board: Board,
        feed: String,
        createdBoard: Boolean = false,
    ): ToolResult {
        val node = json.createObjectNode()
        node.put("boardId", board.id.toString())
        node.put("name", board.name)
        val columns = node.putArray("columns")
        board.columns.forEach { columns.addObject().put("id", it.id.toString()).put("name", it.name) }
        return success(node, feed, boardId = board.id, createdBoard = createdBoard)
    }

    private fun cardResult(
        card: Card,
        columnId: UUID?,
        feed: String,
    ): ToolResult =
        success(
            json
                .createObjectNode()
                .put("cardId", card.id.toString())
                .put("title", card.title)
                .put("columnId", columnId?.toString()),
            feed,
        )

    // ----- Поиск по доскам человека -----

    private fun locateColumn(
        columnId: UUID,
        userId: UUID,
    ): Pair<Board, Column>? =
        boards.listBoards(userId).firstNotNullOfOrNull { summary ->
            val board = boards.readBoard(summary.id, NO_FILTER, userId)
            board.columns.firstOrNull { it.id == columnId }?.let { board to it }
        }

    private fun locateCard(
        cardId: UUID,
        userId: UUID,
    ): Triple<Board, Column, Card>? =
        boards.listBoards(userId).firstNotNullOfOrNull { summary ->
            val board = boards.readBoard(summary.id, NO_FILTER, userId)
            board.columns.firstNotNullOfOrNull { column ->
                column.cards.firstOrNull { it.id == cardId }?.let { Triple(board, column, it) }
            }
        }

    // ----- Аргументы -----

    private fun uuid(
        args: JsonNode,
        field: String,
    ): UUID {
        val raw = args[field]?.takeIf { it.isTextual }?.asText() ?: throw ValidationException("Нужен параметр $field")
        return UUID.fromString(raw)
    }

    private fun text(
        args: JsonNode,
        field: String,
    ): String = args[field]?.takeIf { it.isTextual }?.asText() ?: throw ValidationException("Нужен параметр $field")

    private fun optionalText(
        args: JsonNode,
        field: String,
    ): String? = args[field]?.takeIf { it.isTextual }?.asText()

    private fun index(args: JsonNode): Int = args["index"]?.takeIf { it.isNumber }?.asInt() ?: 0

    companion object {
        private val NO_FILTER = BoardFilter(assigneeId = null, assigneeNone = false, labelIds = emptyList())

        /** Удаление не выполняется по слову модели: только после «да» человека. */
        val DELETE_TOOLS = setOf("delete_board", "delete_column", "delete_card", "delete_label")

        val SPECS: List<ToolSpec> =
            listOf(
                spec("list_boards", "Список досок человека (id и название)."),
                spec("read_board", "Прочитать доску: колонки с их id, без карточек.", "boardId" to "string"),
                spec(
                    "search_cards",
                    "Найти карточки по подстроке в названии или описании на доступных досках; переносить карточку можно только по id из этого поиска. " +
                        "Пустой query вместе с boardId возвращает все карточки этой доски (полный перечень); пустой query без boardId даёт пустой список.",
                    "query" to "string",
                    "boardId" to "string",
                    required = listOf("query"),
                ),
                spec("create_board", "Создать доску. Новая доска получает колонки по умолчанию.", "name" to "string"),
                spec("rename_board", "Переименовать доску.", "boardId" to "string", "name" to "string"),
                spec("create_column", "Добавить колонку в конец доски.", "boardId" to "string", "name" to "string"),
                spec("rename_column", "Переименовать колонку.", "columnId" to "string", "name" to "string"),
                spec("move_column", "Переместить колонку на позицию index (с 0).", "columnId" to "string", "index" to "integer"),
                spec(
                    "create_card",
                    "Создать карточку в колонке.",
                    "columnId" to "string",
                    "title" to "string",
                    "description" to "string",
                    required = listOf("columnId", "title"),
                ),
                spec(
                    "patch_card",
                    "Изменить карточку; отсутствующее поле не меняется, assigneeId null снимает исполнителя.",
                    "cardId" to "string",
                    "title" to "string",
                    "description" to "string",
                    "assigneeId" to "string",
                    required = listOf("cardId"),
                ),
                spec(
                    "move_card",
                    "Перенести карточку в колонку на позицию index (с 0).",
                    "cardId" to "string",
                    "columnId" to "string",
                    "index" to "integer",
                ),
                spec("list_labels", "Список меток."),
                spec(
                    "create_label",
                    "Создать метку; цвет: cyan, magenta, green или amber.",
                    "name" to "string",
                    "color" to "string",
                ),
                spec("attach_label", "Повесить метку на карточку.", "cardId" to "string", "labelId" to "string"),
                spec("detach_label", "Снять метку с карточки.", "cardId" to "string", "labelId" to "string"),
                spec(
                    "search_dialogs",
                    "Найти свои диалоги по слову в заголовке или записях; обе полки, active и archived.",
                    "query" to "string",
                ),
                spec("list_users", "Список людей (id и имя) для исполнителя карточки."),
                spec("delete_board", "Удалить доску (после подтверждения человека).", "boardId" to "string"),
                spec("delete_column", "Удалить колонку (после подтверждения человека).", "columnId" to "string"),
                spec("delete_card", "Удалить карточку (после подтверждения человека).", "cardId" to "string"),
                spec("delete_label", "Удалить метку (после подтверждения человека).", "labelId" to "string"),
            )

        private fun spec(
            name: String,
            description: String,
            vararg properties: Pair<String, String>,
            required: List<String> = properties.map { it.first },
        ): ToolSpec =
            ToolSpec(
                name = name,
                description = description,
                parameters =
                    mapOf(
                        "type" to "object",
                        "properties" to properties.associate { (field, type) -> field to mapOf("type" to type) },
                        "required" to required,
                    ),
            )
    }
}
