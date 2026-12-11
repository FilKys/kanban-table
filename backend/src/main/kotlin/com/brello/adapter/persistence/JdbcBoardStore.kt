package com.brello.adapter.persistence

import com.brello.application.AssigneePatch
import com.brello.application.BoardFilter
import com.brello.application.BoardStore
import com.brello.application.MoveCard
import com.brello.application.MoveColumn
import com.brello.application.NotFoundException
import com.brello.application.ValidationException
import com.brello.domain.Board
import com.brello.domain.BoardAccess
import com.brello.domain.BoardRules
import com.brello.domain.BoardSummary
import com.brello.domain.Card
import com.brello.domain.Column
import com.brello.domain.Label
import com.brello.domain.LabelColor
import com.brello.domain.UserRef
import org.springframework.dao.DuplicateKeyException
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository
import org.springframework.transaction.support.TransactionTemplate
import java.util.UUID

/**
 * JDBC-реализация порта доски. Любая запись идёт в одной транзакции:
 * SELECT … FOR UPDATE на строку boards, затем revision = revision + 1,
 * затем сама правка и чтение снимка внутри той же транзакции.
 * Уникальности позиций deferrable initially deferred, поэтому перенумерация
 * не ловит конфликт в середине транзакции. Удаление колонки и доски
 * опирается на каскады схемы.
 */
