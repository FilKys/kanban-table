package com.brello.adapter.rest

import com.fasterxml.jackson.databind.ObjectMapper
import io.kotest.core.spec.Spec
import io.kotest.matchers.collections.shouldContain
import io.kotest.matchers.collections.shouldNotContain
import io.kotest.matchers.shouldBe

class AssistantDialogSpec : BrelloHttpSpec() {
    private val json = ObjectMapper()
    private lateinit var alfa: String
    private lateinit var beta: String

    override suspend fun beforeSpec(spec: Spec) {
        super.beforeSpec(spec)
        alfa = login("alfa", "alfa")
        beta = login("beta", "beta")
    }

    private fun createDialog(cookie: String = alfa): String {
        val response = post("/api/assistant/dialogs", "{}", cookie)
        response.status shouldBe 201
        return json.readTree(response.body)["id"].asText()
    }

    private fun listIds(
        archived: Boolean,
        cookie: String = alfa,
    ): List<String> {
        val response = get("/api/assistant/dialogs?archived=$archived", cookie)
        response.status shouldBe 200
        return json.readTree(response.body).map { it["id"].asText() }
    }

    private fun boardNames(cookie: String = alfa): List<String> {
        val response = get("/api/boards", cookie)
        response.status shouldBe 200
        return json.readTree(response.body).map { it["name"].asText() }
    }

    init {
        "POST /api/assistant/dialogs creates an own dialog visible in the list and by id" {
            val response = post("/api/assistant/dialogs", "{}", alfa)

            response.status shouldBe 201
            val id = json.readTree(response.body)["id"].asText()
            id.length shouldBe 36 // UUID string

            listIds(archived = false) shouldContain id

            val one = get("/api/assistant/dialogs/$id", alfa)
            one.status shouldBe 200
            val dialog = json.readTree(one.body)
            dialog["id"].asText() shouldBe id
            dialog["status"].asText() shouldBe "active"
            dialog["turn"].asText() shouldBe "idle"
        }

        "another user cannot read a dialog and does not see it in the list" {
            val id = createDialog(alfa)

            get("/api/assistant/dialogs/$id", beta).status shouldBe 404
            listIds(archived = false, cookie = beta) shouldNotContain id
            listIds(archived = true, cookie = beta) shouldNotContain id
        }

        "archive moves the dialog to the archive and restore brings it back, boards stay" {
            val id = createDialog()
            val boardResponse = post("/api/boards", """{"name":"Keep"}""", alfa)
            boardResponse.status shouldBe 201

            val archived = post("/api/assistant/dialogs/$id/archive", "{}", alfa)
            archived.status shouldBe 200
            json.readTree(archived.body)["status"].asText() shouldBe "archived"

            listIds(archived = false) shouldNotContain id
            listIds(archived = true) shouldContain id
            boardNames() shouldContain "Keep"

            val restored = post("/api/assistant/dialogs/$id/restore", "{}", alfa)
            restored.status shouldBe 200
            json.readTree(restored.body)["status"].asText() shouldBe "active"

            listIds(archived = false) shouldContain id
            listIds(archived = true) shouldNotContain id
            boardNames() shouldContain "Keep"
        }

        "POST messages with an empty text returns 400" {
            val id = createDialog()

            val response = post("/api/assistant/dialogs/$id/messages", """{"text":""}""", alfa)

            response.status shouldBe 400
        }

        "GET /api/assistant/dialogs without login returns 401" {
            get("/api/assistant/dialogs").status shouldBe 401
        }
    }
}
