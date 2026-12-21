# Implementation Plan: Все задачи названной доски

**Branch**: `021-assistant-board-cards` | **Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/021-assistant-board-cards/spec.md`

## Summary

`search_cards` с `boardId` и пустым `query` отдаёт все карточки этой доски. `read_board` / `create_board` по-прежнему без карточек. Системный текст: инвентарь названной доски через этот вызов; метки на лежащие карточки — `list_labels` затем `attach_label` по тексту карточки. Новых HTTP-ручек нет.

## Technical Context

**Language/Version**: Kotlin, Spring Boot, JDBC; TypeScript не трогается

**Primary Dependencies**: `BoardService`, `AssistantTools`, `AssistantService`

**Storage**: PostgreSQL. Новой таблицы и колонки нет.

**Testing**: Kotest на PostgreSQL в `AssistantTurnSpec`

**Target Platform**: тот же `docker compose`

**Project Type**: одно веб-приложение

**Performance Goals**: один ход: перечень доски, каталог меток, повесить совпавшие в пределах `MAX_TOOL_REPLIES`

**Constraints**: домен без Spring и JDBC; id только из результатов инструментов; 018 не откатываем; лимит 12 вызовов не расширять

**Scale/Scope**: правка `search_cards`, описания SPECS и промпта

## Constitution Check

- Принцип I: доска через `BoardService`.
- Принцип II: порядок карточек не меняется.
- Принцип III: сначала падающий тест, потом код.
- Принцип IV: проверки диалогов на PostgreSQL.
- Принцип V и VI: второго процесса нет. Промпт и tool results в журнал.

После дизайна ворота те же.

## Project Structure

### Documentation (this feature)

```text
specs/021-assistant-board-cards/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/assistant-board-cards.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
backend/src/main/kotlin/com/brello/application/AssistantTools.kt
backend/src/main/kotlin/com/brello/application/AssistantService.kt
backend/src/test/kotlin/com/brello/adapter/rest/AssistantTurnSpec.kt
```

**Structure Decision**: один репозиторий. `read_board` не расширять карточками. Новый инструмент `list_cards` не заводить.

## Design

### search_cards

Обязательный `query` остаётся в схеме (можно пустая строка). Необязательный `boardId`. Если `boardId` задан и `query` пустой или из пробелов — все карточки этой доски, тот же JSON что у совпадений. Без `boardId` пустой query — пустой массив. Нет допуска — ошибка инструмента как сейчас.

### Промпт

В `systemPrompt`: задачи текущей / названной доски — `search_cards` с её `boardId` и пустым `query`; не утверждать, что карточек нет, пока этот результат не пуст. Просьба проставить метки лежащим карточкам — `list_labels`, сопоставить название и описание каждой карточки с каталогом, `attach_label` с id из каталога; не выдумывать id; не создавать метку без прямой просьбы; не утверждать полный успех, если ход оборвался по лимиту вызовов.

### SPECS

Описание `search_cards`: пустой query + boardId = все карточки доски.

### Тест

Заглушка модели: пустой search с boardId видит карточки; без boardId — 0; просьба меток вызывает `list_labels` и `attach_label`; на карточках совпавшие метки.