@Repository
class JdbcBoardStore(
    private val jdbc: JdbcTemplate,
    private val transactions: TransactionTemplate,
) : BoardStore {
    // Допуск: автор или приглашённый (data-model «Доступ»); порядок создания.
    override fun listBoards(userId: UUID): List<BoardSummary> =
        jdbc.query(
            """
            SELECT id, name, revision FROM boards
            WHERE author_id = ?
               OR EXISTS (SELECT 1 FROM board_access a WHERE a.board_id = boards.id AND a.user_id = ?)
            ORDER BY created_at, id
            """.trimIndent(),
            { rs, _ ->
                BoardSummary(
                    id = rs.getObject("id", UUID::class.java),
                    name = rs.getString("name"),
                    revision = rs.getInt("revision"),
                )
            },
            userId,
            userId,
        )

    override fun userExists(userId: UUID): Boolean {
        val found =
            jdbc.query(
                "SELECT id FROM users WHERE id = ?",
                { rs, _ -> rs.getObject("id", UUID::class.java) },
                userId,
            )
        return found.isNotEmpty()
    }

    override fun hasAccess(
        boardId: UUID,
        userId: UUID,
    ): Boolean =
        jdbc
            .query(
                """
                SELECT 1 FROM boards b
                WHERE b.id = ?
                  AND (b.author_id = ?
                       OR EXISTS (SELECT 1 FROM board_access a WHERE a.board_id = b.id AND a.user_id = ?))
                """.trimIndent(),
                { rs, _ -> rs.getInt(1) },
                boardId,
                userId,
                userId,
            ).isNotEmpty()

    override fun isAuthor(
        boardId: UUID,
        userId: UUID,
    ): Boolean =
        jdbc
            .query(
                "SELECT 1 FROM boards WHERE id = ? AND author_id = ?",
                { rs, _ -> rs.getInt(1) },
                boardId,
                userId,
            ).isNotEmpty()

    // Чтение в одной транзакции: ревизия и содержимое снимка из одной ревизии.
    override fun readBoard(
        boardId: UUID,
        filter: BoardFilter,
    ): Board? = transactions.execute { loadBoard(boardId, filter) }

    override fun createBoard(
        name: String,
        authorId: UUID,
    ): Board {
        val boardId = UUID.randomUUID()
        // Новая доска получает revision = 0 и три колонки по умолчанию за одну транзакцию.
        return transactions.execute {
            jdbc.update("INSERT INTO boards (id, name, revision, author_id) VALUES (?, ?, 0, ?)", boardId, name, authorId)
            BoardRules.DEFAULT_COLUMNS.forEachIndexed { index, columnName ->
                jdbc.update(
                    "INSERT INTO columns (id, board_id, name, position) VALUES (?, ?, ?, ?)",
                    UUID.randomUUID(),
                    boardId,
                    columnName,
                    index,
                )
            }
            loadBoard(boardId, NO_FILTER)!!
        } ?: throw IllegalStateException("Пустая транзакция")
    }

    override fun renameBoard(
        boardId: UUID,
        name: String,
    ): Board =
        writeSnapshot(boardId) {
            jdbc.update("UPDATE boards SET name = ? WHERE id = ?", name, boardId)
        }

    override fun deleteBoard(boardId: UUID) {
        write(boardId) {
            jdbc.update("DELETE FROM boards WHERE id = ?", boardId)
        }
    }

    override fun createColumn(
        boardId: UUID,
        name: String,
    ): Board =
        writeSnapshot(boardId) {
            val position =
                jdbc.queryForObject("SELECT COUNT(*) FROM columns WHERE board_id = ?", Int::class.java, boardId)
            jdbc.update(
                "INSERT INTO columns (id, board_id, name, position) VALUES (?, ?, ?, ?)",
                UUID.randomUUID(),
                boardId,
                name,
                position,
            )
        }

    override fun renameColumn(
        columnId: UUID,
        name: String,
    ): Board {
        val boardId = boardIdOfColumn(columnId)
        return writeSnapshot(boardId) {
            jdbc.update("UPDATE columns SET name = ? WHERE id = ?", name, columnId)
        }
    }

    override fun moveColumn(
        columnId: UUID,
        index: Int,
    ): Board {
        val boardId = boardIdOfColumn(columnId)
        return writeSnapshot(boardId) {
            // Порядок считает application-слой, адаптер только исполняет.
            val reordered =
                MoveColumn.reorder(
                    orderedColumnIds = columnIds(boardId),
                    columnId = columnId,
                    index = index,
                )
            reordered.forEachIndexed { position, id ->
                jdbc.update("UPDATE columns SET position = ? WHERE id = ?", position, id)
            }
        }
    }

    override fun deleteColumn(columnId: UUID): Board {
        val boardId = boardIdOfColumn(columnId)
        return writeSnapshot(boardId) {
            jdbc.update("DELETE FROM columns WHERE id = ?", columnId)
            val remaining = columnIds(boardId)
            remaining.forEachIndexed { position, id ->
                jdbc.update("UPDATE columns SET position = ? WHERE id = ?", position, id)
            }
        }
    }

    override fun createCard(
        columnId: UUID,
        title: String,
        description: String,
    ): Card {
        val boardId = boardIdOfColumn(columnId)
        val newId = UUID.randomUUID()
        return transactions.execute {
            lockAndBump(boardId)
            val position =
                jdbc.queryForObject("SELECT COUNT(*) FROM cards WHERE column_id = ?", Int::class.java, columnId)
            jdbc.update(
                "INSERT INTO cards (id, column_id, title, description, position) VALUES (?, ?, ?, ?, ?)",
                newId,
                columnId,
                title,
                description,
                position,
            )
            loadCard(newId)!!
        } ?: throw IllegalStateException("Пустая транзакция")
    }

    override fun patchCard(
        cardId: UUID,
        title: String?,
        description: String?,
        assignee: AssigneePatch,
    ): Card {
        val boardId = boardIdOfCard(cardId)
        // Правка полей не трогает position и column_id: SET строится только из присланных полей.
        val sets = mutableListOf<String>()
        val params = mutableListOf<Any>()
        title?.let {
            sets.add("title = ?")
            params.add(it)
        }
        description?.let {
            sets.add("description = ?")
            params.add(it)
        }
        when (assignee) {
            is AssigneePatch.Set -> {
                sets.add("assignee_id = ?")
                params.add(assignee.userId)
            }
            AssigneePatch.Clear -> sets.add("assignee_id = NULL")
            AssigneePatch.Keep -> Unit
        }
        return transactions.execute {
            // Пустой PATCH (ничего не прислано) не блокирует доску, не растит ревизию и не пишет cards.
            if (sets.isNotEmpty()) {
                lockAndBump(boardId)
                params.add(cardId)
                val updated =
                    jdbc.update("UPDATE cards SET ${sets.joinToString(", ")} WHERE id = ?", *params.toTypedArray())
                // Карточку могли удалить в очереди до нас — это 404, а не пустой ответ.
                if (updated == 0) throw NotFoundException("Карточка не найдена")
            }
            loadCard(cardId) ?: throw NotFoundException("Карточка не найдена")
        } ?: throw IllegalStateException("Пустая транзакция")
    }

    override fun moveCard(
        cardId: UUID,
        targetColumnId: UUID,
        index: Int,
    ): Board {
        val boardId = boardIdOfCard(cardId)
        return writeSnapshot(boardId) {
            // Колонку источника и доску цели читаем уже под блокировкой доски.
            val targetBoardId = boardIdOfColumn(targetColumnId)
            if (targetBoardId != boardId) throw NotFoundException("Колонка не найдена")
            val sourceColumnId = columnIdOfCard(cardId)
            // Порядок и зажим индекса считает application-слой, адаптер только исполняет.
            val sourceIds = cardIds(sourceColumnId)
            val move =
                MoveCard.plan(
                    cardId = cardId,
                    sourceColumnId = sourceColumnId,
                    targetColumnId = targetColumnId,
                    index = index,
                    sourceIds = sourceIds,
                    // В ту же колонку списки совпадают — второй запрос не нужен.
                    targetIds = if (sourceColumnId == targetColumnId) sourceIds else cardIds(targetColumnId),
                )
            // При переносе в ту же колонку перенумерация sourceOrder полностью
            // перекрывается targetOrder — исполняем только её.
            if (!move.sameColumn) {
                move.sourceOrder.forEachIndexed { position, id ->
                    jdbc.update("UPDATE cards SET position = ? WHERE id = ?", position, id)
                }
            }
            if (!move.sameColumn) {
                jdbc.update("UPDATE cards SET column_id = ? WHERE id = ?", targetColumnId, cardId)
            }
            move.targetOrder.forEachIndexed { position, id ->
                jdbc.update("UPDATE cards SET position = ? WHERE id = ?", position, id)
            }
        }
    }

    override fun deleteCard(cardId: UUID): Board {
        val boardId = boardIdOfCard(cardId)
        return writeSnapshot(boardId) {
            // Колонку читаем под блокировкой: до нас карточку могли перенести.
            val columnId = columnIdOfCard(cardId)
            val deleted = jdbc.update("DELETE FROM cards WHERE id = ?", cardId)
            if (deleted == 0) throw NotFoundException("Карточка не найдена")
            cardIds(columnId).forEachIndexed { position, id ->
                jdbc.update("UPDATE cards SET position = ? WHERE id = ?", position, id)
            }
        }
    }

    override fun attachLabel(
        cardId: UUID,
        labelId: UUID,
    ) {
        val boardId = boardIdOfCard(cardId)
        write(boardId) {
            requireLabel(labelId)
            // Повтор той же метки оставляет одну связь.
            jdbc.update(
                "INSERT INTO card_labels (card_id, label_id) VALUES (?, ?) ON CONFLICT DO NOTHING",
                cardId,
                labelId,
            )
        }
    }

    override fun detachLabel(
        cardId: UUID,
        labelId: UUID,
    ) {
        val boardId = boardIdOfCard(cardId)
        write(boardId) {
            requireLabel(labelId)
            jdbc.update("DELETE FROM card_labels WHERE card_id = ? AND label_id = ?", cardId, labelId)
        }
    }

    override fun createLabel(
        name: String,
        color: LabelColor,
    ): Label {
        val labelId = UUID.randomUUID()
        try {
            jdbc.update("INSERT INTO labels (id, name, color) VALUES (?, ?, ?)", labelId, name, color.value)
        } catch (e: DuplicateKeyException) {
            throw ValidationException("Имя метки уже занято")
        }
        return Label(labelId, name, color)
    }

    override fun listLabels(): List<Label> =
        jdbc.query("SELECT id, name, color FROM labels ORDER BY name") { rs, _ ->
            Label(
                id = rs.getObject("id", UUID::class.java),
                name = rs.getString("name"),
                color = LabelColor.fromValue(rs.getString("color"))!!,
            )
        }

    override fun boardIdByColumn(columnId: UUID): UUID? =
        jdbc
            .query(
                "SELECT board_id FROM columns WHERE id = ?",
                { rs, _ -> rs.getObject("board_id", UUID::class.java) },
                columnId,
            ).firstOrNull()

    override fun boardIdByCard(cardId: UUID): UUID? =
        jdbc
            .query(
                "SELECT c.board_id FROM columns c JOIN cards k ON k.column_id = c.id WHERE k.id = ?",
                { rs, _ -> rs.getObject("board_id", UUID::class.java) },
                cardId,
            ).firstOrNull()

    override fun deleteLabel(labelId: UUID): List<UUID> {
        // Карточки теряют метку — это запись в их досках: блокируем и растим ревизию каждой затронутой.
        // Затронутые доски возвращаются из транзакции — без гонки с параллельной привязкой метки.
        return transactions.execute {
            requireLabel(labelId)
            val affectedBoards =
                jdbc.query(
                    """
                    SELECT DISTINCT c.board_id
                    FROM card_labels cl
                    JOIN cards k ON cl.card_id = k.id
                    JOIN columns c ON k.column_id = c.id
                    WHERE cl.label_id = ?
                    """.trimIndent(),
                    { rs, _ -> rs.getObject("board_id", UUID::class.java) },
                    labelId,
                )
            affectedBoards.forEach { lockAndBump(it) }
            jdbc.update("DELETE FROM labels WHERE id = ?", labelId)
            affectedBoards
        } ?: throw IllegalStateException("Пустая транзакция")
    }

    override fun listUsers(): List<UserRef> =
        jdbc.query("SELECT id, display_name FROM users ORDER BY created_at, id") { rs, _ ->
            UserRef(
                id = rs.getObject("id", UUID::class.java),
                displayName = rs.getString("display_name"),
            )
        }

    override fun readAccess(boardId: UUID): BoardAccess? {
        val author =
            jdbc
                .query(
                    "SELECT u.id, u.display_name FROM boards b JOIN users u ON u.id = b.author_id WHERE b.id = ?",
                    { rs, _ ->
                        UserRef(
                            id = rs.getObject("id", UUID::class.java),
                            displayName = rs.getString("display_name"),
                        )
                    },
                    boardId,
                ).firstOrNull() ?: return null
        val invitees =
            jdbc.query(
                """
                SELECT u.id, u.display_name
                FROM board_access a JOIN users u ON u.id = a.user_id
                WHERE a.board_id = ?
                ORDER BY u.created_at, u.id
                """.trimIndent(),
                { rs, _ ->
                    UserRef(
                        id = rs.getObject("id", UUID::class.java),
                        displayName = rs.getString("display_name"),
                    )
                },
                boardId,
            )
        return BoardAccess(authorId = author.id, invitees = invitees)
    }

    // Повтор той же пары оставляет одну строку.
    override fun invite(
        boardId: UUID,
        userId: UUID,
    ) {
        jdbc.update("INSERT INTO board_access (board_id, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING", boardId, userId)
    }

    override fun uninvite(
        boardId: UUID,
        userId: UUID,
    ) {
        jdbc.update("DELETE FROM board_access WHERE board_id = ? AND user_id = ?", boardId, userId)
    }

    // ----- Запись с блокировкой доски -----

    /** Транзакция записи: блокирует строку доски, растит ревизию, затем выполняет [block]. */
    private fun <T> write(
        boardId: UUID,
        block: () -> T,
    ): T =
        transactions.execute {
            lockAndBump(boardId)
            block()
        } ?: throw IllegalStateException("Пустая транзакция")

    /** Запись с чтением снимка доски в той же транзакции, до фиксации. */
    private fun writeSnapshot(
        boardId: UUID,
        block: () -> Unit,
    ): Board =
        transactions.execute {
            lockAndBump(boardId)
            block()
            loadBoard(boardId, NO_FILTER)!!
        } ?: throw IllegalStateException("Пустая транзакция")

    /** SELECT … FOR UPDATE на строку доски + revision = revision + 1. */
    private fun lockAndBump(boardId: UUID) {
        val locked =
            jdbc.query(
                "SELECT id FROM boards WHERE id = ? FOR UPDATE",
                { rs, _ -> rs.getObject("id", UUID::class.java) },
                boardId,
            )
        if (locked.isEmpty()) throw NotFoundException("Доска не найдена")
        jdbc.update("UPDATE boards SET revision = revision + 1 WHERE id = ?", boardId)
    }

    // ----- Служебные выборки -----

    private fun columnIds(boardId: UUID): List<UUID> =
        jdbc.query(
            "SELECT id FROM columns WHERE board_id = ? ORDER BY position",
            { rs, _ -> rs.getObject("id", UUID::class.java) },
            boardId,
        )

    private fun cardIds(columnId: UUID): List<UUID> =
        jdbc.query(
            "SELECT id FROM cards WHERE column_id = ? ORDER BY position",
            { rs, _ -> rs.getObject("id", UUID::class.java) },
            columnId,
        )

    private fun boardIdOfColumn(columnId: UUID): UUID =
        jdbc
            .query(
                "SELECT board_id FROM columns WHERE id = ?",
                { rs, _ -> rs.getObject("board_id", UUID::class.java) },
                columnId,
            ).firstOrNull() ?: throw NotFoundException("Колонка не найдена")

    private fun boardIdOfCard(cardId: UUID): UUID =
        jdbc
            .query(
                "SELECT c.board_id FROM columns c JOIN cards k ON k.column_id = c.id WHERE k.id = ?",
                { rs, _ -> rs.getObject("board_id", UUID::class.java) },
                cardId,
            ).firstOrNull() ?: throw NotFoundException("Карточка не найдена")

    private fun columnIdOfCard(cardId: UUID): UUID =
        jdbc
            .query(
                "SELECT column_id FROM cards WHERE id = ?",
                { rs, _ -> rs.getObject("column_id", UUID::class.java) },
                cardId,
            ).firstOrNull() ?: throw NotFoundException("Карточка не найдена")

    private fun requireLabel(labelId: UUID) {
        val found =
            jdbc.query(
                "SELECT id FROM labels WHERE id = ?",
                { rs, _ -> rs.getObject("id", UUID::class.java) },
                labelId,
            )
        if (found.isEmpty()) throw NotFoundException("Метка не найдена")
    }

    // ----- Снимок доски -----

    private fun loadBoard(
        boardId: UUID,
        filter: BoardFilter,
    ): Board? {
        val board =
            jdbc
                .query(
                    "SELECT id, name, revision, author_id FROM boards WHERE id = ?",
                    { rs, _ ->
                        Board(
                            id = rs.getObject("id", UUID::class.java),
                            name = rs.getString("name"),
                            revision = rs.getInt("revision"),
                            authorId = rs.getObject("author_id", UUID::class.java),
                            columns = emptyList(),
                        )
                    },
                    boardId,
                ).firstOrNull() ?: return null

        val columns =
            jdbc.query(
                "SELECT id, name, position FROM columns WHERE board_id = ? ORDER BY position",
                { rs, _ ->
                    Column(
                        id = rs.getObject("id", UUID::class.java),
                        name = rs.getString("name"),
                        position = rs.getInt("position"),
                        cards = emptyList(),
                    )
                },
                boardId,
            )
        val cards = cardsOfBoard(boardId)
        val byColumn = cards.groupBy { it.columnId }
        val columnsWithCards =
            columns.map { column ->
                column.copy(
                    cards =
                        (byColumn[column.id] ?: emptyList())
                            .filter { card -> matches(filter, card.card, card.card.labelIds) }
                            .map { it.card },
                )
            }
        return board.copy(columns = columnsWithCards)
    }

    /** Карточка с её колонкой; метки уже внутри карточки. */
    private data class CardRow(
        val columnId: UUID,
        val card: Card,
    )

    private fun cardsOfBoard(boardId: UUID): List<CardRow> {
        val labels = labelsOfBoard(boardId)
        return jdbc
            .query(
                """
                SELECT k.id, k.column_id, k.title, k.description, k.assignee_id, k.position
                FROM cards k JOIN columns c ON k.column_id = c.id
                WHERE c.board_id = ?
                ORDER BY k.position
                """.trimIndent(),
                { rs, _ ->
                    val id = rs.getObject("id", UUID::class.java)
                    CardRow(
                        columnId = rs.getObject("column_id", UUID::class.java),
                        card =
                            Card(
                                id = id,
                                title = rs.getString("title"),
                                description = rs.getString("description") ?: "",
                                assigneeId = rs.getObject("assignee_id", UUID::class.java),
                                position = rs.getInt("position"),
                                labelIds = labels[id] ?: emptyList(),
                            ),
                    )
                },
                boardId,
            )
    }

    private fun labelsOfBoard(boardId: UUID): Map<UUID, List<UUID>> {
        val pairs =
            jdbc.query(
                """
                SELECT cl.card_id, cl.label_id
                FROM card_labels cl
                JOIN cards k ON cl.card_id = k.id
                JOIN columns c ON k.column_id = c.id
                JOIN labels l ON cl.label_id = l.id
                WHERE c.board_id = ?
                ORDER BY l.name, cl.label_id
                """.trimIndent(),
                { rs, _ ->
                    rs.getObject("card_id", UUID::class.java) to rs.getObject("label_id", UUID::class.java)
                },
                boardId,
            )
        return pairs.groupBy({ it.first }, { it.second })
    }

    private fun loadCard(cardId: UUID): Card? {
        val row =
            jdbc
                .query(
                    "SELECT column_id, title, description, assignee_id, position FROM cards WHERE id = ?",
                    { rs, _ ->
                        Card(
                            id = cardId,
                            title = rs.getString("title"),
                            description = rs.getString("description") ?: "",
                            assigneeId = rs.getObject("assignee_id", UUID::class.java),
                            position = rs.getInt("position"),
                            labelIds = emptyList(),
                        )
                    },
                    cardId,
                ).firstOrNull() ?: return null
        val labelIds =
            jdbc.query(
                """
                SELECT cl.label_id
                FROM card_labels cl JOIN labels l ON cl.label_id = l.id
                WHERE cl.card_id = ?
                ORDER BY l.name, cl.label_id
                """.trimIndent(),
                { rs, _ -> rs.getObject("label_id", UUID::class.java) },
                cardId,
            )
        return row.copy(labelIds = labelIds)
    }

    companion object {
        private val NO_FILTER = BoardFilter(assigneeId = null, assigneeNone = false, labelIds = emptyList())

        /** Правило «Фильтр чтения» из data-model: оба условия действуют вместе. */
        private fun matches(
            filter: BoardFilter,
            card: Card,
            labelIds: List<UUID>,
        ): Boolean {
            val assigneeMatches =
                when {
                    filter.assigneeId != null -> card.assigneeId == filter.assigneeId
                    filter.assigneeNone -> card.assigneeId == null
                    else -> true
                }
            val labelMatches = filter.labelIds.isEmpty() || labelIds.any { it in filter.labelIds }
            return assigneeMatches && labelMatches
        }
    }
}
