# HTTP

Базовый префикс `/api`. Кроме входа, выхода и `/api/health`, нужен вошедший человек. Тело — JSON. Ошибка валидации и неизвестный id — `400` или `404` с телом `{"message":"<короткий текст>"}`. Чужой запрос без входа — `401`.

Имена полей в JSON — camelCase.

## Сессия

`POST /api/session`

```json
{ "login": "alfa", "password": "alfa" }
```

`204` и кука сессии. Неверная пара — `401`.

`DELETE /api/session` — `204`, кука закрыта.

`GET /api/me` — `200`:

```json
{ "id": "<uuid>", "login": "alfa", "displayName": "Альфа" }
```

Кука сессии `httpOnly`, `SameSite=Lax`. Изменяющий запрос страницы передаёт CSRF-заголовок, который приложение отдаёт кукой для скрипта.

## Здоровье и описание операций

`GET /api/health` — `200` `{"status":"up"}`, без входа.

Живая страница описания операций открывается у запущенного приложения без входа. Путь страницы — `/swagger-ui.html`.

## Доски

`GET /api/boards` — `200` массив `{id, name, revision}` в порядке создания.

`POST /api/boards` `{name}` — `201` доска и три колонки без карточек.

`PATCH /api/boards/{id}` `{name}` — `200`.

`DELETE /api/boards/{id}` — `204`.

`GET /api/boards/{id}` — `200`:

```json
{
  "id": "<uuid>",
  "name": "Релиз",
  "revision": 3,
  "columns": [
    {
      "id": "<uuid>",
      "name": "Сделать",
      "position": 0,
      "cards": [
        {
          "id": "<uuid>",
          "title": "Собрать контракт",
          "description": "",
          "position": 0,
          "assigneeId": "<uuid или null>",
          "labelIds": ["<uuid>"]
        }
      ]
    }
  ]
}
```

Колонки и карточки внутри них отсортированы по `position`. Query:

- `assignee=<uuid>` — только этот исполнитель;
- `assignee=none` — только без исполнителя;
- повтор `label=<uuid>` — хотя бы одна из меток.

Без этих параметров возвращаются все карточки. Колонки без подходящих карточек остаются в ответе с пустым `cards`.

## Колонки

`POST /api/boards/{boardId}/columns` `{name}` — `201`, колонка в конце.

`PATCH /api/columns/{id}` `{name}` — `200`.

`POST /api/columns/{id}/move` `{index}` — `200`, полный снимок доски. Индекс зажимается в допустимый диапазон.

`DELETE /api/columns/{id}` — `204`.

## Карточки

`POST /api/columns/{columnId}/cards` `{title, description?}` — `201`, карточка в конце колонки, без исполнителя и меток. Описание по умолчанию `""`.

`PATCH /api/cards/{id}` — любое подмножество полей `title`, `description`, `assigneeId`. `assigneeId: null` снимает исполнителя. Позиция и колонка не меняются. `200` и карточка.

`POST /api/cards/{id}/move` `{columnId, index}` — `200` и полный снимок доски.

`DELETE /api/cards/{id}` — `204`.

`POST /api/cards/{id}/labels` `{labelId}` — `204`. Повтор той же метки — `204` и одна связь.

`DELETE /api/cards/{id}/labels/{labelId}` — `204`.

## Метки

`GET /api/labels` — `200` массив `{id, name, color}`.

`POST /api/labels` `{name, color}` — `201`. Повтор имени — `400`. Цвет вне четырёх значений — `400`.

`DELETE /api/labels/{id}` — `204`.
