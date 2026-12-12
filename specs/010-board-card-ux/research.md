# Research: Шапка доски и удаление карточки с плиты

## Decision: выровнять `.board-head` по центру высоты

**Decision**: У `.board-head` заменить `align-items: baseline` на `align-items: center`. У `.board-head .section-title` обнулить `margin`. Глобальный `.section-title { margin: 0 0 12px }` на списке досок не трогать.

**Rationale**: Baseline совмещает крупные капс-буквы названия с мелкой моно-кнопкой по линии шрифта, не по блоку. Нижний отступ заголовка списка внутри flex поднимает название относительно кнопки. Тот же приём, что у `.board-create` в срезе `006`.

**Alternatives considered**: Трогать глобальный margin `.section-title` — сломает список досок. Менять разметку `Board.tsx` — не нужно, если flex центрирует.

## Decision: удаление только на плите, подтверждение на плите

**Decision**: Убрать кнопку `×` из `SortableCard`. В `CardSheet` добавить «Удалить». Первое нажатие открывает вопрос на плите; «Подтвердить» вызывает существующий `DELETE /api/cards/{id}` (через колбэк доски); «Отмена» сбрасывает вопрос. `window.confirm` не использовать.

**Rationale**: Спека запрещает системный диалог. Удаление уже есть на доске; меняется место и согласие.

**Alternatives considered**: `window.confirm` — ломает тон `UI.md` и browser-тесты. Оставить крестик в колонке плюс плиту — случайное удаление остаётся.

## Decision: краснение через `:hover` отдельным классом

**Decision**: Кнопка удаления — тихая по виду в покое, класс вроде `.danger-button` с `:hover` (рамка и цвет текста красные, не циан и не маджента главной). Цвет отказа — явный красный, не `#ff2bd6`.

**Rationale**: Пользователь просил «краснеть». Циан тихой кнопки и маджента главной уже заняты.

**Alternatives considered**: Менять все `.quiet-button:hover` — заденет «Закрыть» и «К списку досок».

## Decision: слои тестов

**Decision**: US1 и hover US2 — Vitest Browser Mode, `getBoundingClientRect` / computed color, без парсинга CSS как единственного доказательства. Поведение удаления (нет кнопки в колонке, первый клик, отмена, подтверждение, отказ сети) — Vitest + Testing Library в happy-dom.

**Rationale**: Конституция и `.zcode/skills/ui-testing/SKILL.md`: геометрия не в jsdom.

**Alternatives considered**: Парсинг `styles.css?raw` как в `006` — анти-паттерн для layout.
