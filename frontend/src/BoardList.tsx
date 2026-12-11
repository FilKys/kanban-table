import { useCallback, useEffect, useRef, useState } from 'react'
import { apiGet, apiSend, type BoardSummary } from './api'

type Status = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready' }

function BoardList({ onOpen }: { onOpen: (boardId: string) => void }) {
  const [boards, setBoards] = useState<BoardSummary[]>([])
  const [status, setStatus] = useState<Status>({ kind: 'loading' })
  const [creating, setCreating] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)

  const reload = useCallback(async () => {
    try {
      const list = await apiGet<BoardSummary[]>('/api/boards')
      setBoards(list)
      setStatus({ kind: 'ready' })
    } catch (error) {
      setStatus({ kind: 'error', message: error instanceof Error ? error.message : 'Сервер недоступен' })
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  async function createBoard() {
    const name = nameRef.current?.value.trim() ?? ''
    if (name === '') return
    setCreating(true)
    try {
      await apiSend('POST', '/api/boards', { name })
      if (nameRef.current) nameRef.current.value = ''
      await reload()
    } catch (error) {
      setStatus({ kind: 'error', message: error instanceof Error ? error.message : 'Сервер недоступен' })
    } finally {
      setCreating(false)
    }
  }

  async function deleteBoard(id: string) {
    try {
      await apiSend('DELETE', `/api/boards/${id}`)
      await reload()
    } catch (error) {
      setStatus({ kind: 'error', message: error instanceof Error ? error.message : 'Сервер недоступен' })
    }
  }

  return (
    <section className="board-list" aria-busy={status.kind === 'loading'}>
      <h2 className="section-title">Доски</h2>
      <form
        className="board-create"
        onSubmit={(event) => {
          event.preventDefault()
          void createBoard()
        }}
      >
        <input className="field" placeholder="Название доски" aria-label="Название доски" ref={nameRef} />
        <button className="primary-button" type="submit" disabled={creating}>
          Создать
        </button>
      </form>
      {status.kind === 'error' && (
        <p className="banner banner-error" role="status">
          {status.message}
        </p>
      )}
      {status.kind === 'loading' && <div className="loading-stripe" aria-hidden="true" />}
      {status.kind === 'ready' && boards.length === 0 && (
        <p className="empty-note">Досок пока нет — создайте первую</p>
      )}
      <ul className="board-plates">
        {boards.map((board) => (
          <li key={board.id} className="board-plate">
            <button className="board-open" type="button" onClick={() => onOpen(board.id)}>
              <span className="board-name">{board.name}</span>
              <span className="board-revision">ревизия {board.revision}</span>
            </button>
            <button
              className="quiet-button"
              type="button"
              aria-label={`Удалить доску ${board.name}`}
              onClick={() => void deleteBoard(board.id)}
            >
              Удалить
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

export default BoardList
