# Tasks: Шапка BRELLO AI

**Input**: Design documents from `/specs/013-brello-ai-header/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: обязательны. Конституция: падающий тест до боевого кода. Гонки PostgreSQL нет.

**Organization**: три истории. Этот список worktree не создаёт.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно параллельно (разные файлы, нет зависимости от незаконченного)
- **[Story]**: история из spec.md
- В каждой задаче есть путь к файлу

## Phase 1: Setup

**Purpose**: записать вид до кода

- [x] T001 Обновить `UI.md`: кнопка и заголовок панели «BRELLO AI»; открытая панель не двигает шапку; закрытая панель — заметный пульс свечения кнопки; размеры снега и «Выйти» без изменений.

---

## Phase 2: Foundational

**Purpose**: нет новой инфраструктуры. Browser Mode уже есть.

**Checkpoint**: можно писать красные тесты историй

---

## Phase 3: User Story 1 — Подписи BRELLO AI (Priority: P1) 🎯 MVP

**Goal**: Кнопка и заголовок панели — «BRELLO AI». «Это делает Брелло» без изменений.

**Independent Test**: `frontend/src/AssistantPanel.test.tsx` зелёный. Сценарий 1 в `specs/013-brello-ai-header/quickstart.md`.

### Tests for User Story 1

- [x] T002 [US1] Падающий тест в `frontend/src/AssistantPanel.test.tsx`: кнопка `BRELLO AI`, заголовок панели `BRELLO AI`, нет кнопки `Брелло` и заголовка `Помощник`.

### Implementation for User Story 1

- [x] T003 [US1] В `frontend/src/App.tsx` текст кнопки `BRELLO AI`. В `frontend/src/AssistantPanel.tsx` заголовок и `aria-label` `BRELLO AI`. Тест T002 зелёный.

**Checkpoint**: подписи на месте

---

## Phase 4: User Story 2 — Шапка не едет (Priority: P2)

**Goal**: Три кнопки шапки не смещаются при открытии панели.

**Independent Test**: сценарий 2 в `specs/013-brello-ai-header/quickstart.md` и проверки в `frontend/src/ui-polish.browser.test.ts`.

### Tests for User Story 2

- [x] T004 [US2] Падающий browser-тест в `frontend/src/ui-polish.browser.test.ts`: `top` и `right` у `.assistant-toggle`, `.snow-toggle` и `.logout-button` совпадают до и после открытия панели (список досок).

### Implementation for User Story 2

- [x] T005 [US2] В `frontend/src/styles.css` extra `padding-right` при `.has-assistant` только у контента под `.top-bar`, не у всей `.scene-app`. Тест T004 зелёный. Mutation check: padding снова на сцене — T004 красный.

**Checkpoint**: шапка стоит

---

## Phase 5: User Story 3 — Свечение зовёт открыть помощника (Priority: P3)

**Goal**: Закрытая панель — заметный пульс кнопки. Открытая или уменьшенное движение — пульса нет. Место кнопки не прыгает.

**Independent Test**: сценарий 3 в `specs/013-brello-ai-header/quickstart.md`.

### Tests for User Story 3

- [x] T006 [US3] Падающий тест в `frontend/src/AssistantPanel.test.tsx` или computed-style в `frontend/src/ui-polish.browser.test.ts`: у закрытой кнопки есть анимация; у `aria-pressed='true'` анимации нет.

### Implementation for User Story 3

- [x] T007 [US3] В `frontend/src/styles.css` `@keyframes` ~1.6s на `.assistant-toggle` без `aria-pressed='true'`: яркий `box-shadow` циан/маджента, вспышка рамки и текста, без `transform`. Нажатая кнопка и `prefers-reduced-motion` — без анимации. Тест T006 зелёный.

**Checkpoint**: пульс только у закрытой панели

---

## Phase 6: Polish

- [x] T008 Сверить `UI.md` с экраном и `specs/013-brello-ai-header/quickstart.md`.

## Dependencies

- T001 до историй по смыслу, не блокирует T002.
- US1 (T002–T003) до US2/US3: тесты ищут кнопку по имени `BRELLO AI`.
- US2 и US3 после US1, между собой параллельно по файлам, если не правят один `styles.css` одновременно — US3 после T005, один файл CSS.

## Implementation Strategy

MVP = User Story 1. Затем US2 (сдвиг), затем US3 (пульс).
