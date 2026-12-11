package com.brello.adapter.realtime

import com.brello.adapter.rest.BrelloHttpSpec
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import io.kotest.core.spec.Spec
import io.kotest.matchers.shouldBe
import java.net.URI
import java.net.http.HttpClient
import java.net.http.WebSocket
import java.util.concurrent.CompletionStage
import java.util.concurrent.LinkedBlockingDeque
import java.util.concurrent.TimeUnit

/**
 * Integration tests for the live WebSocket channel (/ws) against the
 * contract specs/001-brello-board/contracts/realtime.md.
 */
class CatchUpSpec : BrelloHttpSpec() {
    private val json = ObjectMapper()
    private lateinit var cookie: String
    private lateinit var csrfToken: String

    override suspend fun beforeSpec(spec: Spec) {
        super.beforeSpec(spec)
        cookie = login("alfa", "alfa")
        csrfToken = Regex("XSRF-TOKEN=([^;]+)").find(cookie)?.groupValues?.get(1) ?: ""
    }

    /**
     * Minimal WebSocket client over java.net.http.HttpClient. Text frames are
     * pushed into a queue for the awaiting assertions.
     */
    private inner class WsClient {
        private val messages = LinkedBlockingDeque<String>()
        private val listener =
            object : WebSocket.Listener {
                override fun onText(
                    webSocket: WebSocket,
                    data: CharSequence,
                    last: Boolean,
                ): CompletionStage<*>? {
                    messages.add(data.toString())
                    webSocket.request(1)
                    return null
                }
            }

        val webSocket: WebSocket =
            HttpClient
                .newHttpClient()
                .newWebSocketBuilder()
                .header("Cookie", cookie)
                .header("X-XSRF-TOKEN", csrfToken)
                .buildAsync(
                    URI.create("ws://localhost:${wsPort()}/ws"),
                    listener,
                ).orTimeout(10, TimeUnit.SECONDS)
                .join()

        fun send(payload: String) {
            webSocket.sendText(payload, true).orTimeout(5, TimeUnit.SECONDS).join()
        }

        /** Next text frame, failing the test instead of hanging. */
        fun nextMessage(): JsonNode {
            val raw = messages.poll(5, TimeUnit.SECONDS)
            check(raw != null) { "No WebSocket message arrived within 5s" }
            return json.readTree(raw)
        }
    }

    private fun wsPort(): Int = restPort()

    private fun connect(): WsClient = WsClient()

    private fun createBoard(name: String): JsonNode {
        val response = post("/api/boards", """{"name":"$name"}""", cookie)
        response.status shouldBe 201
        return json.readTree(response.body)
    }

    private fun addCard(
        columnId: String,
        title: String,
    ): JsonNode {
        val response =
            post(
                "/api/columns/$columnId/cards",
                """{"title":"$title"}""",
                cookie,
            )
        response.status shouldBe 201
        return json.readTree(response.body)
    }

    init {
        "watch with an outdated revision answers a snapshot equal to GET /api/boards/{id}" {
            val board = createBoard("Канал")
            val boardId = board["id"].asText()
            val expected = json.readTree(get("/api/boards/$boardId", cookie).body)

            val ws = connect()
            ws.send("""{"type":"watch","boardId":"$boardId","revision":0}""")

            val snapshot = ws.nextMessage()
            snapshot["type"].asText() shouldBe "snapshot"
            snapshot["revision"].asInt() shouldBe expected["revision"].asInt()
            snapshot["board"] shouldBe expected
        }

        "a description edit pushes a snapshot with the new revision to the subscriber" {
            val board = createBoard("Правка")
            val boardId = board["id"].asText()
            val columnId =
                json.readTree(get("/api/boards/$boardId", cookie).body)["columns"][0]["id"].asText()
            val card = addCard(columnId, "Задача")
            val cardId = card["id"].asText()

            val ws = connect()
            ws.send("""{"type":"watch","boardId":"$boardId","revision":0}""")
            val initial = ws.nextMessage()
            initial["type"].asText() shouldBe "snapshot"
            val initialRevision = initial["revision"].asInt()

            patch(
                "/api/cards/$cardId",
                """{"description":"новое описание"}""",
                cookie,
            ).status shouldBe 200

            val pushed = ws.nextMessage()
            pushed["type"].asText() shouldBe "snapshot"
            pushed["revision"].asInt() shouldBe (initialRevision + 1)
            pushed["board"]["columns"][0]["cards"][0]["description"].asText() shouldBe "новое описание"
        }

        "a card move pushes an updated board to the subscriber" {
            val board = createBoard("Перенос")
            val boardId = board["id"].asText()
            val columns = json.readTree(get("/api/boards/$boardId", cookie).body)["columns"]
            val card = addCard(columns[0]["id"].asText(), "Переезжающая")
            val cardId = card["id"].asText()

            val ws = connect()
            ws.send("""{"type":"watch","boardId":"$boardId","revision":0}""")
            ws.nextMessage()

            post(
                "/api/cards/$cardId/move",
                """{"columnId":"${columns[1]["id"].asText()}","index":0}""",
                cookie,
            ).status shouldBe 200

            val pushed = ws.nextMessage()
            pushed["type"].asText() shouldBe "snapshot"
            val movedColumn =
                checkNotNull(
                    pushed["board"]["columns"].firstOrNull { column ->
                        column["cards"].any { it["id"].asText() == cardId }
                    },
                ) { "Moved card $cardId not found in any column of the pushed snapshot" }
            movedColumn["id"].asText() shouldBe columns[1]["id"].asText()
            movedColumn["cards"][0]["id"].asText() shouldBe cardId
        }

        "a client with a stale revision catches up to the current state" {
            val board = createBoard("Догоняю")
            val boardId = board["id"].asText()
            val columnId =
                json.readTree(get("/api/boards/$boardId", cookie).body)["columns"][0]["id"].asText()
            addCard(columnId, "Первая")

            // Bring the board revision forward while the (future) client is offline.
            val currentRevision = json.readTree(get("/api/boards/$boardId", cookie).body)["revision"].asInt()
            post("/api/columns/$columnId/cards", """{"title":"Ещё"}""", cookie).status shouldBe 201
            val latest = json.readTree(get("/api/boards/$boardId", cookie).body)
            latest["revision"].asInt() shouldBe (currentRevision + 1)

            val ws = connect()
            // The client pretends it already shows revision 0, far behind.
            ws.send("""{"type":"watch","boardId":"$boardId","revision":0}""")

            val catchUp = ws.nextMessage()
            catchUp["type"].asText() shouldBe "snapshot"
            catchUp["revision"].asInt() shouldBe latest["revision"].asInt()
            catchUp["board"] shouldBe latest
        }
    }
}
