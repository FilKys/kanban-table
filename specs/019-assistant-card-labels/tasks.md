# Tasks: Метки по смыслу просьбы

**Input**: Design documents from `/specs/019-assistant-card-labels/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: обязательны. Конституция: падающий тест до боевого кода. Новые проверки диалогов на PostgreSQL.

**Organization**: две истории. Этот список worktree не создаёт.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно параллельно
- **[Story]**: история из spec.md
- В каждой задаче есть путь к файлу

## Phase 1: Setup

**Purpose**: новой таблицы нет. Страницу не трогать.

---

## Phase 2: Foundational

**Purpose**: `create_card`, `list_labels` и `attach_label` уже есть.

**Checkpoint**: можно писать красный тест истории

---

## Phase 3: User Story 1 — Карточка получает метки по смыслу просьбы (Priority: P1) 🎯 MVP

**Goal**: После «заведи баг» и остальных имён каталога на карточке висят совпавшие метки, в том числе несколько и своё имя.

**Independent Test**: шаги 1–4 в `specs/019-assistant-card-labels/quickstart.md`.

### Tests for User Story 1

- [ ] T001 [US1] Падающий тест в `backend/src/test/kotlin/com/brello/adapter/rest/AssistantTurnSpec.kt`: заглушка «заведи баг» / документацию / срочно / улучшение вызывает `create_card`, затем `list_labels` и `attach_label`; на карточке совпавшая метка; «срочный баг» — две метки; своя метка каталога вешается; промпт требует смотреть каталог и вешать все совпавшие имена, не выдумывать id и не утверждать успех без успешного `attach_label`.

### Implementation for User Story 1

- [ ] T002 [US1] В `backend/src/main/kotlin/com/brello/application/AssistantService.kt` дописать системный текст: после создания или правки карточки смотреть весь каталог `list_labels` и вешать все совпавшие метки через `attach_label`; id не выдумывать. Тест T001 зелёный. `AssistantTools.kt` и REST создания карточки не менять.

**Checkpoint**: метки по смыслу просьбы висят на новой карточке

---

## Phase 4: User Story 2 — Лишних меток нет (Priority: P2)

**Goal**: Без имени из каталога карточка без меток. Похожее слово метку не заводит. Явное «повесь» работает.

**Independent Test**: шаги 5–7 в `specs/019-assistant-card-labels/quickstart.md`.

### Tests for User Story 2

- [ ] T003 [US2] Дописать падающие случаи в `backend/src/test/kotlin/com/brello/adapter/rest/AssistantTurnSpec.kt`: «создай карточку починить кнопку» — меток нет; слова нет в каталоге — `create_label` не зовут и новой метки нет; явная просьба повесить названную метку заканчивается этой меткой на карточке.

### Implementation for User Story 2

- [ ] T004 [US2] В `backend/src/main/kotlin/com/brello/application/AssistantService.kt` дописать: не заводить метку из-за похожего слова; без совпадения с каталогом метку не вешать. Тест T003 зелёный.

**Checkpoint**: ложных меток нет

---

## Phase 5: Polish

- [ ] T005 Пройти `specs/019-assistant-card-labels/quickstart.md` и поправить только расхождение текста с `specs/019-assistant-card-labels/spec.md`.
