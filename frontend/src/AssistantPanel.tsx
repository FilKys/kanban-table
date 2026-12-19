import { useCallback, useEffect, useRef, useState } from 'react'
import { apiGet, apiSend, apiSendJson, type AssistantDialog } from './api'

type Tab = 'active' | 'archived'

const POLL_MS = 500

function isPending(turn: AssistantDialog['turn']): boolean {
  return turn === 'queued' || turn === 'running'
}

/** 8000 → «8 000» (неразрывный пробел между разрядами). */
function formatTokens(value: number): string {
  return String(Math.trunc(value)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Сервер недоступен'
}

const SHORT_MONTHS = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']

function formatTime(date: Date): string {
  return `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`
}

/** Время последней реплики: сегодня — часы и минуты, раньше — день, короткий месяц и время. */
function formatLastMessageAt(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  const sameDay =
    date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()
  return sameDay ? formatTime(date) : `${date.getDate()} ${SHORT_MONTHS[date.getMonth()]} ${formatTime(date)}`
}

/** Реплика человека или Брелло время задаёт; шаг инструмента и маркер — нет. */
function hasReplies(dialog: AssistantDialog): boolean {
  return dialog.entries.some((entry) => entry.kind === 'user' || entry.kind === 'assistant')
}

/** Правая плита помощника: список диалогов, лента шагов, шкала окна и поле ввода. Закрытой её нет в дереве. */
function AssistantPanel({ onOpenBoard, boardId }: { onOpenBoard: (boardId: string) => void; boardId?: string }) {
  const [tab, setTab] = useState<Tab>('active')
  const [dialogs, setDialogs] = useState<AssistantDialog[] | null>(null)
  const [listVersion, setListVersion] = useState(0)
  const [openId, setOpenId] = useState<string | null>(null)
  const [detail, setDetail] = useState<AssistantDialog | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)

  const messageFieldRef = useRef<HTMLTextAreaElement | null>(null)
  const openIdRef = useRef<string | null>(null)
  const detailRef = useRef<AssistantDialog | null>(null)
  const shownBoardRef = useRef<string | null>(null)
  const onOpenBoardRef = useRef(onOpenBoard)
  const prevBoardRef = useRef(boardId)

  useEffect(() => {
    onOpenBoardRef.current = onOpenBoard
  }, [onOpenBoard])

  useEffect(() => {
    detailRef.current = detail
  }, [detail])

  // Доска, которую открыл помощник, показывается один раз на значение openBoardId.
  const showBoardOf = useCallback((next: AssistantDialog) => {
    if (next.openBoardId === null || next.openBoardId === shownBoardRef.current) return
    shownBoardRef.current = next.openBoardId
    onOpenBoardRef.current(next.openBoardId)
  }, [])

  // На открытой доске грузим только её полку: сначала запрос с boardId, при отказе — общий список
  // с фильтром на клиенте, чтобы чужие доски не попадали в панель. На списке досок общий
  // список своих сессий открытой полки: рабочие и архив, без поля поиска.
  useEffect(() => {
    let cancelled = false
    const archived = tab === 'archived'
    const take = (list: AssistantDialog[], scoped: boolean) => {
      if (cancelled) return
      setDialogs(scoped && boardId !== undefined ? list.filter((entry) => entry.boardId === boardId) : list)
    }
    const load = (path: string, scoped: boolean) =>
      apiGet<AssistantDialog[]>(path).then((list) => take(list, scoped))
    const request =
      boardId === undefined
        ? load(`/api/assistant/dialogs?archived=${archived}`, false)
        : load(`/api/assistant/dialogs?archived=${archived}&boardId=${boardId}`, true).catch(() =>
            load(`/api/assistant/dialogs?archived=${archived}`, true),
          )
    request.catch((failure: unknown) => {
      if (!cancelled) setError(errorMessage(failure))
    })
    return () => {
      cancelled = true
    }
  }, [tab, listVersion, boardId])

  // Уход с доски на список досок прячет открытую переписку и возвращает список сессий.
  // Вход со списка досок на доску при открытой переписке закрывает её; сессия без доски
  // привязывается к открытой, сессия другой доски остаётся у прежней.
  useEffect(() => {
    const prev = prevBoardRef.current
    prevBoardRef.current = boardId
    const leavingBoard = prev !== undefined && boardId === undefined
    const enteringBoard = prev === undefined && boardId !== undefined
    if (!leavingBoard && !enteringBoard) return
    const opened = detailRef.current
    if (enteringBoard && opened !== null && openIdRef.current !== null) {
      if (opened.boardId === boardId) return // сессия уже на этой доске (например, создала её Брелло)
      if (opened.boardId === null && boardId !== undefined) {
        apiSend('POST', `/api/assistant/dialogs/${opened.id}/board`, { boardId })
          .then(() => setListVersion((version) => version + 1))
          .catch((failure: unknown) => setError(errorMessage(failure)))
      }
    }
    openIdRef.current = null
    setOpenId(null)
    setDetail(null)
    setError(null)
  }, [boardId])

  // Опрос открытого диалога только пока ход в очереди или идёт; на размонтировании останавливается.
  const polledId = detail?.id ?? null
  const polledTurn = detail?.turn ?? null
  useEffect(() => {
    if (polledId === null || polledTurn === null || !isPending(polledTurn)) return
    let cancelled = false
    let inFlight = false
    const timer = window.setInterval(() => {
      if (inFlight) return
      inFlight = true
      apiGet<AssistantDialog>(`/api/assistant/dialogs/${polledId}`)
        .then((next) => {
          if (cancelled || openIdRef.current !== next.id) return
          setDetail(next)
          showBoardOf(next)
          if (!isPending(next.turn)) setListVersion((version) => version + 1)
        })
        .catch(() => {
          // следующий тик повторит запрос
        })
        .finally(() => {
          inFlight = false
        })
    }, POLL_MS)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [polledId, polledTurn, showBoardOf])

  function switchTab(next: Tab) {
    if (next === tab) return
    setDialogs(null)
    setOpenId(null)
    openIdRef.current = null
    setDetail(null)
    setError(null)
    setTab(next)
  }

  async function selectDialog(id: string) {
    openIdRef.current = id
    shownBoardRef.current = null
    setOpenId(id)
    setDetail(null)
    setError(null)
    try {
      const next = await apiGet<AssistantDialog>(`/api/assistant/dialogs/${id}`)
      if (openIdRef.current !== id) return
      setDetail(next)
      showBoardOf(next)
      // Открытие снимает метку непрочитанного: сервер пометку сбыл, в локальном списке гасим сами,
      // чтобы точка пропала сразу и после возврата к списку без перезагрузки.
      setDialogs((current) =>
        current === null ? current : current.map((entry) => (entry.id === id ? { ...entry, unread: false } : entry)),
      )
    } catch (failure) {
      if (openIdRef.current === id) setError(errorMessage(failure))
    }
  }

  async function createDialog() {
    setError(null)
    try {
      const created = await apiSendJson<AssistantDialog>(
        'POST',
        '/api/assistant/dialogs',
        boardId === undefined ? undefined : { boardId },
      )
      setTab('active')
      setListVersion((version) => version + 1)
      openIdRef.current = created.id
      shownBoardRef.current = null
      setOpenId(created.id)
      setDetail(created)
    } catch (failure) {
      setError(errorMessage(failure))
    }
  }

  async function moveDialog(dialog: AssistantDialog, action: 'archive' | 'restore') {
    setError(null)
    try {
      await apiSend('POST', `/api/assistant/dialogs/${dialog.id}/${action}`)
      setDialogs((current) => (current === null ? current : current.filter((entry) => entry.id !== dialog.id)))
      openIdRef.current = null
      setOpenId(null)
      setDetail(null)
      setListVersion((version) => version + 1)
    } catch (failure) {
      setError(errorMessage(failure))
    }
  }

  async function send() {
    const trimmed = text.trim()
    if (trimmed === '' || detail === null || sending) return
    setSending(true)
    setError(null)
    try {
      const response = await apiSend('POST', `/api/assistant/dialogs/${detail.id}/messages`, { text: trimmed })
      const next = (await response.json()) as AssistantDialog
      setText((current) => (current.trim() === trimmed ? '' : current))
      if (openIdRef.current === next.id) setDetail(next)
      setListVersion((version) => version + 1)
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setSending(false)
    }
  }

  const fill = detail === null || detail.contextTokens <= 0 ? 0 : Math.min(100, (detail.promptTokens / detail.contextTokens) * 100)

  // Поле сообщения растёт вместе с текстом до потолка 160px, дальше текст листается внутри поля.
  useEffect(() => {
    const field = messageFieldRef.current
    if (field === null) return
    field.style.height = 'auto'
    field.style.height = `${Math.min(160, field.scrollHeight)}px`
  }, [text])

  const dialogOpen = openId !== null

  function backToList() {
    openIdRef.current = null
    setOpenId(null)
    setDetail(null)
    setError(null)
  }

  return (
    <aside className="assistant-panel" aria-label="BRELLO AI">
      <div className="assistant-head">
        <h2 className="section-title">BRELLO AI</h2>
        {dialogOpen ? (
          <button className="quiet-button" type="button" onClick={backToList}>
            ← Вернуться
          </button>
        ) : (
          <button className="quiet-button" type="button" onClick={() => void createDialog()}>
            Новый диалог
          </button>
        )}
      </div>

      {!dialogOpen && (
      <div className="assistant-tabs">
        <button className="quiet-button assistant-tab" type="button" aria-pressed={tab === 'active'} onClick={() => switchTab('active')}>
          Рабочие
        </button>
        <button className="quiet-button assistant-tab" type="button" aria-pressed={tab === 'archived'} onClick={() => switchTab('archived')}>
          Архив
        </button>
      </div>
      )}

      {error && (
        <p className="banner banner-error" role="status">
          {error}
        </p>
      )}

      {!dialogOpen && (dialogs === null ? (
        <div className="loading-stripe" aria-hidden="true" />
      ) : dialogs.length === 0 ? (
        <p className="empty-note">{tab === 'active' ? 'Диалогов пока нет' : 'Архив пуст'}</p>
      ) : (
        <ul className="assistant-dialogs">
          {dialogs.map((dialog) => (
            <li key={dialog.id}>
              <button
                className="assistant-dialog-open"
                type="button"
                aria-current={dialog.id === openId ? 'true' : undefined}
                onClick={() => void selectDialog(dialog.id)}
              >
                {dialog.title}
                {dialog.unread === true && <span className="assistant-unread-dot" role="img" aria-label="Новое сообщение" />}
                {dialog.lastMessageAt != null && hasReplies(dialog) && (
                  <span className="assistant-last-message-at">{formatLastMessageAt(dialog.lastMessageAt)}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      ))}

      {detail !== null && (
        <section className="assistant-dialog">
          <div className="assistant-dialog-actions">
            {detail.status === 'active' ? (
              <button className="quiet-button" type="button" onClick={() => void moveDialog(detail, 'archive')}>
                В архив
              </button>
            ) : (
              <button className="quiet-button" type="button" onClick={() => void moveDialog(detail, 'restore')}>
                Вернуть
              </button>
            )}
          </div>

          <ul className="assistant-feed">
            {detail.entries.map((entry) =>
              entry.kind === 'marker' ? (
                <li key={entry.id} className="assistant-entry assistant-marker">
                  {entry.body}
                </li>
              ) : (
                <li key={entry.id} className={`assistant-entry assistant-${entry.kind}`}>
                  {(entry.kind === 'user' || entry.kind === 'assistant') && (
                    <span className={`assistant-entry-author assistant-author-${entry.kind}`}>
                      {entry.kind === 'user' ? 'Вы' : 'Brello AI'}
                    </span>
                  )}
                  {entry.kind === 'tool' && entry.toolName !== null && (
                    <span className="assistant-tool-name">{entry.toolName}</span>
                  )}
                  <span className="assistant-entry-body">{entry.body}</span>
                </li>
              ),
            )}
          </ul>

          {detail.turn === 'running' && <div className="loading-stripe" aria-hidden="true" />}
          {detail.turn === 'queued' && (
            <p className="banner banner-ok" role="status">
              {detail.position === null ? 'Запрос в очереди' : `Запрос в очереди, место ${detail.position}`}
            </p>
          )}
          {detail.turn === 'unavailable' && (
            <p className="banner banner-error" role="status">
              Модель недоступна
            </p>
          )}
          {detail.turn === 'rejected' && (
            <p className="banner banner-error" role="status">
              Запрос отклонён
            </p>
          )}

          <div className="assistant-meter" role="meter" aria-label="Заполнение окна" aria-valuemin={0} aria-valuemax={detail.contextTokens} aria-valuenow={detail.promptTokens}>
            <span className="assistant-meter-fill" style={{ width: `${fill}%` }} />
          </div>
          <p className="assistant-meter-text">{`${formatTokens(detail.promptTokens)} / ${formatTokens(detail.contextTokens)}`}</p>

          {detail.status === 'active' && (
            <form
              className="inline-form"
              onSubmit={(event) => {
                event.preventDefault()
                void send()
              }}
            >
              <textarea
                ref={messageFieldRef}
                className="field field-compact assistant-message-field"
                rows={1}
                placeholder="Сообщение"
                aria-label="Сообщение Брелло"
                value={text}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault()
                    void send()
                  }
                }}
              />
              <button className="quiet-button" type="submit" disabled={sending || text.trim() === '' || isPending(detail.turn)}>
                Отправить
              </button>
            </form>
          )}
        </section>
      )}
    </aside>
  )
}

export default AssistantPanel
