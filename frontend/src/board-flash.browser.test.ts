import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { page, userEvent } from '@vitest/browser/context'
import App from './App'
import type { Board, Card, Column, Label } from './api'
import { FLASH_MS } from './board-flash'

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

const { apiGet, apiSend, apiSendJson } = await import('./api')
const mockedGet = vi.mocked(apiGet)
const mockedSend = vi.mocked(apiSend)
const mockedSendJson = vi.mocked(apiSendJson)

function summary(id: string, name: string) {
  return { id, name, revision: 1 }
}

function card(id: string, title: string, position: number): Card {
  return { id, title, description: '', position, assigneeId: null, labelIds: [] }
}

function boardFor(columns: Column[]): Board {
  return { id: 'b-1', name: 'Доска', revision: 1, authorId: 'a-1', columns }
}

function columnsWithCards(columnCount: number, cardsInFirst: number): Column[] {
  const cols: Column[] = []
  for (let i = 0; i < columnCount; i++) {
    const cards: Card[] = []
    if (i === 0) {
      for (let c = 0; c < cardsInFirst; c++) {
        cards.push(card(`card-${c}`, `Карточка ${c}`, c))
      }
    }
    cols.push({ id: `col-${i}`, name: `Колонка ${i}`, position: i, cards })
  }
  return cols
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

function frame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()))
}

function pointerEvent(type: string, x: number, y: number): PointerEvent {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    composed: true,
    pointerId: 1,
    isPrimary: true,
    pointerType: 'mouse',
    button: type === 'pointerdown' ? 0 : -1,
    buttons: type === 'pointerup' ? 0 : 1,
    clientX: x,
    clientY: y,
  })
}

function centerOf(el: Element): { x: number; y: number } {
  const rect = el.getBoundingClientRect()
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
}

/** Chromium отдаёт transitionDuration в секундах ("0.15s"), приводим к миллисекундам. */
function durationMs(value: string): number {
  const parsed = parseFloat(value)
  return value.endsWith('ms') ? parsed : parsed * 1000
}

type Rgba = { r: number; g: number; b: number; a: number }

/** Разбирает все rgb()/rgba() вхождения в вычисленном значении (border-color, box-shadow). */
function parseColors(value: string): Rgba[] {
  const re = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?/g
  const out: Rgba[] = []
  for (const m of value.matchAll(re)) {
    out.push({ r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) })
  }
  return out
}

const RGB_TOLERANCE = 6

function isColor(c: Rgba, r: number, g: number, b: number): boolean {
  return (
    Math.abs(c.r - r) <= RGB_TOLERANCE &&
    Math.abs(c.g - g) <= RGB_TOLERANCE &&
    Math.abs(c.b - b) <= RGB_TOLERANCE
  )
}

/** Циан var(--cyan) — #19e6ff = rgb(25, 230, 255). */
function isCyan(c: Rgba): boolean {
  return isColor(c, 25, 230, 255)
}

/** Слой мадженты rgb(255, 43, 214) с малой прозрачностью (в стилях 0.2). */
function hasWeakMagenta(colors: Rgba[]): boolean {
  return colors.some((c) => isColor(c, 255, 43, 214) && c.a > 0.05 && c.a <= 0.5)
}

/**
 * FR-001: ждём окончания перехода рамки (600ms) и проверяем computed-значения:
 * border-color — циан, box-shadow содержит слабый слой мадженты.
 */
async function expectFlashGlow(el: HTMLElement, what: string): Promise<void> {
  await vi.waitFor(
    () => {
      const style = getComputedStyle(el)
      expect(
        parseColors(style.borderColor).some(isCyan),
        `рамка ${what} должна быть цианом var(--cyan) #19e6ff, получено "${style.borderColor}"`,
      ).toBe(true)
      expect(
        hasWeakMagenta(parseColors(style.boxShadow)),
        `box-shadow ${what} должен содержать второй слой мадженты rgb(255, 43, 214) с малой прозрачностью, получено "${style.boxShadow}"`,
      ).toBe(true)
    },
    { timeout: 2000, interval: 50 },
  )
}

/** Захват за ручку и сдвиг на 20px вправо — проходит порог activationConstraint distance 4. */
async function grabAndPull(handle: HTMLElement): Promise<void> {
  const { x, y } = centerOf(handle)
  handle.dispatchEvent(pointerEvent('pointerdown', x, y))
  await frame()
  await frame()
  document.dispatchEvent(pointerEvent('pointermove', x + 20, y))
  await frame()
  await frame()
}

/** Двигаем указатель над центром цели — чтобы dnd-kit посчитал over и показал щель. */
async function hoverOver(target: Element): Promise<void> {
  const { x, y } = centerOf(target)
  document.dispatchEvent(pointerEvent('pointermove', x, y))
  await frame()
  await frame()
}

function releasePointer(): void {
  document.dispatchEvent(pointerEvent('pointerup', 0, 0))
}

/** Отпускание указателя в точке (x, y) — реальный pointerup над целью. */
function releasePointerAt(x: number, y: number): void {
  document.dispatchEvent(pointerEvent('pointerup', x, y))
}

/** Порядок заголовков колонок по экрану слева направо. */
function columnTitles(): string[] {
  return [...document.querySelectorAll('.columns-row > .column > .column-head > .column-title')].map(
    (el) => el.textContent ?? '',
  )
}

type FlashRecord = { cls: string; element: string }

const FLASH_CLASSES = ['is-landed', 'is-born', 'is-leaving']

/**
 * Наблюдатель классов вспышек: записывает ЛЮБОЕ появление is-landed / is-born /
 * is-leaving на колонках и карточках, включая вспышки короче интервала опроса.
 * Нужен там, где единичный querySelector мог бы перескочить окно FLASH_MS.
 */
function startFlashObserver(): { records: FlashRecord[]; stop(): void } {
  const records: FlashRecord[] = []
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      const el = mutation.target as HTMLElement
      const cls = FLASH_CLASSES.find((name) => el.classList.contains(name))
      if (cls !== undefined) {
        records.push({ cls, element: el.className })
      }
    }
  })
  observer.observe(document.body, { attributes: true, attributeFilter: ['class'], subtree: true })
  return {
    records,
    stop: () => observer.disconnect(),
  }
}

