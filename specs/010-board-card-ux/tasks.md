# Tasks: Шапка доски и удаление карточки с плиты

**Input**: Design documents from `/specs/010-board-card-ux/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: обязательны. Конституция: падающий тест до боевого кода. Геометрия и hover — Browser Mode. Поведение удаления — Testing Library. Этот список worktree не создаёт.

**Organization**: две истории. Каркас страницы уже есть.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно параллельно (разные файлы, нет зависимости от незаконченного)
- **[Story]**: история из spec.md
- В каждой задаче есть путь к файлу

## Phase 1: Setup

**Purpose**: стек страницы уже собран в `frontend/package.json`. Новых зависимостей нет.

Задач нет.

---

## Phase 2: Foundational

**Purpose**: схема, сервер, `Board.tsx` и `CardSheet.tsx` уже есть.

Задач нет.

**Checkpoint**: можно писать тесты историй

---

## Phase 3: User Story 1 — Название доски вровень с кнопкой (Priority: P1) 🎯 MVP

**Goal**: Название доски и «К списку досок» (и «Доступ» у автора) по центру высоты в `.board-head`.

**Independent Test**: `cd frontend && npm test` зелёный на `frontend/src/board-head.browser.test.ts`. На доске название не съехало относительно кнопки. Список досок: отступ заголовка «Доски» прежний.

### Tests for User Story 1

- [ ] T001 [US1] Написать падающий Vitest Browser Mode в `frontend/src/board-head.browser.test.ts`: открыть доску, сравнить вертикальные центры `.board-head .section-title` и кнопки «К списку досок» (и «Доступ» у автора) с малым допуском, как в `frontend/src/ui-polish.browser.test.ts`. Не парсить `frontend/src/styles.css`. Тест красный на текущей вёрстке.

### Implementation for User Story 1

- [ ] T002 [US1] В `frontend/src/styles.css` у `.board-head` поставить `align-items: center` и у `.board-head .section-title` `margin: 0`, чтобы `frontend/src/board-head.browser.test.ts` стал зелёным. Не менять глобальный `.section-title`, `.top-bar` и разметку шапки в `frontend/src/Board.tsx`. Mutation check: убрать правку — тест снова красный.

**Checkpoint**: шапка доски выровнена, список досок и верхняя шапка «Brello» прежние

---

## Phase 4: User Story 2 — Удалить карточку с открытой плиты (Priority: P2)

**Goal**: В колонке нет удаления. На плите «Удалить», hover краснеет, подтверждение на плите, затем существующий DELETE.

**Independent Test**: В колонке нет кнопки удаления. На плите «Удалить» краснеет при наведении. Первый клик не удаляет. Отмена оставляет карточку. Подтверждение снимает и закрывает плиту.

### Tests for User Story 2

- [ ] T003 [P] [US2] Написать падающий тест поведения в `frontend/src/CardSheet.delete.test.tsx` (happy-dom, моки `frontend/src/api.ts`): в колонке нет кнопки «Удалить карточку»; на плите есть «Удалить»; первый клик не шлёт DELETE; отмена не шлёт DELETE; подтверждение шлёт DELETE и закрывает плиту; отказ сервера оставляет плиту и карточку. Тест красный, пока крестик в `frontend/src/Board.tsx` и на плите нет удаления.

- [ ] T004 [P] [US2] Написать падающий Vitest Browser Mode hover в `frontend/src/card-delete-hover.browser.test.ts`: на плите у «Удалить» при `:hover` цвет рамки или текста красный, не циан тихой кнопки. Не парсить CSS как единственное доказательство.

### Implementation for User Story 2

- [ ] T005 [US2] Убрать кнопку удаления из `SortableCard` в `frontend/src/Board.tsx`. Передать в `frontend/src/CardSheet.tsx` колбэк удаления: первое «Удалить» показывает вопрос на плите; «Отмена» снимает вопрос; «Подтвердить» вызывает существующий `deleteCard`. `window.confirm` не использовать. Не менять удаление колонки и доски.

- [ ] T006 [US2] В `frontend/src/styles.css` оформить кнопку удаления на плите: покой как тихая, `:hover` краснеет (рамка и текст). Чтобы `frontend/src/card-delete-hover.browser.test.ts` стал зелёным. Не менять `:hover` всех `.quiet-button`.

- [ ] T007 [US2] В `UI.md` дописать: удаление карточки только с открытой плиты, с подтверждением на плите; в колонке крестика нет; наведение краснит кнопку удаления.

**Checkpoint**: удаление только с плиты, с согласием; колонка без крестика

---

## Phase 5: Polish

**Purpose**: сверить глазами со спекой

- [ ] T008 Пройти сценарии `specs/010-board-card-ux/quickstart.md`: шапка доски, список досок, удаление с плиты, отмена, подтверждение, удаление колонки без изменений

---

## Dependencies

- Phase 1 и Phase 2 пустые
- US1: T002 после красного T001
- US2: T005 и T006 после красных T003 и T004; T007 после T005
- T003 и T004 параллельны (разные файлы)
- T008 после T002, T005, T006, T007
- US2 может идти после зелёного US1 в той же ветке

## Parallel

- T003 и T004 параллельно
- T005 (разметка) и T006 (CSS hover) после тестов, разные файлы — можно параллельно после T003/T004

## Implementation strategy

MVP — User Story 1 (ровная шапка). User Story 2 — удаление с плиты в том же каталоге спеки, отдельным срезом после зелёного US1.
