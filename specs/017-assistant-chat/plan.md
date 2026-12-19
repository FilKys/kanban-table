# Implementation Plan: Панель помощника

**Branch**: `017-assistant-chat` | **Date**: 2026-12-19 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/017-assistant-chat/spec.md`

## Summary

Поле «Сообщение» получает нижний зазор панели и растёт до 160px со прокруткой. На списке досок вместо поиска показывается полка своих сессий; найти сессию человек просит в сообщении, и это делает инструмент `search_dialogs`. Открытая сессия без доски при входе на доску остаётся без доски. На доску она переезжает, когда Брелло по просьбе человека создаёт доску или впервые успешно читает либо меняет её. Фраза «Это делает Брелло» с экрана уходит. `read_board` отдаёт карточки и метки, промпт запрещает заявлять перенос без успешного инструмента. У реплик подписи и цвета. В списке — время последней реплики и точка непрочитанного ответа Брелло.

## Technical Context

**Language/Version**: Kotlin, Spring Boot, JDBC, Liquibase; TypeScript, React, Vite

**Primary Dependencies**: уже подключённые Spring, Jackson, `BoardService`, `AssistantTools`. Новых библиотек нет.

**Storage**: PostgreSQL. Новая колонка `assistant_dialogs.last_read_at`. Таблицы пользователей и досок не переписываются.

**Testing**: Kotest на PostgreSQL в `AssistantTurnSpec`; Vitest + Testing Library в `AssistantPanel.test.tsx`; рост и прокрутка поля — `assistant-panel.browser.test.ts`

**Target Platform**: тот же `docker compose`

**Project Type**: одно веб-приложение

**Performance Goals**: список своих диалогов двух демо-пользователей; `read_board` тащит карточки одной доски, не все доски человека

**Constraints**: домен без Spring и JDBC; чужой диалог по-прежнему 404; открытый диалог по-прежнему занимает панель целиком; очередь модели и шкала окна не меняются; помощник меняет доску только через уже существующие сценарии доски

**Scale/Scope**: одна панель, одна новая колонка, один инструмент поиска, расширение одного существующего результата `read_board`

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Принцип I: привязка, прочтение и сборка `lastMessageAt` / `unread` — в `AssistantService`. SQL — в `JdbcAssistantStore`. Допуск по-прежнему `BoardService.hasAccess`.
- Принцип II: перенос карточки по-прежнему делает `BoardService.moveCard`. Новый порядок этот срез не вводит.
- Принцип III: сначала падающий тест, потом код.
- Принцип IV: гонки карточек не меняются. Новые проверки диалогов идут на PostgreSQL.
- Принцип V и VI: тот же процесс и та же база. Новая колонка в таблице помощника, не в `users` и не в досках. Промпт и ответы модели по-прежнему пишутся в журнал целиком.
- Живой API-документ: springdoc видит новое поле списка и `POST .../board`.

После дизайна ворота те же: второго процесса нет, доски не переписываются.

## Project Structure

### Documentation (this feature)

```text
specs/017-assistant-chat/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── assistant-chat.md
├── checklists/requirements.md
├── assumptions.md
└── tasks.md
```

### Source Code (repository root)

```text
backend/src/main/kotlin/com/brello/domain/Assistant.kt
backend/src/main/kotlin/com/brello/application/AssistantService.kt
backend/src/main/kotlin/com/brello/application/AssistantTools.kt
backend/src/main/kotlin/com/brello/application/AssistantPorts.kt
backend/src/main/kotlin/com/brello/adapter/persistence/JdbcAssistantStore.kt
backend/src/main/kotlin/com/brello/adapter/rest/AssistantController.kt
backend/src/main/kotlin/com/brello/adapter/rest/AssistantResponses.kt
backend/src/main/resources/db/changelog/007-assistant-read.yaml
backend/src/main/resources/db/changelog/db.changelog-master.yaml
backend/src/test/kotlin/com/brello/adapter/rest/AssistantTurnSpec.kt
frontend/src/AssistantPanel.tsx
frontend/src/AssistantPanel.test.tsx
frontend/src/assistant-panel.browser.test.ts
frontend/src/api.ts
frontend/src/styles.css
frontend/src/Board.tsx
UI.md
```

**Structure Decision**: один репозиторий, как в `ARCHITECTURE.md`. Ветка git этим планом не создаётся.

## Design

### Поле

У `.assistant-panel` нижний padding становится 16px: сейчас `padding: 20px 16px 0`, боковые уже 16px. Форма получает класс, который прижимает кнопку к низу растущего поля, и не меняет остальные `.inline-form`.

`input` заменяется на `textarea` без ручного resize. Высота ставится по `scrollHeight`, но не выше 160px. Дальше `overflow-y: auto`. Enter без Shift отправляет непустой текст и не вставляет строку. Shift+Enter оставляет перевод строки браузеру. Пустая строка и пробелы по-прежнему не уходят.

### Список вместо поиска

Эффект загрузки в `AssistantPanel` больше не выходит сразу при `boardId === undefined`. На списке досок панель зовёт уже существующий `GET /api/assistant/dialogs?archived=` без `boardId` и без `q`. Поле «Поиск сессий», пустая подсказка и кнопка «Перейти» с панели уходят. Пустая полка — прежние «Диалогов пока нет» и «Архив пуст».

`GET ?q=` остаётся: его по-прежнему покрывает тест, панель его не вызывает. Инструмент ниже ходит в `AssistantService.searchDialogs`, не в HTTP.

### Инструмент search_dialogs

Один обязательный аргумент `query`. Сервис зовёт существующий поиск дважды: рабочая полка и архив. В ответе модели массив своих совпадений с `id`, `title`, `status`, `boardId`, `boardName`, `snippet`. Доска без допуска уже отсечена SQL поиска. Чужой `user_id` туда не попадает. Пустой запрос — пустой массив. Инструмент не открывает сессию и не ставит `openBoardId`.

В системный текст добавляется: сессии ищи `search_dialogs` и не называй тех, кого в ответе нет.

### Привязка при входе на доску

`POST /api/assistant/dialogs/{id}/board` с телом `{ "boardId": "uuid" }`.

- Нет допуска или доски нет — 404 «Доска не найдена».
- `board_id` ещё NULL — записывается эта доска, 200, тело диалога.
- `board_id` уже эта доска — 200 без второй записи.
- `board_id` уже другая доска — 400, привязка не меняется.
- Чужой диалог — 404.

Страница при входе на доску этот метод не вызывает. Свободная сессия остаётся без доски, лента закрывается, в списке сессий открытой доски её нет. Если открытая сессия уже на этой доске, лента не закрывается. Если она на другой доске, метод не зовётся: лента закрывается, виден список открытой доски. Переход с доски на список досок по-прежнему закрывает ленту.

`create_board` по просьбе человека по-прежнему переписывает `board_id` и открывает новую доску. Первое успешное чтение или изменение доски по просьбе человека при пустом `board_id` привязывает сессию и экран само не открывает. Чтение или правка другой существующей доски у уже привязанной сессии привязку не меняет.

### Карточки и метки

`boardResult` для `read_board` дополняется карточками колонки: `id`, `title`, `description`, `labels` из `labelIds` и `listLabels()` (`id`, `name`, `color`). Описание инструмента меняется с «колонки с их id». Отдельного переноса по названию нет: `move_card` по-прежнему требует uuid и зовёт `BoardService.moveCard`.

В системный текст: id брать из результатов инструментов; не говорить, что карточка перенесена, создана или изменена, пока инструмент не вернул успех; ошибку инструмента называть как неудачу; метки видны в `read_board`, вешать и снимать существующими инструментами меток, цвета только `cyan`, `magenta`, `green`, `amber`.

Сервер по-прежнему записывает итоговый текст модели как реплику. Гарантия среза — данные в `read_board` и запрет в промпте, а не фильтр готовой фразы. Тест со `StubModel` ведёт сценарий «перенеси»: `read_board`, затем `move_card` по id из ответа, и карточка на доске в названной колонке.

### Подписи

В тип записи на странице добавляется вид `assistant`. Над телом реплики человека — «Вы», над репликой Брелло — «Brello AI». Пузырь человека — циан, пузырь Брелло — маджента, на тёмной заливке. Шаг инструмента и маркер сжатия без этих подписей.

### Время и точка

Колонка `last_read_at`, NULL пока сессию не открывали. `GET /api/assistant/dialogs/{id}` ставит её в текущее время. Список и поиск её не ставят.

В тело диалога, в том числе в строку списка, добавляются `lastMessageAt` и `unread`. `lastMessageAt` — `created_at` самой новой записи `user` или `assistant`, либо null. `unread` — есть запись `assistant` новее `last_read_at`, или такая запись есть при пустом `last_read_at`. Своя реплика, инструмент и маркер точку не дают.

На строке списка под заголовком время: тот же календарный день — `HH:mm`, иначе день, короткое русское имя месяца и время (`19 дек, 13:08`). Точка с подписью «Новое сообщение». После успешного открытия строки локальный список гасит точку, не дожидаясь возврата: `GET` уже отметил прочтение.

### Фраза

Абзац «Это делает Брелло» в `Board.tsx` и стиль `.assistant-notice` убираются. Событие сокета `assistant` остаётся, на экран больше ничего не пишет. Абзац панели в `UI.md` теряет эту фразу, поле поиска на списке досок и описывает зазор, рост поля, подписи, время и точку.

## Complexity Tracking

Отдельной сложности нет. Одна колонка в таблице помощника, второго процесса нет.
