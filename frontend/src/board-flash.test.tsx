// @vitest-environment happy-dom
// Срез 011-board-flash, T004: вспышка появления (is-born) после успешного создания
// колонки и карточки. Файл рассчитан на дописывание: сюда же придут случаи удаления (T006),
// поэтому хелперы (модель доски, моки apiGet/apiSend/apiSendJson, поиск элементов) переиспользуемые.
// Таймеры настоящие: снятие пометки ждём через waitFor с таймаутом больше FLASH_MS.
import { act } from 'react'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import BoardView from './Board'
import { apiGet, apiSend, apiSendJson, type Board, type Card, type Column } from './api'
import type { LiveHandlers } from './live'
import { FLASH_MS } from './board-flash'

// Запас на планировщик и рендер: снятие пометки должно уложиться в этот таймаут waitFor.
const FLASH_SETTLE_TIMEOUT_MS = FLASH_MS * 5

vi.mock('./api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api')>()
  return { ...actual, apiGet: vi.fn(), apiSend: vi.fn(), apiSendJson: vi.fn() }
})

const connectLiveMock = vi.hoisted(() =>
  vi.fn((_boardId: string, _handlers: LiveHandlers) => ({ close: vi.fn() })),
)

vi.mock('./live', () => ({ connectLive: connectLiveMock }))

const BOARD_ID = 'board-1'
const COL_OLD = 'col-old'
const COL_OTHER = 'col-other'

function card(id: string, title: string, position: number): Card {
  return { id, title, description: '', position, assigneeId: null, labelIds: [] }
}

function initialModel(): Board {
  return {
    id: BOARD_ID,
    name: 'Проект Альфа',
    revision: 1,
    authorId: 'author-1',
    columns: [
      { id: COL_OLD, name: 'Сделать', position: 0, cards: [card('c-1', 'Задача один', 0), card('c-2', 'Задача два', 1)] },
      { id: COL_OTHER, name: 'Готово', position: 1, cards: [card('c-3', 'Задача три', 0)] },
    ],
  }
}

let model: Board

beforeEach(() => {
  vi.clearAllMocks()
  // CR3: сбрасываем и реализации, чтобы неоткрытый deferred или заглушка
  // из предыдущего теста не текли в следующий.
  vi.mocked(apiGet).mockReset()
  vi.mocked(apiSend).mockReset()
  vi.mocked(apiSendJson).mockReset()
  model = initialModel()

  vi.mocked(apiGet).mockImplementation(async (path: string) => {
    if (path === '/api/labels') return []
    if (path === `/api/boards/${BOARD_ID}`) return structuredClone(model)
    throw new Error(`неожиданный GET ${path}`)
  })

  vi.mocked(apiSendJson).mockImplementation(async (method: string, path: string, body: unknown) => {
    if (method === 'POST' && path === `/api/boards/${BOARD_ID}/columns`) {
      const name = stringField(body, 'name')
      if (name === null) throw new Error(`создание колонки без имени: ${JSON.stringify(body)}`)
      const created: Column = { id: `new-col-${model.columns.length + 1}`, name, position: model.columns.length, cards: [] }
      model = { ...model, revision: model.revision + 1, columns: [...model.columns, created] }
      return structuredClone(model)
    }
    if (method === 'POST' && /^\/api\/columns\/([^/]+)\/cards$/.test(path)) {
      const columnId = /^\/api\/columns\/([^/]+)\/cards$/.exec(path)?.[1] ?? ''
      const title = stringField(body, 'title')
      if (title === null) throw new Error(`создание карточки без заголовка: ${JSON.stringify(body)}`)
      const column = model.columns.find((entry) => entry.id === columnId)
      if (column === undefined) throw new Error(`неизвестная колонка ${columnId}`)
      const created = card(`new-card-${column.cards.length + 1}`, title, column.cards.length)
      column.cards = [...column.cards, created]
      model = { ...model, revision: model.revision + 1 }
      return created
    }
    throw new Error(`неожиданный ${method} ${path}`)
  })
})

afterEach(() => {
  cleanup()
})

function stringField(body: unknown, field: string): string | null {
  if (typeof body !== 'object' || body === null) return null
  const value = (body as Record<string, unknown>)[field]
  return typeof value === 'string' ? value : null
}

async function mountBoard(): Promise<void> {
  render(<BoardView boardId={BOARD_ID} onClose={() => {}} />)
  await screen.findByRole('heading', { name: 'Проект Альфа' })
}

// Колонка на доске (article.column; форма «Новая колонка» — form, поэтому не попадает).
function columnByName(name: string): HTMLElement {
  const column = [...document.querySelectorAll<HTMLElement>('article.column')].find(
    (entry) => entry.querySelector('.column-title')?.textContent === name,
  )
  if (column === undefined) throw new Error(`колонка не найдена: ${name}`)
  return column
}

// Карточка по заголовку внутри колонки.
function cardByName(column: HTMLElement, title: string): HTMLElement {
  const cardEl = [...column.querySelectorAll<HTMLElement>('.card')].find(
    (entry) => entry.querySelector('.card-title')?.textContent === title,
  )
  if (cardEl === undefined) throw new Error(`карточка не найдена: ${title}`)
  return cardEl
}

function allBoardElements(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('article.column, .card')]
}

async function createColumn(name: string): Promise<void> {
  const user = userEvent.setup()
  const form = document.querySelector<HTMLFormElement>('form.new-column')
  if (form === null) throw new Error('форма новой колонки не найдена')
  await user.type(within(form).getByRole('textbox', { name: 'Название новой колонки' }), name)
  await user.click(within(form).getByRole('button', { name: 'Добавить' }))
}

async function createCard(columnName: string, title: string): Promise<void> {
  const user = userEvent.setup()
  const column = columnByName(columnName)
  await user.type(within(column).getByRole('textbox', { name: `Новая карточка в колонке ${columnName}` }), title)
  await user.click(within(column).getByRole('button', { name: 'Добавить' }))
}

test('T004: созданная колонка видна сразу с пометкой появления, через FLASH_MS пометка снята, колонка остаётся', async () => {
  await mountBoard()

  await createColumn('В работе')

  await screen.findByRole('heading', { name: 'В работе' })
  expect(columnByName('В работе').classList.contains('is-born')).toBe(true)

  await waitFor(() => expect(columnByName('В работе').classList.contains('is-born')).toBe(false), {
    timeout: FLASH_SETTLE_TIMEOUT_MS,
  })
  expect(screen.getByRole('heading', { name: 'В работе' })).not.toBeNull()
  expect(screen.getByRole('heading', { name: 'Сделать' })).not.toBeNull()
})

