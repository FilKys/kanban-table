package com.brello.domain

import java.util.UUID

/** Цвет метки. В HTTP отдаётся нижним регистром, как в контракте. */
enum class LabelColor(
    val value: String,
) {
    CYAN("cyan"),
    MAGENTA("magenta"),
    GREEN("green"),
    AMBER("amber"),
    ;

    companion object {
        fun fromValue(raw: String): LabelColor? = entries.firstOrNull { it.value == raw }
    }
}

/** Доска с её колонками; [columns] уже отсортированы по [Column.position]. */
data class Board(
    val id: UUID,
    val name: String,
    val revision: Int,
    val authorId: UUID,
    val columns: List<Column>,
)

/** Колонка доски; [cards] уже отсортированы по [Card.position]. */
data class Column(
    val id: UUID,
    val name: String,
    val position: Int,
    val cards: List<Card>,
)

/** Карточка доски. */
data class Card(
    val id: UUID,
    val title: String,
    val description: String,
    val assigneeId: UUID?,
    val position: Int,
    val labelIds: List<UUID>,
)

/** Метка. */
data class Label(
    val id: UUID,
    val name: String,
    val color: LabelColor,
)

/** Строка списка досок. */
data class BoardSummary(
    val id: UUID,
    val name: String,
    val revision: Int,
)

/** Учётка без пароля и логина — для списков пользователей и приглашений. */
data class UserRef(
    val id: UUID,
    val displayName: String,
)

/** Состав допуска доски: автор и приглашённые. */
data class BoardAccess(
    val authorId: UUID,
    val invitees: List<UserRef>,
)

object BoardRules {
    const val BOARD_NAME_MAX = 120

    /** Колонки новой доски в фиксированном порядке. */
    val DEFAULT_COLUMNS = listOf("Сделать", "В работе", "Готово")

    const val COLUMN_NAME_MAX = 80
    const val CARD_TITLE_MAX = 200
    const val CARD_DESCRIPTION_MAX = 4000
    const val LABEL_NAME_MAX = 40

    /** Возвращает имя после обрезки пробелов или null, если длина вне пределов. */
    fun trimmedName(
        raw: String,
        maxLength: Int,
    ): String? {
        val trimmed = raw.trim()
        return if (trimmed.isEmpty() || trimmed.length > maxLength) null else trimmed
    }

    /** Позиция переноса, зажатая в 0 … длина списка назначения после изъятия карточки. */
    fun clampIndex(
        index: Int,
        sizeAfterRemoval: Int,
    ): Int = index.coerceIn(0, sizeAfterRemoval)
}
