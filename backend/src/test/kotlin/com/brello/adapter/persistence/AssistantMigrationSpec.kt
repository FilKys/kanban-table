package com.brello.adapter.persistence

import com.brello.adapter.rest.BrelloHttpSpec
import io.kotest.matchers.comparables.shouldBeGreaterThanOrEqualTo
import io.kotest.matchers.shouldBe
import java.sql.Connection
import java.sql.DriverManager

class AssistantMigrationSpec : BrelloHttpSpec() {
    private fun <T> withConnection(block: (Connection) -> T): T =
        DriverManager.getConnection(jdbcUrl(), jdbcUser(), jdbcPassword()).use(block)

    private fun count(sql: String): Int =
        withConnection { connection ->
            connection.createStatement().use { statement ->
                statement.executeQuery(sql).use { rows ->
                    rows.next()
                    rows.getInt(1)
                }
            }
        }

    private fun tableExists(name: String): Boolean =
        withConnection { connection ->
            connection.prepareStatement("SELECT to_regclass(?) IS NOT NULL").use { statement ->
                statement.setString(1, "public.$name")
                statement.executeQuery().use { rows ->
                    rows.next()
                    rows.getBoolean(1)
                }
            }
        }

    private fun usersByLogin(): Map<String, Pair<String, String>> =
        withConnection { connection ->
            connection.createStatement().use { statement ->
                statement.executeQuery("SELECT login, id::text, password_hash FROM users").use { rows ->
                    val result = mutableMapOf<String, Pair<String, String>>()
                    while (rows.next()) {
                        result[rows.getString(1)] = rows.getString(2) to rows.getString(3)
                    }
                    result
                }
            }
        }

    init {
        "migration keeps the seeded users with their ids and the alfa password hash" {
            val users = usersByLogin()

            users["alfa"] shouldBe
                (
                    "00000000-0000-0000-0000-000000000001" to
                        "\$2a\$10\$9lw28HD.cSMOyDKtm548y.bsp5aviuRhp86CyDzW5DjkCfuxGS/wa"
                )
            users["beta"]?.first shouldBe "00000000-0000-0000-0000-000000000002"
            count("SELECT COUNT(*) FROM users WHERE login IN ('alfa', 'beta')") shouldBe 2
        }

        "migration keeps the seeded boards" {
            count("SELECT COUNT(*) FROM boards") shouldBeGreaterThanOrEqualTo 1
        }

        "migration creates empty assistant_dialogs and assistant_entries tables" {
            tableExists("assistant_dialogs") shouldBe true
            tableExists("assistant_entries") shouldBe true

            count("SELECT COUNT(*) FROM assistant_dialogs") shouldBe 0
            count("SELECT COUNT(*) FROM assistant_entries") shouldBe 0
        }

        "login as alfa still works after the migration" {
            post("/api/session", """{"login":"alfa","password":"alfa"}""").status shouldBe 204
        }
    }
}
