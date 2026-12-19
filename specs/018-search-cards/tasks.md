# Tasks: Поиск карточек

**Input**: Design documents from `/specs/018-search-cards/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: обязательны. Конституция: падающий тест до боевого кода. Гонки карточек не меняются, новые проверки диалогов идут на PostgreSQL.

**Organization**: одна история. Этот список worktree не создаёт.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно параллельно
- **[Story]**: история из spec.md
- В каждой задаче есть путь к файлу

## Phase 1: Setup

**Purpose**: новой таблицы нет. Страницу не трогать.

---

## Phase 2: Foundational

**Purpose**: обработчик ложится на существующий `BoardService`.

**Checkpoint**: можно писать красный тест истории

---

## Phase 3: User Story 1 — Карточка находится поиском и переезжает (Priority: P1) 🎯 MVP

**Goal**: `search_cards` находит карточку по названию или описанию. `read_board` и `create_board` карточек не содержат. Просьба перенести названную карточку заканчивается карточкой в названной колонке. Брелло не утверждает перенос, которого не было. Метка называется как на карточке.

**Independent Test**: шаги 1–5 в `specs/018-search-cards/quickstart.md`.

### Tests for User Story 1

- [x] T001 [P] [US1] Падающий тест в `backend/src/test/kotlin/com/brello/adapter/rest/AssistantTurnSpec.kt`: `search_cards` отдаёт карточку с `cardId`, `title`, `description`, `index`, `boardId`, `columnId`, `assigneeId` и `labels` (`id`, `name`, `color`); сценарий заглушки «перенеси» зовёт `search_cards`, затем `move_card` по этим id, и карточка стоит в названной колонке; просьба перенести карточку, которой нет, не меняет колонки; пустой запрос — пустой массив; карточка чужой доски не находится; JSON `read_board` и `create_board` без ключа карточек; промпт запрещает говорить об успехе без успешного инструмента и называет поиск карточек; повешенная метка видна в ответе поиска.

### Implementation for User Story 1

- [x] T002 [US1] В `backend/src/main/kotlin/com/brello/application/AssistantTools.kt` добавить `search_cards` по контракту `specs/018-search-cards/contracts/search-cards.md`. `read_board`, `create_board` и `move_card` не менять.
- [x] T003 [US1] В `backend/src/main/kotlin/com/brello/application/AssistantService.kt` дописать системный текст: карточки не приходят с чтением и созданием доски; искать их только `search_cards`; id не выдумывать; при нескольких совпадениях не выбирать самому; не говорить, что карточка перенесена, создана или изменена, пока инструмент не вернул успех; ошибку называть неудачей; метки из ответа поиска, цвета только `cyan`, `magenta`, `green`, `amber`. Тест T001 зелёный.

**Checkpoint**: карточка находится поиском и переезжает

---

## Phase 4: Polish

- [x] T004 Пройти `specs/018-search-cards/quickstart.md` и поправить только расхождение текста с `specs/018-search-cards/spec.md`.
