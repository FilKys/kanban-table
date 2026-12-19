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

type SearchRow = {
  id: string
  title: string
  status: 'active' | 'archived'
  boardId: string | null
  boardName: string | null
  snippet: string
}

let active: Dialog[]
let archived: Dialog[]
let detail: Dialog
let searchResults: SearchRow[]
let searchArchived: SearchRow[]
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
  // Полка открытой доски: ?archived={t|f}&boardId={id}.
  const scoped = decodeURIComponent(path).match(/^\/api\/assistant\/dialogs\?archived=(true|false)&boardId=([^&]+)$/)
  if (scoped) return json(scoped[1] === 'true' ? archived : active)
  // Поиск (режим списка досок): ?archived={t|f}&q={текст}; адрес может прийти в URL-encoded виде.
  const search = decodeURIComponent(path).match(/^\/api\/assistant\/dialogs\?archived=(true|false)&q=(.+)$/)
  if (search) return json(search[1] === 'true' ? searchArchived : searchResults)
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
    const created: Dialog = dialog({ id: 'd-new', title: 'Черновик', boardId: BOARD_ID, entries: [] })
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
  searchResults = []
  searchArchived = []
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

/** Открывает доску из списка, панель помощника и первый диалог; возвращает user. */
async function openBoardDialog(): Promise<ReturnType<typeof userEvent.setup>> {
  const user = await openBoardAndPanel()
  await user.click(await screen.findByText(DIALOG_TITLE))
  await waitFor(() => expect(called('GET', `/api/assistant/dialogs/${DIALOG_ID}`)).toBe(true))
  return user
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

test('«BRELLO AI» на открытой доске открывает панель с пустым состоянием, повторный клик скрывает её, доска остаётся', async () => {
  const user = await openBoardAndPanel()

  expect(await screen.findByText(EMPTY_DIALOGS)).toBeTruthy()
  expect(called('GET', '/api/assistant/dialogs?archived=false&boardId=b-1')).toBe(true)
  expect(screen.getByRole('button', { name: 'К списку досок' })).toBeTruthy()

  await user.click(brelloButton())

  expect(screen.queryByText(EMPTY_DIALOGS)).toBeNull()
  expect(screen.getByRole('button', { name: 'К списку досок' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Выйти' })).toBeTruthy()
})

test('диалог из списка панели открытой доски виден по названию, клик грузит GET диалога и показывает шаг инструмента целой фразой', async () => {
  active = [dialog({ boardId: BOARD_ID })]
  detail = dialog({
    boardId: BOARD_ID,
    entries: [
      { id: 'e-1', kind: 'user', body: 'переименуй колонку', toolName: null },
      { id: 'e-2', kind: 'tool', body: 'колонка переименована', toolName: 'rename_column' },
    ],
  })
  const user = await openBoardAndPanel()

  await user.click(await screen.findByText(DIALOG_TITLE))

  await waitFor(() => expect(called('GET', `/api/assistant/dialogs/${DIALOG_ID}`)).toBe(true))
  // Фраза лежит в одном элементе целиком: findByText не склеит её из отдельных символов.
  expect(await screen.findByText(/колонка переименована/)).toBeTruthy()
  expect(await screen.findByText(/переименуй колонку/)).toBeTruthy()
})

test('в загруженном диалоге открытой доски openBoardId — основная область переключается на эту доску', async () => {
  active = [dialog({ boardId: BOARD_ID })]
  detail = dialog({ boardId: BOARD_ID, openBoardId: BOARD_ID })
  const user = await openBoardAndPanel()

  await user.click(await screen.findByText(DIALOG_TITLE))

  expect(await screen.findByRole('button', { name: 'К списку досок' })).toBeTruthy()
  expect(called('GET', `/api/boards/${BOARD_ID}`)).toBe(true)
})

test('ход queued показывает «Запрос в очереди»', async () => {
  active = [dialog({ boardId: BOARD_ID, turn: 'queued', position: 2 })]
  detail = dialog({ boardId: BOARD_ID, turn: 'queued', position: 2 })

  await openBoardDialog()

  expect(await screen.findByText(/Запрос в очереди/)).toBeTruthy()
  expect(screen.queryByText(/Модель недоступна/)).toBeNull()
})

test('ход unavailable показывает «Модель недоступна»', async () => {
  active = [dialog({ boardId: BOARD_ID, turn: 'unavailable' })]
  detail = dialog({ boardId: BOARD_ID, turn: 'unavailable' })

  await openBoardDialog()

  expect(await screen.findByText(/Модель недоступна/)).toBeTruthy()
  expect(screen.queryByText(/Запрос в очереди/)).toBeNull()
})

test('«В архив»: уходит POST archive, диалог пропадает из рабочего списка', async () => {
  active = [dialog({ boardId: BOARD_ID })]
  detail = dialog({ boardId: BOARD_ID })
  const user = await openBoardDialog()

  const archiveButtons = screen.getAllByRole('button', { name: /в архив/i })
  await user.click(archiveButtons[0])

  await waitFor(() => expect(called('POST', `/api/assistant/dialogs/${DIALOG_ID}/archive`)).toBe(true))
  await waitFor(() => expect(screen.queryByText(DIALOG_TITLE)).toBeNull())
})

test('promptTokens 8000 и contextTokens 16384: на шкале видны оба числа', async () => {
  active = [dialog({ boardId: BOARD_ID, promptTokens: 8000, contextTokens: 16384 })]
  detail = dialog({ boardId: BOARD_ID, promptTokens: 8000, contextTokens: 16384 })

  await openBoardDialog()

  await waitFor(() => {
    expect(bodyText()).toMatch(/8[\s\u00a0]?000/)
    expect(bodyText()).toMatch(/16[\s\u00a0]?384/)
  })
})

test('маркер сжатия показан фразой «ранняя часть сжата», текст summary в странице не появляется', async () => {
  active = [dialog({ boardId: BOARD_ID })]
  detail = {
    ...dialog({
      boardId: BOARD_ID,
      entries: [
        { id: 'e-1', kind: 'user', body: 'привет', toolName: null },
        { id: 'e-2', kind: 'marker', body: 'ранняя часть сжата', toolName: null },
      ],
    }),
    // Контракт summary не отдаёт; если он всё же пришёл, страница его не показывает.
    ...({ summary: 'SUMMARY-SECRET-TEXT' } as object),
  }

  await openBoardDialog()

  expect(await screen.findByText('ранняя часть сжата')).toBeTruthy()
  expect(screen.queryByText(/SUMMARY-SECRET-TEXT/)).toBeNull()
  expect(bodyText()).not.toContain('SUMMARY-SECRET-TEXT')
})

async function openBoardAndPanel(): Promise<ReturnType<typeof userEvent.setup>> {
  const user = await mountApp()
  await user.click(screen.getByRole('button', { name: new RegExp(`${BOARD_NAME}.*ревизия`) }))
  await screen.findByRole('button', { name: 'К списку досок' })
  await openPanel(user)
  return user
}

test('на открытой доске список диалогов запрашивается с boardId этой доски', async () => {
  await openBoardAndPanel()

  await waitFor(() => expect(called('GET', '/api/assistant/dialogs?archived=false&boardId=b-1')).toBe(true))
})

test('«Новый диалог» на открытой доске создаёт диалог с boardId этой доски', async () => {
  const user = await openBoardAndPanel()

  await user.click(screen.getByRole('button', { name: 'Новый диалог' }))

  await waitFor(() => {
    const created = assistantCalls().find((call) => call.method === 'POST' && call.path === '/api/assistant/dialogs')
    expect(created).toBeTruthy()
    const sent = JSON.parse(created?.body ?? '{}') as { boardId?: string }
    expect(sent.boardId).toBe(BOARD_ID)
  })
})

test('на открытой доске в панели нет поля поиска', async () => {
  await openBoardAndPanel()

  await screen.findByRole('button', { name: 'Новый диалог' })
  expect(screen.queryByRole('searchbox')).toBeNull()
  const textboxes = screen.queryAllByRole('textbox').map((box) => box.getAttribute('aria-label'))
  expect(textboxes.every((label) => !/поиск|search/i.test(label ?? ''))).toBe(true)
})

test('диалог другой доски не попадает в список панели открытой доски', async () => {
  active = [dialog({ id: 'd-other', title: 'Чужой диалог', boardId: 'b-2' })]
  await openBoardAndPanel()

  await waitFor(() => expect(called('GET', '/api/assistant/dialogs?archived=false&boardId=b-1')).toBe(true))
  expect(screen.queryByText('Чужой диалог')).toBeNull()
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

// ---- Режим поиска на списке досок (US2, feature 015-assistant-board-sessions) ----

const QUERY = 'колонку'
const ACTIVE_ROW_TITLE = 'Колонка для релиза'
const ACTIVE_ROW_SNIPPET = 'добавь колонку Планы на доску'
const ARCHIVED_ROW_TITLE = 'Архивная сессия про колонку'

function searchRow(overrides: Partial<SearchRow> = {}): SearchRow {
  return {
    id: 'd-search',
    title: ACTIVE_ROW_TITLE,
    status: 'active',
    boardId: null,
    boardName: null,
    snippet: ACTIVE_ROW_SNIPPET,
    ...overrides,
  }
}

/** Панель помощника на списке досок (ни одна доска не открыта). */
async function openPanelOnList(): Promise<ReturnType<typeof userEvent.setup>> {
  const user = await mountApp()
  await openPanel(user)
  return user
}

/** Сетевые GET-запросы списка без q — общего списка всех сессий быть не должно. */
function generalListCalls(): Call[] {
  return assistantCalls().filter((call) => call.method === 'GET' && call.path.startsWith('/api/assistant/dialogs?archived=') && !/[?&]q=/.test(call.path))
}

test('на списке досок пустое поле поиска не показывает ни одной сессии и нет общего списка', async () => {
  active = [dialog()]
  await openPanelOnList()

  // Поле поиска есть, но пустое: сессий не показано, общего списка за ним не грузят.
  expect(await screen.findByRole('searchbox')).toBeTruthy()
  expect(screen.queryByText(DIALOG_TITLE)).toBeNull()
  expect(screen.queryByText(ACTIVE_ROW_TITLE)).toBeNull()
  expect(generalListCalls()).toEqual([])
})

test('введённый запрос ищет по открытой полке: на «Рабочих» результат, архивная сессия не попадает', async () => {
  searchResults = [searchRow({ boardId: 'b-2', boardName: 'Проект Бета' })]
  const user = await openPanelOnList()

  const searchbox = await screen.findByRole('searchbox')
  await user.type(searchbox, QUERY)

  // Запрос ушёл на рабочую полку, строка с заголовком, доской, куском и «Перейти» на месте.
  await waitFor(() => expect(called('GET', `/api/assistant/dialogs?archived=false&q=${QUERY}`)).toBe(true))
  expect(await screen.findByText(ACTIVE_ROW_TITLE)).toBeTruthy()
  expect(screen.getByText('Проект Бета')).toBeTruthy()
  expect(screen.getByText(ACTIVE_ROW_SNIPPET)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Перейти' })).toBeTruthy()
  // Та же полка: архивная сессия с тем же словом в выдаче не появляется.
  expect(screen.queryByText(ARCHIVED_ROW_TITLE)).toBeNull()
})

test('на полке «Архив» тот же запрос ищет по архивной полке и находит архивную сессию', async () => {
  searchArchived = [searchRow({ id: 'd-arch', title: ARCHIVED_ROW_TITLE, status: 'archived', boardId: null, boardName: null, snippet: 'в архиве просили колонку' })]
  const user = await openPanelOnList()

  await user.click(await screen.findByRole('button', { name: 'Архив' }))
  const searchbox = await screen.findByRole('searchbox')
  await user.clear(searchbox)
  await user.type(searchbox, QUERY)

  await waitFor(() => expect(called('GET', `/api/assistant/dialogs?archived=true&q=${QUERY}`)).toBe(true))
  expect(await screen.findByText(ARCHIVED_ROW_TITLE)).toBeTruthy()
  expect(screen.queryByText(ACTIVE_ROW_TITLE)).toBeNull()
})

test('«Перейти» у результата с доступной доской открывает эту доску и оставляет переписку открытой', async () => {
  searchResults = [searchRow({ boardId: BOARD_ID, boardName: BOARD_NAME })]
  detail = dialog({ id: 'd-search', title: ACTIVE_ROW_TITLE, boardId: BOARD_ID, entries: [{ id: 'e-1', kind: 'user', body: ACTIVE_ROW_SNIPPET, toolName: null }] })
  const user = await openPanelOnList()

  const searchbox = await screen.findByRole('searchbox')
  await user.type(searchbox, QUERY)
  await user.click(await screen.findByRole('button', { name: 'Перейти' }))

  // Основная область открыла доску сессии, панель перечитала сессии этой доски.
  await waitFor(() => expect(called('GET', `/api/boards/${BOARD_ID}`)).toBe(true))
  expect(await screen.findByRole('button', { name: 'К списку досок' })).toBeTruthy()
  await waitFor(() => expect(called('GET', `/api/assistant/dialogs?archived=false&boardId=${BOARD_ID}`)).toBe(true))
  // Переписка осталась открытой: шаг диалога виден.
  expect(await screen.findByText(ACTIVE_ROW_SNIPPET)).toBeTruthy()
})

test('«Перейти» у результата без доски не открывает доску: список досок остаётся, переписка открыта', async () => {
  searchResults = [searchRow({ boardId: null, boardName: null })]
  detail = dialog({ id: 'd-search', title: ACTIVE_ROW_TITLE, entries: [{ id: 'e-1', kind: 'user', body: ACTIVE_ROW_SNIPPET, toolName: null }] })
  const user = await openPanelOnList()

  const searchbox = await screen.findByRole('searchbox')
  await user.type(searchbox, QUERY)
  await user.click(await screen.findByRole('button', { name: 'Перейти' }))

  // Доска не открылась, список досок на месте.
  await screen.findByText(ACTIVE_ROW_SNIPPET)
  expect(called('GET', `/api/boards/${BOARD_ID}`)).toBe(false)
  expect(screen.queryByRole('button', { name: 'К списку досок' })).toBeNull()
  expect(screen.getByText(BOARD_NAME)).toBeTruthy()
})

test('уход с доски на список досок прячет открытую переписку и возвращает поиск', async () => {
  const entries = [{ id: 'e-1', kind: 'user' as const, body: 'добавь колонку Планы', toolName: null }]
  active = [dialog({ boardId: BOARD_ID, entries })]
  detail = dialog({ boardId: BOARD_ID, entries })
  const user = await openBoardAndPanel()
  await user.click(await screen.findByText(DIALOG_TITLE))
  await screen.findByText('добавь колонку Планы')

  await user.click(screen.getByRole('button', { name: 'К списку досок' }))

  // Переписка доски спрятана, на её месте режим поиска.
  expect(await screen.findByRole('searchbox')).toBeTruthy()
  expect(screen.queryByText('добавь колонку Планы')).toBeNull()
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
  active = [dialog({ boardId: BOARD_ID })]
  detail = dialog({ boardId: BOARD_ID, openBoardId: BOARD_ID })
  const user = await openBoardAndPanel()
  await user.click(await screen.findByText(DIALOG_TITLE))

  expect(await screen.findByRole('button', { name: 'К списку досок' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'BRELLO AI' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Брелло' })).toBeNull()
})

test('открытый диалог заменяет список: чужого названия нет, вкладок и «Новый диалог» нет, есть «← Вернуться»', async () => {
  const entries = [{ id: 'e-1', kind: 'user' as const, body: 'сделай шаг', toolName: null }]
  active = [dialog({ id: 'd-1', boardId: BOARD_ID, entries }), dialog({ id: 'd-2', title: OTHER_TITLE, boardId: BOARD_ID })]
  detail = dialog({ id: 'd-1', boardId: BOARD_ID, entries })
  const user = await openBoardAndPanel()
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
  active = [dialog({ id: 'd-1', boardId: BOARD_ID, entries }), dialog({ id: 'd-2', title: OTHER_TITLE, boardId: BOARD_ID })]
  detail = dialog({ id: 'd-1', boardId: BOARD_ID, entries })
  const user = await openBoardAndPanel()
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
  active = [dialog({ id: 'd-2', title: OTHER_TITLE, boardId: BOARD_ID })]
  const user = await openBoardAndPanel()
  await user.click(await screen.findByRole('button', { name: 'Новый диалог' }))

  expect(called('POST', '/api/assistant/dialogs')).toBe(true)
  expect(await screen.findByRole('textbox', { name: 'Сообщение Брелло' })).toBeTruthy()
  expect(screen.queryByText(EMPTY_DIALOGS)).toBeNull()
  expect(screen.queryByText(OTHER_TITLE)).toBeNull()
})

test('«В архив» из открытого диалога возвращает к рабочему списку без этого диалога и без ленты', async () => {
  const entries = [{ id: 'e-1', kind: 'user' as const, body: 'сделай шаг', toolName: null }]
  active = [dialog({ id: 'd-1', boardId: BOARD_ID, entries }), dialog({ id: 'd-2', title: OTHER_TITLE, boardId: BOARD_ID })]
  detail = dialog({ id: 'd-1', boardId: BOARD_ID, entries })
  const user = await openBoardAndPanel()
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
  active = [dialog({ id: 'd-1', boardId: BOARD_ID, entries }), dialog({ id: 'd-2', title: OTHER_TITLE, boardId: BOARD_ID })]
  detail = dialog({ id: 'd-1', boardId: BOARD_ID, entries })
  holdDetail = true
  const user = await openBoardAndPanel()
  await user.click(await screen.findByText(DIALOG_TITLE))

  expect(screen.queryByText(OTHER_TITLE)).toBeNull()

  await act(async () => {
    releaseDetail?.()
    releaseDetail = null
  })

  expect(await screen.findByText('сделай шаг')).toBeTruthy()
})

test('сервер отклонил открытие диалога: списка нет, есть баннер ошибки, «Вернуться» возвращает список', async () => {
  active = [dialog({ id: 'd-1', boardId: BOARD_ID }), dialog({ id: 'd-2', title: OTHER_TITLE, boardId: BOARD_ID })]
  detail = dialog({ id: 'd-missing', boardId: BOARD_ID })
  const user = await openBoardAndPanel()
  await user.click(await screen.findByText(DIALOG_TITLE))

  const banner = await screen.findByText(/неожиданный запрос GET \/api\/assistant\/dialogs\/d-1/)
  expect(banner.textContent?.trim()).not.toBe('')
  expect(screen.queryByText(OTHER_TITLE)).toBeNull()
  expect(screen.getByRole('button', { name: /Вернуться/ })).toBeTruthy()

  await user.click(screen.getByRole('button', { name: /Вернуться/ }))

  expect(await screen.findByText(OTHER_TITLE)).toBeTruthy()
  expect(screen.queryByText(/неожиданный запрос/)).toBeNull()
})
