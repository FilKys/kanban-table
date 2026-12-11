import { page } from '@vitest/browser/context'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import App from './App'
import type { Board, Column, Label } from './api'

// App сам ходит в /api/me глобальным fetch — подменяем его до монтирования.
// Ответ ok:false держит человека на входе, ok:true — вошедшим.
const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
  const path = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
  if (path === '/api/me') {
    return new Response(null, { status: sessionOk ? 204 : 401 })
  }
  throw new Error(`неожиданный fetch: ${path}`)
})

let sessionOk = false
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

function summary(id: string, name: string) {
  return { id, name, revision: 1 }
}

function wideBoard(columns: number): Board {
  const cols: Column[] = []
  for (let i = 0; i < columns; i++) {
    cols.push({ id: `col-${i}`, name: `Колонка ${i}`, position: i, cards: [] })
  }
  return { id: 'b-1', name: 'Доска', revision: 1, authorId: 'a-1', columns: cols }
}

const emptyLabels: Label[] = []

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
  sessionOk = false
})

describe('T006: фон сцены как у short-form .stage', () => {
  test('сцена входа: радиальное маджента-свечение, стопы #05020a/#0a0414/#12041c, сетка perspective(380px) rotateX(62deg)', async () => {
    mountApp()
    const scene = await waitFor('.login-scene')

    const background = getComputedStyle(scene).backgroundImage
    expect(background, 'backgroundImage сцены не должен быть none — стили не применились?').not.toBe('none')
    expect(background, 'фон сцены должен содержать радиальное свечение (radial-gradient)').toContain(
      'radial-gradient',
    )
    expect(
      background,
      `фон сцены должен содержать маджента-свечение rgba(255, 43, 214, …), получено: ${background}`,
    ).toMatch(/rgba\(\s*255,\s*43,\s*214/)
    const normalized = background.replace(/\s+/g, ' ')
    for (const stop of ['5, 2, 10', '10, 4, 20', '18, 4, 28']) {
      expect(
        normalized,
        `фон сцены должен содержать стоп short-form #05020a/#0a0414/#12041c (rgb ${stop}), получено: ${background}`,
      ).toContain(stop)
    }

    const grid = getComputedStyle(scene, '::before')
    expect(grid.transform, 'псевдоэлемент сцены должен иметь transform перспективной сетки').not.toBe('none')
    // Chromium сериализует computed transform с округлением до 6 значащих цифр,
    // поэтому сравниваем компоненты с допуском, а не на точное равенство.
    const expected = new DOMMatrix('perspective(380px) rotateX(62deg)')
    const actual = new DOMMatrix(grid.transform)
    const components = ['m11', 'm22', 'm23', 'm32', 'm33', 'm34'] as const
    for (const component of components) {
      expect(
        Math.abs(expected[component] - actual[component]),
        `компонент ${component} сетки должен быть perspective(380px) rotateX(62deg) (${expected.toString()}), получено ${grid.transform}`,
      ).toBeLessThan(1e-5)
    }
  })
})

describe('T010: ряд колонок листается внутри окна', () => {
  test('узкий viewport, 8 колонок: ряд скроллится, страница нет, отступы ряда по 32px', async () => {
    sessionOk = true
    mockedGet.mockImplementation(async (path: string) => {
      if (path === '/api/boards') return [summary('b-1', 'Доска')] as never
      if (path === '/api/boards/b-1') return wideBoard(8) as never
      if (path === '/api/labels') return emptyLabels as never
      if (path === '/api/me') return { id: 'a-1', login: 'alfa', displayName: 'Альфа' } as never
      throw new Error(`неожиданный apiGet: ${path}`)
    })

    await page.viewport(900, 700)
    mountApp()
    await waitFor('.top-bar')
    const plate = await waitFor('.board-open')
    plate.click()
    const row = await waitFor('.columns-row')

    // Сценарий приёмки 2: центровка шапки та же, что на списке досок (T012),
    // проверяем её и на открытой доске.
    const scene = await waitFor('.scene')
    const sceneRect = scene.getBoundingClientRect()
    const titleRect = (await waitFor('.screen-title')).getBoundingClientRect()
    const logoutRect = (await waitFor('.logout-button')).getBoundingClientRect()

    const titleCenter = (titleRect.left + titleRect.right) / 2
    const sceneCenter = (sceneRect.left + sceneRect.right) / 2
    expect(
      Math.abs(titleCenter - sceneCenter),
      `на открытой доске «Brello» должен стоять по центру окна: центр заголовка ${titleCenter.toFixed(1)}, центр сцены ${sceneCenter.toFixed(1)}`,
    ).toBeLessThanOrEqual(8)

    const padding = parseFloat(getComputedStyle(scene).paddingRight)
    const sceneRightEdge = sceneRect.right - padding
    expect(
      Math.abs(logoutRect.right - sceneRightEdge),
      `на открытой доске «Выйти» должен стоять у правого края сцены: край кнопки ${logoutRect.right.toFixed(1)}, край сцены ${sceneRightEdge.toFixed(1)}`,
    ).toBeLessThanOrEqual(8)

    const titleVerticalCenter = (titleRect.top + titleRect.bottom) / 2
    const logoutVerticalCenter = (logoutRect.top + logoutRect.bottom) / 2
    expect(
      Math.abs(titleVerticalCenter - logoutVerticalCenter),
      `на открытой доске заголовок и «Выйти» должны быть вровень по высоте: расхождение центров ${Math.abs(titleVerticalCenter - logoutVerticalCenter).toFixed(1)}px`,
    ).toBeLessThanOrEqual(6)

    expect(
      row.scrollWidth,
      `ряд колонок должен быть шире окна, чтобы листаться (scrollWidth=${row.scrollWidth}, clientWidth=${row.clientWidth})`,
    ).toBeGreaterThan(row.clientWidth)

    // overflow: clip — сцена не скроллится сама (scrollLeft не меняется)…
    scene.scrollLeft = 50
    expect(
      scene.scrollLeft,
      `сцена не должна листаться вбок: overflow clip делает её нескроллируемой (scrollLeft остался ${scene.scrollLeft})`,
    ).toBe(0)
    // …и страница вместе с ней тоже (FR-008).
    window.scrollTo(100, 0)
    expect(window.scrollX, `страница не должна листаться вбок: scrollX=${window.scrollX}`).toBe(0)

    const style = getComputedStyle(row)
    const left = parseFloat(style.paddingLeft)
    const right = parseFloat(style.paddingRight)
    expect(left, `у ряда колонок слева должен быть отступ 32px, получено ${left}px`).toBe(32)
    expect(
      right,
      `у ряда колонок справа должен быть такой же отступ, как слева (32px), получено ${right}px`,
    ).toBe(32)
  })
})

describe('T012: «Brello» по центру, «Выйти» справа, вровень по высоте', () => {
  test('список досок: центр заголовка = центр окна, «Выйти» у правого края, вертикальные центры совпадают', async () => {
    sessionOk = true
    mockedGet.mockImplementation(async (path: string) => {
      if (path === '/api/boards') return [summary('b-1', 'Доска')] as never
      throw new Error(`неожиданный apiGet: ${path}`)
    })

    await page.viewport(900, 700)
    mountApp()
    await waitFor('.top-bar')

    const scene = await waitFor('.scene')
    const title = await waitFor('.screen-title')
    const logout = await waitFor('.logout-button')

    const sceneRect = scene.getBoundingClientRect()
    const titleRect = title.getBoundingClientRect()
    const logoutRect = logout.getBoundingClientRect()

    const titleCenter = (titleRect.left + titleRect.right) / 2
    const sceneCenter = (sceneRect.left + sceneRect.right) / 2
    expect(
      Math.abs(titleCenter - sceneCenter),
      `«Brello» должен стоять по центру окна: центр заголовка ${titleCenter.toFixed(1)}, центр сцены ${sceneCenter.toFixed(1)}`,
    ).toBeLessThanOrEqual(8)

    const padding = parseFloat(getComputedStyle(scene).paddingRight)
    const sceneRightEdge = sceneRect.right - padding
    expect(
      Math.abs(logoutRect.right - sceneRightEdge),
      `«Выйти» должен стоять у правого края сцены: край кнопки ${logoutRect.right.toFixed(1)}, край сцены ${sceneRightEdge.toFixed(1)}`,
    ).toBeLessThanOrEqual(8)

    const titleVerticalCenter = (titleRect.top + titleRect.bottom) / 2
    const logoutVerticalCenter = (logoutRect.top + logoutRect.bottom) / 2
    expect(
      Math.abs(titleVerticalCenter - logoutVerticalCenter),
      `заголовок и «Выйти» должны быть вровень по высоте: расхождение центров ${Math.abs(titleVerticalCenter - logoutVerticalCenter).toFixed(1)}px`,
    ).toBeLessThanOrEqual(6)
  })
})
