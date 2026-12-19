# Контракт: поиск карточек

Дополнение к `specs/012-brello-assistant/contracts/assistant.md`. HTTP-ручек нет.

## Инструменты доски

`read_board` и `create_board` остаются как в контракте 012: `boardId`, `name`, `columns` с `id` и `name`. Ключа карточек в этих ответах нет.

## Инструмент search_cards

Обязательный аргумент `query`. Необязательный `boardId`. Пустой и пробельный запрос возвращают пустой массив и не зовут ошибку.

```json
{
  "cards": [
    {
      "cardId": "uuid",
      "title": "Степа приложения",
      "description": "",
      "index": 0,
      "boardId": "uuid",
      "boardName": "доска",
      "columnId": "uuid",
      "columnName": "Сделать",
      "assigneeId": null,
      "labels": [{ "id": "uuid", "name": "срочно", "color": "amber" }]
    }
  ]
}
```

Совпадение — подстрока без учёта регистра в названии или описании. Одна карточка один раз. Имена меток, колонок и людей не ищутся. `boardId` сужает поиск до этой доски. Нет допуска — прежняя ошибка инструмента, не исключение наружу. Без `boardId` — все доступные доски. `move_card` свои аргументы не меняет: `cardId`, `columnId`, `index`.
