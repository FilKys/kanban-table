# Implementation Plan: Быстрая вспышка колонки и карточки

**Branch**: `011-board-flash` | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/011-board-flash/spec.md`

**Note**: This template is filled in by the `/speckit-plan` command; its definition describes the execution workflow.

## Summary

Перенос, появление и удаление колонки и карточки получают одну вспышку рамки на 150 мс. Соседи не разъезжаются, щель `.drop-gap` остаётся 10px, `DragOverlay` не вводится. Поднятый элемент усиливает уже существующий `.is-dragging`. Посадка и появление — короткие классы `.is-landed` и `.is-born` после мгновенного `applyBoard`. Удаление сразу вешает `.is-leaving` и сразу шлёт прежний запрос; успешный снимок применяется не позже 150 мс, а более новая ревизия с живого канала этот снимок отменяет. Ошибка снимает класс сразу и оставляет баннер. При `prefers-reduced-motion` классов вспышки нет и снимок применяется сразу. Сервер не меняется.

## Technical Context

**Language/Version**: TypeScript 5.6

**Primary Dependencies**: React 19, Vite 6, Vitest 3 (happy-dom и Browser Mode), `@dnd-kit/core`. Стили — `frontend/src/styles.css`. Новых библиотек нет.

**Storage**: N/A. `POST` переноса и `DELETE` колонки и карточки без изменений.

**Testing**: Появление, уход, отказ, живой снимок и уменьшенное движение — Testing Library + happy-dom, таймеры на константе `FLASH_MS`. Геометрия переноса (соседи, ширина щели, страница не едет) и цвет рамки поднятого и уходящего — Vitest Browser Mode. Парсинг `styles.css?raw` доказательством не считать.

**Target Platform**: страница открытой доски в том же процессе

**Project Type**: web-application, правка только страницы

**Performance Goals**: каждая вспышка не дольше 150 мс. Запрос уходит в том же жесте, не после таймера.

**Constraints**: пульс рамки не вешать на колонку и карточку в ряду. Щель не шире текущих 10px. `overflow` сцены и `canScroll` из `005-column-drag-no-page-shift` не менять. Кнопку удаления карточки не переносить и согласие не добавлять. Отмены нет.

**Scale/Scope**: `frontend/src/Board.tsx`, `frontend/src/styles.css`, маленькая константа длительности, два теста, одна фраза в `UI.md`.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Чистая архитектура: сервер, домен и порты не затрагиваются. Проходит.
- Порядок только у сервера: перенос по-прежнему решает существующий `POST`. Локальная задержка до 150 мс только рисует уход и не выбирает порядок. Более новая ревизия не затирается устаревшим ответом. Проходит.
- Сначала падающий тест. Гонка на PostgreSQL этот срез не вызывает. Проходит, если первая задача истории — красный тест, затем код.
- Один процесс и PostgreSQL, без нового сервиса. Проходит.
- Страница по `UI.md`: циан, маджента, спокойная кромка, без пульса колонок. В `UI.md` одна фраза про вспышку. Проходит.

Повтор после модели и контрактов: новых сущностей в базе и новых операций нет, те же ворота, нарушений нет.

## Project Structure

### Documentation (this feature)

```text
specs/011-board-flash/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── board-flash.md
└── tasks.md
```

### Source Code (repository root)

```text
frontend/src/board-flash.ts
frontend/src/Board.tsx
frontend/src/styles.css
frontend/src/board-flash.test.tsx
frontend/src/board-flash.browser.test.ts
UI.md
```

**Structure Decision**: правка в уже существующей странице `frontend/`. Сервер, схема и HTTP не открываются. Этот черновик ветку и worktree не создаёт.

## Complexity Tracking

Нарушений конституции нет.