/** Порядок заголовков карточек в колонке по экрану сверху вниз. */
function cardTitlesIn(column: Element): string[] {
  return [...column.querySelectorAll('.card-title')].map((el) => el.textContent ?? '')
}

/** Копия списка (колонок или карточек) с переносом элемента с позиции from на позицию to. */
function reordered<T>(items: T[], from: number, to: number): T[] {
  const copy = [...items]
  const [moved] = copy.splice(from, 1)
  copy.splice(to, 0, moved!)
  return copy
}

/**
 * is-landed живёт только FLASH_MS (600ms) — ждём с частым опросом, чтобы не
 * перескочить окно пометки.
 */
async function waitForLanded(selector: string): Promise<HTMLElement> {
  const started = Date.now()
  for (;;) {
    const el = document.querySelector(selector)
    if (el instanceof HTMLElement) return el
    if (Date.now() - started > FLASH_MS * 4) {
      throw new Error(`в DOM не появился элемент ${selector} за ${FLASH_MS * 4}ms`)
    }
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

/** Пометка посадки должна сняться через FLASH_MS: опрашиваем дольше окна вспышки. */
async function expectLandedRemoved(selector: string, what: string): Promise<void> {
  await vi.waitFor(
    () => {
      expect(
        document.querySelector(selector),
        `через FLASH_MS=${FLASH_MS}ms пометка посадки на ${what} должна сняться`,
      ).toBeNull()
    },
    { timeout: FLASH_MS * 5, interval: 25 },
  )
}

async function openBoard(width = 900): Promise<void> {
  await page.viewport(width, 700)
  mountApp()
  await waitFor('.top-bar')
  const plate = await waitFor('.board-open')
  plate.click()
  await waitFor('.columns-row')
}

/** Частый опрос для вспышек короче FLASH_MS: обычный waitFor с шагом 50ms мог бы перескочить окно. */
async function waitForFast(selector: string, timeoutMs: number): Promise<HTMLElement> {
  const started = Date.now()
  for (;;) {
    const el = document.querySelector(selector)
    if (el instanceof HTMLElement) return el
    if (Date.now() - started > timeoutMs) {
      throw new Error(`в DOM не появился элемент ${selector} за ${timeoutMs}ms`)
    }
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

function mountApp(): void {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  root.render(createElement(App))
}

function mockBoard(columns: Column[]): void {
  mockedGet.mockImplementation(async (path: string) => {
    if (path === '/api/boards') return [summary('b-1', 'Доска')] as never
    if (path === '/api/boards/b-1') return boardFor(columns) as never
    if (path === '/api/labels') return emptyLabels as never
    if (path === '/api/me') return { id: 'a-1', login: 'alfa', displayName: 'Альфа' } as never
    throw new Error(`неожиданный apiGet: ${path}`)
  })
  // Перенос возвращает тот же снимок — до drop в этих тестах дело доходит редко.
  mockedSendJson.mockImplementation(async () => boardFor(columns) as never)
}

beforeEach(() => {
  window.fetch = fetchMock as typeof fetch
  // mockReset, а не clearAllMocks: реализации (в том числе отложенный промис T007)
  // должны пересоздаваться в каждом тесте, а не тянуться из предыдущего.
  mockedGet.mockReset()
  mockedSend.mockReset()
  mockedSendJson.mockReset()
})

afterEach(() => {
  releasePointer()
  window.fetch = originalFetch
  root?.unmount()
  root = null
  container?.remove()
  container = null
})

describe('T002: перенос колонки за ручку не двигает соседей и не листает страницу', () => {
  test('FR-002: захват колонки 0 за ручку: сосед на месте сразу и во время наведения, щель не шире 12px и не раздвигает соседей, страница не уезжает', async () => {
    mockBoard(columnsWithCards(8, 1))
    await openBoard()

    const row = await waitFor('.columns-row')
    // Ручка колонки лежит в её шапке (.column-head): ручки карточек внутри
    // .card тоже подходят под ".column .drag-handle", их выбирать нельзя.
    const handles = document.querySelectorAll<HTMLElement>(
      '.columns-row > .column > .column-head > .drag-handle',
    )
    expect(handles.length, 'у первой колонки должна быть ручка переноса').toBeGreaterThanOrEqual(2)

    const neighbor = document.querySelectorAll('.column')[1]
    const neighborBefore = neighbor.getBoundingClientRect()

    const rowScrollLeftBefore = row.scrollLeft
    const rowScrollWidthBefore = row.scrollWidth
    const scene = await waitFor('.scene.scene-board')
    const sceneScrollLeftBefore = scene.scrollLeft

    await grabAndPull(handles[0])

    // Колонка поднята: класс is-dragging появился — перенос реально начался.
    const lifted = await waitFor('.column.is-dragging')

    const neighborAfter = neighbor.getBoundingClientRect()
    expect(
      Math.abs(neighborAfter.left - neighborBefore.left),
      `после захвата соседняя колонка не должна сдвинуться по X: было left=${neighborBefore.left.toFixed(1)}, стало ${neighborAfter.left.toFixed(1)}`,
    ).toBeLessThan(0.5)
    expect(
      Math.abs(neighborAfter.top - neighborBefore.top),
      `после захвата соседняя колонка не должна сдвинуться по Y: было top=${neighborBefore.top.toFixed(1)}, стало ${neighborAfter.top.toFixed(1)}`,
    ).toBeLessThan(0.5)

    // Страница не уезжает: ряд, сцена и окно остаются на месте.
    expect(
      row.scrollLeft,
      `ряд колонок не должен листаться из-за переноса: было ${rowScrollLeftBefore}, стало ${row.scrollLeft}`,
    ).toBe(rowScrollLeftBefore)
    expect(
      scene.scrollLeft,
      `сцена не должна листаться из-за переноса: было ${sceneScrollLeftBefore}, стало ${scene.scrollLeft}`,
    ).toBe(sceneScrollLeftBefore)
    expect(window.scrollX, `окно не должно листаться из-за переноса: scrollX=${window.scrollX}`).toBe(0)

    // Наводим указатель на соседнюю колонку — должна показаться щель вставки.
    await hoverOver(neighbor)
    const gap = await waitFor('.drop-gap-column')
    const gapRect = gap.getBoundingClientRect()
    expect(
      gapRect.width,
      `щель вставки во время переноса не должна быть шире 12px, получено ${gapRect.width.toFixed(1)}px`,
    ).toBeLessThanOrEqual(12)

    // FR-002 в момент наведения: щель прижата к соседней колонке — за ней обычный
    // межколоночный отступ ряда (16px), не увеличенный.
    const nextColumn = gap.nextElementSibling
    expect(nextColumn, 'за щелью должна стоять соседняя колонка').not.toBeNull()
    expect(
      nextColumn!.getBoundingClientRect().left - gapRect.right,
      `щель не должна раздвигать соседей: от щели до соседней колонки должно быть ~16px (flex gap ряда), получено ${(nextColumn!.getBoundingClientRect().left - gapRect.right).toFixed(1)}px`,
    ).toBeLessThanOrEqual(18)

    // FR-002 в момент наведения: ряд вырос только на ширину щели и один отступ —
    // соседи не разъехались (swap слотов поднятой колонки — старое поведение,
    // layout-ширину ряда он не увеличивает).
    const rowGrowth = row.scrollWidth - rowScrollWidthBefore
    expect(
      rowGrowth,
      `ширина ряда во время наведения должна вырасти не больше чем на щель с отступом (щель ${gapRect.width.toFixed(1)}px), выросла на ${rowGrowth}px`,
    ).toBeLessThanOrEqual(gapRect.width + 18)

    // Поднятая колонка: рамка вспыхивает за 600ms — computed transition-duration.
    const duration = getComputedStyle(lifted).transitionDuration
    expect(
      durationMs(duration),
      `у поднятой колонки рамка должна вспыхивать за 600ms (transition-duration), получено "${duration}"`,
    ).toBe(600)

    // FR-001: свечение цианом со слабой маджентой у поднятой колонки.
    await expectFlashGlow(lifted, 'поднятой колонки')

    releasePointer()
  })
})

describe('FR-012: перенос к краю окна не сдвигает страницу', () => {
  test('узкий viewport 820px, 9 колонок: указатель удерживается у правого края — окно и сцена на месте, листается только ряд, щель не растёт', async () => {
    mockBoard(columnsWithCards(9, 0))
    await openBoard(820)

    const row = await waitFor('.columns-row')
    const handles = document.querySelectorAll<HTMLElement>(
      '.columns-row > .column > .column-head > .drag-handle',
    )
    expect(handles.length, 'должно быть девять ручек колонок').toBe(9)

    // Sanity живой геометрии: ряд при 9 колонках на 820px реально переполнен,
    // исходный scrollLeft известен — иначе сравнения ниже ничего не доказали бы.
    expect(
      row.scrollWidth,
      `ряд должен быть переполнен (scrollWidth=${row.scrollWidth}, clientWidth=${row.clientWidth})`,
    ).toBeGreaterThan(row.clientWidth)
    const rowScrollLeftBefore = row.scrollLeft
    expect(rowScrollLeftBefore, 'до переноса ряд не должен быть проскроллен').toBe(0)
    const rowScrollWidthBefore = row.scrollWidth
    const scene = await waitFor('.scene.scene-board')

    await grabAndPull(handles[0])
    await waitFor('.column.is-dragging')

    // Ведём указатель к правому краю окна (8px от него) и УДЕРЖИВАЕМ 20 кадров —
    // автоскролл dnd-kit разгоняется со временем, поэтому держим, а не тыкаем.
    const y = centerOf(row).y
    for (let i = 0; i < 20; i++) {
      document.dispatchEvent(pointerEvent('pointermove', window.innerWidth - 8, y))
      await frame()
    }

    // Ряд во время удержания листается ВНУТРИ себя (Edge «ряд по-прежнему
    // листается внутри окна»): scrollLeft вырос относительно исходного.
    expect(
      row.scrollLeft - rowScrollLeftBefore,
      `при удержании у правого края ряд должен листаться внутри окна: было scrollLeft=${rowScrollLeftBefore}, стало ${row.scrollLeft}`,
    ).toBeGreaterThanOrEqual(3)

    expect(
      window.scrollX,
      `у правого края окна страница не должна листаться вбок: scrollX=${window.scrollX}`,
    ).toBe(0)
    expect(
      window.scrollY,
      `у правого края окна страница не должна листаться вниз: scrollY=${window.scrollY}`,
    ).toBe(0)
    expect(
      document.documentElement.scrollLeft,
      `скроллящий элемент документа не должен листаться: scrollLeft=${document.documentElement.scrollLeft}`,
    ).toBe(0)
    expect(
      document.documentElement.scrollWidth,
      `страница не должна вырасти шире окна: scrollWidth=${document.documentElement.scrollWidth}, innerWidth=${window.innerWidth}`,
    ).toBeLessThanOrEqual(window.innerWidth)
    expect(
      scene.scrollLeft,
      `сцена не должна листаться при переносе у края: scrollLeft=${scene.scrollLeft}`,
    ).toBe(0)

    // Геометрия соседей у края: если щель показалась, она не шире 12px и ряд
    // вырос только на неё, как и вдали от края.
    const gap = document.querySelector('.drop-gap-column')
    if (gap !== null) {
      const gapRect = gap.getBoundingClientRect()
      expect(
        gapRect.width,
        `щель у края окна не должна быть шире 12px, получено ${gapRect.width.toFixed(1)}px`,
      ).toBeLessThanOrEqual(12)
      const rowGrowth = row.scrollWidth - rowScrollWidthBefore
      expect(
        rowGrowth,
        `ряд у края окна должен вырасти не больше чем на щель с отступом (щель ${gapRect.width.toFixed(1)}px), вырос на ${rowGrowth}px`,
      ).toBeLessThanOrEqual(gapRect.width + 18)
    }

    releasePointer()
  })
})

describe('T007: удаление колонки — пока DELETE не ответил, рамка колонки вспыхивает маджентой', () => {
  test('клик «Удалить колонку» при удержанном ответе DELETE: borderColor колонки маджента rgb(255, 43, 214), а не циановая кромка', async () => {
    mockBoard(columnsWithCards(3, 0))
    await openBoard()

    const columnName = 'Колонка 1'
    const deleteButton = await waitFor(`button[aria-label="Удалить колонку ${columnName}"]`)
    const column = deleteButton.closest('.column')
    expect(column, 'по кнопке удаления должна найтись её колонка').not.toBeNull()

    // Удерживаем ответ DELETE отложенным промисом — колонка ещё в DOM, ответ не пришёл.
    let resolveDelete: () => void = () => {}
    mockedSend.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveDelete = () => resolve(new Response(null, { status: 204 }))
        }),
    )

    deleteButton.click()

    // Ждём, пока React обработает клик и запрос ушёл (мок вызван), колонка ещё на месте.
    await vi.waitFor(() => {
      expect(mockedSend).toHaveBeenCalledWith('DELETE', `/api/columns/col-1`)
    })
    expect(document.body.contains(column), 'пока DELETE не ответил, колонка не должна исчезнуть').toBe(true)

    // Даём React перерисоваться после клика (пометка колонки появляется до ответа сети).
    await frame()
    await frame()

    // Вычисленный цвет рамки во время ожидания ответа — маджента (255, 43, 214) с допуском.
    const borderColor = getComputedStyle(column as HTMLElement).borderColor
    const match = borderColor.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?/)
    expect(match, `borderColor должен парситься как rgb/rgba, получено "${borderColor}"`).not.toBeNull()
    const [r, g, b] = [Number(match![1]), Number(match![2]), Number(match![3])]
    const tolerance = 4
    expect(
      Math.abs(r - 255),
      `красный компонент рамки должен быть ~255, получено "${borderColor}"`,
    ).toBeLessThanOrEqual(tolerance)
    expect(
      Math.abs(g - 43),
      `зелёный компонент рамки должен быть ~43 (маджента, не циановая кромка), получено "${borderColor}"`,
    ).toBeLessThanOrEqual(tolerance)
    expect(
      Math.abs(b - 214),
      `синий компонент рамки должен быть ~214, получено "${borderColor}"`,
    ).toBeLessThanOrEqual(tolerance)

    // Отвечаем на DELETE — после ответа тест заканчивается; удержание и снятие пометки доказывает другой слой.
    resolveDelete()
  })
})

