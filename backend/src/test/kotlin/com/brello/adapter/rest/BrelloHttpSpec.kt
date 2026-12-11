package com.brello.adapter.rest

import com.brello.BrelloApplication
import io.kotest.core.spec.Spec
import io.kotest.core.spec.style.FreeSpec
import org.springframework.boot.SpringApplication
import org.springframework.boot.web.context.WebServerApplicationContext
import org.springframework.context.ConfigurableApplicationContext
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
        springApp.setDefaultProperties(
            datasource +
                mapOf(
                    "server.port" to "0",
                    "spring.liquibase.enabled" to "false",
                ),
        )
        app = springApp.run()
        port = (app as WebServerApplicationContext).webServer.port
    }

    override suspend fun afterSpec(spec: Spec) {
        app.close()
        postgres?.stop()
    }

    private fun cleanExternalSchema() {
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
        val setCookie: String?,
    )

    fun get(path: String): HttpAnswer =
        exchange(
            HttpRequest
                .newBuilder()
                .GET()
                .uri(uri(path))
                .build(),
        )

    fun post(
        path: String,
        jsonBody: String,
    ): HttpAnswer =
        exchange(
            HttpRequest
                .newBuilder()
                .POST(HttpRequest.BodyPublishers.ofString(jsonBody))
                .header("Content-Type", "application/json")
                .uri(uri(path))
                .build(),
        )

    private fun uri(path: String): URI = URI.create("http://localhost:$port$path")

    private fun exchange(request: HttpRequest): HttpAnswer {
        val response = client.send(request, HttpResponse.BodyHandlers.ofString())
        // Several Set-Cookie headers may arrive (CSRF plus session); the session
        // cookie is the one marked HttpOnly.
        val cookies = response.headers().allValues("Set-Cookie")
        return HttpAnswer(
            status = response.statusCode(),
            body = response.body(),
            setCookie = cookies.firstOrNull { it.contains("HttpOnly", ignoreCase = true) } ?: cookies.firstOrNull(),
        )
    }
}
