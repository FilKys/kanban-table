# Implementation Plan: Доска Brello

**Branch**: `001-brello-board` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/001-brello-board/spec.md`

## Summary

Общая канбан-доска для двух человек. Сервер один назначает порядок: запись в доску идёт под блокировкой строки доски, правка описания и перенос трогают разные столбцы. Живой канал и догон после обрыва отдают снимок доски. Страница собирается в тот же процесс и выглядит по `UI.md`.

## Technical Context

**Language/Version**: Kotlin 2.1, Java 21, TypeScript 5.6

**Primary Dependencies**: Spring Boot 3.4 (Web, Security, WebSocket, JDBC), Liquibase, springdoc-openapi, Jackson Kotlin, React 19, Vite 6, Vitest 3, `@dnd-kit`

**Storage**: PostgreSQL 16, том Docker `brello-data`

**Testing**: Kotest и Testcontainers PostgreSQL на сервере; Vitest на странице

**Target Platform**: Docker Compose, порт 8080

**Project Type**: web-application, один процесс

**Performance Goals**: два человека и десятки карточек; после восстановления связи доска совпадает с чтением не позднее 5 секунд (SC-006)

**Constraints**: JPA нет. Коммит в `main` запрещён. Пароли демо видны на входе, в базе только BCrypt. Сид выполняется один раз.

**Scale/Scope**: 2 пользователя, 2 демо-доски, 22 карточки, четыре экрана из `UI.md`

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Чистая архитектура: домен без Spring и JDBC, сценарии за портами, адаптеры снаружи. Проходит.
- Порядок только у сервера: блокировка строки доски, снимок с `revision`. Проходит.
- Сначала падающий тест, гонка на PostgreSQL. Задачи в `tasks.md` так и стоят. Проходит.
- Один процесс и PostgreSQL, без очереди и второго сервиса. Проходит.
- Стек из конституции, страница по `UI.md`. Проходит.

Повтор после модели и контрактов: те же ворота, нарушений нет.

## Project Structure

### Documentation (this feature)

```text
specs/001-brello-board/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── http.md
│   └── realtime.md
└── tasks.md
```

### Source Code (repository root)

```text
backend/src/main/kotlin/com/brello/
├── BrelloApplication.kt
├── domain/
├── application/
├── adapter/rest/
├── adapter/persistence/
├── adapter/realtime/
└── config/
backend/src/main/resources/
├── application.yaml
└── db/changelog/
backend/src/test/kotlin/com/brello/
frontend/src/
docker-compose.yml
Dockerfile
.github/workflows/ci.yml
```

**Structure Decision**: один Gradle-модуль `backend/` и страница `frontend/`. Сборка страницы копируется в статику процесса. Код пишет ZCode в `.worktrees/<срез>/`, pull request в `main`.

## Complexity Tracking

Нарушений конституции нет.
