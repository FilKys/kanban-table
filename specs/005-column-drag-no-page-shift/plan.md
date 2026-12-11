# Implementation Plan: Страница не уезжает при переносе колонки

**Branch**: `005-column-drag-no-page-shift` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/005-column-drag-no-page-shift/spec.md`

**Note**: This template is filled in by the `/speckit-plan` command; its definition describes the execution workflow.

## Summary

При переносе колонки (и карточки) к краю окна `@dnd-kit` автоскроллит страничный контейнер `.scene`, потому что у него `overflow-x: hidden` и выходящий за края фон — элемент считается scrollable-предком. Страница уезжает влево. Чиним двумя правками на странице: `autoScroll.canScroll` на `DndContext` разрешает автоскролл только элементу с классом `columns-row`; у `.scene` `overflow-x: hidden` меняется на `overflow-x: clip`, чтобы сцена не была scroll-контейнером. Сервер, схема и контракт переноса не меняются. Сначала падающие тесты, потом код.

## Technical Context

**Language/Version**: TypeScript 5.6

**Primary Dependencies**: React 19, Vite 6, Vitest 3, `@dnd-kit/core`. Тесты стилей — raw CSS через Vite; тест `canScroll` — чистая функция без симуляции pointer DnD.

**Storage**: N/A. Порядок колонок и карточек уже пишет существующий сценарий.

**Testing**: Vitest. CSS — как `frontend/src/inline-form.test.ts` (`styles.css?raw`). Поведение автоскролла — unit на хелпер `canScroll`, без Playwright.

**Target Platform**: страница доски в том же процессе, что и сейчас

**Project Type**: web-application, правка только страницы

**Performance Goals**: не применимо. Автоскролл ряда колонок остаётся; сдвиг сцены убирается.

**Constraints**: вид по `UI.md` (ряд листается вбок, колонка не уже 260px). Не ставить `overflow: hidden` на `.column` (запрет `002-fit-add-button`). `DragOverlay` и новые modifiers не вводим. Ветка и worktree этим черновиком не создаются.

**Scale/Scope**: `frontend/src/Board.tsx`, `frontend/src/styles.css`, тесты рядом в `frontend/src/`.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Чистая архитектура: домен, порты и адаптеры сервера не затрагиваются. Проходит.
- Порядок только у сервера: `POST` переноса колонок и карточек не меняется. Проходит.
- Сначала падающий тест. Гонка на PostgreSQL этот срез не вызывает: порядок пишет уже существующий сценарий, правка только в автоскролле страницы. Проходит, если первая задача истории — красный Vitest, затем правка, которая его зеленяет.
- Один процесс и PostgreSQL, без нового сервиса. Проходит.
- Страница по `UI.md`: ряд колонок листается вбок, ширина колонки и фильтр не перерисовываются. Проходит.

Повтор после модели и контрактов: новых сущностей и операций нет, те же ворота, нарушений нет.

## Project Structure

### Documentation (this feature)

```text
specs/005-column-drag-no-page-shift/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── column-drag-scroll.md
└── tasks.md
```

### Source Code (repository root)

```text
frontend/src/Board.tsx
frontend/src/styles.css
frontend/src/inline-form.test.ts          # образец CSS-теста
frontend/src/column-drag-scroll.test.ts   # новый: clip + canScroll
```

**Structure Decision**: правка в уже существующей странице `frontend/`. Хелпер `canScroll` вынести так, чтобы Vitest проверял его без pointer DnD. Сервер и `specs/001-brello-board/contracts/` не открываются. Этот черновик ветку и worktree не создаёт.

## Complexity Tracking

Нарушений конституции нет.
