# Research: Окно помощника с модели

## Источник знаменателя

- **Decision**: `loaded_context_length` у загруженной записи модели в нативном LM Studio `GET /api/v0/models`. Запас — `BRELLO_AI_CONTEXT_TOKENS`.
- **Rationale**: OpenAI `GET /v1/models` поля окна не отдаёт. Спека требует фактический предел посылки, не потолок карточки (`max_context_length`).
- **Alternatives considered**: Оставить yaml. Отвергнуто пользователем. Брать `max_context_length`. Отвергнуто спекой 012/016: это не предел текущей загрузки. Читать vLLM/Ollama. Вне скоупа: продукт ходит в LM Studio.

## Приоритет числа

- **Decision**: успешный ответ модели всегда сильнее yaml. Yaml только при `null`.
- **Rationale**: жалоба — «размер не берётся у модели». Явное «конфиг сильнее» вернуло бы рассинхрон.
- **Alternatives considered**: Непустое yaml всегда побеждает. Отвергнуто. Удалить yaml. Отвергнуто: нужен запас, когда `/api/v0` нет.

## Кэш

- **Decision**: TTL 30 секунд в адаптере.
- **Rationale**: оператор может перезагрузить модель без рестарта Spring; опрос панели не должен бить `/api/v0` дважды в секунду.
- **Alternatives considered**: Только при старте. Отвергнуто edge case спеки. Каждый `GET` диалога без кэша. Лишняя нагрузка на шлюз.

## Журнал

- **Decision**: тела `GET /api/v0/models` в `PromptLog` не писать.
- **Rationale**: журнал — полные посылки chat completions и ответы. Размер окна — служебный.
- **Alternatives considered**: Писать как `request`. Отвергнуто SC-004.