test('T004: созданная карточка видна сразу с пометкой появления, через FLASH_MS пометка снята, карточка на месте', async () => {
  await mountBoard()

  await createCard('Сделать', 'Новая задача')

  await screen.findByText('Новая задача')
  expect(cardByName(columnByName('Сделать'), 'Новая задача').classList.contains('is-born')).toBe(true)

  await waitFor(
    () => expect(cardByName(columnByName('Сделать'), 'Новая задача').classList.contains('is-born')).toBe(false),
    { timeout: FLASH_SETTLE_TIMEOUT_MS },
  )
  expect(cardByName(columnByName('Сделать'), 'Новая задача')).not.toBeNull()
  expect(cardByName(columnByName('Сделать'), 'Задача один')).not.toBeNull()
})

test('T004: прежние колонка и карточка, стоявшие на доске до создания, без пометки появления — и во время вспышки новой, и после неё', async () => {
  await mountBoard()

  expect(columnByName('Сделать').classList.contains('is-born')).toBe(false)
  expect(columnByName('Готово').classList.contains('is-born')).toBe(false)
  expect(cardByName(columnByName('Сделать'), 'Задача один').classList.contains('is-born')).toBe(false)
  expect(cardByName(columnByName('Готово'), 'Задача три').classList.contains('is-born')).toBe(false)

  await createCard('Готово', 'Ещё одна')
  await screen.findByText('Ещё одна')

  // Проверка в момент вспышки: новая карточка ещё носит is-born, прежние элементы
  // обязаны быть без пометки уже сейчас. Код, который пометил все элементы, краснеет здесь,
  // а не после снятия пометки.
  expect(cardByName(columnByName('Готово'), 'Ещё одна').classList.contains('is-born')).toBe(true)
  expect(columnByName('Сделать').classList.contains('is-born')).toBe(false)
  expect(columnByName('Готово').classList.contains('is-born')).toBe(false)
  expect(cardByName(columnByName('Сделать'), 'Задача один').classList.contains('is-born')).toBe(false)
  expect(cardByName(columnByName('Сделать'), 'Задача два').classList.contains('is-born')).toBe(false)
  expect(cardByName(columnByName('Готово'), 'Задача три').classList.contains('is-born')).toBe(false)

  await waitFor(
    () => expect(cardByName(columnByName('Готово'), 'Ещё одна').classList.contains('is-born')).toBe(false),
    { timeout: FLASH_SETTLE_TIMEOUT_MS },
  )

  // И после снятия пометки прежние элементы по-прежнему без неё.
  expect(columnByName('Сделать').classList.contains('is-born')).toBe(false)
  expect(columnByName('Готово').classList.contains('is-born')).toBe(false)
  expect(cardByName(columnByName('Сделать'), 'Задача один').classList.contains('is-born')).toBe(false)
  expect(cardByName(columnByName('Сделать'), 'Задача два').classList.contains('is-born')).toBe(false)
  expect(cardByName(columnByName('Готово'), 'Задача три').classList.contains('is-born')).toBe(false)
})

test('T004: отказ создания колонки — новой колонки нет, пометки появления нет ни у кого, показан прежний баннер отказа', async () => {
  const rejection = 'Название колонки должно быть от 1 до 80 символов'
  vi.mocked(apiSendJson).mockImplementation(async () => {
    throw new Error(rejection)
  })
  await mountBoard()

  await createColumn('В работе')

  await waitFor(() => expect(document.querySelector('.banner-error')?.textContent).toBe(rejection))
  expect(screen.queryByRole('heading', { name: 'В работе' })).toBeNull()
  for (const entry of allBoardElements()) {
    expect(entry.classList.contains('is-born')).toBe(false)
  }
  expect(columnByName('Сделать')).not.toBeNull()
  expect(columnByName('Готово')).not.toBeNull()
})

test('T004: отказ создания карточки — новой карточки нет, пометки появления нет ни у кого, показан прежний баннер отказа', async () => {
  const rejection = 'Название карточки должно быть от 1 до 200 символов'
  vi.mocked(apiSendJson).mockImplementation(async () => {
    throw new Error(rejection)
  })
  await mountBoard()

  await createCard('Сделать', 'Новая задача')

  await waitFor(() => expect(document.querySelector('.banner-error')?.textContent).toBe(rejection))
  expect(screen.queryByText('Новая задача')).toBeNull()
  for (const entry of allBoardElements()) {
    expect(entry.classList.contains('is-born')).toBe(false)
  }
  expect(cardByName(columnByName('Сделать'), 'Задача один')).not.toBeNull()
  expect(cardByName(columnByName('Готово'), 'Задача три')).not.toBeNull()
})

test('T004: чужая карточка из живого снимка, пришедшего во время создания своей, без пометки появления — помечена только своя', async () => {
  await mountBoard()

  const ownCard = card('own-card', 'Своя карточка', 2)
  const foreignCard = card('foreign-card', 'Чужая карточка', 3)
  const postGate = deferred<Card>()
  vi.mocked(apiSendJson).mockImplementation(async (method: string, path: string) => {
    if (method === 'POST' && path === `/api/columns/${COL_OLD}/cards`) return postGate.promise
    throw new Error(`неожиданный ${method} ${path}`)
  })

  void createCard('Сделать', 'Своя карточка')
  await waitFor(() => expect(apiSendJson).toHaveBeenCalledWith('POST', `/api/columns/${COL_OLD}/cards`, expect.anything()))

  // Пока POST в пути, второй участник создал карточку: живой снимок с более новой ревизией.
  const liveSnapshot = structuredClone(model)
  liveSnapshot.revision = 10
  const liveColumn = liveSnapshot.columns.find((column) => column.id === COL_OLD)
  if (liveColumn === undefined) throw new Error('колонка не найдена в живом снимке')
  liveColumn.cards = [...liveColumn.cards, foreignCard]
  await act(async () => {
    liveHandlers().onSnapshot(liveSnapshot)
  })

  // Затем POST отвечает своей карточкой, а GET после него возвращает доску,
  // где есть и своя, и чужая карточки.
  const finalModel = structuredClone(model)
  finalModel.revision = 11
  const finalColumn = finalModel.columns.find((column) => column.id === COL_OLD)
  if (finalColumn === undefined) throw new Error('колонка не найдена в финальной доске')
  finalColumn.cards = [...finalColumn.cards, foreignCard, ownCard]
  model = finalModel
  postGate.resolve(ownCard)

  await screen.findByText('Своя карточка')

  // В момент вспышки помечена только своя карточка; чужая — без is-born.
  expect(cardByName(columnByName('Сделать'), 'Своя карточка').classList.contains('is-born')).toBe(true)
  expect(cardByName(columnByName('Сделать'), 'Чужая карточка').classList.contains('is-born')).toBe(false)

  await waitFor(
    () => expect(cardByName(columnByName('Сделать'), 'Своя карточка').classList.contains('is-born')).toBe(false),
    { timeout: FLASH_SETTLE_TIMEOUT_MS },
  )
  // После снятия пометки чужая карточка по-прежнему без is-born и осталась на доске.
  expect(cardByName(columnByName('Сделать'), 'Чужая карточка').classList.contains('is-born')).toBe(false)
  expect(screen.getByText('Чужая карточка')).not.toBeNull()
})

