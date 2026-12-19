package com.brello.adapter.assistant

import org.springframework.boot.context.properties.ConfigurationProperties

/** Настройки локальной модели; [baseUrl] уже заканчивается на /v1. */
@ConfigurationProperties(prefix = "brello.ai")
data class BrelloAiProperties(
    val baseUrl: String = "http://localhost:1234/v1",
    val model: String = "qwen3.6-35b-a3b",
    val maxConcurrent: Int = 1,
    val queueLimit: Int = 8,
    val contextTokens: Int = 16384,
    /** TTL кэша окна загруженной модели в секундах; 0 или меньше — кэша нет. */
    val contextCacheSeconds: Long = 30,
)
