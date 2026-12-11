# Implementation Plan: Доска остаётся после добавления карточки

**Branch**: `003-fix-blank-after-card` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/003-fix-blank-after-card/spec.md`

## Summary

После добавления карточки автор теряет весь экран, потому что страница подставляет тело ответа как целую доску. Ответ — карточка без колонок, следующий кадр падает, дерево страницы снимается. Второй человек получает полный снимок доски и карточку видит. Серверный контракт не меняется: после успешного создания страница заново читает доску и показывает её. Отказ оставляет прежнюю доску и текст отказа.

## Technical Context

**Language/Version**: TypeScript 5.6, React 19

**Primary Dependencies**: Vite 6, Vitest 3, существующие `frontend/src/api.ts` и `frontend/src/live.ts`. Для теста страницы — devDependency `happy-dom`

**Storage**: без изменений, PostgreSQL как в `001-brello-board`

**Testing**: Vitest. Падающий тест страницы до правки `createCard`. Серверные тесты Kotest не расширять: контракт создания карточки уже зафиксирован

**Target Platform**: страница Brello в том же процессе, что и API

**Project Type**: web-application, правка только страницы

**Performance Goals**: одно дополнительное чтение доски после успешного создания; два человека, десятки карточек

**Constraints**: `POST /api/columns/{columnId}/cards` по-прежнему отвечает карточкой, не доской. Порядок карточек назначает сервер. Коммит в `main` этим скилом не делается

**Scale/Scope**: один экран доски, добавление карточки в колонку

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Чистая архитектура: домен, сценарии и адаптеры сервера не меняются. Правка в странице. Проходит.
- Порядок только у сервера: страница не вычисляет позицию, а показывает доску, которую вернул сервер. Проходит.
- Сначала падающий тест. Гонки переноса этот срез не меняет, их PostgreSQL-набор остаётся. Проходит.
- Один процесс и PostgreSQL, без нового сервиса. Проходит.
- Стек страницы из конституции. `happy-dom` только для теста, в поставку не входит. Проходит.

Повтор после модели и контрактов: те же ворота, нарушений нет.

## Project Structure

### Documentation (this feature)

```text
specs/003-fix-blank-after-card/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── create-card.md
└── tasks.md
```

### Source Code (repository root)

```text
frontend/src/Board.tsx
frontend/src/Board.createCard.test.tsx
frontend/package.json
```

**Structure Decision**: сервер и контракт `specs/001-brello-board/contracts/http.md` не переписывать. Меняется `createCard` в `frontend/src/Board.tsx`. Git-ветку этот черновик не создаёт.

## Complexity Tracking

Нарушений конституции нет.
