# Tasks: Сессии помощника по доскам

**Input**: Design documents from `/specs/015-assistant-board-sessions/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: обязательны. Конституция: падающий тест до боевого кода. Гонки доски не меняются.

**Organization**: две истории. Этот список worktree не создаёт.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно параллельно (разные файлы, нет зависимости от незаконченного)
- **[Story]**: история из spec.md
- В каждой задаче есть путь к файлу

## Phase 1: Setup

**Purpose**: записать вид панели до кода

- [x] T001 Дописать в `UI.md` абзац панели: на доске только сессии этой доски, без поиска; на списке досок поиск вместо общего списка, строка с «Перейти»; переход открывает сессию и её доску. Кнопку «Вернуться» не описывать.

---

## Phase 2: Foundational

**Purpose**: новой таблицы и миграции нет. `assistant_dialogs.board_id` уже есть.

**Checkpoint**: можно писать красные тесты историй

---

## Phase 3: User Story 1 — На доске только её сессии (Priority: P1) 🎯 MVP

**Goal**: На доске видны только её сессии. Новый диалог сразу привязан к ней. Чтение или правка другой доски сессию не уносит. Создание новой доски переносит сессию на неё, и переписка остаётся открытой.

**Independent Test**: шаги 1–4 в `specs/015-assistant-board-sessions/quickstart.md`.

### Tests for User Story 1

- [x] T002 [P] [US1] Падающий тест в `backend/src/test/kotlin/com/brello/adapter/rest/AssistantTurnSpec.kt`: создание с `boardId` при допуске пишет эту доску, без допуска — 404 «Доска не найдена»; список `boardId` не содержит сессию другой доски; чтение или правка другой существующей доски `board_id` не меняет; успешное создание новой доски переписывает `board_id` и отдаёт `openBoardId`; просьба добавить колонку без названия доски попадает на доску сессии.

### Implementation for User Story 1

- [x] T003 [US1] В `backend/src/main/kotlin/com/brello/application/AssistantPorts.kt` и `backend/src/main/kotlin/com/brello/adapter/persistence/JdbcAssistantStore.kt` создание принимает необязательную доску, список умеет фильтр по `board_id`. Поле схемы не добавлять.
- [x] T004 [US1] В `backend/src/main/kotlin/com/brello/application/AssistantService.kt` и `backend/src/main/kotlin/com/brello/adapter/rest/AssistantController.kt` провести привязку по таблице из `specs/015-assistant-board-sessions/data-model.md`: создание на доске, первый инструмент пока `board_id` NULL, `create_board` всегда переносит, чтение или правка другой существующей доски не меняет `board_id` и не ставит `openBoardId`. Тест T002 зелёный. Прежний `GET` без `boardId` и без `q` не менять.

- [x] T005 [P] [US1] Падающий тест в `frontend/src/AssistantPanel.test.tsx`: панели передана доска; список запрашивается с её `boardId`; «Новый диалог» шлёт этот `boardId`; поля поиска нет; сессия другой доски не рисуется.

- [x] T006 [US1] В `frontend/src/App.tsx` передать открытую доску или пусто. В `frontend/src/AssistantPanel.tsx` на доске грузить только её полку и создавать диалог с этой доской. Тест T005 зелёный. Прежние тесты `frontend/src/AssistantPanel.test.tsx` не краснеют.

**Checkpoint**: на доске свои сессии, модель знает доску без названия в тексте

---

## Phase 4: User Story 2 — Поиск вне доски и переход (Priority: P2)

**Goal**: На списке досок поиск по заголовку и тексту переписки. «Перейти» открывает сессию и её доску. Сессии досок без допуска в выдаче нет.

**Independent Test**: шаги 5–9 в `specs/015-assistant-board-sessions/quickstart.md`.

### Tests for User Story 2

- [x] T007 [P] [US2] Падающий тест в `backend/src/test/kotlin/com/brello/adapter/rest/AssistantTurnSpec.kt`: поиск находит заголовок и текст записи `user` / `assistant` / `tool`, не находит маркер и другую полку, не возвращает доску без допуска, пустой текст не возвращает диалоги, `q` вместе с `boardId` — 400. `snippet` не длиннее 80 знаков. Знаки `%` и `_` ищутся как сами знаки.

### Implementation for User Story 2

- [x] T008 [US2] В `backend/src/main/kotlin/com/brello/adapter/persistence/JdbcAssistantStore.kt`, `backend/src/main/kotlin/com/brello/application/AssistantService.kt`, `backend/src/main/kotlin/com/brello/adapter/rest/AssistantController.kt` и `backend/src/main/kotlin/com/brello/adapter/rest/AssistantResponses.kt` отдать поиск по контракту `specs/015-assistant-board-sessions/contracts/assistant-board-sessions.md`. Тест T007 зелёный.

- [x] T009 [P] [US2] Падающий тест в `frontend/src/AssistantPanel.test.tsx`: без доски пустое поле не показывает сессии; ввод ищет по открытой полке; «Перейти» с доской зовёт открытие доски и оставляет переписку; «Перейти» без доски доску не открывает; уход с доски прячет переписку.

- [x] T010 [US2] В `frontend/src/AssistantPanel.tsx` и `frontend/src/api.ts` режим поиска: подсказка вместо общего списка, строка с названием доски или «Без доски», куском и кнопкой «Перейти». Тест T009 зелёный.

**Checkpoint**: вне доски сессию можно найти и открыть вместе с доской

---

## Phase 5: Polish

- [x] T011 Сверить абзац панели в `UI.md` со шагами `specs/015-assistant-board-sessions/quickstart.md`.

## Dependencies

- T001 до сдачи вида, не блокирует T002 и T005.
- US1: T002 до T003 и T004. T005 до T006. T003 до T004.
- US2 после US1: те же `JdbcAssistantStore.kt`, `AssistantService.kt`, `AssistantController.kt`, `AssistantPanel.tsx`.
- US2: T007 до T008. T009 до T010.

## Parallel Example: User Story 1

T002 и T005 пишутся параллельно: тест сервера и тест страницы в разных файлах. T007 и T009 тоже параллельны, после того как US1 уже зелёная.

## Implementation Strategy

MVP — User Story 1: на открытой доске только её сессии, новый диалог привязан, колонка без названия доски попадает на неё. Поиск и «Перейти» — вторая поставка.
