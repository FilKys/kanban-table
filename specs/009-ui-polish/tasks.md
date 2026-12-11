# Tasks: Вид страницы как у short-form

**Input**: Design documents from `/specs/009-ui-polish/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: обязательны. Конституция: падающий тест до боевого кода. Гонки PostgreSQL нет.

**Organization**: четыре истории. Этот список worktree не создаёт.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно параллельно (разные файлы, нет зависимости от незаконченного)
- **[Story]**: история из spec.md
- В каждой задаче есть путь к файлу

## Phase 1: Setup

**Purpose**: записать вид до кода

- [x] T001 Обновить `UI.md`: сцена как у short-form; снег переносится; ряд колонок листается внутри окна с равными боковыми отступами; «Brello» по центру на списке и на доске; «Выйти» справа вровень по высоте.

---

## Phase 2: Foundational

**Purpose**: слой геометрических тестов

- [x] T002 Добавить Vitest Browser Mode (`@vitest/browser` и Playwright) в `frontend/package.json` и `frontend/vite.config.ts`, чтобы тесты геометрии шли в Chromium, не в jsdom.

**Checkpoint**: можно писать красные тесты историй

---

## Phase 3: User Story 1 — Тихая «Создать» без названия (Priority: P1) 🎯 MVP

**Goal**: Пустое или пробельное название — тихая «Создать». Непустое — обычная главная. Пустое подтверждение доску не создаёт.

**Independent Test**: `cd frontend && npm test` зелёный на `frontend/src/BoardList.create.test.tsx`. Сценарий 1 в `specs/009-ui-polish/quickstart.md`.

### Tests for User Story 1

- [x] T003 [US1] Написать падающий Vitest + Testing Library в `frontend/src/BoardList.create.test.tsx`: пустое поле и пробелы — «Создать» `disabled`; после ввода названия — доступна; во время запроса — `disabled`; пустой submit не вызывает создание.

### Implementation for User Story 1

- [x] T004 [US1] В `frontend/src/BoardList.tsx` сделать поле контролируемым и `disabled={creating || name.trim() === ''}`. Тест T003 зелёный.

**Checkpoint**: тихая «Создать» на пустом поле

---

## Phase 4: User Story 2 — Сцена как у short-form: фон и снег (Priority: P2)

**Goal**: Фон совпадает со short-form. Снег выкл по умолчанию, выключатель включает падение, уменьшенное движение без новых хлопьев.

**Independent Test**: `frontend/src/snow.test.tsx` и часть `frontend/src/ui-polish.browser.test.ts` про фон. Сценарий 2 в `specs/009-ui-polish/quickstart.md`.

### Tests for User Story 2

- [x] T005 [P] [US2] Написать падающий Vitest + Testing Library в `frontend/src/snow.test.tsx`: снег выкл; клик включает `aria-pressed` и слой; при `prefers-reduced-motion` хлопьев нет.
- [x] T006 [P] [US2] Написать падающую проверку фона в `frontend/src/ui-polish.browser.test.ts`: computed фон `.scene` содержит радиальное свечение мадженты и те же стопы, что `.stage` short-form.

### Implementation for User Story 2

- [x] T007 [P] [US2] Добавить `frontend/src/Snow.tsx` как в short-form: спавн хлопьев, снятие по концу анимации, без спавна при уменьшенном движении.
- [x] T008 [P] [US2] Перенести CSS снега в `frontend/src/styles.css` и заменить фон `.login-scene, .scene` и псевдоэлементы на значения `.stage` из short-form. `overflow: clip` сцены доски не менять на `hidden`.
- [x] T009 [US2] В `frontend/src/App.tsx` состояние снега, слой `Snow`, выключатель: на входе правый верх; на списке и доске в `.top-bar` слева от «Выйти». Тесты T005–T006 зелёные.

**Checkpoint**: фон и снег как у short-form

---

## Phase 5: User Story 3 — Ряд колонок листается в окне (Priority: P3)

**Goal**: Ряд листается вбок внутри окна. Отступ слева равен отступу справа. Страница вбок не едет.

**Independent Test**: сценарий 3 в `specs/009-ui-polish/quickstart.md` и проверки скролла в `frontend/src/ui-polish.browser.test.ts`.

### Tests for User Story 3

- [x] T010 [US3] Дописать падающий Browser Mode в `frontend/src/ui-polish.browser.test.ts`: узкий viewport, несколько колонок — `columns-row.scrollWidth > clientWidth`, `scene.scrollWidth === clientWidth`, padding слева равен padding справа.

### Implementation for User Story 3

- [x] T011 [US3] В `frontend/src/styles.css` у `.scene-board` `align-items: stretch`, у `.scene-board .board-view` `min-width: 0`, у `.scene-board .columns-row` равный `padding-inline` 32px. Класс `.columns-row` и `overflow-x: auto` не переименовывать. Тест T010 зелёный. Не ломать `frontend/src/column-scroll.test.ts`.

**Checkpoint**: последняя колонка достижима горизонтальным листом ряда

---

## Phase 6: User Story 4 — «Brello» по центру, «Выйти» справа (Priority: P4)

**Goal**: На списке и на доске «Brello» по центру окна. «Выйти» справа вровень по высоте, заголовок не уезжает влево.

**Independent Test**: сценарий 4 в `specs/009-ui-polish/quickstart.md` и проверки шапки в `frontend/src/ui-polish.browser.test.ts`.

### Tests for User Story 4

- [x] T012 [US4] Дописать падающий Browser Mode в `frontend/src/ui-polish.browser.test.ts`: на списке и на доске центр «Brello» совпадает с центром сцены; «Выйти» у правого края; вертикальные центры близки.

### Implementation for User Story 4

- [x] T013 [US4] В `frontend/src/styles.css` и при необходимости в `frontend/src/App.tsx` сделать `.top-bar` на всю ширину, `align-items: center`, трёхколоночную сетку: центр «Brello», справа снег и «Выйти». Тест T012 зелёный.

**Checkpoint**: шапка одинаковая на списке и на доске

---

## Phase 7: Polish

**Purpose**: сверка со спекой

- [ ] T014 Пройти сценарии `specs/009-ui-polish/quickstart.md`: тихая «Создать», фон и снег, лист ряда, центрированный «Brello» и «Выйти» справа. Mutation check по `.zcode/skills/ui-testing/SKILL.md`.

  > Статус: автотесты и mutation check пройдены; сценарии quickstart глазами (docker compose, сверка фона со short-form side-by-side) не гонялись — визуальную айдентику проверить человеку.

---

## Dependencies

- T001 до тестов историй
- T002 до T006, T010, T012
- T003 до T004
- T005–T006 до T007–T009
- T009 после T007 и T008
- T010 после T011 нельзя: T010 красный до T011
- T012 до T013
- T014 после T004, T009, T011, T013

## Parallel

- T005 ∥ T006
- T007 ∥ T008 после красных T005–T006

## Implementation strategy

MVP — User Story 1 (T001–T004). Затем сцена short-form, скролл ряда, шапка.
