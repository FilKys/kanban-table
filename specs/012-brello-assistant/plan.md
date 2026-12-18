# Implementation Plan: Локальный помощник Брелло

**Branch**: `012-brello-assistant` | **Date**: 2026-12-19 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/012-brello-assistant/spec.md`

## Summary

Обновление одного процесса Brello. Новые таблицы диалогов ссылаются на уже существующих пользователей и доски. Цикл помощника вызывает `BoardService` от имени вошедшего пользователя. Локальная модель — LM Studio, OpenAI-совместимый `POST /v1/chat/completions`. Браузер ходит только в API Brello.

## Technical Context

**Language/Version**: Kotlin, Spring Boot, JDBC, Liquibase; TypeScript, React, Vite

**Primary Dependencies**: уже подключённые Spring, Jackson, springdoc. Новый HTTP-клиент к LM Studio — `java.net.http.HttpClient`, без новой библиотеки.

**Storage**: PostgreSQL, changelog `006-assistant.yaml` после `005-board-access.yaml`

**Testing**: Kotest FreeSpec на PostgreSQL через `BrelloHttpSpec`; Vitest + Testing Library для панели

**Target Platform**: тот же `docker compose`, LM Studio на машине разработчика

**Project Type**: одно веб-приложение

**Performance Goals**: один одновременный ход модели по умолчанию; шаги ленты появляются целиком

**Constraints**: не переписывать `users` и доски; не добавлять брокер; домен без Spring и JDBC; журнал `com.brello.assistant` на INFO

**Scale/Scope**: два демо-пользователя, очередь по умолчанию 8, окно по умолчанию 16384 токена, не больше 12 вызовов на ход

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Принцип I: сценарий зависит от портов `AssistantStore`, `ModelClient`, `PromptLog`. Адаптеры в `adapter.persistence` и `adapter.assistant`.
- Принцип II: порядок по-прежнему решает `BoardService`. Помощник не пишет позиции сам.
- Принцип III: сначала падающий тест.
- Принцип IV: гонки доски не переписываются. Новые тесты помощника, которые трогают SQL, идут на PostgreSQL.
- Принцип V и VI: тот же процесс, список ожидания в памяти, миграция только вперёд.
- Живой API-документ: новый контроллер подхватывает springdoc.

После дизайна ворота те же: отдельных сервисов нет.

## Project Structure

### Documentation (this feature)

```text
specs/012-brello-assistant/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── assistant.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
backend/src/main/kotlin/com/brello/application/   # AssistantService and ports
backend/src/main/kotlin/com/brello/adapter/assistant/
backend/src/main/kotlin/com/brello/adapter/persistence/
backend/src/main/kotlin/com/brello/adapter/rest/
backend/src/main/kotlin/com/brello/adapter/realtime/  # фраза на доске
backend/src/main/resources/db/changelog/006-assistant.yaml
frontend/src/AssistantPanel.tsx
frontend/src/App.tsx
frontend/src/Board.tsx
frontend/src/styles.css
```

**Structure Decision**: один репозиторий, как в `ARCHITECTURE.md`.

## Design

### Миграция

`006-assistant.yaml` только создаёт таблицы. Внешние ключи на `users.id` и `boards.id`. Никаких `update` и `delete` по старым таблицам. Сиды не трогать.

`board_id` при удалении доски становится NULL (`onDelete: SET NULL`), чтобы архив диалога пережил удаление доски человеком. Удаление пользователя каскадом снимает его диалоги. Пользователей продукт не удаляет.

### Диалоги

Пути не пересекаются с `POST /api/session`:

- `GET /api/assistant/dialogs?archived=false|true`
- `POST /api/assistant/dialogs` создаёт пустой диалог текущего пользователя
- `GET /api/assistant/dialogs/{id}` — лента, шкала, состояние хода
- `POST /api/assistant/dialogs/{id}/archive`
- `POST /api/assistant/dialogs/{id}/restore`
- `POST /api/assistant/dialogs/{id}/messages` с `{ "text": "..." }`

Чужой id — 404. Пустой текст — 400.

Первая непустая реплика становится заголовком, если заголовок ещё пуст.

`POST .../messages` ставит ход в очередь и сразу возвращает состояние. Клиент опрашивает `GET` диалога, пока `turn` не `idle`. Готовые записи ленты уже лежат в ответе.

### Очередь

`AssistantGate` в памяти процесса.

Переменные, значения по умолчанию в `application.yaml`, те же ключи в `docker-compose.yml` у сервиса `app`:

- `BRELLO_AI_BASE_URL` — `http://localhost:1234/v1` на хосте, в контейнере `http://host.docker.internal:1234/v1`
- `BRELLO_AI_MODEL` — id модели в LM Studio, по умолчанию `qwen3.6-35b-a3b`
- `BRELLO_AI_MAX_CONCURRENT` — `1`
- `BRELLO_AI_QUEUE_LIMIT` — `8`
- `BRELLO_AI_CONTEXT_TOKENS` — `16384`

