import { useEffect, useState } from 'react'
import Login from './Login'
import BoardList from './BoardList'
import Board from './Board'
import { getCsrfToken } from './api'
import './styles.css'

type View = { kind: 'list' } | { kind: 'board'; boardId: string }

function App() {
  const [checking, setChecking] = useState(true)
  const [loggedIn, setLoggedIn] = useState(false)
  const [logoutError, setLogoutError] = useState(false)
  const [view, setView] = useState<View>({ kind: 'list' })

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
    return <Login onLoggedIn={() => setLoggedIn(true)} />
  }

  return (
    <main className={view.kind === 'board' ? 'scene scene-app scene-board' : 'scene scene-app'}>
      <div className="top-bar">
        <h1 className="screen-title">Brello</h1>
        {logoutError && (
          <p className="banner banner-error" role="status">
            Не удалось выйти, попробуйте ещё раз
          </p>
        )}
        <button className="logout-button" type="button" onClick={logout}>
          Выйти
        </button>
      </div>
      {view.kind === 'list' ? (
        <BoardList onOpen={(boardId) => setView({ kind: 'board', boardId })} />
      ) : (
        <Board boardId={view.boardId} onClose={() => setView({ kind: 'list' })} />
      )}
    </main>
  )
}

export default App
