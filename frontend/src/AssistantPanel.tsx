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

/** Правая плита помощника: список диалогов, лента шагов, шкала окна и поле ввода. Закрытой её нет в дереве. */
function AssistantPanel({ onOpenBoard }: { onOpenBoard: (boardId: string) => void }) {
  const [tab, setTab] = useState<Tab>('active')
  const [dialogs, setDialogs] = useState<AssistantDialog[] | null>(null)
  const [listVersion, setListVersion] = useState(0)
  const [openId, setOpenId] = useState<string | null>(null)
  const [detail, setDetail] = useState<AssistantDialog | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)

  const openIdRef = useRef<string | null>(null)
  const shownBoardRef = useRef<string | null>(null)
  const onOpenBoardRef = useRef(onOpenBoard)

  useEffect(() => {
    onOpenBoardRef.current = onOpenBoard
  }, [onOpenBoard])

  // Доска, которую открыл помощник, показывается один раз на значение openBoardId.
  const showBoardOf = useCallback((next: AssistantDialog) => {
    if (next.openBoardId === null || next.openBoardId === shownBoardRef.current) return
    shownBoardRef.current = next.openBoardId
    onOpenBoardRef.current(next.openBoardId)
  }, [])

  useEffect(() => {
    let cancelled = false
    apiGet<AssistantDialog[]>(`/api/assistant/dialogs?archived=${tab === 'archived'}`)
      .then((list) => {
        if (!cancelled) setDialogs(list)
      })
      .catch((failure: unknown) => {
        if (!cancelled) setError(errorMessage(failure))
      })
    return () => {
      cancelled = true
    }
  }, [tab, listVersion])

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
    } catch (failure) {
      if (openIdRef.current === id) setError(errorMessage(failure))
    }
  }

  async function createDialog() {
    setError(null)
    try {
      const created = await apiSendJson<AssistantDialog>('POST', '/api/assistant/dialogs')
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
              <input
                className="field field-compact"
                placeholder="Сообщение"
                aria-label="Сообщение Брелло"
                value={text}
                onChange={(event) => setText(event.target.value)}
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
