package com.brello.application

import com.brello.adapter.rest.BrelloHttpSpec
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import io.kotest.core.spec.Spec
import io.kotest.matchers.collections.shouldContain
import io.kotest.matchers.collections.shouldContainExactlyInAnyOrder
import io.kotest.matchers.collections.shouldHaveSize
import io.kotest.matchers.collections.shouldNotContain
import io.kotest.matchers.shouldBe
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CountDownLatch

/**
 * Гонки (US3, T023): параллельные мутации на настоящем PostgreSQL.
 * Каждый тест посылает два действительно одновременных HTTP-вызова
 * (CountDownLatch отпускает оба потока разом), а не последовательные.
 */
class RaceSpec : BrelloHttpSpec() {
    private val json = ObjectMapper()
    private lateinit var cookie: String
    private lateinit var boardId: String
    private lateinit var firstColumnId: String
    private lateinit var secondColumnId: String
    private lateinit var thirdColumnId: String
    private lateinit var cardOneId: String
    private lateinit var cardTwoId: String
    private lateinit var cardThreeId: String

    override suspend fun beforeSpec(spec: Spec) {
        super.beforeSpec(spec)
        cookie = login("alfa", "alfa")

        val board = json.readTree(post("/api/boards", """{"name":"Гонки"}""", cookie).body)
        boardId = board["id"].asText()
        val columns = json.readTree(get("/api/boards/$boardId", cookie).body)["columns"]
        firstColumnId = columns[0]["id"].asText()
        secondColumnId = columns[1]["id"].asText()
        thirdColumnId = columns[2]["id"].asText()

        cardOneId = createCard(firstColumnId, "Карточка-один")
        cardTwoId = createCard(firstColumnId, "Карточка-два")
        cardThreeId = createCard(firstColumnId, "Карточка-три")
    }

    /** Запускает все блоки реально одновременно и ждёт все результаты. */
    private fun <T> parallel(vararg blocks: () -> T): List<T> {
        val start = CountDownLatch(1)
        val futures =
            blocks.map { block ->
                CompletableFuture.supplyAsync {
                    start.await()
                    block()
                }
            }
        start.countDown()
        return futures.map { it.join() }
    }

    private fun createCard(
        columnId: String,
        title: String,
    ): String {
        val response = post("/api/columns/$columnId/cards", """{"title":"$title"}""", cookie)
        response.status shouldBe 201
        return json.readTree(response.body)["id"].asText()
    }

    private fun moveCard(
        cardId: String,
        columnId: String,
        index: Int,
    ) = post("/api/cards/$cardId/move", """{"columnId":"$columnId","index":$index}""", cookie)

    /** Все id карточек по всей доске (для проверки «карточка одна, без дублей»). */
    private fun cardIds(snapshot: JsonNode): List<String> =
        snapshot["columns"].flatMap { column -> column["cards"].map { it["id"].asText() } }

    private fun orderedCardIdsOfColumn(
        snapshot: JsonNode,
        columnId: String,
    ): List<String> {
        val column = snapshot["columns"].first { it["id"].asText() == columnId }
        return column["cards"].map { it["id"].asText() }
    }

    private fun titlesOfColumn(
        snapshot: JsonNode,
        columnId: String,
    ): List<String> {
        val column = snapshot["columns"].first { it["id"].asText() == columnId }
        return column["cards"].map { it["title"].asText() }
    }

