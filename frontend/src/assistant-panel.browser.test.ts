import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { page } from '@vitest/browser/context'
import App from './App'
import type { AssistantDialog } from './api'

// App сам ходит в /api/me глобальным fetch — подменяем его до монтирования.
const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
  const path = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
  if (path === '/api/me') {
    return new Response(null, { status: 204 })
  }
  throw new Error(`неожиданный fetch: ${path}`)
})

const originalFetch = window.fetch

let root: Root | null = null
let container: HTMLElement | null = null

vi.mock('./api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api')>()
  return { ...actual, apiGet: vi.fn(), apiSend: vi.fn(), apiSendJson: vi.fn() }
})

vi.mock('./live', () => ({
  connectLive: vi.fn(() => ({ close: vi.fn() })),
}))

const { apiGet } = await import('./api')
const mockedGet = vi.mocked(apiGet)

function dialog(id: string, title: string): AssistantDialog {
  return {
    id,
    title,
    status: 'active',
    boardId: null,
    openBoardId: null,
    promptTokens: 0,
    contextTokens: 16384,
    turn: 'idle',
    position: null,
    entries: [],
  }
}

const DIALOG_COUNT = 12

/** Несколько рабочих диалогов, ни один не открыт: панель показывает только список. */
function mockDialogList(): void {
  const dialogs = Array.from({ length: DIALOG_COUNT }, (_, i) => dialog(`d-${i}`, `Диалог ${i}`))
  mockedGet.mockImplementation(async (path: string) => {
    if (path === '/api/assistant/dialogs?archived=false') return dialogs as never
    if (path === '/api/assistant/dialogs?archived=true') return [] as never
    if (path === '/api/me') return { id: 'a-1', login: 'alfa', displayName: 'Альфа' } as never
    throw new Error(`неожиданный apiGet: ${path}`)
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

function frame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()))
}

function mountApp(): void {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  root.render(createElement(App))
}

/** Открывает панель помощника кнопкой «Брелло» и ждёт список диалогов. */
async function openAssistantPanel(): Promise<HTMLElement> {
  await page.viewport(900, 700)
  mountApp()
  await waitFor('.top-bar')
  const toggle = await waitFor('button.assistant-toggle')
  toggle.click()
  const panel = await waitFor('.assistant-panel')
  await waitFor('.assistant-dialogs')
  return panel
}

beforeEach(() => {
  window.fetch = fetchMock as typeof fetch
  mockedGet.mockReset()
})

afterEach(() => {
  window.fetch = originalFetch
  root?.unmount()
  root = null
  container?.remove()
  container = null
})

describe('T004: список диалогов заполняет панель помощника по высоте', () => {
  test('при нескольких диалогах и ни одном открытом низ .assistant-dialogs совпадает с низом .assistant-panel, последний диалог виден после прокрутки', async () => {
    mockDialogList()
    await openAssistantPanel()

    const panel = await waitFor('.assistant-panel')
    const list = await waitFor('.assistant-dialogs')

    // Sanity живой геометрии: диалогов больше, чем влезает — список реально
    // переполнен, иначе сравнения ниже ничего бы не доказали.
    expect(
      list.scrollHeight,
      `список должен быть переполнен (scrollHeight=${list.scrollHeight}, clientHeight=${list.clientHeight})`,
    ).toBeGreaterThan(list.clientHeight)
    expect(
      document.querySelectorAll('.assistant-dialogs > li').length,
      `в списке должно быть ${DIALOG_COUNT} диалогов`,
    ).toBe(DIALOG_COUNT)

    // Панель — flex-колонка: список должен тянуться на всё свободное место,
    // низ списка совпадает с низом панели (допуск 2px на субпиксели).
    const panelRect = panel.getBoundingClientRect()
    const listRect = list.getBoundingClientRect()
    expect(
      Math.abs(listRect.bottom - panelRect.bottom),
      `низ списка диалогов должен совпадать с низом панели: панель bottom=${panelRect.bottom.toFixed(1)}, список bottom=${listRect.bottom.toFixed(1)}`,
    ).toBeLessThanOrEqual(2)

    // Последний диалог должен быть доступен прокруткой внутри панели: после
    // прокрутки списка он становится видимым в её пределах.
    const lastItem = document.querySelectorAll('.assistant-dialogs > li')[DIALOG_COUNT - 1] as HTMLElement
    list.scrollTop = list.scrollHeight
    await frame()
    await frame()

    const lastRect = lastItem.getBoundingClientRect()
    expect(
      lastRect.top,
      `последний диалог должен влезть в панель по верхней кромке: top=${lastRect.top.toFixed(1)}, панель top=${panelRect.top.toFixed(1)}`,
    ).toBeGreaterThanOrEqual(panelRect.top - 1)
    expect(
      lastRect.bottom,
      `последний диалог должен влезть в панель по нижней кромке: bottom=${lastRect.bottom.toFixed(1)}, панель bottom=${panelRect.bottom.toFixed(1)}`,
    ).toBeLessThanOrEqual(panelRect.bottom + 1)
    expect(lastRect.height, `последний диалог должен быть реально виден, height=${lastRect.height}`).toBeGreaterThan(0)
  })
})
