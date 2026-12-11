package com.brello.application

import com.brello.domain.BoardRules
import java.util.UUID

/**
 * Итоговый порядок карточек после переноса. Логика порядка живёт здесь,
 * JDBC-адаптер только исполняет план: перенумеровывает позиции и,
 * если колонка сменилась, двигает column_id.
 */
data class CardMovePlan(
    /** Карточки исходной колонки после переноса, без перенесённой карточки; позиции 0..N. */
    val sourceOrder: List<UUID>,
    /**
     * Карточки колонки назначения после переноса: карточка стоит на зажатом месте;
     * при переносе в ту же колонку список длиннее [sourceOrder] ровно на эту карточку.
     */
    val targetOrder: List<UUID>,
    /** Карточка осталась в той же колонке. */
    val sameColumn: Boolean,
)

/** Сценарий переноса карточки: индекс зажимается в 0 … длина колонки назначения, поля карточки не меняются. */
object MoveCard {
    /**
     * Считает план переноса по текущим спискам id карточек (в порядке позиций).
     * [sourceIds] и [targetIds] — полные упорядоченные списки карточек исходной
     * колонки и колонки назначения до переноса.
     */
    fun plan(
        cardId: UUID,
        sourceColumnId: UUID,
        targetColumnId: UUID,
        index: Int,
        sourceIds: List<UUID>,
        targetIds: List<UUID>,
    ): CardMovePlan {
        val sameColumn = sourceColumnId == targetColumnId
        val sourceWithout = sourceIds.filterNot { it == cardId }
        // В колонку назначения карточка вставляется в слот 0 … длина без неё.
        val insertInto = if (sameColumn) sourceWithout else targetIds
        val clamped = BoardRules.clampIndex(index, insertInto.size)
        val targetOrder =
            insertInto
                .toMutableList()
                .apply { add(clamped, cardId) }
        return CardMovePlan(
            sourceOrder = sourceWithout,
            targetOrder = targetOrder,
            sameColumn = sameColumn,
        )
    }
}
