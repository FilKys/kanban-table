# Контракт вида: шапка BRELLO AI

Внешнего HTTP нет. Поведение панели и ленты — `specs/012-brello-assistant/contracts/assistant.md`. Этот файл — вид шапки.

## Подписи

- Кнопка `.assistant-toggle`: текст `BRELLO AI`.
- Заголовок панели и доступное имя панели: `BRELLO AI`.
- Над колонками: `Это делает Брелло` без изменений.

## Геометрия

- Открытая панель не меняет `getBoundingClientRect().top` и `.right` у `.assistant-toggle`, `.snow-toggle` в шапке и `.logout-button` в шапке (допуск как у существующих тестов шапки).
- Extra отступ справа при открытой панели — у контента под `.top-bar`, не у самой шапки.

## Пульс

- Закрытая панель, нет `prefers-reduced-motion`: у `.assistant-toggle` идёт заметная анимация свечения.
- Открытая панель (`aria-pressed='true'`) или уменьшенное движение: анимации нет.
