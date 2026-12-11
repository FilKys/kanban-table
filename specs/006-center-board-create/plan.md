# Implementation Plan: Кнопка «Создать» по центру высоты

**Branch**: `006-center-board-create` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/006-center-board-create/spec.md`

**Note**: This template is filled in by the `/speckit-plan` command; its definition describes the execution workflow.

## Summary

Кнопка «Создать» в списке досок съезжает вниз относительно поля названия, потому что у `.primary-button` стоит `margin-top: 12px` для вертикальной формы входа, а форма `.board-create` — горизонтальный flex без выравнивания по высоте. В `.board-create` добавить `align-items: center` и обнулить `margin-top` у кнопки внутри этого ряда — тот же приём, что у `.sheet-actions .primary-button`. Разметку `BoardList.tsx`, вход и плиту карточки не менять. Сначала падающий тест на эти правила в `styles.css`, потом сами правила.

## Technical Context

**Language/Version**: TypeScript 5.6

**Primary Dependencies**: React 19, Vite 6, Vitest 3. Стили — один файл `frontend/src/styles.css` по `UI.md`. Новых библиотек нет.

**Storage**: N/A

**Testing**: Vitest, чтение `frontend/src/styles.css` без браузерной вёрстки. `jsdom` вертикальное выравнивание flex не доказывает надёжно, Playwright в стеке нет.

**Target Platform**: страница списка досок в том же процессе, что и сейчас

**Project Type**: web-application, правка только страницы

**Performance Goals**: не применимо. Ряд не добавляет запросов.

**Constraints**: у `.primary-button` глобально остаётся `margin-top: 12px` для формы входа. У `.sheet-actions .primary-button` уже `margin-top: 0` — не трогать. У `.board-create` — `display: flex`, `gap: 12px`. Поле `.field` с `padding: 10px 12px`, кнопка с `padding: 12px 16px`: после сброса margin выравнивание даёт `align-items: center`. Разметку формы в `BoardList.tsx` не менять.

**Scale/Scope**: один ряд создания доски на экране списка. Форма уже есть в `frontend/src/BoardList.tsx`.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Чистая архитектура: домен, порты и адаптеры сервера не затрагиваются. Проходит.
- Порядок только у сервера: порядок досок и карточек не меняется. Проходит.
- Сначала падающий тест. Гонка на PostgreSQL этот срез не вызывает. Проходит, если первая задача — красный Vitest, вторая — правила, которые его зеленят.
- Один процесс и PostgreSQL, без нового сервиса. Проходит.
- Страница по `UI.md`: главная кнопка (маджента, капс) и поле остаются как в конституции. Проходит.

Повтор после модели и контрактов: новых сущностей и операций нет, те же ворота, нарушений нет.

## Project Structure

### Documentation (this feature)

```text
specs/006-center-board-create/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── board-create.md
└── tasks.md
```

### Source Code (repository root)

```text
frontend/src/styles.css
frontend/src/board-create.test.ts
frontend/src/BoardList.tsx
```

**Structure Decision**: правка в уже существующей странице `frontend/`. Разметка формы в `BoardList.tsx` остаётся (классы `board-create`, `field`, `primary-button`). Меняется `frontend/src/styles.css`. Тест — `frontend/src/board-create.test.ts`. Сервер, схема и контракт HTTP не открываются. Этот черновик ветку и worktree не создаёт.

## Complexity Tracking

Нарушений конституции нет.
