package com.brello.adapter.assistant

import com.brello.application.ModelClient
import com.brello.application.ModelException
import com.brello.application.ModelMessage
import com.brello.application.ModelReply
import com.brello.application.ModelRequest
import com.brello.application.ModelToolCall
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.databind.node.ObjectNode
import org.springframework.stereotype.Component
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration

/** Клиент OpenAI-совместимого `POST {baseUrl}/chat/completions` (LM Studio) на java.net.http. */
@Component
class HttpModelClient(
    private val properties: BrelloAiProperties,
    private val json: ObjectMapper,
) : ModelClient {
    private val client: HttpClient = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build()

    // Отдельный клиент для GET /models: короткий connect-таймаут, чтобы не делить долгий чатовый клиент с быстрым опросом.
    private val modelsClient: HttpClient =
        HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(MODELS_CONNECT_TIMEOUT_SECONDS)).build()

    // Неизменяемый холдер кэша: читатель видит пару (метка времени, значение) целиком, без разрыва.
    private data class CachedContext(
        val atNanos: Long,
        val tokens: Int?,
    )

    @Volatile
    private var cachedContext: CachedContext? = null

    override fun isReachable(): Boolean =
        runCatching {
            val uri = URI.create(properties.baseUrl)
            val port =
                if (uri.port > 0) {
                    uri.port
                } else if (uri.scheme == "https") {
                    HTTPS_PORT
                } else {
                    HTTP_PORT
                }
            Socket().use { it.connect(InetSocketAddress(uri.host, port), CONNECT_PROBE_MS) }
        }.isSuccess

    override fun complete(
        request: ModelRequest,
        onWire: (direction: String, body: String) -> Unit,
    ): ModelReply {
        var response = post(body(request, withThinkingOff = true), onWire)
        // Шлюз, который не знает chat_template_kwargs, отвечает 400: повторяем без лишнего поля.
        if (response.statusCode() == HTTP_BAD_REQUEST) {
            response = post(body(request, withThinkingOff = false), onWire)
        }
        if (response.statusCode() !in HTTP_OK_RANGE) {
            throw ModelException("Модель ответила кодом ${response.statusCode()}")
        }
        return parse(response.body())
    }

    /** Окно посылки из GET {origin}/api/v0/models; любые неудачи дают null. Результат кэшируется на contextCacheSeconds. */
    override fun loadedContextTokens(): Int? {
        val ttlNanos = properties.contextCacheSeconds * 1_000_000_000L
        if (ttlNanos <= 0) return fetchLoadedContextTokens()
        val cached = cachedContext
        if (cached != null && System.nanoTime() - cached.atNanos < ttlNanos) return cached.tokens
        val fresh = fetchLoadedContextTokens()
        cachedContext = CachedContext(atNanos = System.nanoTime(), tokens = fresh)
        return fresh
    }

    /** Один запрос к /api/v0/models; не бросает исключений. */
    private fun fetchLoadedContextTokens(): Int? =
        runCatching {
            val origin = properties.baseUrl.trimEnd('/').removeSuffix("/v1")
            val request =
                HttpRequest
                    .newBuilder(URI.create(origin + MODELS_PATH))
                    .timeout(Duration.ofSeconds(MODELS_TIMEOUT_SECONDS))
                    .GET()
                    .build()
            val response = modelsClient.send(request, HttpResponse.BodyHandlers.ofString())
            if (response.statusCode() !in HTTP_OK_RANGE) return null
            val data = json.readTree(response.body())?.path("data") ?: return null
            if (data.isMissingNode || !data.isArray) return null
            data
                .firstOrNull { it.path("id").asText("") == properties.model && it.path("state").asText("") == "loaded" }
                ?.path("loaded_context_length")
                ?.takeIf { it.isIntegralNumber && it.canConvertToInt() && it.intValue() > 0 }
                ?.intValue()
        }.onFailure { cause ->
            // Прерывание не глотаем: восстанавливаем флаг, но наружу всё равно null.
            if (cause is InterruptedException) Thread.currentThread().interrupt()
        }.getOrNull()

    private fun post(
        body: String,
        onWire: (String, String) -> Unit,
    ): HttpResponse<String> {
        val httpRequest =
            HttpRequest
                .newBuilder(URI.create(properties.baseUrl.trimEnd('/') + "/chat/completions"))
                .timeout(Duration.ofMinutes(REQUEST_TIMEOUT_MINUTES))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build()
        onWire("request", body)
        val response =
            try {
                client.send(httpRequest, HttpResponse.BodyHandlers.ofString())
            } catch (e: IOException) {
                throw ModelException("Модель недоступна: ${e.message}", e)
            } catch (e: InterruptedException) {
                Thread.currentThread().interrupt()
                throw ModelException("Запрос к модели прерван", e)
            }
        onWire("response", response.body())
        return response
    }

    private fun body(
        request: ModelRequest,
        withThinkingOff: Boolean,
    ): String {
        val root = json.createObjectNode()
        root.put("model", properties.model)
        root.set<JsonNode>("messages", json.createArrayNode().also { array -> request.messages.forEach { array.add(message(it)) } })
        request.tools?.let { tools ->
            root.set<JsonNode>(
                "tools",
                json.createArrayNode().also { array ->
                    tools.forEach { tool ->
                        val function =
                            json
                                .createObjectNode()
                                .put("name", tool.name)
                                .put("description", tool.description)
                        function.set<JsonNode>("parameters", json.valueToTree(tool.parameters))
                        array.addObject().put("type", "function").set<JsonNode>("function", function)
                    }
                },
            )
        }
        root.put("temperature", TEMPERATURE)
        if (withThinkingOff) {
            root.set<JsonNode>("chat_template_kwargs", json.createObjectNode().put("enable_thinking", false))
        }
        return json.writeValueAsString(root)
    }

    private fun message(message: ModelMessage): ObjectNode {
        val node = json.createObjectNode()
        node.put("role", message.role)
        node.put("content", message.content)
        if (message.toolCalls.isNotEmpty()) {
            val calls = node.putArray("tool_calls")
            message.toolCalls.forEach { call ->
                val function = json.createObjectNode().put("name", call.name).put("arguments", call.arguments)
                calls
                    .addObject()
                    .put("id", call.id)
                    .put("type", "function")
                    .set<JsonNode>("function", function)
            }
        }
        message.toolCallId?.let { node.put("tool_call_id", it) }
        return node
    }

    private fun parse(raw: String): ModelReply {
        val root =
            try {
                json.readTree(raw)
            } catch (e: IOException) {
                throw ModelException("Ответ модели не разобран", e)
            }
        val message = root?.path("choices")?.path(0)?.path("message")
        if (message == null || message.isMissingNode) throw ModelException("В ответе модели нет choices[0].message")
        val content = message.path("content").takeIf { it.isTextual }?.asText()
        val calls =
            message.path("tool_calls").mapIndexedNotNull { index, call ->
                val function = call.path("function")
                val name = function.path("name").asText("")
                if (name.isEmpty()) return@mapIndexedNotNull null
                val arguments = function.path("arguments")
                ModelToolCall(
                    id = call.path("id").asText("").ifBlank { "call_$index" },
                    name = name,
                    arguments =
                        if (arguments.isTextual) {
                            arguments.asText()
                        } else if (arguments.isMissingNode) {
                            "{}"
                        } else {
                            arguments.toString()
                        },
                )
            }
        val promptTokens =
            root
                .path("usage")
                .path("prompt_tokens")
                .takeIf { it.isNumber }
                ?.asInt()
        return ModelReply(content, calls, promptTokens)
    }

    private companion object {
        const val TEMPERATURE = 0.2
        const val CONNECT_PROBE_MS = 500
        const val HTTP_PORT = 80
        const val HTTPS_PORT = 443
        const val HTTP_BAD_REQUEST = 400
        const val REQUEST_TIMEOUT_MINUTES = 5L
        const val MODELS_PATH = "/api/v0/models"
        const val MODELS_CONNECT_TIMEOUT_SECONDS = 2L
        const val MODELS_TIMEOUT_SECONDS = 3L
        val HTTP_OK_RANGE = 200..299
    }
}