describe('T002: перенос карточки за ручку — соседняя карточка на месте, рамка за 600ms', () => {
  test('FR-002: захват карточки 0 за ручку: карточка 1 на месте сразу и во время наведения, щель не раздвигает соседей, transition-duration 600ms', async () => {
    mockBoard(columnsWithCards(2, 2))
    await openBoard()

    const row = await waitFor('.columns-row')
    const firstColumn = document.querySelectorAll('.column')[0]
    const cardHandles = firstColumn.querySelectorAll<HTMLElement>('.card .drag-handle')
    expect(cardHandles.length, 'в первой колонке должно быть две карточки').toBe(2)

    const neighborCard = firstColumn.querySelectorAll('.card')[1]
    const neighborBefore = neighborCard.getBoundingClientRect()
    const rowScrollLeftBefore = row.scrollLeft
    const list = firstColumn.querySelector('.card-list')
    expect(list, 'в колонке должен быть список карточек .card-list').not.toBeNull()
    const listScrollHeightBefore = list!.scrollHeight

    await grabAndPull(cardHandles[0])

    const liftedCard = await waitFor('.card.is-dragging')

    const neighborAfter = neighborCard.getBoundingClientRect()
    expect(
      Math.abs(neighborAfter.left - neighborBefore.left),
      `после захвата соседняя карточка не должна сдвинуться по X: было left=${neighborBefore.left.toFixed(1)}, стало ${neighborAfter.left.toFixed(1)}`,
    ).toBeLessThan(0.5)
    expect(
      Math.abs(neighborAfter.top - neighborBefore.top),
      `после захвата соседняя карточка не должна сдвинуться по Y: было top=${neighborBefore.top.toFixed(1)}, стало ${neighborAfter.top.toFixed(1)}`,
    ).toBeLessThan(0.5)

    expect(
      row.scrollLeft,
      `ряд колонок не должен листаться из-за переноса карточки: было ${rowScrollLeftBefore}, стало ${row.scrollLeft}`,
    ).toBe(rowScrollLeftBefore)

    // FR-002 в момент наведения: щель карточки видна, список вырос только на неё.
    await hoverOver(neighborCard)
    const gap = await waitFor('.drop-gap-card')
    const gapRect = gap.getBoundingClientRect()
    expect(
      gapRect.height,
      `щель вставки карточки не должна быть выше 12px, получено ${gapRect.height.toFixed(1)}px`,
    ).toBeLessThanOrEqual(12)
    const listGrowth = list!.scrollHeight - listScrollHeightBefore
    expect(
      listGrowth,
      `список карточек должен вырасти не больше чем на щель с отступом (щель ${gapRect.height.toFixed(1)}px), вырос на ${listGrowth}px`,
    ).toBeLessThanOrEqual(gapRect.height + 10)

    const duration = getComputedStyle(liftedCard).transitionDuration
    expect(
      durationMs(duration),
      `у поднятой карточки рамка должна вспыхивать за 600ms (transition-duration), получено "${duration}"`,
    ).toBe(600)

    // FR-001: свечение цианом со слабой маджентой у поднятой карточки.
    await expectFlashGlow(liftedCard, 'поднятой карточки')

    releasePointer()
  })
})

