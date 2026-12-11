package com.brello.adapter.rest

import com.brello.application.ForbiddenException
import com.brello.application.NotFoundException
import com.brello.application.ValidationException
import org.springframework.dao.DataIntegrityViolationException
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.http.converter.HttpMessageNotReadableException
import org.springframework.web.ErrorResponseException
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.RestControllerAdvice
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException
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

    @ExceptionHandler(ValidationException::class)
    fun validation(e: ValidationException): ResponseEntity<ApiError> =
        ResponseEntity
            .status(HttpStatus.BAD_REQUEST)
            .body(ApiError(e.message))

    @ExceptionHandler(ForbiddenException::class)
    fun forbidden(e: ForbiddenException): ResponseEntity<ApiError> =
        ResponseEntity
            .status(HttpStatus.FORBIDDEN)
            .body(ApiError(e.message))

    @ExceptionHandler(NotFoundException::class)
    fun notFoundEntity(e: NotFoundException): ResponseEntity<ApiError> =
        ResponseEntity
            .status(HttpStatus.NOT_FOUND)
            .body(ApiError(e.message))

    @ExceptionHandler(MethodArgumentTypeMismatchException::class)
    fun badUuid(): ResponseEntity<ApiError> =
        ResponseEntity
            .status(HttpStatus.BAD_REQUEST)
            .body(ApiError("Некорректный идентификатор"))

    @ExceptionHandler(DataIntegrityViolationException::class)
    fun integrity(): ResponseEntity<ApiError> =
        ResponseEntity
            .status(HttpStatus.BAD_REQUEST)
            .body(ApiError("Нарушение целостности данных"))

    @ExceptionHandler(Exception::class)
    fun internal(e: Exception): ResponseEntity<ApiError> =
        ResponseEntity
            .status(HttpStatus.INTERNAL_SERVER_ERROR)
            .body(ApiError("Внутренняя ошибка"))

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
