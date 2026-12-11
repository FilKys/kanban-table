import { useEffect, useState } from 'react'
import Login from './Login'
import { getCsrfToken } from './api'
import './styles.css'

function App() {
  const [loggedIn, setLoggedIn] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch('/api/me').then((response) => {
      if (!cancelled && response.ok) {
        setLoggedIn(true)
      }
    }).catch(() => {
      // остаёмся на форме входа
    })
    return () => {
      cancelled = true
    }
  }, [])

  async function logout() {
    try {
      await fetch('/api/session', {
        method: 'DELETE',
        headers: { 'X-XSRF-TOKEN': getCsrfToken() },
      })
    } catch {
      // даже при ошибке сети возвращаем на форму входа
    }
    setLoggedIn(false)
  }

  return loggedIn ? (
    <main className="scene">
      <h1 className="screen-title">Brello</h1>
      <button className="logout-button" type="button" onClick={logout}>
        Выйти
      </button>
    </main>
  ) : (
    <Login onLoggedIn={() => setLoggedIn(true)} />
  )
}

export default App
