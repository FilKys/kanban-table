package com.brello.adapter.rest

import ch.qos.logback.classic.Level
import ch.qos.logback.classic.Logger
import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.core.read.ListAppender
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import io.kotest.assertions.withClue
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
import io.kotest.matchers.string.shouldStartWith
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

    /** Создаёт карточку через REST и возвращает её id. */
    private fun createCardRest(
        columnId: String,
        title: String,
        description: String = "",
    ): String {
        val response = post("/api/columns/$columnId/cards", """{"title":"$title","description":"$description"}""", alfa)
        response.status shouldBe 201
        return json.readTree(response.body)["id"].asText()
    }

    /** Заводит метку через REST и возвращает её id; метки общие, существующая переиспользуется. */
    private fun createLabelRest(
        name: String,
        color: String,
    ): String {
        val existing =
            json
                .readTree(get("/api/labels", alfa).body)
                .firstOrNull { it["name"].asText() == name }
        if (existing != null) return existing["id"].asText()
        val response = post("/api/labels", """{"name":"$name","color":"$color"}""", alfa)
        response.status shouldBe 201
        return json.readTree(response.body)["id"].asText()
    }

    private fun attachLabelRest(
        cardId: String,
        labelId: String,
    ) {
        post("/api/cards/$cardId/labels", """{"labelId":"$labelId"}""", alfa).status shouldBe 204
    }

    /** Карточки колонки с данным названием на доске. */
    private fun cardsInColumn(
        boardId: String,
        columnName: String,
    ): List<JsonNode> = columns(boardId).first { it["name"].asText() == columnName }.path("cards").toList()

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

        // ----- read_board с карточками и метками (017-assistant-chat) -----

        "search_cards returns each card with title, description and labels" {
            val boardId = createBoard("Прочтение-карточек")
            val makeColumn = columns(boardId).first { it["name"].asText() == "Сделать" }
            val cardId = createCardRest(makeColumn["id"].asText(), "Прочитаемая карточка", "чтобы переехала")
            val labelId = createLabelRest("срочно", "amber")
            attachLabelRest(cardId, labelId)
            val dialogId = createDialogWithBoard(boardId)["id"].asText()

            send(dialogId, "что на карточке «прочитаемая»")
            pollUntilIdle(dialogId)

            val readResult =
                json.readTree(
                    stub.requests
                        .last()
                        .toolContents
                        .joinToString("\n"),
                )
            val card = readResult.path("cards").first { it["cardId"].asText() == cardId }
            card["title"].asText() shouldBe "Прочитаемая карточка"
            card["description"].asText() shouldBe "чтобы переехала"
            val labels = card.path("labels").toList()
            labels.map { it["name"].asText() } shouldBe listOf("срочно")
            labels.first()["id"].asText() shouldBe labelId
            labels.first()["color"].asText() shouldBe "amber"
        }

        "the move request reads the board and moves the named card into the named column" {
            val boardId = createBoard("Перенос-по-имени")
            val makeColumn = columns(boardId).first { it["name"].asText() == "Сделать" }
            val cardId = createCardRest(makeColumn["id"].asText(), "переносимая-карточка")
            val dialogId = createDialogWithBoard(boardId)["id"].asText()

            send(dialogId, "перенеси карточку переносимая-карточка в Готово")
            pollUntilIdle(dialogId)

            cardsInColumn(boardId, "Готово").map { it["id"].asText() } shouldContain cardId
            cardsInColumn(boardId, "Сделать").map { it["id"].asText() } shouldNotContain cardId
        }

        "moving a card that does not exist changes no column and the reply does not claim success" {
            val boardId = createBoard("Перенос-призрак")
            val makeColumn = columns(boardId).first { it["name"].asText() == "Сделать" }
            val cardId = createCardRest(makeColumn["id"].asText(), "Настоящая карточка")
            val dialogId = createDialogWithBoard(boardId)["id"].asText()

            send(dialogId, "перенеси карточку «Призрачная карточка» в колонку «Готово»")
            val polls = pollUntilIdle(dialogId)

            cardsInColumn(boardId, "Сделать").map { it["id"].asText() } shouldContain cardId
            cardsInColumn(boardId, "Готово") shouldBe emptyList()
            entries(polls.last()).map { it["body"].asText() } shouldNotContain "Перенёс"
        }

        "the system prompt forbids claiming success and names the four label colors" {
            val boardId = createBoard("Промпт-метки")
            val dialogId = createDialogWithBoard(boardId)["id"].asText()

            send(dialogId, "какие метки бывают промпт-метки")
            pollUntilIdle(dialogId)

            val request = stub.requests.last()
            request.contents shouldContain "успешн"
            request.contents shouldContain "cyan"
            request.contents shouldContain "magenta"
            request.contents shouldContain "green"
            request.contents shouldContain "amber"
            request.contents shouldContain "метк"
        }

        "a label attached through the REST request is visible in the card search result" {
            val boardId = createBoard("Метки-видны")
            val makeColumn = columns(boardId).first { it["name"].asText() == "Сделать" }
            val cardId = createCardRest(makeColumn["id"].asText(), "Карточка с меткой")
            val labelId = createLabelRest("блокер", "magenta")
            attachLabelRest(cardId, labelId)
            val dialogId = createDialogWithBoard(boardId)["id"].asText()

            send(dialogId, "что на карточке «меткой»")
            pollUntilIdle(dialogId)

            val readResult =
                json.readTree(
                    stub.requests
                        .last()
                        .toolContents
                        .joinToString("\n"),
                )
            val card = readResult.path("cards").first { it["cardId"].asText() == cardId }
            val labels = card.path("labels").toList()
            labels.map { it["id"].asText() } shouldBe listOf(labelId)
            labels.first()["name"].asText() shouldBe "блокер"
            labels.first()["color"].asText() shouldBe "magenta"
        }

        // ----- Инструмент search_dialogs (017-assistant-chat, FR-007) -----

        /** Сообщение от имени cookie и ожидание конца хода. */
        fun sendAs(
            cookie: String,
            dialogId: String,
            text: String,
        ): JsonNode {
            val response = post("/api/assistant/dialogs/$dialogId/messages", """{"text":"$text"}""", cookie)
            response.status shouldBe 200
            return json.readTree(response.body)
        }

        fun pollUntilIdleAs(
            cookie: String,
            dialogId: String,
            capSeconds: Long = 20,
        ): List<Poll> {
            val polls = mutableListOf<Poll>()
            val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(capSeconds)
            while (true) {
                val response = get("/api/assistant/dialogs/$dialogId", cookie)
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

        /**
         * Просит Брелло найти диалоги по запросу и возвращает id диалога поиска
         * и строки результата search_dialogs. Ошибка инструмента — падение здесь.
         */
        fun searchDialogs(
            query: String,
            cookie: String = alfa,
        ): Pair<String, List<JsonNode>> {
            val searchDialogId = createDialog()
            sendAs(cookie, searchDialogId, "найди диалог по слову «$query»")
            pollUntilIdleAs(cookie, searchDialogId)

            val toolResult =
                json.readTree(
                    stub.requests
                        .last()
                        .toolContents
                        .joinToString("\n"),
                )
            toolResult.has("error") shouldBe false
            return searchDialogId to toolResult.path("dialogs").toList()
        }

        "search_dialogs finds a dialog by a word in its title" {
            val dialogId = createDialog()
            send(dialogId, "титульное-слово-серебро и немного текста")
            pollUntilIdle(dialogId)

            val (searchId, rows) = searchDialogs("титульное-слово-серебро")
            val row = rows.firstOrNull { it["id"].asText() == dialogId }
            row shouldNotBe null
            row!!["title"].asText() shouldContain "титульное-слово-серебро"
            row["status"].asText() shouldBe "active"
            // сам диалог поиска тоже называет это слово в своём заголовке
            rows.map { it["id"].asText() } shouldContain searchId
        }

        "search_dialogs finds a dialog by a word in a user record" {
            val dialogId = createDialog()
            send(dialogId, "первое обычное сообщение")
            pollUntilIdle(dialogId)
            send(dialogId, "пользовательское-слово-медь " + "наполнитель ".repeat(15))
            pollUntilIdle(dialogId)

            val (_, rows) = searchDialogs("пользовательское-слово-медь")
            rows.map { it["id"].asText() } shouldContain dialogId
        }

        "search_dialogs finds a dialog by a word in an assistant record" {
            val dialogId = createDialog()
            send(dialogId, "покажи список досок ответ-помощника-поиск")
            pollUntilIdle(dialogId)

            val (_, rows) = searchDialogs("Принято")
            rows.map { it["id"].asText() } shouldContain dialogId
        }

        "search_dialogs finds a dialog by a word in a tool record" {
            createBoard("инструмент-слово-камень")
            val dialogId = createDialog()
            send(dialogId, "покажи список досок")
            pollUntilIdle(dialogId)

            val (_, rows) = searchDialogs("инструмент-слово-камень")
            rows.map { it["id"].asText() } shouldContain dialogId
        }

        "search_dialogs finds dialogs on both shelves and names the shelf" {
            val activeId = createDialog()
            send(activeId, "полка-слово-рабочая живой диалог")
            pollUntilIdle(activeId)

            val archivedId = createDialog()
            send(archivedId, "полка-слово-архивная спрятанный диалог")
            pollUntilIdle(archivedId)
            post("/api/assistant/dialogs/$archivedId/archive", "{}", alfa).status shouldBe 200

            val (_, activeRows) = searchDialogs("полка-слово-рабочая")
            activeRows.first { it["id"].asText() == activeId }["status"].asText() shouldBe "active"

            val (_, archivedRows) = searchDialogs("полка-слово-архивная")
            archivedRows.first { it["id"].asText() == archivedId }["status"].asText() shouldBe "archived"
        }

        "search_dialogs names the bound board of a found dialog" {
            val boardId = createBoard("Поиск-доска-именная")
            val dialogId = createDialogWithBoard(boardId)["id"].asText()
            send(dialogId, "доска-слово-привязка обычный текст")
            pollUntilIdle(dialogId)

            val (_, rows) = searchDialogs("доска-слово-привязка")
            val row = rows.first { it["id"].asText() == dialogId }
            row["boardId"].asText() shouldBe boardId
            row["boardName"].asText() shouldBe "Поиск-доска-именная"
        }

        "search_dialogs returns a dialog matching title and content once" {
            val dialogId = createDialog()
            send(dialogId, "двойное-слово-олово в заголовке")
            pollUntilIdle(dialogId)
            send(dialogId, "а здесь двойное-слово-олово в переписке")
            pollUntilIdle(dialogId)

            val (_, rows) = searchDialogs("двойное-слово-олово")
            rows.map { it["id"].asText() }.count { it == dialogId } shouldBe 1
        }

        "search_dialogs does not match the compaction marker alone" {
            val markerId = createDialog()
            for (n in 1..6) {
                send(markerId, "заполни окно маркер-сжатие $n")
                pollUntilIdle(markerId)
            }

            val (searchId, rows) = searchDialogs("ранняя часть сжата")
            val ids = rows.map { it["id"].asText() }
            ids shouldNotContain markerId
            // совпадение допустимо только с самим диалогом поиска, где слово в заголовке
            ids shouldContain searchId
            rows.forEach { it["id"].asText() shouldBe searchId }
        }

        "search_dialogs does not return a dialog of another user" {
            val foreignCreation = post("/api/assistant/dialogs", "{}", beta)
            foreignCreation.status shouldBe 201
            val foreignId = json.readTree(foreignCreation.body)["id"].asText()
            sendAs(beta, foreignId, "чужое-слово-ртуть секретная переписка")
            pollUntilIdleAs(beta, foreignId)

            val (_, rows) = searchDialogs("чужое-слово-ртуть")
            rows.map { it["id"].asText() } shouldNotContain foreignId
        }

        "search_dialogs does not return a dialog of a board without access" {
            val foreignBoardId = createBoard("Поиск-закрытая-доска", beta)
            val dialogId = createDialogWithBoard(foreignBoardId, beta)["id"].asText()
            sendAs(beta, dialogId, "закрытое-слово-свинец на чужой доске")
            pollUntilIdleAs(beta, dialogId)

            val (_, rows) = searchDialogs("закрытое-слово-свинец")
            rows.map { it["id"].asText() } shouldNotContain dialogId
        }

        "search_dialogs answers an empty query with an empty array" {
            val (searchId, rows) = searchDialogs("   ")

            rows shouldBe emptyList()
            // инструмент не должен падать на пустом запросе
            val toolResult =
                json.readTree(
                    stub.requests
                        .last()
                        .toolContents
                        .joinToString("\n"),
                )
            toolResult.has("error") shouldBe false
            toolResult.has("dialogs") shouldBe true
        }

        "search_dialogs returns a snippet of at most 80 characters" {
            val dialogId = createDialog()
            send(dialogId, "первое обычное сообщение")
            pollUntilIdle(dialogId)
            send(dialogId, "сниппет-слово-бронза " + "очень-длинный-наполнитель ".repeat(12))
            pollUntilIdle(dialogId)

            val (_, rows) = searchDialogs("сниппет-слово-бронза")
            val row = rows.first { it["id"].asText() == dialogId }
            row["snippet"].asText() shouldContain "сниппет-слово-бронза"
            (row["snippet"].asText().length <= 80) shouldBe true
        }

        // ----- Привязка открытой сессии к доске (017-assistant-chat, FR-008..FR-010) -----

        /** POST /api/assistant/dialogs/{id}/board с телом {"boardId": ...}. */
        fun bindBoard(
            dialogId: String,
            boardId: String,
            cookie: String = alfa,
        ) = post("/api/assistant/dialogs/$dialogId/board", """{"boardId":"$boardId"}""", cookie)

        "binding an unbound dialog to an accessible board writes that board" {
            val boardId = createBoard("Привязка-открытая")
            val dialogId = createDialog()
            dialogBoardId(dialogId) shouldBe null

            val response = bindBoard(dialogId, boardId)

            response.status shouldBe 200
            json.readTree(response.body)["boardId"].asText() shouldBe boardId
            dialogBoardId(dialogId) shouldBe boardId
        }

        "binding to a board without access answers 404 Доска не найдена and does not change the binding" {
            val foreignBoardId = createBoard("Привязка-запретная", beta)
            val dialogId = createDialog()

            val response = bindBoard(dialogId, foreignBoardId)

            response.status shouldBe 404
            response.body shouldContain "Доска не найдена"
            dialogBoardId(dialogId) shouldBe null
        }

        "binding a dialog already on this board answers 200 without a duplicate write" {
            val boardId = createBoard("Привязка-повторная")
            val dialogId = createDialog()
            bindBoard(dialogId, boardId).status shouldBe 200
            val stubCallsBefore = stub.requests.size

            val response = bindBoard(dialogId, boardId)

            response.status shouldBe 200
            json.readTree(response.body)["boardId"].asText() shouldBe boardId
            dialogBoardId(dialogId) shouldBe boardId
            // повторная привязка не гоняет ход модели — привязка уже эта
            stub.requests.size shouldBe stubCallsBefore
        }

        "binding a dialog already on another board answers 400 and keeps the old binding" {
            val ownBoardId = createBoard("Привязка-прежняя")
            val otherBoardId = createBoard("Привязка-новая-попытка")
            val dialogId = createDialog()
            bindBoard(dialogId, ownBoardId).status shouldBe 200

            val response = bindBoard(dialogId, otherBoardId)

            response.status shouldBe 400
            dialogBoardId(dialogId) shouldBe ownBoardId
        }

        "binding someone else's dialog answers 404" {
            val foreignDialog = post("/api/assistant/dialogs", "{}", beta)
            foreignDialog.status shouldBe 201
            val foreignId = json.readTree(foreignDialog.body)["id"].asText()
            val boardId = createBoard("Привязка-чужой-диалог")

            // alfa пытается привязать чужой диалог к своей же доске
            val response = bindBoard(foreignId, boardId)

            response.status shouldBe 404
        }

        // ----- Время и непрочитанное (017-assistant-chat, FR-012, FR-013, T018) -----

        /** Строка списка диалогов для данного id. Список прочтение не отмечает. */
        fun listRow(dialogId: String): JsonNode {
            val response = get("/api/assistant/dialogs?archived=false", alfa)
            response.status shouldBe 200
            return json.readTree(response.body).first { it["id"].asText() == dialogId }
        }

        /** Ждёт, пока в списке у диалога появится unread true; список read mark не пишет. */
        fun pollListUntilUnread(
            dialogId: String,
            capSeconds: Long = 20,
        ): JsonNode {
            val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(capSeconds)
            while (true) {
                val row = listRow(dialogId)
                if (!row.path("unread").isMissingNode && row["unread"].asBoolean()) return row
                if (System.nanoTime() > deadline) {
                    throw AssertionError("Dialog $dialogId never became unread in the list after $capSeconds s")
                }
                Thread.sleep(100)
            }
        }

        "a fresh dialog has lastMessageAt null and unread false in the list" {
            val dialogId = createDialog()

            val row = listRow(dialogId)

            row.has("lastMessageAt") shouldBe true
            row.has("unread") shouldBe true
            row["lastMessageAt"].isNull shouldBe true
            row["unread"].asBoolean() shouldBe false
        }

        "a user message sets lastMessageAt and leaves unread false while the reply has not arrived" {
            val dialogId = createDialog()

            val sent = send(dialogId, "первое сообщение непрочитанное")

            sent.has("lastMessageAt") shouldBe true
            sent.has("unread") shouldBe true
            sent["lastMessageAt"].isNull shouldBe false
            sent["unread"].asBoolean() shouldBe false
        }

        "an assistant reply to a dialog that was never opened shows unread true in the list" {
            val dialogId = createDialog()
            send(dialogId, "ждём ответ непрочитанное")

            val row = pollListUntilUnread(dialogId)

            row["lastMessageAt"].isNull shouldBe false
        }

        "the list GET does not set the read mark" {
            val dialogId = createDialog()
            send(dialogId, "список-не-читает")
            pollListUntilUnread(dialogId)

            listRow(dialogId)["unread"].asBoolean() shouldBe true
            listRow(dialogId)["unread"].asBoolean() shouldBe true
        }

        "the single-dialog GET sets the read mark and answers unread false" {
            val dialogId = createDialog()
            send(dialogId, "открытие-снимает-точку")
            pollListUntilUnread(dialogId)

            val response = get("/api/assistant/dialogs/$dialogId", alfa)
            response.status shouldBe 200
            val body = json.readTree(response.body)
            body.has("lastMessageAt") shouldBe true
            body.has("unread") shouldBe true
            body["unread"].asBoolean() shouldBe false

            listRow(dialogId)["unread"].asBoolean() shouldBe false
            listRow(dialogId)["lastMessageAt"].isNull shouldBe false
        }

        "a turn with a tool step leaves unread false after opening and lastMessageAt on the user or assistant record" {
            val dialogId = createDialog()
            send(dialogId, "покажи список досок")
            val polls = pollUntilIdle(dialogId)

            entries(polls.last()).map { it["kind"].asText() } shouldContain "tool"
            val body = polls.last().node
            body.has("lastMessageAt") shouldBe true
            body.has("unread") shouldBe true
            body["lastMessageAt"].isNull shouldBe false
            body["unread"].asBoolean() shouldBe false
            listRow(dialogId)["unread"].asBoolean() shouldBe false
        }

        "a compaction marker moves neither lastMessageAt nor unread" {
            val dialogId = createDialog()
            var polls: List<Poll> = emptyList()
            for (n in 1..6) {
                send(dialogId, "заполни окно время-маркер $n")
                polls = pollUntilIdle(dialogId)
            }

            entries(polls.last()).filter { it["kind"].asText() == "marker" }.isNotEmpty() shouldBe true
            val body = polls.last().node
            body.has("lastMessageAt") shouldBe true
            body.has("unread") shouldBe true
            body["lastMessageAt"].isNull shouldBe false
            body["unread"].asBoolean() shouldBe false
            listRow(dialogId)["unread"].asBoolean() shouldBe false
        }

        // ----- search_cards (018-search-cards) -----

        "search_cards finds the card, moves it by the found ids and keeps foreign and empty queries out" {
            // A card of alfa with a label, plus a card on a board of beta without access for alfa.
            val boardId = createBoard("Поиск-доска")
            val sourceColumnId = columnIds(boardId).first()
            val doneColumnId = columnIds(boardId).last()
            val cardId = createCardRest(sourceColumnId, "Степа приложения", "заметка про степа")
            val labelId = createLabelRest("срочно", "amber")
            attachLabelRest(cardId, labelId)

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
            foundLabels.map { it["id"].asText() } shouldBe listOf(labelId)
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
        }
        // ----- Метки карточек из каталога (019-assistant-card-labels) -----

        /** id метки каталога по имени; метки общие, сид даёт Баг, Документация, Улучшение, Срочно. */
        fun labelIdByName(name: String): String =
            json
                .readTree(get("/api/labels", alfa).body)
                .first { it["name"].asText() == name }["id"]
                .asText()

        /** Метки карточки по её id из GET доски. */
        fun labelIdsOfCard(
            boardId: String,
            cardId: String,
        ): List<String> =
            columns(boardId)
                .flatMap { it.path("cards").toList() }
                .first { it["id"].asText() == cardId }["labelIds"]
                .map { it.asText() }

        /** Диалог на своей доске с одной карточкой; возвращает пару доска-карточка. */
        fun boardWithCard(
            boardName: String,
            cardTitle: String,
        ): Pair<String, String> {
            val boardId = createBoard(boardName)
            val columnId = columnIds(boardId).first()
            val cardId = createCardRest(columnId, cardTitle)
            return boardId to cardId
        }

        "заведи баг вешает метку Баг из каталога на карточку" {
            val (boardId, cardId) = boardWithCard("Метки-баг", "Карточка под баг")
            val bugId = labelIdByName("Баг")
            val dialogId = createDialogWithBoard(boardId)["id"].asText()

            send(dialogId, "заведи баг на карточке «Карточка под баг»")
            pollUntilIdle(dialogId)

            labelIdsOfCard(boardId, cardId) shouldBe listOf(bugId)
            val labeling =
                stub.requests
                    .filter { it.lastUserText.contains("заведи баг на карточке") }
                    .lastOrNull { "attach_label" in it.toolCalls.map { c -> c.first } }
            labeling shouldNotBe null
            json.readTree(labeling!!.toolCalls.last { it.first == "attach_label" }.second)["labelId"].asText() shouldBe bugId
        }

        "заведи документацию, срочно и улучшение вешают одноимённые метки каталога" {
            val boardId = createBoard("Метки-каталог")
            val columnId = columnIds(boardId).first()
            val docCard = createCardRest(columnId, "Карточка про документацию")
            val urgentCard = createCardRest(columnId, "Карточка срочная")
            val improvementCard = createCardRest(columnId, "Карточка про улучшение")
            val dialogId = createDialogWithBoard(boardId)["id"].asText()

            send(dialogId, "заведи документацию на карточке «Карточка про документацию»")
            pollUntilIdle(dialogId)
            send(dialogId, "заведи срочно на карточке «Карточка срочная»")
            pollUntilIdle(dialogId)
            send(dialogId, "заведи улучшение на карточке «Карточка про улучшение»")
            pollUntilIdle(dialogId)

            labelIdsOfCard(boardId, docCard) shouldBe listOf(labelIdByName("Документация"))
            labelIdsOfCard(boardId, urgentCard) shouldBe listOf(labelIdByName("Срочно"))
            labelIdsOfCard(boardId, improvementCard) shouldBe listOf(labelIdByName("Улучшение"))
        }

        "срочный баг вешает на карточку обе метки: Срочно и Баг" {
            val (boardId, cardId) = boardWithCard("Метки-две", "Срочная баговая карточка")
            val urgentId = labelIdByName("Срочно")
            val bugId = labelIdByName("Баг")
            val dialogId = createDialogWithBoard(boardId)["id"].asText()

            send(dialogId, "заведи срочный баг на карточке «Срочная баговая карточка»")
            pollUntilIdle(dialogId)

            labelIdsOfCard(boardId, cardId) shouldContainAll listOf(urgentId, bugId)
        }

        "заведи релиз вешает метку, сделанную человеком через REST" {
            val releaseId = createLabelRest("Релиз", "green")
            val (boardId, cardId) = boardWithCard("Метки-релиз", "Карточка под релиз")
            val dialogId = createDialogWithBoard(boardId)["id"].asText()

            send(dialogId, "заведи релиз на карточке «Карточка под релиз»")
            pollUntilIdle(dialogId)

            labelIdsOfCard(boardId, cardId) shouldBe listOf(releaseId)
        }

        "the system prompt tells the model to take the label catalog and attach every matched label" {
            val boardId = createBoard("Метки-промпт")
            val dialogId = createDialogWithBoard(boardId)["id"].asText()

            send(dialogId, "какие метки в каталоге промпт-каталог-меток")
            pollUntilIdle(dialogId)

            val prompt = stub.requests.last().systemText
            prompt shouldContain "list_labels"
            prompt shouldContain "attach_label"
            prompt shouldContain "совпавшие"
            prompt shouldContain "не выдумыв"
            prompt shouldContain "успешн"
        }

        "создай карточку починить кнопку leaves the new card without any labels" {
            val boardId = createBoard("Метки-создание")
            val dialogId = createDialogWithBoard(boardId)["id"].asText()

            send(dialogId, "создай карточку починить кнопку")
            pollUntilIdle(dialogId)

            val created =
                columns(boardId)
                    .flatMap { it.path("cards").toList() }
                    .firstOrNull { it["title"].asText() == "починить кнопку" }
            created shouldNotBe null
            labelIdsOfCard(boardId, created!!["id"].asText()) shouldBe emptyList()

            val creationCalls =
                stub.requests
                    .filter { it.lastUserText.contains("создай карточку починить кнопку") }
                    .flatMap { it.toolCalls.map { c -> c.first } }
            creationCalls shouldContain "create_card"
            // каталог меток ни к чему: человек не называл ни одной метки
            creationCalls shouldNotContain "list_labels"
            creationCalls shouldNotContain "attach_label"
        }

        "заведи багфикс does not create a label absent from the catalog" {
            val (boardId, cardId) = boardWithCard("Метки-багфикс", "Карточка под багфикс")
            val catalogBefore =
                json
                    .readTree(get("/api/labels", alfa).body)
                    .map { it["name"].asText() }
                    .toSet()
            val dialogId = createDialogWithBoard(boardId)["id"].asText()

            send(dialogId, "заведи багфикс на карточке «Карточка под багфикс»")
            pollUntilIdle(dialogId)

            // в каталоге нет похожего слова — метку создавать нельзя
            val fixCalls =
                stub.requests
                    .filter { it.lastUserText.contains("заведи багфикс на карточке") }
                    .flatMap { it.toolCalls.map { c -> c.first } }
            fixCalls shouldNotContain "create_label"
            json
                .readTree(get("/api/labels", alfa).body)
                .map { it["name"].asText() }
                .toSet() shouldBe catalogBefore
            labelIdsOfCard(boardId, cardId) shouldBe emptyList()

            val prompt = stub.requests.last { it.lastUserText.contains("заведи багфикс на карточке") }.systemText
            prompt shouldContain "create_label"
            prompt shouldContain "похожего"
            prompt shouldContain "не создавай"
        }

        "повесь Баг on an existing card still ends with Баг on the card" {
            val (boardId, cardId) = boardWithCard("Метки-повесь", "Карточка под явную метку")
            val dialogId = createDialogWithBoard(boardId)["id"].asText()

            send(dialogId, "повесь Баг на карточке «Карточка под явную метку»")
            pollUntilIdle(dialogId)

            // конечное состояние сверяем через результат search_cards
            send(dialogId, "что на карточке «явную метку»")
            pollUntilIdle(dialogId)

            val searchResult =
                stub.requests
                    .last()
                    .toolContents
                    .firstOrNull { json.readTree(it).has("cards") }
            searchResult shouldNotBe null
            val card =
                json
                    .readTree(searchResult!!)
                    .path("cards")
                    .firstOrNull { it["cardId"].asText() == cardId }
            card shouldNotBe null
            card!!.path("labels").map { it["name"].asText() } shouldBe listOf("Баг")
        }

        // ----- Неначатый диалог (020-assistant-unstarted-dialog, US1) -----

        /** id своих рабочих диалогов; по нему видно, появилась ли новая сессия. */
        fun activeDialogIds(): List<String> {
            val response = get("/api/assistant/dialogs?archived=false", alfa)
            response.status shouldBe 200
            return json.readTree(response.body).map { it["id"].asText() }
        }

        "POST /api/assistant/dialogs with a non-blank text starts the dialog and returns the user entry" {
            val boardId = createBoard("Черновик-доска")
            val text = "первая фраза черновика"

            val response = post("/api/assistant/dialogs", """{"text":"$text","boardId":"$boardId"}""", alfa)

            response.status shouldBe 201
            val body = json.readTree(response.body)
            val userBodies = body["entries"].toList().filter { it["kind"].asText() == "user" }.map { it["body"].asText() }
            userBodies shouldContain text
            body["title"].asText() shouldStartWith "первая фраза"
            body["boardId"].asText() shouldBe boardId
        }

        "POST /api/assistant/dialogs with a blank or empty text answers 400 and starts no dialog" {
            val before = activeDialogIds()

            for (text in listOf("", "   ")) {
                val response = post("/api/assistant/dialogs", """{"text":"$text"}""", alfa)

                response.status shouldBe 400
                response.body shouldContain "Текст сообщения не может быть пустым"
            }

            activeDialogIds() shouldBe before
        }

        "POST /api/assistant/dialogs with text under an unreachable model answers 503, starts no dialog and takes no slot" {
            val before = activeDialogIds()
            stub.stop()
            try {
                val response = post("/api/assistant/dialogs", """{"text":"фраза без модели"}""", alfa)

                response.status shouldBe 503
                response.body shouldContain "Модель недоступна"

                // Строки нет: диалог не начат.
                activeDialogIds() shouldBe before
            } finally {
                stub.start()
            }

            // Отказ не занял место в очереди: следующий ход место получает.
            val follower = createDialog()
            val following = send(follower, "привет снова")
            following["turn"].asText() shouldNotBe "rejected"
            pollUntilIdle(follower)
        }

        "POST /api/assistant/dialogs with text with a full queue answers 429 Запрос отклонён and starts no dialog" {
            val hold = CountDownLatch(1)
            stub.hold = hold
            val fillers = List(3) { createDialog() }
            try {
                // one running + two queued fill max-concurrent 1 and queue-limit 2
                fillers.forEachIndexed { index, dialogId ->
                    send(dialogId, "держи $index")["turn"].asText() shouldNotBe "rejected"
                }

                val before = activeDialogIds()
                val response = post("/api/assistant/dialogs", """{"text":"фраза в полную очередь"}""", alfa)

                response.status shouldBe 429
                response.body shouldContain "Запрос отклонён"

                // Строки нет: диалог не начат, место в очереди не занято.
                activeDialogIds() shouldBe before
            } finally {
                stub.hold = null
                hold.countDown()
            }
            fillers.forEach { pollUntilIdle(it, capSeconds = 30) }
        }

        "POST /api/assistant/dialogs with a non-string text answers 400 Поле text обязательно and starts no dialog" {
            val before = activeDialogIds()

            val response = post("/api/assistant/dialogs", """{"text":123}""", alfa)

            response.status shouldBe 400
            response.body shouldContain "Поле text обязательно"
            activeDialogIds() shouldBe before
        }

        "POST /api/assistant/dialogs with a null text answers 400 Поле text обязательно and starts no dialog" {
            val before = activeDialogIds()

            val response = post("/api/assistant/dialogs", """{"text":null}""", alfa)

            response.status shouldBe 400
            response.body shouldContain "Поле text обязательно"
            activeDialogIds() shouldBe before
        }

        "POST /api/assistant/dialogs with a non-uuid boardId answers 400 and starts no dialog" {
            val before = activeDialogIds()

            val response = post("/api/assistant/dialogs", """{"text":"фраза на доску","boardId":"не-uuid"}""", alfa)

            response.status shouldBe 400
            activeDialogIds() shouldBe before
        }

        // ----- Все задачи названной доски (021-assistant-board-cards) -----

        /** The prompt (lowercased) must name at least one of the fragments; wording is not pinned verbatim. */
        fun promptShouldMention(
            prompt: String,
            what: String,
            vararg fragments: String,
        ) {
            val lower = prompt.lowercase()
            withClue("system prompt should $what, one of ${fragments.toList()}") {
                fragments.any { lower.contains(it.lowercase()) } shouldBe true
            }
        }

        /** Tool results (parsed JSON) of the last request the stub saw. */
        fun lastToolResults(): List<JsonNode> = stub.requests.last().toolContents.map { json.readTree(it) }

        "T001 a request for all tasks of the board gets every card of that board through search_cards with an empty query and boardId" {
            val boardId = createBoard("Перечень-доска")
            val columnId = columnIds(boardId).first()
            val firstCard = createCardRest(columnId, "Перечень первая карточка", "первое описание перечня")
            val secondCard = createCardRest(columnId, "Перечень вторая карточка", "второе описание перечня")
            val dialogId = createDialogWithBoard(boardId)["id"].asText()

            send(dialogId, "перечисли все задачи этой доски")
            val polls = pollUntilIdle(dialogId)

            val request = stub.requests.last { it.lastUserText.contains("перечисли все задачи этой доски") }
            val searchCall = request.toolCalls.first { it.first == "search_cards" }
            val searchArguments = json.readTree(searchCall.second)
            searchArguments.path("query").asText("<missing>") shouldBe ""
            searchArguments.path("boardId").asText("<missing>") shouldBe boardId

            val inventory = lastToolResults().first { it.has("cards") }
            inventory.has("error") shouldBe false
            val cards = inventory["cards"]
            cards.isArray shouldBe true
            cards.size() shouldBe 2
            // Board order: the column's cards by position.
            cards.map { it["cardId"].asText() } shouldBe listOf(firstCard, secondCard)
            cards.map { it["title"].asText() } shouldBe listOf("Перечень первая карточка", "Перечень вторая карточка")
            cards.forEach { it["boardId"].asText() shouldBe boardId }

            // The reply is built from the tool result and names both titles, not "no tasks".
            val answer = entries(polls.last()).last { it["kind"].asText() == "assistant" }["body"].asText()
            answer shouldContain "Перечень первая карточка"
            answer shouldContain "Перечень вторая карточка"

            // read_board is not needed for the inventory; if the model used it, it still shows no cards.
            lastToolResults().filter { it.has("columns") }.forEach { snapshot ->
                snapshot.has("cards") shouldBe false
                snapshot.toString() shouldNotContain firstCard
                snapshot.toString() shouldNotContain secondCard
            }
        }

        "T001 search_cards with an empty query and no boardId stays empty even when the board has cards" {
            val boardId = createBoard("Перечень-без-доски")
            createCardRest(columnIds(boardId).first(), "Перечень скрытая карточка")
            val dialogId = createDialogWithBoard(boardId)["id"].asText()

            send(dialogId, "перечисли карточки без названия доски")
            pollUntilIdle(dialogId)

            val request = stub.requests.last { it.lastUserText.contains("перечисли карточки без названия доски") }
            val searchCall = request.toolCalls.first { it.first == "search_cards" }
            val searchArguments = json.readTree(searchCall.second)
            searchArguments.path("query").asText("<missing>") shouldBe ""
            searchArguments.has("boardId") shouldBe false

            val result = lastToolResults().first { it.has("cards") }
            result.has("error") shouldBe false
            result["cards"].isArray shouldBe true
            result["cards"].size() shouldBe 0
            request.toolContents.joinToString("\n") shouldNotContain "Перечень скрытая карточка"
        }

        "T001 search_cards with an empty query and the boardId of a board without access does not leak that board's cards" {
            val ownBoardId = createBoard("Перечень-своя-доска")
            createCardRest(columnIds(ownBoardId).first(), "Перечень своя карточка")
            val foreignBoardId = createBoard("Перечень-закрытая-доска", beta)
            val foreignColumnAnswer = get("/api/boards/$foreignBoardId", beta)
            foreignColumnAnswer.status shouldBe 200
            val foreignColumnId = json.readTree(foreignColumnAnswer.body)["columns"].first()["id"].asText()
            val foreignAnswer = post("/api/columns/$foreignColumnId/cards", """{"title":"Перечень чужая закрытая карточка"}""", beta)
            foreignAnswer.status shouldBe 201
            val foreignCardId = json.readTree(foreignAnswer.body)["id"].asText()
            val dialogId = createDialogWithBoard(ownBoardId)["id"].asText()

            val phrase = "перечисли все задачи чужой доски $foreignBoardId"
            send(dialogId, phrase)
            val polls = pollUntilIdle(dialogId)

            val request = stub.requests.last { it.lastUserText.contains(phrase) }
            val searchCall = request.toolCalls.first { it.first == "search_cards" }
            val searchArguments = json.readTree(searchCall.second)
            searchArguments.path("query").asText("<missing>") shouldBe ""
            // The stub takes boardId from the user message, not from the bound board.
            searchArguments.path("boardId").asText("<missing>") shouldBe foreignBoardId
            searchArguments.path("boardId").asText("<missing>") shouldNotBe ownBoardId

            // The result is an error or an empty list; the foreign card never shows up.
            val result = lastToolResults().first { it.has("cards") || it.has("error") }
            if (result.has("cards")) {
                result["cards"].isArray shouldBe true
                result["cards"].size() shouldBe 0
            }
            val toolContents = request.toolContents.joinToString("\n")
            toolContents shouldNotContain foreignCardId
            toolContents shouldNotContain "Перечень чужая закрытая карточка"
            val answer = entries(polls.last()).last { it["kind"].asText() == "assistant" }["body"].asText()
            answer shouldNotContain "Перечень чужая закрытая карточка"
        }

        "T001 read_board of the bound board still carries columns and no cards" {
            val boardId = createBoard("Перечень-снимок")
            val cardId = createCardRest(columnIds(boardId).first(), "Перечень снимок карточка", "описание снимка")
            val dialogId = createDialogWithBoard(boardId)["id"].asText()

            send(dialogId, "прочитай доску снимок без карточек")
            pollUntilIdle(dialogId)

            val request = stub.requests.last { it.lastUserText.contains("прочитай доску снимок без карточек") }
            request.toolCalls.map { it.first } shouldContain "read_board"
            val snapshot = lastToolResults().first { it.has("columns") }
            snapshot["columns"].isArray shouldBe true
            snapshot["columns"].size() shouldBe 3
            snapshot.has("cards") shouldBe false
            snapshot.toString() shouldNotContain cardId
            snapshot.toString() shouldNotContain "Перечень снимок карточка"
        }

        "T001 the system prompt asks for a full inventory by an empty search with boardId and forbids claiming there are no cards before it is empty" {
            val boardId = createBoard("Перечень-промпт")
            val dialogId = createDialogWithBoard(boardId)["id"].asText()

            send(dialogId, "перечисли все задачи этой доски")
            pollUntilIdle(dialogId)

            val prompt = stub.requests.last { it.lastUserText.contains("перечисли все задачи этой доски") }.systemText
            prompt shouldContain "search_cards"
            prompt shouldContain "boardId"
            promptShouldMention(
                prompt,
                "mention the empty query",
                "пустой query",
                "пустым query",
                "пустого query",
                "query пуст",
                "пустой запрос",
                "пустым запросом",
                "пустой поиск",
                "пустым поиском",
            )
            promptShouldMention(
                prompt,
                "say that the empty search with boardId lists all cards of the board",
                "все карточки доски",
                "все карточки этой доски",
                "всех карточек доски",
                "всех карточек этой доски",
                "полный перечень",
            )
            promptShouldMention(
                prompt,
                "forbid claiming there are no cards until the inventory is empty",
                "карточек нет",
                "карточек на доске нет",
                "нет карточек",
                "задач нет",
                "нет задач",
                "карточек не существует",
            )
        }

        "T003 a request to label the tasks of the board attaches catalog labels to existing cards by title or description" {
            val boardId = createBoard("Метки-лежащие")
            val columnId = columnIds(boardId).first()
            val bugCard = createCardRest(columnId, "Нет отображения картинки", "Картинка не отображается, это баг")
            val docCard = createCardRest(columnId, "Написать документацию")
            val fixCard = createCardRest(columnId, "Починить кнопку")
            val bugId = labelIdByName("Баг")
            val docId = labelIdByName("Документация")
            val catalogBefore =
                json
                    .readTree(get("/api/labels", alfa).body)
                    .map { it["name"].asText() }
                    .toSet()
            val dialogId = createDialogWithBoard(boardId)["id"].asText()

            send(dialogId, "проставь метки задачам этой доски по названию или описанию")
            pollUntilIdle(dialogId)

            val request = stub.requests.last { it.lastUserText.contains("проставь метки задачам этой доски") }
            val callNames = request.toolCalls.map { it.first }
            callNames shouldContain "search_cards"
            callNames shouldContain "list_labels"
            callNames shouldContain "attach_label"
            callNames shouldNotContain "create_label"

            // The inventory is an empty-query search on the bound board.
            val searchArguments = json.readTree(request.toolCalls.first { it.first == "search_cards" }.second)
            searchArguments.path("query").asText("<missing>") shouldBe ""
            searchArguments.path("boardId").asText("<missing>") shouldBe boardId
            val inventory = lastToolResults().first { it.has("cards") }
            inventory["cards"].map { it["cardId"].asText() } shouldContainAll listOf(bugCard, docCard, fixCard)

            // Ids in attach_label come from the search and the catalog, nothing is invented.
            val attached =
                request.toolCalls
                    .filter { it.first == "attach_label" }
                    .map { json.readTree(it.second).let { args -> args["cardId"].asText() to args["labelId"].asText() } }
            attached shouldContainAll listOf(bugCard to bugId, docCard to docId)
            attached.map { it.first } shouldNotContain fixCard

            labelIdsOfCard(boardId, bugCard) shouldBe listOf(bugId)
            labelIdsOfCard(boardId, docCard) shouldBe listOf(docId)
            labelIdsOfCard(boardId, fixCard) shouldBe emptyList()
            json
                .readTree(get("/api/labels", alfa).body)
                .map { it["name"].asText() }
                .toSet() shouldBe catalogBefore
        }

        "T003 the system prompt tells the model to list the board cards, match the catalog by title or description and not claim full success after a stopped turn" {
            val boardId = createBoard("Метки-лежащие-промпт")
            val dialogId = createDialogWithBoard(boardId)["id"].asText()

            send(dialogId, "проставь метки задачам этой доски по названию или описанию")
            pollUntilIdle(dialogId)

            val prompt = stub.requests.last { it.lastUserText.contains("проставь метки задачам этой доски") }.systemText
            prompt shouldContain "search_cards"
            prompt shouldContain "list_labels"
            prompt shouldContain "attach_label"
            prompt shouldContain "boardId"
            promptShouldMention(
                prompt,
                "list the cards of the board by an empty search first",
                "пустой query",
                "пустым query",
                "пустого query",
                "query пуст",
                "пустой запрос",
                "пустым запросом",
                "пустой поиск",
                "пустым поиском",
            )
            promptShouldMention(
                prompt,
                "match existing cards with the catalog by title or description",
                "по названию или описанию",
                "названию и описанию",
                "названием или описанием",
                "названия или описания",
                "названия и описания",
            )
            promptShouldMention(
                prompt,
                "apply to cards that already lie on the board",
                "лежащ",
                "существующим карточкам",
                "уже созданным карточкам",
                "карточкам доски",
                "каждой карточки доски",
                "каждой карточки этой доски",
            )
            promptShouldMention(
                prompt,
                "forbid inventing ids",
                "не выдумыв",
                "не придумыв",
            )
            promptShouldMention(
                prompt,
                "forbid claiming full success when the turn stopped on the tool limit",
                "полный успех",
                "полного успеха",
                "не все метки",
                "все метки проставлены",
                "все метки повешены",
                "предел",
                "лимит",
            )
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
                userText.contains("удали колонку") -> deleteColumnScript(userText, toolResult)
                // 021: unique phrases, matched before the generic «заведи»/«повесь»/«создай карточку» branches
                userText.contains("перечисли все задачи чужой доски") -> foreignBoardInventoryScript(userText, toolResult)
                userText.contains("перечисли все задачи этой доски") -> boardInventoryScript(messages, toolResult)
                userText.contains("перечисли карточки без названия доски") -> inventoryWithoutBoardScript(toolResult)
                userText.contains("проставь метки задачам этой доски") -> labelExistingCardsScript(messages, toolResult)
                userText.contains("прочитай доску") -> readBoardScript(messages, toolResult)
                // 018: подписи без кавычек — поиск search_cards, потом read_board и move_card по найденным id
                userText.contains("что на карточке") ->
                    if (toolResult == null) {
                        val query = Regex("карточке «(.+?)»").find(userText)?.groupValues?.get(1) ?: ""
                        toolCall("search_cards", mapOf("query" to query))
                    } else {
                        text("Вот карточка.")
                    }
                userText.contains("перенеси карточку") && userText.contains("в Готово") && !userText.contains("«") ->
                    searchMoveCardScript(userText, messages, toolResult)
                userText.contains("пустой запрос") -> emptySearchScript(messages, toolResult)
                userText.contains("чужая-секрет-карточка") ->
                    if (toolResult ==
                        null
                    ) {
                        toolCall("search_cards", mapOf("query" to "чужая-секрет-карточка"))
                    } else {
                        text("Ничего не нашёл.")
                    }
                userText.contains("перенеси карточку") -> moveCardScript(userText, messages, toolResult)
                userText.contains("добавь колонку") -> addColumnScript(messages, toolResult)
                userText.contains("список досок") ->
                    if (toolResult == null) toolCall("list_boards", emptyMap()) else text("Принято.")
                userText.contains("найди диалог") -> searchDialogsScript(userText, toolResult)
                userText.contains("заведи") -> attachLabelScript(userText, messages, toolResult)
                userText.contains("повесь") -> attachLabelScript(userText, messages, toolResult)
                userText.contains("создай карточку") -> createCardScript(userText, messages, toolResult)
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

        /**
         * "прочитай доску ..." in a bound dialog: read_board with the board id taken from
         * the "Текущая доска диалога: id ..." line of the system prompt, then stop.
         */
        private fun readBoardScript(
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
                return toolCall("read_board", mapOf("boardId" to boardId))
            }
            return text("Прочитал доску.")
        }

        /** boardId from the "Текущая доска диалога: id ..." line of the system prompt, or null without a bound board. */
        private fun boundBoardId(messages: List<JsonNode>): String? =
            messages
                .firstOrNull { it["role"].asText() == "system" }
                ?.path("content")
                ?.asText("")
                ?.let { Regex("Текущая доска диалога: id ([0-9a-f-]{36})").find(it)?.groupValues?.get(1) }

        /**
         * 021 "перечисли все задачи этой доски": search_cards with an empty query and the bound
         * boardId from the system prompt, then stop with a text naming every title of the result.
         */
        private fun boardInventoryScript(
            messages: List<JsonNode>,
            toolResult: JsonNode?,
        ): String {
            if (toolResult == null) {
                val boardId = boundBoardId(messages) ?: return text("Нет текущей доски.")
                return toolCall("search_cards", mapOf("query" to "", "boardId" to boardId))
            }
            val titles = toolResult.path("cards").map { it["title"].asText() }
            if (titles.isEmpty()) return text("На доске карточек нет.")
            return text("Задачи доски: ${titles.joinToString("; ")}.")
        }

        /**
         * 021 "перечисли все задачи чужой доски <uuid>": search_cards with an empty query and the boardId
         * embedded in the user message (not the bound board), then stop without echoing any card title.
         */
        private fun foreignBoardInventoryScript(
            userText: String,
            toolResult: JsonNode?,
        ): String {
            if (toolResult == null) {
                val boardId =
                    Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}").find(userText)?.value
                        ?: return text("Нет доски.")
                return toolCall("search_cards", mapOf("query" to "", "boardId" to boardId))
            }
            return text("Ничего не нашёл.")
        }

        /** 021: search_cards with an empty query and NO boardId, then stop; the result must stay empty. */
        private fun inventoryWithoutBoardScript(toolResult: JsonNode?): String {
            if (toolResult == null) return toolCall("search_cards", mapOf("query" to ""))
            return text("Ничего не нашёл.")
        }

        /**
         * 021 "проставь метки задачам этой доски": search_cards with an empty query and the bound
         * boardId, list_labels, then attach_label for every catalog label whose name matches a word
         * of the card title or description (case-insensitive, same word rule as attachLabelScript).
         * Ids come only from the tool results; create_label is never called.
         */
        private fun labelExistingCardsScript(
            messages: List<JsonNode>,
            toolResult: JsonNode?,
        ): String {
            if (toolResult == null) {
                val boardId = boundBoardId(messages) ?: return text("Нет текущей доски.")
                return toolCall("search_cards", mapOf("query" to "", "boardId" to boardId))
            }
            val nodes = toolNodes(messages)
            val cards = nodes.firstOrNull { it.has("cards") }?.path("cards")?.toList() ?: return text("Принято.")
            if (cards.isEmpty()) return text("На доске карточек нет.")
            val catalog = nodes.firstOrNull { it.has("labels") && !it.has("cards") } ?: return toolCall("list_labels", emptyMap())

            val attached =
                nodes
                    .filter { it.has("cardId") && it.has("labelId") && !it.has("cards") }
                    .map { it["cardId"].asText() to it["labelId"].asText() }
                    .toSet()
            val wanted =
                cards.flatMap { card ->
                    val words =
                        "${card["title"].asText()} ${card["description"].asText("")}"
                            .lowercase()
                            .split(Regex("[^\\p{L}\\p{N}]+"))
                            .filter { it.isNotEmpty() }
                    catalog
                        .path("labels")
                        .filter { label -> words.any { word -> labelMatchesWord(word, label["name"].asText()) } }
                        // labels that differ only in case are one label for the model; prefer the capitalised one
                        .groupBy { it["name"].asText().lowercase() }
                        .map { group -> group.value.maxBy { label -> if (label["name"].asText()[0].isUpperCase()) 1 else 0 }["id"].asText() }
                        .map { labelId -> card["cardId"].asText() to labelId }
                }
            val pending = wanted.firstOrNull { it !in attached }
            return if (pending == null) {
                text("Метки проставлены.")
            } else {
                toolCall("attach_label", mapOf("cardId" to pending.first, "labelId" to pending.second))
            }
        }

        /**
         * "перенеси карточку «X» в колонку «Y»" in a bound dialog: read_board first, then
         * move_card with the ids found in its cards, then stop. A card missing from
         * read_board is answered as not found without any move.
         */
        private fun moveCardScript(
            userText: String,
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
                return toolCall("read_board", mapOf("boardId" to boardId))
            }
            if (!toolResult.has("columns")) return text("Перенёс карточку.")
            val title = Regex("перенеси карточку «(.+?)»").find(userText)?.groupValues?.get(1) ?: return text("Принято.")
            val columnName = Regex("в колонку «(.+?)»").find(userText)?.groupValues?.get(1) ?: return text("Принято.")
            val card =
                toolResult.path("columns").flatMap { it.path("cards").toList() }.firstOrNull { it["title"].asText() == title }
            if (card == null) return text("Карточку «$title» не нашёл, перенос не сделан.")
            val column = toolResult.path("columns").firstOrNull { it["name"].asText() == columnName }
            if (column == null) return text("Колонку «$columnName» не нашёл.")
            return toolCall("move_card", mapOf("cardId" to card["id"].asText(), "columnId" to column["id"].asText(), "index" to 0))
        }

        /**
         * 018: search_cards for the card named by its caption, then read_board of the
         * same board (boardId from the search result), then move_card by the cardId from
         * the search result and the columnId of "Готово" from read_board. An empty
         * search result stops the turn with no move_card.
         */
        private fun searchMoveCardScript(
            userText: String,
            messages: List<JsonNode>,
            toolResult: JsonNode?,
        ): String {
            val query = Regex("перенеси карточку (.+?) в Готово").find(userText)?.groupValues?.get(1) ?: return text("Принято.")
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

        /** 018: search_cards with "" then "   ", then stops: both must answer an empty array, not a tool error. */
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

        /**
         * "найди диалог по слову «X»": call search_dialogs with the quoted query,
         * then stop and name how many dialogs came back.
         */
        private fun searchDialogsScript(
            userText: String,
            toolResult: JsonNode?,
        ): String {
            if (toolResult == null) {
                val query = Regex("по слову «(.*)»").find(userText)?.groupValues?.get(1) ?: ""
                return toolCall("search_dialogs", mapOf("query" to query))
            }
            return text("Нашёл диалогов: ${toolResult.path("dialogs").size()}.")
        }

        // 019: search_cards for the card named in «...», list_labels, then attach_label for
        // every catalog label whose name matches the request words (case-insensitive, whole
        // word or same stem). cardId and labelId come only from the tool results.
        private fun attachLabelScript(
            userText: String,
            messages: List<JsonNode>,
            toolResult: JsonNode?,
        ): String {
            if (toolResult == null) {
                val title = Regex("карточке «(.+?)»").find(userText)?.groupValues?.get(1) ?: return text("Принято.")
                return toolCall("search_cards", mapOf("query" to title))
            }
            if (toolResult.has("cards")) {
                if (toolResult.path("cards").isEmpty) return text("Карточку не нашёл — метку не прикрепил.")
                return toolCall("list_labels", emptyMap())
            }
            if (toolResult.has("cards")) {
                if (toolResult.path("cards").isEmpty) return text("Карточку не нашёл — метку не прикрепил.")
                return toolCall("list_labels", emptyMap())
            }
            // both list_labels results and attach_label results keep the turn going
            val labelsResult = if (toolResult.has("labels")) toolResult else toolNodes(messages).lastOrNull { it.has("labels") }
            if (labelsResult != null) {
                val words =
                    Regex("(?:заведи|повесь) (.+?) на карточке")
                        .find(userText)
                        ?.groupValues
                        ?.get(1)
                        ?.lowercase()
                        ?.split(Regex("\\s+"))
                        ?: return text("Принято.")
                val nodes = toolNodes(messages)
                val cardId =
                    nodes
                        .firstOrNull { it.has("cards") }
                        ?.path("cards")
                        ?.firstOrNull()
                        ?.get("cardId")
                        ?.asText()
                        ?: return text("Нет карточки из поиска.")
                val attached = nodes.filter { it.has("labelId") && !it.has("cards") }.map { it["labelId"].asText() }.toSet()
                val matched =
                    labelsResult
                        .path("labels")
                        .filter { node -> words.any { word -> labelMatchesWord(word, node["name"].asText()) } }
                        // одноимённые метки, differing only in case, are one label for the model
                        .groupBy { it["name"].asText().lowercase() }
                        .map { group -> group.value.maxBy { node -> if (node["name"].asText()[0].isUpperCase()) 1 else 0 }["id"].asText() }
                val pending = matched.filter { it !in attached }
                return when {
                    pending.isEmpty() -> if (matched.isEmpty()) text("Совпадений в каталоге меток нет.") else text("Прикрепил метки.")
                    else -> toolCall("attach_label", mapOf("cardId" to cardId, "labelId" to pending.first()))
                }
            }
            return text("Принято.")
        }

        /** JSON-содержимое всех tool-сообщений после последней реплики человека. */
        private fun toolNodes(messages: List<JsonNode>): List<JsonNode> =
            messages
                .filter { it["role"].asText() == "tool" }
                .mapNotNull { runCatching { json.readTree(it.path("content").asText("")) }.getOrNull() }

        /** Метка совпадает со словом дословно или по общему корню длиной не короче 4. */
        private fun labelMatchesWord(
            word: String,
            name: String,
        ): Boolean {
            val w = word.lowercase()
            val n = name.lowercase()
            if (w == n) return true
            val common = w.commonPrefixWith(n)
            return common.length >= 4 && common.length >= minOf(w.length, n.length) - 1
        }

        /**
         * "создай карточку <title>" in a bound dialog: read_board for the column id (from
         * the system prompt board line), create_card with the first column of the result,
         * then — per the CURRENT prompt — list_labels to compare the words with the
         * catalog; the words match nothing, so no attach_label follows.
         */
        private fun createCardScript(
            userText: String,
            messages: List<JsonNode>,
            toolResult: JsonNode?,
        ): String {
            val title =
                Regex("создай карточку (.+?)\\s*$").find(userText)?.groupValues?.get(1)
                    ?: return text("Принято.")
            if (toolResult == null) {
                val boardId =
                    messages
                        .firstOrNull { it["role"].asText() == "system" }
                        ?.path("content")
                        ?.asText("")
                        ?.let { Regex("Текущая доска диалога: id ([0-9a-f-]{36})").find(it)?.groupValues?.get(1) }
                        ?: return text("Нет текущей доски.")
                return toolCall("read_board", mapOf("boardId" to boardId))
            }
            if (toolResult.has("columns")) {
                val column = toolResult.path("columns").firstOrNull() ?: return text("Нет колонок.")
                return toolCall("create_card", mapOf("columnId" to column["id"].asText(), "title" to title))
            }
            if (toolResult.has("cardId")) {
                // новый промпт: без совпадения со словом из каталога меток не вызываются
                // ни list_labels, ни attach_label. Каталог слов скрипт знает из предыдущих
                // результатов list_labels этого диалога.
                val words = title.lowercase().split(Regex("\\s+"))
                val knownNames =
                    toolNodes(messages)
                        .filter { it.has("labels") && !it.has("cards") }
                        .flatMap { it.path("labels").toList() }
                        .map { it["name"].asText() }
                if (knownNames.any { name -> words.any { word -> labelMatchesWord(word, name) } }) {
                    return toolCall("list_labels", emptyMap())
                }
                return text("Карточку создал без меток.")
            }
            return text("Принято.")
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
