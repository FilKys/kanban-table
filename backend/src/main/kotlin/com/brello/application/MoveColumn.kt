package com.brello.application

import com.brello.domain.BoardRules
import java.util.UUID

/**
 * Сценарий переноса колонки: индекс зажимается в 0 … длина доски без этой колонки.
 * Вычисление порядка живёт в application-слое, JDBC-адаптер исполняет план
 * под той же блокировкой доски.
 */
object MoveColumn {
    /**
     * Считает итоговый порядок колонок доски по текущему упорядоченному списку id.
     */
    fun reorder(
        orderedColumnIds: List<UUID>,
        columnId: UUID,
        index: Int,
    ): List<UUID> {
        val without = orderedColumnIds.filterNot { it == columnId }
        // После изъятия колонки итоговый список длиннее на один слот:
        // допустимы позиции 0 … without.size.
        val clamped = BoardRules.clampIndex(index, without.size)
        return without
            .toMutableList()
            .apply { add(clamped, columnId) }
    }
}
