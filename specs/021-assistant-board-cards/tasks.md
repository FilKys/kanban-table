# Tasks: Все задачи названной доски

**Input**: Design documents from `/specs/021-assistant-board-cards/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: обязательны. Конституция: падающий тест до боевого кода. Новые проверки диалогов на PostgreSQL.

**Organization**: две истории. Этот список worktree не создаёт. Срез пишется в `.worktrees/assistant-board-cards/`, ветка `feat/assistant-board-cards`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно параллельно
- **[Story]**: история из spec.md
- В каждой задаче есть путь к файлу

## Phase 1: Setup

**Purpose**: новой таблицы нет. Страницу не трогать.

---

## Phase 2: Foundational

**Purpose**: `search_cards`, `list_labels` и `attach_label` уже есть.

**Checkpoint**: можно писать красный тест истории

---

## Phase 3: User Story 1 — Перечень задач названной доски (Priority: P1) 🎯 MVP

**Goal**: Пустой query с boardId отдаёт все карточки доски. Без boardId пустой query — ноль. read_board без карточек.

**Independent Test**: шаги 1–3 в `specs/021-assistant-board-cards/quickstart.md`.

### Tests for User Story 1

- [x] T001 [US1] Падающий тест в `backend/src/test/kotlin/com/brello/adapter/rest/AssistantTurnSpec.kt`: на доске две карточки; заглушка после `search_cards` с пустым query и boardId этой доски видит обе; пустой query без boardId — 0 карточек; `read_board` по-прежнему без карточек; промпт требует инвентарь через пустой search с boardId и не утверждать, что карточек нет, пока перечень не пуст.

### Implementation for User Story 1

- [x] T002 [US1] В `backend/src/main/kotlin/com/brello/application/AssistantTools.kt` пустой query + boardId возвращает все карточки доски; без boardId пустой query — пустой массив. Описание SPECS. Тест T001 зелёный. `read_board` не менять.

**Checkpoint**: перечень названной доски доступен

---

## Phase 4: User Story 2 — Метки на уже лежащих карточках (Priority: P2)

**Goal**: Просьба проставить метки по названию или описанию вешает совпавшие метки каталога. Без совпадения новой метки нет.

**Independent Test**: шаги 4–5 в `specs/021-assistant-board-cards/quickstart.md`.

### Tests for User Story 2

- [x] T003 [US2] Дописать падающие случаи в `backend/src/test/kotlin/com/brello/adapter/rest/AssistantTurnSpec.kt`: просьба проставить метки задачам доски вызывает `list_labels` и `attach_label`; на карточке с багом — «Баг»; без совпадения — `create_label` не зовут; промпт требует сопоставлять текст карточки с каталогом, не выдумывать id и не утверждать полный успех, если ход оборвался.

### Implementation for User Story 2

- [x] T004 [US2] В `backend/src/main/kotlin/com/brello/application/AssistantService.kt` дописать системный текст про инвентарь и метки лежащих карточек. Тест T003 зелёный.

**Checkpoint**: метки на лежащих карточках

---

## Phase 5: Polish

- [x] T005 Пройти `specs/021-assistant-board-cards/quickstart.md` и поправить только расхождение текста с `specs/021-assistant-board-cards/spec.md`.
