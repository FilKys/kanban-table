package com.brello.adapter.rest

import ch.qos.logback.classic.Level
import ch.qos.logback.classic.Logger
import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.core.read.ListAppender
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import io.kotest.core.spec.Spec
import io.kotest.matchers.collections.shouldBeIn
import io.kotest.matchers.collections.shouldContain
import io.kotest.matchers.collections.shouldContainAll
import io.kotest.matchers.collections.shouldNotContain
import io.kotest.matchers.comparables.shouldBeGreaterThanOrEqualTo
import io.kotest.matchers.shouldBe
import io.kotest.matchers.shouldNotBe
import io.kotest.matchers.string.shouldContain
import io.kotest.matchers.string.shouldNotContain
import org.slf4j.LoggerFactory
import java.net.BindException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.URLEncoder
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * Assistant turns against a scripted OpenAI-compatible stub (no real model).
 *
 * The stub is started in the constructor and the brello.ai.* system properties are set
 * there too: Kotest builds the spec before beforeSpec, and beforeSpec starts Spring.
 */
class AssistantTurnSpec : BrelloHttpSpec() {
    private val json = ObjectMapper()
    private val stub = StubModel().also { it.start() }
    private lateinit var alfa: String
    private lateinit var beta: String

    init {
        System.setProperty("brello.ai.base-url", "http://127.0.0.1:${stub.port}/v1")
        System.setProperty("brello.ai.context-tokens", "16384")
        System.setProperty("brello.ai.max-concurrent", "1")
        System.setProperty("brello.ai.queue-limit", "2")
        System.setProperty("brello.ai.model", "stub")
        System.setProperty("brello.ai.context-cache-seconds", "0")
    }

    override suspend fun beforeSpec(spec: Spec) {
        super.beforeSpec(spec)
        alfa = login("alfa", "alfa")
        beta = login("beta", "beta")
    }

    override suspend fun afterSpec(spec: Spec) {
        stub.stop()
        listOf("base-url", "context-tokens", "max-concurrent", "queue-limit", "model", "context-cache-seconds")
            .forEach { System.clearProperty("brello.ai.$it") }
        super.afterSpec(spec)
    }

    private class Poll(
        val raw: String,
        val node: JsonNode,
    )

    private fun JsonNode.textOrNull(): String? = if (isNull || isMissingNode) null else asText()

    private fun createDialog(): String {
        val response = post("/api/assistant/dialogs", "{}", alfa)
        response.status shouldBe 201
        return json.readTree(response.body)["id"].asText()
    }

    /** Создаёт диалог с привязкой к доске и возвращает тело ответа. */
    private fun createDialogWithBoard(
        boardId: String,
        cookie: String = alfa,
    ): JsonNode {
        val response = post("/api/assistant/dialogs", """{"boardId":"$boardId"}""", cookie)
        response.status shouldBe 201
        return json.readTree(response.body)
    }

    /** Список диалогов по доске; строки ответа как в обычном списке. */
    private fun listByBoard(boardId: String): List<JsonNode> {
        val response = get("/api/assistant/dialogs?archived=false&boardId=$boardId", alfa)
        response.status shouldBe 200
        return json.readTree(response.body).toList()
    }

    /** boardId из GET одного диалога. */
    private fun dialogBoardId(dialogId: String): String? {
        val response = get("/api/assistant/dialogs/$dialogId", alfa)
        response.status shouldBe 200
        return json.readTree(response.body)["boardId"].textOrNull()
    }

    private fun send(
        dialogId: String,
        text: String,
    ): JsonNode {
        val response = post("/api/assistant/dialogs/$dialogId/messages", """{"text":"$text"}""", alfa)
        response.status shouldBe 200
        return json.readTree(response.body)
    }

    /** Polls the dialog like the page does, until the turn is idle. Returns every response. */
    private fun pollUntilIdle(
        dialogId: String,
        capSeconds: Long = 20,
    ): List<Poll> {
        val polls = mutableListOf<Poll>()
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(capSeconds)
        while (true) {
            val response = get("/api/assistant/dialogs/$dialogId", alfa)
            response.status shouldBe 200
            val poll = Poll(response.body, json.readTree(response.body))
            polls += poll
            val turn = poll.node["turn"].asText()
            if (turn == "idle") return polls
            if (System.nanoTime() > deadline) {
                throw AssertionError("Dialog $dialogId is still '$turn' after $capSeconds s")
            }
            Thread.sleep(100)
        }
    }

    private fun entries(poll: Poll): List<JsonNode> = poll.node["entries"].toList()

    /** Поиск по своим диалогам указанной полки; строки с id, title, status, boardId, boardName, snippet. */
    private fun searchIds(
        q: String,
        archived: Boolean = false,
        cookie: String = alfa,
    ): List<JsonNode> {
        val encoded = URLEncoder.encode(q, Charsets.UTF_8).replace("+", "%20")
        val response = get("/api/assistant/dialogs?archived=$archived&q=$encoded", cookie)
        response.status shouldBe 200
        return json.readTree(response.body).toList()
    }

    private fun createBoard(
        name: String,
        cookie: String = alfa,
    ): String {
        val response = post("/api/boards", """{"name":"$name"}""", cookie)
        response.status shouldBe 201
        return json.readTree(response.body)["id"].asText()
    }

    private fun findBoardId(name: String): String? =
        json
            .readTree(get("/api/boards", alfa).body)
            .firstOrNull { it["name"].asText() == name }
            ?.get("id")
            ?.asText()

