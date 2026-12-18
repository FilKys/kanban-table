# Research: Шапка BRELLO AI

## Decision: extra padding только под шапкой

**Decision**: Убрать `padding-right: calc(32px + 360px + 16px)` с `.scene-app.has-assistant`. Тот же отступ повесить на содержимое под `.top-bar` (список досок / вид доски), чтобы шапка осталась на полной ширине сцены. Панель по-прежнему `position: fixed; top: 88px; right: 32px`.

**Rationale**: Сейчас padding сжимает всю сцену, включая шапку, и правая группа уезжает влево. Панель уже начинается под шапкой.

**Alternatives considered**: Сдвигать `right` панели и оставлять padding сцены — шапка всё равно сужается. Абсолютно фиксировать кнопки — ломает перенос на узком окне.

## Decision: размеры кнопок не унифицировать

**Decision**: Не копировать padding/font «Выйти» на снег и «BRELLO AI» и наоборот. Меняется только текст кнопки помощника.

**Rationale**: Явный отказ человека. Шире станет только подпись «BRELLO AI».

**Alternatives considered**: Общий min-height трёх кнопок — отвергнут.

## Decision: отдельный яркий пульс, не edge-pulse плиты

**Decision**: `@keyframes` ~1.6s ease-in-out infinite на `.assistant-toggle:not([aria-pressed='true'])`: пик `box-shadow` циан+маджента непрозрачность ~0.7–0.9, вспышка `border-color` и `color`. Минимум цикла — обычная тихая кнопка. `aria-pressed='true'` — текущее статичное свечение. `prefers-reduced-motion: reduce` — `animation: none`. Без `transform`.

**Rationale**: `edge-pulse` плиты слишком тихий и длинный (4s). Нужно привлекать внимание. `transform` сдвинет layout.

**Alternatives considered**: Только opacity — кнопка «гаснет» и кажется сломанной. Бегущая обводка вокруг трёх кнопок — не просили.
