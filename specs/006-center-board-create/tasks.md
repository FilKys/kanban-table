# Tasks: Кнопка «Создать» по центру высоты

**Input**: Design documents from `/specs/006-center-board-create/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: обязательны. Конституция требует падающий тест до правки `frontend/src/styles.css`. Гонки PostgreSQL нет: порядок и доски не меняются.

**Organization**: одна история. Каркас страницы уже есть, новых зависимостей нет. Этот список worktree не создаёт.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно параллельно (разные файлы, нет зависимости от незаконченного)
- **[Story]**: история из spec.md
- В каждой задаче есть путь к файлу

## Phase 1: Setup

**Purpose**: стек страницы уже собран в `frontend/package.json` (React 19, Vite 6, Vitest 3). Новых зависимостей и каталогов нет.

Задач нет.

---

## Phase 2: Foundational

**Purpose**: схема, сервер и разметка формы уже есть. Блокирующих предпосылок нет.

Задач нет.

**Checkpoint**: можно писать тест истории

---

## Phase 3: User Story 1 — Создать доску без кривого ряда (Priority: P1) 🎯 MVP

**Goal**: Поле «Название доски» и кнопка «Создать» стоят в один ряд, кнопка по центру высоты поля.

**Independent Test**: `cd frontend && npm test` зелёный на `frontend/src/board-create.test.ts`. На списке досок кнопка не съехала вниз; непустое название создаёт доску.

### Tests for User Story 1

- [ ] T001 [US1] Написать падающий Vitest в `frontend/src/board-create.test.ts`: прочитать текст `frontend/src/styles.css` и проверить, что в правиле `.board-create` есть `align-items: center`, а у `.board-create .primary-button` есть `margin-top: 0`. Тест обязан быть красным на текущем `frontend/src/styles.css`. Новых npm-зависимостей не добавлять.

### Implementation for User Story 1

- [ ] T002 [US1] В `frontend/src/styles.css` добавить `align-items: center` в `.board-create` и правило `.board-create .primary-button { margin-top: 0; }`, чтобы `frontend/src/board-create.test.ts` стал зелёным. Не менять глобальный `.primary-button { margin-top: 12px }`, `.sheet-actions .primary-button` и разметку в `frontend/src/BoardList.tsx`: непустое название создаёт доску и очищает поле, пустое название доску не создаёт.

**Checkpoint**: тест зелёный, ряд выровнен по высоте, создание доски прежнее

---

## Phase 4: Polish

**Purpose**: сверить видимый ряд со спекой

- [ ] T003 Пройти сценарии `specs/006-center-board-create/quickstart.md`: список досок, создание с именем, пустая отправка, фокус с клавиатуры, вход и плита карточки без изменений

---

## Dependencies

- Phase 1 и Phase 2 пустые
- US1 сразу: T002 после красного T001
- T003 после T002

## Parallel

Параллельных задач нет: тест и правка стилей идут друг за другом, проверка глазами ждёт зелёный тест.

## Implementation strategy

MVP — User Story 1. После T002 ряд выровнен по высоте, после T003 это видно на списке досок. Других историй нет.