describe('FR003: перенос колонки мышью на новое место — уходит move, посадка на новом месте, вспышка гаснет', () => {
  test('колонку 0 отпускают над колонкой 2: POST /api/columns/col-0/move, снимок сервера показывает новый порядок, is-landed снята через FLASH_MS', async () => {
    const columns = columnsWithCards(4, 0)
    mockBoard(columns)
    // Сервер применяет перенос и возвращает снимок с новым порядком.
    const finalColumns = reordered(columns, 0, 2)
    mockedSendJson.mockImplementation(async () => boardFor(finalColumns) as never)
    await openBoard()

    const handles = document.querySelectorAll<HTMLElement>(
      '.columns-row > .column > .column-head > .drag-handle',
    )
    expect(handles.length, 'должно быть четыре ручки колонок').toBe(4)
    const target = document.querySelectorAll('.columns-row > .column')[2]!

    await grabAndPull(handles[0]!)
    await waitFor('.column.is-dragging')
    await hoverOver(target)
    const { x, y } = centerOf(target)
    releasePointerAt(x, y)

    await vi.waitFor(() => {
      expect(mockedSendJson).toHaveBeenCalledWith('POST', '/api/columns/col-0/move', { index: 2 })
    })

    // Посадка: пометка живёт FLASH_MS — опрашиваем часто.
    const landed = await waitForLanded('.column.is-landed')
    expect(
      landed.querySelector('.column-title')?.textContent,
      'пометка посадки должна стоять на перенесённой колонке 0',
    ).toBe('Колонка 0')
    expect(
      columnTitles(),
      'после ответа сервера колонка 0 должна стоять на новом месте (третьей)',
    ).toEqual(['Колонка 1', 'Колонка 2', 'Колонка 0', 'Колонка 3'])

    await expectLandedRemoved('.column.is-landed', 'перенесённой колонке')
    expect(
      document.querySelector('.column.is-dragging'),
      'после посадки не должно оставаться пометки переноса',
    ).toBeNull()
    expect(
      columnTitles(),
      'после снятия вспышки колонка 0 остаётся на новом месте',
    ).toEqual(['Колонка 1', 'Колонка 2', 'Колонка 0', 'Колонка 3'])
  })
})

