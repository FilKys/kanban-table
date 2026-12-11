# Tasks: Доска остаётся после добавления карточки

**Input**: Design documents from `/specs/003-fix-blank-after-card/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: Падающий тест страницы обязателен конституцией (сначала тест, потом правка). Серверные тесты не добавлять.

**Organization**: Сначала история автора (P1), затем второй человек (P2).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно параллельно (разные файлы, нет зависимости)
- **[Story]**: история из spec.md (`US1`, `US2`)

## Phase 1: Setup

**Purpose**: DOM-окружение для уже стоящего Vitest. Схему и сервер не трогать.

- [x] T001 Добавить devDependency `happy-dom` в `frontend/package.json`, чтобы тест страницы монтировал React

---

## Phase 2: Foundational

**Purpose**: Отдельной основы нет. Доска, колонки и создание карточки уже есть.

**Checkpoint**: После T001 можно писать тест страницы.

---

## Phase 3: User Story 1 - Автор не теряет доску (Priority: P1) MVP

**Goal**: После добавления карточки автор видит ту же доску и новую карточку в конце колонки. Отказ оставляет прежнюю доску.

**Independent Test**: Открыть доску, добавить карточку с названием 1–200 символов. На экране название доски, все колонки, прежние карточки и новая. Пустое название и название длиннее 200 символов карточку не создают, доска остаётся, отказ виден.

### Tests for User Story 1

- [x] T002 [US1] Написать падающий тест в `frontend/src/Board.createCard.test.tsx` (окружение `happy-dom`, моки `frontend/src/api.ts` и `frontend/src/live.ts`). Успешный `POST /api/columns/{columnId}/cards` возвращает карточку без `columns`: title 1–200 символов, description `""`, assigneeId пустой, labelIds пустой, position в конце колонки. Следующее `GET /api/boards/{boardId}` без query возвращает доску с этой карточкой. После подтверждения на экране остаются название доски и новая карточка. Ответ `400` на title длиннее 200 символов не подменяет доску и показывает текст отказа. На текущем `createCard` тест красный.

### Implementation for User Story 1

- [x] T003 [US1] В `frontend/src/Board.tsx` не класть тело `201` в состояние доски. После успешного `POST` прочитать `GET /api/boards/{boardId}` без query и отдать снимок в `applyBoard`. При отказе или обрыве оставить прежнюю доску и показать `actionError`. Поле ввода очистить только после успеха.

**Checkpoint**: Автор добавляет карточку и вторую следом, экран не пустой.

---

## Phase 4: User Story 2 - Второй человек видит новую карточку (Priority: P2)

**Goal**: Снимок живого канала по-прежнему подменяет доску целиком. Экран второго человека не пропадает.

**Independent Test**: Двое держат одну доску. Первый добавляет карточку. Второй видит её без перезагрузки, его доска на экране. Отказ первого доску второго не меняет.

### Tests for User Story 2

- [x] T004 [US2] В `frontend/src/Board.createCard.test.tsx` добавить случай снимка: `onSnapshot` получает доску целиком с новой карточкой (title 1–200, description `""`, без исполнителя и меток, в конце колонки). На экране остаются название доски и эта карточка. Этот случай зелёный и до правки `createCard`.

### Implementation for User Story 2

- [x] T005 [US2] Не менять разбор снимка в `frontend/src/live.ts`: сообщение `snapshot` по-прежнему отдаёт доску целиком в `onSnapshot`, без отбрасывания карточек.

**Checkpoint**: US1 и US2 проходят независимо. Снимок не фильтрует карточки.

---

## Phase 5: Polish

**Purpose**: Сценарии quickstart.

- [x] T006 Пройти сценарии из `specs/003-fix-blank-after-card/quickstart.md` и `npm test` в `frontend/package.json`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: сразу
- **Foundational (Phase 2)**: задач нет, истории ждут только T001
- **User Story 1 (Phase 3)**: после T001. T002 красный до T003
- **User Story 2 (Phase 4)**: тест T004 можно писать после T001, он не ждёт T003. T005 не зависит от T003
- **Polish (Phase 5)**: после US1 и US2

### User Story Dependencies

- **User Story 1 (P1)**: после T001, от US2 не зависит
- **User Story 2 (P2)**: после T001. Живой снимок уже работает и проверяется отдельно от починки `createCard`

### Parallel Opportunities

- T004 и T002 правят один файл `frontend/src/Board.createCard.test.tsx`, параллельно их не запускать
- T005 (`frontend/src/live.ts`) не пересекается с T003 (`frontend/src/Board.tsx`) по правке поведения: T005 ничего не меняет

---

## Parallel Example: User Story 2

```bash
# После T001, не одновременно с T002 (тот же тест-файл):
Task: "T004 snapshot case in frontend/src/Board.createCard.test.tsx"
Task: "T005 leave snapshot parsing in frontend/src/live.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. T001 happy-dom
2. T002 падающий тест автора
3. T003 чтение доски после создания
4. Остановиться: автор видит доску и карточку

### Incremental Delivery

1. US1 — экран автора
2. US2 — снимок второго человека не сломан
3. T006 — два сеанса по quickstart

---

## Notes

- Тело `201` — карточка, не доска. Контракт `specs/001-brello-board/contracts/http.md` не менять.
- Title карточки: 1–200 символов. Description по умолчанию `""`. Исполнителя и меток нет. Позиция — конец колонки.