    private fun columns(boardId: String): List<JsonNode> {
        val response = get("/api/boards/$boardId", alfa)
        response.status shouldBe 200
        return json.readTree(response.body)["columns"].toList()
    }

    private fun columnNames(boardId: String): List<String> = columns(boardId).map { it["name"].asText() }

    private fun columnIds(boardId: String): List<String> = columns(boardId).map { it["id"].asText() }

    init {
        "a turn creates a board, renames the default columns and adds a fourth one" {
            val dialogId = createDialog()

            val sent = send(dialogId, "Создай доску test-test")
            sent["turn"].asText() shouldBeIn listOf("queued", "running", "idle")
            val polls = pollUntilIdle(dialogId)

            val boardId = findBoardId("test-test")
            boardId shouldNotBe null
            columnNames(boardId!!) shouldBe listOf("оценка", "бэклог", "разработка", "готово")

            // The page learns which board to open from at least one poll.
            polls.mapNotNull { it.node.path("openBoardId").textOrNull() } shouldContain boardId

            val last = polls.last()
            entries(last).map { it["kind"].asText() } shouldContainAll listOf("user", "tool")
            last.node.has("summary") shouldBe false
            polls.forEach { it.raw shouldNotContain "\"summary\"" }
        }

        "a board created by a human still gets the three default columns" {
            val boardId = createBoard("Plain")

            columnNames(boardId) shouldBe listOf("Сделать", "В работе", "Готово")
        }

        "delete_column is only executed after the user confirms with да" {
            val boardId = createBoard("Confirm")
            val target = columnIds(boardId).first()
            val ask = "удали колонку Сделать на доске $boardId"
            val dialogId = createDialog()

            send(dialogId, ask)
            pollUntilIdle(dialogId)
            columnIds(boardId) shouldContain target

            send(dialogId, "нет")
            pollUntilIdle(dialogId)
            columnIds(boardId) shouldContain target

            send(dialogId, ask)
            pollUntilIdle(dialogId)
            columnIds(boardId) shouldContain target

            send(dialogId, "да")
            pollUntilIdle(dialogId)
            columnIds(boardId) shouldNotContain target
        }

        "the prompt log records the request and the response at INFO" {
            val logger = LoggerFactory.getLogger("com.brello.assistant") as Logger
            val appender = ListAppender<ILoggingEvent>().also { it.start() }
            logger.addAppender(appender)
            try {
                val dialogId = createDialog()
                send(dialogId, "покажи список досок лог-проверка")
                pollUntilIdle(dialogId)

                val logged =
                    appender.list
                        .toList()
                        .filter { it.level == Level.INFO }
                        .joinToString("\n") { it.formattedMessage }
                // request body sent to the stub carries the user text
                logged shouldContain "лог-проверка"
                // response bodies: the tool call and the final assistant text
                logged shouldContain "list_boards"
                logged shouldContain "Принято."
            } finally {
                logger.detachAppender(appender)
            }
        }

        "the window is compacted after more than three turns and the last three stay verbatim" {
            val firstRequest = stub.requests.size
            val dialogId = createDialog()
            val texts = mutableListOf<String>()
            var polls: List<Poll> = emptyList()
            var followUp: StubRequest? = null

            for (n in 1..6) {
                val text = "заполни окно $n"
                texts += text
                send(dialogId, text)
                polls = pollUntilIdle(dialogId)
                followUp = stub.chatAfterFirstCompact(firstRequest)
                val compacted = entries(polls.last()).any { it["kind"].asText() == "marker" }
                if (compacted && followUp != null) break
            }

            val marker = entries(polls.last()).filter { it["kind"].asText() == "marker" }
            marker.isNotEmpty() shouldBe true
            marker.forEach { it["body"].asText() shouldBe "ранняя часть сжата" }

            // The summary text goes to the model, never to the page.
            polls.forEach { it.raw shouldNotContain StubModel.SUMMARY }
            polls.last().node.has("summary") shouldBe false

            followUp shouldNotBe null
            val request = followUp!!
            val position = texts.indexOf(request.lastUserText)
            position shouldBeGreaterThanOrEqualTo 3
            texts.subList(position - 2, position + 1).forEach { request.contents shouldContain it }
            texts.subList(0, position - 2).forEach { request.contents shouldNotContain it }
            request.contents shouldContain StubModel.SUMMARY
        }

        "a full window with no older turns stops with a notice and no compaction" {
            val dialogId = createDialog()

            send(dialogId, "пустое окно")
            val polls = pollUntilIdle(dialogId)

            val bodies = entries(polls.last()).map { it["body"].asText() }
            bodies.any { it.contains("окно занято правилами") } shouldBe true
            entries(polls.last()).none { it["kind"].asText() == "marker" } shouldBe true
            bodies shouldNotContain "ранняя часть сжата"
        }

        "the dialog reports the model window of 100000 as contextTokens" {
            val dialogId = createDialog()
            stub.reportContextTokens(100000)
            try {
                send(dialogId, "большое окно")
                val polls = pollUntilIdle(dialogId)

                polls.last().node["contextTokens"].asInt() shouldBe 100000
            } finally {
                stub.reportContextTokens(null)
            }
        }

        "without a model window the dialog falls back to the operator 16384" {
            val dialogId = createDialog()
            stub.reportContextTokens(null)
            try {
                send(dialogId, "большое окно")
                val polls = pollUntilIdle(dialogId)

                polls.last().node["contextTokens"].asInt() shouldBe 16384
            } finally {
                stub.reportContextTokens(null)
            }
        }

        "the models request is never logged at INFO" {
            val dialogId = createDialog()
            stub.reportContextTokens(100000)
            val logger = LoggerFactory.getLogger("com.brello.assistant") as Logger
            val appender = ListAppender<ILoggingEvent>().also { it.start() }
            logger.addAppender(appender)
            try {
                send(dialogId, "большое окно")
                pollUntilIdle(dialogId)

                val logged = appender.list.filter { it.level == Level.INFO }.joinToString("\n") { it.formattedMessage }
                logged shouldNotContain "api/v0/models"
                logged shouldNotContain "loaded_context_length"
                // chat completion logging is unchanged
                logged shouldContain "большое окно"
            } finally {
                logger.detachAppender(appender)
                stub.reportContextTokens(null)
            }
        }

        "a big model window does not stop a turn that is under 80 percent of it" {
            val dialogId = createDialog()
            stub.reportContextTokens(100000)
            try {
                send(dialogId, "большое окно")
                val polls = pollUntilIdle(dialogId)

                val bodies = entries(polls.last()).map { it["body"].asText() }
                bodies.any { it.contains("окно занято правилами") } shouldBe false
                entries(polls.last()).none { it["kind"].asText() == "marker" } shouldBe true
                bodies shouldNotContain "ранняя часть сжата"
            } finally {
                stub.reportContextTokens(null)
            }
        }

        "at 80 percent of the big window with older turns the compaction marker appears" {
            val dialogId = createDialog()
            stub.reportContextTokens(100000)
            try {
                // 81000 >= 80% of 100000; turns 1..3 stay verbatim, turn 4 crosses the threshold
                for (n in 1..4) {
                    send(dialogId, "полное большое окно $n")
                    pollUntilIdle(dialogId)
                }
                val polls = pollUntilIdle(dialogId, capSeconds = 30)

                entries(polls.last()).filter { it["kind"].asText() == "marker" }.isNotEmpty() shouldBe true
            } finally {
                stub.reportContextTokens(null)
            }
        }

        "with a null model window the old 16384 threshold still stops the turn" {
            val dialogId = createDialog()
            stub.reportContextTokens(null)
            try {
                send(dialogId, "пустое окно")
                val polls = pollUntilIdle(dialogId)

                val bodies = entries(polls.last()).map { it["body"].asText() }
                bodies.any { it.contains("окно занято правилами") } shouldBe true
                entries(polls.last()).none { it["kind"].asText() == "marker" } shouldBe true
            } finally {
                stub.reportContextTokens(null)
            }
        }

        "a second message waits in the queue while the first turn runs" {
            val first = createDialog()
            val second = createDialog()

            val firstAnswer = send(first, "медленно первый")
            firstAnswer["turn"].asText() shouldBeIn listOf("queued", "running")
            val secondAnswer = send(second, "быстро второй")

            secondAnswer["turn"].asText() shouldBe "queued"
            secondAnswer["position"].isNumber shouldBe true
            secondAnswer["position"].asInt() shouldBeGreaterThanOrEqualTo 1

            pollUntilIdle(first, capSeconds = 30)
            pollUntilIdle(second, capSeconds = 30)
        }

        "a message beyond the queue limit is rejected and takes no slot" {
            val hold = CountDownLatch(1)
            stub.hold = hold
            val dialogs = List(4) { createDialog() }
            try {
                // one running + two queued fill max-concurrent 1 and queue-limit 2
                dialogs.take(3).forEachIndexed { index, dialogId ->
                    send(dialogId, "держи $index")["turn"].asText() shouldNotBe "rejected"
                }

                val rejected = send(dialogs[3], "держи лишний")

                rejected["turn"].asText() shouldBe "rejected"
            } finally {
                stub.hold = null
                hold.countDown()
            }
            dialogs.take(3).forEach { pollUntilIdle(it, capSeconds = 30) }
        }

        "an unreachable model gives unavailable and the refused message takes no slot" {
            val dialogId = createDialog()
            stub.stop()
            try {
                val refused = send(dialogId, "привет")
                refused["turn"].asText() shouldBe "unavailable"

                val following = send(createDialog(), "привет ещё")
                following["turn"].asText() shouldBe "unavailable"
            } finally {
                stub.start()
            }

            val afterRestart = send(dialogId, "привет снова")
            afterRestart["turn"].asText() shouldNotBe "queued"
            pollUntilIdle(dialogId)
        }

        // ----- Сессии по доскам (015-assistant-board-sessions) -----

        "a dialog created with a board the user has access to is bound to that board" {
            val boardId = createBoard("Привязка-своя")

            val created = createDialogWithBoard(boardId)

            created["boardId"].asText() shouldBe boardId
            dialogBoardId(created["id"].asText()) shouldBe boardId
        }

        "a dialog created with a board without access answers 404 Доска не найдена" {
            val foreignBoardId = createBoard("Привязка-чужая", beta)

            val response = post("/api/assistant/dialogs", """{"boardId":"$foreignBoardId"}""", alfa)

            response.status shouldBe 404
            response.body shouldContain "Доска не найдена"
        }

        "listing by boardId leaves out dialogs of another board" {
            val boardA = createBoard("Привязка-А")
            val boardB = createBoard("Привязка-Б")
            val dialogA = createDialogWithBoard(boardA)["id"].asText()
            val dialogB = createDialogWithBoard(boardB)["id"].asText()

            val rows = listByBoard(boardA)

            rows.map { it["id"].asText() } shouldNotContain dialogB
            rows.forEach { it["boardId"].asText() shouldBe boardA }
        }

        "reading and editing another existing board does not rebind the dialog" {
            val ownBoardId = createBoard("Привязка-основная")
            val otherBoardId = createBoard("Привязка-другая")
            val target = columnIds(otherBoardId).first()
            val dialogId = createDialogWithBoard(ownBoardId)["id"].asText()

            send(dialogId, "удали колонку на доске $otherBoardId")
            var polls = pollUntilIdle(dialogId)
            dialogBoardId(dialogId) shouldBe ownBoardId
            polls.forEach { it.node.path("openBoardId").textOrNull() shouldBe null }

            send(dialogId, "да")
            polls = pollUntilIdle(dialogId)
            dialogBoardId(dialogId) shouldBe ownBoardId
            polls.forEach { it.node.path("openBoardId").textOrNull() shouldBe null }
            columnIds(otherBoardId) shouldNotContain target
        }

        "creating a new board overwrites the bound board and asks to open it" {
            val ownBoardId = createBoard("Привязка-старая")
            val dialogId = createDialogWithBoard(ownBoardId)["id"].asText()
            dialogBoardId(dialogId) shouldBe ownBoardId

            send(dialogId, "Создай доску привязка-новая")
            val polls = pollUntilIdle(dialogId)

            val newBoardId = findBoardId("привязка-новая")
            newBoardId shouldNotBe null
            dialogBoardId(dialogId) shouldBe newBoardId
            polls.mapNotNull { it.node.path("openBoardId").textOrNull() } shouldContain newBoardId!!
        }

        "a column request without a board name lands on the bound board" {
            val ownBoardId = createBoard("Привязка-колонки")
            val dialogId = createDialogWithBoard(ownBoardId)["id"].asText()

            send(dialogId, "добавь колонку привязка-готово")
            pollUntilIdle(dialogId)

            columnNames(ownBoardId) shouldContain "привязка-готово"
        }

        "search finds a dialog by title and returns the title as snippet" {
            val dialogId = createDialog()
            send(dialogId, "Поиск-заголовок-однозначный")
            pollUntilIdle(dialogId)

            val row = searchIds("ПОИСК-ЗАГОЛОВОК-ОДНОЗНАЧНЫЙ").firstOrNull { it["id"].asText() == dialogId }
            row shouldNotBe null
            val snippet = row!!.path("snippet").asText("")
            snippet shouldContain "Поиск-заголовок-однозначный"
            (snippet.length <= 80) shouldBe true
        }

        "search finds a dialog by the text of a later user entry and returns its snippet" {
            val dialogId = createDialog()
            send(dialogId, "первое сообщение обычное")
            pollUntilIdle(dialogId)
            send(dialogId, "ночное-сияние-текст " + "наполнитель ".repeat(15))
            pollUntilIdle(dialogId)

            val row = searchIds("ночное-сияние-текст").firstOrNull { it["id"].asText() == dialogId }
            row shouldNotBe null
            val snippet = row!!.path("snippet").asText("")
            snippet shouldContain "ночное-сияние-текст"
            (snippet.length <= 80) shouldBe true
        }

        "search finds a dialog by the text of an assistant entry" {
            val dialogId = createDialog()
            send(dialogId, "покажи список досок ответ-помощника")
            pollUntilIdle(dialogId)

            searchIds("Принято").map { it["id"].asText() } shouldContain dialogId
        }

        "search finds a dialog by the text of a tool entry" {
            createBoard("полка-инструмент-метка")
            val dialogId = createDialog()
            send(dialogId, "покажи список досок")
            pollUntilIdle(dialogId)

            searchIds("полка-инструмент-метка").map { it["id"].asText() } shouldContain dialogId
        }

        "search does not hit the compaction marker or the hidden summary" {
            val dialogId = createDialog()
            for (n in 1..6) {
                send(dialogId, "заполни окно поиск-сжатие $n")
                pollUntilIdle(dialogId)
            }

            searchIds("ранняя часть сжата") shouldBe emptyList()
            searchIds(StubModel.SUMMARY) shouldBe emptyList()
        }

        "search respects the shelf: an archived dialog is not found on the active shelf" {
            val dialogId = createDialog()
            send(dialogId, "полка-архив-метка")
            pollUntilIdle(dialogId)
            post("/api/assistant/dialogs/$dialogId/archive", "{}", alfa).status shouldBe 200

            searchIds("полка-архив-метка").map { it["id"].asText() } shouldNotContain dialogId
            searchIds("полка-архив-метка", archived = true).map { it["id"].asText() } shouldContain dialogId
        }

        "search does not return a dialog of another user" {
            val dialogId = createDialog()
            send(dialogId, "полка-чужой-метка и её текст")
            pollUntilIdle(dialogId)

            searchIds("полка-чужой-метка", cookie = beta) shouldBe emptyList()
        }

        "an empty q returns no dialogs" {
            searchIds("") shouldBe emptyList()
            searchIds("   ") shouldBe emptyList()
        }

        "q together with boardId answers 400" {
            val boardId = createBoard("Поиск-вместе-доска")

            val response = get("/api/assistant/dialogs?archived=false&boardId=$boardId&q=что-нибудь", alfa)

            response.status shouldBe 400
        }

        "percent and underscore are searched as literal characters" {
            val with = createDialog()
            send(with, "первое обычное")
            pollUntilIdle(with)
            send(with, "литерал-50%-знак и шаг_один")
            pollUntilIdle(with)
            val without = createDialog()
            send(without, "литерал-без-знаков обычный текст")
            pollUntilIdle(without)

            val percentHits = searchIds("50%").map { it["id"].asText() }
            percentHits shouldContain with
            percentHits shouldNotContain without

            val underscoreHits = searchIds("шаг_один").map { it["id"].asText() }
            underscoreHits shouldContain with
            underscoreHits shouldNotContain without
        }

        // ----- search_cards (018-search-cards) -----

        "search_cards finds the card, moves it by the found ids and keeps foreign and empty queries out" {
            // A card of alfa with a label, plus a card on a board of beta without access for alfa.
            val boardId = createBoard("Поиск-доска")
            val sourceColumnId = columnIds(boardId).first()
            val doneColumnId = columnIds(boardId).last()
            val cardAnswer =
                post("/api/columns/$sourceColumnId/cards", """{"title":"Степа приложения","description":"заметка про степа"}""", alfa)
            cardAnswer.status shouldBe 201
            val cardId = json.readTree(cardAnswer.body)["id"].asText()
            val labelAnswer = post("/api/labels", """{"name":"срочно","color":"amber"}""", alfa)
            labelAnswer.status shouldBe 201
            val label = json.readTree(labelAnswer.body)
            post("/api/cards/$cardId/labels", """{"labelId":"${label["id"].asText()}"}""", alfa).status shouldBe 204

            val foreignBoardId = createBoard("Поиск-чужая", beta)
            val foreignColumnAnswer = get("/api/boards/$foreignBoardId", beta)
            foreignColumnAnswer.status shouldBe 200
            val foreignColumnId = json.readTree(foreignColumnAnswer.body)["columns"].first()["id"].asText()
            val foreignAnswer = post("/api/columns/$foreignColumnId/cards", """{"title":"чужая-секрет-карточка"}""", beta)
            foreignAnswer.status shouldBe 201
            val foreignCardId = json.readTree(foreignAnswer.body)["id"].asText()

            // A card named by caption moves to the column named by caption: search_cards,
            // then read_board of that board, then move_card by the found ids.
            val dialogId = createDialogWithBoard(boardId)["id"].asText()
            send(dialogId, "перенеси карточку степа приложения в Готово")
            pollUntilIdle(dialogId)

            val moveRequests = stub.requests.filter { it.lastUserText.contains("перенеси карточку степа приложения") }
            // The last request carries the whole turn history: search_cards, read_board, move_card.
            val moveRequest =
                moveRequests.last { it.toolCalls.map { c -> c.first } == listOf("search_cards", "read_board", "move_card") }
            moveRequest.toolCalls.map { c -> c.first } shouldBe listOf("search_cards", "read_board", "move_card")
            // read_board was called on the board of the found card.
            json.readTree(moveRequest.toolCalls[1].second)["boardId"].asText() shouldBe boardId

            val searchContent = moveRequest.toolContents.firstOrNull { json.readTree(it).has("cards") }
            searchContent shouldNotBe null
            val searchJson = json.readTree(searchContent!!)
            val found = searchJson["cards"].firstOrNull()
            found shouldNotBe null
            found!!["cardId"].asText() shouldBe cardId
            found["title"].asText() shouldBe "Степа приложения"
            found["description"].asText() shouldBe "заметка про степа"
            found["index"].isNumber shouldBe true
            found["boardId"].asText() shouldBe boardId
            found["boardName"].asText() shouldBe "Поиск-доска"
            found["columnId"].asText() shouldBe sourceColumnId
            found["columnName"].asText() shouldBe "Сделать"
            found["assigneeId"].textOrNull() shouldBe null
            val foundLabels = found["labels"].toList()
            foundLabels.map { it["id"].asText() } shouldBe listOf(label["id"].asText())
            foundLabels.single()["name"].asText() shouldBe "срочно"
            foundLabels.single()["color"].asText() shouldBe "amber"

            val moveArguments = moveRequest.toolCalls.last().second
            json.readTree(moveArguments)["cardId"].asText() shouldBe cardId
            json.readTree(moveArguments)["columnId"].asText() shouldBe doneColumnId
            columns(boardId).last()["cards"].map { it["id"].asText() } shouldContain cardId
            columns(boardId).first()["cards"].map { it["id"].asText() } shouldNotContain cardId

            // The read_board of this turn still carries no cards (FR-004 is not widened).
            val moveReadResult = json.readTree(moveRequest.toolContents.first { json.readTree(it).has("columns") })
            moveReadResult.has("columns") shouldBe true
            moveReadResult.has("cards") shouldBe false
            moveReadResult.toString() shouldNotContain cardId

            // The system prompt rules for the card search (semantic, not verbatim wording):
            // the search tool is named, ids come from tool results, several matches are
            // clarified and success is only claimed after a successful tool.
            val prompt = moveRequest.systemText
            prompt shouldContain "search_cards"
            prompt shouldContain "результата поиска"
            // The target column id is tied to read_board, not to the search result.
            prompt shouldContain "из read_board"
            prompt shouldContain "не выдумыв"
            prompt shouldContain "нескольк"
            prompt shouldContain "успех"

            // A missing card: only search_cards runs, nothing moves, no success claim.
            val missingDialog = createDialogWithBoard(boardId)["id"].asText()
            send(missingDialog, "перенеси карточку нет-такой-карточки в Готово")
            val missingPolls = pollUntilIdle(missingDialog)

            val missingRequests = stub.requests.filter { it.lastUserText.contains("нет-такой-карточки") }
            val missingSearch = missingRequests.last { it.toolCalls.map { c -> c.first } == listOf("search_cards") }
            missingSearch.toolCalls.map { c -> c.first } shouldBe listOf("search_cards")
            val missingResult = json.readTree(missingSearch.toolContents.first())
            missingResult.has("cards") shouldBe true
            missingResult["cards"].size() shouldBe 0
            // The card stayed where the earlier move left it: nothing changed column.
            columns(boardId).last()["cards"].map { it["id"].asText() } shouldContain cardId
            columns(boardId).first()["cards"].map { it["id"].asText() } shouldNotContain cardId
            val finalText = entries(missingPolls.last()).filter { it["kind"].asText() == "assistant" }.last()["body"].asText()
            finalText.lowercase() shouldNotContain "перенесена"

            // An empty and a blank query answer an empty array, not a tool error.
            send(missingDialog, "найди карточку пустой запрос")
            pollUntilIdle(missingDialog)

            val emptyRequests = stub.requests.filter { it.lastUserText.contains("пустой запрос") }
            val emptyRequest = emptyRequests.last { it.toolCalls.map { c -> c.first } == listOf("search_cards", "search_cards") }
            emptyRequest.toolCalls.map { c -> c.first } shouldBe listOf("search_cards", "search_cards")
            emptyRequest.toolCalls.map { json.readTree(it.second)["query"].asText() } shouldBe listOf("", "   ")
            val emptyResults = emptyRequest.toolContents.filter { json.readTree(it).has("cards") }
            emptyResults.size shouldBe 2
            emptyResults.forEach { content ->
                val cards = json.readTree(content)["cards"]
                cards.isArray shouldBe true
                cards.size() shouldBe 0
            }

            // A card of a board without access is not found.
            send(missingDialog, "найди карточку чужая-секрет-карточка")
            pollUntilIdle(missingDialog)

            val foreignRequests = stub.requests.filter { it.lastUserText.contains("чужая-секрет-карточка") }
            val foreignSearch = foreignRequests.last { it.toolCalls.map { c -> c.first } == listOf("search_cards") }
            foreignSearch.toolCalls.map { c -> c.first } shouldBe listOf("search_cards")
            val foreignResult = json.readTree(foreignSearch.toolContents.first())
            foreignResult.has("cards") shouldBe true
            foreignResult["cards"].size() shouldBe 0
            foreignResult.toString() shouldNotContain foreignCardId

            // read_board and create_board snapshots carry no cards.
            val readDialog = createDialog()
            send(readDialog, "покажи доску поиска $boardId")
            pollUntilIdle(readDialog)

            val readRequests = stub.requests.filter { it.lastUserText.contains("покажи доску поиска") }
            val readJson = json.readTree(readRequests.last { it.toolContents.isNotEmpty() }.toolContents.first())
            readJson.has("columns") shouldBe true
            readJson.has("cards") shouldBe false
            readJson.toString() shouldNotContain cardId

            val createdDialog = createDialog()
            send(createdDialog, "Создай доску поиск-создание")
            pollUntilIdle(createdDialog)

            val createdRequests = stub.requests.filter { it.lastUserText.contains("Создай доску поиск-создание") }
            val createdJson = json.readTree(createdRequests.first { it.toolContents.isNotEmpty() }.toolContents.first())
            createdJson.has("boardId") shouldBe true
            createdJson.has("columns") shouldBe true
            createdJson.has("cards") shouldBe false
            createdJson.toString() shouldNotContain "\"cards\""
        }
    }