    init {
        "Два параллельных переноса одной карточки: обе отвечают, карточка одна, чтения совпадают" {
            // По US3 переносы идут в разные колонки (колонку 2 и колонку 3);
            // итоговая колонка не фиксируется — зависит от очереди лока.
            val answers =
                parallel(
                    { moveCard(cardOneId, secondColumnId, 0) },
                    { moveCard(cardOneId, thirdColumnId, 0) },
                )
            answers.forEach { it.status shouldBe 200 }

            // Карточка ровно одна на всей доске и лежит в одной из колонок назначения.
            val snapshot = json.readTree(get("/api/boards/$boardId", cookie).body)
            cardIds(snapshot).filter { it == cardOneId } shouldHaveSize 1
            cardIds(snapshot).count { it == cardOneId } shouldBe 1
            val destinationIds =
                listOf(secondColumnId, thirdColumnId).flatMap { columnId -> orderedCardIdsOfColumn(snapshot, columnId) }
            destinationIds shouldContain cardOneId

            // Следующее чтение доски у обоих вызывающих совпадает.
            val readA =
                parallel(
                    { get("/api/boards/$boardId", cookie).body },
                )
            val readB = get("/api/boards/$boardId", cookie).body
            readA.single() shouldBe readB
        }

        "Два параллельных переноса разных карточек одной колонки: обе на месте, без дублей, порядок совпадает" {
            val answers =
                parallel(
                    { moveCard(cardOneId, firstColumnId, 0) },
                    { moveCard(cardTwoId, firstColumnId, 1) },
                )
            answers.forEach { it.status shouldBe 200 }

            // Чтение после гонки у обоих вызывающих одинаковое (порядок совпадает).
            val snapshots =
                parallel(
                    { json.readTree(get("/api/boards/$boardId", cookie).body) },
                    { json.readTree(get("/api/boards/$boardId", cookie).body) },
                )
            val snapshot = snapshots[0]
            snapshots[1] shouldBe snapshot

            // Обе перенесённые карточки на месте: все три присутствуют ровно по разу.
            // Конкретный порядок не фиксируем — при сериализации через блокировку
            // доски он честно зависит от того, кто первым взял лок.
            val columnIds = orderedCardIdsOfColumn(snapshot, firstColumnId)
            columnIds.distinct() shouldHaveSize columnIds.size
            columnIds.sorted() shouldBe
                listOf(cardOneId, cardTwoId, cardThreeId).sorted()
            titlesOfColumn(snapshot, firstColumnId) shouldContainExactlyInAnyOrder
                listOf("Карточка-один", "Карточка-два", "Карточка-три")
        }

        "Правка описания одновременно с переносом той же карточки: сохраняется и то, и другое" {
            val newDescription = "Описание во время гонки"
            val answers =
                parallel(
                    { patch("/api/cards/$cardThreeId", """{"description":"$newDescription"}""", cookie) },
                    { moveCard(cardThreeId, secondColumnId, 0) },
                )
            answers.forEach { it.status shouldBe 200 }

            val snapshot = json.readTree(get("/api/boards/$boardId", cookie).body)
            val secondColumn = snapshot["columns"].first { it["id"].asText() == secondColumnId }
            val moved = secondColumn["cards"].single()
            moved["id"].asText() shouldBe cardThreeId
            moved["description"].asText() shouldBe newDescription

            // Карточка не задублировалась: в первой колонке её больше нет.
            orderedCardIdsOfColumn(snapshot, firstColumnId) shouldNotContain cardThreeId
            cardIds(snapshot).filter { it == cardThreeId } shouldHaveSize 1
        }

        "Чтение после гонки у двух вызывающих совпадает (ревизия и содержимое)" {
            // Гонка-триггер: перенос той же карточки двумя вызовами.
            val trigger =
                parallel(
                    { moveCard(cardOneId, secondColumnId, 0) },
                    { moveCard(cardOneId, secondColumnId, 0) },
                )
            trigger.forEach { it.status shouldBe 200 }

            // Два реально одновременных GET (latch в parallel), сравниваем ревизию и тело.
            val reads =
                parallel(
                    { get("/api/boards/$boardId", cookie) },
                    { get("/api/boards/$boardId", cookie) },
                )
            reads.forEach { it.status shouldBe 200 }

            val bodyA = json.readTree(reads[0].body)
            val bodyB = json.readTree(reads[1].body)
            bodyA["revision"].asInt() shouldBe bodyB["revision"].asInt()
            bodyA shouldBe bodyB
        }
    }
}
