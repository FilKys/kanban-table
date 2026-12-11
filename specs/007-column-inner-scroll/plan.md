# Implementation Plan: Скролл карточек внутри колонки

**Branch**: `007-column-inner-scroll` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/007-column-inner-scroll/spec.md`

**Note**: This template is filled in by the `/speckit-plan` command; its definition describes the execution workflow.

## Summary

На открытой доске страница не листается вниз, колонки доходят до низа окна, карточки листаются внутри колонки, ряд колонок по-прежнему листается вбок. Причина текущего листа: у `.scene` стоит `overflow-x: hidden`, браузер делает вертикальную ось прокручиваемой, а сетка `.scene::before` раздувает эту прокрутку; колонки при этом по высоте содержимого (`align-items: flex-start` у `.columns-row`). Чиним только экран доски: класс `scene-board` на `<main>` в `frontend/src/App.tsx`, когда открыта доска; в `frontend/src/styles.css` сцена доски — `height: 100dvh` и `overflow: clip`, цепочка flex доводит `.columns-row` до низа, список `.card-list` получает `overflow-y: auto`. На `.column` не ставить `overflow: hidden`. Сервер, схема и разметка `frontend/src/Board.tsx` не меняются. Сначала падающий тест, потом стили.

## Technical Context

**Language/Version**: TypeScript 5.6

**Primary Dependencies**: React 19, Vite 6, Vitest 3. Тесты стилей — raw CSS через Vite, как `frontend/src/inline-form.test.ts`. `@dnd-kit/core` уже на доске; этот срез его фильтр автоскролла не меняет.

**Storage**: N/A. Новых полей и таблиц нет.

**Testing**: Vitest. Сырой `frontend/src/styles.css` и сырой `frontend/src/App.tsx`: сцена доски клипуется по `100dvh`, лист карточек у `.card-list`, у `.column` нет `overflow: hidden`, класс `scene-board` есть в `App.tsx`. Без Playwright.

**Target Platform**: страница доски в том же процессе, что и сейчас

**Project Type**: web-application, правка только страницы

**Performance Goals**: не применимо. Лист остаётся у ряда колонок по горизонтали и у списка карточек по вертикали.

**Constraints**: вид по `UI.md` (ряд листается вбок, карточки внутри колонки вниз, колонка не уже 260px, окно уже 960px без второй вёрстки). Не ставить `overflow: hidden` на `.column` (срез `002-fit-add-button`: отметка фокуса «Добавить»). Не менять `overflow-x` у общего `.scene`: вход и список досок этот срез не запирает. Не вводить `autoScroll.canScroll`, который пускает только `.columns-row`: список карточек при переносе должен иметь право долистаться (FR-008). Ветка и worktree этим черновиком не создаются.

**Scale/Scope**: `frontend/src/App.tsx`, `frontend/src/styles.css`, новый тест `frontend/src/column-scroll.test.ts`. `frontend/src/Board.tsx` не менять: `DndContext` и `SortableContext` узла в DOM не добавляют.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Чистая архитектура: домен, порты и адаптеры сервера не затрагиваются. Проходит.
- Порядок только у сервера: перенос, создание и удаление не меняются. Проходит.
- Сначала падающий тест. Гонка на PostgreSQL этот срез не вызывает: правка только высоты и листа страницы. Проходит, если первая задача истории — красный Vitest, затем правка, которая его зеленяет.
- Один процесс и PostgreSQL, без нового сервиса. Проходит.
- Страница по `UI.md`: ряд колонок вбок, карточки внутри колонки вниз, фильтр над колонками. Проходит.

Повтор после модели и контрактов: новых сущностей и операций нет, те же ворота, нарушений нет.

## Project Structure

### Documentation (this feature)

```text
specs/007-column-inner-scroll/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── column-inner-scroll.md
└── tasks.md
```

### Source Code (repository root)

```text
frontend/src/App.tsx                      # класс scene-board только на открытой доске
frontend/src/styles.css                   # высота окна и лист .card-list
frontend/src/Board.tsx                    # не менять
frontend/src/inline-form.test.ts          # образец CSS-теста
frontend/src/column-scroll.test.ts        # новый: clip, card-list, без overflow у колонки
```

**Structure Decision**: правка в уже существующей странице `frontend/`. Высота идёт по классам, без новой разметки в `Board.tsx`. Сервер и `specs/001-brello-board/contracts/` не открываются. Этот черновик ветку и worktree не создаёт.

## Complexity Tracking

Нарушений конституции нет.
