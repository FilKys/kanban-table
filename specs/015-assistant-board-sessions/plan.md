# Implementation Plan: Сессии помощника по доскам

**Branch**: `015-assistant-board-sessions` | **Date**: 2026-12-19 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/015-assistant-board-sessions/spec.md`

## Summary

Сессия помощника принадлежит одной доске или ещё ни одной. На открытой доске панель запрашивает только её сессии, «Новый диалог» сразу пишет `board_id`, и системный текст уже называет эту доску. На списке досок общего списка нет: поиск по заголовку и по тексту записей `user`, `assistant`, `tool` внутри полки. «Перейти» открывает сессию и, если доска есть, уже существующий переход к доске. Сессии досок без допуска в поиск не входят. Новой таблицы нет.

## Technical Context

**Language/Version**: Kotlin, Spring Boot, JDBC, Liquibase; TypeScript, React, Vite

**Primary Dependencies**: уже подключённые Spring, Jackson, `BoardService.hasAccess`. Новых библиотек нет.

**Storage**: PostgreSQL, таблица `assistant_dialogs.board_id` из `006-assistant.yaml`. Новой миграции нет.

**Testing**: Kotest на PostgreSQL через существующий HTTP-спек помощника; Vitest + Testing Library для панели

**Target Platform**: тот же `docker compose`

**Project Type**: одно веб-приложение

**Performance Goals**: поиск по своим диалогам двух демо-пользователей, без отдельного индекса по тексту

**Constraints**: домен без Spring и JDBC; чужой диалог по-прежнему 404; раскладку «диалог на всю панель» не вводить; `users` и доски не переписывать

**Scale/Scope**: список одной доски, поиск одной полки, одна кнопка «Перейти»

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Принцип I: сценарий в `AssistantService` зависит от портов. SQL поиска — в `JdbcAssistantStore`. Допуск проверяет уже существующий `BoardService.hasAccess`.
- Принцип II: порядок карточек и колонок по-прежнему решает `BoardService`. Эта фича позиции не пишет.
- Принцип III: сначала падающий тест, потом код.
- Принцип IV: гонки доски не меняются. Новые проверки, которые читают SQL диалогов, идут на PostgreSQL.
- Принцип V и VI: тот же процесс и те же таблицы. Помощник по-прежнему меняет доску только вызовами доски от вошедшего человека.
- Живой API-документ: те же пути контроллера, springdoc видит новые параметры.

После дизайна ворота те же: миграции нет, второго процесса нет.

## Project Structure

### Documentation (this feature)

```text
specs/015-assistant-board-sessions/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── assistant-board-sessions.md
├── checklists/requirements.md
├── assumptions.md
└── tasks.md
```

### Source Code (repository root)

```text
backend/src/main/kotlin/com/brello/application/AssistantService.kt
backend/src/main/kotlin/com/brello/application/AssistantPorts.kt
backend/src/main/kotlin/com/brello/adapter/persistence/JdbcAssistantStore.kt
backend/src/main/kotlin/com/brello/adapter/rest/AssistantController.kt
backend/src/main/kotlin/com/brello/adapter/rest/AssistantResponses.kt
backend/src/test/kotlin/com/brello/adapter/rest/AssistantTurnSpec.kt
frontend/src/App.tsx
frontend/src/AssistantPanel.tsx
frontend/src/api.ts
frontend/src/AssistantPanel.test.tsx
UI.md
```

**Structure Decision**: один репозиторий, как в `ARCHITECTURE.md`. Схема не меняется.

## Design

### Привязка

`POST /api/assistant/dialogs` принимает необязательное тело. Нет тела или `{}` — диалог без доски, как сейчас. `{ "boardId": "uuid" }` — `board_id` сразу этот, если `hasAccess`. Иначе 404 «Доска не найдена». Кривой uuid — 400.

Дальше `board_id` меняется только так:

- Успешный `create_board` всегда переписывает `board_id` на новую доску и по-прежнему кладёт её в `openBoardId`.
- Если `board_id` ещё пуст, первый успешный инструмент, который вернул доску, записывает её. Страницу это само не переключает.
- Чтение или правка другой существующей доски `board_id` не трогает и `openBoardId` не ставит. Фраза «Это делает Брелло» по-прежнему загорается на той доске, которую ход сейчас меняет.

Удаление доски по-прежнему обнуляет `board_id` через `ON DELETE SET NULL`.

Системный текст не меняется: при непустом `board_id` в него уже входят id и название.

### Список и поиск

- `GET /api/assistant/dialogs?archived=&boardId=` — свои диалоги этой доски и этой полки, новые сверху. Нет допуска — 404. В теле те же поля, что у списка сейчас.
- `GET /api/assistant/dialogs?archived=&q=` — поиск. Пустой `q` даёт пустой список, не все диалоги. Вместе с `boardId` — 400.
- Без `boardId` и без `q` список остаётся прежним: все свои диалоги полки. Его вызывает только уже написанный тест. Новая панель его не вызывает. Сессии недоступных досок из этого старого списка не выкидываются: спека запрещает их в поиске.

Поиск: свой `user_id`, нужный `status`, `title ILIKE` или запись `assistant_entries` с `kind` из `user`, `assistant`, `tool` и `body ILIKE`. `marker` не ищется. `summary` не ищется. Если `board_id` не NULL, строка есть только когда человек автор доски или есть `board_access`. В строке поиска нет ленты: `id`, `title`, `status`, `boardId`, `boardName` или null, `snippet`.

`snippet` — не длиннее 80 знаков. Совпал заголовок — он. Иначе кусок самого нового совпавшего `body` вокруг вхождения. `%` и `_` в запросе экранируются.

### Страница

`App` передаёт в панель id открытой доски или `null`.

На доске панель грузит `boardId` и полку. «Новый диалог» шлёт этот id. Поля поиска нет. Пустая полка — прежние фразы.

На списке досок список не грузится, пока запрос после обрезки пробелов пуст. Подсказка вместо строк. Вкладки по-прежнему переключают полку. Строка: заголовок, название доски или «Без доски», кусок, кнопка «Перейти».

«Перейти» открывает диалог. Если в строке есть `boardId`, вызывается уже существующий `onOpenBoard`. После смены вида панель видит ту же доску, что у диалога, и переписку не закрывает. Уход на список досок или на другую доску закрывает переписку и показывает режим новой поверхности.

`openBoardId` после `create_board` по-прежнему зовёт `onOpenBoard`. К этому моменту `boardId` диалога уже новая доска, поэтому переписка остаётся.

Стили — токены из `UI.md`. Абзац панели в `UI.md` дополняется двумя режимами. Кнопку «Вернуться» и экран «диалог на всю панель» не делать.

## Complexity Tracking

Отдельной сложности нет. Новой таблицы, процесса и миграции нет.
