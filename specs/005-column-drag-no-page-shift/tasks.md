# Tasks: Страница не уезжает при переносе колонки

**Input**: Design documents from `/specs/005-column-drag-no-page-shift/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: обязательны. Конституция требует падающий тест до правки страницы. Гонки PostgreSQL нет: порядок пишет уже существующий сценарий, правка только в автоскролле и CSS сцены.

**Organization**: две истории. Общая причина — автоскролл `.scene`; одна правка `canScroll` + `overflow-x: clip` закрывает обе. Этот список worktree не создаёт.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно параллельно (разные файлы, нет зависимости от незаконченного)
- **[Story]**: история из spec.md
- В каждой задаче есть путь к файлу

## Phase 1: Setup

**Purpose**: стек страницы и Vitest уже есть после предыдущих срезов

Задач нет.

---

## Phase 2: Foundational

**Purpose**: перенос колонок и карточек и ряд `.columns-row` уже есть. Блокирующих предпосылок нет.

Задач нет.

**Checkpoint**: можно писать тесты историй

---

## Phase 3: User Story 1 — Страница стоит на месте при переносе колонки к краю (Priority: P1) 🎯 MVP

**Goal**: Перенос колонки к краю окна не сдвигает шапку и фильтр. Ряд колонок может листаться вбок. Порядок после отпускания как раньше.

**Independent Test**: `cd frontend && npm test` зелёный на тестах сдвига. Вручную — сценарии 1–3 в `specs/005-column-drag-no-page-shift/quickstart.md`.

### Tests for User Story 1

- [ ] T001 [P] [US1] Написать падающий Vitest в `frontend/src/column-drag-scroll.test.ts`: у `.scene` в `frontend/src/styles.css` объявлено `overflow-x: clip`, нет `overflow-x: hidden` (образец — `frontend/src/inline-form.test.ts`). Тест обязан быть красным на текущем CSS.
- [ ] T002 [P] [US1] В том же `frontend/src/column-drag-scroll.test.ts` написать падающий unit на хелпер `canScroll`: true только для элемента с классом `columns-row`, false для `.scene` и прочих. Хелпера ещё нет или он не экспортирован — тест красный.

### Implementation for User Story 1

- [ ] T003 [P] [US1] В `frontend/src/styles.css` у `.scene` заменить `overflow-x: hidden` на `overflow-x: clip`. Не ставить `overflow: hidden` на `.column`. Тест T001 зелёный.
- [ ] T004 [US1] Вынести `canScroll` (true только при классе `columns-row`) и на `DndContext` в `frontend/src/Board.tsx` задать `autoScroll` с этим `canScroll`. Сервер и контракт переноса не менять. Тест T002 зелёный.

**Checkpoint**: оба теста зелёные; перенос колонки к краю не уводит страницу

---

## Phase 4: User Story 2 — Перенос карточки к краю не уводит страницу (Priority: P2)

**Goal**: Перенос карточки к краю окна тоже не сдвигает страницу. Отдельного второго `DndContext` нет.

**Independent Test**: Сценарий 4 в `specs/005-column-drag-no-page-shift/quickstart.md`. Unit T002 уже отвергает автоскролл `.scene` для любого переноса в том же контексте.

### Implementation for User Story 2

- [ ] T005 [US2] Убедиться в `frontend/src/Board.tsx`, что перенос карточек идёт через тот же `DndContext` с `autoScroll.canScroll`, без второго контекста и без обхода фильтра. При необходимости одна правка только в этом файле; сервер не трогать.

**Checkpoint**: карточка у края окна не уводит шапку и фильтр

---

## Phase 5: Polish

**Purpose**: сверить глазами со спекой

- [ ] T006 Пройти сценарии `specs/005-column-drag-no-page-shift/quickstart.md`: колонка к правому краю, отпускание, отмена, карточка к краю, узкое окно

---

## Dependencies

- T001 и T002 параллельно, до правок боевого кода
- T003 после красного T001; T004 после красного T002 (можно параллельно друг с другом после тестов)
- T005 после T004
- T006 после T003–T005

## Parallel

- T001 ∥ T002
- T003 ∥ T004 после красных тестов (разные файлы: `styles.css` и `Board.tsx`)

## Implementation strategy

MVP — User Story 1 (T001–T004). После T004 страница не уезжает при переносе колонки. T005 подтверждает то же для карточек. T006 — ручная сверка.
