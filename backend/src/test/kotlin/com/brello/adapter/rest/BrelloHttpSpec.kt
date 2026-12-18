package com.brello.adapter.rest

import com.brello.BrelloApplication
import io.kotest.core.spec.Spec
import io.kotest.core.spec.style.FreeSpec
import org.springframework.boot.SpringApplication
import org.springframework.boot.web.context.WebServerApplicationContext
import org.springframework.context.ApplicationContextInitializer
import org.springframework.context.ConfigurableApplicationContext
import org.springframework.test.context.support.TestPropertySourceUtils
import org.testcontainers.containers.PostgreSQLContainer
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.sql.DriverManager

/**
 * Shared integration harness: a real PostgreSQL plus the Spring Boot
 * application on a random port, exercised over plain HTTP.
 *
 * Two PostgreSQL modes:
 * - default: a Testcontainers PostgreSQL (requires a working Docker pull);
 * - fallback: an already running PostgreSQL pointed to by BRELLO_TEST_JDBC_URL
 *   (optional BRELLO_TEST_DB_USER / BRELLO_TEST_DB_PASSWORD, default brello/brello).
 *   In this mode the public schema is dropped and recreated before each spec,
 *   so the tests stay isolated and repeatable.
 */
abstract class BrelloHttpSpec : FreeSpec() {
    private val externalJdbcUrl: String? = System.getenv("BRELLO_TEST_JDBC_URL")

    private val postgres =
        externalJdbcUrl?.let { null } ?: PostgreSQLContainer("postgres:16-alpine").also {
            configureDockerHost()
        }

    companion object {
        /**
         * Docker Desktop on macOS exposes its socket under ~/.docker/run/docker.sock.
         * Point docker-java there when DOCKER_HOST is not set, so Testcontainers finds it.
         */
        private fun configureDockerHost() {
            // The local Docker Desktop proxy answers old API versions with a broken
            // response, so pin a modern API version for docker-java.
            if (System.getenv("DOCKER_API_VERSION") == null) {
                System.setProperty("api.version", "1.44")
            }
            if (System.getenv("DOCKER_HOST") != null) return
            val desktopSocket = System.getProperty("user.home") + "/.docker/run/docker.sock"
            if (java.nio.file.Files
                    .exists(
                        java.nio.file.Path
                            .of(desktopSocket),
                    )
            ) {
                System.setProperty("docker.host", "unix://$desktopSocket")
            }
        }
    }

    private lateinit var app: ConfigurableApplicationContext
    private var port: Int = -1

    private val client: HttpClient = HttpClient.newHttpClient()

    override suspend fun beforeSpec(spec: Spec) {
        val datasource =
            if (postgres != null) {
                postgres.start()
                mapOf(
                    "spring.datasource.url" to postgres.jdbcUrl,
                    "spring.datasource.username" to postgres.username,
                    "spring.datasource.password" to postgres.password,
                )
            } else {
                cleanExternalSchema()
                val user = System.getenv("BRELLO_TEST_DB_USER") ?: "brello"
                val password = System.getenv("BRELLO_TEST_DB_PASSWORD") ?: "brello"
                mapOf(
                    "spring.datasource.url" to externalJdbcUrl!!,
                    "spring.datasource.username" to user,
                    "spring.datasource.password" to password,
                )
            }
        val springApp = SpringApplication(BrelloApplication::class.java)
        // Properties added here sit above application.yaml in the environment,
        // unlike setDefaultProperties, which has the lowest precedence and is
        // silently overridden by application.yaml.
        springApp.addInitializers(
            ApplicationContextInitializer<ConfigurableApplicationContext> { context ->
                TestPropertySourceUtils.addInlinedPropertiesToEnvironment(
                    context,
                    *(datasource + mapOf("server.port" to "0"))
                        .map { (key, value) -> "$key=$value" }
                        .toTypedArray(),
                )
            },
        )
        app = springApp.run()
        port = (app as WebServerApplicationContext).webServer.port
    }

    /** The random port the application is serving on, e.g. for WebSocket clients. */
    protected fun restPort(): Int = port

    /** JDBC URL of the PostgreSQL behind the running application (valid after beforeSpec). */
    protected fun jdbcUrl(): String = postgres?.jdbcUrl ?: externalJdbcUrl!!

