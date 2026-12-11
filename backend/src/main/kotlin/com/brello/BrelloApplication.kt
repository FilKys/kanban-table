package com.brello

import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication

@SpringBootApplication
class BrelloApplication

fun main(args: Array<String>) {
    runApplication<BrelloApplication>(*args)
}