test('T004: чужая колонка из живого снимка, пришедшего во время создания своей, без пометки появления — помечена только своя', async () => {
  await mountBoard()

  const ownColumn: Column = { id: 'own-col', name: 'Своя', position: 2, cards: [] }
  const foreignColumn: Column = { id: 'foreign-col', name: 'Чужая', position: 3, cards: [] }
  const postGate = deferred<Board>()
  vi.mocked(apiSendJson).mockImplementation(async (method: string, path: string) => {
    if (method === 'POST' && path === `/api/boards/${BOARD_ID}/columns`) return postGate.promise
    throw new Error(`неожиданный ${method} ${path}`)
  })

  void createColumn('Своя')
  await waitFor(() => expect(apiSendJson).toHaveBeenCalledWith('POST', `/api/boards/${BOARD_ID}/columns`, expect.anything()))

  // Пока POST в пути, второй участник создал колонку: живой снимок с более новой ревизией.
  const liveSnapshot = structuredClone(model)
  liveSnapshot.revision = 10
  liveSnapshot.columns = [...liveSnapshot.columns, structuredClone(foreignColumn)]
  await act(async () => {
    liveHandlers().onSnapshot(liveSnapshot)
  })

  // Затем POST отвечает снимком доски, где есть и «Своя», и «Чужая».
  const finalModel = structuredClone(model)
  finalModel.revision = 11
  finalModel.columns = [...finalModel.columns, ownColumn, structuredClone(foreignColumn)]
  postGate.resolve(finalModel)

  await screen.findByRole('heading', { name: 'Своя' })

  // В момент вспышки помечена только своя колонка; чужая — без is-born.
  expect(columnByName('Своя').classList.contains('is-born')).toBe(true)
  expect(columnByName('Чужая').classList.contains('is-born')).toBe(false)

  await waitFor(
    () => expect(columnByName('Своя').classList.contains('is-born')).toBe(false),
    { timeout: FLASH_SETTLE_TIMEOUT_MS },
  )
  // После снятия пометки чужая колонка по-прежнему без is-born и осталась на доске.
  expect(columnByName('Чужая').classList.contains('is-born')).toBe(false)
  expect(screen.getByRole('heading', { name: 'Чужая' })).not.toBeNull()
  expect(screen.getByRole('heading', { name: 'Своя' })).not.toBeNull()
})

// Ожидаемый цвет: КРАСНЫЙ на текущем коде. createColumn сравнивает ответ POST
// с показанной доской (boardRef), куда живое эхо уже вставило «Своя», — разница
// пуста и вспышки нет. По решению человека новая — колонка, которой не было на
// доске в момент отправки и чьё имя совпадает с отправленным.
test('CR4-G25: своя колонка вспыхивает, даже если живое эхо с ней же пришло раньше ответа POST', async () => {
  await mountBoard()

  const ownColumn: Column = { id: 'own-col', name: 'Своя', position: 2, cards: [] }
  const postGate = deferred<Board>()
  vi.mocked(apiSendJson).mockImplementation(async (method: string, path: string) => {
    if (method === 'POST' && path === `/api/boards/${BOARD_ID}/columns`) return postGate.promise
    throw new Error(`неожиданный ${method} ${path}`)
  })

  void createColumn('Своя')
  await waitFor(() => expect(apiSendJson).toHaveBeenCalledWith('POST', `/api/boards/${BOARD_ID}/columns`, expect.anything()))

  // Пока POST в пути, эхо уже принесло «Своя» (ревизия новее).
  const echo = structuredClone(model)
  echo.revision = 10
  echo.columns = [...echo.columns, structuredClone(ownColumn)]
  await act(async () => {
    liveHandlers().onSnapshot(echo)
  })

  // Затем POST отвечает снимком с той же колонкой.
  const answer = structuredClone(echo)
  answer.revision = 11
  postGate.resolve(answer)

  await screen.findByRole('heading', { name: 'Своя' })

  // Ожидание: «Своя» с is-born. Мутант «сравнивать с показанной доской» краснеет здесь.
  expect(columnByName('Своя').classList.contains('is-born')).toBe(true)

  await waitFor(
    () => expect(columnByName('Своя').classList.contains('is-born')).toBe(false),
    { timeout: FLASH_SETTLE_TIMEOUT_MS },
  )
  expect(screen.getByRole('heading', { name: 'Своя' })).not.toBeNull()
})

