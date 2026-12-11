import { useEffect, useState } from 'react'
import Login from './Login'
import BoardList from './BoardList'
import Board from './Board'
import Snow from './Snow'
import { getCsrfToken } from './api'
import './styles.css'

type View = { kind: 'list' } | { kind: 'board'; boardId: string }

function App() {
  const [checking, setChecking] = useState(true)
  const [loggedIn, setLoggedIn] = useState(false)
  const [logoutError, setLogoutError] = useState(false)
  const [view, setView] = useState<View>({ kind: 'list' })
  const [snowOn, setSnowOn] = useState(false)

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
      setView({ kind: 'list' })
    } catch {
      setLogoutError(true)
    }
  }

  if (checking) {
    return (
      <main className="scene">
        <Snow enabled={snowOn} />
        <button className="snow-toggle" type="button" aria-pressed={snowOn} onClick={toggleSnow}>
          {snowOn ? 'Снег вкл' : 'Снег выкл'}
        </button>
        <h1 className="screen-title">Brello</h1>
        <div className="loading-stripe" aria-hidden="true" />
      </main>
    )
  }

  if (!loggedIn) {
    return <Login onLoggedIn={() => setLoggedIn(true)} snowOn={snowOn} onToggleSnow={toggleSnow} />
  }

  return (
    <main className={view.kind === 'board' ? 'scene scene-app scene-board' : 'scene scene-app'}>
      <Snow enabled={snowOn} />
      <div className="top-bar">
        <h1 className="screen-title">Brello</h1>
        {logoutError && (
          <p className="banner banner-error" role="status">
            Не удалось выйти, попробуйте ещё раз
          </p>
        )}
        <div className="top-bar-actions">
          <button className="snow-toggle" type="button" aria-pressed={snowOn} onClick={toggleSnow}>
            {snowOn ? 'Снег вкл' : 'Снег выкл'}
          </button>
          <button className="logout-button" type="button" onClick={logout}>
            Выйти
          </button>
        </div>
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
