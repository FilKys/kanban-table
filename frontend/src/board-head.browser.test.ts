import { page } from '@vitest/browser/context'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import App from './App'
import type { Board, Column } from './api'

// App сам ходит в /api/me глобальным fetch — подменяем его до монтирования.
const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
  const path = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
  if (path === '/api/me') {
    return new Response(null, { status: 204 })
  }
  throw new Error(`неожиданный fetch: ${path}`)
})

let root: Root | null = null
let container: HTMLElement | null = null

vi.mock('./api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api')>()
  return {
    ...actual,
    apiGet: vi.fn(),
    apiSend: vi.fn(),
    apiSendJson: vi.fn(),
    // getMe в реальном модуле зовёт собственный apiGet — подменяем её целиком.
    getMe: vi.fn(async () => ({ id: 'a-1', login: 'alfa', displayName: 'Альфа' })),
  }
})

vi.mock('./live', () => ({
  connectLive: vi.fn(() => ({ close: vi.fn() })),
}))

const { apiGet } = await import('./api')
const mockedGet = vi.mocked(apiGet)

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

function mountApp(): void {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  root.render(createElement(App))
}

/** Доска автора: человек с id a-1 — автор, поэтому в шапке появляется «Доступ». */
function boardWithCard(): Board {
  const column: Column = {
    id: 'col-1',
    name: 'Колонка',
    position: 0,
    cards: [
      { id: 'card-1', title: 'Задача', description: '', position: 0, assigneeId: null, labelIds: [] },
    ],
  }
  return { id: 'b-1', name: 'Доска', revision: 1, authorId: 'a-1', columns: [column] }
}

function mockSession(): void {
  mockedGet.mockImplementation(async (path: string) => {
    if (path === '/api/boards') return [{ id: 'b-1', name: 'Доска', revision: 1 }] as never
    if (path === '/api/boards/b-1') return boardWithCard() as never
    if (path === '/api/labels') return [] as never
    if (path === '/api/me') return { id: 'a-1', login: 'alfa', displayName: 'Альфа' } as never
    throw new Error(`неожиданный apiGet: ${path}`)
  })
}

/** Вертикальный центр живого элемента по его прямоугольнику. */
function verticalCenter(rect: DOMRect): number {
  return (rect.top + rect.bottom) / 2
}

// Сейчас шапка на baseline: расхождение центров ~1px. После align-items:center
// флекс-центрирование даёт математически равные центры, поэтому допуск 0.5px.
const TOLERANCE_PX = 0.5

/** Кнопка «Доступ» появляется после ответа /api/me — ждём её как элемента шапки. */
async function waitForHeadButton(head: HTMLElement, text: string): Promise<HTMLElement> {
  const started = Date.now()
  for (;;) {
    const el = Array.from(head.querySelectorAll('button')).find((b) => b.textContent === text)
    if (el) return el
    if (Date.now() - started > 5000) {
      throw new Error(`в шапке не появилась кнопка «${text}» за 5 секунд`)
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  window.fetch = fetchMock as typeof fetch
})

afterEach(() => {
  root?.unmount()
  root = null
  container?.remove()
  container = null
})

describe('FR-001/FR-002: шапка доски — название вровень с кнопками по центру высоты', () => {
  test('открытая доска автора: центры по высоте у названия, «К списку досок» и «Доступ» совпадают', async () => {
    mockSession()

    await page.viewport(900, 700)
    mountApp()
    await waitFor('.top-bar')

    const plate = await waitFor('.board-open')
    plate.click()
    const head = await waitFor('.board-head')

    const title = head.querySelector('.section-title')
    expect(title, 'в шапке доски должно быть название доски (.section-title)').not.toBeNull()

    const back = await waitForHeadButton(head, 'К списку досок')
    const access = await waitForHeadButton(head, 'Доступ')

    const titleCenter = verticalCenter((title as HTMLElement).getBoundingClientRect())
    const backCenter = verticalCenter(back.getBoundingClientRect())
    const accessCenter = verticalCenter(access.getBoundingClientRect())

    const backDiff = Math.abs(titleCenter - backCenter)
    expect(
      backDiff,
      `название доски и «К списку досок» должны быть выровнены по центру высоты: центр названия ${titleCenter.toFixed(1)}, центр кнопки ${backCenter.toFixed(1)}, расхождение ${backDiff.toFixed(1)}px`,
    ).toBeLessThanOrEqual(TOLERANCE_PX)

    const accessDiff = Math.abs(titleCenter - accessCenter)
    expect(
      accessDiff,
      `название доски и «Доступ» должны быть выровнены по центру высоты: центр названия ${titleCenter.toFixed(1)}, центр кнопки ${accessCenter.toFixed(1)}, расхождение ${accessDiff.toFixed(1)}px`,
    ).toBeLessThanOrEqual(TOLERANCE_PX)
  })
})