// Ожидаемый цвет: ЗЕЛЁНЫЙ и на текущем коде, и после правки. Ограничитель:
// чужая колонка другого имени из эха до ответа не получает is-born — сравнение
// по моменту отправки не должно помечать элементы, чьё имя не совпало с отправленным.
test('CR4-G25: чужая колонка другого имени из эха до ответа без is-born — помечена только своя', async () => {
  await mountBoard()

  const ownColumn: Column = { id: 'own-col', name: 'Своя', position: 2, cards: [] }
  const foreignColumn: Column = { id: 'foreign-col', name: 'Чужая', position: 3, cards: [] }
  const postGate = deferred<Board>()
  vi.mocked(apiSendJson).mockImplementation(async (method: string, path: string) => {
    if (method === 'POST' && path === `/api/boards/${BOARD_ID}/columns`) return postGate.promise
    throw new Error(`неожиданный ${method} ${path}`)
  })

  void createColumn('Своя')
  await waitFor(() => expect(apiSendJson).toHaveBeenCalledWith('POST', `/api/boards/${BOARD_ID}/columns`, expect.anything()))

  // Эхо до ответа: только чужая колонка, ревизия новее.
  const echo = structuredClone(model)
  echo.revision = 10
  echo.columns = [...echo.columns, structuredClone(foreignColumn)]
  await act(async () => {
    liveHandlers().onSnapshot(echo)
  })

  // Ответ POST: и своя, и чужая.
  const answer = structuredClone(echo)
  answer.revision = 11
  answer.columns = [...answer.columns, structuredClone(ownColumn)]
  postGate.resolve(answer)

  await screen.findByRole('heading', { name: 'Своя' })

  expect(columnByName('Своя').classList.contains('is-born')).toBe(true)
  expect(columnByName('Чужая').classList.contains('is-born')).toBe(false)

  await waitFor(
    () => expect(columnByName('Своя').classList.contains('is-born')).toBe(false),
    { timeout: FLASH_SETTLE_TIMEOUT_MS },
  )
  expect(columnByName('Чужая').classList.contains('is-born')).toBe(false)
  expect(screen.getByRole('heading', { name: 'Чужая' })).not.toBeNull()
  expect(screen.getByRole('heading', { name: 'Своя' })).not.toBeNull()
})

// Ожидаемый цвет: КРАСНЫЙ на текущем коде. Ответ не содержит колонки с отправленным
// именем (сервер обрезал/изменил его) — по решению человека вспыхивать не должен
// никто, а текущий код помечает новую для показанной доски колонку.
test('CR4-G25: в ответе нет колонки с отправленным именем — is-born нет ни у кого', async () => {
  await mountBoard()

  const postGate = deferred<Board>()
  vi.mocked(apiSendJson).mockImplementation(async (method: string, path: string) => {
    if (method === 'POST' && path === `/api/boards/${BOARD_ID}/columns`) return postGate.promise
    throw new Error(`неожиданный ${method} ${path}`)
  })

  void createColumn('Своя')
  await waitFor(() => expect(apiSendJson).toHaveBeenCalledWith('POST', `/api/boards/${BOARD_ID}/columns`, expect.anything()))

  // Сервер сохранил имя иначе: колонки «Своя» в ответе нет.
  const answer = structuredClone(model)
  answer.revision = 11
  answer.columns = [...answer.columns, { id: 'srv-col', name: 'Сво', position: 2, cards: [] }]
  postGate.resolve(answer)

  await screen.findByRole('heading', { name: 'Сво' })

  for (const entry of allBoardElements()) {
    expect(entry.classList.contains('is-born')).toBe(false)
  }
  expect(columnByName('Сво')).not.toBeNull()
  expect(screen.queryByRole('heading', { name: 'Своя' })).toBeNull()
})

test('T004: при prefers-reduced-motion созданные колонка и карточка на доске сразу и без пометки появления', async () => {
  const matchMediaMock = vi.fn().mockImplementation((query: string) => ({
    matches: query === '(prefers-reduced-motion: reduce)',
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }))
  const originalMatchMedia = window.matchMedia
  window.matchMedia = matchMediaMock as unknown as typeof window.matchMedia

  try {
    await mountBoard()

    await createColumn('В работе')
    await screen.findByRole('heading', { name: 'В работе' })
    // Колонка появилась сразу, пометки появления нет ни у кого — сразу после появления...
    for (const entry of allBoardElements()) {
      expect(entry.classList.contains('is-born')).toBe(false)
    }

    await createCard('Сделать', 'Быстрая задача')
    await screen.findByText('Быстрая задача')
    // ...и карточка появилась сразу без пометки у кого-либо.
    expect(cardByName(columnByName('Сделать'), 'Быстрая задача')).not.toBeNull()
    for (const entry of allBoardElements()) {
      expect(entry.classList.contains('is-born')).toBe(false)
    }

    // Окно FLASH_MS истекло — пометка так и не появилась ни на одном элементе.
    // Здесь ожидание — само содержание проверки (поведение зависит от реального времени),
    // пометка при reduced-motion не ставится вовсе, поэтому ждать снятие через waitFor нечего.
    await new Promise((resolve) => setTimeout(resolve, FLASH_MS))
    expect(screen.getByRole('heading', { name: 'В работе' })).not.toBeNull()
    expect(screen.getByText('Быстрая задача')).not.toBeNull()
    for (const entry of allBoardElements()) {
      expect(entry.classList.contains('is-born')).toBe(false)
    }
  } finally {
    window.matchMedia = originalMatchMedia
  }
})

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void } {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

// Руки живого канала: connectLive вызывается при монтировании доски.
function liveHandlers(): LiveHandlers {
  const handlers = connectLiveMock.mock.calls.at(-1)?.[1]
  if (handlers === undefined) throw new Error('connectLive не был вызван')
  return handlers
}

// После монтирования держим следующий GET снимка доски на отложенном ответе.
function holdNextBoardGet(gate: Promise<Board>): void {
  vi.mocked(apiGet).mockImplementation(async (path: string) => {
    if (path === '/api/labels') return []
    if (path === `/api/boards/${BOARD_ID}`) return gate
    throw new Error(`неожиданный GET ${path}`)
  })
}

async function clickDeleteColumn(name: string): Promise<void> {
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: `Удалить колонку ${name}` }))
}

function boardWithout(name: string, revision: number): Board {
  const next = structuredClone(model)
  next.revision = revision
  next.columns = next.columns.filter((column) => column.name !== name)
  return next
}

function boardWithoutCard(title: string, revision: number): Board {
  const next = structuredClone(model)
  next.revision = revision
  next.columns = next.columns.map((column) => ({ ...column, cards: column.cards.filter((entry) => entry.title !== title) }))
  return next
}

// Заглушка matchMedia. Возвращает функцию восстановления — вызывать в finally.
function installMatchMedia(reduce: boolean): () => void {
  const mock = vi.fn().mockImplementation((query: string) => ({
    matches: reduce && query === '(prefers-reduced-motion: reduce)',
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }))
  const original = window.matchMedia
  window.matchMedia = mock as unknown as typeof window.matchMedia
  return () => {
    window.matchMedia = original
  }
}

