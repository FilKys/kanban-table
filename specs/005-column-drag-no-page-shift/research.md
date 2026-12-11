# Research: Страница не уезжает при переносе колонки

## Decision: ограничить autoScroll рядом колонок

**Decision**: На `DndContext` в `frontend/src/Board.tsx` задать `autoScroll` с `canScroll`, который возвращает true только если у элемента есть класс `columns-row`. Функцию вынести (рядом с `Board` или в маленький модуль), чтобы тест вызывал её напрямую.

**Rationale**: `@dnd-kit` по умолчанию автоскроллит всех scrollable-предков активного элемента. Среди них оказывается `.scene` (`overflow-x: hidden` + выходящий за края `::before`), и программный `scrollLeft` сдвигает всю страницу. Ряд `.columns-row` с `overflow-x: auto` — единственный нужный автоскролл по `UI.md`. Фильтр по классу отсекает `.scene` и `document`.

**Alternatives considered**: Отключить `autoScroll` полностью. Тогда ряд колонок при переносе к краю не листается, что хуже `UI.md`. `DragOverlay` и modifiers (`restrictToParentElement`). Симптом закрывается без перестройки DnD; лишняя сложность не нужна.

## Decision: `overflow-x: clip` у `.scene`

**Decision**: В `frontend/src/styles.css` у `.scene` заменить `overflow-x: hidden` на `overflow-x: clip`. Сетка `::before` по-прежнему обрезается; элемент не становится scroll-контейнером для программного скролла.

**Rationale**: `hidden` в паре с `overflow-y: visible` в браузере даёт scrollable; dnd-kit и будущие библиотеки снова могут крутить `.scene`. `clip` обрезает без scrollport. Вместе с `canScroll` это закрывает и колонку, и карточку (общая причина).

**Alternatives considered**: Оставить только `canScroll`. Достаточно для dnd-kit сейчас, но `.scene` остаётся уязвимым scroll-контейнером. Обернуть сетку в отдельный слой с clip. Больше разметки при том же эффекте на сцене.

## Decision: падающие тесты без pointer DnD

**Decision**: Vitest: (1) raw CSS — у `.scene` есть `overflow-x: clip`, нет `overflow-x: hidden`, по образцу `frontend/src/inline-form.test.ts`; (2) unit на `canScroll` — true только для элемента с классом `columns-row`. До правки кода оба красные.

**Rationale**: Конституция требует сначала падающий тест. Симуляция pointer + autoScroll в jsdom хрупкая и не ловит CSS scrollport. Два узких теста покрывают оба решения плана.

**Alternatives considered**: Playwright у края окна. Его нет в стеке среза; ручная проверка остаётся в quickstart. Читать только CSS без `canScroll`. Не ловит регрессию, если кто-то уберёт фильтр с `DndContext`.
