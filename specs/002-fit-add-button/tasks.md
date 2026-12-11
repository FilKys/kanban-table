# Tasks: Кнопка «Добавить» внутри колонки

**Input**: Design documents from `/specs/002-fit-add-button/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: обязательны. Конституция требует падающий тест до правки `frontend/src/styles.css`. Гонки PostgreSQL нет: порядок карточек не меняется.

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

## Phase 3: User Story 1 — Добавить карточку, не вылезая из колонки (Priority: P1) 🎯 MVP

**Goal**: Поле «Новая карточка» и кнопка «Добавить» стоят в один ряд внутри рамки колонки. Подпись кнопки читается целиком.

**Independent Test**: `cd frontend && npm test` зелёный на `frontend/src/inline-form.test.ts`. На доске рамка кнопки не пересекает рамку колонки, непустое название создаёт карточку.

### Tests for User Story 1

- [x] T001 [US1] Написать падающий Vitest в `frontend/src/inline-form.test.ts`: прочитать текст `frontend/src/styles.css` и проверить, что в правиле `.inline-form` есть `min-width: 0`, у поля внутри `.inline-form` есть `min-width: 0` и `flex: 1 1 0`, у `.inline-form .quiet-button` есть `flex: 0 0 auto`. Тест обязан быть красным на текущем `frontend/src/styles.css`. Новых npm-зависимостей не добавлять.

### Implementation for User Story 1

- [x] T002 [US1] В `frontend/src/styles.css` добавить эти три объявления только для `.inline-form`, чтобы `frontend/src/inline-form.test.ts` стал зелёным. Поле «Новая карточка» в один ряд с кнопкой, занимает оставшуюся ширину, не заезжает на кнопку. Кнопка «Добавить» целиком внутри рамки колонки, подпись в одну строку, не обрезается. Не менять padding, letter-spacing и капс у `.quiet-button`, ширину `.column` (`300px`, минимум `260px`) и не ставить колонке `overflow: hidden`. Не менять `.new-column`, `.column-head` и обработчик в `frontend/src/Board.tsx`: непустое название создаёт карточку в этой колонке и очищает поле, пустое название карточку не создаёт.

**Checkpoint**: тест зелёный, ряд внутри колонки, создание карточки прежнее

---

## Phase 4: Polish

**Purpose**: сверить видимый ряд со спекой

- [x] T003 Пройти сценарии `specs/002-fit-add-button/quickstart.md`: обычная колонка, узкое окно со скроллом ряда, добавление карточки, пустая отправка, фокус с клавиатуры, форма новой колонки и шапка без изменений

---

## Dependencies

- Phase 1 и Phase 2 пустые
- US1 сразу: T002 после красного T001
- T003 после T002

## Parallel

Параллельных задач нет: тест и правка стилей идут друг за другом, проверка глазами ждёт зелёный тест.

## Implementation strategy

MVP — User Story 1. После T002 ряд помещается в колонку, после T003 это видно на доске. Других историй нет.
