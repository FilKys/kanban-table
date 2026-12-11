# Implementation Plan: Кнопка «Добавить» внутри колонки

**Branch**: `002-fit-add-button` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/002-fit-add-button/spec.md`

**Note**: This template is filled in by the `/speckit-plan` command; its definition describes the execution workflow.

## Summary

Кнопка «Добавить» внизу колонки рисуется поверх правой рамки, потому что ряд `.inline-form` не умеет стать уже колонки: у поля и кнопки `min-width: auto`. Поле внутри этого ряда получает `min-width: 0` и забирает остаток ширины, кнопка сохраняет ширину подписи. Разметка `Board.tsx`, ширина колонки и вид кнопки не меняются. Сначала падающий тест на эти правила в `styles.css`, потом сами правила.

## Technical Context

**Language/Version**: TypeScript 5.6

**Primary Dependencies**: React 19, Vite 6, Vitest 3. Стили — один файл `frontend/src/styles.css` по `UI.md`. Новых библиотек нет.

**Storage**: N/A

**Testing**: Vitest, чтение `frontend/src/styles.css` без браузерной вёрстки. `jsdom` ширину flex не считает, Playwright в стеке нет.

**Target Platform**: страница доски в том же процессе, что и сейчас

**Project Type**: web-application, правка только страницы

**Performance Goals**: не применимо. Ряд не добавляет запросов и не меняет число карточек.

**Constraints**: колонка остаётся `width: 300px`, `min-width: 260px`, `padding: 12px`, рамка 1px, `box-sizing: border-box`. Внутренняя ширина около 274px. Кнопка `.quiet-button` сохраняет капс, `letter-spacing: 0.14em`, `padding: 8px 12px` и контур циана. `overflow: hidden` на колонку не ставить: он обрежет отметку фокуса (2px, отступ 3px) и перенос. Форма `.new-column` и шапка `.column-head` не меняются.

**Scale/Scope**: один ряд внизу каждой колонки. Форма создания карточки уже есть в `frontend/src/Board.tsx`.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Чистая архитектура: домен, порты и адаптеры сервера не затрагиваются. Проходит.
- Порядок только у сервера: перенос и порядок карточек не меняются. Проходит.
- Сначала падающий тест. Гонка на PostgreSQL этот срез не вызывает: записи порядка нет. Проходит, если первая задача — красный Vitest, вторая — правила, которые его зеленят.
- Один процесс и PostgreSQL, без нового сервиса. Проходит.
- Страница по `UI.md`: ширина колонки, тихая кнопка и фокус остаются как в конституции. Проходит.

Повтор после модели и контрактов: новых сущностей и операций нет, те же ворота, нарушений нет.

## Project Structure

### Documentation (this feature)

```text
specs/002-fit-add-button/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── column-add.md
└── tasks.md
```

### Source Code (repository root)

```text
frontend/src/styles.css
frontend/src/inline-form.test.ts
frontend/src/Board.tsx
```

**Structure Decision**: правка в уже существующей странице `frontend/`. Разметка формы в `Board.tsx` остаётся (классы `inline-form`, `field field-compact`, `quiet-button`). Меняется `frontend/src/styles.css`. Тест — `frontend/src/inline-form.test.ts`. Сервер, схема и контракт HTTP не открываются. Этот черновик ветку и worktree не создаёт.

## Complexity Tracking

Нарушений конституции нет.
