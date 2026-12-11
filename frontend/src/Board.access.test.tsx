import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BoardView from './Board'
import { ALFA_ID, BETA_ID, type Board, type SystemUser } from './api'

// Живой канал не нужен: тест без сети и сокетов.
vi.mock('./live', () => ({ connectLive: () => ({ close: () => {} }) }))

const BOARD_ID = 'board-1'
const GAMMA_ID = '00000000-0000-0000-0000-000000000003'
type FetchCall = { path: string; init?: RequestInit }

let calls: FetchCall[] = []

function makeBoard(authorId: string): Board {
  return {
    id: BOARD_ID,
    name: 'Доска',
    revision: 7,
    authorId,
    columns: [
      {
        id: 'col-1',
        name: 'Сделать',
        position: 0,
        cards: [
          { id: 'card-1', title: 'Задача', description: '', position: 0, assigneeId: null, labelIds: [] },
        ],
      },
    ],
  }
}

function jsonOf(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

/** meId — кто смотрит доску, invitees — кого уже пригласили. */
function stubFetch(meId: string, invitees: SystemUser[]): void {
  calls = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      calls.push({ path: String(input), init })
      const path = String(input)
      if (path === '/api/me') return jsonOf(200, { id: meId, login: 'alfa', displayName: 'Альфа' })
      if (path === '/api/users') return jsonOf(200, [ALFA_ID, BETA_ID, GAMMA_ID].map((id) => ({ id, displayName: id === GAMMA_ID ? 'Гамма' : id === ALFA_ID ? 'Альфа' : 'Бета' })))
      if (path === `/api/boards/${BOARD_ID}/access`) return jsonOf(200, { authorId: ALFA_ID, invitees })
      if (path === '/api/labels') return jsonOf(200, [])
      return jsonOf(200, makeBoard(ALFA_ID))
    }),
  )
}

async function openBoard(): Promise<void> {
  render(<BoardView boardId={BOARD_ID} onClose={() => {}} />)
  await screen.findByRole('heading', { name: 'Доска' })
}

beforeEach(() => {
  stubFetch(ALFA_ID, [])
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Плита доступа', () => {
  it('автор видит тихую кнопку «Доступ» в шапке доски', async () => {
    await openBoard()
    expect(screen.getByRole('button', { name: 'Доступ' })).not.toBeNull()
  })

  it('пустой список приглашённых показывает «Никого не приглашено»', async () => {
    const user = userEvent.setup()
    await openBoard()
    await user.click(screen.getByRole('button', { name: 'Доступ' }))

    expect(await screen.findByText('Никого не приглашено')).not.toBeNull()
  })

  it('плита показывает приглашённых с «Забрать» и остальных пользователей с «Пригласить»', async () => {
    stubFetch(ALFA_ID, [{ id: BETA_ID, displayName: 'Бета' }])
    const user = userEvent.setup()
    await openBoard()
    await user.click(screen.getByRole('button', { name: 'Доступ' }))

    expect(await screen.findByRole('button', { name: 'Забрать доступ у Бета' })).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Пригласить Гамма' })).not.toBeNull()
  })

  it('когда текущий пользователь не автор, кнопки «Доступ» нет', async () => {
    stubFetch(BETA_ID, [])
    await openBoard()

    expect(screen.queryByRole('button', { name: 'Доступ' })).toBeNull()
  })
})
