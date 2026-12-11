# Implementation Plan: Допуск к доске

**Branch**: `008-board-access` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/008-board-access/spec.md`

**Note**: This template is filled in by the `/speckit-plan` command; its definition describes the execution workflow.

## Summary

У доски появляется автор (создатель). Список, чтение, правка и живой канал пропускают только автора и приглашённых. Автор приглашает существующих пользователей и забирает приглашение. Приглашённый правит как сейчас, управление допуском ему закрыто. Схема: `boards.author_id` и `board_access`. Страница: плита «Доступ» в шапке доски. Спека `001` не переписывается.

## Technical Context

**Language/Version**: Kotlin 2.1, Java 21, TypeScript 5.6

**Primary Dependencies**: Spring Boot 3.4 (Web, Security, WebSocket, JDBC), Liquibase, Kotest, Testcontainers, React 19, Vite 6, Vitest 3

**Storage**: PostgreSQL 16, том Docker `brello-data`. Новый changelog, старые changeset не переписывать.

**Testing**: Kotest и Testcontainers PostgreSQL на сервере; Vitest на плите «Доступ». Гонки порядка карточек уже есть и остаются зелёными.

**Target Platform**: Docker Compose, порт 8080

**Project Type**: web-application, один процесс

**Performance Goals**: двое на доске, как сейчас. Отзыв доступа закрывает живой вид отозванного без отдельного SLA сверх SC-003.

**Constraints**: JPA нет. Регистрации и ролей нет. Каталог меток общий. Коммит в `main` этим черновиком не делается. Constitution этим скилом не правится: принцип V пока не называет допуск, реализация всё равно один процесс и PostgreSQL.

**Scale/Scope**: 2 пользователя, 2 демо-доски, плита доступа на открытой доске

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Чистая архитектура: проверка допуска в сценарии `application`, JDBC в адаптере, HTTP и сокет снаружи. Проходит.
- Порядок только у сервера: блокировка строки доски не меняется. Проходит.
- Сначала падающий тест, гонки порядка на PostgreSQL не ослаблять. Проходит, если первая задача — красный тест допуска.
- Один процесс и PostgreSQL. Проходит.
- Принцип V: объём «доски, колонки, карточки, метки, фильтр, перенос, живые обновления» не называет автора и приглашение. Поведение нужно продукту; второй сервис и роли не добавляются. Зафиксировано в Complexity Tracking. Поправка конституции — не этот скил.

Повтор после модели и контрактов: те же ворота. Новый контракт HTTP и таблица приглашений не добавляют сервис.

## Project Structure

### Documentation (this feature)

```text
specs/008-board-access/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── access.md
└── tasks.md
```

### Source Code (repository root)

```text
backend/src/main/kotlin/com/brello/domain/
backend/src/main/kotlin/com/brello/application/
backend/src/main/kotlin/com/brello/adapter/persistence/
backend/src/main/kotlin/com/brello/adapter/rest/
backend/src/main/kotlin/com/brello/adapter/realtime/BoardSocket.kt
backend/src/main/resources/db/changelog/
backend/src/test/kotlin/com/brello/adapter/rest/
frontend/src/Board.tsx
frontend/src/api.ts
frontend/src/live.ts
frontend/src/styles.css
```

**Structure Decision**: тот же один процесс. Сценарий проверяет автора и приглашение перед чтением и записью доски. `createBoard` принимает текущего пользователя. Список фильтруется в хранилище. Сокет пускает `watch` только при доступе и снимает сессию при отзыве. Этот черновик ветку и worktree не создаёт.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| Принцип V не называет допуск | Автор и приглашение — запрошенное поведение; без них FR-006 из `001` оставляет все доски общим | Отложить фичу нельзя: пользователь подтвердил приглашение и отзыв. Роли и регистрация отвергнуты. Constitution правит отдельная просьба, не этот скил |