Перед постановкой в очередь клиент проверяет, что TCP к базе URL открывается. Не открывается — ход не создаётся, `turn` = `unavailable`. Очередь длиннее лимита — `turn` = `rejected`, место не занимается.

Пока слотов нет, `turn` = `queued` и есть `position`, начиная с 1. Когда слот получен, `turn` = `running`. После конца хода `turn` = `idle`.

### Модель

Тело chat completions: `model`, `messages`, `tools`, `temperature` 0.2. Поле `chat_template_kwargs` или эквивалент LM Studio с `enable_thinking: false`, если шлюз это принимает. Если шлюз отвергает лишнее поле, повтор без него. Разбор ответа: `choices[0].message.content` и `tool_calls`. `usage.prompt_tokens` кормит шкалу.

Порт `ModelClient`. В тестах — заготовка, которая отдаёт заранее заданные ответы и считает обращения.

Системный текст на русском: ты Брелло, по-английски Brello, отвечай на языке человека, доску меняй только инструментами, чужие доски недоступны. Если у диалога есть текущая доска, в системный текст входят её id и название. Если есть сводка, она идёт отдельным сообщением перед дословным хвостом.

### Инструменты

Имена и вызовы `BoardService` от `userId` владельца диалога:

- `list_boards`, `read_board`, `create_board`, `rename_board`
- `create_column`, `rename_column`, `move_column`
- `create_card`, `patch_card`, `move_card`
- `list_labels`, `create_label`, `attach_label`, `detach_label`
- `list_users`

Сразу. Каждый успешный вызов пишет шаг в ленту и рассылает снимок, потому что `BoardService` уже зовёт `BoardBroadcaster`.

Удаление `delete_board`, `delete_column`, `delete_card`, `delete_label` не вызывается. В диалог пишется вопрос, в строку диалога — отложенный вызов JSON. Ход на этом останавливается. Следующая реплика, у которой текст после обрезки пробелов равен `да` в любом регистре, выполняет отложенный вызов и очищает его. Иной текст очищает отложенный вызов, пишет что удаление отменено, и обрабатывается как новая просьба.

Неизвестное имя инструмента не вызывается. В ленту пишется отказ, модели возвращается ошибка инструмента.

Новая доска человека через старый `POST /api/boards` по-прежнему получает `BoardRules.DEFAULT_COLUMNS`. Помощник после `create_board` переименовывает и добавляет колонки отдельными вызовами. После успешного `create_board` диалог запоминает id доски, а ответ `GET` содержит `openBoardId`, чтобы страница переключила вид.

На время `running`, если есть текущая доска, сокет доски получает сообщение `{"type":"assistant","active":true}`. В конце хода — `active:false`. Страница показывает «Это делает Брелло», пока `active` истинно. Снимок доски не меняет форму.

Предел хода — 12 ответов модели с вызовами. На 13-м в ленту пишется, что ход упёрся в предел, и цикл останавливается.

### Окно

Доля = `prompt_tokens / BRELLO_AI_CONTEXT_TOKENS`. Хранится на диалоге как целые `promptTokens` и отдаётся вместе с пределом.

Если доля ≥ 0.8 и в контексте модели есть ходы старше трёх последних, до следующего вызова модели выполняется сжатие. В модель уходит отдельная просьба Summarize: цель, id и названия уже созданных досок, колонок и карточек, что не сделано. Ответ пишется в `summary`. В ленту — запись-маркер с текстом «ранняя часть сжата». Человеку поле `summary` не отдаётся.

Хвост — три последних хода. Ход — реплика человека и все записи помощника до следующей реплики человека.

Если доля ≥ 0.8, а ходов старше хвоста нет, сжатие не вызывается. В ленту пишется, что окно занято правилами, ход останавливается.

### Журнал

Порт `PromptLog`. Адаптер пишет в SLF4J, логгер `com.brello.assistant`, уровень INFO. Одна запись на посылку и одна на ответ: id диалога, логин, id хода, направление `request`, `response`, `tool_result` или `compact`, затем тело как ушло или пришло. Пароль в эти тела не подставляется.

### Страница

`AssistantPanel` на списке и на доске. Кнопка «Брелло» в `top-bar-actions` перед снегом. Панель закрыта по умолчанию. Опрос `GET` диалога, пока `turn` не `idle`, не чаще двух раз в секунду. При `openBoardId` страница вызывает уже существующий переход к доске. Стили только токенами из `UI.md`.

## Complexity Tracking

Отдельной сложности сверх принципа VI нет. Список ожидания не выносится из процесса.
