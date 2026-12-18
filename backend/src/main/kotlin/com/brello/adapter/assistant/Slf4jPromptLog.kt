package com.brello.adapter.assistant

import com.brello.application.LogContext
import com.brello.application.PromptLog
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Component

/** Журнал посылок в SLF4J: логгер com.brello.assistant, INFO, тело целиком. */
@Component
class Slf4jPromptLog : PromptLog {
    private val log = LoggerFactory.getLogger(LOGGER_NAME)

    override fun record(
        context: LogContext,
        direction: String,
        body: String,
    ) {
        log.info(
            "dialog={} user={} turn={} direction={} body={}",
            context.dialogId,
            context.login,
            context.turnId,
            direction,
            body,
        )
    }

    override fun failure(
        context: LogContext,
        message: String,
        cause: Throwable,
    ) {
        log.warn("dialog={} user={} turn={} {}", context.dialogId, context.login, context.turnId, message, cause)
    }

    private companion object {
        const val LOGGER_NAME = "com.brello.assistant"
    }
}
