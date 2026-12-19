import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { act } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import App from './App'
import Board from './Board'
import type { LiveHandlers } from './live'

// Панель помощника ходит в сеть через fetch (apiGet / apiSend), а App проверяет сессию голым fetch,
// поэтому подменяем сам fetch: один маршрутизатор на все пути, как их видит сервер.

const connectLiveMock = vi.hoisted(() =>
  vi.fn((_boardId: string, _handlers: LiveHandlers) => ({ close: vi.fn() })),
)

vi.mock('./live', () => ({ connectLive: connectLiveMock }))

const BOARD_ID = 'b-1'
const BOARD_NAME = 'Проект Альфа'
const DIALOG_ID = 'd-1'
const DIALOG_TITLE = 'Создай доску test-test'
const OTHER_TITLE = 'Вторая задача'
const EMPTY_DIALOGS = /Диалогов пока нет|Нет диалогов|Диалогов нет/i

type Entry = { id: string; kind: 'user' | 'tool' | 'marker'; body: string; toolName: string | null }

type Dialog = {
  id: string
  title: string
  status: 'active' | 'archived'
  boardId: string | null
  openBoardId: string | null
  promptTokens: number
  contextTokens: number
  turn: 'idle' | 'queued' | 'running' | 'unavailable' | 'rejected'
  position: number | null
  entries: Entry[]
}

function dialog(overrides: Partial<Dialog> = {}): Dialog {
  return {
    id: DIALOG_ID,
    title: DIALOG_TITLE,
    status: 'active',
    boardId: null,
    openBoardId: null,
    promptTokens: 1200,
    contextTokens: 16384,
    turn: 'idle',
    position: null,
    entries: [],
    ...overrides,
  }
}

type Call = { method: string; path: string; body: string | null }

let active: Dialog[]
let archived: Dialog[]
let detail: Dialog
let calls: Call[]
// Ставит GET открытого диалога на паузу: держим загрузку, пока тест проверит промежуточное состояние.
let holdDetail = false
let releaseDetail: (() => void) | null = null

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function boardModel() {
  return {
    id: BOARD_ID,
    name: BOARD_NAME,
    revision: 1,
    authorId: 'author-1',
    columns: [{ id: 'col-1', name: 'Сделать', position: 0, cards: [] }],
  }
}

function route(method: string, path: string): Response | Promise<Response> {
  if (path === '/api/me') return json({ id: 'u-1', login: 'alfa', displayName: 'Альфа' })
  if (method === 'GET' && path === '/api/boards') return json([{ id: BOARD_ID, name: BOARD_NAME, revision: 1 }])
  if (method === 'GET' && path === `/api/boards/${BOARD_ID}`) return json(boardModel())
  if (method === 'GET' && path === '/api/labels') return json([])
  if (method === 'GET' && path === '/api/assistant/dialogs?archived=false') return json(active)
  if (method === 'GET' && path === '/api/assistant/dialogs?archived=true') return json(archived)
  if (method === 'GET' && path === '/api/assistant/dialogs') return json(active)
  if (method === 'GET' && path === `/api/assistant/dialogs/${detail.id}`) {
    if (holdDetail) {
      return new Promise<Response>((resolve) => {
        releaseDetail = () => resolve(json(detail))
      })
    }
    return json(detail)
  }
  if (method === 'POST' && path === '/api/assistant/dialogs') {
    const created: Dialog = dialog({ id: 'd-new', title: 'Черновик', entries: [] })
    active = [...active, created]
    return json(created)
  }
  if (method === 'POST' && path === `/api/assistant/dialogs/${detail.id}/archive`) {
    const moved: Dialog = { ...detail, status: 'archived' }
    active = active.filter((entry) => entry.id !== detail.id)
    archived = [moved, ...archived]
    return json(moved)
  }
  return json({ message: `неожиданный запрос ${method} ${path}` }, 404)
}

beforeEach(() => {
  vi.clearAllMocks()
  active = []
  archived = []
  detail = dialog()
  calls = []
  holdDetail = false
  releaseDetail = null
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url
      const method = init?.method ?? 'GET'
      calls.push({ method, path, body: typeof init?.body === 'string' ? init.body : null })
      return route(method, path)
    }),
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function called(method: string, path: string): boolean {
  return calls.some((call) => call.method === method && call.path === path)
}

function assistantCalls(): Call[] {
  return calls.filter((call) => call.path.startsWith('/api/assistant'))
}