    /** What the stub saw for one chat completion call. */
    private class StubRequest(
        val compact: Boolean,
        val lastUserText: String,
        /** All message contents joined, so the checks do not depend on JSON escaping. */
        val contents: String,
        /** Content of the system message, so prompt rules are checked verbatim. */
        val systemText: String,
        /** Tool calls of the request as (name, raw arguments JSON) pairs. */
        val toolCalls: List<Pair<String, String>>,
        /** Contents of the role "tool" messages, each a JSON string of a tool result. */
        val toolContents: List<String>,
    )

    /** Scripted OpenAI-compatible endpoint: POST /v1/chat/completions. */
    private class StubModel {
        companion object {
            const val SUMMARY = "SUMMARY-SECRET-TEXT"
            private val RENAMES =
                linkedMapOf("Сделать" to "оценка", "В работе" to "бэклог", "Готово" to "разработка")
            private val UUID_PATTERN =
                Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
        }

        private val json = ObjectMapper()
        private val callIds = AtomicInteger()
        private var server: HttpServer? = null

        var port: Int = 0
            private set

        val requests = CopyOnWriteArrayList<StubRequest>()

        /** While set, requests whose user text contains "держи" block on it (max 30 s). */
        @Volatile
        var hold: CountDownLatch? = null

        /**
         * Body served for GET /api/v0/models. Null (the default) answers 404, so the
         * client resolves no model window and every existing test keeps the old
         * 16384 semantics. Non-null is a JSON models list reporting loaded_context_length.
         */
        @Volatile
        var modelsBody: String? = null

