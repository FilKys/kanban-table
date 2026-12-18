# Implementation Plan: Окно помощника с модели

**Branch**: `016-model-context-window` | **Date**: 2026-12-19 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/016-model-context-window/spec.md`

## Summary

Знаменатель шкалы и порог сжатия 80% берутся из `loaded_context_length` загруженной модели в LM Studio (`GET /api/v0/models`). Если запрос не удался — `BRELLO_AI_CONTEXT_TOKENS`. Фронтенд не меняется: он уже рисует `contextTokens` из тела диалога.

## Technical Context

**Language/Version**: Kotlin, Spring Boot, JDBC; TypeScript, React (панель без правок)

**Primary Dependencies**: уже есть `java.net.http.HttpClient` и Jackson в `HttpModelClient`. Новых библиотек нет.

**Storage**: PostgreSQL без новой миграции. `prompt_tokens` на диалоге без изменений. Предел окна не хранится.

**Testing**: Kotest на PostgreSQL через `AssistantTurnSpec` / заглушку `ModelClient`; unit на `HttpModelClient` с фиктивным HTTP, если его ещё нет.

**Target Platform**: тот же `docker compose`, LM Studio на машине разработчика

**Project Type**: одно веб-приложение

**Performance Goals**: запрос списка моделей короткий, кэш десятки секунд, не на каждый кадр опроса панели чаще TTL.

**Constraints**: домен без Spring и HTTP; журнал `com.brello.assistant` не пишет тела `GET` окна; не трогать 015.

**Scale/Scope**: одна локальная модель, один знаменатель на процесс после кэша.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Принцип I: сценарий читает окно через порт `ModelClient`, не через Spring в домене.
- Принцип II: позиции доски не трогаем.
- Принцип III: сначала падающий тест.
- Принцип IV: HTTP-тесты помощника на PostgreSQL, как сейчас.
- Принцип V и VI: тот же процесс, очередь и переменные окружения остаются. Добавляется чтение окна у той же локальной модели.
- Живой API-документ: поле `contextTokens` уже есть, меняется смысл.

После дизайна ворота те же: второго сервиса нет, миграции нет.

## Project Structure

### Documentation (this feature)

```text
specs/016-model-context-window/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── assistant-context.md
├── checklists/requirements.md
├── assumptions.md
└── tasks.md
```

### Source Code (repository root)

```text
backend/src/main/kotlin/com/brello/application/AssistantPorts.kt
backend/src/main/kotlin/com/brello/application/AssistantService.kt
backend/src/main/kotlin/com/brello/adapter/assistant/HttpModelClient.kt
backend/src/main/kotlin/com/brello/adapter/assistant/BrelloAiProperties.kt
backend/src/test/kotlin/com/brello/adapter/rest/AssistantTurnSpec.kt
backend/src/test/kotlin/com/brello/adapter/assistant/HttpModelClientSpec.kt
```

**Structure Decision**: один репозиторий. Страницу и `UI.md` не трогать.

## Design

### Окно

Порт `ModelClient.loadedContextTokens(): Int?`. `null` — неизвестно.

`HttpModelClient` делает `GET {origin}/api/v0/models`, где origin — `brello.ai.base-url` без хвоста `/v1`. В массиве `data` ищет запись с `id == brello.ai.model` и `state == loaded`, читает `loaded_context_length`. Не берёт `max_context_length`.

Кэш в адаптере, TTL 30 секунд. Промах, не-200, нет записи, не `loaded`, нет поля — `null`.

`AssistantService.view` и `checkWindow` вызывают резолв: значение порта, иначе `settings.contextTokens` из `BRELLO_AI_CONTEXT_TOKENS`.

`BRELLO_AI_CONTEXT_TOKENS` остаётся в yaml и compose как запас. Не переопределяет успешный ответ модели.

`GET` окна не передаётся в `PromptLog`.

### Контракт страницы

Поле `contextTokens` в `GET /api/assistant/dialogs/{id}` и в списке — резолвнутый предел. Форма JSON не меняется.

### Тесты

Заглушка модели в HTTP-спеке умеет отдавать длину контекста. Случаи: модель дала N ≠ 16384 — тело диалога с N; 80% запасного при большом N сжатие не запускает; 80% от N запускает; `null` — 16384.

## Complexity Tracking

Отдельной сложности нет: тот же адаптер модели, один дополнительный GET.
