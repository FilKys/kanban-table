/** @vitest-environment happy-dom */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BoardView from './Board'
import { type Board } from './api'

// Живой канал не нужен: тест без сети и сокетов.
vi.mock('./live', () => ({ connectLive: () => ({ close: () => {} }) }))

vi.mock('./api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api')>()
  return { ...actual, apiGet: vi.fn(), apiSend: vi.fn(), apiSendJson: vi.fn() }
})

const { apiGet, apiSend } = await import('./api')
const mockedGet = vi.mocked(apiGet)
const mockedSend = vi.mocked(apiSend)

const BOARD_ID = 'board-1'
const COLUMN_ID = 'col-1'
const CARD_ID = 'card-1'
const CARD_TITLE = 'Задача'
const FAILURE_MESSAGE = 'Не удалось удалить карточку'

function boardWithCard(): Board {
  return {
    id: BOARD_ID,
    name: 'Доска',
    revision: 7,
    authorId: 'author-1',
    columns: [
      {
        id: COLUMN_ID,
        name: 'Сделать',
        position: 0,
        cards: [
          { id: CARD_ID, title: CARD_TITLE, description: '', position: 0, assigneeId: null, labelIds: [] },
        ],
      },
    ],
  }
}

function boardWithoutCard(): Board {
  const next = boardWithCard()
  next.columns[0] = { ...next.columns[0], cards: [] }
  return next
}

beforeEach(() => {
  vi.clearAllMocks()
  mockedGet.mockImplementation(async (path: string) => {
    if (path === `/api/boards/${BOARD_ID}`) return boardWithCard() as never
    if (path === '/api/labels') return [] as never
    if (path === '/api/me') return { id: 'me-1', login: 'me', displayName: 'Я' } as never
    throw new Error(`неожиданный apiGet: ${path}`)
  })
  mockedSend.mockResolvedValue(new Response(null, { status: 200 }))
})

afterEach(() => {
  cleanup()
})

async function renderBoard(): Promise<void> {
  render(<BoardView boardId={BOARD_ID} onClose={() => {}} />)
  await screen.findByRole('heading', { name: 'Сделать' })
}

async function openSheet(): Promise<HTMLElement> {
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: CARD_TITLE }))
  const sheet = await screen.findByRole('dialog', { name: new RegExp(`Карточка ${CARD_TITLE}`) })
  return sheet
}

describe('FR-004: в колонке у карточки нет действия удаления', () => {
  it('на карточке в колонке нет кнопки «Удалить карточку», открытие и перенос на месте', async () => {
    await renderBoard()

    expect(
      screen.queryByRole('button', { name: /Удалить карточку/ }),
      'на карточке в колонке не должно быть действия удаления',
    ).toBeNull()

    // Открытие карточки осталось.
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: CARD_TITLE }))
    expect(await screen.findByRole('dialog', { name: new RegExp(`Карточка ${CARD_TITLE}`) })).not.toBeNull()

    // Перенос остался: у карточки есть ручка переноса.
    expect(
      screen.getByRole('button', { name: new RegExp(`Перенести карточку ${CARD_TITLE}`) }),
      'у карточки в колонке должна остаться ручка переноса',
    ).not.toBeNull()
  })
})

