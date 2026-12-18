package com.brello.adapter.persistence

import com.brello.application.AssistantStore
import com.brello.domain.AssistantDialog
import com.brello.domain.AssistantEntry
import com.brello.domain.DialogStatus
import com.brello.domain.EntryKind
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.jdbc.core.RowMapper
import org.springframework.stereotype.Repository
import java.time.OffsetDateTime
import java.util.UUID

/** JDBC-реализация порта диалогов помощника. Доски и users здесь только читаются через внешние ключи. */
@Repository
class JdbcAssistantStore(
    private val jdbc: JdbcTemplate,
) : AssistantStore {
    override fun createDialog(userId: UUID): AssistantDialog {
        val id = UUID.randomUUID()
        jdbc.update("INSERT INTO assistant_dialogs (id, user_id) VALUES (?, ?)", id, userId)
        return findDialog(id) ?: throw IllegalStateException("Диалог не найден после вставки")
    }

    override fun listDialogs(
        userId: UUID,
        status: DialogStatus,
    ): List<AssistantDialog> =
        jdbc.query(
            "$DIALOG_SELECT WHERE user_id = ? AND status = ? ORDER BY updated_at DESC, id",
            DIALOG_MAPPER,
            userId,
            status.value,
        )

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
        const val DIALOG_SELECT =
            "SELECT id, user_id, title, status, board_id, summary, pending_action, prompt_tokens, created_at, updated_at " +
                "FROM assistant_dialogs"
        const val ENTRY_SELECT =
            "SELECT id, dialog_id, kind, body, tool_name, tool_args, created_at FROM assistant_entries"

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
