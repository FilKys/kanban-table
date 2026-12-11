# Tasks: Доска Brello

**Input**: Design documents from `/specs/001-brello-board/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: обязательны. Конституция требует падающий тест до боевого кода и четыре гонки на PostgreSQL.

**Organization**: фазы по историям спеки. Код пишет ZCode, не автор спеки. Срез — `.worktrees/<срез>/`, ветка `feat/<срез>`, pull request в `main`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно параллельно (разные файлы, нет зависимости от незаконченного)
- **[Story]**: история из spec.md

## Phase 1: Setup

**Purpose**: каркас каталогов без поведения доски

- [x] T001 Создать Gradle-модуль в `backend/build.gradle.kts` и `settings.gradle.kts`: Kotlin 2.1, Java 21, Spring Boot 3.4, JDBC, Liquibase, Security, WebSocket, springdoc, Jackson Kotlin, ktlint, Kotest, Testcontainers
- [x] T002 [P] Создать страницу в `frontend/package.json`, `frontend/vite.config.ts`, `frontend/tsconfig.json`, `frontend/index.html`: React 19, Vite 6, Vitest 3, TypeScript 5.6
- [x] T003 [P] Описать запуск в `docker-compose.yml` и `Dockerfile`: PostgreSQL 16, том `brello-data`, приложение на 8080, сборка страницы внутри образа
- [x] T004 [P] Добавить `.github/workflows/ci.yml`: ktlint, тесты backend, eslint, `tsc` и vitest frontend
- [x] T005 [P] Включить ktlint в `backend/build.gradle.kts` и eslint в `frontend/eslint.config.js`

---

## Phase 2: Foundational

**Purpose**: процесс стартует, схема пользователей есть, досок ещё нет

**⚠️ CRITICAL**: истории не начинаются, пока фаза не зелёная

- [x] T006 Написать падающий тест `GET /api/health` → `{"status":"up"}` в `backend/src/test/kotlin/com/brello/adapter/rest/HealthSpec.kt`
- [x] T007 Поднять приложение в `backend/src/main/kotlin/com/brello/BrelloApplication.kt` и `backend/src/main/resources/application.yaml` с JDBC на PostgreSQL
- [x] T008 Завести changelog в `backend/src/main/resources/db/changelog/db.changelog-master.yaml` и таблицу пользователей по `data-model.md` в `backend/src/main/resources/db/changelog/001-users.yaml`
- [x] T009 Отдать `GET /api/health` из `backend/src/main/kotlin/com/brello/adapter/rest/HealthController.kt` и страницу springdoc на `/swagger-ui.html` без входа
- [x] T010 Пустые пакеты `domain`, `application`, `adapter.rest`, `adapter.persistence`, `adapter.realtime`, `config` под `backend/src/main/kotlin/com/brello/`

**Checkpoint**: `docker compose up` поднимает базу и приложение, здоровье отвечает, описания операций открываются

---

## Phase 3: User Story 1 — Вход (Priority: P1)

**Goal**: Альфа и Бета входят паролем, неверный пароль не пускает, перезапуск хранит учётки

**Independent Test**: `POST /api/session` с `alfa`/`alfa` даёт 204, с чужим паролем 401, без входа `GET /api/boards` даёт 401

- [x] T011 [US1] Написать падающий тест входа в `backend/src/test/kotlin/com/brello/adapter/rest/SessionSpec.kt`: верный пароль 204, неверный 401, без входа список досок 401
- [x] T012 [US1] Положить сид двух пользователей один раз в `backend/src/main/resources/db/changelog/002-seed-users.yaml`: login `alfa` и `beta`, имена «Альфа» и «Бета», BCrypt, предусловие «ноль пользователей»
- [x] T013 [US1] Открыть сессию кукой в `backend/src/main/kotlin/com/brello/config/SecurityConfig.kt` и `backend/src/main/kotlin/com/brello/adapter/rest/SessionController.kt` по `contracts/http.md`
- [x] T014 [US1] Нарисовать только экран входа в `frontend/src/Login.tsx` и токены в `frontend/src/styles.css` по `UI.md`: плита до 520px, пароли на плите, отказ — баннер мадженты

**Checkpoint**: вход по quickstart, досок нет

---

## Phase 4: User Story 2 — Доски, колонки, карточки (Priority: P2)

**Goal**: создание, правка, удаление, фильтр, демо из 22 карточек

**Independent Test**: новая доска имеет колонки «Сделать», «В работе», «Готово»; фильтр исполнителя и меток совпадает с `data-model.md`; удаление доски забирает содержимое

- [x] T015 [US2] Написать падающий тест в `backend/src/test/kotlin/com/brello/adapter/rest/BoardSpec.kt`: создание доски возвращает три колонки с этими именами; пустое имя и имя доски длиннее 120 символов не сохраняются; удаление доски удаляет колонки и карточки
- [x] T016 [P] [US2] Написать падающий тест в `backend/src/test/kotlin/com/brello/adapter/rest/CardFilterSpec.kt`: название карточки 1–200 символов, описание до 4000, исполнитель пустой допустим; фильтр `assignee` и повтор `label` оставляет карточку только если исполнитель совпал и есть хотя бы одна выбранная метка
- [x] T017 [US2] Добавить таблицы доски, колонки, карточки, метки и связи в `backend/src/main/resources/db/changelog/003-board.yaml` по полям `data-model.md`
- [x] T018 [US2] Положить демо один раз в `backend/src/main/resources/db/changelog/004-seed-demo.yaml`: доски «Релиз» и «Черновики», 22 карточки, оба исполнителя, карточки без исполнителя, все четыре цвета, хотя бы две карточки с двумя метками
- [x] T019 [P] [US2] Описать домен в `backend/src/main/kotlin/com/brello/domain/Board.kt` без импорта Spring и JDBC
- [x] T020 [US2] Сделать сценарии доски в `backend/src/main/kotlin/com/brello/application/BoardService.kt`: создать, переименовать, удалить доску и колонку, переставить колонку, карточка, метка
- [x] T021 [US2] Реализовать порт JDBC в `backend/src/main/kotlin/com/brello/adapter/persistence/JdbcBoardStore.kt`. Запись блокирует строку доски и увеличивает `revision`. Правка карточки не пишет `position` и `column_id`
- [x] T022 [US2] Отдать HTTP из `backend/src/main/kotlin/com/brello/adapter/rest/BoardController.kt` по `contracts/http.md`

**Checkpoint**: демо читается, фильтр совпадает с базой, живого канала ещё нет

---

## Phase 5: User Story 3 — Перенос без потерь (Priority: P3)

**Goal**: перенос внутри колонки и между колонками; четыре автотеста гонки

**Independent Test**: два параллельных переноса одной карточки оставляют одну карточку и один порядок; описание, правившееся одновременно, на месте

- [x] T023 [US3] Написать падающие тесты на PostgreSQL в `backend/src/test/kotlin/com/brello/application/RaceSpec.kt`: два параллельных переноса одной карточки; два параллельных переноса разных карточек одной колонки; правка описания одновременно с переносом; чтение после этого у двух вызывающих совпадает
- [x] T024 [US3] Принять `POST /api/cards/{id}/move` с телом `{columnId, index}` в `backend/src/main/kotlin/com/brello/application/MoveCard.kt`. Индекс зажать в `0 … длина колонки назначения`. Перенос не меняет title, description, assignee
- [x] T025 [US3] Переставлять колонки через `POST /api/columns/{id}/move` в `backend/src/main/kotlin/com/brello/application/MoveColumn.kt` под той же блокировкой доски

**Checkpoint**: четыре теста зелёные, страницы перетаскивания ещё нет

---

## Phase 6: User Story 4 — Живая доска (Priority: P4)

**Goal**: подписчик видит чужую запись без повторного запроса и догоняет старую ревизию снимком

**Independent Test**: клиент с меньшей `revision` получает снимок, равный `GET /api/boards/{id}`; второй подписчик получает снимок после правки описания и после переноса

- [ ] T026 [US4] Написать падающий тест в `backend/src/test/kotlin/com/brello/adapter/realtime/CatchUpSpec.kt` по `contracts/realtime.md`
- [ ] T027 [US4] Принять `watch` и слать `snapshot` из `backend/src/main/kotlin/com/brello/adapter/realtime/BoardSocket.kt` на пути `/ws`
- [ ] T028 [US4] После каждой зафиксированной записи доски звать рассылку из `backend/src/main/kotlin/com/brello/application/BoardService.kt`, не меняя правила переноса

**Checkpoint**: обрыв догоняется снимком, совпадающим с базой

---

## Phase 7: Polish — страница

**Purpose**: четыре экрана по `UI.md` поверх уже готового API

- [ ] T029 Собрать список досок в `frontend/src/BoardList.tsx`: сцена на весь экран, доска — плита, пустой список — одна моноширинная фраза
- [ ] T030 Собрать доску в `frontend/src/Board.tsx`: колонки не уже 260px, ряд листается вбок, фильтр закреплён сверху
- [ ] T031 Открывать карточку плитой поверх доски в `frontend/src/CardSheet.tsx` без отдельного адреса
- [ ] T032 Переносить карточку мышью и с клавиатуры через `@dnd-kit` в `frontend/src/Board.tsx`: подъём светится цианом, щель — градиент циан/маджента
- [ ] T033 Подписать сокет в `frontend/src/live.ts`: обрыв показывает баннер отказа и не закрывает доску, снимок подменяет доску и убирает баннер; фильтр применяется к снимку
- [ ] T034 Выключить дрейф сетки, пульс рамки и сдвиг карточки при `prefers-reduced-motion` в `frontend/src/styles.css`
- [ ] T035 Прогнать сценарии `quickstart.md` в браузере: две сессии, ширина от 960px и уже, обрыв, уменьшенное движение

---

## Dependencies

- Phase 2 после Phase 1
- US1 после Phase 2
- US2 после US1
- US3 после US2
- US4 после US3
- Страница после US4

## Parallel

- T002, T003, T004, T005 параллельно после T001
- T016 параллельно T015
- T019 параллельно T017, код JDBC ждёт оба

## Implementation strategy

Пять pull request в `main`, коммита в `main` нет:

1. `feat/skeleton` — фазы 1–3
2. `feat/board` — фаза 4
3. `feat/race` — фаза 5
4. `feat/live` — фаза 6
5. `feat/page` — фаза 7

MVP для показа входа — конец фазы 3. Спека целиком закрыта в конце фазы 7.
