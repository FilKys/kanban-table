package com.brello.adapter.persistence

import com.brello.application.AssistantSearchRow
import com.brello.application.AssistantStore
import com.brello.domain.AssistantDialog
import com.brello.domain.AssistantEntry
import com.brello.domain.DialogStatus
import com.brello.domain.EntryKind
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.jdbc.core.RowMapper
import org.springframework.stereotype.Repository
import org.springframework.transaction.support.TransactionTemplate
import java.time.OffsetDateTime
import java.util.UUID

/** JDBC-реализация порта диалогов помощника. Доски и users здесь только читаются через внешние ключи. */
@Repository
class JdbcAssistantStore(
    private val jdbc: JdbcTemplate,
    private val transactions: TransactionTemplate,
) : AssistantStore {
    override fun createDialog(
        userId: UUID,
        boardId: UUID?,
    ): AssistantDialog {
        val id = UUID.randomUUID()
        jdbc.update("INSERT INTO assistant_dialogs (id, user_id, board_id) VALUES (?, ?, ?)", id, userId, boardId)
        return findDialog(id) ?: throw IllegalStateException("Диалог не найден после вставки")
    }

    override fun startDialog(
        id: UUID,
        userId: UUID,
        boardId: UUID?,
        text: String,
        title: String,
    ): AssistantDialog {
        // Строка диалога и реплика человека фиксируются одной транзакцией: либо обе, либо ни одной.
        transactions.execute {
            jdbc.update("INSERT INTO assistant_dialogs (id, user_id, board_id, title) VALUES (?, ?, ?, ?)", id, userId, boardId, title)
            jdbc.update(
                "INSERT INTO assistant_entries (id, dialog_id, kind, body, tool_name, tool_args, created_at) " +
                    "VALUES (?, ?, ?, ?, NULL, NULL, clock_timestamp())",
                UUID.randomUUID(),
                id,
                EntryKind.USER.value,
                text,
            )
            jdbc.update("UPDATE assistant_dialogs SET updated_at = now() WHERE id = ?", id)
        }
        return findDialog(id) ?: throw IllegalStateException("Диалог не найден после вставки")
    }

    override fun listDialogs(
        userId: UUID,
        status: DialogStatus,
        boardId: UUID?,
    ): List<AssistantDialog> =
        if (boardId == null) {
            jdbc.query(
                "$DIALOG_SELECT WHERE user_id = ? AND status = ? ORDER BY updated_at DESC, id",
                DIALOG_MAPPER,
                userId,
                status.value,
            )
        } else {
            jdbc.query(
                "$DIALOG_SELECT WHERE user_id = ? AND status = ? AND board_id = ? ORDER BY updated_at DESC, id",
                DIALOG_MAPPER,
                userId,
                status.value,
                boardId,
            )
        }

    override fun searchDialogs(
        userId: UUID,
        status: DialogStatus,
        query: String,
    ): List<AssistantSearchRow> {
        val pattern = likePattern(query)
        val found =
            jdbc.query(
                SEARCH_SELECT,
                SEARCH_MAPPER,
                pattern,
                pattern,
                pattern,
                pattern,
                userId,
                status.value,
                pattern,
                pattern,
                pattern,
                userId,
                userId,
            )
        return found.map { row ->
            AssistantSearchRow(
                dialogId = row.dialogId,
                title = row.title,
                status = row.status,
                boardId = row.boardId,
                boardName = row.boardName,
                snippet =
                    if (row.titleMatched) {
                        row.title.take(SNIPPET_MAX)
                    } else {
                        snippet(query, row.matchedBody ?: row.title)
                    },
            )
        }
    }

    override fun findDialog(dialogId: UUID): AssistantDialog? =
        jdbc.query("$DIALOG_SELECT WHERE id = ?", DIALOG_MAPPER, dialogId).firstOrNull()

    override fun setStatus(
        dialogId: UUID,
        status: DialogStatus,
    ) {
        jdbc.update("UPDATE assistant_dialogs SET status = ?, updated_at = now() WHERE id = ?", status.value, dialogId)
    }

    override fun setTitleIfBlank(
        dialogId: UUID,
        title: String,
    ) {
        jdbc.update("UPDATE assistant_dialogs SET title = ? WHERE id = ? AND title = ''", title, dialogId)
    }

    override fun setBoard(
        dialogId: UUID,
        boardId: UUID?,
    ) {
        jdbc.update("UPDATE assistant_dialogs SET board_id = ?, updated_at = now() WHERE id = ?", boardId, dialogId)
    }

    override fun setSummary(
        dialogId: UUID,
        summary: String?,
    ) {
        jdbc.update("UPDATE assistant_dialogs SET summary = ?, updated_at = now() WHERE id = ?", summary, dialogId)
    }

    override fun setPendingAction(
        dialogId: UUID,
        pendingAction: String?,
    ) {
        jdbc.update("UPDATE assistant_dialogs SET pending_action = ? WHERE id = ?", pendingAction, dialogId)
    }

    override fun setPromptTokens(
        dialogId: UUID,
        promptTokens: Int,
    ) {
        jdbc.update("UPDATE assistant_dialogs SET prompt_tokens = ? WHERE id = ?", promptTokens, dialogId)
    }

    override fun markRead(dialogId: UUID) {
        jdbc.update("UPDATE assistant_dialogs SET last_read_at = now() WHERE id = ?", dialogId)
    }

    override fun appendEntry(
        dialogId: UUID,
        kind: EntryKind,
        body: String,
        toolName: String?,
        toolArgs: String?,
    ): AssistantEntry {
        val id = UUID.randomUUID()
        // clock_timestamp(), а не now(): записи одного хода должны различаться по времени.
        jdbc.update(
            "INSERT INTO assistant_entries (id, dialog_id, kind, body, tool_name, tool_args, created_at) " +
                "VALUES (?, ?, ?, ?, ?, ?, clock_timestamp())",
            id,
            dialogId,
            kind.value,
            body,
            toolName,
            toolArgs,
        )
        jdbc.update("UPDATE assistant_dialogs SET updated_at = now() WHERE id = ?", dialogId)
        return jdbc.query("$ENTRY_SELECT WHERE id = ?", ENTRY_MAPPER, id).first()
    }

    override fun listEntries(dialogId: UUID): List<AssistantEntry> =
        jdbc.query("$ENTRY_SELECT WHERE dialog_id = ? ORDER BY created_at, id", ENTRY_MAPPER, dialogId)

    private companion object {
        /** Знаки LIKE-шаблона в запросе ищутся как сами знаки. */
        fun likePattern(query: String): String = "%" + query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"

        /** Кусок текста не длиннее 80 знаков, содержащий совпадение. */
        fun snippet(
            query: String,
            source: String,
        ): String {
            if (source.length <= SNIPPET_MAX) return source
            val idx = source.lowercase().indexOf(query.lowercase())
            if (idx < 0) return source.take(SNIPPET_MAX)
            var start = (idx - SNIPPET_MAX / 4).coerceAtLeast(0)
            val end = (start + SNIPPET_MAX).coerceAtMost(source.length)
            start = (end - SNIPPET_MAX).coerceAtLeast(0)
            return source.substring(start, end)
        }

        const val SNIPPET_MAX = 80

        const val DIALOG_SELECT =
            "SELECT id, user_id, title, status, board_id, summary, pending_action, prompt_tokens, created_at, updated_at, last_read_at " +
                "FROM assistant_dialogs"
        const val ENTRY_SELECT =
            "SELECT id, dialog_id, kind, body, tool_name, tool_args, created_at FROM assistant_entries"

        /**
         * Совпал заголовок или текст записей человека, помощника и инструмента (у записи
         * инструмента это её текст или аргументы с результатом); маркер и сводка не ищутся.
         * Диалог с доской без допуска (не автор и не приглашённый) не входит.
         */
        val SEARCH_SELECT =
            """
            SELECT d.id, d.title, d.status, d.board_id, b.name AS board_name,
                   d.title ILIKE ? AS title_matched,
                   (SELECT CASE WHEN e.body ILIKE ? THEN e.body ELSE e.tool_args END
                    FROM assistant_entries e
                    WHERE e.dialog_id = d.id AND e.kind IN ('user', 'assistant', 'tool')
                      AND (e.body ILIKE ? OR e.tool_args ILIKE ?)
                    ORDER BY e.created_at DESC, e.id DESC LIMIT 1) AS matched_body
            FROM assistant_dialogs d
            LEFT JOIN boards b ON b.id = d.board_id
            WHERE d.user_id = ? AND d.status = ?
              AND (d.title ILIKE ?
                   OR EXISTS (SELECT 1 FROM assistant_entries e2
                              WHERE e2.dialog_id = d.id AND e2.kind IN ('user', 'assistant', 'tool')
                                AND (e2.body ILIKE ? OR e2.tool_args ILIKE ?)))
              AND (d.board_id IS NULL OR EXISTS (
                    SELECT 1 FROM boards ab
                    WHERE ab.id = d.board_id
                      AND (ab.author_id = ? OR EXISTS (SELECT 1 FROM board_access ax WHERE ax.board_id = ab.id AND ax.user_id = ?))))
            ORDER BY d.updated_at DESC, d.id
            """.trimIndent()

        /** Внутренняя строка выборки поиска: до вырезки куска. */
        data class SearchRow(
            val dialogId: UUID,
            val title: String,
            val status: String,
            val boardId: UUID?,
            val boardName: String?,
            val titleMatched: Boolean,
            val matchedBody: String?,
        )

        val SEARCH_MAPPER =
            RowMapper { rs, _ ->
                SearchRow(
                    dialogId = rs.getObject("id", UUID::class.java),
                    title = rs.getString("title"),
                    status = rs.getString("status"),
                    boardId = rs.getObject("board_id", UUID::class.java),
                    boardName = rs.getString("board_name"),
                    titleMatched = rs.getBoolean("title_matched"),
                    matchedBody = rs.getString("matched_body"),
                )
            }

        val DIALOG_MAPPER =
            RowMapper { rs, _ ->
                AssistantDialog(
                    id = rs.getObject("id", UUID::class.java),
                    userId = rs.getObject("user_id", UUID::class.java),
                    title = rs.getString("title"),
                    status = DialogStatus.fromValue(rs.getString("status")),
                    boardId = rs.getObject("board_id", UUID::class.java),
                    summary = rs.getString("summary"),
                    pendingAction = rs.getString("pending_action"),
                    promptTokens = rs.getInt("prompt_tokens"),
                    createdAt = rs.getObject("created_at", OffsetDateTime::class.java).toInstant(),
                    updatedAt = rs.getObject("updated_at", OffsetDateTime::class.java).toInstant(),
                    lastReadAt = rs.getObject("last_read_at", OffsetDateTime::class.java)?.toInstant(),
                )
            }

        val ENTRY_MAPPER =
            RowMapper { rs, _ ->
                AssistantEntry(
                    id = rs.getObject("id", UUID::class.java),
                    dialogId = rs.getObject("dialog_id", UUID::class.java),
                    kind = EntryKind.fromValue(rs.getString("kind")),
                    body = rs.getString("body"),
                    toolName = rs.getString("tool_name"),
                    toolArgs = rs.getString("tool_args"),
                    createdAt = rs.getObject("created_at", OffsetDateTime::class.java).toInstant(),
                )
            }
    }
}
