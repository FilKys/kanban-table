# Implementation Plan: Шапка доски и удаление карточки с плиты

**Branch**: `010-board-card-ux` | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/010-board-card-ux/spec.md`

**Note**: This template is filled in by the `/speckit-plan` command; its definition describes the execution workflow.

## Summary

На открытой доске ряд `.board-head` выровнен по базовой линии, а `.section-title` несёт нижний отступ списка — название съезжает относительно «К списку досок». Выровнять ряд по центру высоты и обнулить margin только внутри `.board-head`. Удаление карточки сейчас — крестик в колонке без согласия. Убрать его, поставить «Удалить» на плиту `CardSheet`, краснение при наведении, подтверждение на плите, затем существующий `DELETE`. Сначала падающие тесты, потом CSS и разметка плиты.

## Technical Context

**Language/Version**: TypeScript 5.6

**Primary Dependencies**: React 19, Vite 6, Vitest 3 (happy-dom и Browser Mode). Стили — `frontend/src/styles.css`. Новых библиотек нет.

**Storage**: N/A. `DELETE /api/cards/{id}` без изменений.

**Testing**: Геометрия шапки и hover — Vitest Browser Mode (`getBoundingClientRect`, computed color). Поведение удаления — Testing Library + happy-dom. Не считать доказательством layout парсинг `styles.css?raw`.

**Target Platform**: страница открытой доски в том же процессе

**Project Type**: web-application, правка страницы доски и плиты карточки

**Performance Goals**: не применимо. Новых запросов нет, кроме уже существующего удаления.

**Constraints**: глобальный `.section-title { margin: 0 0 12px }` и `.top-bar` не трогать. `window.confirm` не использовать. Удаление колонки и доски не менять.

**Scale/Scope**: шапка одной доски и одна плита карточки. Файлы: `frontend/src/styles.css`, `frontend/src/Board.tsx`, `frontend/src/CardSheet.tsx`, тесты рядом, строка в `UI.md`.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Чистая архитектура: сервер, домен и порты не затрагиваются. Проходит.
- Порядок только у сервера: порядок колонок и карточек не меняется. Проходит.
- Сначала падающий тест. Гонка на PostgreSQL этот срез не вызывает. Проходит, если первая задача истории — красный тест, затем код.
- Один процесс и PostgreSQL, без нового сервиса. Проходит.
- Страница по `UI.md`: тихая кнопка, плита карточки, шапка доски. В `UI.md` дописать место удаления. Проходит.

Повтор после модели и контрактов: новых сущностей и операций нет, те же ворота, нарушений нет.

## Project Structure

### Documentation (this feature)

```text
specs/010-board-card-ux/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── board-card-ux.md
└── tasks.md
```

### Source Code (repository root)

```text
frontend/src/styles.css
frontend/src/Board.tsx
frontend/src/CardSheet.tsx
frontend/src/board-head.browser.test.ts
frontend/src/CardSheet.delete.test.tsx
UI.md
```

**Structure Decision**: правка в уже существующей странице `frontend/`. Сервер, схема и HTTP-контракт удаления не открываются. Этот черновик ветку и worktree не создаёт.

## Complexity Tracking

Нарушений конституции нет.
