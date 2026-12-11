package com.brello.adapter.rest

import com.brello.application.AssigneePatch
import com.brello.application.BoardFilter
import com.brello.application.BoardService
import com.brello.application.ValidationException
import com.brello.domain.Board
import com.brello.domain.BoardSummary
import com.brello.domain.Card
import com.brello.domain.Column
import com.brello.domain.Label
import com.fasterxml.jackson.databind.JsonNode
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PatchMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import java.util.UUID

data class BoardResponse(
    val id: UUID,
    val name: String,
    val revision: Int,
    val columns: List<ColumnResponse>,
)

data class ColumnResponse(
    val id: UUID,
    val name: String,
    val position: Int,
    val cards: List<CardResponse>,
)

data class CardResponse(
    val id: UUID,
    val title: String,
    val description: String,
    val position: Int,
    val assigneeId: UUID?,
    val labelIds: List<UUID>,
)

data class BoardSummaryResponse(
    val id: UUID,
    val name: String,
    val revision: Int,
)

data class LabelResponse(
    val id: UUID,
    val name: String,
    val color: String,
)

data class MoveColumnRequest(
    val index: Int,
)

data class MoveCardRequest(
    val columnId: UUID,
    val index: Int,
)

data class AttachLabelRequest(
    val labelId: UUID,
)

