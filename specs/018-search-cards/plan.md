# Implementation Plan: Поиск карточек

**Branch**: `018-search-cards` | **Date**: 2026-12-19 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/018-search-cards/spec.md`

## Summary

Карточки Брелло ищет инструментом `search_cards`. `read_board` и `create_board` остаются как в 012: доска и колонки без карточек. `move_card` не меняется. Промпт запрещает заявлять успех без успешного инструмента и выбирать среди нескольких совпадений.

## Technical Context

**Language/Version**: Kotlin, Spring Boot, JDBC; TypeScript не трогается

**Primary Dependencies**: `BoardService`, `AssistantTools`, `AssistantService`

**Storage**: PostgreSQL. Новой таблицы и колонки нет.

**Testing**: Kotest на PostgreSQL в `AssistantTurnSpec`

**Target Platform**: тот же `docker compose`

**Project Type**: одно веб-приложение

**Performance Goals**: `search_cards` отбирает карточки в памяти по снимку доступных досок

**Constraints**: домен без Spring и JDBC; чужая доска как неизвестная; очередь модели не меняется

**Scale/Scope**: один инструмент модели, без новой HTTP-ручки

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Принцип I: поиск в `AssistantTools`, допуск через `BoardService`.
- Принцип II: перенос по-прежнему `BoardService.moveCard`.
- Принцип III: сначала падающий тест, потом код.
- Принцип IV: новые проверки диалогов на PostgreSQL.
- Принцип V и VI: второго процесса нет. Промпт и ответы модели по-прежнему в журнал.

После дизайна ворота те же.

## Project Structure

### Documentation (this feature)

```text
specs/018-search-cards/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/search-cards.md
├── checklists/requirements.md
├── assumptions.md
└── tasks.md
```

### Source Code (repository root)

```text
backend/src/main/kotlin/com/brello/application/AssistantTools.kt
backend/src/main/kotlin/com/brello/application/AssistantService.kt
backend/src/test/kotlin/com/brello/adapter/rest/AssistantTurnSpec.kt
```

**Structure Decision**: один репозиторий. Ветка git этим планом не создаётся.

## Design

### Карточки не в снимке доски

`boardResult` не расширяется. `read_board` и `create_board` и остальные ответы через `boardResult` остаются `boardId`, `name`, `columns[{id,name}]`.

### Инструмент search_cards

Обработчик в `AssistantTools`. Доски через `listBoards`, снимок через `readBoard` без фильтра, отбор в памяти.

- `query` обязателен. Пустой и пробельный — `{ "cards": [] }` без обхода досок.
- `boardId` необязателен. Есть — только эта доска; нет допуска — ошибка как у `read_board`. Нет — все доступные доски.
- Совпадение: подстрока без учёта регистра в `title` или `description`. Одна карточка один раз. Имена меток, колонок и людей не ищутся. Потолка нет.

Элемент: `cardId`, `title`, `description`, `index`, `boardId`, `boardName`, `columnId`, `columnName`, `assigneeId`, `labels[{id,name,color}]`. `index` — позиция в колонке с 0.

Сценарий переноса: `search_cards` даёт карточку, `read_board` даёт колонку, `move_card` их использует. Отдельного переноса по названию нет.

### Промпт

В системный текст: карточки не приходят с чтением и созданием доски; искать их только `search_cards`; id не выдумывать; при нескольких совпадениях не выбирать самому; не говорить об успехе переноса, создания или правки, пока инструмент не вернул успех; метки из ответа поиска; цвета только `cyan`, `magenta`, `green`, `amber`.