test('T006: успешное удаление колонки — сразу после ответа колонка ещё на экране с пометкой ухода, исчезает не позже FLASH_MS после ответа', async () => {
  await mountBoard()

  const deleteGate = deferred<Response>()
  vi.mocked(apiSend).mockImplementation(async (method: string, path: string) => {
    if (method === 'DELETE' && path === `/api/columns/${COL_OLD}`) return deleteGate.promise
    throw new Error(`неожиданный ${method} ${path}`)
  })
  const snapshotGate = deferred<Board>()
  holdNextBoardGet(snapshotGate.promise)

  await clickDeleteColumn('Сделать')

  // В момент клика колонка на доске с пометкой ухода, а DELETE уже ушёл.
  expect(columnByName('Сделать').classList.contains('is-leaving')).toBe(true)
  expect(apiSend).toHaveBeenCalledWith('DELETE', `/api/columns/${COL_OLD}`)

  // Ответ удаления приходит здесь: с этого момента идёт окно FLASH_MS (G17).
  await act(async () => {
    deleteGate.resolve(new Response(null, { status: 204 }))
  })
  const answeredAt = performance.now()

  // СРАЗУ после ответа DELETE, синхронно: колонка ещё на экране — удержание держит её.
  // Код, который применяет снимок немедленно, краснеет на этой строке.
  expect(columnByName('Сделать').classList.contains('is-leaving')).toBe(true)

  // Перечитывание доски приходит внутри того же окна: отметка 600 мс всё ещё
  // не истекла, поэтому колонка обязана остаться и сейчас.
  await act(async () => {
    snapshotGate.resolve(boardWithout('Сделать', 2))
  })
  expect(columnByName('Сделать').classList.contains('is-leaving')).toBe(true)

  // Замер: от момента ответа DELETE до исчезновения не больше FLASH_MS*2 с допуском.
  // Якорь окна — ответ DELETE, а не перечитывание; случай, когда перечитывание
  // пришло позже окна, покрыт отдельным тестом CR3-G17 ниже.
  await waitFor(() => expect(screen.queryByRole('heading', { name: 'Сделать' })).toBeNull(), {
    timeout: FLASH_SETTLE_TIMEOUT_MS,
  })
  const goneAfter = performance.now() - answeredAt
  // G28: нижняя граница — исчезновение не раньше FLASH_MS от ответа DELETE;
  // мутант «применить снимок через 1 мс» краснеет на следующей строке.
  expect(goneAfter).toBeGreaterThanOrEqual(FLASH_MS)
  expect(goneAfter).toBeLessThanOrEqual(FLASH_MS * 2)
  expect(screen.queryByRole('heading', { name: 'Готово' })).not.toBeNull()
  expect(cardByName(columnByName('Готово'), 'Задача три')).not.toBeNull()
  for (const entry of allBoardElements()) {
    expect(entry.classList.contains('is-leaving')).toBe(false)
  }
})

test('CR3-G17: медленное перечитывание после ответа DELETE — окно истекает, элемент всё это время на экране с пометкой ухода, снимок применяется синхронно без второй паузы', async () => {
  await mountBoard()

  const deleteGate = deferred<Response>()
  vi.mocked(apiSend).mockImplementation(async (method: string, path: string) => {
    if (method === 'DELETE' && path === `/api/columns/${COL_OLD}`) return deleteGate.promise
    throw new Error(`неожиданный ${method} ${path}`)
  })
  const snapshotGate = deferred<Board>()
  holdNextBoardGet(snapshotGate.promise)

  await clickDeleteColumn('Сделать')
  expect(columnByName('Сделать').classList.contains('is-leaving')).toBe(true)

  // DELETE отвечает сразу: окно FLASH_MS идёт от этого ответа.
  await act(async () => {
    deleteGate.resolve(new Response(null, { status: 204 }))
  })
  const answeredAt = performance.now()

  // Здесь ожидание — само содержание проверки: ждём заведомо дольше окна, чтобы
  // доказать, что перечитывание пришло уже после его истечения. Поведение зависит
  // от реального времени, поэтому ждать через waitFor нечего.
  await new Promise((resolve) => setTimeout(resolve, FLASH_MS * 2))

  // Пока перечитывание не пришло, элемент обязан оставаться на экране (FR-007).
  expect(screen.queryByRole('heading', { name: 'Сделать' })).not.toBeNull()
  expect(columnByName('Сделать').classList.contains('is-leaving')).toBe(true)

  // Перечитывание пришло после истечения окна: применяться должно СИНХРОННО,
  // без второй паузы FLASH_MS от ответа GET. Код, который ставит второй таймер
  // от перечитывания, краснеет на следующей строке.
  await act(async () => {
    snapshotGate.resolve(boardWithout('Сделать', 2))
  })

  expect(screen.queryByRole('heading', { name: 'Сделать' })).toBeNull()
  expect(screen.queryByRole('heading', { name: 'Готово' })).not.toBeNull()
  // G28: и здесь исчезновение не раньше FLASH_MS от ответа DELETE.
  expect(performance.now() - answeredAt).toBeGreaterThanOrEqual(FLASH_MS)
  for (const entry of allBoardElements()) {
    expect(entry.classList.contains('is-leaving')).toBe(false)
  }
})
// Открытие плиты карточки: клик по кнопке карточки на доске.
async function openCardSheet(title: string): Promise<HTMLElement> {
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: title }))
  return await screen.findByRole('dialog', { name: new RegExp(`Карточка ${title}`) })
}

