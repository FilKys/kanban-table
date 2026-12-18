# Implementation Plan: Шапка BRELLO AI

**Branch**: `013-brello-ai-header` | **Date**: 2026-12-19 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/013-brello-ai-header/spec.md`

**Note**: This template is filled in by the `/speckit-plan` command; its definition describes the execution workflow.

## Summary

Подписи кнопки и панели — «BRELLO AI». Открытая панель не сдвигает шапку: extra padding только у контента под `.top-bar`. Пока панель закрыта, кнопка пульсирует ярким свечением циана и мадженты (~1.6s), без `transform`. Размеры снега и «Выйти» не трогать. Правка только `frontend/` и `UI.md`. Сначала падающий тест.

## Technical Context

**Language/Version**: TypeScript 5.6

**Primary Dependencies**: React 19, Vite 6, Vitest 3, `@vitest/browser` + Playwright для геометрии шапки

**Storage**: N/A

**Testing**: Vitest + Testing Library для подписей. Vitest Browser Mode для положения кнопок до/после открытия панели. Mutation check: вернуть padding на всю сцену — тест сдвига красный.

**Target Platform**: страница в том же процессе

**Project Type**: web-application, правка страницы и `UI.md`

**Performance Goals**: пульс только `box-shadow` / `border-color` / `color`, без layout thrash

**Constraints**: без `transform`/`scale` на кнопке. `prefers-reduced-motion` гасит пульс. Ветка и worktree этим черновиком не создаются.

**Scale/Scope**: `UI.md`, `App.tsx`, `AssistantPanel.tsx`, `styles.css`, тесты `AssistantPanel.test.tsx` и `ui-polish.browser.test.ts`. Backend не открывать.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Чистая архитектура: сервер не затрагивается. Проходит.
- Порядок только у сервера: контракт доски не меняется. Проходит.
- Сначала падающий тест. Гонка PostgreSQL не вызывается. Проходит.
- Один процесс и PostgreSQL. Проходит.
- Принцип VI: помощник тот же, меняются только подписи и вид кнопки. Проходит.
- Страница по `UI.md`: срез обновляет `UI.md`. Проходит.

Повтор после модели: новых сущностей нет, те же ворота.

## Project Structure

### Documentation (this feature)

```text
specs/013-brello-ai-header/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── brello-ai-header.md
└── tasks.md
```

### Source Code (repository root)

```text
UI.md
frontend/src/App.tsx
frontend/src/AssistantPanel.tsx
frontend/src/styles.css
frontend/src/AssistantPanel.test.tsx
frontend/src/ui-polish.browser.test.ts
```

**Structure Decision**: правка существующей страницы. Сервер и контракты `012` не открываются. Этот черновик ветку и worktree не создаёт.

## Complexity Tracking

Нарушений конституции нет.
