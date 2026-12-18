# Контракт помощника

Все пути требуют входную сессию, как остальные `/api/**`. Чужой диалог и неизвестный id — 404 и `{"message":"..."}`. Ошибки полей — 400 в той же форме, что у доски.

Тело списка и одного диалога:

```json
{
  "id": "uuid",
  "title": "Создай доску test-test",
  "status": "active",
  "boardId": "uuid-or-null",
  "openBoardId": "uuid-or-null",
  "promptTokens": 1200,
  "contextTokens": 16384,
  "turn": "idle",
  "position": null,
  "entries": [
    {"id": "uuid", "kind": "user", "body": "текст", "toolName": null},
    {"id": "uuid", "kind": "tool", "body": "колонка переименована", "toolName": "rename_column"},
    {"id": "uuid", "kind": "marker", "body": "ранняя часть сжата", "toolName": null}
  ]
}
```

`summary` в этом теле нет. `openBoardId` заполнен, когда последний успешный `create_board` ещё не был показан странице; после `GET` сервер считает его показанным и дальше отдаёт null, пока не создана новая доска. `turn`: `idle`, `queued`, `running`, `unavailable`, `rejected`. `position` — число с 1, только при `queued`.

`contextTokens` — настроенный предел окна, знаменатель шкалы.

## Методы

- `GET /api/assistant/dialogs?archived=false` — свои рабочие диалоги, новые сверху. `archived=true` — архив. Без параметра — рабочие.
- `POST /api/assistant/dialogs` — создаёт пустой рабочий диалог, 201.
- `GET /api/assistant/dialogs/{id}` — один свой диалог.
- `POST /api/assistant/dialogs/{id}/archive` — статус архива, 200, тело диалога.
- `POST /api/assistant/dialogs/{id}/restore` — снова рабочий, 200.
- `POST /api/assistant/dialogs/{id}/messages` — тело `{ "text": "..." }`. Пустая строка — 400. Ответ 200 с телом диалога и уже выставленным `turn`. Доска от этого запроса сама не меняется, пока ход не дойдёт до инструмента. Ход доигрывает после ответа.

Архив и возврат не меняют доски и не меняют `users`.

## Сокет доски

Помимо существующего `snapshot` страница принимает:

```json
{"type":"assistant","active":true}
```

`active: false` снимает фразу. Форма `snapshot` прежняя.

## Инструменты модели

Аргументы JSON.

- `list_boards` без аргументов
- `read_board` `{ "boardId": "uuid" }`
- `create_board` `{ "name": "test-test" }`
- `rename_board` `{ "boardId": "uuid", "name": "..." }`
- `create_column` `{ "boardId": "uuid", "name": "готово" }`
- `rename_column` `{ "columnId": "uuid", "name": "оценка" }`
- `move_column` `{ "columnId": "uuid", "index": 0 }`
- `create_card` `{ "columnId": "uuid", "title": "...", "description": "" }`
- `patch_card` `{ "cardId": "uuid", "title": null, "description": null, "assigneeId": "uuid-or-null" }` — отсутствующее поле не меняется, `assigneeId: null` снимает исполнителя
- `move_card` `{ "cardId": "uuid", "columnId": "uuid", "index": 0 }`
- `list_labels` без аргументов
- `create_label` `{ "name": "...", "color": "cyan" }` — цвет из cyan, magenta, green, amber
- `attach_label` `{ "cardId": "uuid", "labelId": "uuid" }`
- `detach_label` `{ "cardId": "uuid", "labelId": "uuid" }`
- `list_users` без аргументов
- `delete_board` `{ "boardId": "uuid" }` — только после «да»
- `delete_column` `{ "columnId": "uuid" }` — только после «да»
- `delete_card` `{ "cardId": "uuid" }` — только после «да»
- `delete_label` `{ "labelId": "uuid" }` — только после «да»

Результат инструмента, который уходит модели, — JSON одной строки, не весь снимок доски. В журнал пишется то же тело.

Успех `create_board`, `read_board`, `rename_board`, `create_column`, `rename_column`, `move_column`, `delete_column`:

```json
{"boardId":"uuid","name":"test-test","columns":[{"id":"uuid","name":"Сделать"}]}
```

Успех карточки: `{"cardId":"uuid","title":"...","columnId":"uuid"}`. Список досок: `{"boards":[{"id":"uuid","name":"..."}]}`. Список людей: `{"users":[{"id":"uuid","displayName":"Альфа"}]}`. Ошибка инструмента: `{"error":"текст"}`. Вопрос перед удалением модели не отправляется как успешный результат: ход останавливается, в ленте вопрос.
