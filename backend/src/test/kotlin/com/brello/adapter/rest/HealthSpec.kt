package com.brello.adapter.rest

import io.kotest.matchers.shouldBe

class HealthSpec : BrelloHttpSpec() {
    init {
        "GET /api/health returns 200 and status up without login" {
            val response = get("/api/health")

            response.status shouldBe 200
            response.body shouldBe """{"status":"up"}"""
        }
    }
}