test('CR4-G26: удаление карточки через плиту — «Отмена» и первый «Удалить» без вспышки и без DELETE, после «Подтвердить» пометка ухода, после ответа карточка исчезает в окне FLASH_MS', async () => {
  await mountBoard()

  const deleteGate = deferred<Response>()
  vi.mocked(apiSend).mockImplementation(async (method: string, path: string) => {
    if (method === 'DELETE' && path === '/api/cards/c-1') return deleteGate.promise
    throw new Error(`неожиданный ${method} ${path}`)
  })
  const snapshotGate = deferred<Board>()
  holdNextBoardGet(snapshotGate.promise)

  const user = userEvent.setup()
  const sheet = await openCardSheet('Задача один')

  // Первый «Удалить»: только вопрос, вспышки нет, DELETE не уходил.
  await user.click(within(sheet).getByRole('button', { name: 'Удалить' }))
  expect(within(sheet).getByText('Удалить карточку?')).not.toBeNull()
  expect(apiSend).not.toHaveBeenCalledWith('DELETE', '/api/cards/c-1')
  expect(cardByName(columnByName('Сделать'), 'Задача один').classList.contains('is-leaving')).toBe(false)
  for (const entry of allBoardElements()) {
    expect(entry.classList.contains('is-leaving')).toBe(false)
  }

  // «Отмена»: вопрос снят, вспышки по-прежнему нет, DELETE не уходил.
  await user.click(within(sheet).getByRole('button', { name: 'Отмена' }))
  expect(within(sheet).queryByText('Удалить карточку?')).toBeNull()
  expect(apiSend).not.toHaveBeenCalledWith('DELETE', '/api/cards/c-1')
  for (const entry of allBoardElements()) {
    expect(entry.classList.contains('is-leaving')).toBe(false)
  }

  // Второй «Удалить» и «Подтвердить»: только теперь вспышка и запрос.
  await user.click(within(sheet).getByRole('button', { name: 'Удалить' }))
  await user.click(within(sheet).getByRole('button', { name: 'Подтвердить' }))

  expect(cardByName(columnByName('Сделать'), 'Задача один').classList.contains('is-leaving')).toBe(true)
  expect(apiSend).toHaveBeenCalledWith('DELETE', '/api/cards/c-1')

  // Ответ DELETE: с этого момента идёт окно FLASH_MS. Сразу после ответа карточка
  // ещё на экране — удержание держит её до перечитывания.
  await act(async () => {
    deleteGate.resolve(new Response(null, { status: 204 }))
  })
  const answeredAt = performance.now()
  expect(cardByName(columnByName('Сделать'), 'Задача один').classList.contains('is-leaving')).toBe(true)

  // Перечитывание без карточки приходит внутри окна: карточка обязана остаться.
  await act(async () => {
    snapshotGate.resolve(boardWithoutCard('Задача один', 2))
  })
  expect(cardByName(columnByName('Сделать'), 'Задача один').classList.contains('is-leaving')).toBe(true)

  // Исчезновение: не раньше FLASH_MS от ответа DELETE (нижняя граница — мутант
  // «применить через 1 мс» краснеет) и не позже FLASH_MS * 2.
  await waitFor(() => expect(screen.queryByText('Задача один')).toBeNull(), {
    timeout: FLASH_SETTLE_TIMEOUT_MS,
  })
  const goneAfter = performance.now() - answeredAt
  expect(goneAfter).toBeGreaterThanOrEqual(FLASH_MS)
  expect(goneAfter).toBeLessThanOrEqual(FLASH_MS * 2)
  // Плита закрылась, остальные элементы не пострадали.
  expect(screen.queryByRole('dialog', { name: /Карточка Задача один/ })).toBeNull()
  expect(cardByName(columnByName('Сделать'), 'Задача два')).not.toBeNull()
  expect(columnByName('Готово')).not.toBeNull()
  for (const entry of allBoardElements()) {
    expect(entry.classList.contains('is-leaving')).toBe(false)
  }
})

test('CR4-G26: отказ DELETE после «Подтвердить» — вспышка снята в том же тике, карточка на доске, плита открыта с вопросом', async () => {
  await mountBoard()

  const rejection = 'Не удалось удалить карточку'
  const deleteGate = deferred<Response>()
  vi.mocked(apiSend).mockImplementation(async (method: string, path: string) => {
    if (method === 'DELETE' && path === '/api/cards/c-1') return deleteGate.promise
    throw new Error(`неожиданный ${method} ${path}`)
  })

  const user = userEvent.setup()
  const sheet = await openCardSheet('Задача один')
  await user.click(within(sheet).getByRole('button', { name: 'Удалить' }))
  await user.click(within(sheet).getByRole('button', { name: 'Подтвердить' }))

  expect(cardByName(columnByName('Сделать'), 'Задача один').classList.contains('is-leaving')).toBe(true)

  await act(async () => {
    deleteGate.reject(new Error(rejection))
  })

  // В том же тике после отказа: пометка снята, карточка на доске (FR-009).
  expect(cardByName(columnByName('Сделать'), 'Задача один')).not.toBeNull()
  expect(cardByName(columnByName('Сделать'), 'Задача один').classList.contains('is-leaving')).toBe(false)

  // Плита открыта, вопрос «Удалить карточку?» не снят, виден отказ.
  const sheetAfter = screen.getByRole('dialog', { name: /Карточка Задача один/ })
  expect(within(sheetAfter).getByText('Удалить карточку?')).not.toBeNull()
  expect(await within(sheetAfter).findByText(rejection)).not.toBeNull()
})

test('T006: отказ удаления колонки — во время запроса колонка с пометкой ухода, после отказа пометка снята, колонка на месте, показан баннер отказа', async () => {
  await mountBoard()

  const rejection = 'Колонку нельзя удалить: в ней есть карточки'
  const deleteGate = deferred<Response>()
  vi.mocked(apiSend).mockImplementation(async (method: string, path: string) => {
    if (method === 'DELETE' && path === `/api/columns/${COL_OLD}`) return deleteGate.promise
    throw new Error(`неожиданный ${method} ${path}`)
  })

  await clickDeleteColumn('Сделать')

  // Пока удаление в полёте, колонка ещё на доске с пометкой ухода.
  await waitFor(() => expect(columnByName('Сделать').classList.contains('is-leaving')).toBe(true), {
    timeout: FLASH_SETTLE_TIMEOUT_MS,
  })

  await act(async () => {
    deleteGate.reject(new Error(rejection))
  })

  // В том же тике после отказа: пометка ухода уже снята, колонка на месте.
  expect(columnByName('Сделать').classList.contains('is-leaving')).toBe(false)
  expect(columnByName('Сделать')).not.toBeNull()

  await waitFor(() => expect(document.querySelector('.banner-error')?.textContent).toBe(rejection))
  expect(columnByName('Сделать').classList.contains('is-leaving')).toBe(false)
  expect(cardByName(columnByName('Сделать'), 'Задача один')).not.toBeNull()
  expect(cardByName(columnByName('Сделать'), 'Задача два')).not.toBeNull()
  expect(columnByName('Готово')).not.toBeNull()
  for (const entry of allBoardElements()) {
    expect(entry.classList.contains('is-leaving')).toBe(false)
  }
})

