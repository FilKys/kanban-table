package com.brello.adapter.rest

import com.brello.domain.Board
import com.brello.domain.BoardSummary
import com.brello.domain.Card
import com.brello.domain.Column
import com.brello.domain.Label
import java.util.UUID

/** DTO и маппинг домена в JSON REST; общий для BoardController и живого канала /ws. */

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

fun BoardSummary.toResponse() = BoardSummaryResponse(id, name, revision)

fun Board.toResponse() = BoardResponse(id, name, revision, columns.map { it.toResponse() })

fun Column.toResponse() = ColumnResponse(id, name, position, cards.map { it.toResponse() })

fun Card.toResponse() = CardResponse(id, title, description, position, assigneeId, labelIds)

fun Label.toResponse() = LabelResponse(id, name, color.value)
