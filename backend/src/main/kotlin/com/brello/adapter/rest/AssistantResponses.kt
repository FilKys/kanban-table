package com.brello.adapter.rest

import com.brello.application.DialogView
import com.brello.domain.AssistantEntry
import java.util.UUID

/** DTO помощника. Поля summary и отложенного вызова в ответ не входят намеренно. */

data class AssistantEntryResponse(
    val id: UUID,
    val kind: String,
    val body: String,
    val toolName: String?,
)

data class AssistantDialogResponse(
    val id: UUID,
    val title: String,
    val status: String,
    val boardId: UUID?,
    val openBoardId: UUID?,
    val promptTokens: Int,
    val contextTokens: Int,
    val turn: String,
    val position: Int?,
    val entries: List<AssistantEntryResponse>,
)

fun AssistantEntry.toResponse() = AssistantEntryResponse(id = id, kind = kind.value, body = body, toolName = toolName)

fun DialogView.toResponse() =
    AssistantDialogResponse(
        id = dialog.id,
        title = dialog.title,
        status = dialog.status.value,
        boardId = dialog.boardId,
        openBoardId = openBoardId,
        promptTokens = dialog.promptTokens,
        contextTokens = contextTokens,
        turn = turn.state.value,
        position = turn.position,
        entries = entries.map { it.toResponse() },
    )
