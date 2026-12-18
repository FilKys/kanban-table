# Tasks: Диалог вместо списка сессий

**Input**: Design documents from `/specs/014-assistant-dialog-back/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: обязательны. Конституция: падающий тест до боевого кода. Гонки PostgreSQL нет.

**Organization**: две истории. Этот список worktree не создаёт.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно параллельно (разные файлы, нет зависимости от незаконченного)
- **[Story]**: история из spec.md
- В каждой задаче есть путь к файлу

## Phase 1: Setup

**Purpose**: записать вид до кода

- [x] T001 Дописать в `UI.md` правило: открытый диалог занимает панель целиком; список сессий снова открывается кнопкой «Вернуться» со стрелкой; на экране списка лента на строки не ложится, список листается до последней сессии.

---

## Phase 2: Foundational

**Purpose**: новой инфраструктуры нет. Панель и Vitest Browser Mode уже есть.

**Checkpoint**: можно писать красные тесты историй

---

## Phase 3: User Story 1 — Диалог занимает панель (Priority: P1) 🎯 MVP

**Goal**: Открытый диалог прячет список, вкладки и «Новый диалог». «Вернуться» возвращает список той же полки.

**Independent Test**: сценарий 1 и 2 в `specs/014-assistant-dialog-back/quickstart.md`. `frontend/src/AssistantPanel.test.tsx` зелёный.

### Tests for User Story 1

- [x] T002 [US1] Падающий тест в `frontend/src/AssistantPanel.test.tsx`: два рабочих диалога; после открытия одного второго названия нет, переписка первого видна, есть кнопка «Вернуться», нет вкладок и «Новый диалог»; «Вернуться» возвращает оба названия и прячет переписку; «Новый диалог» открывает пустой диалог; «В архив» возвращает к рабочему списку без этого диалога.

### Implementation for User Story 1

- [x] T003 [US1] В `frontend/src/AssistantPanel.tsx` пока диалог выбран, не рендерить список, вкладки и «Новый диалог»; в шапке тихая кнопка со стрелкой и доступным именем «Вернуться» снимает выбор; загрузка и отказ остаются на экране диалога. Заголовок панели не переименовывать. Тест T002 зелёный, прежние тесты `frontend/src/AssistantPanel.test.tsx` не краснеют.

**Checkpoint**: диалог и список не на одном экране

---

## Phase 4: User Story 2 — Список сессий на всю панель (Priority: P2)

**Goal**: На экране списка сессии листаются до последней внутри плиты. Короткой полосы 180px нет.

**Independent Test**: сценарий 3 в `specs/014-assistant-dialog-back/quickstart.md`.

### Tests for User Story 2

- [x] T004 [P] [US2] Падающий browser-тест в `frontend/src/assistant-panel.browser.test.ts`: несколько диалогов, ни один не открыт; низ списка у низа `.assistant-panel` (малый допуск); последняя сессия долистывается в вид. Не парсить `frontend/src/styles.css`.

### Implementation for User Story 2

- [x] T005 [US2] В `frontend/src/styles.css` у `.assistant-dialogs` убрать `max-height: 180px`, занять оставшуюся высоту плиты (`flex: 1 1 auto`, `min-height: 0`, `overflow-y: auto`). Тест T004 зелёный. Mutation check: вернуть `max-height: 180px` — T004 красный.

**Checkpoint**: список на всю плиту

---

## Phase 5: Polish

- [x] T006 Сверить `UI.md` с экраном и `specs/014-assistant-dialog-back/quickstart.md`.

## Dependencies

- T001 до историй по смыслу, не блокирует T002 и T004.
- US1: T002 до T003. US2: T004 до T005.
- US1 и US2 параллельны по файлам: `frontend/src/AssistantPanel.tsx` и `frontend/src/styles.css` не пересекаются. Геометрия US2 осмыслена и на текущем экране списка, без экрана диалога.

## Parallel Example: User Story 1 и 2

```bash
# Тесты разных историй, разные файлы:
Task: "T002 frontend/src/AssistantPanel.test.tsx"
Task: "T004 frontend/src/assistant-panel.browser.test.ts"
```

## Implementation Strategy

MVP = User Story 1. Затем US2 (высота списка). Сервер не открывать.
