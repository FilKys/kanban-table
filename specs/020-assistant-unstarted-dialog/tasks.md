# Tasks: Неначатый диалог не сохраняется

**Input**: Design documents from `/specs/020-assistant-unstarted-dialog/`

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/, quickstart.md

**Tests**: обязательны. Конституция: падающий тест до боевого кода. Новый путь создания идёт на PostgreSQL.

**Organization**: две истории. Этот список worktree не создаёт.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно параллельно (разные файлы, нет зависимости от незаконченной задачи)
- **[Story]**: история из spec.md
- В каждой задаче есть путь к файлу

## Phase 1: Setup

**Purpose**: схема не меняется, зависимостей нет. `assistant_dialogs` и `assistant_entries` остаются как есть.

---

## Phase 2: Foundational

**Purpose**: пустой `POST /api/assistant/dialogs` без поля `text` уже создаёт диалог. Его не ломать и не фильтровать старые пустые строки.

**Checkpoint**: можно писать красные тесты истории 1

---

## Phase 3: User Story 1 — Диалог начинается с первого сообщения (Priority: P1) 🎯 MVP

**Goal**: «Новый диалог» открывает черновик без записи. Первая непустая реплика создаёт диалог на доске нажатия. «Вернуться», закрытие панели и обновление страницы новую сессию не оставляют.

**Independent Test**: шаги 1–4 и 7 в `specs/020-assistant-unstarted-dialog/quickstart.md`.

### Tests for User Story 1

- [ ] T001 [P] [US1] Падающий тест в `frontend/src/AssistantPanel.test.tsx`: «Новый диалог» не вызывает `POST /api/assistant/dialogs`, показывает поле и «Вернуться», прячет список; «Вернуться», закрытие панели и повторное открытие не добавляют сессию; пробелы не уходят на сервер; на черновике нет «В архив»; первая фраза шлёт `POST /api/assistant/dialogs` с `text` и `boardId` доски нажатия, даже если до отправки открыта другая доска; после 201 реплика видна.
- [ ] T002 [P] [US1] Падающий тест в `backend/src/test/kotlin/com/brello/adapter/rest/AssistantTurnSpec.kt`: `POST /api/assistant/dialogs` с непустым `text` отвечает 201, в теле есть реплика человека, заголовок — начало этой реплики, `boardId` — доска запроса. Пустой или пробельный `text` — 400 «Текст сообщения не может быть пустым», новой строки нет. Пустой `POST` без `text` в `backend/src/test/kotlin/com/brello/adapter/rest/AssistantDialogSpec.kt` по-прежнему создаёт пустой диалог.

### Implementation for User Story 1

- [ ] T003 [US1] В `backend/src/main/kotlin/com/brello/application/AssistantPorts.kt` добавить метод старта: id задаёт вызывающий, вместе пишутся строка диалога, реплика `user` и заголовок, пока он пуст. Непустой текст обязателен, чтобы появилась строка. Реплика `user` не пишется без строки диалога, и строка не фиксируется без этой реплики.
- [ ] T004 [US1] В `backend/src/main/kotlin/com/brello/adapter/persistence/JdbcAssistantStore.kt` выполнить этот метод одной транзакцией. `board_id` — доска нажатия или NULL. Метод возвращается только после фиксации обеих записей.
- [ ] T005 [US1] В `backend/src/main/kotlin/com/brello/application/AssistantService.kt` и `backend/src/main/kotlin/com/brello/adapter/rest/AssistantController.kt` принять необязательный `text`. Нет поля — прежний пустой диалог. Пустой или пробельный `text` — 400, строки нет. Иначе допуск: человек автор или есть допуск, иначе 404 «Доска не найдена» и строки нет. Успех — 201 с уже записанной репликой. `gate.start` вызывать после возврата из транзакции хранилища. Тест T002 зелёный.
- [ ] T006 [P] [US1] В `frontend/src/AssistantPanel.tsx` «Новый диалог» держит черновик с доской нажатия и не зовёт сервер. «Вернуться», размонтирование и уход на список досок черновик забывают. Переход на другую доску черновик не закрывает и доску не меняет. Первая непустая отправка — `POST /api/assistant/dialogs`. На черновике нет «В архив» и «Вернуть». Шкала берёт предел уже загруженной сессии; нет сессии — чисел нет до успешного ответа. Тест T001 зелёный.

