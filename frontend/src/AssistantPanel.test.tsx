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
// Отказ создания с текстом: 503 «Модель недоступна» или 429 «Запрос отклонён»; 0 — успешный ответ.
let createTextFailure: 0 | 503 | 429 = 0
// Ставит POST создания с текстом на паузу: держим ответ, пока тест проверит промежуточное состояние.
let holdCreate = false
let releaseCreate: (() => void) | null = null

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const SECOND_BOARD_ID = 'b-2'
const SECOND_BOARD_NAME = 'Проект Бета'

function boardModel(id: string = BOARD_ID, name: string = BOARD_NAME) {
  return {
    id,
    name,
    revision: 1,
    authorId: 'author-1',
    columns: [{ id: 'col-1', name: 'Сделать', position: 0, cards: [] }],
  }
}

function route(method: string, path: string, body: string | null = null): Response | Promise<Response> {
  // Полка открытой доски: ?archived={t|f}&boardId={id}.
  const scoped = decodeURIComponent(path).match(/^\/api\/assistant\/dialogs\?archived=(true|false)&boardId=([^&]+)$/)
  if (scoped) return json(scoped[1] === 'true' ? archived : active)
  // Поиск (режим списка досок): ?archived={t|f}&q={текст}; адрес может прийти в URL-encoded виде.
  const search = decodeURIComponent(path).match(/^\/api\/assistant\/dialogs\?archived=(true|false)&q=(.+)$/)
  if (search) return json(search[1] === 'true' ? searchArchived : searchResults)
  if (path === '/api/me') return json({ id: 'u-1', login: 'alfa', displayName: 'Альфа' })
  if (method === 'GET' && path === '/api/boards')
    return json([
      { id: BOARD_ID, name: BOARD_NAME, revision: 1 },
      { id: SECOND_BOARD_ID, name: SECOND_BOARD_NAME, revision: 1 },
    ])
  if (method === 'GET' && path === `/api/boards/${BOARD_ID}`) return json(boardModel())
  if (method === 'GET' && path === `/api/boards/${SECOND_BOARD_ID}`) return json(boardModel(SECOND_BOARD_ID, SECOND_BOARD_NAME))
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
    const sent = body === null ? {} : (JSON.parse(body) as { text?: string; boardId?: string | null })
    const text = typeof sent.text === 'string' ? sent.text : ''
    if (text.trim() !== '') {
      // Первая фраза начинает диалог: в ответе уже есть реплика человека (020).
      if (createTextFailure !== 0) {
        const message = createTextFailure === 503 ? 'Модель недоступна' : 'Запрос отклонён'
        return json({ message }, createTextFailure)
      }
      const started: Dialog = dialog({
        id: 'd-started',
        title: text.trim().slice(0, 20),
        boardId: sent.boardId ?? null,
        entries: [{ id: 'e-first', kind: 'user', body: text, toolName: null }],
      })
      active = [...active, started]
      if (holdCreate) {
        // Отказ решается в момент release: пока ответ на паузе, тест может поменять createTextFailure.
        return new Promise<Response>((resolve) => {
          releaseCreate = () => {
            if (createTextFailure !== 0) {
              const message = createTextFailure === 503 ? 'Модель недоступна' : 'Запрос отклонён'
              resolve(json({ message }, createTextFailure))
            } else {
              resolve(json(started))
            }
          }
        })
      }
      return json(started)
    }
    const created: Dialog = dialog({ id: 'd-new', title: 'Черновик', boardId: BOARD_ID, entries: [] })
    active = [...active, created]
    return json(created)
  }
  if (method === 'POST' && /^\/api\/assistant\/dialogs\/[^/]+\/messages$/.test(path)) {
    const sent = JSON.parse(body ?? '{}') as { text?: string }
    const replied: Dialog = {
      ...detail,
      entries: [...detail.entries, { id: 'e-new', kind: 'user', body: sent.text ?? '', toolName: null }],
    }
    detail = replied
    return json(replied)
  }
  if (method === 'POST' && /^\/api\/assistant\/dialogs\/[^/]+\/board$/.test(path)) {
    const sent = JSON.parse(body ?? '{}') as { boardId?: string }
    const bound: Dialog = { ...detail, boardId: sent.boardId ?? null }
    detail = bound
    active = [...active.filter((entry) => entry.id !== bound.id), bound]
    return json(bound)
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
  createTextFailure = 0
  holdCreate = false
  releaseCreate = null
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url
      const method = init?.method ?? 'GET'
      calls.push({ method, path, body: typeof init?.body === 'string' ? init.body : null })
      return route(method, path, typeof init?.body === 'string' ? init.body : null)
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

test('«Новый диалог» на открытой доске: клик не ходит в сеть, первая фраза уходит с boardId этой доски, после «Вернуться» сессия в списке доски', async () => {
  active = [dialog({ id: 'd-2', title: OTHER_TITLE, boardId: BOARD_ID })]
  const user = await openBoardAndPanel()
  await user.click(screen.getByRole('button', { name: 'Новый диалог' }))

  expect(
    assistantCalls().filter((call) => call.method === 'POST' && call.path === '/api/assistant/dialogs'),
    'клик по «Новый диалог» не должен ходить в сеть',
  ).toEqual([])

  const box = (await screen.findByRole('textbox', { name: 'Сообщение Брелло' })) as HTMLTextAreaElement
  await user.type(box, 'добавь колонку Планы')
  await user.keyboard('{Enter}')

  await waitFor(() => {
    const created = assistantCalls().find((call) => call.method === 'POST' && call.path === '/api/assistant/dialogs')
    expect(created, 'первая фраза должна начинать диалог').toBeTruthy()
    const sent = JSON.parse(created?.body ?? '{}') as { text?: string; boardId?: string }
    expect(sent.text).toBe('добавь колонку Планы')
    expect(sent.boardId).toBe(BOARD_ID)
  })
  expect(await screen.findByText('добавь колонку Планы')).toBeTruthy()

  await user.click(screen.getByRole('button', { name: /Вернуться/ }))

  expect(await screen.findByText(OTHER_TITLE)).toBeTruthy()
  expect(screen.getByText('добавь колонку Планы')).toBeTruthy()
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

// ---- Список сессий на списке досок (US3, FR-006, feature 017-assistant-chat) ----

const ACTIVE_ROW_TITLE = 'Колонка для релиза'
const ACTIVE_ROW_SNIPPET = 'добавь колонку Планы на доску'

/** Панель помощника на списке досок (ни одна доска не открыта). */
async function openPanelOnList(): Promise<ReturnType<typeof userEvent.setup>> {
  const user = await mountApp()
  await openPanel(user)
  return user
}

test('на списке досок сессия открывается из списка: переписка видна, доска сама не открывается', async () => {
  active = [dialog()]
  detail = dialog({ entries: [{ id: 'e-1', kind: 'user', body: ACTIVE_ROW_SNIPPET, toolName: null }] })
  const user = await openPanelOnList()

  await user.click(await screen.findByText(DIALOG_TITLE))

  expect(await screen.findByRole('textbox', { name: 'Сообщение Брелло' })).toBeTruthy()
  expect(await screen.findByText(ACTIVE_ROW_SNIPPET)).toBeTruthy()
  // Основная область осталась списком досок: открытие сессии из списка не тянет доску.
  expect(called('GET', `/api/boards/${BOARD_ID}`)).toBe(false)
  expect(screen.queryByRole('button', { name: 'К списку досок' })).toBeNull()
  expect(screen.getByText(BOARD_NAME)).toBeTruthy()
})

test('уход с доски на список досок прячет открытую переписку и возвращает список сессий', async () => {
  const entries = [{ id: 'e-1', kind: 'user' as const, body: 'добавь колонку Планы', toolName: null }]
  active = [dialog({ boardId: BOARD_ID, entries })]
  detail = dialog({ boardId: BOARD_ID, entries })
  const user = await openBoardAndPanel()
  await user.click(await screen.findByText(DIALOG_TITLE))
  await screen.findByText('добавь колонку Планы')

  await user.click(screen.getByRole('button', { name: 'К списку досок' }))

  // Переписка доски спрятана; сама сессия привязана к доске и на списке досок не показывается.
  await waitFor(() => expect(screen.queryByText('добавь колонку Планы')).toBeNull())
  expect(screen.queryByText(DIALOG_TITLE), 'сессия с boardId на списке досок не показывается').toBeNull()
  expect(screen.queryByRole('searchbox')).toBeNull()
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

test('«Новый диалог» открывает экран диалога вместо списка без пустой сессии в списке', async () => {
  active = [dialog({ id: 'd-2', title: OTHER_TITLE, boardId: BOARD_ID })]
  const user = await openBoardAndPanel()
  await user.click(await screen.findByRole('button', { name: 'Новый диалог' }))

  expect(await screen.findByRole('textbox', { name: 'Сообщение Брелло' })).toBeTruthy()
  expect(screen.queryByText(EMPTY_DIALOGS)).toBeNull()
  expect(screen.queryByText(OTHER_TITLE)).toBeNull()

  // Первая фраза начинает диалог: в списке появляются прежняя сессия и начатая, пустого «Черновика» нет.
  const box = screen.getByRole('textbox', { name: 'Сообщение Брелло' }) as HTMLTextAreaElement
  await user.type(box, 'черновик-старт')
  await user.keyboard('{Enter}')
  await waitFor(() => expect(screen.getByText('черновик-старт')).toBeTruthy())

  await user.click(screen.getByRole('button', { name: /Вернуться/ }))

  expect(await screen.findByText(OTHER_TITLE)).toBeTruthy()
  expect(screen.getByText('черновик-старт')).toBeTruthy()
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

// ---- T005: поле ввода открытой сессии (US2, feature 017-assistant-chat) ----

const MESSAGES_PATH = `/api/assistant/dialogs/${DIALOG_ID}/messages`

function messageCalls(): Call[] {
  return assistantCalls().filter((call) => call.method === 'POST' && call.path === MESSAGES_PATH)
}

function messageField(): HTMLTextAreaElement {
  const box = screen.getByRole('textbox', { name: 'Сообщение Брелло' })
  return box as HTMLTextAreaElement
}

test('поле «Сообщение» в открытой сессии — многострочный textarea, а не однострочный input', async () => {
  active = [dialog({ boardId: BOARD_ID })]
  await openBoardDialog()

  const box = screen.getByRole('textbox', { name: 'Сообщение Брелло' })
  expect(
    box.tagName,
    `поле ввода должно быть textarea, а сейчас это <${box.tagName.toLowerCase()}>`,
  ).toBe('TEXTAREA')
})

test('Enter отправляет непустой текст одной репликой и очищает поле', async () => {
  active = [dialog({ boardId: BOARD_ID })]
  const user = await openBoardDialog()
  const box = messageField()

  await user.type(box, 'перенеси карточку Степа в Готово')
  await user.keyboard('{Enter}')

  await waitFor(() => expect(messageCalls()).toHaveLength(1))
  const sent = JSON.parse(messageCalls()[0]?.body ?? '{}') as { text?: string }
  expect(sent.text).toBe('перенеси карточку Степа в Готово')
  expect(messageField().value).toBe('')
})

test('Shift+Enter не отправляет сообщение и вставляет новую строку', async () => {
  active = [dialog({ boardId: BOARD_ID })]
  const user = await openBoardDialog()
  const box = messageField()

  await user.type(box, 'первая строка')
  await user.keyboard('{Shift>}{Enter}{/Shift}')
  await user.type(box, 'вторая строка')

  expect(box.value).toBe('первая строка\nвторая строка')
  expect(messageCalls(), 'Shift+Enter не должен уходить в сеть').toEqual([])
})

test('текст из одних пробелов не отправляется Enter-ом', async () => {
  active = [dialog({ boardId: BOARD_ID })]
  const user = await openBoardDialog()
  const box = messageField()

  await user.type(box, '   ')
  await user.keyboard('{Enter}')

  expect(messageCalls(), 'пробелы не должны уходить в сеть').toEqual([])
  expect(messageField().value).toBe('   ')
})

// ---- T009: режим списка сессий на списке досок (US3, FR-006, feature 017-assistant-chat) ----

const ARCHIVED_DIALOG_TITLE = 'Архивная сессия'

test('на списке досок нет поля «Поиск сессий»: список своих рабочих сессий вместо него', async () => {
  active = [dialog()]
  await openPanelOnList()

  // Полка «Рабочие» грузится сама и показывает сессию, поля поиска нет.
  await waitFor(() => expect(called('GET', '/api/assistant/dialogs?archived=false')).toBe(true))
  expect(await screen.findByText(DIALOG_TITLE)).toBeTruthy()
  expect(screen.queryByRole('searchbox'), 'на списке досок поля поиска быть не должно').toBeNull()
  const textboxes = screen.queryAllByRole('textbox').map((box) => box.getAttribute('aria-label'))
  expect(textboxes.every((label) => !/поиск|search/i.test(label ?? ''))).toBe(true)
})

test('список на списке досок грузится через GET ?archived= без параметра q', async () => {
  active = [dialog()]
  await openPanelOnList()

  await waitFor(() => expect(called('GET', '/api/assistant/dialogs?archived=false')).toBe(true))
  // Ни одного запроса списка с q быть не должно: поиск теперь только просьбой Брелло.
  const withQ = assistantCalls().filter((call) => call.method === 'GET' && /[?&]q=/.test(call.path))
  expect(withQ, 'список не должен ходить в сеть с параметром q').toEqual([])
})

test('полка «Архив» на списке досок грузится отдельным GET ?archived=true без q и не смешивает рабочие сессии', async () => {
  active = [dialog()]
  archived = [dialog({ id: 'd-arch', title: ARCHIVED_DIALOG_TITLE, status: 'archived' })]
  const user = await openPanelOnList()

  await waitFor(() => expect(called('GET', '/api/assistant/dialogs?archived=false')).toBe(true))
  await user.click(await screen.findByRole('button', { name: 'Архив' }))

  await waitFor(() => expect(called('GET', '/api/assistant/dialogs?archived=true')).toBe(true))
  expect(await screen.findByText(ARCHIVED_DIALOG_TITLE)).toBeTruthy()
  // Рабочая сессия в архивной полке не появляется.
  expect(screen.queryByText(DIALOG_TITLE)).toBeNull()
  const withQ = assistantCalls().filter((call) => call.method === 'GET' && /[?&]q=/.test(call.path))
  expect(withQ, 'архивная полка не должна ходить в сеть с параметром q').toEqual([])
})

test('на списке досок видна сессия с boardId null, а сессия с уже привязанным boardId не видна', async () => {
  const FREE_TITLE = 'Свободная сессия без доски'
  const BOUND_TITLE = 'Сессия, привязанная к доске'
  active = [
    dialog({ id: 'd-free', title: FREE_TITLE, boardId: null }),
    dialog({ id: 'd-bound', title: BOUND_TITLE, boardId: BOARD_ID }),
  ]
  await openPanelOnList()

  // Сервер отдаёт обе сессии: отсев по boardId делает клиент.
  await waitFor(() => expect(called('GET', '/api/assistant/dialogs?archived=false')).toBe(true))
  expect(await screen.findByText(FREE_TITLE)).toBeTruthy()
  expect(screen.queryByText(BOUND_TITLE), 'сессия с boardId на списке досок не показывается').toBeNull()
})

test('«Новый диалог» на списке досок: клик не создаёт сессию, первая фраза уходит без boardId в теле запроса', async () => {
  const user = await openPanelOnList()
  await user.click(await screen.findByRole('button', { name: 'Новый диалог' }))

  expect(
    assistantCalls().filter((call) => call.method === 'POST' && call.path === '/api/assistant/dialogs'),
    'клик по «Новый диалог» на списке досок не должен ходить в сеть',
  ).toEqual([])

  const box = (await screen.findByRole('textbox', { name: 'Сообщение Брелло' })) as HTMLTextAreaElement
  await user.type(box, 'свободная фраза без доски')
  await user.keyboard('{Enter}')

  await waitFor(() => {
    const created = assistantCalls().find((call) => call.method === 'POST' && call.path === '/api/assistant/dialogs')
    expect(created, 'первая фраза должна начинать диалог одним POST').toBeTruthy()
    const sent = JSON.parse(created?.body ?? '{}') as { text?: string; boardId?: string | null }
    expect(sent.text).toBe('свободная фраза без доски')
    expect(
      Object.prototype.hasOwnProperty.call(sent, 'boardId') ? sent.boardId : undefined,
      'на списке досок сессия начинается без boardId в теле запроса',
    ).toBeUndefined()
  })

  // US1-7 до конца: после «Вернуться» сессия видна среди сессий без доски.
  // Заголовок сессии — начало фразы (TITLE_MAX), поэтому ищем по префиксу.
  await user.click(screen.getByRole('button', { name: /Вернуться/ }))
  expect(await screen.findByText(/свободная фраза/)).toBeTruthy()
})

// ---- T016: подписи реплик в ленте (US5, FR-011, feature 017-assistant-chat) ----

type AttributedEntry = { id: string; kind: 'user' | 'assistant' | 'tool' | 'marker'; body: string; toolName: string | null }

/** Entries с kind 'assistant' ещё нет в локальном типе Entry — приводим через unknown, продакшн не трогаем. */
function attributed(entries: AttributedEntry[]): Entry[] {
  return entries as unknown as Entry[]
}

test('у реплики человека над текстом подпись «Вы»', async () => {
  const entries = attributed([{ id: 'e-1', kind: 'user', body: 'перенеси карточку Степа в Готово', toolName: null }])
  active = [dialog({ boardId: BOARD_ID, entries })]
  detail = dialog({ boardId: BOARD_ID, entries })

  await openBoardDialog()

  expect(await screen.findByText('перенеси карточку Степа в Готово')).toBeTruthy()
  expect(screen.getByText('Вы'), 'над репликой человека должна быть подпись «Вы»').toBeTruthy()
})

test('у реплики Брелло над текстом подпись «Brello AI»', async () => {
  const entries = attributed([{ id: 'e-2', kind: 'assistant', body: 'перенесла карточку Степа в Готово', toolName: null }])
  active = [dialog({ boardId: BOARD_ID, entries })]
  detail = dialog({ boardId: BOARD_ID, entries })

  await openBoardDialog()

  expect(await screen.findByText('перенесла карточку Степа в Готово')).toBeTruthy()
  expect(screen.getByText('Brello AI'), 'над репликой Брелло должна быть подпись «Brello AI»').toBeTruthy()
})

test('шаг инструмента и маркер «ранняя часть сжата» без подписей «Вы» и «Brello AI»', async () => {
  const entries = attributed([
    { id: 'e-1', kind: 'tool', body: 'карточка перенесена', toolName: 'move_card' },
    { id: 'e-2', kind: 'marker', body: 'ранняя часть сжата', toolName: null },
  ])
  active = [dialog({ boardId: BOARD_ID, entries })]
  detail = dialog({ boardId: BOARD_ID, entries })

  await openBoardDialog()

  expect(await screen.findByText('карточка перенесена')).toBeTruthy()
  expect(screen.getByText('ранняя часть сжата')).toBeTruthy()
  expect(screen.queryByText('Вы'), 'шаг инструмента не должен иметь подпись «Вы»').toBeNull()
  expect(screen.queryByText('Brello AI'), 'маркер сжатия не должен иметь подпись «Brello AI»').toBeNull()
})

// ---- T013: сессия со списка досок на доску не привязывается и остаётся на списке досок (US4, FR-008/FR-009, feature 017-assistant-chat) ----

const SEARCH_DIALOG_ID = 'd-search'
const OPEN_SNIPPET = 'помоги разобраться с колонкой Планы'
const BOARD_SESSION_TITLE = 'Сессия доски Альфы'

function bindingCalls(): Call[] {
  return assistantCalls().filter((call) => call.method === 'POST' && /^\/api\/assistant\/dialogs\/[^/]+\/board$/.test(call.path))
}

/**
 * Открывает переписку из списка сессий на списке досок (сессия уже лежит в `active` и `detail`),
 * затем открывает доску из списка.
 */
async function openSessionOnListThenBoard(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(await screen.findByText(ACTIVE_ROW_TITLE))
  await screen.findByText(OPEN_SNIPPET)

  await user.click(screen.getByRole('button', { name: new RegExp(`${BOARD_NAME}.*ревизия`) }))
  await screen.findByRole('button', { name: 'К списку досок' })
}

test('открытая на списке досок сессия без доски при входе на доску не привязывается и остаётся на списке досок', async () => {
  const session = dialog({
    id: SEARCH_DIALOG_ID,
    title: ACTIVE_ROW_TITLE,
    boardId: null,
    entries: [{ id: 'e-1', kind: 'user', body: OPEN_SNIPPET, toolName: null }],
  })
  active = [session]
  detail = session
  const user = await openPanelOnList()

  await openSessionOnListThenBoard(user)

  // Привязки нет: POST /api/assistant/dialogs/{id}/board не отправляется.
  expect(bindingCalls(), 'сессия без доски не должна привязываться при входе на доску').toEqual([])
  // Переписка закрыта.
  await waitFor(() => expect(screen.queryByText(OPEN_SNIPPET), 'переписка должна закрыться при входе на доску').toBeNull())
  expect(screen.queryByRole('textbox', { name: 'Сообщение Брелло' })).toBeNull()
  // Список сессий открытой доски запрошен, но несвязанной сессии (boardId null) в нём нет: клиент фильтрует по boardId.
  await waitFor(() => expect(called('GET', `/api/assistant/dialogs?archived=false&boardId=${BOARD_ID}`)).toBe(true))
  expect(screen.queryByText(ACTIVE_ROW_TITLE), 'несвязанная сессия не должна попадать в список сессий доски').toBeNull()
  expect(bindingCalls(), 'привязка не должна появиться после загрузки списка доски').toEqual([])

  // Возврат к списку досок: сессия по-прежнему там, без привязки.
  await user.click(screen.getByRole('button', { name: 'К списку досок' }))
  expect(await screen.findByText(ACTIVE_ROW_TITLE)).toBeTruthy()
  expect(bindingCalls()).toEqual([])
})

test('сессии другой доски нет на списке досок; после входа на доску показана только сессия этой доски, запрос привязки не отправляется', async () => {
  const session = dialog({
    id: SEARCH_DIALOG_ID,
    title: ACTIVE_ROW_TITLE,
    boardId: 'b-2',
    entries: [{ id: 'e-1', kind: 'user', body: OPEN_SNIPPET, toolName: null }],
  })
  active = [session, dialog({ id: 'd-board', title: BOARD_SESSION_TITLE, boardId: BOARD_ID })]
  detail = session
  const user = await openPanelOnList()

  // На списке досок сессия, уже привязанная к доске, не показывается.
  await waitFor(() => expect(called('GET', '/api/assistant/dialogs?archived=false')).toBe(true))
  expect(screen.queryByText(ACTIVE_ROW_TITLE), 'сессия с boardId на списке досок не показывается').toBeNull()

  await user.click(screen.getByRole('button', { name: new RegExp(`${BOARD_NAME}.*ревизия`) }))
  await screen.findByRole('button', { name: 'К списку досок' })

  // Привязки нет: сессия остаётся у прежней доски.
  expect(bindingCalls(), 'привязка сессии другой доски не должна отправляться').toEqual([])
  // Панель показывает список сессий открытой доски.
  await waitFor(() => expect(called('GET', `/api/assistant/dialogs?archived=false&boardId=${BOARD_ID}`)).toBe(true))
  expect(await screen.findByText(BOARD_SESSION_TITLE)).toBeTruthy()
  expect(screen.queryByText(ACTIVE_ROW_TITLE), 'чужая доске сессия в списке новой доски появляться не должна').toBeNull()
})

// ---- T019: время и точка непрочитанного в списке сессий (US6, FR-012/FR-013, feature 017-assistant-chat) ----

// Поля lastMessageAt и unread в локальном типе Dialog ещё нет — расширяем через пересечение,
// продакшн и общие типы не трогаем (как attributed выше).
type SessionDialog = Dialog & { lastMessageAt?: string; unread?: boolean }

function sessionDialog(overrides: Partial<SessionDialog> = {}): Dialog {
  return dialog(overrides)
}

/** Точка непрочитанного: элемент с доступным именем «Новое сообщение». */
function unreadDot(): HTMLElement | null {
  return screen.queryByLabelText('Новое сообщение')
}

test('сессия с репликой сегодня: в списке часы и минуты этой реплики', async () => {
  const now = new Date()
  const todayAt = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 5)
  const entries = attributed([{ id: 'e-1', kind: 'assistant', body: 'перенесла карточку Степа', toolName: null }])
  active = [sessionDialog({ boardId: BOARD_ID, lastMessageAt: todayAt.toISOString(), entries })]
  await openBoardAndPanel()

  expect(await screen.findByText(DIALOG_TITLE)).toBeTruthy()
  expect(bodyText(), 'для сегодняшней реплики нужны часы и минуты').toMatch(/9:05/)
  expect(unreadDot()).toBeNull()
})

test('сессия с репликой не сегодня: день, короткое русское имя месяца и время', async () => {
  const entries = attributed([{ id: 'e-1', kind: 'user', body: 'привет', toolName: null }])
  active = [sessionDialog({ boardId: BOARD_ID, lastMessageAt: '2025-12-15T10:30:00', entries })]
  await openBoardAndPanel()

  expect(await screen.findByText(DIALOG_TITLE)).toBeTruthy()
  const text = bodyText()
  expect(text, 'нужен день месяца').toMatch(/15/)
  expect(text, 'нужно короткое русское имя месяца, не полное слово').toMatch(/дек/)
  expect(text).not.toMatch(/декабр/)
  expect(text, 'нужно и время реплики').toMatch(/10:30/)
  expect(unreadDot()).toBeNull()
})

test('сессия без реплик человека и Брелло: времени у сессии нет', async () => {
  const entries = attributed([
    { id: 'e-1', kind: 'tool', body: 'карточка перенесена', toolName: 'move_card' },
    { id: 'e-2', kind: 'marker', body: 'ранняя часть сжата', toolName: null },
  ])
  active = [sessionDialog({ boardId: BOARD_ID, entries })]
  await openBoardAndPanel()

  expect(await screen.findByText(DIALOG_TITLE)).toBeTruthy()
  expect(bodyText(), 'шаг инструмента и маркер время не задают').not.toMatch(/\d{1,2}:\d{2}/)
  expect(unreadDot()).toBeNull()
})

test('у сессии с непрочитанным ответом Брелло в списке точка с доступным именем «Новое сообщение»', async () => {
  const entries = attributed([
    { id: 'e-1', kind: 'user', body: 'перенеси карточку Степа', toolName: null },
    { id: 'e-2', kind: 'assistant', body: 'перенесла карточку Степа в Готово', toolName: null },
  ])
  active = [sessionDialog({ boardId: BOARD_ID, unread: true, entries })]
  await openBoardAndPanel()

  expect(await screen.findByText(DIALOG_TITLE)).toBeTruthy()
  expect(screen.getByLabelText('Новое сообщение'), 'у непрочитанной сессии должна быть точка').toBeTruthy()
})

test('после открытия сессии точка исчезает: вернулись к списку — точек нет', async () => {
  const entries = attributed([
    { id: 'e-1', kind: 'user', body: 'перенеси карточку Степа', toolName: null },
    { id: 'e-2', kind: 'assistant', body: 'перенесла карточку Степа в Готово', toolName: null },
  ])
  active = [sessionDialog({ boardId: BOARD_ID, unread: true, entries })]
  detail = dialog({ boardId: BOARD_ID, entries })
  const user = await openBoardAndPanel()

  await user.click(await screen.findByText(DIALOG_TITLE))
  await waitFor(() => expect(called('GET', `/api/assistant/dialogs/${DIALOG_ID}`)).toBe(true))

  await user.click(screen.getByRole('button', { name: /Вернуться/ }))

  expect(await screen.findByText(DIALOG_TITLE)).toBeTruthy()
  expect(unreadDot(), 'после открытия сессии точки быть не должно').toBeNull()
})

test('своё сообщение без ответа Брелло после: точки нет, время при этом показано', async () => {
  const now = new Date()
  const todayAt = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 40)
  const entries = attributed([{ id: 'e-1', kind: 'user', body: 'открой колонку Планы', toolName: null }])
  active = [sessionDialog({ boardId: BOARD_ID, unread: false, lastMessageAt: todayAt.toISOString(), entries })]
  await openBoardAndPanel()

  expect(await screen.findByText(DIALOG_TITLE)).toBeTruthy()
  expect(unreadDot(), 'своё сообщение точку не ставит').toBeNull()
  expect(bodyText(), 'время последней реплики человека показано').toMatch(/12:40/)
})

// ---- T022: фразы «Это делает Брелло» нет, живое обновление доски остаётся (US7, FR-014, feature 017-assistant-chat) ----

test('канал сообщил, что Брелло меняет открытую доску: над колонками фразы «Это делает Брелло» нет', async () => {
  render(<Board boardId={BOARD_ID} onClose={() => {}} />)
  await screen.findByRole('button', { name: 'К списку досок' })

  const handlers = connectLiveMock.mock.calls.at(-1)?.[1]
  if (handlers === undefined) throw new Error('connectLive не был вызван')
  const onAssistant = (handlers as unknown as { onAssistant?: (active: boolean) => void }).onAssistant

  expect(screen.queryByText('Это делает Брелло'), 'фразы не должно быть и до события').toBeNull()

  await act(async () => {
    onAssistant?.(true)
  })

  expect(screen.queryByText('Это делает Брелло'), 'пока Брелло меняет доску, фразы над колонками быть не должно').toBeNull()
})

test('событие assistant не ломает живое обновление: снимок канала показывает новую колонку без перезагрузки', async () => {
  render(<Board boardId={BOARD_ID} onClose={() => {}} />)
  await screen.findByRole('button', { name: 'К списку досок' })

  const handlers = connectLiveMock.mock.calls.at(-1)?.[1]
  if (handlers === undefined) throw new Error('connectLive не был вызван')
  const { onAssistant, onSnapshot } = handlers as unknown as {
    onAssistant?: (active: boolean) => void
    onSnapshot?: (snapshot: ReturnType<typeof boardModel>) => void
  }

  await act(async () => {
    onAssistant?.(true)
  })
  await act(async () => {
    onSnapshot?.({
      ...boardModel(),
      revision: 2,
      columns: [
        { id: 'col-1', name: 'Сделать', position: 0, cards: [] },
        { id: 'col-2', name: 'Планы', position: 1, cards: [] },
      ],
    })
  })

  // Доска обновилась по-настоящему: новая колонка видна, ревизия сменилась — и фразы при этом нет.
  expect(await screen.findByText('Планы'), 'живой канал должен обновлять доску').toBeTruthy()
  expect(screen.getByText('ревизия 2')).toBeTruthy()
  expect(screen.queryByText('Это делает Брелло')).toBeNull()
})

// ---- 020-assistant-unstarted-dialog: черновик без сессии (US1, FR-001..FR-005) ----

function createDialogCalls(): Call[] {
  return assistantCalls().filter((call) => call.method === 'POST' && call.path === '/api/assistant/dialogs')
}

test('«Новый диалог» открывает черновик без запроса на сервер: поле и «Вернуться» вместо списка, «В архив» нет', async () => {
  active = [dialog({ id: 'd-2', title: OTHER_TITLE, boardId: BOARD_ID })]
  const user = await openBoardAndPanel()

  await user.click(await screen.findByRole('button', { name: 'Новый диалог' }))

  expect(
    createDialogCalls(),
    '«Новый диалог» не должен вызывать POST /api/assistant/dialogs, пока не отправлена первая фраза',
  ).toEqual([])
  expect(await screen.findByRole('textbox', { name: 'Сообщение Брелло' })).toBeTruthy()
  expect(screen.getByRole('button', { name: /Вернуться/ })).toBeTruthy()
  expect(screen.queryByText(EMPTY_DIALOGS)).toBeNull()
  expect(screen.queryByText(OTHER_TITLE)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Новый диалог' })).toBeNull()
  expect(screen.queryByRole('button', { name: /в архив/i })).toBeNull()
})

test('«Вернуться» из черновика, закрытие и повторное открытие панели не добавляют сессию', async () => {
  active = [dialog({ id: 'd-2', title: OTHER_TITLE, boardId: BOARD_ID })]
  const user = await openBoardAndPanel()
  await user.click(await screen.findByRole('button', { name: 'Новый диалог' }))

  await user.click(screen.getByRole('button', { name: /Вернуться/ }))

  expect(createDialogCalls(), 'вернувшись из черновика без фразы, сессию создавать не нужно').toEqual([])
  expect(await screen.findByText(OTHER_TITLE)).toBeTruthy()

  await user.click(brelloButton())
  await user.click(brelloButton())

  expect(createDialogCalls(), 'закрытие и открытие панели не должно создавать сессию').toEqual([])
  expect(await screen.findByText(OTHER_TITLE)).toBeTruthy()
})

test('черновик с одними пробелами не уходит на сервер и не начинается: вернулись — прежний список', async () => {
  active = [dialog({ id: 'd-2', title: OTHER_TITLE, boardId: BOARD_ID })]
  const user = await openBoardAndPanel()
  await user.click(await screen.findByRole('button', { name: 'Новый диалог' }))
  const box = (await screen.findByRole('textbox', { name: 'Сообщение Брелло' })) as HTMLTextAreaElement

  await user.type(box, '   ')
  await user.keyboard('{Enter}')

  expect(createDialogCalls(), 'пробелы не должны начинать диалог').toEqual([])
  expect(messageCalls(), 'пробелы не должны уходить на сервер').toEqual([])

  await user.click(screen.getByRole('button', { name: /Вернуться/ }))

  expect(await screen.findByText(OTHER_TITLE)).toBeTruthy()
})

test('первая фраза начинает диалог на доске нажатия «Новый диалог», даже если до отправки открыли другую доску, и реплика видна', async () => {
  active = [dialog({ id: 'd-2', title: OTHER_TITLE, boardId: BOARD_ID })]
  const user = await openBoardAndPanel()
  await user.click(await screen.findByRole('button', { name: 'Новый диалог' }))
  expect(createDialogCalls()).toEqual([])

  // До отправки ушли на другую доску.
  await user.click(screen.getByRole('button', { name: 'К списку досок' }))
  await user.click(screen.getByRole('button', { name: new RegExp(`${SECOND_BOARD_NAME}.*ревизия`) }))
  await screen.findByRole('button', { name: 'К списку досок' })

  const box = (await screen.findByRole('textbox', { name: 'Сообщение Брелло' })) as HTMLTextAreaElement
  await user.type(box, 'перенеси карточку Степа в Готово')
  await user.keyboard('{Enter}')

  await waitFor(() => {
    const created = createDialogCalls()
    expect(created, 'первая фраза должна уйти одним POST /api/assistant/dialogs').toHaveLength(1)
    const sent = JSON.parse(created[0]?.body ?? '{}') as { text?: string; boardId?: string }
    expect(sent.text).toBe('перенеси карточку Степа в Готово')
    expect(sent.boardId, 'диалог должен начаться на доске, где нажали «Новый диалог»').toBe(BOARD_ID)
  })
  expect(await screen.findByText('перенеси карточку Степа в Готово')).toBeTruthy()
})

// ---- 020 US2: отказ не начинает диалог (FR-006, сценарии US2-1..3) ----

async function openDraftOnBoard(): Promise<{
  user: ReturnType<typeof userEvent.setup>
  box: HTMLTextAreaElement
}> {
  const user = await openBoardAndPanel()
  await user.click(await screen.findByRole('button', { name: 'Новый диалог' }))
  const box = (await screen.findByRole('textbox', { name: 'Сообщение Брелло' })) as HTMLTextAreaElement
  return { user, box }
}

test('первая фраза при недоступной модели: «Модель недоступна», текст в поле, черновик на месте, списка не пополняет', async () => {
  active = [dialog({ id: 'd-2', title: OTHER_TITLE, boardId: BOARD_ID })]
  const { user, box } = await openDraftOnBoard()
  await user.type(box, 'фраза без модели')
  createTextFailure = 503

  await user.keyboard('{Enter}')

  expect(await screen.findByText(/Модель недоступна/)).toBeTruthy()
  const kept = screen.getByRole('textbox', { name: 'Сообщение Брелло' }) as HTMLTextAreaElement
  expect(kept.value, 'текст должен остаться в поле после отказа').toBe('фраза без модели')
  expect(screen.getByRole('button', { name: /Вернуться/ })).toBeTruthy()

  // Черновик не превратился в сессию: в списке только прежняя сессия.
  await user.click(screen.getByRole('button', { name: /Вернуться/ }))
  expect(await screen.findByText(OTHER_TITLE)).toBeTruthy()
  expect(screen.queryByText('фраза без модели'), 'отказ не должен заводить сессию в списке').toBeNull()
})

test('первая фраза при полной очереди: «Запрос отклонён», текст в поле, черновик на месте, списка не пополняет', async () => {
  active = [dialog({ id: 'd-2', title: OTHER_TITLE, boardId: BOARD_ID })]
  const { user, box } = await openDraftOnBoard()
  await user.type(box, 'фраза в полную очередь')
  createTextFailure = 429

  await user.keyboard('{Enter}')

  expect(await screen.findByText(/Запрос отклонён/)).toBeTruthy()
  const kept = screen.getByRole('textbox', { name: 'Сообщение Брелло' }) as HTMLTextAreaElement
  expect(kept.value, 'текст должен остаться в поле после отказа').toBe('фраза в полную очередь')
  expect(screen.getByRole('button', { name: /Вернуться/ })).toBeTruthy()

  await user.click(screen.getByRole('button', { name: /Вернуться/ }))
  expect(await screen.findByText(OTHER_TITLE)).toBeTruthy()
  expect(screen.queryByText('фраза в полную очередь'), 'отказ не должен заводить сессию в списке').toBeNull()
})

test('после отказа повторная отправка той же фразы начинает диалог: реплика видна, баннера больше нет', async () => {
  active = [dialog({ id: 'd-2', title: OTHER_TITLE, boardId: BOARD_ID })]
  const { user, box } = await openDraftOnBoard()
  await user.type(box, 'фраза без модели')
  createTextFailure = 503
  await user.keyboard('{Enter}')
  await screen.findByText(/Модель недоступна/)

  createTextFailure = 0
  await user.keyboard('{Enter}')

  expect(await screen.findByText('фраза без модели')).toBeTruthy()
  expect(screen.queryByText(/Модель недоступна/)).toBeNull()
})

// ---- 020 FR-002: черновой текст не сохраняется ----

test('набранный в черновике текст не сохраняется: после «Вернуться» «Новый диалог» открывается с пустым полем', async () => {
  const user = await openBoardAndPanel()
  await user.click(await screen.findByRole('button', { name: 'Новый диалог' }))
  const box = (await screen.findByRole('textbox', { name: 'Сообщение Брелло' })) as HTMLTextAreaElement
  await user.type(box, 'черновой текст не должен сохраниться')

  await user.click(screen.getByRole('button', { name: /Вернуться/ }))
  await user.click(await screen.findByRole('button', { name: 'Новый диалог' }))

  const reopened = (await screen.findByRole('textbox', { name: 'Сообщение Брелло' })) as HTMLTextAreaElement
  expect(reopened.value, 'неотправленный черновой текст не должен остаться в поле').toBe('')
})

// ---- 020: шкала на черновике ----

test('шкала на черновике показывает «0 / N» по пределу загруженных сессий, а не заполнение чужого диалога', async () => {
  active = [dialog({ id: 'd-2', title: OTHER_TITLE, boardId: BOARD_ID, promptTokens: 1200, contextTokens: 16384 })]
  const user = await openBoardAndPanel()
  await user.click(await screen.findByRole('button', { name: 'Новый диалог' }))

  await screen.findByRole('textbox', { name: 'Сообщение Брелло' })

  const meter = document.querySelector('.assistant-meter-text')?.textContent ?? ''
  expect(meter.replace(/[\s\u00a0]/g, ''), 'на черновике заполнение нулевое: 0 / 16 384').toBe('0/16384')
})

// ---- 020: гонка «отправка → Вернуться → снова Новый диалог» и поздний отказ брошенного черновика ----

test('гонка: «Вернуться» и снова «Новый диалог» пока первый POST в полёте — второй черновик остаётся со своим текстом, список после «Вернуться» показывает начатую сессию', async () => {
  active = [dialog({ id: 'd-2', title: OTHER_TITLE, boardId: BOARD_ID })]
  const { user, box } = await openDraftOnBoard()
  await user.type(box, 'первая фраза гонки')
  holdCreate = true

  await user.keyboard('{Enter}')
  await waitFor(() => {
    expect(createDialogCalls(), 'первый POST должен быть в полёте').toHaveLength(1)
  })

  // Бросаем черновик и открываем новый на той же доске, пока ответ не пришёл.
  await user.click(screen.getByRole('button', { name: /Вернуться/ }))
  await user.click(await screen.findByRole('button', { name: 'Новый диалог' }))
  const second = (await screen.findByRole('textbox', { name: 'Сообщение Брелло' })) as HTMLTextAreaElement
  await user.type(second, 'фраза второго черновика')

  // Пришёл 201 брошенного запроса.
  await act(async () => {
    releaseCreate?.()
    releaseCreate = null
  })

  // Второй черновик остался: его текст в поле, реплика первой фразы в ленту не попала.
  const kept = screen.getByRole('textbox', { name: 'Сообщение Брелло' }) as HTMLTextAreaElement
  expect(kept.value, 'второй черновик должен остаться со своим текстом').toBe('фраза второго черновика')
  expect(screen.getByRole('button', { name: /Вернуться/ })).toBeTruthy()
  expect(screen.queryByText('первая фраза гонки'), 'ответ брошенного черновика не должен открыть его ленту').toBeNull()

  // После «Вернуться» список показывает начатую сессию.
  await user.click(screen.getByRole('button', { name: /Вернуться/ }))
  expect(await screen.findByText(OTHER_TITLE)).toBeTruthy()
  expect(screen.getByText(/первая фраза гонки/), 'начатая сессия должна быть в списке').toBeTruthy()
})

test('поздний отказ брошенного черновика не показывает баннер над списком', async () => {
  active = [dialog({ id: 'd-2', title: OTHER_TITLE, boardId: BOARD_ID })]
  const { user, box } = await openDraftOnBoard()
  await user.type(box, 'фраза брошенного черновика')
  createTextFailure = 429
  holdCreate = true

  await user.keyboard('{Enter}')
  await waitFor(() => {
    expect(createDialogCalls()).toHaveLength(1)
  })

  // Ушли к списку до того, как пришёл отказ.
  await user.click(screen.getByRole('button', { name: /Вернуться/ }))
  expect(await screen.findByText(OTHER_TITLE)).toBeTruthy()

  await act(async () => {
    releaseCreate?.()
    releaseCreate = null
  })

  expect(screen.queryByText(/Запрос отклонён/), 'баннер брошенного черновика не должен появиться над списком').toBeNull()
  expect(screen.getByText(OTHER_TITLE)).toBeTruthy()
})
