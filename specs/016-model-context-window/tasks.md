# Tasks: Окно помощника с модели

**Input**: Design documents from `/specs/016-model-context-window/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: обязательны. Конституция: падающий тест до боевого кода.

**Organization**: две истории. Этот список worktree не создаёт.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно параллельно (разные файлы, нет зависимости от незаконченного)
- **[Story]**: история из spec.md
- В каждой задаче есть путь к файлу

## Phase 1: Setup

**Purpose**: новых библиотек нет. Запас `BRELLO_AI_CONTEXT_TOKENS` уже в yaml.

- [x] T001 Оставить `brello.ai.context-tokens` запасным в `backend/src/main/resources/application.yaml`. Не удалять ключ из `docker-compose.yml`.

---

## Phase 2: Foundational

**Purpose**: порт умеет сказать окно или null.

- [x] T002 Добавить `loadedContextTokens(): Int?` в `backend/src/main/kotlin/com/brello/application/AssistantPorts.kt` у `ModelClient`. Ноль и отрицательное не считать окном.

**Checkpoint**: можно писать красные тесты историй

---

## Phase 3: User Story 1 — Шкала совпадает с окном модели (Priority: P1) 🎯 MVP

**Goal**: Знаменатель шкалы — `loaded_context_length` загруженной модели. Иначе запас yaml. Не `max_context_length`.

**Independent Test**: шаги 1–3 и 5 в `specs/016-model-context-window/quickstart.md`.

### Tests for User Story 1

- [x] T003 [P] [US1] Падающий тест в `backend/src/test/kotlin/com/brello/adapter/assistant/HttpModelClientSpec.kt`: `GET /api/v0/models` отдаёт `loaded_context_length` выбранной loaded-модели; `max_context_length` не берётся; 404, пустой список, не loaded и неположительное число дают null.
- [x] T004 [P] [US1] Падающий тест в `backend/src/test/kotlin/com/brello/adapter/rest/AssistantTurnSpec.kt`: заглушка модели отдаёт 100000 — `GET` диалога содержит `contextTokens` 100000; заглушка null — 16384. Запрос окна в журнал `com.brello.assistant` не пишется.

### Implementation for User Story 1

- [x] T005 [US1] В `backend/src/main/kotlin/com/brello/adapter/assistant/HttpModelClient.kt` вызвать `GET {origin}/api/v0/models`, взять `loaded_context_length` у `id == brello.ai.model` и `state == loaded`, кэш 30 секунд. Тест T003 зелёный. `PromptLog` не звать.
- [x] T006 [US1] В `backend/src/main/kotlin/com/brello/application/AssistantService.kt` в `view` подставлять `loadedContextTokens()` иначе `settings.contextTokens`. Тест T004 зелёный. `frontend/src/AssistantPanel.tsx` не менять.

**Checkpoint**: шкала показывает окно модели

---

## Phase 4: User Story 2 — Сжатие от того же окна (Priority: P2)

**Goal**: Порог 80% от резолвнутого предела, не от yaml, когда модель ответила.

**Independent Test**: шаг 4 в `specs/016-model-context-window/quickstart.md`.

### Tests for User Story 2

- [x] T007 [US2] Падающий тест в `backend/src/test/kotlin/com/brello/adapter/rest/AssistantTurnSpec.kt`: окно модели 100000, `promptTokens` выше 80% от 16384 и ниже 80% от 100000 — маркера сжатия нет; на 80% от 100000 при хвосте из трёх ходов — маркер «ранняя часть сжата»; при null окна порог от 16384.

### Implementation for User Story 2

- [x] T008 [US2] В `backend/src/main/kotlin/com/brello/application/AssistantService.kt` в `checkWindow` считать `windowFull` от резолвнутого предела, как в `specs/016-model-context-window/data-model.md`. Тест T007 зелёный. Формулу в `backend/src/main/kotlin/com/brello/domain/Assistant.kt` не менять, менять только аргумент.

**Checkpoint**: сжатие не срабатывает на старом 16384, если модель больше

---

## Phase 5: Polish

- [x] T009 Сверить шаги `specs/016-model-context-window/quickstart.md` с смыслом `contextTokens` в `specs/016-model-context-window/contracts/assistant-context.md`.

## Dependencies

- T001 не блокирует T002.
- T002 до T005 и T006.
- US1: T003 до T005. T004 до T006. T005 и T006 после порта.
- US2 после US1: тот же `AssistantService.kt`. T007 до T008.

## Parallel Example: User Story 1

T003 и T004 пишутся параллельно: unit адаптера и HTTP-спек в разных файлах.

## Implementation Strategy

MVP — User Story 1: знаменатель шкалы с модели. Сжатие от того же числа — вторая поставка в том же срезе, тот же сервис.
