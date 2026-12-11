import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BoardView from './Board'
import type { Board } from './api'

// Живой канал не нужен: тест без сети и сокетов.
vi.mock('./live', () => ({ connectLive: () => ({ close: () => {} }) }))

const BOARD_ID = 'board-1'
const FIRST_COLUMN_ID = 'col-1'
const OLD_NAME = 'Сделать'
const NEW_NAME = 'Бэклог'
const OTHER_NAME = 'В работе'
const CARD_TITLE = 'Задача'
const RENAME_LABEL = 'Название колонки'
const TOO_LONG_MESSAGE = 'Название колонки должно быть от 1 до 80 символов'

type FetchCall = { path: string; init?: RequestInit }

let calls: FetchCall[] = []

function makeBoard(): Board {
  return {
    id: BOARD_ID,
    name: 'Доска',
    revision: 7,
    authorId: 'author-1',
    columns: [
      {
        id: FIRST_COLUMN_ID,
        name: OLD_NAME,
        position: 0,
        cards: [
          { id: 'card-1', title: CARD_TITLE, description: '', position: 0, assigneeId: null, labelIds: [] },
        ],
      },
      { id: 'col-2', name: OTHER_NAME, position: 1, cards: [] },
    ],
  }
}

function boardWithFirstColumnNamed(name: string): Board {
  const next = makeBoard()
  next.columns[0] = { ...next.columns[0], name }
  next.revision = 8
  return next
}

function jsonOf(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function stubFetch(): void {
  calls = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      calls.push({ path: String(input), init })
      if (init?.method === 'PATCH') {
        const requested = JSON.parse(String(init.body)) as { name: string }
        if (requested.name.length > 80) {
          return jsonOf(400, { message: TOO_LONG_MESSAGE })
        }
        return jsonOf(200, boardWithFirstColumnNamed(requested.name))
      }
      if (String(input).includes('/api/labels')) return jsonOf(200, [])
      return jsonOf(200, makeBoard())
    }),
  )
}

function patches(): FetchCall[] {
  return calls.filter((call) => call.init?.method === 'PATCH')
}

async function renderBoard(): Promise<void> {
  render(<BoardView boardId={BOARD_ID} onClose={() => {}} />)
  await screen.findByRole('heading', { name: OLD_NAME })
}

function firstColumn(name: string = OLD_NAME): HTMLElement {
  const heading = screen.getByRole('heading', { name })
  const column = heading.closest('article')
  if (column === null) throw new Error('Колонка не найдена')
  return column
}

async function openRename(columnName: string = OLD_NAME): Promise<HTMLInputElement> {
  const user = userEvent.setup()
  await user.click(within(firstColumn(columnName)).getByRole('button', { name: 'Переименовать' }))
  return await screen.findByRole<HTMLInputElement>('textbox', { name: RENAME_LABEL })
}

async function commitRename(columnName: string, newName: string): Promise<void> {
  const input = await openRename(columnName)
  const user = userEvent.setup()
  await user.clear(input)
  await user.type(input, newName)
  await user.tab()
  await screen.findByRole('heading', { name: newName })
}

async function expectRenameClosed(): Promise<void> {
  await waitFor(() =>
    expect(screen.queryByRole('textbox', { name: RENAME_LABEL })).toBeNull(),
  )
}

