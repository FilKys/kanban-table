package com.brello.application

import java.util.UUID

/**
 * Порт рассылки живых снимков доски подписчикам канала /ws.
 * Реализация — в adapter.realtime; вызывается после зафиксированной записи.
 */
interface BoardBroadcaster {
    /** Разослать подписчикам доски актуальный снимок с новой ревизией. */
    fun boardChanged(boardId: UUID)

    /** Доступ пользователя к доске отозван: снять его сокеты с этой доски. */
    fun accessRevoked(
        boardId: UUID,
        userId: UUID,
    )
}