describe('FR003: перенос карточки мышью ниже в той же колонке — уходит move, посадка на новом месте', () => {
  test('карточку 0 отпускают над карточкой 2: POST /api/cards/card-0/move, порядок сверху вниз новый, is-landed снята через FLASH_MS', async () => {
    const columns = columnsWithCards(1, 3)
    mockBoard(columns)
    const finalColumns: Column[] = [
      { ...columns[0]!, cards: [...reordered(columns[0]!.cards, 0, 1)] },
    ]
    mockedSendJson.mockImplementation(async () => boardFor(finalColumns) as never)
    await openBoard()

    const firstColumn = document.querySelectorAll('.column')[0]
    const cardHandles = firstColumn.querySelectorAll<HTMLElement>('.card .drag-handle')
    expect(cardHandles.length, 'в колонке должно быть три карточки').toBe(3)
    const target = firstColumn.querySelectorAll('.card')[2]!

    await grabAndPull(cardHandles[0]!)
    await waitFor('.card.is-dragging')
    await hoverOver(target)
    const { x, y } = centerOf(target)
    releasePointerAt(x, y)

    await vi.waitFor(() => {
      expect(mockedSendJson).toHaveBeenCalledWith('POST', '/api/cards/card-0/move', {
        columnId: 'col-0',
        index: 1,
      })
    })

    const landed = await waitForLanded('.card.is-landed')
    expect(
      landed.querySelector('.card-title')?.textContent,
      'пометка посадки должна стоять на перенесённой карточке 0',
    ).toBe('Карточка 0')
    expect(
      cardTitlesIn(firstColumn),
      'после ответа сервера карточка 0 должна стоять на новом месте (второй сверху)',
    ).toEqual(['Карточка 1', 'Карточка 0', 'Карточка 2'])

    await expectLandedRemoved('.card.is-landed', 'перенесённой карточке')
    expect(
      document.querySelector('.card.is-dragging'),
      'после посадки не должно оставаться пометки переноса',
    ).toBeNull()
    expect(
      cardTitlesIn(firstColumn),
      'после снятия вспышки карточка 0 остаётся на новом месте',
    ).toEqual(['Карточка 1', 'Карточка 0', 'Карточка 2'])
  })
})

describe('FR003: перенос колонки с клавиатуры — Space, ArrowLeft, Space', () => {
  test('фокус на ручке «Перенести колонку Колонка 1»: Space → ArrowLeft → Space даёт POST /api/columns/col-1/move и посадку на новом месте', async () => {
    const columns = columnsWithCards(3, 0)
    mockBoard(columns)
    const finalColumns = reordered(columns, 1, 0)
    mockedSendJson.mockImplementation(async () => boardFor(finalColumns) as never)
    await openBoard()

    const handle = await waitFor('button[aria-label="Перенести колонку Колонка 1"]')
    handle.focus()

    // Захват с клавиатуры, перенос на одну позицию влево, отпускание.
    await userEvent.keyboard('{Space}')
    await waitFor('.column.is-dragging')
    await userEvent.keyboard('{ArrowLeft}')
    await frame()
    await frame()
    await userEvent.keyboard('{Space}')

    await vi.waitFor(() => {
      expect(mockedSendJson).toHaveBeenCalledWith('POST', '/api/columns/col-1/move', { index: 0 })
    })

    const landed = await waitForLanded('.column.is-landed')
    expect(
      landed.querySelector('.column-title')?.textContent,
      'пометка посадки должна стоять на перенесённой с клавиатуры колонке 1',
    ).toBe('Колонка 1')
    expect(
      columnTitles(),
      'после ответа сервера колонка 1 должна стоять первой',
    ).toEqual(['Колонка 1', 'Колонка 0', 'Колонка 2'])

    await expectLandedRemoved('.column.is-landed', 'перенесённой с клавиатуры колонке')
    expect(
      document.querySelector('.column.is-dragging'),
      'после посадки не должно оставаться пометки переноса',
    ).toBeNull()
    expect(
      columnTitles(),
      'после снятия вспышки колонка 1 остаётся на новом месте',
    ).toEqual(['Колонка 1', 'Колонка 0', 'Колонка 2'])
  })
})

