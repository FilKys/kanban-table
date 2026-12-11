package com.brello.adapter.rest

import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain

class SessionSpec : BrelloHttpSpec() {
    init {
        "POST /api/session with valid credentials returns 204 and a session cookie" {
            val response = post("/api/session", """{"login":"alfa","password":"alfa"}""")

            response.status shouldBe 204
            response.setCookie shouldContain "HttpOnly"
            response.setCookie shouldContain "SameSite=Lax"
        }

        "POST /api/session with a wrong password returns 401" {
            val response = post("/api/session", """{"login":"alfa","password":"beta"}""")

            response.status shouldBe 401
        }

        "GET /api/boards without login returns 401" {
            val response = get("/api/boards")

            response.status shouldBe 401
        }
    }
}
