package com.brello.adapter.rest

import com.brello.adapter.persistence.BrelloUser
import com.brello.application.AssistantService
import com.brello.application.Caller
import com.brello.application.ModelUnavailableException
import com.brello.application.TurnRejectedException
import com.brello.application.ValidationException
import com.fasterxml.jackson.databind.JsonNode
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.security.core.context.SecurityContextHolder
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import java.util.UUID

@RestController
class AssistantController(
    private val assistant: AssistantService,
) {
    @GetMapping("/api/assistant/dialogs")
    fun listDialogs(
        @RequestParam(defaultValue = "false") archived: Boolean,
        @RequestParam(required = false) boardId: UUID?,
        @RequestParam(required = false) q: String?,
    ): List<Any> {
        if (q != null) {
            if (boardId != null) throw ValidationException("q и boardId вместе не принимаются")
            return assistant.searchDialogs(caller(), archived, q).map { it.toResponse() }
        }
        return assistant.listDialogs(caller(), archived, boardId).map { it.toResponse() }
    }

    @PostMapping("/api/assistant/dialogs")
    fun createDialog(
        @RequestBody(required = false) body: JsonNode?,
    ): ResponseEntity<Any> {
        val boardIdNode = body?.get("boardId")
        val boardId =
            when {
                boardIdNode == null || boardIdNode.isNull -> null
                !boardIdNode.isTextual -> throw ValidationException("Поле boardId должно быть строкой")
                else -> uuidOf(boardIdNode)
            }
        // Без поля text — пустой диалог; явный null или не-строка — ошибка, как в postMessage.
        val textNode = body?.get("text")
        val text =
            when {
                textNode == null -> null
                textNode.isNull || !textNode.isTextual -> throw ValidationException("Поле text обязательно")
                else -> textNode.asText()
            }
        return try {
            ResponseEntity
                .status(HttpStatus.CREATED)
                .body(assistant.createDialog(caller(), boardId, text).toResponse())
        } catch (e: ModelUnavailableException) {
            ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(ApiError(e.message))
        } catch (e: TurnRejectedException) {
            ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS).body(ApiError(e.message))
        }
    }

    @GetMapping("/api/assistant/dialogs/{dialogId}")
    fun readDialog(
        @PathVariable dialogId: UUID,
    ): AssistantDialogResponse = assistant.getDialog(caller(), dialogId).toResponse()

    @PostMapping("/api/assistant/dialogs/{dialogId}/board")
    fun bindBoard(
        @PathVariable dialogId: UUID,
        @RequestBody body: JsonNode,
    ): AssistantDialogResponse {
        val boardId =
            body["boardId"]
                ?.takeIf { it.isTextual }
                ?.asText()
                ?.let(UUID::fromString)
                ?: throw ValidationException("Поле boardId обязательно")
        return assistant.bindBoard(caller(), dialogId, boardId).toResponse()
    }

    @PostMapping("/api/assistant/dialogs/{dialogId}/archive")
    fun archive(
        @PathVariable dialogId: UUID,
    ): AssistantDialogResponse = assistant.archive(caller(), dialogId).toResponse()

    @PostMapping("/api/assistant/dialogs/{dialogId}/restore")
    fun restore(
        @PathVariable dialogId: UUID,
    ): AssistantDialogResponse = assistant.restore(caller(), dialogId).toResponse()

    @PostMapping("/api/assistant/dialogs/{dialogId}/messages")
    fun postMessage(
        @PathVariable dialogId: UUID,
        @RequestBody body: JsonNode,
    ): AssistantDialogResponse {
        val text = body["text"]?.takeIf { it.isTextual }?.asText() ?: throw ValidationException("Поле text обязательно")
        return assistant.postMessage(caller(), dialogId, text).toResponse()
    }

    private fun uuidOf(node: JsonNode): UUID =
        try {
            UUID.fromString(node.asText())
        } catch (e: IllegalArgumentException) {
            throw ValidationException("Поле boardId должно быть uuid")
        }

    private fun caller(): Caller {
        val principal = SecurityContextHolder.getContext().authentication?.principal
        check(principal is BrelloUser) { "Principal is not a Brello user" }
        return Caller(principal.id, principal.login)
    }
}
