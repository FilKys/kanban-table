package com.brello.adapter.realtime

import org.springframework.context.annotation.Configuration
import org.springframework.web.socket.config.annotation.EnableWebSocket
import org.springframework.web.socket.config.annotation.WebSocketConfigurer
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry

/** Регистрация живого канала /ws. Доступ решает цепочка Spring Security: /ws — authenticated. */
@Configuration
@EnableWebSocket
class WebSocketConfig(
    private val boardWebSocketHandler: BoardSocket,
) : WebSocketConfigurer {
    override fun registerWebSocketHandlers(registry: WebSocketHandlerRegistry) {
        // Проверка origin по умолчанию: проект одно-origin, канал авторизуется кукой.
        registry.addHandler(boardWebSocketHandler, "/ws")
    }
}
