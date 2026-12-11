package com.brello.adapter.rest

import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.http.converter.HttpMessageNotReadableException
import org.springframework.web.ErrorResponseException
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.RestControllerAdvice
import org.springframework.web.servlet.resource.NoResourceFoundException

data class ApiError(
    val message: String,
)

@RestControllerAdvice
class ApiErrorAdvice {
    @ExceptionHandler(HttpMessageNotReadableException::class)
    fun badRequest(): ResponseEntity<ApiError> =
        ResponseEntity
            .status(HttpStatus.BAD_REQUEST)
            .body(ApiError("Некорректное тело запроса"))

    @ExceptionHandler(NoResourceFoundException::class)
    fun notFound(): ResponseEntity<ApiError> =
        ResponseEntity
            .status(HttpStatus.NOT_FOUND)
            .body(ApiError("Ресурс не найден"))

    @ExceptionHandler(ErrorResponseException::class)
    fun errorResponse(e: ErrorResponseException): ResponseEntity<ApiError> =
        ResponseEntity
            .status(e.statusCode)
            .body(ApiError(e.body.title ?: "Ошибка"))
}
