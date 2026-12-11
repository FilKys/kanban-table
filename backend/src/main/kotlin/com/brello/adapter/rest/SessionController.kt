package com.brello.adapter.rest

import com.brello.adapter.persistence.BrelloUser
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.security.authentication.AuthenticationManager
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken
import org.springframework.security.core.AuthenticationException
import org.springframework.security.core.context.SecurityContextHolder
import org.springframework.security.web.context.HttpSessionSecurityContextRepository
import org.springframework.security.web.context.SecurityContextRepository
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import java.util.UUID

data class LoginRequest(
    val login: String,
    val password: String,
)

data class MeResponse(
    val id: UUID,
    val login: String,
    val displayName: String,
)

@RestController
class SessionController(
    private val authenticationManager: AuthenticationManager,
) {
    private val securityContextRepository: SecurityContextRepository = HttpSessionSecurityContextRepository()

    @PostMapping("/api/session")
    fun login(
        @RequestBody request: LoginRequest,
        httpRequest: HttpServletRequest,
        httpResponse: HttpServletResponse,
    ): ResponseEntity<ApiError> {
        val authentication =
            try {
                authenticationManager.authenticate(
                    UsernamePasswordAuthenticationToken.unauthenticated(request.login, request.password),
                )
            } catch (e: AuthenticationException) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(ApiError("Неверный логин или пароль"))
            }
        val context = SecurityContextHolder.createEmptyContext()
        context.authentication = authentication
        SecurityContextHolder.setContext(context)
        securityContextRepository.saveContext(context, httpRequest, httpResponse)
        return ResponseEntity.status(HttpStatus.NO_CONTENT).build()
    }

    @GetMapping("/api/me")
    fun me(): MeResponse {
        // Учётки читаются из users через JDBC; principal обязан быть строкой users.
        val principal = SecurityContextHolder.getContext().authentication?.principal
        check(principal is BrelloUser) { "Principal is not a Brello user" }
        return MeResponse(principal.id, principal.login, principal.displayName)
    }
}
