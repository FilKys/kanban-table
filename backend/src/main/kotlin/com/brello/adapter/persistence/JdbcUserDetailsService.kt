package com.brello.adapter.persistence

import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.security.core.userdetails.UserDetails
import org.springframework.security.core.userdetails.UserDetailsService
import org.springframework.security.core.userdetails.UsernameNotFoundException
import org.springframework.stereotype.Repository
import java.util.UUID

/** Читает учётки из таблицы users: пароль сверяется по password_hash (BCrypt). */
@Repository
class JdbcUserDetailsService(
    private val jdbc: JdbcTemplate,
) : UserDetailsService {
    override fun loadUserByUsername(username: String): UserDetails {
        val users =
            jdbc.query(
                "SELECT id, login, display_name, password_hash FROM users WHERE login = ?",
                { rs, _ ->
                    BrelloUser(
                        id = rs.getObject("id", UUID::class.java),
                        login = rs.getString("login"),
                        displayName = rs.getString("display_name"),
                        passwordHash = rs.getString("password_hash"),
                    )
                },
                username,
            )
        return users.firstOrNull() ?: throw UsernameNotFoundException("Unknown login")
    }
}
