# Implementation Plan: Неначатый диалог не сохраняется

**Branch**: `020-assistant-unstarted-dialog` | **Date**: 2026-12-19 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/020-assistant-unstarted-dialog/spec.md`

## Summary

«Новый диалог» открывает черновик только в панели и не вызывает сервер. «Вернуться», закрытие панели и обновление страницы черновик забывают. Первое непустое сообщение — один `POST /api/assistant/dialogs` с `text`: диалог и реплика человека пишутся в одной транзакции, ответ как у отправки в уже существующий диалог. Недоступная модель и полная очередь строку не создают и место в очереди не занимают. `POST` без `text` по-прежнему создаёт пустой диалог. Уже лежащие пустые строки не удаляются.

## Technical Context

**Language/Version**: Kotlin, Spring Boot, JDBC, Liquibase; TypeScript, React, Vite

**Primary Dependencies**: уже подключённые Spring JDBC, `AssistantService`, `AssistantGate`, `JdbcAssistantStore`. Новых библиотек нет.

**Storage**: PostgreSQL. Таблицы `assistant_dialogs` и `assistant_entries` не меняются. Новых колонок нет.

**Testing**: Kotest на PostgreSQL в `AssistantTurnSpec` и `AssistantDialogSpec`; Vitest + Testing Library в `AssistantPanel.test.tsx`. Слой браузера не нужен: меняется поведение, не раскладка и не прокрутка.

**Target Platform**: тот же `docker compose`

**Project Type**: одно веб-приложение

**Performance Goals**: один запрос на первое сообщение; список сессий двух демо-пользователей не растёт от брошенного черновика

**Constraints**: домен без Spring и JDBC; чужой диалог по-прежнему 404; очередь модели остаётся в процессе; недоступная модель место не занимает; пустой `POST` без `text` не ломается; старые пустые диалоги не чистятся

**Scale/Scope**: одна панель, одно расширение `POST /api/assistant/dialogs`, без миграции

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Принцип I: решение «начать или отказать» — в `AssistantService`. Вставка диалога и реплики — в `JdbcAssistantStore`. Допуск к доске по-прежнему `BoardService.hasAccess`.
- Принцип II: порядок карточек этот срез не трогает.
- Принцип III: сначала падающий тест, потом код.
- Принцип IV: гонки карточек не меняются. Новый путь создания идёт на PostgreSQL.
- Принцип V и VI: тот же процесс и та же база. Таблицы пользователей и досок не переписываются. Недоступная модель проверяется до `admit`, место в очереди не берётся. Промпт и ответ модели по-прежнему пишутся в журнал целиком, и только после того, как диалог начат.
- Живой API-документ: springdoc видит необязательное поле `text` у уже существующего `POST`.

После дизайна ворота те же: второго процесса нет, схема не меняется, ход стартует после фиксации записи.

## Project Structure

### Documentation (this feature)

```text
specs/020-assistant-unstarted-dialog/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── assistant-unstarted-dialog.md
├── checklists/requirements.md
├── assumptions.md
└── tasks.md
```

### Source Code (repository root)

```text
backend/src/main/kotlin/com/brello/application/AssistantPorts.kt
backend/src/main/kotlin/com/brello/application/AssistantService.kt
backend/src/main/kotlin/com/brello/adapter/persistence/JdbcAssistantStore.kt
backend/src/main/kotlin/com/brello/adapter/rest/AssistantController.kt
backend/src/test/kotlin/com/brello/adapter/rest/AssistantTurnSpec.kt
backend/src/test/kotlin/com/brello/adapter/rest/AssistantDialogSpec.kt
frontend/src/AssistantPanel.tsx
frontend/src/AssistantPanel.test.tsx
UI.md
```

**Structure Decision**: один репозиторий, как в `ARCHITECTURE.md`. Ветка git этим планом не создаётся.

## Design

Черновик — состояние панели, не строка. `createDialog` запоминает `boardId` пропса на момент нажатия (или его отсутствие на списке досок) и открывает поле. `POST` нет, `listVersion` не растёт. `openId` остаётся пустым, поэтому опрос диалога не стартует.

Экран черновика — та же секция, что у диалога, без «В архив» и «Вернуть» и без ленты. Шкала берёт `contextTokens` уже загруженной сессии списка и показывает `0 / N`. Если такой сессии нет, чисел нет, пока первый успешный ответ их не принесёт.

«Вернуться» и размонтирование панели черновик забывают. Уход с доски на список досок по-прежнему закрывает экран: черновик при этом тоже забывается и в базу не пишется. Переход с одной доски на другую черновик не закрывает и запомненную доску не меняет.

Отправка непустого текста с черновика: `POST /api/assistant/dialogs` с `{ boardId?, text }`. Ответ 201 заменяет черновик настоящим диалогом, чистит поле и поднимает `listVersion`. `503` «Модель недоступна» и `429` «Запрос отклонён» оставляют черновик и текст и показывают те же баннеры, что `turn` у уже начатого диалога.

Сервер: нет поля `text` — прежний пустой диалог. Поле есть и оно пустое или из пробелов — 400, строки нет. Иначе проверка допуска, затем доступность модели, затем `admit` по новому id. Отказ на этих шагах — без `INSERT`. Дальше один транзакционный метод хранилища пишет `assistant_dialogs`, реплику `user` и заголовок. `gate.start` вызывается после возврата из этого метода, чтобы ход читал уже зафиксированную строку. Сбой вставки место в очереди отпускает.