beforeEach(() => {
  stubFetch()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Переименование колонки', () => {
  it('уход из поля один раз отправляет PATCH и показывает новое имя', async () => {
    await renderBoard()
    const input = await openRename()
    const user = userEvent.setup()
    await user.clear(input)
    await user.type(input, NEW_NAME)
    await user.tab()

    await screen.findByRole('heading', { name: NEW_NAME })
    expect(patches()).toHaveLength(1)
    expect(patches()[0].path).toBe(`/api/columns/${FIRST_COLUMN_ID}`)
    expect(JSON.parse(String(patches()[0].init?.body))).toEqual({ name: NEW_NAME })
  })

  it('подтверждение ввода один раз отправляет PATCH и показывает новое имя', async () => {
    await renderBoard()
    const input = await openRename()
    const user = userEvent.setup()
    await user.clear(input)
    await user.type(input, NEW_NAME)
    await user.keyboard('{Enter}')

    await screen.findByRole('heading', { name: NEW_NAME })
    expect(patches()).toHaveLength(1)
    expect(patches()[0].path).toBe(`/api/columns/${FIRST_COLUMN_ID}`)
    expect(JSON.parse(String(patches()[0].init?.body))).toEqual({ name: NEW_NAME })
  })

  it('повторное «Переименовать» показывает имя, которое стоит на колонке', async () => {
    await renderBoard()
    await commitRename(OLD_NAME, NEW_NAME)

    const input = await openRename(NEW_NAME)
    expect(input.value).toBe(NEW_NAME)
  })

  it('Escape отменяет ввод: PATCH нет, заголовок и поле остаются с прежним именем', async () => {
    await renderBoard()
    const input = await openRename()
    const user = userEvent.setup()
    await user.clear(input)
    await user.type(input, 'Черновик')
    await user.keyboard('{Escape}')
    await expectRenameClosed()

    expect(patches()).toHaveLength(0)
    expect(screen.getByRole('heading', { name: OLD_NAME })).not.toBeNull()
    const reopened = await openRename()
    expect(reopened.value).toBe(OLD_NAME)
  })

  it('пустое имя при уходе из поля PATCH не отправляет', async () => {
    await renderBoard()
    const input = await openRename()
    const user = userEvent.setup()
    await user.clear(input)
    await user.tab()
    await expectRenameClosed()

    expect(patches()).toHaveLength(0)
    expect(screen.getByRole('heading', { name: OLD_NAME })).not.toBeNull()
    const reopened = await openRename()
    expect(reopened.value).toBe(OLD_NAME)
  })

  it('имя из одних пробел при подтверждении ввода PATCH не отправляет', async () => {
    await renderBoard()
    const input = await openRename()
    const user = userEvent.setup()
    await user.clear(input)
    await user.type(input, '   ')
    await user.keyboard('{Enter}')
    await expectRenameClosed()

    expect(patches()).toHaveLength(0)
    expect(screen.getByRole('heading', { name: OLD_NAME })).not.toBeNull()
    const reopened = await openRename()
    expect(reopened.value).toBe(OLD_NAME)
  })

  it('имя, совпадающее с текущим после обрезки, PATCH не отправляет', async () => {
    await renderBoard()
    const input = await openRename()
    const user = userEvent.setup()
    await user.clear(input)
    await user.type(input, `  ${OLD_NAME}  `)
    await user.tab()
    await expectRenameClosed()

    expect(patches()).toHaveLength(0)
    expect(screen.getByRole('heading', { name: OLD_NAME })).not.toBeNull()
  })

  it('имя длиннее 80 символов не сохраняется: виден отказ, заголовок прежний', async () => {
    await renderBoard()
    const input = await openRename()
    const user = userEvent.setup()
    await user.clear(input)
    await user.type(input, 'д'.repeat(81))
    await user.tab()

    const refusals = await screen.findAllByRole('status')
    expect(refusals.some((el) => el.textContent === TOO_LONG_MESSAGE)).toBe(true)
    expect(patches()).toHaveLength(1)
    expect(screen.getByRole('heading', { name: OLD_NAME })).not.toBeNull()
    await expectRenameClosed()
    const reopened = await openRename()
    expect(reopened.value).toBe(OLD_NAME)
  })

  it('недописанный текст не становится заголовком, а после сохранения меняется только эта колонка', async () => {
    await renderBoard()
    const input = await openRename()
    const user = userEvent.setup()
    await user.clear(input)
    await user.type(input, 'Полузакончен')

    expect(patches()).toHaveLength(0)
    expect(screen.queryByRole('heading', { name: 'Полузакончен' })).toBeNull()
    expect(screen.getByRole('heading', { name: OTHER_NAME })).not.toBeNull()

    await user.tab()
    await screen.findByRole('heading', { name: 'Полузакончен' })
    expect(screen.getByRole('heading', { name: OTHER_NAME })).not.toBeNull()
    expect(screen.getByText(CARD_TITLE)).not.toBeNull()
  })
})
