# Tasks: Скролл карточек внутри колонки

**Input**: Design documents from `/specs/007-column-inner-scroll/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: обязательны. Конституция требует падающий тест до правки страницы. Гонки PostgreSQL нет: порядок пишет уже существующий сценарий, правка только высоты и листа открытой доски.

**Organization**: две истории. Общая причина — страница доски растёт из-за прокручиваемой сцены, а колонки по высоте содержимого. Класс `scene-board` и цепочка в `frontend/src/styles.css` закрывают обе. Этот список worktree не создаёт.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно параллельно (разные файлы, нет зависимости от незаконченного)
- **[Story]**: история из spec.md
- В каждой задаче есть путь к файлу

## Phase 1: Setup

**Purpose**: стек страницы и Vitest уже есть после предыдущих срезов

Задач нет.

---

## Phase 2: Foundational

**Purpose**: доска, ряд `.columns-row` и список `.card-list` уже есть. Блокирующих предпосылок нет. Новых сущностей нет: колонки и карточки остаются как в `specs/001-brello-board/data-model.md`.

Задач нет.

**Checkpoint**: можно писать тест истории 1

---

## Phase 3: User Story 1 — Колонки до низа окна, карточки листаются внутри (Priority: P1) 🎯 MVP

**Goal**: На открытой доске страница вниз не листается. Каждая колонка, включая «Новая колонка», доходит до низа окна. Список карточек листается внутри колонки. Шапка колонки и ряд «Новая карточка» / «Добавить» остаются на виду. Отметка фокуса «Добавить» внутри рамки.

**Independent Test**: `cd frontend && npm test` зелёный на `frontend/src/column-scroll.test.ts`. Вручную — сценарии 1–2 в `specs/007-column-inner-scroll/quickstart.md`.

### Tests for User Story 1

- [x] T001 [US1] Написать падающий Vitest в `frontend/src/column-scroll.test.ts` по образцу `frontend/src/inline-form.test.ts`: в `frontend/src/styles.css` у `.scene-board` есть `height: 100dvh`, `max-height: 100dvh`, `min-height: 0`, `overflow: clip`, `display: flex`, `flex-direction: column` и `padding-bottom: 24px`; у `.scene-board .board-view` есть `flex: 1 1 auto`, `min-height: 0`, `display: flex`, `flex-direction: column`; у `.scene-board .columns-row` есть `flex: 1 1 auto`, `min-height: 0`, `align-items: stretch`, `overflow-y: hidden`; у `.scene-board .column` есть `display: flex`, `flex-direction: column`, `min-height: 0` и нет объявления `overflow`; у `.scene-board .card-list` есть `flex: 1 1 auto`, `min-height: 0`, `overflow-y: auto`; в `frontend/src/App.tsx` класс `scene-board` добавляется только при `view.kind === 'board'`. На текущих файлах тест красный.

### Implementation for User Story 1

- [x] T002 [P] [US1] В `frontend/src/App.tsx` добавлять класс `scene-board` на `<main>` только когда `view.kind === 'board'`. Вход и список досок класс не получают. `frontend/src/Board.tsx` не менять.
- [x] T003 [P] [US1] В `frontend/src/styles.css` после `.scene-app` добавить правила `.scene-board` из `specs/007-column-inner-scroll/research.md`: сцена `height: 100dvh` и `overflow: clip`, ряд тянется (`align-items: stretch`), лист только у `.card-list` (`overflow-y: auto`). На `.column` не ставить `overflow: hidden`. Правило «Страница доски вниз не листается» и «Колонка доходит до низа окна» из `specs/007-column-inner-scroll/data-model.md` закрывает этот файл. Тест T001 зелёный.

**Checkpoint**: тест зелёный; короткая колонка доходит до низа окна, длинная листается внутри, страница стоит

---

## Phase 4: User Story 2 — Ряд колонок по-прежнему листается вбок (Priority: P2)

**Goal**: Ряд колонок листается вбок, когда они шире окна, в том числе уже 960px. Второй вёрстки нет. Перенос не сдвигает страницу. Вход и список досок не запираются.

**Independent Test**: Сценарии 3–5 в `specs/007-column-inner-scroll/quickstart.md`. У `.columns-row` остаётся `overflow-x: auto`.

### Tests for User Story 2

- [x] T004 [US2] В `frontend/src/column-scroll.test.ts` дописать проверку: у `.columns-row` в `frontend/src/styles.css` объявлено `overflow-x: auto`, а тело `.scene-board .columns-row` не содержит `overflow-x`. В `frontend/src/styles.css` не добавлять вторую вёрстку и не перекрывать горизонтальный лист ряда. Общий `.scene` не менять, чтобы вход и список досок не запирались.

**Checkpoint**: ряд листается вбок, страница вниз не уезжает, список досок по-прежнему может листать страницу

---

## Phase 5: Polish

**Purpose**: сверить глазами со спекой

- [ ] T005 Пройти сценарии `specs/007-column-inner-scroll/quickstart.md`: короткая колонка до низа, длинная листается внутри, ряд вбок, узкое окно, перенос, возврат к списку досок

---

## Dependencies

- T001 до правок `frontend/src/App.tsx` и `frontend/src/styles.css`
- T002 и T003 после красного T001, параллельно друг другу (разные файлы)
- T004 после T003
- T005 после T002–T004

## Parallel

- T002 ∥ T003 после красного T001

## Implementation strategy

MVP — User Story 1 (T001–T003). После T003 страница доски не листается вниз, колонки доходят до низа, карточки листаются внутри. T004 держит боковой лист ряда и не запирает вход со списком. T005 — ручная сверка.