        /** Flip the stub into reporting a model window (or back to 404 with null). */
        fun reportContextTokens(tokens: Int?) {
            modelsBody =
                tokens?.let {
                    json.writeValueAsString(
                        mapOf(
                            "data" to
                                listOf(
                                    mapOf(
                                        "id" to "stub",
                                        "state" to "loaded",
                                        "loaded_context_length" to it,
                                        "max_context_length" to 200000,
                                    ),
                                ),
                        ),
                    )
                }
        }

        fun start() {
            var attempts = 0
            while (true) {
                try {
                    val created = HttpServer.create(InetSocketAddress(InetAddress.getByName("127.0.0.1"), port), 0)
                    created.createContext("/v1/chat/completions") { exchange -> handle(exchange) }
                    created.createContext("/api/v0/models") { exchange -> serveModels(exchange) }
                    created.executor =
                        Executors.newCachedThreadPool { runnable -> Thread(runnable, "assistant-stub").apply { isDaemon = true } }
                    created.start()
                    server = created
                    port = created.address.port
                    return
                } catch (e: BindException) {
                    // The port of a just stopped stub may need a moment to be released.
                    if (++attempts >= 20) throw e
                    Thread.sleep(100)
                }
            }
        }

        fun stop() {
            server?.stop(0)
            server = null
        }

