import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { page } from '@vitest/browser/context'
import App from './App'
import type { AssistantDialog, AssistantEntry } from './api'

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

const { apiGet, apiSend } = await import('./api')
const mockedGet = vi.mocked(apiGet)
const mockedSend = vi.mocked(apiSend)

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

/** Ждёт произвольное условие в живом DOM (по образцу waitFor выше). */
async function waitForCondition(condition: () => boolean, label: string): Promise<void> {
  const started = Date.now()
  for (;;) {
    if (condition()) return
    if (Date.now() - started > 5000) {
      throw new Error(`не дождались ${label} за 5 секунд`)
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
    // низ списка совпадает с внутренней (без padding и рамки) кромкой низа
    // панели (допуск 2px на субпиксели).
    const panelRect = panel.getBoundingClientRect()
    const panelStyle = getComputedStyle(panel)
    const panelInnerBottom =
      panelRect.bottom - parseFloat(panelStyle.paddingBottom) - parseFloat(panelStyle.borderBottomWidth)
    const listRect = list.getBoundingClientRect()
    expect(
      Math.abs(listRect.bottom - panelInnerBottom),
      `низ списка диалогов должен совпадать с внутренней кромкой низа панели: внутренний низ=${panelInnerBottom.toFixed(1)}, список bottom=${listRect.bottom.toFixed(1)}`,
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

// ---- T006: поле ввода открытой сессии (US2, feature 017-assistant-chat) ----

const EIGHT_LINES = Array.from({ length: 8 }, (_, i) => `строка ${i + 1}`).join('\n')

/** React-контролируемое поле: подменяем value через нативный сеттер и будим onChange. */
function setFieldValue(field: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set
  if (!setter) throw new Error('не нашёл нативный сеттер value')
  setter.call(field, value)
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

/** Открывает доску, панель, первый диалог и ждёт поле ввода; возвращает панель, поле и высоту панели до набора текста. */
async function openDialogView(
  entries: AssistantEntry[] = [],
): Promise<{ panel: HTMLElement; field: HTMLTextAreaElement; panelHeight: number }> {
  mockedGet.mockImplementation(async (path: string) => {
    if (path === '/api/assistant/dialogs?archived=false&boardId=b-1') return [{ ...dialog('d-0', 'Диалог 0'), boardId: 'b-1' }] as never
    if (path === '/api/assistant/dialogs?archived=true&boardId=b-1') return [] as never
    if (path === '/api/assistant/dialogs/d-0')
      return { ...dialog('d-0', 'Диалог 0'), boardId: 'b-1', entries } as never
    if (path === '/api/boards') return [{ id: 'b-1', name: 'Доска теста', revision: 1 }] as never
    if (path === '/api/boards/b-1') {
      return {
        id: 'b-1',
        name: 'Доска теста',
        revision: 1,
        authorId: 'a-1',
        columns: [],
      } as never
    }
    if (path === '/api/labels') return [] as never
    if (path === '/api/me') return { id: 'a-1', login: 'alfa', displayName: 'Альфа' } as never
    throw new Error(`неожиданный apiGet: ${path}`)
  })
  mockedSend.mockImplementation(async (_method: string, path: string) => {
    if (path === '/api/assistant/dialogs/d-0/messages') {
      return new Response(JSON.stringify(dialog('d-0', 'Диалог 0')), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    throw new Error(`неожиданный apiSend: ${path}`)
  })

  await page.viewport(900, 700)
  mountApp()
  await waitFor('.top-bar')
  const boardButton = (await waitFor('.board-open')) as HTMLButtonElement
  boardButton.click()
  // Доска открылась: основная область показывает «К списку досок», панель видит её boardId.
  await waitForCondition(
    () => (document.body.textContent ?? '').includes('К списку досок'),
    'открытая доска с кнопкой «К списку досок»',
  )
  const toggle = (await waitFor('button.assistant-toggle')) as HTMLButtonElement
  toggle.click()
  await waitFor('.assistant-dialogs')
  const firstDialog = (await waitFor('.assistant-dialogs button')) as HTMLButtonElement
  firstDialog.click()
  await waitFor('.assistant-dialog')
  const field = (await waitFor('.inline-form .field')) as HTMLTextAreaElement
  const panel = await waitFor('.assistant-panel')
  return { panel, field, panelHeight: panel.getBoundingClientRect().height }
}

describe('T006: поле ввода открытой сессии не прижато к кромке и растёт до шести строк', () => {
  test('между областью ввода и нижней кромкой панели такой же зазор, как слева и справа', async () => {
    const { panel, field } = await openDialogView()

    const form = field.closest('.inline-form') as HTMLElement
    const panelRect = panel.getBoundingClientRect()
    const formRect = form.getBoundingClientRect()
    const gapBottom = panelRect.bottom - formRect.bottom
    const gapLeft = formRect.left - panelRect.left
    const gapRight = panelRect.right - formRect.right

    expect(gapBottom, `снизу должен быть зазор до кромки панели, сейчас ${gapBottom}px`).toBeGreaterThan(0)
    expect(
      Math.abs(gapBottom - gapLeft),
      `зазор снизу ${gapBottom.toFixed(1)}px должен равняться боковому слева ${gapLeft.toFixed(1)}px`,
    ).toBeLessThanOrEqual(2)
    expect(
      Math.abs(gapBottom - gapRight),
      `зазор снизу ${gapBottom.toFixed(1)}px должен равняться боковому справа ${gapRight.toFixed(1)}px`,
    ).toBeLessThanOrEqual(2)
  })

  test('после восьми строк поле не выше 160px и листает текст внутри, панель не раздвигается', async () => {
    const { panel, field, panelHeight } = await openDialogView()

    setFieldValue(field, EIGHT_LINES)
    await frame()
    await frame()

    expect(
      field.scrollHeight,
      `текст должен листаться внутри поля: scrollHeight=${field.scrollHeight}, clientHeight=${field.clientHeight}`,
    ).toBeGreaterThan(field.clientHeight)
    const fieldHeight = field.getBoundingClientRect().height
    expect(fieldHeight, `высота поля должна держаться в потолке 160px, сейчас ${fieldHeight.toFixed(1)}px`).toBeLessThanOrEqual(160)
    const panelRect = panel.getBoundingClientRect()
    expect(
      panelRect.height,
      `панель не должна вырасти от многострочного текста: было ${panelHeight.toFixed(1)}px, стало ${panelRect.height.toFixed(1)}px`,
    ).toBeLessThanOrEqual(panelHeight + 2)
    expect(
      field.getBoundingClientRect().bottom,
      `поле не должно вылезать за нижнюю кромку панели ${panelRect.bottom.toFixed(1)}px`,
    ).toBeLessThanOrEqual(panelRect.bottom + 1)
  })

  test('Enter отправляет набранный текст одной репликой', async () => {
    const { field } = await openDialogView()

    setFieldValue(field, 'перенеси карточку Степа в Готово')
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    await frame()

    expect(mockedSend).toHaveBeenCalledWith('POST', '/api/assistant/dialogs/d-0/messages', {
      text: 'перенеси карточку Степа в Готово',
    })
  })
})

// ---- T011: цвета пузырей реплик (FR-011) ----

/** Разбирает "rgba(r, g, b, a)" вычисленного цвета рамки в числа. */
function borderColorChannels(el: HTMLElement): { r: number; g: number; b: number } {
  const color = getComputedStyle(el).borderColor
  const m = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
  if (!m) throw new Error(`не разобрал borderColor: ${color}`)
  return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) }
}

describe('FR-011: пузырь человека циановый, пузырь Брелло маджентовый', () => {
  test('рамка реплики человека циановая, реплики Брелло — маджентовая, цвета различимы', async () => {
    await openDialogView([
      { id: 'e-1', kind: 'user', body: 'перенеси Степу в Готово', toolName: null },
      { id: 'e-2', kind: 'assistant', body: 'готово, перенесла', toolName: null },
    ])
    await waitFor('.assistant-entry.assistant-user')
    await waitFor('.assistant-entry.assistant-assistant')

    const userEl = document.querySelector('.assistant-entry.assistant-user') as HTMLElement
    const brelloEl = document.querySelector('.assistant-entry.assistant-assistant') as HTMLElement
    const rootStyle = getComputedStyle(document.documentElement)
    const cyan = rootStyle.getPropertyValue('--cyan').trim()
    const magenta = rootStyle.getPropertyValue('--magenta').trim()
    const user = borderColorChannels(userEl)
    const brello = borderColorChannels(brelloEl)

    // Циан --cyan: #19e6ff — зелёный и синий каналы сильно выше красного.
    expect(
      user.g > user.r + 100 && user.b > user.r + 100,
      `рамка реплики человека (${cyan}) должна быть циановой: rgba(${user.r}, ${user.g}, ${user.b})`,
    ).toBe(true)
    // Магента --magenta: #ff2bd6 — красный канал сильно выше зелёного.
    expect(
      brello.r > brello.g + 100,
      `рамка реплики Брелло (${magenta}) должна быть маджентовой: rgba(${brello.r}, ${brello.g}, ${brello.b})`,
    ).toBe(true)
    // И пузыри не одного цвета: подмена любого из двух ломает хотя бы одно из условий выше.
    expect(`${user.r},${user.g},${user.b}`).not.toBe(`${brello.r},${brello.g},${brello.b}`)
  })

  test('рамка и имя инструмента в реплике-результате янтарные, три рамки попарно различаются', async () => {
    await openDialogView([
      { id: 'e-1', kind: 'user', body: 'переименуй колонку', toolName: null },
      { id: 'e-2', kind: 'assistant', body: 'сейчас переименую', toolName: null },
      { id: 'e-3', kind: 'tool', body: 'колонка переименована', toolName: 'rename_column' },
    ])
    await waitFor('.assistant-entry.assistant-user')
    await waitFor('.assistant-entry.assistant-assistant')
    await waitFor('.assistant-entry.assistant-tool')

    const userEl = document.querySelector('.assistant-entry.assistant-user') as HTMLElement
    const brelloEl = document.querySelector('.assistant-entry.assistant-assistant') as HTMLElement
    const toolEl = document.querySelector('.assistant-entry.assistant-tool') as HTMLElement
    const nameEl = toolEl.querySelector('.assistant-tool-name') as HTMLElement
    const amber = getComputedStyle(document.documentElement).getPropertyValue('--amber').trim()
    const user = borderColorChannels(userEl)
    const brello = borderColorChannels(brelloEl)
    const tool = borderColorChannels(toolEl)
    const nameColor = getComputedStyle(nameEl).color
    const nameMatch = nameColor.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
    if (!nameMatch) throw new Error(`не разобрал color: ${nameColor}`)
    const name = { r: Number(nameMatch[1]), g: Number(nameMatch[2]), b: Number(nameMatch[3]) }

    // Янтарь --amber: #ffb020 — красный канал сильно выше синего.
    expect(
      tool.r > tool.b + 100,
      `рамка реплики-результата инструмента (${amber}) должна быть янтарной: rgba(${tool.r}, ${tool.g}, ${tool.b})`,
    ).toBe(true)
    expect(
      name.r > name.b + 100,
      `имя инструмента (${amber}) должно быть янтарным: rgba(${name.r}, ${name.g}, ${name.b})`,
    ).toBe(true)
    // Три рамки попарно разных цветов.
    const keys = [user, brello, tool].map((c) => `${c.r},${c.g},${c.b}`)
    expect(
      new Set(keys).size === 3,
      `рамки человека, Брелло и инструмента должны попарно различаться: ${keys.join(' | ')}`,
    ).toBe(true)
  })
})
