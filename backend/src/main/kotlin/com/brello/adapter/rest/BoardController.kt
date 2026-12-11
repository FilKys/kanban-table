package com.brello.adapter.rest

import com.brello.adapter.persistence.BrelloUser
import com.brello.application.AssigneePatch
import com.brello.application.BoardFilter
import com.brello.application.BoardService
import com.brello.application.ValidationException
import com.fasterxml.jackson.databind.JsonNode
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.security.core.context.SecurityContextHolder
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PatchMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import java.util.UUID

// DTO и маппинг toResponse() живут в BoardResponses.kt — общие с живым каналом /ws.

@RestController
class BoardController(
    private val boardService: BoardService,
) {
    // ----- Доски -----

    @GetMapping("/api/boards")
    fun listBoards(): List<BoardSummaryResponse> = boardService.listBoards(currentUserId()).map { it.toResponse() }

    @PostMapping("/api/boards")
    fun createBoard(
        @RequestBody body: JsonNode,
    ): ResponseEntity<BoardResponse> =
        ResponseEntity
            .status(HttpStatus.CREATED)
            .body(boardService.createBoard(requiredText(body, "name"), currentUserId()).toResponse())

    @PatchMapping("/api/boards/{boardId}")
    fun renameBoard(
        @PathVariable boardId: UUID,
        @RequestBody body: JsonNode,
    ): BoardResponse = boardService.renameBoard(boardId, requiredText(body, "name"), currentUserId()).toResponse()

    @DeleteMapping("/api/boards/{boardId}")
    fun deleteBoard(
        @PathVariable boardId: UUID,
    ): ResponseEntity<Unit> {
        boardService.deleteBoard(boardId, currentUserId())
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
        return boardService.readBoard(boardId, filter, currentUserId()).toResponse()
    }

    // ----- Допуск -----

    @GetMapping("/api/users")
    fun listUsers(): List<UserResponse> = boardService.listUsers().map { it.toResponse() }

    @GetMapping("/api/boards/{boardId}/access")
    fun readAccess(
        @PathVariable boardId: UUID,
    ): BoardAccessResponse = boardService.readAccess(boardId, currentUserId()).toResponse()

    @PostMapping("/api/boards/{boardId}/access")
    fun invite(
        @PathVariable boardId: UUID,
        @RequestBody request: InviteRequest,
    ): ResponseEntity<Unit> {
        boardService.inviteUser(boardId, request.userId, currentUserId())
        return ResponseEntity.noContent().build()
    }

    @DeleteMapping("/api/boards/{boardId}/access/{userId}")
    fun revokeAccess(
        @PathVariable boardId: UUID,
        @PathVariable userId: UUID,
    ): ResponseEntity<Unit> {
        boardService.removeAccess(boardId, userId, currentUserId())
        return ResponseEntity.noContent().build()
    }

    // ----- Колонки -----

    @PostMapping("/api/boards/{boardId}/columns")
    fun createColumn(
        @PathVariable boardId: UUID,
        @RequestBody body: JsonNode,
    ): ResponseEntity<BoardResponse> =
        ResponseEntity
            .status(HttpStatus.CREATED)
            .body(boardService.createColumn(boardId, requiredText(body, "name"), currentUserId()).toResponse())

    @PatchMapping("/api/columns/{columnId}")
    fun renameColumn(
        @PathVariable columnId: UUID,
        @RequestBody body: JsonNode,
    ): BoardResponse = boardService.renameColumn(columnId, requiredText(body, "name"), currentUserId()).toResponse()

    @PostMapping("/api/columns/{columnId}/move")
    fun moveColumn(
        @PathVariable columnId: UUID,
        @RequestBody request: MoveColumnRequest,
    ): BoardResponse = boardService.moveColumn(columnId, request.index, currentUserId()).toResponse()

    @DeleteMapping("/api/columns/{columnId}")
    fun deleteColumn(
        @PathVariable columnId: UUID,
    ): ResponseEntity<Unit> {
        boardService.deleteColumn(columnId, currentUserId())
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
                        currentUserId(),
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
        return boardService.patchCard(cardId, title, description, assignee, currentUserId()).toResponse()
    }

    @PostMapping("/api/cards/{cardId}/move")
    fun moveCard(
        @PathVariable cardId: UUID,
        @RequestBody request: MoveCardRequest,
    ): BoardResponse = boardService.moveCard(cardId, request.columnId, request.index, currentUserId()).toResponse()

    @DeleteMapping("/api/cards/{cardId}")
    fun deleteCard(
        @PathVariable cardId: UUID,
    ): ResponseEntity<Unit> {
        boardService.deleteCard(cardId, currentUserId())
        return ResponseEntity.noContent().build()
    }

    @PostMapping("/api/cards/{cardId}/labels")
    fun attachLabel(
        @PathVariable cardId: UUID,
        @RequestBody request: AttachLabelRequest,
    ): ResponseEntity<Unit> {
        boardService.attachLabel(cardId, request.labelId, currentUserId())
        return ResponseEntity.noContent().build()
    }

    @DeleteMapping("/api/cards/{cardId}/labels/{labelId}")
    fun detachLabel(
        @PathVariable cardId: UUID,
        @PathVariable labelId: UUID,
    ): ResponseEntity<Unit> {
        boardService.detachLabel(cardId, labelId, currentUserId())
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

    /** Текущий вошедший пользователь; principal обязан быть строкой users. */
    private fun currentUserId(): UUID {
        val principal = SecurityContextHolder.getContext().authentication?.principal
        check(principal is BrelloUser) { "Principal is not a Brello user" }
        return principal.id
    }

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
}