@RestController
class BoardController(
    private val boardService: BoardService,
) {
    // ----- Доски -----

    @GetMapping("/api/boards")
    fun listBoards(): List<BoardSummaryResponse> = boardService.listBoards().map { it.toResponse() }

    @PostMapping("/api/boards")
    fun createBoard(
        @RequestBody body: JsonNode,
    ): ResponseEntity<BoardResponse> =
        ResponseEntity
            .status(HttpStatus.CREATED)
            .body(boardService.createBoard(requiredText(body, "name")).toResponse())

    @PatchMapping("/api/boards/{boardId}")
    fun renameBoard(
        @PathVariable boardId: UUID,
        @RequestBody body: JsonNode,
    ): BoardResponse = boardService.renameBoard(boardId, requiredText(body, "name")).toResponse()

    @DeleteMapping("/api/boards/{boardId}")
    fun deleteBoard(
        @PathVariable boardId: UUID,
    ): ResponseEntity<Unit> {
        boardService.deleteBoard(boardId)
        return ResponseEntity.noContent().build()
    }

    @GetMapping("/api/boards/{boardId}")
    fun readBoard(
        @PathVariable boardId: UUID,
        @RequestParam(required = false) assignee: String?,
        @RequestParam label: List<UUID> = emptyList(),
    ): BoardResponse {
        val filter =
            BoardFilter(
                assigneeId = parseAssignee(assignee),
                assigneeNone = assignee == "none",
                labelIds = label,
            )
        return boardService.readBoard(boardId, filter).toResponse()
    }

    // ----- Колонки -----

    @PostMapping("/api/boards/{boardId}/columns")
    fun createColumn(
        @PathVariable boardId: UUID,
        @RequestBody body: JsonNode,
    ): ResponseEntity<BoardResponse> =
        ResponseEntity
            .status(HttpStatus.CREATED)
            .body(boardService.createColumn(boardId, requiredText(body, "name")).toResponse())

    @PatchMapping("/api/columns/{columnId}")
    fun renameColumn(
        @PathVariable columnId: UUID,
        @RequestBody body: JsonNode,
    ): BoardResponse = boardService.renameColumn(columnId, requiredText(body, "name")).toResponse()

    @PostMapping("/api/columns/{columnId}/move")
    fun moveColumn(
        @PathVariable columnId: UUID,
        @RequestBody request: MoveColumnRequest,
    ): BoardResponse = boardService.moveColumn(columnId, request.index).toResponse()

    @DeleteMapping("/api/columns/{columnId}")
    fun deleteColumn(
        @PathVariable columnId: UUID,
    ): ResponseEntity<Unit> {
        boardService.deleteColumn(columnId)
        return ResponseEntity.noContent().build()
    }

    // ----- Карточки -----

    @PostMapping("/api/columns/{columnId}/cards")
    fun createCard(
        @PathVariable columnId: UUID,
        @RequestBody body: JsonNode,
    ): ResponseEntity<CardResponse> =
        ResponseEntity
            .status(HttpStatus.CREATED)
            .body(
                boardService
                    .createCard(
                        columnId,
                        requiredText(body, "title"),
                        optionalText(body, "description") ?: "",
                    ).toResponse(),
            )

    @PatchMapping("/api/cards/{cardId}")
    fun patchCard(
        @PathVariable cardId: UUID,
        @RequestBody body: JsonNode,
    ): CardResponse {
        // Правка принимает любое подмножество полей: absent — не трогать, null description — очистить.
        val title = optionalText(body, "title")
        val description = if (body.has("description") && body["description"].isNull) "" else optionalText(body, "description")
        val assignee = parseAssigneePatch(body)
        if (title == null && description == null && assignee is AssigneePatch.Keep) {
            throw ValidationException("Нужно хотя бы одно поле: title, description или assigneeId")
        }
        return boardService.patchCard(cardId, title, description, assignee).toResponse()
    }

    @PostMapping("/api/cards/{cardId}/move")
    fun moveCard(
        @PathVariable cardId: UUID,
        @RequestBody request: MoveCardRequest,
    ): BoardResponse = boardService.moveCard(cardId, request.columnId, request.index).toResponse()

    @DeleteMapping("/api/cards/{cardId}")
    fun deleteCard(
        @PathVariable cardId: UUID,
    ): ResponseEntity<Unit> {
        boardService.deleteCard(cardId)
        return ResponseEntity.noContent().build()
    }

    @PostMapping("/api/cards/{cardId}/labels")
    fun attachLabel(
        @PathVariable cardId: UUID,
        @RequestBody request: AttachLabelRequest,
    ): ResponseEntity<Unit> {
        boardService.attachLabel(cardId, request.labelId)
        return ResponseEntity.noContent().build()
    }

    @DeleteMapping("/api/cards/{cardId}/labels/{labelId}")
    fun detachLabel(
        @PathVariable cardId: UUID,
        @PathVariable labelId: UUID,
    ): ResponseEntity<Unit> {
        boardService.detachLabel(cardId, labelId)
        return ResponseEntity.noContent().build()
    }

    // ----- Метки -----

    @GetMapping("/api/labels")
    fun listLabels(): List<LabelResponse> = boardService.listLabels().map { it.toResponse() }

    @PostMapping("/api/labels")
    fun createLabel(
        @RequestBody body: JsonNode,
    ): ResponseEntity<LabelResponse> =
        ResponseEntity
            .status(HttpStatus.CREATED)
            .body(boardService.createLabel(requiredText(body, "name"), requiredText(body, "color")).toResponse())

    @DeleteMapping("/api/labels/{labelId}")
    fun deleteLabel(
        @PathVariable labelId: UUID,
    ): ResponseEntity<Unit> {
        boardService.deleteLabel(labelId)
        return ResponseEntity.noContent().build()
    }

    // ----- Вспомогательное -----

    /** Обязательное строковое поле: отсутствующее или нестроковое — 400. */
    private fun requiredText(
        body: JsonNode,
        field: String,
    ): String {
        val node = body[field] ?: throw ValidationException("Поле $field обязательно")
        if (!node.isTextual) throw ValidationException("Поле $field должно быть строкой")
        return node.asText()
    }

    /** Необязательное поле: если есть и не null — только строка. */
    private fun optionalText(
        body: JsonNode,
        field: String,
    ): String? {
        val node = body[field] ?: return null
        if (node.isNull) return null
        if (!node.isTextual) throw ValidationException("Поле $field должно быть строкой")
        return node.asText()
    }

    /** `assignee=<uuid>` или `assignee=none`; иначе параметр считается некорректным. */
    private fun parseAssignee(raw: String?): UUID? =
        when (raw) {
            null, "none" -> null
            else ->
                runCatching { UUID.fromString(raw) }.getOrElse {
                    throw com.brello.application.ValidationException("Неизвестный исполнитель в фильтре")
                }
        }

    private fun parseAssigneePatch(body: JsonNode): AssigneePatch {
        val field = body["assigneeId"] ?: return AssigneePatch.Keep
        return if (field.isNull) {
            AssigneePatch.Clear
        } else {
            AssigneePatch.Set(
                runCatching { UUID.fromString(field.asText()) }.getOrElse {
                    throw com.brello.application.ValidationException("Неизвестный исполнитель")
                },
            )
        }
    }

    private fun BoardSummary.toResponse() = BoardSummaryResponse(id, name, revision)

    private fun Board.toResponse() = BoardResponse(id, name, revision, columns.map { it.toResponse() })

    private fun Column.toResponse() = ColumnResponse(id, name, position, cards.map { it.toResponse() })

    private fun Card.toResponse() = CardResponse(id, title, description, position, assigneeId, labelIds)

    private fun Label.toResponse() = LabelResponse(id, name, color.value)
}
