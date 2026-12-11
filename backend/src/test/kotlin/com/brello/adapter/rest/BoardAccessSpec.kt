package com.brello.adapter.rest

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import io.kotest.core.spec.Spec
import io.kotest.matchers.collections.shouldContain
import io.kotest.matchers.collections.shouldNotContain
import io.kotest.matchers.shouldBe
import java.net.URI
import java.net.http.HttpClient
import java.net.http.WebSocket
import java.util.concurrent.CompletionStage
import java.util.concurrent.LinkedBlockingDeque
import java.util.concurrent.TimeUnit

/**
 * Integration tests for board access (specs/008-board-access): a new board is
 * private to its author, an invite grants view+edit, revocation takes the board
 * away and tears down the revoked user's live watch.
 */
class BoardAccessSpec : BrelloHttpSpec() {
    private val json = ObjectMapper()
    private lateinit var alfa: String
    private lateinit var beta: String

    override suspend fun beforeSpec(spec: Spec) {
        super.beforeSpec(spec)
        alfa = login("alfa", "alfa")
        beta = login("beta", "beta")
    }

    private fun createBoard(
        name: String,
        cookie: String,
    ): JsonNode {
        val response = post("/api/boards", """{"name":"$name"}""", cookie)
        response.status shouldBe 201
        return json.readTree(response.body)
    }

    private fun invite(
        boardId: String,
        userId: String,
        cookie: String,
    ): HttpAnswer = post("/api/boards/$boardId/access", """{"userId":"$userId"}""", cookie)

    private fun revoke(
        boardId: String,
        userId: String,
        cookie: String,
    ): HttpAnswer = delete("/api/boards/$boardId/access/$userId", cookie)

    private fun boardIds(cookie: String): List<String> = json.readTree(get("/api/boards", cookie).body).map { it["id"].asText() }

    private fun boardNames(cookie: String): List<String> = json.readTree(get("/api/boards", cookie).body).map { it["name"].asText() }

    /** Minimal WebSocket client; text frames go into a queue (like CatchUpSpec). */
    private inner class WsClient(
        cookie: String,
    ) {
        private val messages = LinkedBlockingDeque<String>()
        private val csrfToken = Regex("XSRF-TOKEN=([^;]+)").find(cookie)?.groupValues?.get(1) ?: ""

        val webSocket: WebSocket =
            HttpClient
                .newHttpClient()
                .newWebSocketBuilder()
                .header("Cookie", cookie)
                .header("X-XSRF-TOKEN", csrfToken)
                .buildAsync(
                    URI.create("ws://localhost:${restPort()}/ws"),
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
                    },
                ).orTimeout(10, TimeUnit.SECONDS)
                .join()

        fun send(payload: String) {
            webSocket.sendText(payload, true).orTimeout(5, TimeUnit.SECONDS).join()
        }

        fun nextMessage(): JsonNode {
            val raw = messages.poll(5, TimeUnit.SECONDS)
            check(raw != null) { "No WebSocket message arrived within 5s" }
            return json.readTree(raw)
        }

