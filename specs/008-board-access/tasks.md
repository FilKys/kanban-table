# Tasks: Допуск к доске

**Input**: Design documents from `/specs/008-board-access/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: обязательны. Конституция: падающий тест до боевого кода. Гонки порядка в `backend/src/test/kotlin/com/brello/application/RaceSpec.kt` не ослаблять.

**Organization**: фазы по историям спеки. Этот список worktree не создаёт.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно параллельно (разные файлы, нет зависимости от незаконченного)
- **[Story]**: история из spec.md
- В каждой задаче есть путь к файлу

## Phase 1: Setup

**Purpose**: стек и вход уже есть. Новых зависимостей нет.

Задач нет.

---

## Phase 2: Foundational

**Purpose**: схема автора и приглашений, без которой истории не проверить.

- [ ] T001 Changelog Liquibase: колонка `boards.author_id` обязательна, FK на пользователя; для уже существующих строк — Альфа `00000000-0000-0000-0000-000000000001`; таблица `board_access(board_id, user_id)` с уникальной парой; для уже существующих досок приглашение Беты `00000000-0000-0000-0000-000000000002` без дублей; старые changeset не переписывать. Файлы `backend/src/main/resources/db/changelog/db.changelog-master.yaml` и новый changelog рядом с `backend/src/main/resources/db/changelog/003-board.yaml`.

**Checkpoint**: схема поднимается на PostgreSQL

---

## Phase 3: User Story 1 — Автор пускает человека на свою доску (Priority: P1) 🎯 MVP

**Goal**: Новая доска видна только автору; после приглашения приглашённый видит и правит.

**Independent Test**: Альфа создаёт доску — у Беты её нет и `GET` даёт 404. Альфа приглашает — Бета видит список, открывает, правит карточку.

### Tests for User Story 1

- [ ] T002 [US1] Падающий Kotest на PostgreSQL в `backend/src/test/kotlin/com/brello/adapter/rest/BoardAccessSpec.kt`: Альфа создаёт доску, список Беты её не содержит, `GET /api/boards/{id}` у Беты — 404; после `POST /api/boards/{id}/access` Бета видит доску и `PATCH` карточки проходит; повторный invite — одна связь; `GET /api/users` отдаёт id и displayName.

### Implementation for User Story 1

- [ ] T003 [US1] В `backend/src/main/kotlin/com/brello/domain/Board.kt` и `backend/src/main/kotlin/com/brello/application/BoardService.kt` хранить `authorId`, создавать доску от текущего пользователя, фильтровать список, пускать чтение и правку содержимого только автору или приглашённому, иначе как неизвестная доска; приглашение существующего пользователя кроме автора.
- [ ] T004 [US1] JDBC и ответы: `backend/src/main/kotlin/com/brello/adapter/persistence/JdbcBoardStore.kt`, `backend/src/main/kotlin/com/brello/adapter/rest/BoardController.kt`, `backend/src/main/kotlin/com/brello/adapter/rest/BoardResponses.kt` — `authorId` в снимке, `GET /api/users`, `POST /api/boards/{id}/access` по `specs/008-board-access/contracts/access.md`.
- [ ] T005 [US1] `backend/src/main/kotlin/com/brello/adapter/realtime/BoardSocket.kt` принимает `watch` только при доступе.

**Checkpoint**: T002 зелёный, приглашённый правит, чужая доска — 404

---

## Phase 4: User Story 2 — Автор забирает доступ (Priority: P2)

**Goal**: Отзыв убирает доску из списка и с открытого экрана.

**Independent Test**: После `DELETE` доступа Бета не видит доску; открытый сокет срывается.

### Tests for User Story 2

- [ ] T006 [US2] Падающий Kotest в `backend/src/test/kotlin/com/brello/adapter/rest/BoardAccessSpec.kt`: после отзыва список Беты без доски, `GET` — 404; отзыв неприглашённого — 204; живой `watch` Беты после отзыва больше не получает снимки. Файл `backend/src/main/kotlin/com/brello/adapter/realtime/BoardSocket.kt` остаётся целью реализации.

### Implementation for User Story 2

- [ ] T007 [US2] `DELETE /api/boards/{id}/access/{userId}` в `backend/src/main/kotlin/com/brello/adapter/rest/BoardController.kt` и `backend/src/main/kotlin/com/brello/application/BoardService.kt`: снять приглашение, 204 если строки не было, 400 если `userId` автор; снять сокеты отозванного в `backend/src/main/kotlin/com/brello/adapter/realtime/BoardSocket.kt`.
- [ ] T008 [US2] В `frontend/src/live.ts` и `frontend/src/Board.tsx` закрытие допуска уводит к списку досок.

**Checkpoint**: отзыв закрывает список и открытый вид

---

## Phase 5: User Story 3 — Только автор управляет допуском (Priority: P3)

**Goal**: Плита «Доступ» только у автора; приглашённый получает 403; демо видны обеим учёткам.

**Independent Test**: Бета не видит «Доступ»; Альфа приглашает и забирает на плите; Альфа и Бета видят «Релиз» и «Черновики».

### Tests for User Story 3

- [ ] T009 [P] [US3] Падающий Kotest в `backend/src/test/kotlin/com/brello/adapter/rest/BoardAccessSpec.kt`: приглашённый на `POST`/`DELETE` access — 403; автор на снятие себя — 400; `GET /api/boards/{id}/access` только автору; демо «Релиз» и «Черновики» в списках Альфы и Беты.
- [ ] T010 [P] [US3] Падающий Vitest плиты в `frontend/src/Board.access.test.tsx`: у автора кнопка «Доступ», пустой список — «Никого не приглашено», «Пригласить» и «Забрать»; без `authorId` текущего пользователя кнопки нет.

### Implementation for User Story 3

- [ ] T011 [US3] `GET /api/boards/{id}/access` и 403 для приглашённого в `backend/src/main/kotlin/com/brello/adapter/rest/BoardController.kt` и `backend/src/main/kotlin/com/brello/adapter/rest/ApiErrorAdvice.kt`.
- [ ] T012 [US3] Плита в `frontend/src/Board.tsx`, запросы в `frontend/src/api.ts`, стили по `UI.md` в `frontend/src/styles.css`: шапка `board-head`, тихая кнопка «Доступ», плита поверх доски.
- [ ] T013 [US3] Абзац про плиту «Доступ» в `UI.md`.

**Checkpoint**: только автор видит плиту, демо общие

---

## Phase 6: Polish

**Purpose**: сверить сценарии и не сломать гонки

- [ ] T014 Пройти `specs/008-board-access/quickstart.md` и оставить зелёными `backend/src/test/kotlin/com/brello/application/RaceSpec.kt` и `backend/src/test/kotlin/com/brello/adapter/rest/BoardSpec.kt`

---

## Dependencies

- T001 до историй
- US1: T002 красный, затем T003–T005
- US2 после US1: T006, затем T007–T008
- US3 после US1: T009 и T010 параллельно, затем T011–T013
- T014 после историй

## Parallel

- T009 и T010 после US1
- Остальное по файлам очереди: `BoardService.kt`, `BoardController.kt`, `Board.tsx`

## Implementation strategy

MVP — User Story 1: приватная новая доска и приглашение с правкой. US2 — отзыв. US3 — плита и демо.
