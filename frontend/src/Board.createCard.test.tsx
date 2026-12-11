// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import Board from './Board'
import { apiGet, apiSendJson, type Card, type Column } from './api'
import type { LiveHandlers } from './live'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('./api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api')>()
  return { ...actual, apiGet: vi.fn(), apiSend: vi.fn(), apiSendJson: vi.fn() }
})

const connectLiveMock = vi.hoisted(() =>
  vi.fn((_boardId: string, _handlers: LiveHandlers) => ({ close: vi.fn() })),
)

vi.mock('./live', () => ({ connectLive: connectLiveMock }))

const BOARD_ID = 'board-1'
const COL_TODO = 'col-todo'
const COL_DONE = 'col-done'

function card(id: string, title: string, position: number): Card {
  return { id, title, description: '', position, assigneeId: null, labelIds: [] }
}

type BoardModel = { id: string; name: string; revision: number; authorId: string; columns: Column[] }

function initialModel(): BoardModel {
  return {
    id: BOARD_ID,
    name: 'Проект Альфа',
    revision: 1,
    authorId: 'author-1',
    columns: [
      { id: COL_TODO, name: 'Сделать', position: 0, cards: [card('c-1', 'Задача один', 0), card('c-2', 'Задача два', 1)] },
      { id: COL_DONE, name: 'Готово', position: 1, cards: [card('c-3', 'Задача три', 0)] },
    ],
  }
}

let model: BoardModel
let container: HTMLElement
let root: Root | null = null

beforeEach(() => {
  vi.clearAllMocks()
  model = initialModel()

  vi.mocked(apiGet).mockImplementation(async (path: string) => {
    if (path === '/api/labels') return []
    if (path === `/api/boards/${BOARD_ID}`) return structuredClone(model)
    throw new Error(`неожиданный GET ${path}`)
  })

  let cardSeq = 0
  vi.mocked(apiSendJson).mockImplementation(async (_method: string, path: string, body: unknown) => {
    const title = titleFromBody(body)
    const columnId = /^\/api\/columns\/([^/]+)\/cards$/.exec(path)?.[1]
    if (title === null || columnId === undefined) throw new Error(`неожиданный POST ${path}`)
    const column = model.columns.find((entry) => entry.id === columnId)
    if (column === undefined) throw new Error(`неизвестная колонка ${columnId}`)
    cardSeq += 1
    const created = card(`new-${cardSeq}`, title, column.cards.length)
    model.revision += 1
    column.cards = [...column.cards, created]
    return created
  })

  container = document.createElement('div')
  document.body.appendChild(container)
})

afterEach(() => {
  if (root !== null) {
    try {
      act(() => root?.unmount())
    } catch {
      // дерево могло уже размонтироваться после падения рендера
    }
  }
  root = null
  container.remove()
})

function titleFromBody(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null
  const title = (body as { title?: unknown }).title
  return typeof title === 'string' ? title : null
}

async function mountBoard(): Promise<void> {
  await act(async () => {
    root = createRoot(container)
    root.render(<Board boardId={BOARD_ID} onClose={() => {}} />)
  })
}

function columnByName(name: string): HTMLElement {
  const column = [...document.querySelectorAll<HTMLElement>('article.column')].find(
    (entry) => entry.querySelector('.column-title')?.textContent === name,
  )
  if (column === undefined) throw new Error(`колонка не найдена: ${name}`)
  return column
}

function cardTitles(column: HTMLElement): string[] {
  return [...column.querySelectorAll('.card-title')].map((entry) => entry.textContent ?? '')
}

function cardFormOf(column: HTMLElement): HTMLFormElement {
  const input = column.querySelector<HTMLInputElement>('input[aria-label^="Новая карточка в колонке"]')
  if (input === null) throw new Error('форма новой карточки не найдена')
  const form = input.closest('form')
  if (form === null) throw new Error('форма новой карточки не найдена')
  return form
}

async function typeCardTitle(columnName: string, title: string): Promise<void> {
  const input = columnByName(columnName).querySelector<HTMLInputElement>('input[aria-label^="Новая карточка в колонке"]')
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  if (input === null || setter === undefined) throw new Error('поле ввода не найдено')
  await act(async () => {
    setter.call(input, title)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function submitCardForm(columnName: string): Promise<void> {
  await act(async () => {
    cardFormOf(columnByName(columnName)).requestSubmit()
  })
}

async function addCardIn(columnName: string, title: string): Promise<void> {
  await typeCardTitle(columnName, title)
  await submitCardForm(columnName)
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 6; i += 1) await Promise.resolve()
  })
}

function newCardInput(columnName: string): HTMLInputElement {
  const input = columnByName(columnName).querySelector<HTMLInputElement>('input[aria-label^="Новая карточка в колонке"]')
  if (input === null) throw new Error('поле ввода не найдено')
  return input
}

