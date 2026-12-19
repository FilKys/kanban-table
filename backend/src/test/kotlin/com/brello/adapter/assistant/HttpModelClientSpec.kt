package com.brello.adapter.assistant

import com.fasterxml.jackson.databind.ObjectMapper
import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import io.kotest.core.spec.style.FreeSpec
import io.kotest.matchers.shouldBe
import java.net.InetAddress
import java.net.InetSocketAddress
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

/**
 * T003 (US1): HttpModelClient.loadedContextTokens() calls GET {origin}/api/v0/models
 * (origin = baseUrl minus the trailing /v1) and returns loaded_context_length of the
 * loaded model with the configured id — never max_context_length. 404, an empty list,
 * a model that is not loaded, and a non-positive loaded_context_length all give null.
 */
class HttpModelClientSpec : FreeSpec() {
    private val json = ObjectMapper()

    private var server: HttpServer? = null
    private var port: Int = 0

    /** JSON body served for GET /api/v0/models, or null to answer 404. */
    @Volatile
    private var modelsBody: String? = null

    private fun startStub() {
        val created = HttpServer.create(InetSocketAddress(InetAddress.getByName("127.0.0.1"), 0), 0)
        created.createContext("/api/v0/models") { exchange -> serveModels(exchange) }
        created.executor = Executors.newSingleThreadExecutor { runnable -> Thread(runnable, "models-stub").apply { isDaemon = true } }
        created.start()
        server = created
        port = created.address.port
    }

    private fun serveModels(exchange: HttpExchange) {
        try {
            val body = modelsBody
            if (body == null) {
                exchange.sendResponseHeaders(404, -1)
            } else {
                val bytes = body.toByteArray(Charsets.UTF_8)
                exchange.responseHeaders.add("Content-Type", "application/json")
                exchange.sendResponseHeaders(200, bytes.size.toLong())
                exchange.responseBody.use { it.write(bytes) }
            }
        } finally {
            exchange.close()
        }
    }

    private fun model(vararg fields: Pair<String, Any?>): String = json.writeValueAsString(mapOf<String, Any?>(*fields))

    private fun modelsBody(vararg models: String): String = """{"data":[${models.joinToString(",")}]}"""

    private fun client(): HttpModelClient =
        HttpModelClient(
            BrelloAiProperties(baseUrl = "http://127.0.0.1:$port/v1", model = "stub", contextCacheSeconds = 0),
            json,
        )

    init {
        "with contextCacheSeconds > 0 the second loadedContextTokens() call is served from cache" {
            val requests = AtomicInteger()
            val created = HttpServer.create(InetSocketAddress(InetAddress.getByName("127.0.0.1"), 0), 0)
            created.createContext("/api/v0/models") { exchange ->
                requests.incrementAndGet()
                serveModels(exchange)
            }
            created.executor =
                Executors.newSingleThreadExecutor { runnable ->
                    Thread(runnable, "models-stub-ttl").apply { isDaemon = true }
                }
            created.start()
            try {
                modelsBody =
                    modelsBody(
                        model(
                            "id" to "stub",
                            "state" to "loaded",
                            "loaded_context_length" to 100000,
                            "max_context_length" to 200000,
                        ),
                    )
                val ttlClient =
                    HttpModelClient(
                        BrelloAiProperties(
                            baseUrl = "http://127.0.0.1:${created.address.port}/v1",
                            model = "stub",
                            contextCacheSeconds = 30,
                        ),
                        json,
                    )
                ttlClient.loadedContextTokens() shouldBe 100000
                ttlClient.loadedContextTokens() shouldBe 100000
                requests.get() shouldBe 1
            } finally {
                created.stop(0)
            }
        }

        "a loaded model with the matching id reports loaded_context_length, not max_context_length" {
            startStub()
            try {
                modelsBody =
                    modelsBody(
                        model("id" to "other", "state" to "loaded", "loaded_context_length" to 7777, "max_context_length" to 9999),
                        model("id" to "stub", "state" to "loaded", "loaded_context_length" to 100000, "max_context_length" to 200000),
                    )
                client().loadedContextTokens() shouldBe 100000
            } finally {
                server?.stop(0)
            }
        }

        "a 404 from the models endpoint gives null" {
            startStub()
            try {
                modelsBody = null
                client().loadedContextTokens() shouldBe null
            } finally {
                server?.stop(0)
            }
        }

        "an empty data list gives null" {
            startStub()
            try {
                modelsBody = modelsBody()
                client().loadedContextTokens() shouldBe null
            } finally {
                server?.stop(0)
            }
        }

        "a matching id that is not loaded gives null" {
            startStub()
            try {
                modelsBody =
                    modelsBody(
                        model("id" to "stub", "state" to "not-loaded", "loaded_context_length" to 100000, "max_context_length" to 200000),
                    )
                client().loadedContextTokens() shouldBe null
            } finally {
                server?.stop(0)
            }
        }

        "a non-positive loaded_context_length gives null" {
            startStub()
            try {
                modelsBody =
                    modelsBody(
                        model("id" to "stub", "state" to "loaded", "loaded_context_length" to 0, "max_context_length" to 200000),
                        model("id" to "stub2", "state" to "loaded", "loaded_context_length" to -5, "max_context_length" to 200000),
                    )
                client().loadedContextTokens() shouldBe null
            } finally {
                server?.stop(0)
            }
        }
    }
}
