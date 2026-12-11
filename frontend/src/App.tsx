import { useEffect, useState } from 'react'
import Login from './Login'
import { getCsrfToken } from './api'
import './styles.css'

function App() {
  const [checking, setChecking] = useState(true)
  const [loggedIn, setLoggedIn] = useState(false)
  const [logoutError, setLogoutError] = useState(false)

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

  return loggedIn ? (
    <main className="scene">
      <h1 className="screen-title">Brello</h1>
      {logoutError && (
        <p className="banner banner-error" role="status">
          Не удалось выйти, попробуйте ещё раз
        </p>
      )}
      <button className="logout-button" type="button" onClick={logout}>
        Выйти
      </button>
    </main>
  ) : (
    <Login onLoggedIn={() => setLoggedIn(true)} />
  )
}

export default App
