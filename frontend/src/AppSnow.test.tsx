// Поведение переключателя снега на уровне App: кнопка в шапке экрана входа
// управляет состоянием снега (подпись + aria-pressed), снежинки выключены по умолчанию.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import App from './App'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// App сам ходит в /api/me глобальным fetch — отдаём 401, чтобы остаться на входе.
const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
  const path = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
  if (path === '/api/me') {
    return new Response(null, { status: 401 })
  }
  throw new Error(`неожиданный fetch: ${path}`)
})

let root: Root | null = null
let container: HTMLElement

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  container = document.createElement('div')
  document.body.appendChild(container)
})

afterEach(() => {
  if (root !== null) {
    try {
      act(() => root?.unmount())
    } catch {
      // дерево могло уже размонтироваться после падения рендера
    }
  }
  root = null
  container.remove()
  vi.unstubAllGlobals()
})

async function mountApp(): Promise<void> {
  await act(async () => {
    root = createRoot(container)
    root.render(<App />)
  })
}

async function waitFor(selector: string): Promise<HTMLElement> {
  const started = Date.now()
  for (;;) {
    const el = document.querySelector(selector)
    if (el instanceof HTMLElement) return el
    if (Date.now() - started > 5000) {
      throw new Error(`в DOM не появился элемент ${selector} за 5 секунд`)
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

test('экран входа: снег выключен по умолчанию, тумблер включает его', async () => {
  await mountApp()
  // фаза checking: пока /api/me не ответил, формы входа ещё нет
  const toggle = await waitFor('.snow-toggle')

  expect(toggle.textContent, 'выключенный тумблер должен называться «Снег выкл»').toBe('Снег выкл')
  expect(toggle.getAttribute('aria-pressed'), 'aria-pressed выключенного тумблера должен быть false').toBe('false')
  expect(document.querySelectorAll('.flake').length, 'при выключенном снеге снежинок быть не должно').toBe(0)

  await act(async () => {
    toggle.click()
  })

  expect(
    toggle.getAttribute('aria-pressed'),
    'после клика aria-pressed тумблера должен стать true',
  ).toBe('true')
  expect(toggle.textContent, 'после клика подпись тумблера должна стать «Снег вкл»').toBe('Снег вкл')
})
