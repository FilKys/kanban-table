import { useEffect, useRef, useState, type FormEvent } from 'react'
import Snow from './Snow'

type Status = { kind: 'idle' } | { kind: 'loading' } | { kind: 'error'; message: string }

interface LoginProps {
  onLoggedIn: () => void
  snowOn: boolean
  onToggleSnow: () => void
}

function Login({ onLoggedIn, snowOn, onToggleSnow }: LoginProps) {
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const buttonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (status.kind === 'error') {
      buttonRef.current?.focus()
    }
  }, [status])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setStatus({ kind: 'loading' })
    try {
      const response = await fetch('/api/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login, password }),
      })
      if (response.status === 204) {
        onLoggedIn()
        return
      }
      if (response.status === 401) {
        setStatus({ kind: 'error', message: 'Неверный логин или пароль' })
      } else {
        setStatus({ kind: 'error', message: 'Сервер недоступен' })
      }
    } catch {
      setStatus({ kind: 'error', message: 'Сервер недоступен' })
    }
  }

  return (
    <main className="login-scene">
      <Snow enabled={snowOn} />
      <button className="snow-toggle" type="button" aria-pressed={snowOn} onClick={onToggleSnow}>
        {snowOn ? 'Снег вкл' : 'Снег выкл'}
      </button>
      <section className="login-plate">
        <h1 className="screen-title">Brello</h1>
        <form className="login-form" onSubmit={submit} aria-busy={status.kind === 'loading'}>
          <label className="field-label" htmlFor="login">
            Логин
          </label>
          <input
            id="login"
            className="field"
            name="login"
            autoComplete="username"
            value={login}
            onChange={(event) => setLogin(event.target.value)}
          />
          <label className="field-label" htmlFor="password">
            Пароль
          </label>
          <input
            id="password"
            className="field"
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          {status.kind === 'error' && (
            <p className="banner banner-error" role="status">
              {status.message}
            </p>
          )}
          {status.kind === 'loading' && <div className="loading-stripe" aria-hidden="true" />}
          <button className="primary-button" type="submit" disabled={status.kind === 'loading'} ref={buttonRef}>
            Войти
          </button>
        </form>
        <p className="demo-hint">Демо-пароли: alfa/alfa, beta/beta</p>
      </section>
    </main>
  )
}

export default Login