test('T006: двойное удаление — отказ второго удаления не теряет снимок первого: колонка A исчезает по своему снимку, B остаётся', async () => {
  await mountBoard()

  const deleteAGate = deferred<Response>()
  vi.mocked(apiSend).mockImplementation(async (method: string, path: string) => {
    if (method === 'DELETE' && path === `/api/columns/${COL_OLD}`) return deleteAGate.promise
    if (method === 'DELETE' && path === `/api/columns/${COL_OTHER}`) {
      throw new Error('Колонку нельзя удалить: отказ второго удаления')
    }
    throw new Error(`неожиданный ${method} ${path}`)
  })
  const snapshotGate = deferred<Board>()
  holdNextBoardGet(snapshotGate.promise)

  // Удаляем A: DELETE отвечает, GET отвечает снимком без A (ревизия 2), удержание A идёт.
  await clickDeleteColumn('Сделать')
  await act(async () => {
    deleteAGate.resolve(new Response(null, { status: 204 }))
    snapshotGate.resolve(boardWithout('Сделать', 2))
  })
  const firstAnsweredAt = performance.now()

  // Не дожидаясь конца удержания A, удаляем B — и B получает отказ.
  await clickDeleteColumn('Готово')
  await waitFor(() => expect(document.querySelector('.banner-error')?.textContent).toBe('Колонку нельзя удалить: отказ второго удаления'), {
    timeout: FLASH_SETTLE_TIMEOUT_MS,
  })

  // Ожидание: снимок первого удаления применён — A нет не позже FLASH_MS после её ответа.
  await waitFor(() => expect(screen.queryByRole('heading', { name: 'Сделать' })).toBeNull(), {
    timeout: FLASH_SETTLE_TIMEOUT_MS,
  })
  expect(performance.now() - firstAnsweredAt).toBeLessThanOrEqual(FLASH_MS * 3)
  // B остался на доске и без пометки ухода.
  expect(screen.queryByRole('heading', { name: 'Готово' })).not.toBeNull()
  expect(columnByName('Готово').classList.contains('is-leaving')).toBe(false)
  for (const entry of allBoardElements()) {
    expect(entry.classList.contains('is-leaving')).toBe(false)
  }
})

test('T006: двойное удаление той же колонки — повторный клик по A с отказом не мешает первому снимку: A исчезает', async () => {
  await mountBoard()

  let deleteCalls = 0
  const deleteAGate = deferred<Response>()
  vi.mocked(apiSend).mockImplementation(async (method: string, path: string) => {
    if (method === 'DELETE' && path === `/api/columns/${COL_OLD}`) {
      deleteCalls += 1
      if (deleteCalls === 1) return deleteAGate.promise
      throw new Error('Колонка уже удалена (404)')
    }
    throw new Error(`неожиданный ${method} ${path}`)
  })
  const snapshotGate = deferred<Board>()
  holdNextBoardGet(snapshotGate.promise)

  // Первое удаление: DELETE отвечает, снимок без A (ревизия 2) пришёл, удержание идёт.
  await clickDeleteColumn('Сделать')
  await act(async () => {
    deleteAGate.resolve(new Response(null, { status: 204 }))
    snapshotGate.resolve(boardWithout('Сделать', 2))
  })
  const firstAnsweredAt = performance.now()
  // A ещё на экране — по удержанию, значит по ней можно кликнуть ещё раз.
  expect(columnByName('Сделать').classList.contains('is-leaving')).toBe(true)

  // Повторный клик по самой A: DELETE отвечает отказом 404.
  await clickDeleteColumn('Сделать')
  await waitFor(() => expect(document.querySelector('.banner-error')?.textContent).toBe('Колонка уже удалена (404)'), {
    timeout: FLASH_SETTLE_TIMEOUT_MS,
  })

  // A всё равно исчезает по первому снимку, не позже FLASH_MS*3 после её ответа.
  await waitFor(() => expect(screen.queryByRole('heading', { name: 'Сделать' })).toBeNull(), {
    timeout: FLASH_SETTLE_TIMEOUT_MS,
  })
  expect(performance.now() - firstAnsweredAt).toBeLessThanOrEqual(FLASH_MS * 3)
  expect(screen.queryByRole('heading', { name: 'Готово' })).not.toBeNull()
  for (const entry of allBoardElements()) {
    expect(entry.classList.contains('is-leaving')).toBe(false)
  }
})

test('T006: пока ответа на DELETE нет дольше FLASH_MS — колонка остаётся на экране с пометкой ухода', async () => {
  await mountBoard()

  const deleteGate = deferred<Response>()
  vi.mocked(apiSend).mockImplementation(async (method: string, path: string) => {
    if (method === 'DELETE' && path === `/api/columns/${COL_OLD}`) return deleteGate.promise
    throw new Error(`неожиданный ${method} ${path}`)
  })

  await clickDeleteColumn('Сделать')

  // Запрос ушёл сразу, до любых таймеров.
  expect(apiSend).toHaveBeenCalledWith('DELETE', `/api/columns/${COL_OLD}`)
  expect(columnByName('Сделать').classList.contains('is-leaving')).toBe(true)

  // Здесь ожидание — само содержание проверки: пока ответа нет, элемент обязан
  // остаться даже дольше FLASH_MS. Поведение зависит от реального времени,
  // поэтому ждать через waitFor нечего.
  await new Promise((resolve) => setTimeout(resolve, FLASH_MS * 2))

  expect(screen.queryByRole('heading', { name: 'Сделать' })).not.toBeNull()
  expect(columnByName('Сделать').classList.contains('is-leaving')).toBe(true)
})

test('T006: во время удержания удаления пришёл живой снимок с более новой ревизией — после таймера на экране живой вид, а не снимок ответа удаления', async () => {
  await mountBoard()

  vi.mocked(apiSend).mockImplementation(async (method: string, path: string) => {
    if (method === 'DELETE' && path === `/api/columns/${COL_OLD}`) return new Response(null, { status: 204 })
    throw new Error(`неожиданный ${method} ${path}`)
  })
  const snapshotGate = deferred<Board>()
  holdNextBoardGet(snapshotGate.promise)

  await clickDeleteColumn('Сделать')

  // Второй человек успел переименовать колонку: его ревизия 4.
  const liveSnapshot = structuredClone(model)
  liveSnapshot.revision = 4
  const liveColumn = liveSnapshot.columns.find((column) => column.id === COL_OLD)
  if (liveColumn === undefined) throw new Error('колонка не найдена в живом снимке')
  liveColumn.name = 'Переименована'
  await act(async () => {
    liveHandlers().onSnapshot(liveSnapshot)
  })

  // Снимок ответа удаления старее (ревизия 3) — его показывать нельзя.
  snapshotGate.resolve(boardWithout('Сделать', 3))

  await waitFor(
    () => {
      expect(screen.queryByRole('heading', { name: 'Сделать' })).toBeNull()
      expect(screen.queryByRole('heading', { name: 'Переименована' })).not.toBeNull()
    },
    { timeout: FLASH_SETTLE_TIMEOUT_MS },
  )
  expect(screen.queryByRole('heading', { name: 'Готово' })).not.toBeNull()
  expect(cardByName(columnByName('Переименована'), 'Задача один')).not.toBeNull()
})

