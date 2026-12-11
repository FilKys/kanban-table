package com.brello.adapter.realtime

import com.brello.adapter.persistence.BrelloUser
import org.springframework.context.annotation.Configuration
import org.springframework.http.server.ServerHttpRequest
import org.springframework.http.server.ServerHttpResponse
import org.springframework.security.core.Authentication
import org.springframework.web.socket.WebSocketHandler
import org.springframework.web.socket.config.annotation.EnableWebSocket
import org.springframework.web.socket.config.annotation.WebSocketConfigurer
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry
import org.springframework.web.socket.server.HandshakeInterceptor

/** Регистрация живого канала /ws. Доступ решает цепочка Spring Security: /ws — authenticated. */
@Configuration
@EnableWebSocket
class WebSocketConfig(
    private val boardWebSocketHandler: BoardSocket,
) : WebSocketConfigurer {
    override fun registerWebSocketHandlers(registry: WebSocketHandlerRegistry) {
        // Проверка origin по умолчанию: проект одно-origin, канал авторизуется кукой.
        registry
            .addHandler(boardWebSocketHandler, "/ws")
            .addInterceptors(currentUserInterceptor())
    }

    /** Кладёт вошедшего пользователя в атрибуты сессии для проверки допуска в watch. */
    private fun currentUserInterceptor(): HandshakeInterceptor =
        object : HandshakeInterceptor {
            override fun beforeHandshake(
                request: ServerHttpRequest,
                response: ServerHttpResponse,
                wsHandler: WebSocketHandler,
                attributes: MutableMap<String, Any>,
            ): Boolean {
                val user = (request.principal as? Authentication)?.principal as? BrelloUser
                if (user != null) attributes["userId"] = user.id
                return true
            }

            override fun afterHandshake(
                request: ServerHttpRequest,
                response: ServerHttpResponse,
                wsHandler: WebSocketHandler,
                exception: Exception?,
            ) {
                // Ничего не делаем: пользователь уже в атрибутах сессии.
            }
        }
}
