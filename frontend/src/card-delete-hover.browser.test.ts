import { page, userEvent } from '@vitest/browser/context'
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
  return { ...actual, apiGet: vi.fn(), apiSend: vi.fn(), apiSendJson: vi.fn() }
})

vi.mock('./live', () => ({
  connectLive: vi.fn(() => ({ close: vi.fn() })),
}))

const { apiGet } = await import('./api')
const mockedGet = vi.mocked(apiGet)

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

/** Разбор "rgb(r, g, b)" или "rgba(r, g, b, a)" в каналы. */
function rgbOf(value: string): [number, number, number] {
  const match = value.match(/rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/)
  if (match === null) throw new Error(`не смогли разобрать цвет: ${value}`)
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

/** Тихий циан тихой кнопки (--cyan #19e6ff) и красный отказа (--red-danger #ff4b3e). */
function sameRgb(value: string, rgb: [number, number, number]): boolean {
  const [r, g, b] = rgbOf(value)
  return r === rgb[0] && g === rgb[1] && b === rgb[2]
}

const CYAN: [number, number, number] = [25, 230, 255]
const RED_DANGER: [number, number, number] = [255, 75, 62]

describe('FR-006: «Удалить» на плите краснеет при наведении', () => {
  test('покой «Удалить» — тихий циан (не #ff4b3e), наведение — красный, уход указателя — снова циан', async () => {
    mockSession()

    await page.viewport(900, 700)
    mountApp()
    await waitFor('.top-bar')

    const plate = await waitFor('.board-open')
    plate.click()
    const cardOpen = await waitFor('.card-open')
    cardOpen.click()
    const sheet = await waitFor('.sheet-plate')

    const deleteButton = Array.from(sheet.querySelectorAll('button')).find(
      (el) => el.textContent === 'Удалить',
    )
    expect(deleteButton, 'на плите карточки должна быть кнопка «Удалить»').toBeDefined()
    const button = deleteButton as HTMLElement

    // Покой ДО наведения: тихий циан тихой кнопки, не красный #ff4b3e.
    const restBorder = getComputedStyle(button).borderColor
    const restColor = getComputedStyle(button).color
    expect(
      sameRgb(restBorder, CYAN),
      `рамка «Удалить» в покое должна быть тихим цианом rgb(${CYAN.join(', ')}), получено ${restBorder}`,
    ).toBe(true)
    expect(
      sameRgb(restColor, CYAN),
      `текст «Удалить» в покое должен быть тихим цианом rgb(${CYAN.join(', ')}), получено ${restColor}`,
    ).toBe(true)
    expect(
      sameRgb(restBorder, RED_DANGER),
      `рамка «Удалить» в покое не должна быть красной #ff4b3e, получено ${restBorder}`,
    ).toBe(false)
    expect(
      sameRgb(restColor, RED_DANGER),
      `текст «Удалить» в покое не должен быть красным #ff4b3e, получено ${restColor}`,
    ).toBe(false)

    await userEvent.hover(button)

    const hoverBorder = getComputedStyle(button).borderColor
    const hoverColor = getComputedStyle(button).color

    function isRedHue(value: string): boolean {
      const [r, g, b] = rgbOf(value)
      // Красный оттенок: красный канал явно преобладает. Маджента (#ff2bd6)
      // отсекается требованием синий << красный, циан — низким красным.
      return r > 120 && g < r * 0.55 && b < r * 0.55
    }

    expect(
      isRedHue(hoverBorder),
      `рамка «Удалить» при наведении должна стать красной, получено ${hoverBorder} (в покое ${restBorder})`,
    ).toBe(true)
    expect(
      isRedHue(hoverColor),
      `текст «Удалить» при наведении должен стать красным, получено ${hoverColor} (в покое ${restColor})`,
    ).toBe(true)

    // Указатель ушёл с «Удалить» на нейтральный элемент — фон подложки плиты.
    // Не .card-open под плиту и не элемент самой плиты: и то, и другое требует
    // от боевого кода хаков pointer-events. Подложка получает события как обычно.
    const backdrop = document.querySelector('.sheet-backdrop')
    expect(backdrop, 'плита должна лежать на подложке .sheet-backdrop').not.toBeNull()
    await userEvent.hover(backdrop as HTMLElement)
    const afterBorder = getComputedStyle(button).borderColor
    const afterColor = getComputedStyle(button).color
    expect(
      sameRgb(afterBorder, CYAN),
      `после ухода указателя рамка «Удалить» должна вернуться к циану rgb(${CYAN.join(', ')}), получено ${afterBorder}`,
    ).toBe(true)
    expect(
      sameRgb(afterColor, CYAN),
      `после ухода указателя текст «Удалить» должен вернуться к циану rgb(${CYAN.join(', ')}), получено ${afterColor}`,
    ).toBe(true)
  })
})
