---
name: ui-testing
description: >-
  Выбор слоя UI-теста для срезов Brello: RTL/jsdom для поведения, Vitest Browser
  Mode для layout/scroll/drag. Анти-паттерны и короткий edge checklist. Читать
  из conveyor при падающем тесте страницы. Канон для ZCode — .zcode/skills/ui-testing.
---

# UI-тесты Brello

Скил этого репозитория. Копия для Cursor в корне; для ZCode канон — `.zcode/skills/ui-testing/SKILL.md` (держать содержимое совпадающим).
Конвейер ссылается на `.zcode/...` на шаге падающего теста страницы.
Не копировать Spektr-`tester` и не подменять конституцию.

## Слой по критерию

| Что доказывает критерий спеки | Слой | Инструмент |
|---|---|---|
| Клик, ввод, отказ, Escape, сеть, live-снимок, очистка поля | Поведение | Vitest + Testing Library + `userEvent` (jsdom / happy-dom) |
| Overflow, скролл внутри колонки, сдвиг страницы при drag, «внутри рамки», flex/grid на экране, узкий viewport | Геометрия | Vitest Browser Mode (реальный Chromium) |
| Чистая функция / форматтер без DOM | Unit | Vitest без DOM |
| Сквозной вход → доска → карточка по всему стеку | E2E | Только если срез явно назвал Playwright; иначе не добавлять |

JSDOM и happy-dom **не считают layout**: `getBoundingClientRect`, `scrollHeight`, flex-позиция и media query по ширине окна в них ненадёжны или нули. Layout-критерий в jsdom — ложная зелень.

Для небольшого Vite-приложения не заводить отдельный Playwright Component Testing пайплайн: layout закрывает Vitest Browser Mode. Полный Playwright E2E — только по явной задаче среза.

## Как писать

- Имя теста — сценарий пользователя и ожидаемый исход.
- Запросы: `getByRole` / label / текст. CSS-цепочки и `querySelector` по классам вёрстки — последний выход.
- Взаимодействие: `userEvent.setup()`, не сырой `fireEvent`, если доступен user-event.
- Async: `findBy*`, `waitFor` по видимому состоянию. Без `setTimeout` / `waitForTimeout` как единственного ожидания.
- Assert на то, что видит человек или что уходит по сети, не на внутренний state/props React.
- Геометрия: после mount в Browser Mode сравнить прямоугольники / `scrollTop` / отсутствие сдвига `document`/`scene`, а не содержимое файла CSS.

## Анти-паттерны

- Единственное доказательство layout = парсинг `styles.css` (`?raw`, «правило содержит `min-width: 0`»).
- Snapshot целого DOM страницы как доказательство поведения.
- Зелёный тест, который остаётся зелёным после удаления главного эффекта правки.
- Мок `getBoundingClientRect` / `scrollHeight`, чтобы «пройти» layout-тест в jsdom вместо Browser Mode.
- Второй вид тестов в том же срезе, если `tasks.md` назвал один вид (см. conveyor).

## Edge checklist (страница)

Брать из Edge Cases спеки среза. Если срез их закрывает, покрыть тестом:

- Пустой / из пробелов / длиннее предела ввод
- Double-submit / повтор во время запроса
- Обрыв сети или отказ 4xx при сохранении
- Узкий viewport (уже 960px), если критерий про край окна или ряд колонок
- Overflow / скролл внутри колонки, не всей страницы
- Drag у левого или правого края без сдвига страницы
- Второй клиент / live-снимок не ломает доску автора

Не раздувать срез: только то, что есть в спеке этого среза.

## Mutation check

1. Тест красный на текущем коде (или на намеренно сломанном эффекте).
2. Правка делает тест зелёным.
3. Временно убрать главный эффект правки → тест снова красный.
4. Вернуть правку. Без шага 3 срез страницы не сдавать.

## Related

- Конвейер: `.zcode/skills/conveyor/SKILL.md`
- Канон ZCode: `.zcode/skills/ui-testing/SKILL.md`
- Вид страницы: `UI.md`
- Конституция: `.specify/memory/constitution.md` (test-first)