describe('FR004: перенос без смены порядка — пометка посадки не ставится', () => {
  test('карточку 0 отпускают над соседней карточкой снизу: cardMove шлёт прежний индекс 0, сервер вернул прежний порядок — is-landed нигде нет', async () => {
    const columns = columnsWithCards(1, 3)
    mockBoard(columns)
    // Сервер применил прежний индекс — порядок не изменился, только ревизия.
    mockedSendJson.mockImplementation(
      async () => ({ ...boardFor(columns), revision: 2 }) as never,
    )
    await openBoard()

    const firstColumn = document.querySelectorAll('.column')[0]
    const cardHandles = firstColumn.querySelectorAll<HTMLElement>('.card .drag-handle')
    expect(cardHandles.length, 'в колонке должно быть три карточки').toBe(3)
    const below = firstColumn.querySelectorAll('.card')[1]!

    await grabAndPull(cardHandles[0]!)
    await waitFor('.card.is-dragging')
    await hoverOver(below)
    // Вспышка живёт FLASH_MS=600ms — точечный querySelector и опрос могли бы её
    // пропустить, поэтому ЛЮБОЕ появление класса ловит MutationObserver.
    const flash = startFlashObserver()
    const { x, y } = centerOf(below)
    releasePointerAt(x, y)

    // Отпускание над соседней карточкой снизу даёт прежний индекс.
    await vi.waitFor(() => {
      expect(mockedSendJson).toHaveBeenCalledWith('POST', '/api/cards/card-0/move', {
        columnId: 'col-0',
        index: 0,
      })
    })

    // Сразу после отпускания пометки посадки нет ни на одном элементе.
    expect(
      document.querySelector('.is-landed'),
      'при переносе без смены порядка пометка посадки не должна ставиться сразу',
    ).toBeNull()
    // И после окна вспышки (дольше FLASH_MS) она не появилась и не осталась:
    // судим по журналу наблюдателя, а не по моментальному срезу DOM.
    const until = Date.now() + FLASH_MS * 3
    while (Date.now() < until) {
      await frame()
    }
    flash.stop()
    expect(
      flash.records,
      `после успешного ответа без смены порядка пометка посадки не должна появиться даже в окно FLASH_MS=${FLASH_MS}ms, наблюдатель записал: ${JSON.stringify(flash.records)}`,
    ).toEqual([])
    expect(
      document.querySelector('.card.is-dragging'),
      'после отпускания пометка переноса должна сняться',
    ).toBeNull()
    expect(
      cardTitlesIn(firstColumn),
      'порядок карточек не должен измениться',
    ).toEqual(['Карточка 0', 'Карточка 1', 'Карточка 2'])
  })
})

describe('FR011: при reduced-motion перенос не ставит вспышек', () => {
  test('перенос колонки мышью на новое место: запрос ушёл, элемент сразу на новом месте, наблюдатель не видел is-landed / is-born / is-leaving', async () => {
    const originalMatchMedia = window.matchMedia
    // Режим подменён честно только для этого теста: page.emulateMedia в
    // @vitest/browser 3.2.7 нет, поэтому CSS media-блок prefers-reduced-motion
    // при этом НЕ активен — проверяется только то, что код (flashLanded /
    // flashBorn / flashLeaving) не ставит классы вспышек.
    window.matchMedia = ((query: string) => {
      if (query === '(prefers-reduced-motion: reduce)') {
        return {
          matches: true,
          media: query,
          onchange: null,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          addListener: vi.fn(),
          removeListener: vi.fn(),
          dispatchEvent: vi.fn(),
        } as unknown as MediaQueryList
      }
      return originalMatchMedia.call(window, query)
    }) as typeof window.matchMedia

    let flash = { records: [] as FlashRecord[], stop: () => {} }
    try {
      const columns = columnsWithCards(4, 0)
      mockBoard(columns)
      const finalColumns = reordered(columns, 0, 2)
      mockedSendJson.mockImplementation(async () => boardFor(finalColumns) as never)
      await openBoard()

      const handles = document.querySelectorAll<HTMLElement>(
        '.columns-row > .column > .column-head > .drag-handle',
      )
      expect(handles.length, 'должно быть четыре ручки колонок').toBe(4)
      const target = document.querySelectorAll('.columns-row > .column')[2]!

      await grabAndPull(handles[0]!)
      await waitFor('.column.is-dragging')
      await hoverOver(target)
      flash = startFlashObserver()
      const { x, y } = centerOf(target)
      releasePointerAt(x, y)

      await vi.waitFor(() => {
        expect(mockedSendJson).toHaveBeenCalledWith('POST', '/api/columns/col-0/move', { index: 2 })
      })

      // Элемент на новом месте сразу после применённого ответа (без вспышки):
      // ждём коммит снимка опросом — вызов мока и applyBoard разделены промисом.
      await vi.waitFor(
        () => {
          expect(
            columnTitles(),
            'при reduced-motion колонка 0 должна стоять на новом месте сразу после ответа',
          ).toEqual(['Колонка 1', 'Колонка 2', 'Колонка 0', 'Колонка 3'])
        },
        { timeout: 2000, interval: 25 },
      )

      // И после окна вспышки ни один класс вспышки не появлялся вовсе.
      const until = Date.now() + FLASH_MS * 3
      while (Date.now() < until) {
        await frame()
      }
      expect(
        flash.records,
        `при reduced-motion ни is-landed, ни is-born, ни is-leaving не должны появляться, наблюдатель записал: ${JSON.stringify(flash.records)}`,
      ).toEqual([])
      expect(
        document.querySelector('.is-landed, .is-born, .is-leaving'),
        'при reduced-motion в DOM не должно остаться ни одного класса вспышки',
      ).toBeNull()
    } finally {
      flash.stop()
      window.matchMedia = originalMatchMedia
    }
  })
})

