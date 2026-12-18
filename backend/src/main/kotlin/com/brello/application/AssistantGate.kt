package com.brello.application

import java.util.UUID
import java.util.concurrent.Executor

/** Состояние хода диалога для страницы. */
enum class TurnState(
    val value: String,
) {
    IDLE("idle"),
    QUEUED("queued"),
    RUNNING("running"),
    UNAVAILABLE("unavailable"),
    REJECTED("rejected"),
}

/** Ход и место в очереди; [position] — с 1, только при [TurnState.QUEUED]. */
data class TurnView(
    val state: TurnState,
    val position: Int? = null,
)

/**
 * Список ожидания в памяти процесса: не больше [maxConcurrent] ходов одновременно,
 * не больше [queueLimit] ожидающих (бегущий в счёт не идёт). Один диалог — один ход.
 *
 * Два шага: [admit] занимает место, [start] отдаёт работу. Между ними вызывающий
 * успевает записать реплику человека; отказ [TurnState.REJECTED] места не занимает.
 */
class AssistantGate(
    maxConcurrent: Int,
    queueLimit: Int,
    private val executor: Executor,
) {
    private class Slot(
        val key: UUID,
    ) {
        var job: Runnable? = null
        var running = false
    }

    private val maxConcurrent = maxConcurrent.coerceAtLeast(1)
    private val queueLimit = queueLimit.coerceAtLeast(0)
    private val lock = Any()
    private val slots = HashMap<UUID, Slot>()
    private val waiting = ArrayDeque<Slot>()
    private var runningCount = 0

    fun admit(key: UUID): TurnView =
        synchronized(lock) {
            if (slots.containsKey(key)) return TurnView(TurnState.REJECTED)
            val slot = Slot(key)
            when {
                runningCount < maxConcurrent -> {
                    slot.running = true
                    runningCount++
                    slots[key] = slot
                    TurnView(TurnState.RUNNING)
                }
                waiting.size < queueLimit -> {
                    waiting.addLast(slot)
                    slots[key] = slot
                    TurnView(TurnState.QUEUED, waiting.size)
                }
                else -> TurnView(TurnState.REJECTED)
            }
        }

    /** Отдаёт работу занятому месту; она стартует, когда место станет бегущим. */
    fun start(
        key: UUID,
        job: Runnable,
    ) {
        synchronized(lock) {
            val slot = slots[key] ?: return
            slot.job = job
            if (slot.running) launch(slot)
        }
    }

    /** Отпускает место, до которого работа так и не дошла. */
    fun abandon(key: UUID) {
        synchronized(lock) {
            val slot = slots[key] ?: return
            if (slot.job != null) return
            if (slot.running) release(slot) else waiting.remove(slot).also { slots.remove(key) }
        }
    }

    fun state(key: UUID): TurnView =
        synchronized(lock) {
            val slot = slots[key] ?: return TurnView(TurnState.IDLE)
            if (slot.running) TurnView(TurnState.RUNNING) else TurnView(TurnState.QUEUED, waiting.indexOf(slot) + 1)
        }

    private fun launch(slot: Slot) {
        val job = slot.job ?: return
        executor.execute {
            try {
                job.run()
            } finally {
                synchronized(lock) { release(slot) }
            }
        }
    }

    // Вызывается под lock.
    private fun release(slot: Slot) {
        slots.remove(slot.key)
        runningCount--
        waiting.removeFirstOrNull()?.let { next ->
            next.running = true
            runningCount++
            launch(next)
        }
    }
}
