import { useEffect, useState } from 'react'
import Login from './Login'
import BoardList from './BoardList'
import Board from './Board'
import Snow, { useReducedMotion } from './Snow'
import AssistantPanel from './AssistantPanel'
import { getCsrfToken } from './api'
import './styles.css'

type View = { kind: 'list' } | { kind: 'board'; boardId: string }

function App() {
  const [checking, setChecking] = useState(true)
  const [loggedIn, setLoggedIn] = useState(false)
  const [logoutError, setLogoutError] = useState(false)
  const [view, setView] = useState<View>({ kind: 'list' })
  const [snowOn, setSnowOn] = useState(false)
  const [assistantOpen, setAssistantOpen] = useState(false)
  const reducedMotion = useReducedMotion()

  function toggleSnow() {
    setSnowOn((prev) => !prev)
  }

  useEffect(() => {
    let cancelled = false
    // Пока идёт проверка живой сессии, форму входа не показываем.
    fetch('/api/me')
      .then((response) => {
        if (!cancelled && response.ok) {
          setLoggedIn(true)
        }
      })
      .catch(() => {
        // сеть недоступна — остаёмся проверять при следующем монтировании
      })
      .finally(() => {
        if (!cancelled) {
          setChecking(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  async function logout() {
    setLogoutError(false)
    try {
      const response = await fetch('/api/session', {
        method: 'DELETE',
        headers: { 'X-XSRF-TOKEN': getCsrfToken() },
      })
      if (!response.ok) {
        // выход не принят сервером — остаёмся на доске и показываем баннер
        setLogoutError(true)
        return
      }
      setLoggedIn(false)
      setAssistantOpen(false)
      setView({ kind: 'list' })
    } catch {
      setLogoutError(true)
    }
  }

  if (checking) {
    return (
      <main className="scene">
        <h1 className="screen-title">Brello</h1>
        <div className="loading-stripe" aria-hidden="true" />
      </main>
    )
  }

  if (!loggedIn) {
    return <Login onLoggedIn={() => setLoggedIn(true)} snowOn={snowOn} onToggleSnow={toggleSnow} />
  }

  const openBoard = (boardId: string) => setView({ kind: 'board', boardId })
  const sceneClass = [
    'scene scene-app',
    view.kind === 'board' ? 'scene-board' : '',
    assistantOpen ? 'has-assistant' : '',
  ]
    .filter((name) => name !== '')
    .join(' ')

  return (
    <main className={sceneClass}>
      <Snow enabled={snowOn} />
      <div className="top-bar">
        <h1 className="screen-title">Brello</h1>
        {logoutError && (
          <p className="banner banner-error" role="status">
            Не удалось выйти, попробуйте ещё раз
          </p>
        )}
        <div className="top-bar-actions">
          <button
            className="assistant-toggle"
            type="button"
            aria-pressed={assistantOpen}
            data-reduced-motion={reducedMotion ? 'true' : undefined}
            onClick={() => setAssistantOpen((prev) => !prev)}
          >
            BRELLO AI
          </button>
          <div className="top-bar-pair">
            <button className="snow-toggle" type="button" aria-pressed={snowOn} onClick={toggleSnow}>
              {snowOn ? 'Снег вкл' : 'Снег выкл'}
            </button>
            <button className="logout-button" type="button" onClick={logout}>
              Выйти
            </button>
          </div>
        </div>
      </div>
      {view.kind === 'list' ? (
        <BoardList onOpen={openBoard} />
      ) : (
        <Board boardId={view.boardId} onClose={() => setView({ kind: 'list' })} />
      )}
      {assistantOpen && <AssistantPanel onOpenBoard={openBoard} boardId={view.kind === 'board' ? view.boardId : undefined} />}
    </main>
  )
}

export default App
