package com.brello.application

import com.brello.domain.Board
import com.brello.domain.BoardAccess
import com.brello.domain.BoardRules
import com.brello.domain.BoardSummary
import com.brello.domain.Card
import com.brello.domain.Label
import com.brello.domain.LabelColor
import com.brello.domain.UserRef
import org.springframework.stereotype.Service
import java.util.UUID

/** Ошибка валидации — HTTP 400. */
class ValidationException(
    override val message: String,
) : RuntimeException(message)

/** Неизвестный идентификатор — HTTP 404. */
class NotFoundException(
    override val message: String,
) : RuntimeException(message)

/** Действие запрещено этому пользователю — HTTP 403. */
class ForbiddenException(
    override val message: String,
) : RuntimeException(message)

/** Фильтр чтения доски по исполнителю и меткам, как в data-model «Фильтр чтения». */
data class BoardFilter(
    val assigneeId: UUID?,
    val assigneeNone: Boolean,
    val labelIds: List<UUID>,
)

/**
 * Порт сценариев к хранилищу. Любая запись через порт выполняется в одной
 * транзакции с блокировкой строки доски и ростом ревизии.
 */
interface BoardStore {
    /** Доски, где пользователь автор или приглашён, в порядке создания. */
    fun listBoards(userId: UUID): List<BoardSummary>

    /** Существует ли пользователь с таким id (для проверки исполнителя карточки). */
    fun userExists(userId: UUID): Boolean

    /** Есть ли у пользователя допуск к доске (автор или приглашённый). */
    fun hasAccess(
        boardId: UUID,
        userId: UUID,
    ): Boolean

    /** Автор ли пользователь этой доски. */
    fun isAuthor(
        boardId: UUID,
        userId: UUID,
    ): Boolean

    /** Доска целиком с фильтром чтения; null, если доски нет. */
    fun readBoard(
        boardId: UUID,
        filter: BoardFilter,
    ): Board?

    fun createBoard(
        name: String,
        authorId: UUID,
    ): Board

    fun renameBoard(
        boardId: UUID,
        name: String,
    ): Board

    fun deleteBoard(boardId: UUID)

    fun createColumn(
        boardId: UUID,
        name: String,
    ): Board

    fun renameColumn(
        columnId: UUID,
        name: String,
    ): Board

    fun moveColumn(
        columnId: UUID,
        index: Int,
    ): Board

    fun deleteColumn(columnId: UUID): Board

    fun createCard(
        columnId: UUID,
        title: String,
        description: String,
    ): Card

    fun patchCard(
        cardId: UUID,
        title: String?,
        description: String?,
        assignee: AssigneePatch,
    ): Card

    /** Перенос карточки; отдаёт полный снимок доски. */
    fun moveCard(
        cardId: UUID,
        targetColumnId: UUID,
        index: Int,
    ): Board

    fun deleteCard(cardId: UUID): Board

    fun attachLabel(
        cardId: UUID,
        labelId: UUID,
    )

    fun detachLabel(
        cardId: UUID,
        labelId: UUID,
    )

    fun createLabel(
        name: String,
        color: LabelColor,
    ): Label

    fun listLabels(): List<Label>

    /** Удаляет метку и возвращает доски, чья ревизия выросла (чтение из транзакции удаления). */
    fun deleteLabel(labelId: UUID): List<UUID>

    /** Идентификатор доски, к которой относится колонка; null, если колонки нет. */
    fun boardIdByColumn(columnId: UUID): UUID?

    /** Идентификатор доски, к которой относится карточка; null, если карточки нет. */
    fun boardIdByCard(cardId: UUID): UUID?

    /** Все учётки системы без пароля и логина. */
    fun listUsers(): List<UserRef>

    /** Состав допуска доски: автор и приглашённые; null, если доски нет. */
    fun readAccess(boardId: UUID): BoardAccess?

    /** Добавляет приглашение; повтор той же пары не создаёт вторую строку. */
    fun invite(
        boardId: UUID,
        userId: UUID,
    )

    /** Снимает приглашение; отсутствие строки — не ошибка. */
    fun uninvite(
        boardId: UUID,
        userId: UUID,
    )
}

/** Правка исполнителя карточки: поле может отсутствовать, быть null или задавать пользователя. */
sealed interface AssigneePatch {
    data object Keep : AssigneePatch

    data object Clear : AssigneePatch

