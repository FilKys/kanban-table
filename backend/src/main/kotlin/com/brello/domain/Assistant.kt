package com.brello.domain

import java.time.Instant
import java.util.UUID

/** Статус диалога помощника: рабочий или в архиве. */
enum class DialogStatus(
    val value: String,
) {
    ACTIVE("active"),
    ARCHIVED("archived"),
    ;

    companion object {
        fun fromValue(raw: String): DialogStatus = entries.first { it.value == raw }
    }
}

/** Вид записи ленты диалога. */
enum class EntryKind(
    val value: String,
) {
    USER("user"),
    ASSISTANT("assistant"),
    TOOL("tool"),
    MARKER("marker"),
    ;

    companion object {
        fun fromValue(raw: String): EntryKind = entries.first { it.value == raw }
    }
}

/**
 * Диалог помощника одного пользователя. [summary] и [pendingAction] наружу в API не отдаются:
 * сводка уходит только модели, отложенное удаление — только как вопрос в ленте.
 */
data class AssistantDialog(
    val id: UUID,
    val userId: UUID,
    val title: String,
    val status: DialogStatus,
    val boardId: UUID?,
    val summary: String?,
    val pendingAction: String?,
    val promptTokens: Int,
    val createdAt: Instant,
    val updatedAt: Instant,
    /** Последнее открытие диалога человеком; null, пока диалог не открывали. */
    val lastReadAt: Instant? = null,
)

/** Запись ленты диалога. */
data class AssistantEntry(
    val id: UUID,
    val dialogId: UUID,
    val kind: EntryKind,
    val body: String,
    val toolName: String?,
    val toolArgs: String?,
    val createdAt: Instant,
)

object AssistantRules {
    const val TITLE_MAX = 200

    /** Текст записи-маркера после сжатия ранней части диалога. */
    const val COMPACTED_MARKER = "ранняя часть сжата"

    /** Сколько ответов модели с вызовами инструментов допустимо в одном ходе. */
    const val MAX_TOOL_REPLIES = 12

    /** Сколько последних ходов остаётся в запросе дословно после сжатия. */
    const val VERBATIM_TURNS = 3

    /** Окно считается занятым, когда доля токенов запроса достигает 80%. */
    fun windowFull(
        promptTokens: Int,
        contextTokens: Int,
    ): Boolean = promptTokens.toLong() * 5 >= contextTokens.toLong() * 4
}