test('T006: живой снимок во время удержания после ответа удаления — новый вид на экране сразу, устаревший ответ удаления его не затирает', async () => {
  await mountBoard()

  vi.mocked(apiSend).mockImplementation(async (method: string, path: string) => {
    if (method === 'DELETE' && path === `/api/columns/${COL_OLD}`) return new Response(null, { status: 204 })
    throw new Error(`неожиданный ${method} ${path}`)
  })
  const snapshotGate = deferred<Board>()
  holdNextBoardGet(snapshotGate.promise)

  // DELETE уже ответил (204), удержание идёт: GET ещё не вернулся, A с пометкой ухода.
  await clickDeleteColumn('Сделать')
  expect(columnByName('Сделать').classList.contains('is-leaving')).toBe(true)

  // Пока удержание идёт, второй участник присылает живой снимок: ревизия 5,
  // A уже исчезла у него, колонка «Готово» переименована.
  const liveSnapshot = boardWithout('Сделать', 5)
  const liveColumn = liveSnapshot.columns.find((column) => column.id === COL_OTHER)
  if (liveColumn === undefined) throw new Error('колонка не найдена в живом снимке')
  liveColumn.name = 'Переименована'
  await act(async () => {
    liveHandlers().onSnapshot(liveSnapshot)
  })

  // Живой вид встаёт на экран СРАЗУ, синхронно после снимка, не дожидаясь конца
  // вспышки (FR-010). Мутант, который откладывает остальную часть живого снимка до
  // конца вспышки, краснеет на первой проверке.
  expect(screen.queryByRole('heading', { name: 'Переименована' })).not.toBeNull()
  // Уходящая колонка в том же ходу ещё на экране с пометкой ухода: удержание её не
  // отпускает до конца вспышки. Мутант, который убирает её вместе со снимком,
  // краснеет на этих двух проверках.
  expect(screen.queryByRole('heading', { name: 'Сделать' })).not.toBeNull()
  expect(columnByName('Сделать').classList.contains('is-leaving')).toBe(true)

  // Затем GET отвечает устаревшим снимком (ревизия 3): его показывать нельзя.
  const staleAnswer = boardWithout('Сделать', 3)
  const staleColumn = staleAnswer.columns.find((column) => column.id === COL_OTHER)
  if (staleColumn === undefined) throw new Error('колонка не найдена в устаревшем ответе')
  staleColumn.name = 'Готово'
  snapshotGate.resolve(staleAnswer)

  // После истечения FLASH_MS на экране живой вид, переименование не затёрто.
  await waitFor(
    () => {
      for (const entry of allBoardElements()) {
        expect(entry.classList.contains('is-leaving')).toBe(false)
      }
    },
    { timeout: FLASH_SETTLE_TIMEOUT_MS },
  )
  expect(screen.queryByRole('heading', { name: 'Переименована' })).not.toBeNull()
  expect(screen.queryByRole('heading', { name: 'Готово' })).toBeNull()
  expect(screen.queryByRole('heading', { name: 'Сделать' })).toBeNull()
  expect(cardByName(columnByName('Переименована'), 'Задача три')).not.toBeNull()
})

test('T006: при prefers-reduced-motion колонки нет сразу после ответа удаления, без пометки ухода и без ожидания FLASH_MS', async () => {
  const restoreMatchMedia = installMatchMedia(true)
  try {
    await mountBoard()

    const deleteGate = deferred<Response>()
    vi.mocked(apiSend).mockImplementation(async (method: string, path: string) => {
      if (method === 'DELETE' && path === `/api/columns/${COL_OLD}`) return deleteGate.promise
      throw new Error(`неожиданный ${method} ${path}`)
    })
    holdNextBoardGet(Promise.resolve(boardWithout('Сделать', 2)))

    await clickDeleteColumn('Сделать')

    // Ответ удаления приходит здесь; снимок после него применяется немедленно.
    await act(async () => {
      deleteGate.resolve(new Response(null, { status: 204 }))
    })

    // СРАЗУ после ответа, синхронно: колонки нет и ни у кого нет пометки ухода.
    // Код, который спросил режим, но проигнорировал ответ и включил удержание,
    // краснеет здесь: колонка ещё на экране с is-leaving.
    expect(screen.queryByRole('heading', { name: 'Сделать' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Готово' })).not.toBeNull()
    for (const entry of allBoardElements()) {
      expect(entry.classList.contains('is-leaving')).toBe(false)
    }
  } finally {
    restoreMatchMedia()
  }
})

test('CR3-G21: при prefers-reduced-motion между кликом и ответом ни у кого нет пометки ухода, после ответа колонка исчезает синхронно', async () => {
  const restoreMatchMedia = installMatchMedia(true)
  try {
    await mountBoard()

    const deleteGate = deferred<Response>()
    vi.mocked(apiSend).mockImplementation(async (method: string, path: string) => {
      if (method === 'DELETE' && path === `/api/columns/${COL_OLD}`) return deleteGate.promise
      throw new Error(`неожиданный ${method} ${path}`)
    })
    holdNextBoardGet(Promise.resolve(boardWithout('Сделать', 2)))

    await clickDeleteColumn('Сделать')

    // СРАЗУ после клика, пока DELETE в полёте: пометки ухода нет ни у кого —
    // при уменьшенном движении вспышки удаления не должно быть вовсе (FR-011).
    expect(apiSend).toHaveBeenCalledWith('DELETE', `/api/columns/${COL_OLD}`)
    for (const entry of allBoardElements()) {
      expect(entry.classList.contains('is-leaving')).toBe(false)
    }
    expect(screen.queryByRole('heading', { name: 'Сделать' })).not.toBeNull()

    // Ответ DELETE и перечитывание приходят здесь.
    await act(async () => {
      deleteGate.resolve(new Response(null, { status: 204 }))
    })

    // Синхронно после ответа: колонки нет и пометки ухода нет ни у кого.
    expect(screen.queryByRole('heading', { name: 'Сделать' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Готово' })).not.toBeNull()
    for (const entry of allBoardElements()) {
      expect(entry.classList.contains('is-leaving')).toBe(false)
    }
  } finally {
    restoreMatchMedia()
  }
})
