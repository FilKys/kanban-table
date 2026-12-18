package com.brello.config

import com.brello.adapter.assistant.BrelloAiProperties
import com.brello.application.AssistantSettings
import org.springframework.boot.context.properties.EnableConfigurationProperties
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration

/** Настройки brello.ai.*: адаптеры читают свойства целиком, сценарию отдаётся только нужное ему. */
@Configuration
@EnableConfigurationProperties(BrelloAiProperties::class)
class AssistantConfig {
    @Bean
    fun assistantSettings(properties: BrelloAiProperties): AssistantSettings =
        AssistantSettings(
            contextTokens = properties.contextTokens,
            maxConcurrent = properties.maxConcurrent,
            queueLimit = properties.queueLimit,
        )
}