        /** The first chat call that came after the first compact call, from [from] on. */
        fun chatAfterFirstCompact(from: Int): StubRequest? {
            val seen = requests.toList().drop(from)
            val compactAt = seen.indexOfFirst { it.compact }
            if (compactAt < 0) return null
            return seen.drop(compactAt + 1).firstOrNull { !it.compact }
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

        private fun handle(exchange: HttpExchange) {
            try {
                val raw = exchange.requestBody.readBytes().toString(Charsets.UTF_8)
                val bytes = completion(json.readTree(raw)).toByteArray(Charsets.UTF_8)
                exchange.responseHeaders.add("Content-Type", "application/json")
                exchange.sendResponseHeaders(200, bytes.size.toLong())
                exchange.responseBody.use { it.write(bytes) }
            } catch (e: Exception) {
                exchange.sendResponseHeaders(500, -1)
            } finally {
                exchange.close()
            }
        }

        private fun completion(body: JsonNode): String {
            val messages = body["messages"].toList()
            val lastUserIndex = messages.indexOfLast { it["role"].asText() == "user" }
            val userText = messages.getOrNull(lastUserIndex)?.path("content")?.asText("") ?: ""
            val lastContent = messages.last().path("content").asText("")
            val compact = !body.has("tools") || lastContent.contains("Summarize", ignoreCase = true)
            requests +=
                StubRequest(
                    compact = compact,
                    lastUserText = userText,
                    contents = messages.joinToString("\n") { it.path("content").asText("") },
                    systemText = messages.firstOrNull { it["role"].asText() == "system" }?.path("content")?.asText("") ?: "",
                    toolCalls =
                        messages.flatMap { message ->
                            message.path("tool_calls").toList().map { call ->
                                val function = call.path("function")
                                function.path("name").asText("") to function.path("arguments").asText("")
                            }
                        },
                    toolContents = messages.filter { it["role"].asText() == "tool" }.map { it.path("content").asText("") },
                )
            if (compact) return text(SUMMARY, promptTokens = 500)

            val toolResult =
                messages
                    .drop(lastUserIndex + 1)
                    .lastOrNull { it["role"].asText() == "tool" }
                    ?.let { runCatching { json.readTree(it.path("content").asText("")) }.getOrNull() }
            val userTurns = messages.count { it["role"].asText() == "user" }

            return when {
                userText.contains("медленно") -> {
                    Thread.sleep(3000)
                    text("Принято.")
                }
                userText.contains("держи") -> {
                    hold?.await(30, TimeUnit.SECONDS)
                    text("Принято.")
                }
                userText.contains("полное большое окно") -> text("ок", promptTokens = 81000)
                userText.contains("большое окно") -> text("ок", promptTokens = 14000)
                userText.contains("заполни окно") -> text("ок", promptTokens = 14000)
                userText.contains("пустое окно") && userTurns == 1 -> text("стоп", promptTokens = 14000)
                userText.contains("Создай доску test-test") -> createBoardScript("test-test", toolResult)
                userText.contains("Создай доску привязка-новая") -> createBoardScript("привязка-новая", toolResult)
                userText.contains("Создай доску поиск-создание") -> createBoardScript("поиск-создание", toolResult)
                userText.contains("перенеси карточку") -> moveCardScript(userText, messages, toolResult)
                userText.contains("пустой запрос") -> emptySearchScript(messages, toolResult)
                userText.contains("чужая-секрет-карточка") ->
                    if (toolResult ==
                        null
                    ) {
                        toolCall("search_cards", mapOf("query" to "чужая-секрет-карточка"))
                    } else {
                        text("Ничего не нашёл.")
                    }
                userText.contains("покажи доску поиска") ->
                    if (toolResult == null) {
                        toolCall("read_board", mapOf("boardId" to UUID_PATTERN.find(userText)!!.value))
                    } else {
                        text("Принято.")
                    }
                userText.contains("удали колонку") -> deleteColumnScript(userText, toolResult)
                userText.contains("добавь колонку") -> addColumnScript(messages, toolResult)
                userText.contains("список досок") ->
                    if (toolResult == null) toolCall("list_boards", emptyMap()) else text("Принято.")
                else -> text("Принято.")
            }
        }

        /** create_board, rename the three default columns one by one, add "готово", then stop. */
        private fun createBoardScript(
            name: String,
            toolResult: JsonNode?,
        ): String {
            if (toolResult == null) return toolCall("create_board", mapOf("name" to name))
            val boardId = toolResult.path("boardId").asText("")
            val columns = toolResult.path("columns").map { it["id"].asText() to it["name"].asText() }
            if (boardId.isEmpty() || columns.isEmpty()) return text("Готово.")

            val toRename = columns.firstOrNull { it.second in RENAMES }
            return when {
                toRename != null ->
                    toolCall("rename_column", mapOf("columnId" to toRename.first, "name" to RENAMES.getValue(toRename.second)))
                columns.none { it.second == "готово" } ->
                    toolCall("create_column", mapOf("boardId" to boardId, "name" to "готово"))
                else -> text("Готово.")
            }
        }

        /**
         * "добавь колонку" in a bound dialog: the model takes the board id from the
         * "Текущая доска диалога: id ..." line of the system prompt. Without a bound
         * board the model has no board id and answers in plain text.
         */
        private fun addColumnScript(
            messages: List<JsonNode>,
            toolResult: JsonNode?,
        ): String {
            if (toolResult == null) {
                val boardId =
                    messages
                        .firstOrNull { it["role"].asText() == "system" }
                        ?.path("content")
                        ?.asText("")
                        ?.let { Regex("Текущая доска диалога: id ([0-9a-f-]{36})").find(it)?.groupValues?.get(1) }
                        ?: return text("Нет текущей доски.")
                return toolCall("create_column", mapOf("boardId" to boardId, "name" to "привязка-готово"))
            }
            return text("Готово.")
        }

        /** read_board for the board id named in the text, then delete_column on its first column. */
        private fun deleteColumnScript(
            userText: String,
            toolResult: JsonNode?,
        ): String {
            if (toolResult == null) {
                val boardId = UUID_PATTERN.find(userText)?.value ?: return text("Принято.")
                return toolCall("read_board", mapOf("boardId" to boardId))
            }
            val firstColumn = toolResult.path("columns").firstOrNull() ?: return text("Принято.")
            return toolCall("delete_column", mapOf("columnId" to firstColumn["id"].asText()))
        }

        /**
         * search_cards for the card named by its caption, then read_board of the same
         * board (boardId from the search result), then move_card by the cardId from the
         * search result and the columnId of "Готово" from read_board. An empty search
         * result stops the turn with no move_card.
         */
        private fun moveCardScript(
            userText: String,
            messages: List<JsonNode>,
            toolResult: JsonNode?,
        ): String {
            val query = if (userText.contains("нет-такой")) "нет-такой-карточки" else "степа приложения"
            if (toolResult == null) return toolCall("search_cards", mapOf("query" to query))
            if (toolResult.has("cards")) {
                val card = toolResult.path("cards").firstOrNull() ?: return text("Карточку не нашёл — перенос не сделан.")
                return toolCall("read_board", mapOf("boardId" to card["boardId"].asText()))
            }
            if (toolResult.has("columns")) {
                val searchResult =
                    messages
                        .filter { it["role"].asText() == "tool" }
                        .firstOrNull { json.readTree(it.path("content").asText("")).has("cards") }
                        ?.path("content")
                        ?.asText("")
                        ?.let { content ->
                            json
                                .readTree(content)
                                .path("cards")
                                .firstOrNull()
                                ?.get("cardId")
                                ?.asText()
                        }
                val cardId = searchResult ?: return text("Нет карточки из поиска.")
                val doneColumn =
                    toolResult.path("columns").firstOrNull { it["name"].asText() == "Готово" }
                        ?: return text("Нет колонки Готово.")
                return toolCall("move_card", mapOf("cardId" to cardId, "columnId" to doneColumn["id"].asText(), "index" to 0))
            }
            return text("Карточка перенесена.")
        }

        /** search_cards with "" then "   ", then stops: both must answer an empty array, not a tool error. */
        private fun emptySearchScript(
            messages: List<JsonNode>,
            toolResult: JsonNode?,
        ): String {
            val lastUserIndex = messages.indexOfLast { it["role"].asText() == "user" }
            val doneTools = messages.drop(lastUserIndex + 1).count { it["role"].asText() == "tool" }
            return when {
                toolResult == null || doneTools == 0 -> toolCall("search_cards", mapOf("query" to ""))
                doneTools == 1 -> toolCall("search_cards", mapOf("query" to "   "))
                else -> text("Ничего не нашёл.")
            }
        }

        private fun usage(promptTokens: Int) =
            mapOf("prompt_tokens" to promptTokens, "completion_tokens" to 10, "total_tokens" to promptTokens + 10)

        private fun text(
            content: String,
            promptTokens: Int = 100,
        ): String =
            json.writeValueAsString(
                mapOf(
                    "choices" to listOf(mapOf("message" to mapOf("role" to "assistant", "content" to content))),
                    "usage" to usage(promptTokens),
                ),
            )

        private fun toolCall(
            name: String,
            arguments: Map<String, Any?>,
        ): String {
            val function = mapOf("name" to name, "arguments" to json.writeValueAsString(arguments))
            val call = mapOf("id" to "call_${callIds.incrementAndGet()}", "type" to "function", "function" to function)
            return json.writeValueAsString(
                mapOf(
                    "choices" to
                        listOf(
                            mapOf(
                                "message" to
                                    mapOf("role" to "assistant", "content" to null, "tool_calls" to listOf(call)),
                            ),
                        ),
                    "usage" to usage(100),
                ),
            )
        }
    }
}
