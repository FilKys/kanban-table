# Implementation Plan: Метки по смыслу просьбы

**Branch**: `019-assistant-card-labels` | **Date**: 2026-12-19 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/019-assistant-card-labels/spec.md`

## Summary

После успешного создания (и правки) карточки Брелло вешает все метки каталога, чьи имена совпали с просьбой. Новых HTTP-ручек нет. `create_card` меток не принимает. Каталог — `list_labels`, повесить — `attach_label`. Поведение задаёт системный текст. Тест хода на заглушке модели.

## Technical Context

**Language/Version**: Kotlin, Spring Boot, JDBC; TypeScript не трогается

**Primary Dependencies**: `BoardService`, `AssistantTools`, `AssistantService`

**Storage**: PostgreSQL. Новой таблицы и колонки нет.

**Testing**: Kotest на PostgreSQL в `AssistantTurnSpec`

**Target Platform**: тот же `docker compose`

**Project Type**: одно веб-приложение

**Performance Goals**: один ход: создать карточку, прочитать каталог, повесить совпавшие метки

**Constraints**: домен без Spring и JDBC; id меток только из `list_labels`; очередь модели не меняется

**Scale/Scope**: правка промпта и теста хода, без новой HTTP-ручки и без параметра меток у `create_card`

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Принцип I: доска меняется через `BoardService`; инструменты не ходят в Spring.
- Принцип II: порядок карточек не меняется этой фичей.
- Принцип III: сначала падающий тест, потом промпт.
- Принцип IV: новые проверки диалогов на PostgreSQL.
- Принцип V и VI: второго процесса нет. Промпт и ответы модели по-прежнему в журнал. Метки вешаются существующими use case.

После дизайна ворота те же.

## Project Structure

### Documentation (this feature)

```text
specs/019-assistant-card-labels/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/assistant-card-labels.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
backend/src/main/kotlin/com/brello/application/AssistantService.kt
backend/src/test/kotlin/com/brello/adapter/rest/AssistantTurnSpec.kt
```

**Structure Decision**: один репозиторий. Ветка git этим планом не создаётся. `AssistantTools.create_card` не расширять.

## Design

### Инструменты без смены контракта

`create_card` остаётся `{ columnId, title, description }`. После успеха модель вызывает `list_labels`, сопоставляет имена с просьбой без учёта регистра как целое имя, затем `attach_label` для каждой совпавшей. Дубль уже висящей метки — как сейчас у `attach_label`. Нет имени в каталоге — `create_label` не звать.

### Промпт

В `AssistantService.systemPrompt` дописать: после создания или правки карточки смотреть весь каталог `list_labels` и вешать все совпавшие метки; не выдумывать id; не заводить метку из-за похожего слова; не утверждать, что метка повешена, пока `attach_label` не успешен.

### Тест

Заглушка модели в `AssistantTurnSpec`: «заведи баг» / документация / срочно / улучшение / «срочный баг» / своё имя / без совпадения. Проверка меток на карточке через REST.
