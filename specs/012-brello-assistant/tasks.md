# Tasks: Локальный помощник Брелло

**Input**: Design documents from `/specs/012-brello-assistant/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/assistant.md

## Format: `[ID] [P?] [Story] Description`

## Phase 1 — User Story 1

- [x] T001 [US1] Падающий тест миграции: на базе с пользователями и доской changelog 006 не меняет логины, id досок и пароли, таблицы помощника пустые. `backend/src/test/kotlin/com/brello/adapter/persistence/AssistantMigrationSpec.kt`
- [x] T002 [US1] `backend/src/main/resources/db/changelog/006-assistant.yaml` и include в `db.changelog-master.yaml`

## Phase 2 — User Story 4

- [x] T003 [US4] Падающий HTTP-тест: свои диалоги, чужой 404, архив и возврат не трогают доску. `backend/src/test/kotlin/com/brello/adapter/rest/AssistantDialogSpec.kt`
- [x] T004 [US4] JDBC-хранилище и `AssistantController` для списка, создания, чтения, архива и возврата

## Phase 3 — User Story 2, 3, 5, 6, 7

- [x] T005 [US2] Падающий тест заготовкой модели: создать доску, переименовать колонки, `openBoardId`, предел 12. `backend/src/test/kotlin/com/brello/adapter/rest/AssistantTurnSpec.kt`
- [x] T006 [US3] В том же тесте: удаление ждёт «да», другой текст отменяет, чужая доска не меняется
- [x] T007 [US5] В том же тесте: второй ход при `BRELLO_AI_MAX_CONCURRENT=1` получает `queued`, мёртвый адрес даёт `unavailable` и не занимает слот, сверх `BRELLO_AI_QUEUE_LIMIT` — `rejected`
- [x] T008 [US6] В том же тесте: `prompt_tokens` на 80% пишет маркер, сводки в JSON нет, три последних хода дословны в следующей посылке; без старых ходов ход останавливается фразой про правила
- [x] T009 [US7] В том же тесте: логгер `com.brello.assistant` содержит тело посылки и тело ответа
- [x] T010 Цикл, инструменты, ворота очереди, сжатие, журнал, сообщение сокета `assistant`

## Phase 4 — Страница

- [x] T011 [US1] Кнопка «Брелло» и закрытая панель не ломают прежние экраны. `frontend/src/AssistantPanel.test.tsx`
- [x] T012 [US2] Лента показывает шаг целиком, `openBoardId` открывает доску, сокет `assistant` показывает «Это делает Брелло»
- [x] T013 [US5] Панель показывает «Запрос в очереди» и «Модель недоступна»
- [x] T014 [US4] Архив убирает диалог из рабочего списка
- [x] T015 [US6] Шкала и маркер «ранняя часть сжата»
- [x] T016 Панель, кнопка, опрос, стили по `UI.md`

## Phase 5 — Сборка

- [x] T017 `./gradlew test` и `npm test` зелёные. Кнопка создания доски человеком по-прежнему даёт три колонки по умолчанию.
