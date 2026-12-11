package com.brello.adapter.rest

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import io.kotest.core.spec.Spec
import io.kotest.matchers.collections.shouldContain
import io.kotest.matchers.collections.shouldNotContain
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldHaveLength

class BoardSpec : BrelloHttpSpec() {
    private val json = ObjectMapper()
    private lateinit var cookie: String

    override suspend fun beforeSpec(spec: Spec) {
        super.beforeSpec(spec)
        cookie = login("alfa", "alfa")
    }

    private fun createBoard(name: String): JsonNode {
        val response = post("/api/boards", """{"name":"$name"}""", cookie)
        response.status shouldBe 201
        return json.readTree(response.body)
    }

    init {
        "POST /api/boards creates a board with three default columns" {
            val board = createBoard("Релиз")

            board["name"].asText() shouldBe "Релиз"
            board["revision"].asInt() shouldBe 0
            board["id"].asText().length shouldBe 36 // UUID string

            val response = get("/api/boards/${board["id"].asText()}", cookie)
            response.status shouldBe 200
            val snapshot = json.readTree(response.body)
            snapshot["columns"].size() shouldBe 3
            snapshot["columns"].map { it["name"].asText() } shouldBe
                listOf("Сделать", "В работе", "Готово")
            snapshot["columns"].map { it["position"].asInt() } shouldBe listOf(0, 1, 2)
            snapshot["columns"].forEach { column -> column["cards"].size() shouldBe 0 }
        }

        "POST /api/boards with an empty or too long name does not save the board" {
            // Сначала доказываем, что валидная доска с уникальным именем действительно
            // сохраняется, — иначе проверки ниже были бы всегда истинны.
            val validName = "Валидная-${System.nanoTime()}"
            val board = createBoard(validName)
            val boardId = board["id"].asText()
            json.readTree(get("/api/boards/$boardId", cookie).body)["name"].asText() shouldBe validName

            post("/api/boards", """{"name":"   "}""", cookie).status shouldBe 400
            val tooLong = "x".repeat(121)
            post("/api/boards", """{"name":"$tooLong"}""", cookie).status shouldBe 400
            tooLong shouldHaveLength 121

            val names = json.readTree(get("/api/boards", cookie).body).map { it["name"].asText() }
            names shouldContain validName
            names shouldNotContain "   "
            names shouldNotContain tooLong
        }

        "DELETE /api/boards removes the board with its columns and cards" {
            val board = createBoard("Одноразовая")
            val boardId = board["id"].asText()
            val columnId =
                json
                    .readTree(get("/api/boards/$boardId", cookie).body)["columns"][0]["id"]
                    .asText()
            val cardResponse =
                post(
                    "/api/columns/$columnId/cards",
                    """{"title":"Карточка"}""",
                    cookie,
                )
            cardResponse.status shouldBe 201

            delete("/api/boards/$boardId", cookie).status shouldBe 204

            get("/api/boards/$boardId", cookie).status shouldBe 404

            // Re-creating a board with the same name works: the old one is really gone.
            val recreated = createBoard("Одноразовая")
            val snapshot = json.readTree(get("/api/boards/${recreated["id"].asText()}", cookie).body)
            snapshot["columns"][0]["cards"].size() shouldBe 0
        }
    }
}
