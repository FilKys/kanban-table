package com.brello.adapter.persistence

import org.springframework.security.core.GrantedAuthority
import org.springframework.security.core.userdetails.UserDetails
import java.util.UUID

/** Вошедший пользователь: учётка из таблицы users. */
data class BrelloUser(
    val id: UUID,
    val login: String,
    val displayName: String,
    val passwordHash: String,
) : UserDetails {
    override fun getUsername(): String = login

    override fun getPassword(): String = passwordHash

    override fun getAuthorities(): Collection<GrantedAuthority> = emptyList()

    override fun isAccountNonExpired(): Boolean = true

    override fun isAccountNonLocked(): Boolean = true

    override fun isCredentialsNonExpired(): Boolean = true

    override fun isEnabled(): Boolean = true
}
