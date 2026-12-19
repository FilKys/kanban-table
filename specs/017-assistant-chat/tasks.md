# Tasks: Панель помощника

**Input**: Design documents from `/specs/017-assistant-chat/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: обязательны. Конституция: падающий тест до боевого кода. Гонки карточек не меняются, новые проверки диалогов идут на PostgreSQL.

**Organization**: семь историй в порядке spec.md. Этот список worktree не создаёт.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно параллельно (разные файлы, нет зависимости от незаконченного)
- **[Story]**: история из spec.md
- В каждой задаче есть путь к файлу

## Phase 1: Setup

**Purpose**: записать вид панели до кода

- [x] T001 Дописать в `UI.md` абзац панели: снизу тот же зазор, что по бокам; поле растёт до шести строк и дальше листается внутри; Enter отправляет, Shift+Enter переводит строку; на списке досок свои сессии без поля «Поиск сессий»; подписи «Вы» и «Brello AI»; время последней реплики и точка непрочитанного ответа Брелло; фразы «Это делает Брелло» нет.

---

## Phase 2: Foundational

**Purpose**: новой таблицы нет. Колонка `last_read_at` входит в историю 6, не блокирует остальные.

**Checkpoint**: можно писать красные тесты историй

---

## Phase 3: User Story 1 — Карточка переезжает, метка вешается (Priority: P1) 🎯 MVP

**Goal**: `read_board` показывает карточку и её метки. Просьба перенести названную карточку заканчивается карточкой в названной колонке. Брелло не утверждает перенос, которого не было. Метка вешается и называется как на карточке.

**Independent Test**: шаг 5 в `specs/017-assistant-chat/quickstart.md`.

### Tests for User Story 1

- [x] T002 [P] [US1] Падающий тест в `backend/src/test/kotlin/com/brello/adapter/rest/AssistantTurnSpec.kt`: `read_board` отдаёт карточку с `id`, `title`, `description` и `labels` (`id`, `name`, `color`); сценарий заглушки «перенеси» зовёт `read_board`, затем `move_card` по этим id, и карточка стоит в названной колонке; просьба перенести карточку, которой нет, не меняет колонки; промпт в посылке запрещает говорить об успехе без успешного инструмента и называет метки; повешенная метка видна на карточке.

### Implementation for User Story 1

- [x] T003 [US1] В `backend/src/main/kotlin/com/brello/application/AssistantTools.kt` дописать `read_board` по контракту `specs/017-assistant-chat/contracts/assistant-chat.md`: у колонки карточки с названием, описанием и метками. `move_card` не менять.
- [x] T004 [US1] В `backend/src/main/kotlin/com/brello/application/AssistantService.kt` дописать системный текст: id брать из инструментов; не говорить, что карточка перенесена, создана или изменена, пока инструмент не вернул успех; ошибку называть неудачей; метки видны в `read_board`, цвета только `cyan`, `magenta`, `green`, `amber`. Тест T002 зелёный.

**Checkpoint**: карточка переезжает, метка на ней совпадает с ответом

---

## Phase 4: User Story 2 — Поле ввода растёт и не прижато (Priority: P1)

**Goal**: Поле не сидит на нижней кромке. Растёт до 160px, дальше прокрутка внутри. Enter отправляет, Shift+Enter не отправляет.

**Independent Test**: шаг 2 в `specs/017-assistant-chat/quickstart.md`.

### Tests for User Story 2

- [x] T005 [P] [US2] Падающий тест в `frontend/src/AssistantPanel.test.tsx`: поле — `textarea`; Enter отправляет непустой текст; Shift+Enter сообщение не отправляет; пробелы не уходят.
- [x] T006 [P] [US2] Падающий тест в `frontend/src/assistant-panel.browser.test.ts`: снизу у панели зазор 16px, как по бокам; у поля `max-height` 160px; текст выше поля листается внутри него, а не раздвигает панель.

### Implementation for User Story 2

- [x] T007 [US2] В `frontend/src/AssistantPanel.tsx` и `frontend/src/styles.css` заменить однострочный ввод на растущее поле с потолком 160px и прокруткой, нижний padding панели 16px, кнопка у нижнего края поля. Тесты T005 и T006 зелёные.

**Checkpoint**: длинная просьба видна целиком до шести строк и уходит по Enter

---

## Phase 5: User Story 3 — Сессии на списке досок, поиск просьбой (Priority: P1)

**Goal**: На списке досок свои сессии полки, без поля поиска. Просьба найти сессию называет свои совпадения с обеих полок и не называет чужие и недоступные.

**Independent Test**: шаги 1 и 9 в `specs/017-assistant-chat/quickstart.md`.

### Tests for User Story 3

- [x] T008 [P] [US3] Падающий тест в `backend/src/test/kotlin/com/brello/adapter/rest/AssistantTurnSpec.kt`: `search_dialogs` находит слово в заголовке и в записи `user` / `assistant` / `tool` на рабочей полке и в архиве, одну сессию один раз, не находит маркер, чужой диалог и доску без допуска; пустой запрос возвращает пустой массив; `snippet` не длиннее 80 знаков.
- [x] T009 [P] [US3] Падающий тест в `frontend/src/AssistantPanel.test.tsx`: без открытой доски нет поля «Поиск сессий»; список грузится `GET /api/assistant/dialogs?archived=` без `q`; архив не смешивает рабочие; «Новый диалог» не шлёт `boardId`.

### Implementation for User Story 3

- [x] T010 [US3] В `backend/src/main/kotlin/com/brello/application/AssistantTools.kt` и `backend/src/main/kotlin/com/brello/application/AssistantService.kt` добавить `search_dialogs` по контракту `specs/017-assistant-chat/contracts/assistant-chat.md` и строку промпта не называть сессии вне ответа инструмента. `GET ?q=` не удалять. Тест T008 зелёный.
- [x] T011 [US3] В `frontend/src/AssistantPanel.tsx` и `frontend/src/api.ts` убрать поле поиска и показывать свою полку на списке досок. Тест T009 зелёный. Прежние тесты `frontend/src/AssistantPanel.test.tsx` про «Перейти» заменить этим поведением, не оставлять красными.

**Checkpoint**: со списка досок сессии видны, найти можно только просьбой

---

## Phase 6: User Story 4 — Сессия со списка досок попадает на доску (Priority: P2)

**Goal**: Открытая сессия без доски при входе на доску не привязывается, лента закрывается, на списке досок сессия остаётся без доски. На доску сессия переезжает, когда Брелло по просьбе человека создаёт доску или впервые успешно читает либо меняет её. Уже привязанная к другой доске не переезжает.

**Independent Test**: шаги 3 и 4 в `specs/017-assistant-chat/quickstart.md`.

### Tests for User Story 4

- [x] T012 [P] [US4] Падающий тест в `backend/src/test/kotlin/com/brello/adapter/rest/AssistantTurnSpec.kt`: `POST /api/assistant/dialogs/{id}/board` при `board_id` NULL пишет эту доску; нет допуска — 404 «Доска не найдена» и привязка не меняется; уже эта доска — 200 без второй записи; уже другая доска — 400 и `board_id` не меняется; чужой диалог — 404.
- [x] T013 [P] [US4] Падающий тест в `frontend/src/AssistantPanel.test.tsx`: открытая сессия без доски при переходе на доску привязку не зовёт, закрывает переписку и не оказывается в списке сессий доски; открытая сессия другой доски метод не зовёт, переписка закрывается, виден список открытой доски.

### Implementation for User Story 4

- [x] T014 [US4] В `backend/src/main/kotlin/com/brello/adapter/rest/AssistantController.kt` и `backend/src/main/kotlin/com/brello/application/AssistantService.kt` провести привязку по таблице `specs/017-assistant-chat/data-model.md`. Тест T012 зелёный. `create_board` по-прежнему переносит сессию на новую доску.
- [x] T015 [US4] В `frontend/src/AssistantPanel.tsx` при переходе со списка досок на доску выполнить правило T013: привязку не звать. Тест T013 зелёный.

**Checkpoint**: сессия без доски остаётся на списке досок, чужая доска сессию не забирает. Просьба человека по-прежнему переносит сессию, когда Брелло создаёт доску или впервые успешно читает либо меняет её.

---

## Phase 7: User Story 5 — Видно, кто написал (Priority: P2)

**Goal**: Над репликой человека «Вы» и циан, над репликой Брелло «Brello AI» и маджента. Шаг инструмента и маркер без этих подписей.

**Independent Test**: шаг 6 в `specs/017-assistant-chat/quickstart.md`.

### Tests for User Story 5

- [x] T016 [P] [US5] Падающий тест в `frontend/src/AssistantPanel.test.tsx`: у реплики `user` подпись «Вы», у реплики `assistant` подпись «Brello AI», у `tool` и маркера «ранняя часть сжата» этих подписей нет.

### Implementation for User Story 5

- [x] T017 [US5] В `frontend/src/api.ts` добавить вид `assistant`. В `frontend/src/AssistantPanel.tsx` и `frontend/src/styles.css` подписи и цвета пузырей: человек — циан, Брелло — маджента. Тест T016 зелёный.

**Checkpoint**: в ленте видно, кто говорит

---

## Phase 8: User Story 6 — Время и непрочитанное (Priority: P2)

**Goal**: В списке время последней реплики человека или Брелло и точка, только если ответ Брелло новее последнего открытия. Открытие точку снимает.

**Independent Test**: шаг 7 в `specs/017-assistant-chat/quickstart.md`.

### Tests for User Story 6

- [x] T018 [P] [US6] Падающий тест в `backend/src/test/kotlin/com/brello/adapter/rest/AssistantTurnSpec.kt`: `last_read_at` остаётся NULL, пока диалог не открыт через `GET`; `lastMessageAt` — `created_at` самой новой записи `user` или `assistant`, иначе null; запись `tool` и `marker` время не двигает и `unread` не включает; `unread` истинен, когда есть запись `assistant` строго новее `last_read_at` или такая запись есть при NULL; `GET` одного диалога ставит прочтение и отдаёт `unread` false; список прочтение не ставит.
- [x] T019 [P] [US6] Падающий тест в `frontend/src/AssistantPanel.test.tsx`: сегодня показываются часы и минуты, не сегодня — день, короткое русское имя месяца и время; точка с именем «Новое сообщение» при `unread`; после открытия точки нет; своё сообщение без ответа Брелло точку не ставит.

### Implementation for User Story 6

- [x] T020 [US6] Добавить колонку `last_read_at timestamptz` NULL в `backend/src/main/resources/db/changelog/007-assistant-read.yaml` и включить её в `backend/src/main/resources/db/changelog/db.changelog-master.yaml`. Провести поле через `backend/src/main/kotlin/com/brello/domain/Assistant.kt`, `backend/src/main/kotlin/com/brello/adapter/persistence/JdbcAssistantStore.kt`, `backend/src/main/kotlin/com/brello/application/AssistantService.kt` и `backend/src/main/kotlin/com/brello/adapter/rest/AssistantResponses.kt` по контракту `specs/017-assistant-chat/contracts/assistant-chat.md`. Тест T018 зелёный. Таблицы `users` и досок не менять.
- [x] T021 [US6] В `frontend/src/api.ts` и `frontend/src/AssistantPanel.tsx` показать `lastMessageAt` и точку. Тест T019 зелёный.

**Checkpoint**: в списке видно, когда писали и где Брелло ответил без человека

---

## Phase 9: User Story 7 — Фразы над колонками нет (Priority: P2)

**Goal**: Над колонками нет «Это делает Брелло», пока Брелло меняет доску. Живое обновление доски остаётся.

**Independent Test**: шаг 8 в `specs/017-assistant-chat/quickstart.md`.

### Tests for User Story 7

- [x] T022 [P] [US7] Падающий тест в `frontend/src/AssistantPanel.test.tsx`: при сообщении сокета, что помощник меняет доску, текста «Это делает Брелло» нет. Изменение доски этот тест не отменяет.

### Implementation for User Story 7

- [x] T023 [US7] Убрать абзац и неиспользуемое состояние в `frontend/src/Board.tsx` и стиль `.assistant-notice` в `frontend/src/styles.css`. Событие сокета `assistant` не удалять. Тест T022 зелёный.

**Checkpoint**: фразы нет, доска по-прежнему обновляется живьём

---

## Phase 10: Polish

**Purpose**: сверить вид страницы с уже записанным поведением

- [x] T024 Сверить абзац панели в `UI.md` со шагами `specs/017-assistant-chat/quickstart.md`: поле, список без поиска, привязка, подписи, время, точка, отсутствие фразы.
- [x] T025 Пройти `specs/017-assistant-chat/quickstart.md` и поправить только расхождение текста с `specs/017-assistant-chat/spec.md`.

---

## Dependencies & Execution Order

### Phase Dependencies

- Setup не блокирует тесты.
- Foundational пустой: истории не ждут общую миграцию.
- Истории 1–3 независимы по проверке, но `AssistantTools.kt` и `AssistantService.kt` общие у историй 1 и 3, а `AssistantPanel.tsx` общий у историй 2–7. Боевой код этих файлов не писать параллельно.
- Polish после выбранных историй.

### User Story Dependencies

- User Story 1: после пустой основы. MVP.
- User Story 2: страница, от бэкенда не зависит.
- User Story 3: список на списке досок не зависит от переноса карточки. Инструмент поиска трогает те же файлы, что история 1, поэтому после неё, если её уже начали.
- User Story 4: привязка. Страница опирается на список истории 3, проверка метода — нет.
- User Story 5: только лента.
- User Story 6: колонка `last_read_at` живёт здесь. От историй 1–5 не зависит.
- User Story 7: только надпись на доске.

### Parallel Opportunities

- T005 и T006 вместе: разные тестовые файлы.
- T008 и T009 вместе: бэкенд и страница.
- T012 и T013 вместе.
- T016, T018, T019, T022 можно писать красными тестами, не трогая один и тот же боевой файл одновременно.

### Parallel Example: User Story 2

```bash
# Красные тесты поля вместе:
# frontend/src/AssistantPanel.test.tsx
# frontend/src/assistant-panel.browser.test.ts
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1.
2. Phase 3: падающий тест, затем `read_board` и промпт.
3. Остановиться и проверить шаг 5 в `specs/017-assistant-chat/quickstart.md`.

### Incremental Delivery

1. Карточка и метка.
2. Поле.
3. Список сессий и поиск просьбой.
4. Привязка при входе на доску.
5. Подписи, время и точка, снятие фразы.
6. Сверка `UI.md`.

---

## Notes

- Падающий тест истории зеленеет только задачей реализации той же истории.
- `GET /api/assistant/dialogs?q=` не удалять: панель его больше не вызывает, тест истории 015 остаётся.
- Событие сокета `assistant` не удалять.