    protected fun jdbcUser(): String = postgres?.username ?: (System.getenv("BRELLO_TEST_DB_USER") ?: "brello")

    protected fun jdbcPassword(): String = postgres?.password ?: (System.getenv("BRELLO_TEST_DB_PASSWORD") ?: "brello")

    override suspend fun afterSpec(spec: Spec) {
        app.close()
        postgres?.stop()
    }

    private fun cleanExternalSchema() {
        // Refuse to wipe anything that does not look like a dedicated test
        // database: either a test=1 query flag or a brello-test database label.
        val url = externalJdbcUrl!!
        val looksLikeTestDb = url.contains("brello-test", ignoreCase = true) || url.contains("test=1")
        check(looksLikeTestDb) {
            "BRELLO_TEST_JDBC_URL must point to a dedicated test database " +
                "(URL must contain 'brello-test' or '?test=1'), refusing to drop schema for: $url"
        }
        val user = System.getenv("BRELLO_TEST_DB_USER") ?: "brello"
        val password = System.getenv("BRELLO_TEST_DB_PASSWORD") ?: "brello"
        DriverManager.getConnection(externalJdbcUrl, user, password).use { connection ->
            connection.createStatement().use { statement ->
                statement.execute("DROP SCHEMA IF EXISTS public CASCADE")
                statement.execute("CREATE SCHEMA public")
            }
        }
    }

    data class HttpAnswer(
        val status: Int,
        val body: String,
        /** The session (HttpOnly) cookie, e.g. "SESSION=abc". */
        val setCookie: String?,
        /** All cookies as "name=value; name=value", including the CSRF cookie. */
        val allCookies: String?,
    )

    /** Logs in and returns all cookies ("SESSION=...; XSRF-TOKEN=...") for later requests. */
    fun login(
        login: String,
        password: String,
    ): String {
        val response = post("/api/session", """{"login":"$login","password":"$password"}""")
        check(response.status == 204) { "Login as $login failed with ${response.status}" }
        return response.allCookies!!
    }

    fun get(
        path: String,
        cookie: String? = null,
    ): HttpAnswer =
        exchange(
            requestBuilder(path, cookie).GET().build(),
        )

    fun post(
        path: String,
        jsonBody: String,
        cookie: String? = null,
    ): HttpAnswer =
        exchange(
            requestBuilder(path, cookie)
                .POST(HttpRequest.BodyPublishers.ofString(jsonBody))
                .header("Content-Type", "application/json")
                .build(),
        )

    fun delete(
        path: String,
        cookie: String? = null,
    ): HttpAnswer =
        exchange(
            requestBuilder(path, cookie).DELETE().build(),
        )

    fun patch(
        path: String,
        jsonBody: String,
        cookie: String? = null,
    ): HttpAnswer =
        exchange(
            requestBuilder(path, cookie)
                .method("PATCH", HttpRequest.BodyPublishers.ofString(jsonBody))
                .header("Content-Type", "application/json")
                .build(),
        )

    private fun requestBuilder(
        path: String,
        cookie: String?,
    ): HttpRequest.Builder {
        val builder = HttpRequest.newBuilder().uri(uri(path))
        if (cookie != null) {
            builder.header("Cookie", cookie)
            // The CSRF cookie value doubles as the CSRF header for mutating requests.
            Regex("XSRF-TOKEN=([^;]+)").find(cookie)?.groupValues?.get(1)?.let { token ->
                builder.header("X-XSRF-TOKEN", token)
            }
        }
        return builder
    }

    private fun uri(path: String): URI = URI.create("http://localhost:$port$path")

    private fun exchange(request: HttpRequest): HttpAnswer {
        val response = client.send(request, HttpResponse.BodyHandlers.ofString())
        // Several Set-Cookie headers may arrive (CSRF plus session); the session
        // cookie is the one marked HttpOnly.
        val cookies = response.headers().allValues("Set-Cookie")
        val allCookies = cookies.joinToString("; ") { it.substringBefore(";") }
        return HttpAnswer(
            status = response.statusCode(),
            body = response.body(),
            setCookie =
                cookies.firstOrNull { it.contains("HttpOnly", ignoreCase = true) }
                    ?: cookies.firstOrNull(),
            allCookies = allCookies.ifEmpty { null },
        )
    }
}
