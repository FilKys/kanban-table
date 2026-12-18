# Data Model: Локальный помощник Брелло

Существующие `users`, `boards`, `columns`, `cards`, `labels`, допуск не меняются. Новые таблицы пустые после миграции.

## assistant_dialogs

| Поле | Смысл |
| --- | --- |
| id | uuid, первичный ключ |
| user_id | uuid, внешний ключ на `users.id`, каскад при удалении пользователя |
| title | varchar(200), пустая строка пока нет первой реплики |
| status | `active` или `archived` |
| board_id | uuid, внешний ключ на `boards.id`, NULL если доски нет; при удалении доски становится NULL |
| summary | text, NULL. Наружу в API не отдаётся |
| pending_action | text, NULL. JSON отложенного удаления. Наружу отдаётся только человекочитаемый вопрос в ленте |
| prompt_tokens | int, 0 по умолчанию. Токены последней посылки |
| created_at, updated_at | timestamptz |

Индекс по `(user_id, status, updated_at)`.

## assistant_entries

| Поле | Смысл |
| --- | --- |
| id | uuid |
| dialog_id | uuid, внешний ключ, каскад при удалении диалога |
| kind | `user`, `assistant`, `tool`, `marker` |
| body | text. Для маркера ровно `ранняя часть сжата` |
| tool_name | varchar, NULL если это не действие |
| tool_args | text, JSON, NULL |
| created_at | timestamptz |

Порядок ленты — `created_at`, затем id.

## Ход

Ход не отдельная таблица. Это реплика `user` и все следующие записи до следующей реплики `user`. Дословный хвост для модели — три последних таких хода. Более ранние заменяет `summary`.

## Отложенное удаление

`pending_action` хранит имя инструмента и аргументы. Пока поле не NULL, лента уже содержит вопрос. «да» исполняет и очищает поле. Иной текст очищает поле без исполнения.
