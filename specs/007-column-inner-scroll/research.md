# Research: Скролл карточек внутри колонки

## Decision: запирать только открытую доску

**Decision**: В `frontend/src/App.tsx` у `<main className="scene scene-app">` добавлять класс `scene-board`, только когда `view.kind === 'board'`. Вход (`login-scene`) и список досок класс не получают.

**Rationale**: Спека запирает страницу на открытой доске и оставляет прежний лист входа и списка. Общий `.scene` с `overflow-x: hidden` из-за сетки `::before` уже делает страницу прокручиваемой; менять его здесь значило бы задеть вход и список и пересечься со срезом `005-column-drag-no-page-shift`.

**Alternatives considered**: `overflow: clip` на все `.scene`. Закроет и список досок, что спека запрещает. Класс на `.board-view` без сцены: шапка «Brello» останется вне цепочки высоты, и страница всё ещё сможет вырасти из-за сетки сцены.

## Decision: сцена доски ровно по окну и не scroll-контейнер

**Decision**: У `.scene-board` после `.scene-app` задать `height: 100dvh`, `max-height: 100dvh`, `min-height: 0`, `overflow: clip`, `display: flex`, `flex-direction: column`, `padding-bottom: 24px`.

**Rationale**: `overflow-x: hidden` у `.scene` в паре с вертикальной `visible` вычисляется в прокрутку, а `::before` (`inset: -40%`, `rotateX`) раздувает её. `overflow: clip` обрезает сетку и не создаёт scrollport, поэтому страница и перенос не крутят сцену. `min-height: 0` снимает `min-height: 100vh` у `.scene`, иначе при более высоком `vh`, чем `dvh`, минимум побеждает и страница снова выше окна. Нижний padding `.scene-app` сейчас `56px` и оставляет пустую полосу; `24px` совпадает с верхним отступом сцены.

**Alternatives considered**: `overflow: hidden` вместо `clip`. Прячет сетку, но оставляет scroll-контейнер, и перенос снова может крутить сцену. `100vh` без `dvh`. На окне с динамической полосой низ колонок не доходит до видимого края. Запереть `body`. Тогда не пролистается и список досок.

## Decision: высота до ряда, лист только у списка карточек

**Decision**: Под `.scene-board`:

- `.board-view`: `flex: 1 1 auto`, `min-height: 0`, `display: flex`, `flex-direction: column`;
- `.columns-row`: `flex: 1 1 auto`, `min-height: 0`, `align-items: stretch`, `overflow-y: hidden` (горизонтальный `overflow-x: auto` уже у `.columns-row`);
- `.column`: `display: flex`, `flex-direction: column`, `min-height: 0`, без `overflow`;
- прямые `.column-head` и `.column > .inline-form`: `flex: 0 0 auto`;
- `.card-list`: `flex: 1 1 auto`, `min-height: 0`, `overflow-y: auto`.

`DndContext` и `SortableContext` — провайдеры контекста без узла в DOM, поэтому `.columns-row` остаётся потомком `.board-view` и высоту получает. `frontend/src/Board.tsx` не менять.

**Rationale**: Колонки сейчас короче окна, потому что ряд выравнивает их по верху содержимого. Растяжение ряда до остатка высоты под шапкой, фильтром и баннером доводит колонки до низа. Лист на `.card-list` оставляет шапку колонки и «Добавить» на месте. `overflow: hidden` на `.column` обрежет отметку фокуса «Добавить» — это запрет среза `002-fit-add-button`. Фраза «Ничего не найдено» стоит в разметке после ряда и как сосед flex забирает свою высоту, ряд получает остаток, страница не растёт.

**Alternatives considered**: Листать всю колонку, включая шапку и «Добавить». Спека требует, чтобы они оставались на экране. Обёртка вокруг ряда в `Board.tsx`. Лишний узел при том, что провайдеры и так не встают в DOM.

## Decision: автоскролл переноса не сужать до ряда

**Decision**: `autoScroll.canScroll` в этом срезе не задавать. Сцена доски с `overflow: clip` не scroll-контейнер. Ряд с `overflow-x: auto` и список с `overflow-y: auto` остаются теми, кого библиотека переноса может крутить.

**Rationale**: FR-008: перенос не сдвигает страницу, ряд может долистаться вбок, список карточек — вниз. Фильтр «только `columns-row`» из черновика `005` отрезал бы вертикальный лист списка. Пока этого фильтра в коде нет, здесь его не добавлять. Если `005` войдёт раньше и оставит только ряд, фильтр надо расширить и на `.card-list` отдельной правкой, не в этом черновике.

**Alternatives considered**: Сразу поставить `canScroll` на `.columns-row` и `.card-list`. Закрывает будущий конфликт, но меняет перенос шире спеки и дублирует незакрытый срез `005`.

## Decision: падающий тест по сырым файлам

**Decision**: Vitest в `frontend/src/column-scroll.test.ts` по образцу `frontend/src/inline-form.test.ts`. До правки красный: в CSS ещё нет блока `.scene-board` с `height: 100dvh` и `overflow: clip`, нет `overflow-y: auto` у `.scene-board .card-list`, а в `frontend/src/App.tsx` нет `scene-board`. Отдельная проверка: тело `.scene-board .column` не содержит `overflow`.

**Rationale**: Конституция требует сначала падающий тест. jsdom не измеряет высоту окна и scrollport сетки. Контракт объявлений ловит и замок страницы, и лист карточек, и запрет `overflow` на колонке.

**Alternatives considered**: Playwright на высоту колонки. Его нет в стеке среза; глазами остаётся quickstart. Только CSS без проверки класса в `App.tsx`. Стили тогда можно забыть повесить на доску, и тест останется зелёным.
