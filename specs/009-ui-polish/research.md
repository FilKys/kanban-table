# Research: Вид страницы как у short-form

## Decision: тихое «Создать» от текста поля

**Decision**: В `frontend/src/BoardList.tsx` сделать поле названия контролируемым и ставить `disabled` на «Создать», когда `creating` или `name.trim() === ''`. Правило `.primary-button:disabled { opacity: 0.45 }` уже есть.

**Rationale**: Сейчас `disabled` только при `creating`, пустой submit молча выходит. Тихое состояние в `UI.md` — непрозрачность 0.45.

**Alternatives considered**: Класс без `disabled` — кнопка остаётся в фокусе и выглядит кликабельной для вспомогательных технологий. Проверка только на submit — визуал не меняется.

## Decision: фон копировать со `.stage` short-form

**Decision**: В `frontend/src/styles.css` у `.login-scene, .scene` взять фон, `::before` и `::after` из `/Users/kfs/IdeaProjects/homework/short-form/frontend/src/styles.css` у `.stage`: радиальное свечение мадженты, линейный `#05020a → #0a0414 → #12041c`, сетка в нижних 55% с маской, `perspective(380px) rotateX(62deg)`, виньетка и сканлайны, дрейф 14s. У сцены доски оставить `overflow: clip`, не `hidden` short-form.

**Rationale**: `UI.md` запрещает подбирать оттенки на глаз. `overflow: hidden` на сцене снова сделает её scroll-контейнером (срез `007` / `005`).

**Alternatives considered**: Подправить только стопы градиента. Сетка и виньетка всё равно другие. Копировать `overflow: hidden` — сломает горизонтальный лист и перенос.

## Decision: снег как компонент short-form

**Decision**: Перенести `Snow.tsx` и CSS `.snow` / `.flake` / `@keyframes snowfall` / `.snow-toggle`. Состояние в `App`. На входе toggle absolute правый верх. На списке и доске — в `.top-bar` слева от «Выйти». `prefers-reduced-motion` гасит спавн, как в исходнике.

**Rationale**: Пользователь явно попросил снег как у short-form. `UI.md` раньше запрещал снег — этот срез переписывает запрет.

**Alternatives considered**: Только CSS без компонента — нет спавна и снятия хлопьев. Toggle поверх «Выйти» — конфликт с FR-011.

## Decision: растянуть шапку и вид, лист только у ряда

**Decision**: У `.scene-board` `align-items: stretch`. У `.scene-board .board-view` `min-width: 0`. У `.scene-board .columns-row` `padding-inline: 32px` (как горизонтальный padding сцены). Класс `.columns-row` и `overflow-x: auto` не переименовывать (`canScroll`).

**Rationale**: `align-items: safe center` у `.scene` сжимает шапку и доску по содержимому; ряд шире окна, `overflow: clip` обрезает, внутренний скролл не включается.

**Alternatives considered**: Скроллить `.scene` — запрещено срезами переноса. Убрать clip — сетка раздует страницу.

## Decision: шапка сеткой, логотип по центру

**Decision**: `.top-bar` на всю ширину, `align-items: center`, три колонки (`1fr auto 1fr`): слева пусто, центр «Brello», справа снег + «Выйти». Одинаково для списка и доски.

**Rationale**: `margin-left: auto` у кнопки рядом с заголовком уводит «Brello» влево на списке. На доске сжатая шапка центрирует весь блок вместе с «Выйти».

**Alternatives considered**: Абсолютный «Выйти» без сетки — риск наезда на баннер ошибки выхода. Оставить сжатую шапку на доске — список и доска снова разные.

## Decision: геометрию проверять в Browser Mode

**Decision**: Поведение «Создать» и снега — Vitest + Testing Library. Фон, скролл ряда, центр «Brello» и положение «Выйти» — Vitest Browser Mode. Если пакета нет — добавить в `frontend/package.json`.

**Rationale**: Скил `ui-testing`: jsdom не считает layout. Парсинг `styles.css?raw` как единственное доказательство запрещён.

**Alternatives considered**: Только raw CSS, как в `column-scroll.test.ts`. Не доказывает, что скролл реально включается.