test('доска остаётся на экране после успешного добавления карточки', async () => {
  await mountBoard()
  const boardGetsBefore = vi.mocked(apiGet).mock.calls.filter(([path]) => path === `/api/boards/${BOARD_ID}`).length

  expect(document.querySelector('.board-head .section-title')?.textContent).toBe('Проект Альфа')
  expect(cardTitles(columnByName('Сделать'))).toEqual(['Задача один', 'Задача два'])
  expect(cardTitles(columnByName('Готово'))).toEqual(['Задача три'])

  await addCardIn('Сделать', 'Новая задача')

  expect(vi.mocked(apiGet).mock.calls.filter(([path]) => path === `/api/boards/${BOARD_ID}`).length).toBe(
    boardGetsBefore + 1,
  )
  expect(document.querySelector('.board-head .section-title')?.textContent).toBe('Проект Альфа')
  expect(cardTitles(columnByName('Сделать'))).toEqual(['Задача один', 'Задача два', 'Новая задача'])
  expect(cardTitles(columnByName('Готово'))).toEqual(['Задача три'])

  const input = columnByName('Сделать').querySelector<HTMLInputElement>('input[aria-label^="Новая карточка в колонке"]')
  expect(input?.value).toBe('')
})

test('после двух добавлений подряд доска и обе новые карточки на экране', async () => {
  await mountBoard()

  await addCardIn('Сделать', 'Первая новая')
  await addCardIn('Готово', 'Вторая новая')

  expect(document.querySelector('.board-head .section-title')?.textContent).toBe('Проект Альфа')
  expect(cardTitles(columnByName('Сделать'))).toEqual(['Задача один', 'Задача два', 'Первая новая'])
  expect(cardTitles(columnByName('Готово'))).toEqual(['Задача три', 'Вторая новая'])
})

test('отказ 400: доска и прежние карточки остаются, показан текст отказа', async () => {
  const rejection = 'Название карточки должно быть от 1 до 200 символов'
  vi.mocked(apiSendJson).mockImplementation(async () => {
    throw new Error(rejection)
  })
  await mountBoard()

  await addCardIn('Сделать', 'x'.repeat(201))

  expect(document.querySelector('.board-head .section-title')?.textContent).toBe('Проект Альфа')
  expect(cardTitles(columnByName('Сделать'))).toEqual(['Задача один', 'Задача два'])
  expect(cardTitles(columnByName('Готово'))).toEqual(['Задача три'])
  expect(document.querySelector('.banner-error')?.textContent).toBe(rejection)
})

test('сбой сохранения: доска с прежними карточками и текст ошибки, без повторного GET', async () => {
  await mountBoard()
  const boardGetsAtMount = vi.mocked(apiGet).mock.calls.filter(([path]) => path === `/api/boards/${BOARD_ID}`).length

  vi.mocked(apiSendJson).mockImplementation(async () => {
    throw new TypeError('Failed to fetch')
  })
  await addCardIn('Сделать', 'Новая задача')

  expect(document.querySelector('.board-head .section-title')?.textContent).toBe('Проект Альфа')
  expect(cardTitles(columnByName('Сделать'))).toEqual(['Задача один', 'Задача два'])
  expect(cardTitles(columnByName('Готово'))).toEqual(['Задача три'])
  expect(document.querySelector('.banner-error')?.textContent).toBe('Failed to fetch')
  expect(vi.mocked(apiGet).mock.calls.filter(([path]) => path === `/api/boards/${BOARD_ID}`).length).toBe(boardGetsAtMount)
})

function liveHandlers(): LiveHandlers {
  const handlers = connectLiveMock.mock.calls.at(-1)?.[1]
  if (handlers === undefined) throw new Error('connectLive не был вызван')
  return handlers
}

test('снимок живого канала приносит второму человеку новую карточку', async () => {
  await mountBoard()
  const snapshot = structuredClone(model)
  const column = snapshot.columns.find((entry) => entry.id === COL_TODO)
  if (column === undefined) throw new Error('колонка не найдена')
  column.cards = [...column.cards, card('live-1', 'Карточка второго', column.cards.length)]
  snapshot.revision = 2

  await act(async () => {
    liveHandlers().onSnapshot(snapshot)
  })

  expect(document.querySelector('.board-head .section-title')?.textContent).toBe('Проект Альфа')
  expect(cardTitles(columnByName('Сделать'))).toEqual(['Задача один', 'Задача два', 'Карточка второго'])
  expect(cardTitles(columnByName('Готово'))).toEqual(['Задача три'])
  expect(document.querySelector('.banner-error')).toBeNull()
})