**Checkpoint**: брошенный черновик в списке не появляется, первая фраза начинает диалог на доске нажатия

---

## Phase 4: User Story 2 — Отказ не начинает диалог (Priority: P2)

**Goal**: Недоступная модель и полная очередь не оставляют сессию. Текст и черновик остаются, баннер тот же, что у начатого диалога.

**Independent Test**: шаги 5–6 в `specs/020-assistant-unstarted-dialog/quickstart.md`.

### Tests for User Story 2

- [ ] T007 [US2] Падающий тест в `backend/src/test/kotlin/com/brello/adapter/rest/AssistantTurnSpec.kt`: `POST` с непустым `text` при недоступной модели — 503 `{"message":"Модель недоступна"}`, строки нет, следующий ход место получает. При полной очереди — 429 `{"message":"Запрос отклонён"}`, строки нет.

### Implementation for User Story 2

- [ ] T008 [P] [US2] В `backend/src/main/kotlin/com/brello/application/AssistantService.kt` проверить модель до `admit`. Недоступная модель место не занимает и строку не пишет. `admit` с отказом тоже строку не пишет. В `backend/src/main/kotlin/com/brello/adapter/rest/AssistantController.kt` отдать 503 и 429 с текстами из контракта `specs/020-assistant-unstarted-dialog/contracts/assistant-unstarted-dialog.md`. Тест T007 зелёный.
- [ ] T009 [P] [US2] В `frontend/src/AssistantPanel.tsx` на 503 и 429 оставить черновик и текст и показать баннеры «Модель недоступна» и «Запрос отклонён». Успешная отправка после отказа начинает диалог.

**Checkpoint**: отказ на первом сообщении список не пополняет

---

## Phase 5: Polish

- [ ] T010 [P] Дописать в `UI.md`, что «Новый диалог» без отправленного сообщения сессию не оставляет и «В архив» на этом экране нет.
- [ ] T011 Пройти `specs/020-assistant-unstarted-dialog/quickstart.md` и поправить только расхождение текста с `specs/020-assistant-unstarted-dialog/spec.md`.

---

## Dependencies & Execution Order

### Phase Dependencies

- Setup и Foundational кода не добавляют.
- User Story 1 начинается с T001 и T002. Они красные до T003–T006.
- User Story 2 начинается после пути `POST` с `text` из User Story 1. Свой тест T007 красный до T008.

### User Story Dependencies

- **User Story 1 (P1)**: от других историй не зависит. Это MVP.
- **User Story 2 (P2)**: тот же `POST` с `text`, но отказ проверяется до записи. Без истории 1 экран черновика не из чего собрать.

### Within Each User Story

- Сначала падающий тест, потом код.
- Порт T003 до хранилища T004, хранилище до сервиса T005.
- T006 можно писать параллельно с T003–T005: файлы не пересекаются.
- T008 и T009 можно писать параллельно после красного T007.

### Parallel Opportunities

- T001 и T002 вместе.
- После них T006 параллельно с цепочкой T003 → T004 → T005.
- После T007 задачи T008 и T009 вместе.

---

## Parallel Example: User Story 1

```bash
# Красные тесты вместе:
Task: "T001 frontend/src/AssistantPanel.test.tsx"
Task: "T002 backend/src/test/kotlin/com/brello/adapter/rest/AssistantTurnSpec.kt"

# После красных тестов экран параллельно с сервером:
Task: "T006 frontend/src/AssistantPanel.tsx"
Task: "T003 backend/src/main/kotlin/com/brello/application/AssistantPorts.kt"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. T001 и T002 красные.
2. T003, T004, T005 и T006 зелёные.
3. Остановиться и пройти шаги 1–4 и 7 в `specs/020-assistant-unstarted-dialog/quickstart.md`.

### Incremental Delivery

1. История 1 убирает пустую сессию после «Новый диалог» и начинает диалог первой фразой.
2. История 2 не оставляет сессию, когда помощник первое сообщение не принял.
3. T010 и T011 сверяют вид страницы и quickstart со спекой.

---

## Notes

- Маркер P — разные файлы, нет ожидания незаконченной задачи.
- Пустой `POST` без `text` и уже лежащие пустые диалоги не менять: `specs/020-assistant-unstarted-dialog/assumptions.md`.
- Коммит этот список не делает.
