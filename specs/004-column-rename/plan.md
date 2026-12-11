# Implementation Plan: Переименование колонки остаётся на доске

**Branch**: `004-column-rename` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/004-column-rename/spec.md`

**Note**: This template is filled in by the `/speckit-plan` command; its definition describes the execution workflow.

## Summary

Заголовок колонки берётся из снимка доски, а поле «Переименовать» держит отдельный черновик. Уход из поля черновик не отправляет, поэтому заголовок и второй человек остаются на старом имени, а следующее «Переименовать» показывает набранный текст. Поле при закрытии с новым непустым именем один раз вызывает уже существующее переименование. Escape и пустое имя возвращают поле к имени колонки. Сервер, схема и живой канал не меняются. Сначала падающий тест страницы, потом правка `frontend/src/Board.tsx`.

## Technical Context

**Language/Version**: TypeScript 5.6

**Primary Dependencies**: React 19, Vite 6, Vitest 3, `@dnd-kit`. Для теста поля — `jsdom` и `@testing-library/react` (dev).

**Storage**: N/A. Имя колонки уже пишет существующий сценарий.

**Testing**: Vitest с `jsdom`. Тест открывает доску со заглушками чтения и живого канала, без сервера.

**Target Platform**: страница доски в том же процессе, что и сейчас

**Project Type**: web-application, правка только страницы

**Performance Goals**: не применимо. Одно законченное переименование — один запрос, как сейчас по клавише ввода.

**Constraints**: подпись кнопки остаётся «Переименовать». Вид колонки по `UI.md` не меняется. Пустое имя не уходит на сервер. Имя длиннее 80 символов уходит как сейчас и получает уже существующий отказ. Escape запрос не шлёт. Ветка и worktree этим черновиком не создаются.

**Scale/Scope**: одно поле в шапке каждой колонки в `frontend/src/Board.tsx`.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Чистая архитектура: домен, порты и адаптеры сервера не затрагиваются. Проходит.
- Порядок только у сервера: перенос колонок и карточек не меняется. Проходит.
- Сначала падающий тест. Гонка на PostgreSQL этот срез не вызывает: порядок не пишется, запись имени уже сериализована сценарием доски. Проходит, если первая задача истории — красный Vitest, вторая — поведение, которое его зеленяет.
- Один процесс и PostgreSQL, без нового сервиса. Проходит.
- Страница по `UI.md`: ширина колонки, тихая кнопка и шапка не перерисовываются. Проходит.

Повтор после модели и контрактов: новых сущностей и операций нет, те же ворота, нарушений нет.

## Project Structure

### Documentation (this feature)

```text
specs/004-column-rename/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── column-rename.md
└── tasks.md
```

### Source Code (repository root)

```text
frontend/package.json
frontend/vite.config.ts
frontend/src/Board.tsx
frontend/src/Board.test.tsx
```

**Structure Decision**: правка в уже существующей странице `frontend/`. Меняется закрытие поля переименования в `frontend/src/Board.tsx`. Тест — `frontend/src/Board.test.tsx`. Сервер, схема и контракты `specs/001-brello-board/contracts/` не открываются. Этот черновик ветку и worktree не создаёт.

## Complexity Tracking

Нарушений конституции нет.
