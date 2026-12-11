package com.brello.adapter.rest

import com.fasterxml.jackson.databind.ObjectMapper
import io.kotest.core.spec.Spec
import io.kotest.matchers.collections.shouldContainExactlyInAnyOrder
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldHaveLength

class CardFilterSpec : BrelloHttpSpec() {
    private val json = ObjectMapper()
    private lateinit var cookie: String
    private lateinit var boardId: String
    private lateinit var firstColumnId: String
    private lateinit var secondColumnId: String
    private lateinit var alfaId: String
    private lateinit var labelOneId: String
    private lateinit var labelTwoId: String

    override suspend fun beforeSpec(spec: Spec) {
        super.beforeSpec(spec)
        cookie = login("alfa", "alfa")
        alfaId = json.readTree(get("/api/me", cookie).body)["id"].asText()

        val board = json.readTree(post("/api/boards", """{"name":"Фильтры"}""", cookie).body)
        boardId = board["id"].asText()
        val columns = json.readTree(get("/api/boards/$boardId", cookie).body)["columns"]
        firstColumnId = columns[0]["id"].asText()
        secondColumnId = columns[1]["id"].asText()

        labelOneId = createLabel("Фильтр один", "cyan")
        labelTwoId = createLabel("Фильтр два", "amber")

        // С1 — исполнитель альфа, метка одна.
        val cardOne = createCard(firstColumnId, "Альфа-метка")
        patchCard(cardOne, assigneeId = alfaId)
        attachLabel(cardOne, labelOneId)
        // С2 — исполнитель альфа, другая метка.
        val cardTwo = createCard(firstColumnId, "Альфа-другая-метка")
        patchCard(cardTwo, assigneeId = alfaId)
        attachLabel(cardTwo, labelTwoId)
        // С3 — без исполнителя и без меток.
        createCard(firstColumnId, "Пустая")
        // С4 — во второй колонке, без исполнителя, с меткой.
        val cardFour = createCard(secondColumnId, "Колонка-два")
        attachLabel(cardFour, labelOneId)
    }

    private fun createLabel(
        name: String,
        color: String,
    ): String {
        val response = post("/api/labels", """{"name":"$name","color":"$color"}""", cookie)
        response.status shouldBe 201
        return json.readTree(response.body)["id"].asText()
    }

    private fun createCard(
        columnId: String,
        title: String,
        description: String = "",
    ): String {
        val response =
            post(
                "/api/columns/$columnId/cards",
                """{"title":"$title","description":"$description"}""",
                cookie,
            )
        response.status shouldBe 201
        return json.readTree(response.body)["id"].asText()
    }

    private fun patchCard(
        cardId: String,
        assigneeId: String? = null,
    ) {
        val response = patch("/api/cards/$cardId", """{"assigneeId":"$assigneeId"}""", cookie)
        response.status shouldBe 200
    }

    private fun attachLabel(
        cardId: String,
        labelId: String,
    ) {
        post("/api/cards/$cardId/labels", """{"labelId":"$labelId"}""", cookie).status shouldBe 204
    }

    private fun titlesFor(query: String): List<String> {
        val snapshot = json.readTree(get("/api/boards/$boardId$query", cookie).body)
        return snapshot["columns"].flatMap { column -> column["cards"].map { it["title"].asText() } }
    }

    init {
        "POST /api/columns/{columnId}/cards keeps title within 1-200 and description within 4000" {
            post(
                "/api/columns/$firstColumnId/cards",
                """{"title":"   "}""",
                cookie,
            ).status shouldBe 400
            val tooLongTitle = "x".repeat(201)
            post(
                "/api/columns/$firstColumnId/cards",
                """{"title":"$tooLongTitle"}""",
                cookie,
            ).status shouldBe 400

            // Boundary values are saved.
            val edgeTitleCard = createCard(firstColumnId, "x".repeat(200))
            edgeTitleCard shouldHaveLength 36 // UUID string
            val maxDescriptionCard =
                createCard(
                    firstColumnId,
                    "Описание на пределе",
                    "y".repeat(4000),
                )
            maxDescriptionCard shouldHaveLength 36
            val snapshot = json.readTree(get("/api/boards/$boardId", cookie).body)
            val allCards = snapshot["columns"].flatMap { it["cards"] }
            allCards.size shouldBe 6
            allCards.count { it["description"].asText() == "y".repeat(4000) } shouldBe 1
        }

        "POST /api/columns/{columnId}/cards rejects description longer than 4000" {
            val tooLongDescription = "y".repeat(4001)
            post(
                "/api/columns/$firstColumnId/cards",
                """{"title":"Не сохранится","description":"$tooLongDescription"}""",
                cookie,
            ).status shouldBe 400

            val snapshot = json.readTree(get("/api/boards/$boardId", cookie).body)
            val allTitles = snapshot["columns"].flatMap { it["cards"] }.map { it["title"].asText() }
            allTitles shouldContainExactlyInAnyOrder
                listOf("Альфа-метка", "Альфа-другая-метка", "Пустая", "Колонка-два", "x".repeat(200), "Описание на пределе")
        }

        "A fresh card has no assignee and an empty description" {
            val snapshot = json.readTree(get("/api/boards/$boardId", cookie).body)
            val card =
                snapshot["columns"]
                    .flatMap { it["cards"] }
                    .first { it["title"].asText() == "Пустая" }
            card["assigneeId"].isNull shouldBe true
            card["description"].asText() shouldBe ""
        }

        "assignee=<uuid> filters cards by assignee and keeps empty columns" {
            titlesFor("?assignee=$alfaId") shouldContainExactlyInAnyOrder
                listOf("Альфа-метка", "Альфа-другая-метка")
        }

        "assignee=none returns only cards without an assignee" {
            titlesFor("?assignee=none") shouldContainExactlyInAnyOrder
                listOf("Пустая", "Колонка-два", "x".repeat(200), "Описание на пределе")
        }

        "repeated label=<uuid> matches cards having at least one of the labels" {
            titlesFor("?label=$labelOneId&label=$labelTwoId") shouldContainExactlyInAnyOrder
                listOf("Альфа-метка", "Альфа-другая-метка", "Колонка-два")
        }

        "assignee and label filters combine" {
            titlesFor("?assignee=$alfaId&label=$labelOneId") shouldContainExactlyInAnyOrder
                listOf("Альфа-метка")
        }

        "without query parameters all cards are returned" {
            titlesFor("") shouldContainExactlyInAnyOrder
                listOf("Альфа-метка", "Альфа-другая-метка", "Пустая", "Колонка-два", "x".repeat(200), "Описание на пределе")
        }
    }
}
