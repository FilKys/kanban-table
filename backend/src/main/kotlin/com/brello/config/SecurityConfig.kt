package com.brello.config

import jakarta.servlet.FilterChain
import jakarta.servlet.ServletException
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.http.HttpMethod
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.security.authentication.AuthenticationManager
import org.springframework.security.authentication.ProviderManager
import org.springframework.security.authentication.dao.DaoAuthenticationProvider
import org.springframework.security.config.annotation.web.builders.HttpSecurity
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity
import org.springframework.security.core.GrantedAuthority
import org.springframework.security.core.userdetails.UserDetails
import org.springframework.security.core.userdetails.UserDetailsService
import org.springframework.security.core.userdetails.UsernameNotFoundException
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder
import org.springframework.security.crypto.password.PasswordEncoder
import org.springframework.security.web.SecurityFilterChain
import org.springframework.security.web.authentication.logout.CookieClearingLogoutHandler
import org.springframework.security.web.authentication.logout.HttpStatusReturningLogoutSuccessHandler
import org.springframework.security.web.csrf.CookieCsrfTokenRepository
import org.springframework.security.web.csrf.CsrfFilter
import org.springframework.security.web.csrf.CsrfToken
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler
import org.springframework.security.web.util.matcher.AntPathRequestMatcher
import org.springframework.web.filter.OncePerRequestFilter
import java.nio.charset.StandardCharsets
import java.util.UUID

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

private class BrelloUserDetailsService(
    private val users: Map<String, BrelloUser>,
) : UserDetailsService {
    override fun loadUserByUsername(username: String): UserDetails {
        val user = users[username] ?: throw UsernameNotFoundException("Unknown login")
        return user
    }
}

/**
 * Writes the deferred CSRF token to the XSRF-TOKEN cookie on every request,
 * so page scripts can read it and send the XSRF header on mutating requests.
 */
private class CsrfCookieFilter : OncePerRequestFilter() {
    @Throws(ServletException::class, java.io.IOException::class)
    override fun doFilterInternal(
        request: HttpServletRequest,
        response: HttpServletResponse,
        filterChain: FilterChain,
    ) {
        val csrfToken = request.getAttribute(CsrfToken::class.java.name) as? CsrfToken
        csrfToken?.token
        filterChain.doFilter(request, response)
    }
}

private fun writeUnauthorized(response: HttpServletResponse) {
    response.status = HttpStatus.UNAUTHORIZED.value()
    response.contentType = MediaType.APPLICATION_JSON_VALUE
    response.characterEncoding = StandardCharsets.UTF_8.name()
    response.writer.write("""{"message":"Требуется вход"}""")
}

@Configuration
@EnableWebSecurity
class SecurityConfig {
    private val demoUsers: Map<String, BrelloUser> =
        listOf(
            BrelloUser(
                id = UUID.fromString("00000000-0000-0000-0000-000000000001"),
                login = "alfa",
                displayName = "Альфа",
                passwordHash = "\$2a\$10\$9lw28HD.cSMOyDKtm548y.bsp5aviuRhp86CyDzW5DjkCfuxGS/wa",
            ),
            BrelloUser(
                id = UUID.fromString("00000000-0000-0000-0000-000000000002"),
                login = "beta",
                displayName = "Бета",
                passwordHash = "\$2a\$10\$dr4yy1rxNlZns1RNEDGPbemAbiiyNnxQo4uZj6EVP8Y5lvpnP0qMC",
            ),
        ).associateBy { it.login }

    @Bean
    fun passwordEncoder(): PasswordEncoder = BCryptPasswordEncoder()

    @Bean
    fun userDetailsService(): UserDetailsService = BrelloUserDetailsService(demoUsers)

    @Bean
    fun authenticationManager(
        userDetailsService: UserDetailsService,
        passwordEncoder: PasswordEncoder,
    ): AuthenticationManager {
        val provider = DaoAuthenticationProvider()
        provider.setUserDetailsService(userDetailsService)
        provider.setPasswordEncoder(passwordEncoder)
        return ProviderManager(provider)
    }

    @Bean
    fun securityFilterChain(http: HttpSecurity): SecurityFilterChain {
        http
            .csrf { csrf ->
                csrf
                    .csrfTokenRepository(CookieCsrfTokenRepository.withHttpOnlyFalse())
                    .csrfTokenRequestHandler(CsrfTokenRequestAttributeHandler())
                    .ignoringRequestMatchers(AntPathRequestMatcher("/api/session", HttpMethod.POST.name()))
            }.authorizeHttpRequests { authorize ->
                authorize
                    .requestMatchers("/", "/index.html", "/assets/**", "/favicon.ico")
                    .permitAll()
                    .requestMatchers("/api/health", "/api/session")
                    .permitAll()
                    .requestMatchers("/swagger-ui.html", "/swagger-ui/**", "/v3/api-docs/**")
                    .permitAll()
                    .anyRequest()
                    .authenticated()
            }.exceptionHandling { exceptions ->
                exceptions.authenticationEntryPoint { _, response, _ -> writeUnauthorized(response) }
            }.requestCache { it.disable() }
            .logout { logout ->
                logout
                    .logoutRequestMatcher(AntPathRequestMatcher("/api/session", "DELETE"))
                    .invalidateHttpSession(true)
                    .addLogoutHandler(CookieClearingLogoutHandler("JSESSIONID"))
                    .logoutSuccessHandler(HttpStatusReturningLogoutSuccessHandler(HttpStatus.NO_CONTENT))
            }.addFilterAfter(CsrfCookieFilter(), CsrfFilter::class.java)
        return http.build()
    }
}