test('отказ создания у первого человека не меняет доску второго', async () => {
  const rejection = 'Название карточки должно быть от 1 до 200 символов'
  vi.mocked(apiSendJson).mockImplementation(async () => {
    throw new Error(rejection)
  })
  await mountBoard()
  const boardGetsBefore = vi.mocked(apiGet).mock.calls.filter(([path]) => path === `/api/boards/${BOARD_ID}`).length

  await addCardIn('Сделать', 'x'.repeat(201))

  expect(document.querySelector('.board-head .section-title')?.textContent).toBe('Проект Альфа')
  expect(cardTitles(columnByName('Сделать'))).toEqual(['Задача один', 'Задача два'])
  expect(cardTitles(columnByName('Готово'))).toEqual(['Задача три'])
  expect(document.querySelector('.board-head .board-revision')?.textContent).toBe('ревизия 1')
  expect(document.querySelector('.banner-error')?.textContent).toBe(rejection)
  expect(vi.mocked(apiGet).mock.calls.filter(([path]) => path === `/api/boards/${BOARD_ID}`).length).toBe(
    boardGetsBefore,
  )
})

test('повторный сабмит во время запроса не шлёт второй POST', async () => {
  const gate = deferred<Card>()
  const postTitles: string[] = []
  vi.mocked(apiSendJson).mockImplementation(async (_method: string, _path: string, body: unknown) => {
    postTitles.push(titleFromBody(body) ?? '')
    return gate.promise
  })
  await mountBoard()

  await typeCardTitle('Сделать', 'Двойная')
  await submitCardForm('Сделать')
  const submitButton = cardFormOf(columnByName('Сделать')).querySelector<HTMLButtonElement>('button[type="submit"]')
  expect(submitButton?.disabled).toBe(true)
  await submitCardForm('Сделать')

  expect(postTitles).toEqual(['Двойная'])

  model.revision = 2
  model.columns[0].cards = [...model.columns[0].cards, card('new-1', 'Двойная', 2)]
  gate.resolve(card('new-1', 'Двойная', 2))
  await flush()

  expect(cardTitles(columnByName('Сделать'))).toEqual(['Задача один', 'Задача два', 'Двойная'])
  expect(postTitles).toEqual(['Двойная'])
})

test('сбой сети при создании: введённый заголовок остаётся в поле', async () => {
  await mountBoard()
  const boardGetsBefore = vi.mocked(apiGet).mock.calls.filter(([path]) => path === `/api/boards/${BOARD_ID}`).length

  vi.mocked(apiSendJson).mockImplementation(async () => {
    throw new TypeError('Failed to fetch')
  })
  await addCardIn('Сделать', 'Новая задача')

  expect(newCardInput('Сделать').value).toBe('Новая задача')
  expect(document.querySelector('.banner-error')?.textContent).toBe('Failed to fetch')
  expect(cardTitles(columnByName('Сделать'))).toEqual(['Задача один', 'Задача два'])
  expect(vi.mocked(apiGet).mock.calls.filter(([path]) => path === `/api/boards/${BOARD_ID}`).length).toBe(
    boardGetsBefore,
  )
})

test('POST успешен, GET снятия доски упал: поле очищено, доска прежняя, баннер показан', async () => {
  await mountBoard()

  vi.mocked(apiSendJson).mockImplementation(async () => card('new-1', 'Новая задача', 2))
  vi.mocked(apiGet).mockImplementation(async (path: string) => {
    if (path === '/api/labels') return []
    if (path === `/api/boards/${BOARD_ID}`) throw new Error('Сервер недоступен')
    throw new Error(`неожиданный GET ${path}`)
  })
  await addCardIn('Сделать', 'Новая задача')

  expect(newCardInput('Сделать').value).toBe('')
  expect(document.querySelector('.banner-error')?.textContent).toBe('Сервер недоступен')
  expect(cardTitles(columnByName('Сделать'))).toEqual(['Задача один', 'Задача два'])
  expect(cardTitles(columnByName('Готово'))).toEqual(['Задача три'])
})

test('замена текста во время запроса сохраняет новый ввод в поле', async () => {
  const gate = deferred<Card>()
  vi.mocked(apiSendJson).mockImplementation(async () => gate.promise)
  await mountBoard()

  await typeCardTitle('Сделать', 'Первая')
  await submitCardForm('Сделать')
  await typeCardTitle('Сделать', 'Вторая')

  gate.resolve(card('new-1', 'Первая', 2))
  model.revision = 2
  model.columns[0].cards = [...model.columns[0].cards, card('new-1', 'Первая', 2)]
  await flush()

  expect(newCardInput('Сделать').value).toBe('Вторая')
  expect(cardTitles(columnByName('Сделать'))).toEqual(['Задача один', 'Задача два', 'Первая'])
})