describe('FR003: перенос карточки с клавиатуры — Space, ArrowDown, ArrowDown, Space', () => {
  test('фокус на ручке «Перенести карточку Карточка 0»: Space → ArrowDown ×2 → Space даёт POST /api/cards/card-0/move и посадку на новом месте', async () => {
    const columns = columnsWithCards(1, 3)
    mockBoard(columns)
    const finalColumns: Column[] = [
      { ...columns[0]!, cards: [...reordered(columns[0]!.cards, 0, 1)] },
    ]
    mockedSendJson.mockImplementation(async () => boardFor(finalColumns) as never)
    await openBoard()

    const handle = await waitFor('button[aria-label="Перенести карточку Карточка 0"]')
    handle.focus()

    // Захват с клавиатуры, спуск через две соседние карточки (одна стрелка даёт
    // прежний индекс 0 — это путь FR004), отпускание.
    await userEvent.keyboard('{Space}')
    await waitFor('.card.is-dragging')
    await userEvent.keyboard('{ArrowDown}')
    await userEvent.keyboard('{ArrowDown}')
    await frame()
    await frame()
    await userEvent.keyboard('{Space}')

    await vi.waitFor(() => {
      expect(mockedSendJson).toHaveBeenCalledWith('POST', '/api/cards/card-0/move', {
        columnId: 'col-0',
        index: 1,
      })
    })

    const landed = await waitForLanded('.card.is-landed')
    expect(
      landed.querySelector('.card-title')?.textContent,
      'пометка посадки должна стоять на перенесённой с клавиатуры карточке 0',
    ).toBe('Карточка 0')
    const firstColumn = document.querySelectorAll('.column')[0]
    expect(
      cardTitlesIn(firstColumn),
      'после ответа сервера карточка 0 должна стоять на новом месте (второй сверху)',
    ).toEqual(['Карточка 1', 'Карточка 0', 'Карточка 2'])

    await expectLandedRemoved('.card.is-landed', 'перенесённой с клавиатуры карточке')
    expect(
      document.querySelector('.card.is-dragging'),
      'после посадки не должно оставаться пометки переноса',
    ).toBeNull()
    expect(
      cardTitlesIn(firstColumn),
      'после снятия вспышки карточка 0 остаётся на новом месте',
    ).toEqual(['Карточка 1', 'Карточка 0', 'Карточка 2'])
  })
})

describe('FR003: верхняя граница длительности вспышки посадки', () => {
  test('колонку 0 переносят мышью на новое место: MutationObserver с performance.now() замеряет, что is-landed снялась не мгновенно и не дольше 2×FLASH_MS', async () => {
    const columns = columnsWithCards(4, 0)
    mockBoard(columns)
    const finalColumns = reordered(columns, 0, 2)
    mockedSendJson.mockImplementation(async () => boardFor(finalColumns) as never)
    await openBoard()

    const handles = document.querySelectorAll<HTMLElement>(
      '.columns-row > .column > .column-head > .drag-handle',
    )
    expect(handles.length, 'должно быть четыре ручки колонок').toBe(4)
    const target = document.querySelectorAll('.columns-row > .column')[2]!

    await grabAndPull(handles[0]!)
    await waitFor('.column.is-dragging')
    await hoverOver(target)

    // Наблюдатель ставим ДО отпускания: он не может пропустить окно FLASH_MS,
    // в отличие от моментального querySelector. Появление ловим на любом .column
    // с именем «Колонка 0» — React может подменить DOM-узел при применении снимка,
    // поэтому имя проверяем по актуальному DOM внутри колбэка, а не держим ссылку.
    let appearedAt: number | undefined
    let removedAt: number | undefined
    let hadLanded = false
    const isMovedColumn = (el: Element): boolean =>
      el.classList.contains('column') && el.querySelector('.column-title')?.textContent === 'Колонка 0'
    const observer = new MutationObserver((mutations) => {
      const now = performance.now()
      for (const mutation of mutations) {
        const el = mutation.target as HTMLElement
        if (!isMovedColumn(el)) continue
        if (el.classList.contains('is-landed')) {
          if (appearedAt === undefined) appearedAt = now
          hadLanded = true
        } else if (hadLanded && removedAt === undefined) {
          removedAt = now
        }
      }
    })
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'], subtree: true })

    const { x, y } = centerOf(target)
    try {
      releasePointerAt(x, y)

      await vi.waitFor(() => {
        expect(mockedSendJson).toHaveBeenCalledWith('POST', '/api/columns/col-0/move', { index: 2 })
      })

      await vi.waitFor(
        () => {
          expect(
            removedAt,
            `пометка is-landed должна сняться после появления (наблюдатель: appearedAt=${appearedAt}, removedAt=${removedAt})`,
          ).toBeDefined()
        },
        { timeout: FLASH_MS * 5, interval: 25 },
      )
      expect(
        appearedAt,
        `наблюдатель должен был увидеть появление is-landed на «Колонка 0» (removedAt=${removedAt})`,
      ).toBeDefined()

      const lifetime = (removedAt as number) - (appearedAt as number)
      // Замер идёт от появления класса до его снятия: таймер снятия не может
      // сработать раньше FLASH_MS. Нижняя граница допускает задержку колбэка
      // MutationObserver (appearedAt пишется из колбэка и на медленном CI
      // отстаёт на ~1ms): FLASH_MS - OBSERVER_EPSILON_MS по-прежнему красит
      // мутанта «применить через 1 мс» (1ms ≪ FLASH_MS - 5ms), а не только
      // «снять сразу».
      const OBSERVER_EPSILON_MS = 5
      expect(
        lifetime,
        `вспышка посадки должна жить не меньше FLASH_MS=${FLASH_MS}ms минус допуск наблюдателя ${OBSERVER_EPSILON_MS}ms (мутант «класс снят почти сразу» должен краснеть), замерено ${lifetime}ms`,
      ).toBeGreaterThanOrEqual(FLASH_MS - OBSERVER_EPSILON_MS)
      expect(
        lifetime,
        `вспышка посадки должна гаснуть не дольше 2×FLASH_MS=${FLASH_MS * 2}ms (мутант «класс не снимается никогда» должен краснеть), замерено ${lifetime}ms`,
      ).toBeLessThanOrEqual(FLASH_MS * 2)
    } finally {
      observer.disconnect()
    }
  })
})