async function mountApp(): Promise<ReturnType<typeof userEvent.setup>> {
  render(<App />)
  await screen.findByText(BOARD_NAME)
  return userEvent.setup()
}

function brelloButton(): HTMLElement {
  return screen.getByRole('button', { name: 'BRELLO AI' })
}

async function openPanel(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(brelloButton())
}

async function openDialog(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await openPanel(user)
  await user.click(await screen.findByText(DIALOG_TITLE))
  await waitFor(() => expect(called('GET', `/api/assistant/dialogs/${DIALOG_ID}`)).toBe(true))
}

function bodyText(): string {
  return document.body.textContent ?? ''
}

test('после входа в шапке есть «BRELLO AI», панель закрыта, список досок, снег и «Выйти» на месте', async () => {
  active = [dialog()]
  await mountApp()

  expect(brelloButton()).toBeTruthy()
  expect(screen.getByText(BOARD_NAME)).toBeTruthy()
  expect(screen.getByRole('button', { name: /Снег/ })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Выйти' })).toBeTruthy()

  // Закрытая панель не показывает ни список диалогов, ни поле ввода, ни в сеть за диалогами не ходит.
  expect(screen.queryByText(DIALOG_TITLE)).toBeNull()
  expect(screen.queryByText(EMPTY_DIALOGS)).toBeNull()
  const textboxNames = screen.queryAllByRole('textbox').map((box) => box.getAttribute('aria-label'))
  expect(textboxNames).toEqual(['Название доски'])
  expect(assistantCalls()).toEqual([])
})

test('«BRELLO AI» открывает панель с пустым состоянием, повторный клик скрывает её, список досок остаётся', async () => {
  const user = await mountApp()

  await openPanel(user)

  expect(await screen.findByText(EMPTY_DIALOGS)).toBeTruthy()
  expect(called('GET', '/api/assistant/dialogs?archived=false')).toBe(true)
  expect(screen.getByText(BOARD_NAME)).toBeTruthy()

  await user.click(brelloButton())

  expect(screen.queryByText(EMPTY_DIALOGS)).toBeNull()
  expect(screen.getByText(BOARD_NAME)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Выйти' })).toBeTruthy()
})

test('диалог из списка виден по названию, клик грузит GET диалога и показывает шаг инструмента целой фразой', async () => {
  active = [dialog()]
  detail = dialog({
    entries: [
      { id: 'e-1', kind: 'user', body: 'переименуй колонку', toolName: null },
      { id: 'e-2', kind: 'tool', body: 'колонка переименована', toolName: 'rename_column' },
    ],
  })
  const user = await mountApp()

  await openPanel(user)
  await user.click(await screen.findByText(DIALOG_TITLE))

  await waitFor(() => expect(called('GET', `/api/assistant/dialogs/${DIALOG_ID}`)).toBe(true))
  // Фраза лежит в одном элементе целиком: findByText не склеит её из отдельных символов.
  expect(await screen.findByText(/колонка переименована/)).toBeTruthy()
  expect(await screen.findByText(/переименуй колонку/)).toBeTruthy()
})

test('в загруженном диалоге openBoardId — основная область переключается на эту доску', async () => {
  active = [dialog()]
  detail = dialog({ openBoardId: BOARD_ID })
  const user = await mountApp()
  expect(screen.queryByRole('button', { name: 'К списку досок' })).toBeNull()

  await openPanel(user)
  await user.click(await screen.findByText(DIALOG_TITLE))

  expect(await screen.findByRole('button', { name: 'К списку досок' })).toBeTruthy()
  expect(called('GET', `/api/boards/${BOARD_ID}`)).toBe(true)
})

test('ход queued показывает «Запрос в очереди»', async () => {
  active = [dialog({ turn: 'queued', position: 2 })]
  detail = dialog({ turn: 'queued', position: 2 })
  const user = await mountApp()

  await openDialog(user)

  expect(await screen.findByText(/Запрос в очереди/)).toBeTruthy()
  expect(screen.queryByText(/Модель недоступна/)).toBeNull()
})

test('ход unavailable показывает «Модель недоступна»', async () => {
  active = [dialog({ turn: 'unavailable' })]
  detail = dialog({ turn: 'unavailable' })
  const user = await mountApp()

  await openDialog(user)

  expect(await screen.findByText(/Модель недоступна/)).toBeTruthy()
  expect(screen.queryByText(/Запрос в очереди/)).toBeNull()
})

test('«В архив»: уходит POST archive, диалог пропадает из рабочего списка', async () => {
  active = [dialog()]
  const user = await mountApp()
  await openDialog(user)

  const archiveButtons = screen.getAllByRole('button', { name: /в архив/i })
  await user.click(archiveButtons[0])

  await waitFor(() => expect(called('POST', `/api/assistant/dialogs/${DIALOG_ID}/archive`)).toBe(true))
  await waitFor(() => expect(screen.queryByText(DIALOG_TITLE)).toBeNull())
})

test('promptTokens 8000 и contextTokens 16384: на шкале видны оба числа', async () => {
  active = [dialog({ promptTokens: 8000, contextTokens: 16384 })]
  detail = dialog({ promptTokens: 8000, contextTokens: 16384 })
  const user = await mountApp()

  await openDialog(user)

  await waitFor(() => {
    expect(bodyText()).toMatch(/8[\s\u00a0]?000/)
    expect(bodyText()).toMatch(/16[\s\u00a0]?384/)
  })
})

test('маркер сжатия показан фразой «ранняя часть сжата», текст summary в странице не появляется', async () => {
  active = [dialog()]
  detail = {
    ...dialog({
      entries: [
        { id: 'e-1', kind: 'user', body: 'привет', toolName: null },
        { id: 'e-2', kind: 'marker', body: 'ранняя часть сжата', toolName: null },
      ],
    }),
    // Контракт summary не отдаёт; если он всё же пришёл, страница его не показывает.
    ...({ summary: 'SUMMARY-SECRET-TEXT' } as object),
  }
  const user = await mountApp()

  await openDialog(user)

  expect(await screen.findByText('ранняя часть сжата')).toBeTruthy()
  expect(screen.queryByText(/SUMMARY-SECRET-TEXT/)).toBeNull()
  expect(bodyText()).not.toContain('SUMMARY-SECRET-TEXT')
})

test('на доске живой канал сообщил active — над колонками «Это делает Брелло», active false снимает фразу', async () => {
  render(<Board boardId={BOARD_ID} onClose={() => {}} />)
  await screen.findByRole('button', { name: 'К списку досок' })

  const handlers = connectLiveMock.mock.calls.at(-1)?.[1]
  if (handlers === undefined) throw new Error('connectLive не был вызван')
  const onAssistant = (handlers as unknown as { onAssistant?: (active: boolean) => void }).onAssistant

  expect(screen.queryByText('Это делает Брелло')).toBeNull()

  await act(async () => {
    onAssistant?.(true)
  })
  expect(await screen.findByText('Это делает Брелло')).toBeTruthy()

  await act(async () => {
    onAssistant?.(false)
  })
  expect(screen.queryByText('Это делает Брелло')).toBeNull()
})

test('после входа кнопка помощника подписана ровно «BRELLO AI», кнопки «Брелло» нет', async () => {
  active = [dialog()]
  await mountApp()

  expect(screen.getByRole('button', { name: 'BRELLO AI' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Брелло' })).toBeNull()
})

test('открытая панель: заголовок «BRELLO AI», aria-label «BRELLO AI», слова «Помощник» на странице нет', async () => {
  const user = await mountApp()

  await openPanel(user)

  expect(await screen.findByRole('heading', { name: 'BRELLO AI' })).toBeTruthy()
  expect(screen.getByRole('complementary', { name: 'BRELLO AI' })).toBeTruthy()
  expect(bodyText()).not.toContain('Помощник')
})

test('на открытой доске шапка показывает ту же кнопку «BRELLO AI»', async () => {
  active = [dialog()]
  detail = dialog({ openBoardId: BOARD_ID })
  const user = await mountApp()

  await openPanel(user)
  await user.click(await screen.findByText(DIALOG_TITLE))

  expect(await screen.findByRole('button', { name: 'К списку досок' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'BRELLO AI' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Брелло' })).toBeNull()
})

test('открытый диалог заменяет список: чужого названия нет, вкладок и «Новый диалог» нет, есть «← Вернуться»', async () => {
  const entries = [{ id: 'e-1', kind: 'user' as const, body: 'сделай шаг', toolName: null }]
  active = [dialog({ id: 'd-1', entries }), dialog({ id: 'd-2', title: OTHER_TITLE })]
  detail = dialog({ id: 'd-1', entries })
  const user = await mountApp()

  await openPanel(user)
  await user.click(await screen.findByText(DIALOG_TITLE))

  expect(await screen.findByText('сделай шаг')).toBeTruthy()
  expect(screen.queryByText(OTHER_TITLE)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Рабочие' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Архив' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Новый диалог' })).toBeNull()
  const back = screen.getByRole('button', { name: /Вернуться/ })
  expect(back.textContent).toMatch(/←/)
})

test('«Вернуться» возвращает к списку: оба названия на месте, лента, поле ввода и «В архив» исчезли', async () => {
  const entries = [{ id: 'e-1', kind: 'user' as const, body: 'сделай шаг', toolName: null }]
  active = [dialog({ id: 'd-1', entries }), dialog({ id: 'd-2', title: OTHER_TITLE })]
  detail = dialog({ id: 'd-1', entries })
  const user = await mountApp()

  await openPanel(user)
  await user.click(await screen.findByText(DIALOG_TITLE))
  expect(await screen.findByText('сделай шаг')).toBeTruthy()

  await user.click(screen.getByRole('button', { name: /Вернуться/ }))

  expect(await screen.findByText(DIALOG_TITLE)).toBeTruthy()
  expect(screen.getByText(OTHER_TITLE)).toBeTruthy()
  expect(screen.queryByText('сделай шаг')).toBeNull()
  expect(screen.queryByRole('textbox', { name: 'Сообщение Брелло' })).toBeNull()
  expect(screen.queryByRole('button', { name: /в архив/i })).toBeNull()
})

test('«Новый диалог» открывает созданный пустой диалог вместо списка', async () => {
  active = [dialog({ id: 'd-2', title: OTHER_TITLE })]
  const user = await mountApp()

  await openPanel(user)
  await user.click(await screen.findByRole('button', { name: 'Новый диалог' }))

  expect(called('POST', '/api/assistant/dialogs')).toBe(true)
  expect(await screen.findByRole('textbox', { name: 'Сообщение Брелло' })).toBeTruthy()
  expect(screen.queryByText(EMPTY_DIALOGS)).toBeNull()
  expect(screen.queryByText(OTHER_TITLE)).toBeNull()
})

test('«В архив» из открытого диалога возвращает к рабочему списку без этого диалога и без ленты', async () => {
  const entries = [{ id: 'e-1', kind: 'user' as const, body: 'сделай шаг', toolName: null }]
  active = [dialog({ id: 'd-1', entries }), dialog({ id: 'd-2', title: OTHER_TITLE })]
  detail = dialog({ id: 'd-1', entries })
  const user = await mountApp()

  await openPanel(user)
  await user.click(await screen.findByText(DIALOG_TITLE))
  expect(await screen.findByText('сделай шаг')).toBeTruthy()

  await user.click(screen.getByRole('button', { name: /в архив/i }))

  expect(await screen.findByText(OTHER_TITLE)).toBeTruthy()
  expect(screen.queryByText(DIALOG_TITLE)).toBeNull()
  expect(screen.queryByText('сделай шаг')).toBeNull()
  expect(screen.queryByRole('textbox', { name: 'Сообщение Брелло' })).toBeNull()
})

test('пока диалог грузится, списка под полосой загрузки нет, после ответа видна лента', async () => {
  const entries = [{ id: 'e-1', kind: 'user' as const, body: 'сделай шаг', toolName: null }]
  active = [dialog({ id: 'd-1', entries }), dialog({ id: 'd-2', title: OTHER_TITLE })]
  detail = dialog({ id: 'd-1', entries })
  holdDetail = true
  const user = await mountApp()

  await openPanel(user)
  await user.click(await screen.findByText(DIALOG_TITLE))

  expect(screen.queryByText(OTHER_TITLE)).toBeNull()

  await act(async () => {
    releaseDetail?.()
    releaseDetail = null
  })

  expect(await screen.findByText('сделай шаг')).toBeTruthy()
})

test('сервер отклонил открытие диалога: списка нет, есть баннер ошибки, «Вернуться» возвращает список', async () => {
  active = [dialog({ id: 'd-1' }), dialog({ id: 'd-2', title: OTHER_TITLE })]
  detail = dialog({ id: 'd-missing' })
  const user = await mountApp()

  await openPanel(user)
  await user.click(await screen.findByText(DIALOG_TITLE))

  const banner = await screen.findByRole('status')
  expect(banner.textContent?.trim()).not.toBe('')
  expect(screen.queryByText(OTHER_TITLE)).toBeNull()
  expect(screen.getByRole('button', { name: /Вернуться/ })).toBeTruthy()

  await user.click(screen.getByRole('button', { name: /Вернуться/ }))

  expect(await screen.findByText(OTHER_TITLE)).toBeTruthy()
  expect(screen.queryByRole('status')).toBeNull()
})
