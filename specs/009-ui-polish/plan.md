# Implementation Plan: Вид страницы как у short-form

**Branch**: `009-ui-polish` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/009-ui-polish/spec.md`

**Note**: This template is filled in by the `/speckit-plan` command; its definition describes the execution workflow.

## Summary

Страница Brello должна совпадать со short-form по сцене (фон и снег), не врать про «Создать» без названия, листать ряд колонок внутри окна с равными боковыми отступами и держать «Brello» по центру окна на списке и на доске, а «Выйти» — справа вровень по высоте. Правка только `frontend/` и `UI.md`. Сервер не трогать. Сначала падающий тест, потом код. Геометрия — Vitest Browser Mode; поведение кнопки и снега — Testing Library.

## Technical Context

**Language/Version**: TypeScript 5.6

**Primary Dependencies**: React 19, Vite 6, Vitest 3, `@vitest/browser` + Playwright для геометрии. Эталон сцены — short-form `frontend/src/styles.css` и `Snow.tsx`.

**Storage**: N/A. Новых полей и таблиц нет.

**Testing**: Vitest + Testing Library для `BoardList` (тихая «Создать») и снега. Vitest Browser Mode для фона, `scrollWidth` ряда, центра «Brello» и положения «Выйти». Mutation check по скилу ui-testing.

**Target Platform**: страница в том же процессе, что и сейчас

**Project Type**: web-application, правка только страницы и `UI.md`

**Performance Goals**: не применимо. Снег не больше 30 хлопьев, как short-form.

**Constraints**: `overflow: clip` у сцены доски и `canScroll` только для `.columns-row` не ломать. Не ставить `overflow: hidden` на `.column`. Значения фона не подбирать на глаз. Ветка и worktree этим черновиком не создаются.

**Scale/Scope**: `UI.md`, `frontend/src/styles.css`, `frontend/src/App.tsx`, `frontend/src/BoardList.tsx`, новый `frontend/src/Snow.tsx`, тесты в `frontend/src/`. Backend не открывать.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Чистая архитектура: сервер не затрагивается. Проходит.
- Порядок только у сервера: перенос и создание не меняют контракт API. Проходит.
- Сначала падающий тест. Гонка PostgreSQL не вызывается. Проходит, если первая задача истории — красный тест, затем правка.
- Один процесс и PostgreSQL. Проходит.
- Страница по `UI.md`: этот срез сам обновляет `UI.md` (снег разрешён, фон, шапка, отступы ряда). Проходит.

Повтор после модели и контрактов: новых сущностей нет, те же ворота, нарушений нет.

## Project Structure

### Documentation (this feature)

```text
specs/009-ui-polish/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── ui-polish.md
└── tasks.md
```

### Source Code (repository root)

```text
UI.md
frontend/src/styles.css
frontend/src/App.tsx
frontend/src/BoardList.tsx
frontend/src/Snow.tsx
frontend/src/BoardList.create.test.tsx
frontend/src/snow.test.tsx
frontend/src/ui-polish.browser.test.ts
frontend/package.json
```

**Structure Decision**: правка существующей страницы `frontend/` и вида в `UI.md`. Сервер и `specs/001-brello-board/contracts/` не открываются. Этот черновик ветку и worktree не создаёт.

## Complexity Tracking

Нарушений конституции нет.