describe('FR005 (US2): появление новой колонки — вспышка цианом без мадженты и спокойная кромка', () => {
  test('создание колонки через форму: у новой колонки is-born, border-color циан rgb(25,230,255), box-shadow без мадженты; через FLASH_MS класс снят и рамка rgba(25,230,255,0.4)', async () => {
    const columns = columnsWithCards(1, 0)
    mockBoard(columns)
    const bornColumn: Column = { id: 'col-new', name: 'В работе', position: 1, cards: [] }
    mockedSendJson.mockImplementation(async () =>
      ({ ...boardFor(columns), revision: 2, columns: [...columns, bornColumn] }) as never,
    )
    await openBoard()

    const input = await waitFor('input[aria-label="Название новой колонки"]')
    await userEvent.fill(input, 'В работе')
    const submit = await waitFor('form.new-column button[type="submit"]')
    await userEvent.click(submit)

    await vi.waitFor(() => {
      expect(mockedSendJson).toHaveBeenCalledWith('POST', '/api/boards/b-1/columns', { name: 'В работе' })
    })

    // Окно вспышки FLASH_MS=600ms — опрашиваем часто, чтобы не перескочить is-born.
    const born = await waitForFast('.column.is-born', FLASH_MS * 3)
    expect(
      born.querySelector('.column-title')?.textContent,
      'пометка появления должна стоять на созданной колонке',
    ).toBe('В работе')

    const during = getComputedStyle(born)
    expect(
      parseColors(during.borderColor).some(isCyan),
      `рамка новой колонки при появлении должна быть цианом rgb(25, 230, 255), получено "${during.borderColor}"`,
    ).toBe(true)
    expect(
      parseColors(during.boxShadow).some((c) => isColor(c, 255, 43, 214)),
      `box-shadow при появлении не должен содержать мадженту rgb(255, 43, 214) ни в одном слое, получено "${during.boxShadow}"`,
    ).toBe(false)
    // Сама вспышка: у спокойной колонки в box-shadow цианового слоя нет вообще
    // (только inset-слой rgba(233,230,242,0.08)), поэтому внешнее циановое
    // свечение с заметной альфой доказывает анимацию, а не спокойный вид.
    // Читаем computed-стиль сразу после появления класса: анимация идёт, альфа
    // между 0.5 (from) и 0.08 (to) — берём порог с запасом вниз.
    expect(
      parseColors(during.boxShadow).some((c) => isCyan(c) && c.a >= 0.15),
      `в момент is-born box-shadow должен показывать внешнее свечение цианом rgb(25, 230, 255) с альфой не ниже 0.15 (в keyframes from 0 0 20px rgba(25,230,255,0.5)), получено "${during.boxShadow}"`,
    ).toBe(true)
    // Второе независимое доказательство вспышки — вычисленная анимация:
    // animation-name из keyframes и длительность FLASH_MS.
    expect(
      during.animationName,
      `в момент is-born должна идти анимация born-flash-column, получено animation-name "${during.animationName}"`,
    ).toBe('born-flash-column')
    expect(
      durationMs(during.animationDuration),
      `анимация появления должна длиться 600ms (FLASH_MS), получено animation-duration "${during.animationDuration}"`,
    ).toBe(600)

    // Через FLASH_MS пометка снята — на том же DOM-узле (ключ col-new не менялся).
    await expectLandedRemoved('.column.is-born', 'новой колонке')
    expect(
      born.isConnected,
      'колонка должна остаться на доске после снятия вспышки',
    ).toBe(true)

    const after = getComputedStyle(born)
    const calm = parseColors(after.borderColor)[0]
    expect(
      calm !== undefined && isCyan(calm),
      `спокойная рамка новой колонки должна остаться циановой по цвету, получено "${after.borderColor}"`,
    ).toBe(true)
    expect(
      calm === undefined ? -1 : Math.abs(calm.a - 0.4),
      `прозрачность спокойной кромки должна быть ~0.4, получено "${after.borderColor}"`,
    ).toBeLessThanOrEqual(0.06)
    expect(
      parseColors(after.boxShadow).some((c) => isColor(c, 255, 43, 214)),
      `спокойный box-shadow не должен содержать мадженту, получено "${after.boxShadow}"`,
    ).toBe(false)
    // Спокойный вид: внешнего цианового свечения больше нет (только inset-слой).
    expect(
      parseColors(after.boxShadow).some((c) => isCyan(c) && c.a >= 0.05),
      `после снятия is-born box-shadow не должен содержать внешнего цианового свечения, получено "${after.boxShadow}"`,
    ).toBe(false)
    expect(
      after.animationName,
      `после снятия is-born анимации быть не должно, получено animation-name "${after.animationName}"`,
    ).toBe('none')
    expect(
      columnTitles(),
      'новая колонка должна стоять на доске после снятия вспышки',
    ).toEqual(['Колонка 0', 'В работе'])
  })
})

describe('SC002: у спокойных колонки и карточки нет плавного перехода — вспышка не имеет хвоста', () => {
  test('вычисленный transitionDuration спокойных .column и .card нулевой по всем значениям через запятую', async () => {
    mockBoard(columnsWithCards(2, 3))
    await openBoard()

    // Спокойные элементы: ни одного класса вспышки или переноса. Считаем только
    // настоящие колонки ряда — форма «Новая колонка» тоже .column (new-column).
    const calmColumns = [
      ...document.querySelectorAll<HTMLElement>('.columns-row > article.column:not(.new-column)'),
    ].filter(
      (el) =>
        !el.className.includes('is-landed') &&
        !el.className.includes('is-born') &&
        !el.className.includes('is-leaving') &&
        !el.className.includes('is-dragging'),
    )
    expect(calmColumns.length, 'на доске должны быть спокойные колонки').toBe(2)
    const calmCards = [...document.querySelectorAll<HTMLElement>('.card')].filter(
      (el) =>
        !el.className.includes('is-landed') &&
        !el.className.includes('is-born') &&
        !el.className.includes('is-leaving') &&
        !el.className.includes('is-dragging'),
    )
    expect(calmCards.length, 'на доске должны быть спокойные карточки').toBe(3)

    // Все перечисленные через запятую длительности должны быть нулевыми:
    // спокойный элемент не должен доезжать никаким переходом после вспышки.
    const zeroDurations = (value: string): number[] =>
      value.split(',').map((part) => durationMs(part.trim()))
    for (const column of calmColumns) {
      const durations = zeroDurations(getComputedStyle(column).transitionDuration)
      expect(
        durations.some((d) => d !== 0),
        `у спокойной колонки «${column.querySelector('.column-title')?.textContent}» не должно быть ненулевой transition-duration, получено "${getComputedStyle(column).transitionDuration}"`,
      ).toBe(false)
    }
    for (const cardEl of calmCards) {
      const durations = zeroDurations(getComputedStyle(cardEl).transitionDuration)
      expect(
        durations.some((d) => d !== 0),
        `у спокойной карточки «${cardEl.querySelector('.card-title')?.textContent}» не должно быть ненулевой transition-duration, получено "${getComputedStyle(cardEl).transitionDuration}"`,
      ).toBe(false)
    }
  })
})
