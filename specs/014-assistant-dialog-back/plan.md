# Implementation Plan: Диалог вместо списка сессий

**Branch**: `014-assistant-dialog-back` | **Date**: 2026-12-19 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/014-assistant-dialog-back/spec.md`

**Note**: This template is filled in by the `/speckit-plan` command; its definition describes the execution workflow.

## Summary

Панель помощника показывает либо список сессий, либо один диалог. Вид — уже существующий открытый диалог: пока он выбран, список, вкладки и «Новый диалог» не в дереве. В шапке справа кнопка «Вернуться» со стрелкой. Список на своей полке занимает оставшуюся высоту плиты и листается сам. Сначала падающий тест. Сервер не меняется.

## Technical Context

**Language/Version**: TypeScript, React, Vite

**Primary Dependencies**: Vitest, Testing Library, user-event. Для высоты списка — Vitest Browser Mode, он уже есть у страницы.

**Storage**: N/A

**Testing**: RTL для смены экранов (названия, «Вернуться», архив, отказ). Browser Mode для того, что список доходит до низа плиты и последняя сессия долистывается. CSS-файл как доказательство не парсить.

**Target Platform**: та же страница, правая плита помощника

**Project Type**: web-application, правка панели и `UI.md`

**Performance Goals**: смена экрана без запроса, кроме уже существующей загрузки диалога

**Constraints**: не трогать сервер, `application.yaml`, `docker-compose.yml`. Не переименовывать кнопку шапки и заголовок панели. Ветка и worktree этим черновиком не создаются.

**Scale/Scope**: `AssistantPanel.tsx`, `styles.css`, `AssistantPanel.test.tsx`, один browser-тест, абзац в `UI.md`

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Принцип I: домен и адаптеры не открываются. Проходит.
- Принцип II: порядок доски не затрагивается. Проходит.
- Принцип III: падающий тест до боевого кода. Гонка PostgreSQL этой правкой не вызывается. Проходит.
- Принцип IV: новых гонок нет. Проходит.
- Принцип V и VI: тот же процесс, хранение диалогов прежнее. Проходит.
- Страница по `UI.md`: срез дописывает правило двух экранов. Проходит.

Повтор после модели: новых сущностей хранения нет, те же ворота.

## Project Structure

### Documentation (this feature)

```text
specs/014-assistant-dialog-back/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── assistant-dialog-back.md
└── tasks.md
```

### Source Code (repository root)

```text
UI.md
frontend/src/AssistantPanel.tsx
frontend/src/styles.css
frontend/src/AssistantPanel.test.tsx
frontend/src/assistant-panel.browser.test.ts
```

**Structure Decision**: правка существующей панели. Сервер и контракт `012` не открываются. Этот черновик ветку и worktree не создаёт.

## Complexity Tracking

Нарушений конституции нет.