    data class Set(
        val userId: UUID,
    ) : AssigneePatch
}

/**
 * Допуск: человек видит и меняет содержимое доски, если он автор или приглашён;
 * без допуска доска выглядит несуществующей (404), приглашённый не управляет допуском (403).
 */
@Service
class BoardService(
    private val store: BoardStore,
    private val broadcaster: BoardBroadcaster,
) {
    fun listBoards(userId: UUID): List<BoardSummary> = store.listBoards(userId)

    fun readBoard(
        boardId: UUID,
        filter: BoardFilter,
        userId: UUID,
    ): Board {
        requireAccess(boardId, userId)
        return store.readBoard(boardId, filter) ?: throw NotFoundException("Доска не найдена")
    }

    fun createBoard(
        name: String,
        authorId: UUID,
    ): Board {
        val validName = validName(name, BoardRules.BOARD_NAME_MAX, "Название доски")
        val board = store.createBoard(validName, authorId)
        broadcaster.boardChanged(board.id)
        return board
    }

    fun renameBoard(
        boardId: UUID,
        name: String,
        userId: UUID,
    ): Board {
        requireAccess(boardId, userId)
        val validName = validName(name, BoardRules.BOARD_NAME_MAX, "Название доски")
        val board = store.renameBoard(boardId, validName)
        broadcaster.boardChanged(board.id)
        return board
    }

    fun deleteBoard(
        boardId: UUID,
        userId: UUID,
    ) {
        requireAccess(boardId, userId)
        store.deleteBoard(boardId)
    }

    fun createColumn(
        boardId: UUID,
        name: String,
        userId: UUID,
    ): Board {
        requireAccess(boardId, userId)
        val validName = validName(name, BoardRules.COLUMN_NAME_MAX, "Название колонки")
        val board = store.createColumn(boardId, validName)
        broadcaster.boardChanged(board.id)
        return board
    }

    fun renameColumn(
        columnId: UUID,
        name: String,
        userId: UUID,
    ): Board {
        requireAccess(columnBoardId(columnId), userId)
        val validName = validName(name, BoardRules.COLUMN_NAME_MAX, "Название колонки")
        val board = store.renameColumn(columnId, validName)
        broadcaster.boardChanged(board.id)
        return board
    }

    fun moveColumn(
        columnId: UUID,
        index: Int,
        userId: UUID,
    ): Board {
        requireAccess(columnBoardId(columnId), userId)
        return store.moveColumn(columnId, index).also { broadcaster.boardChanged(it.id) }
    }

    fun deleteColumn(
        columnId: UUID,
        userId: UUID,
    ): Board {
        requireAccess(columnBoardId(columnId), userId)
        return store.deleteColumn(columnId).also { broadcaster.boardChanged(it.id) }
    }

    fun createCard(
        columnId: UUID,
        title: String?,
        description: String?,
        userId: UUID,
    ): Card {
        requireAccess(columnBoardId(columnId), userId)
        val validTitle =
            validName(
                title ?: "",
                BoardRules.CARD_TITLE_MAX,
                "Название карточки",
            )
        val validDescription = validDescription(description ?: "")
        val card = store.createCard(columnId, validTitle, validDescription)
        store.boardIdByColumn(columnId)?.let { broadcaster.boardChanged(it) }
        return card
    }

    fun patchCard(
        cardId: UUID,
        title: String?,
        description: String?,
        assignee: AssigneePatch,
        userId: UUID,
    ): Card {
        requireAccess(cardBoardId(cardId), userId)
        val validTitle = title?.let { validName(it, BoardRules.CARD_TITLE_MAX, "Название карточки") }
        val validDescription = description?.let { raw -> validDescription(raw) }
        val validAssignee =
            when (val patch = assignee) {
                is AssigneePatch.Set ->
                    if (store.userExists(patch.userId)) {
                        patch
                    } else {
                        throw ValidationException("Неизвестный исполнитель")
                    }
                else -> patch
            }
        val card = store.patchCard(cardId, validTitle, validDescription, validAssignee)
        store.boardIdByCard(cardId)?.let { broadcaster.boardChanged(it) }
        return card
    }

    fun moveCard(
        cardId: UUID,
        targetColumnId: UUID,
        index: Int,
        userId: UUID,
    ): Board {
        requireAccess(cardBoardId(cardId), userId)
        return store.moveCard(cardId, targetColumnId, index).also { broadcaster.boardChanged(it.id) }
    }

    fun deleteCard(
        cardId: UUID,
        userId: UUID,
    ): Board {
        requireAccess(cardBoardId(cardId), userId)
        return store.deleteCard(cardId).also { broadcaster.boardChanged(it.id) }
    }

    fun attachLabel(
        cardId: UUID,
        labelId: UUID,
        userId: UUID,
    ) {
        requireAccess(cardBoardId(cardId), userId)
        store.attachLabel(cardId, labelId)
        store.boardIdByCard(cardId)?.let { broadcaster.boardChanged(it) }
    }

    fun detachLabel(
        cardId: UUID,
        labelId: UUID,
        userId: UUID,
    ) {
        requireAccess(cardBoardId(cardId), userId)
        store.detachLabel(cardId, labelId)
        store.boardIdByCard(cardId)?.let { broadcaster.boardChanged(it) }
    }

    fun createLabel(
        name: String,
        color: String,
    ): Label {
        val validName = validName(name, BoardRules.LABEL_NAME_MAX, "Название метки")
        val labelColor = LabelColor.fromValue(color) ?: throw ValidationException("Неизвестный цвет метки")
        return store.createLabel(validName, labelColor)
    }

    fun listLabels(): List<Label> = store.listLabels()

    fun deleteLabel(labelId: UUID) {
        store.deleteLabel(labelId).forEach { broadcaster.boardChanged(it) }
    }

    /** Все учётки системы: id и имя, без пароля и логина. */
    fun listUsers(): List<UserRef> = store.listUsers()

    /** Состав допуска доски; доступен только автору. */
    fun readAccess(
        boardId: UUID,
        userId: UUID,
    ): BoardAccess {
        requireAuthor(boardId, userId)
        return store.readAccess(boardId) ?: throw NotFoundException("Доска не найдена")
    }

    /** Приглашение существующего пользователя, кроме автора доски; повтор не дублирует строку. */
    fun inviteUser(
        boardId: UUID,
        inviteeId: UUID,
        userId: UUID,
    ) {
        requireAuthor(boardId, userId)
        if (!store.userExists(inviteeId)) throw ValidationException("Неизвестный пользователь")
        if (store.isAuthor(boardId, inviteeId)) throw ValidationException("Нельзя пригласить автора доски")
        store.invite(boardId, inviteeId)
    }

    /** Отзыв приглашения; отсутствие строки — тоже успех; автора снять нельзя. */
    fun removeAccess(
        boardId: UUID,
        targetId: UUID,
        userId: UUID,
    ) {
        requireAuthor(boardId, userId)
        if (store.isAuthor(boardId, targetId)) throw ValidationException("Нельзя снять автора доски")
        store.uninvite(boardId, targetId)
        broadcaster.accessRevoked(boardId, targetId)
    }

    /** Есть ли допуск к доске (автор или приглашённый); без допуска доска как несуществующая. */
    fun hasAccess(
        boardId: UUID,
        userId: UUID,
    ): Boolean = store.hasAccess(boardId, userId)

    private fun requireAccess(
        boardId: UUID,
        userId: UUID,
    ) {
        if (!store.hasAccess(boardId, userId)) throw NotFoundException("Доска не найдена")
    }

    /** Допуск только автору: без допуска — как неизвестная доска, приглашённому — 403. */
    private fun requireAuthor(
        boardId: UUID,
        userId: UUID,
    ) {
        if (!store.hasAccess(boardId, userId)) throw NotFoundException("Доска не найдена")
        if (!store.isAuthor(boardId, userId)) throw ForbiddenException("Управлять допуском может только автор")
    }

    private fun columnBoardId(columnId: UUID): UUID = store.boardIdByColumn(columnId) ?: throw NotFoundException("Колонка не найдена")

    private fun cardBoardId(cardId: UUID): UUID = store.boardIdByCard(cardId) ?: throw NotFoundException("Карточка не найдена")

    private fun validName(
        raw: String,
        maxLength: Int,
        fieldName: String,
    ): String =
        BoardRules.trimmedName(raw, maxLength)
            ?: throw ValidationException("$fieldName должно быть от 1 до $maxLength символов")

    private fun validDescription(raw: String): String =
        raw.takeIf { it.length <= BoardRules.CARD_DESCRIPTION_MAX }
            ?: throw ValidationException("Описание не может быть длиннее ${BoardRules.CARD_DESCRIPTION_MAX} символов")
}