describe('FR-005/FR-007/FR-008: удаление с плиты и подтверждение', () => {
  it('первый клик «Удалить» не отправляет DELETE и показывает вопрос с «Подтвердить» и «Отмена»', async () => {
    await renderBoard()
    const sheet = await openSheet()

    const deleteButton = within(sheet).getByRole('button', { name: 'Удалить' })
    const user = userEvent.setup()
    await user.click(deleteButton)

    expect(
      mockedSend,
      'первый клик «Удалить» не должен отправлять DELETE',
    ).not.toHaveBeenCalledWith('DELETE', `/api/cards/${CARD_ID}`)

    // Плита осталась, карточка не исчезла.
    expect(screen.getByRole('dialog', { name: new RegExp(`Карточка ${CARD_TITLE}`) })).not.toBeNull()
    expect(screen.getByRole('button', { name: CARD_TITLE })).not.toBeNull()

    // Вопрос подтверждения на той же плите.
    expect(
      within(sheet).getByText('Удалить карточку?'),
      'на плите должен появиться вопрос подтверждения',
    ).not.toBeNull()
    expect(within(sheet).getByRole('button', { name: 'Подтвердить' })).not.toBeNull()
    expect(within(sheet).getByRole('button', { name: 'Отмена' })).not.toBeNull()
  })

  it('«Отмена» не отправляет DELETE: карточка и плита на месте', async () => {
    await renderBoard()
    const sheet = await openSheet()

    const user = userEvent.setup()
    await user.click(within(sheet).getByRole('button', { name: 'Удалить' }))
    await user.click(within(sheet).getByRole('button', { name: 'Отмена' }))

    expect(mockedSend).not.toHaveBeenCalledWith('DELETE', `/api/cards/${CARD_ID}`)
    expect(screen.getByRole('dialog', { name: new RegExp(`Карточка ${CARD_TITLE}`) })).not.toBeNull()
    expect(screen.getByRole('button', { name: CARD_TITLE })).not.toBeNull()
  })

  it('«Подтвердить» отправляет DELETE /api/cards/{id} и закрывает плиту', async () => {
    await renderBoard()

    // После DELETE перечитываем доску — карточки на ней больше нет.
    mockedSend.mockImplementation(async (method: string, path: string) => {
      if (method === 'DELETE' && path === `/api/cards/${CARD_ID}`) {
        mockedGet.mockImplementation(async (getPath: string) => {
          if (getPath === `/api/boards/${BOARD_ID}`) return boardWithoutCard() as never
          if (getPath === '/api/labels') return [] as never
          if (getPath === '/api/me') return { id: 'me-1', login: 'me', displayName: 'Я' } as never
          throw new Error(`неожиданный apiGet: ${getPath}`)
        })
        return new Response(null, { status: 200 })
      }
      throw new Error(`неожиданный apiSend: ${method} ${path}`)
    })

    await openSheet()
    const user = userEvent.setup()
    const sheet = screen.getByRole('dialog', { name: new RegExp(`Карточка ${CARD_TITLE}`) })
    await user.click(within(sheet).getByRole('button', { name: 'Удалить' }))
    await user.click(within(sheet).getByRole('button', { name: 'Подтвердить' }))

    expect(mockedSend).toHaveBeenCalledWith('DELETE', `/api/cards/${CARD_ID}`)

    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: new RegExp(`Карточка ${CARD_TITLE}`) }),
        'после подтверждения плита должна закрыться',
      ).toBeNull(),
    )
    expect(
      screen.queryByRole('button', { name: CARD_TITLE }),
      'после подтверждения карточки на доске быть не должно',
    ).toBeNull()
  })

  it('сервер отказал в DELETE: плита открыта, карточка на месте, виден отказ', async () => {
    await renderBoard()
    mockedSend.mockRejectedValue(new Error(FAILURE_MESSAGE))

    await openSheet()
    const user = userEvent.setup()
    const sheet = screen.getByRole('dialog', { name: new RegExp(`Карточка ${CARD_TITLE}`) })
    await user.click(within(sheet).getByRole('button', { name: 'Удалить' }))
    await user.click(within(sheet).getByRole('button', { name: 'Подтвердить' }))

    expect(mockedSend).toHaveBeenCalledWith('DELETE', `/api/cards/${CARD_ID}`)

    // Плита и карточка остались.
    expect(
      screen.getByRole('dialog', { name: new RegExp(`Карточка ${CARD_TITLE}`) }),
      'после отказа плита должна остаться открытой',
    ).not.toBeNull()
    expect(screen.getByRole('button', { name: CARD_TITLE }), 'после отказа карточка должна остаться').not.toBeNull()

    // Виден отказ.
    const statuses = await screen.findAllByRole('status')
    expect(
      statuses.some((el) => el.textContent?.includes(FAILURE_MESSAGE)),
      `после отказа должен быть виден баннер с текстом «${FAILURE_MESSAGE}»`,
    ).toBe(true)
  })
})