        /** null, если ничего не пришло за отведённое время. */
        fun quietMessage(): JsonNode? = messages.poll(1, TimeUnit.SECONDS)?.let { json.readTree(it) }
    }

    init {
        "GET /api/users lists accounts with id and displayName" {
            val response = get("/api/users", alfa)
            response.status shouldBe 200
            val users = json.readTree(response.body)
            val byId = users.associateBy { it["id"].asText() }
            byId.size shouldBe 2
            byId[ALFA]!!["displayName"].asText() shouldBe "Альфа"
            byId[BETA]!!["displayName"].asText() shouldBe "Бета"
            users.forEach {
                it.has("login") shouldBe false
                it.has("password") shouldBe false
                it.has("passwordHash") shouldBe false
            }
        }

        "a fresh board is invisible to beta: not in the list, GET answers 404, snapshot carries authorId" {
            val board = createBoard("Секрет", alfa)
            val boardId = board["id"].asText()
            board["authorId"].asText() shouldBe ALFA

            boardIds(beta) shouldNotContainId boardId

            val response = get("/api/boards/$boardId", beta)
            response.status shouldBe 404
        }

        "after an invite beta sees the board in the list and can edit a card" {
            val board = createBoard("Доступная", alfa)
            val boardId = board["id"].asText()
            val columnId = json.readTree(get("/api/boards/$boardId", alfa).body)["columns"][0]["id"].asText()
            val card =
                post("/api/columns/$columnId/cards", """{"title":"Задача"}""", alfa)
                    .let { json.readTree(it.body) }

            invite(boardId, BETA, alfa).status shouldBe 204

            boardIds(beta) shouldContainId boardId
            get("/api/boards/$boardId", beta).status shouldBe 200

            val patched =
                patch(
                    "/api/cards/${card["id"].asText()}",
                    """{"title":"Правка Беты"}""",
                    beta,
                )
            patched.status shouldBe 200
        }

        "a repeated invite stays a single row" {
            val board = createBoard("Повтор", alfa)
            val boardId = board["id"].asText()

            invite(boardId, BETA, alfa).status shouldBe 204
            invite(boardId, BETA, alfa).status shouldBe 204

            val access = json.readTree(get("/api/boards/$boardId/access", alfa).body)
            access["invitees"].size() shouldBe 1
            access["invitees"][0]["id"].asText() shouldBe BETA
            access["invitees"][0]["displayName"].asText() shouldBe "Бета"
            access["authorId"].asText() shouldBe ALFA
        }

        "after revocation beta loses the board: gone from the list, GET answers 404" {
            val board = createBoard("Отзыв", alfa)
            val boardId = board["id"].asText()
            invite(boardId, BETA, alfa).status shouldBe 204
            boardIds(beta) shouldContainId boardId

            revoke(boardId, BETA, alfa).status shouldBe 204

            boardIds(beta) shouldNotContainId boardId
            get("/api/boards/$boardId", beta).status shouldBe 404
        }

        "revoking a user who was never invited answers 204" {
            val board = createBoard("Мимо", alfa)
            val boardId = board["id"].asText()

            revoke(boardId, BETA, alfa).status shouldBe 204
            revoke(boardId, BETA, alfa).status shouldBe 204
        }

        "after revocation beta's live watch stops receiving snapshots" {
            val board = createBoard("Канал", alfa)
            val boardId = board["id"].asText()
            val columnId = json.readTree(get("/api/boards/$boardId", alfa).body)["columns"][0]["id"].asText()

            invite(boardId, BETA, alfa).status shouldBe 204

            val ws = WsClient(beta)
            ws.send("""{"type":"watch","boardId":"$boardId","revision":0}""")
            ws.nextMessage()["type"].asText() shouldBe "snapshot"

            revoke(boardId, BETA, alfa).status shouldBe 204

            // Бета переустанавливает watch (как это делает клиент после обрыва): без доступа — снимка нет.
            val reconnected = WsClient(beta)
            reconnected.send("""{"type":"watch","boardId":"$boardId","revision":0}""")
            val afterRevoke = reconnected.quietMessage()
            (afterRevoke == null || afterRevoke["type"].asText() != "snapshot") shouldBe true

            // Правка доски после отзыва не долетает до отозванного подписчика.
            post("/api/columns/$columnId/cards", """{"title":"После отзыва"}""", alfa).status shouldBe 201
            reconnected.quietMessage() shouldBe null
            ws.quietMessage() shouldBe null
        }

        // ----- US3: только автор управляет допуском, демо видны обеим учёткам -----

        "an invitee cannot manage access: POST and DELETE answer 403" {
            val board = createBoard("Закрытый доступ", alfa)
            val boardId = board["id"].asText()
            invite(boardId, BETA, alfa).status shouldBe 204

            post("/api/boards/$boardId/access", """{"userId":"$BETA"}""", beta).status shouldBe 403
            revoke(boardId, BETA, beta).status shouldBe 403
        }

        "the author cannot revoke himself: 400, board stays" {
            val board = createBoard("Сам отзыв", alfa)
            val boardId = board["id"].asText()

            revoke(boardId, ALFA, alfa).status shouldBe 400

            get("/api/boards/$boardId", alfa).status shouldBe 200
            val access = json.readTree(get("/api/boards/$boardId/access", alfa).body)
            access["authorId"].asText() shouldBe ALFA
        }

        "GET access is author-only: stranger answers 404, invitee answers 403" {
            val board = createBoard("Кто тут", alfa)
            val boardId = board["id"].asText()

            // Бета ещё не приглашена — доска для неё как неизвестная.
            get("/api/boards/$boardId/access", beta).status shouldBe 404

            invite(boardId, BETA, alfa).status shouldBe 204
            get("/api/boards/$boardId/access", beta).status shouldBe 403
            get("/api/boards/$boardId/access", alfa).status shouldBe 200
        }

        "demo boards Релиз and Черновики are visible to both alfa and beta" {
            val namesAlfa = boardNames(alfa)
            namesAlfa shouldContain "Релиз"
            namesAlfa shouldContain "Черновики"

            val namesBeta = boardNames(beta)
            namesBeta shouldContain "Релиз"
            namesBeta shouldContain "Черновики"
        }
    }

    private companion object {
        const val ALFA = "00000000-0000-0000-0000-000000000001"
        const val BETA = "00000000-0000-0000-0000-000000000002"
    }
}

private infix fun List<String>.shouldContainId(id: String) {
    this.shouldContain(id)
}

private infix fun List<String>.shouldNotContainId(id: String) {
    this.shouldNotContain(id)
}
