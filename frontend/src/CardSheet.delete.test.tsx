/** @vitest-environment happy-dom */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BoardView from './Board'
import CardSheet from './CardSheet'
import { FLASH_MS } from './board-flash'
import { type Board, type Card } from './api'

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
  // Удаление поднимает ревизию: снимок с той же ревизией устаревший, код 011 (FR-010)
  // его не применит, и карточка не уйдёт с доски.
  next.revision += 1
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

describe('Окно ожидания DELETE: вопрос живёт до ответа сервера', () => {
  const sheetCard: Card = {
    id: CARD_ID,
    title: CARD_TITLE,
    description: '',
    position: 0,
    assigneeId: null,
    labelIds: [],
  }

  type Deferred = {
    promise: Promise<void>
    resolve: () => void
    reject: (error: Error) => void
  }

  function deferred(): Deferred {
    let resolve!: () => void
    let reject!: (error: Error) => void
    const promise = new Promise<void>((res, rej) => {
      resolve = res
      reject = rej
    })
    return { promise, resolve, reject }
  }

  /** Плита на уровне CardSheet: onDeleteCard подменяем вручную, чтобы не зависеть
   *  от deleteCard в Board.tsx (он глотает ошибку и не пробрасывает её в плиту). */
  async function renderSheetWithDeferredDelete(): Promise<Deferred> {
    const d = deferred()
    const onDeleteCard = vi.fn(() => d.promise)
    render(
      <CardSheet
        card={sheetCard}
        labels={[]}
        onClose={() => {}}
        onCard={() => {}}
        onDeleteCard={onDeleteCard}
      />,
    )
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Удалить' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Подтвердить' }))
    expect(onDeleteCard).toHaveBeenCalledWith(CARD_ID)
    return d
  }

  it('пока DELETE не ответил: вопрос виден, «Подтвердить» выключен, повторного «Удалить» нет; ответ закрывает плиту', async () => {
    const d = await renderSheetWithDeferredDelete()
    const sheet = screen.getByRole('dialog')

    // Пока запрос в полёте — вопрос подтверждения всё ещё на плите.
    expect(
      within(sheet).getByText('Удалить карточку?'),
      'пока DELETE не ответил, вопрос «Удалить карточку?» должен оставаться виден',
    ).not.toBeNull()
    const confirm = within(sheet).getByRole('button', { name: 'Подтвердить' })
    expect(
      confirm,
      'пока DELETE не ответил, «Подтвердить» должен быть выключен',
    ).toBeDisabled()
    expect(
      within(sheet).queryByRole('button', { name: 'Удалить' }),
      'пока DELETE не ответил, второго «Удалить» без вопроса быть не должно',
    ).toBeNull()

    // Ответ сервера — плита закрывается.
    d.resolve()
    await waitFor(() =>
      expect(screen.queryByRole('dialog'), 'после ответа сервера плита должна закрыться').toBeNull(),
    )
  })

  it('пока DELETE не ответил, отказ сервера: плита и вопрос на месте, виден отказ, «Подтвердить» снова включен', async () => {
    const d = await renderSheetWithDeferredDelete()
    const sheet = screen.getByRole('dialog')

    expect(
      within(sheet).getByText('Удалить карточку?'),
      'пока DELETE не ответил, вопрос «Удалить карточку?» должен оставаться виден',
    ).not.toBeNull()

    // Отказ сервера: плита и вопрос остаются, виден отказ, «Подтвердить» снова активен.
    d.reject(new Error(FAILURE_MESSAGE))
    await waitFor(() =>
      expect(
        screen.getByRole('dialog'),
        'после отказа плита должна остаться открытой',
      ).not.toBeNull(),
    )
    expect(
      screen.getByText('Удалить карточку?'),
      'после отказа вопрос «Удалить карточку?» должен остаться виден',
    ).not.toBeNull()

    const statuses = await screen.findAllByRole('status')
    expect(
      statuses.some((el) => el.textContent?.includes(FAILURE_MESSAGE)),
      `после отказа должен быть виден баннер с текстом «${FAILURE_MESSAGE}»`,
    ).toBe(true)

    const confirm = within(screen.getByRole('dialog')).getByRole('button', { name: 'Подтвердить' })
    expect(
      confirm,
      'после отказа «Подтвердить» должен снова стать активным для повторного удаления',
    ).toBeEnabled()
  })
})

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
    // Спека 011 (FR-007): плита закрывается сразу, а карточка исчезает с доски
    // НЕ ПОЗЖЕ FLASH_MS после успешного ответа DELETE — синхронного исчезновения
    // нет, ждём ухода по видимому состоянию с таймаутом FLASH_MS * 2 + запас.
    await waitFor(
      () =>
        expect(
          screen.queryByRole('button', { name: CARD_TITLE }),
          'после подтверждения карточка уходит с доски в пределах окна вспышки',
        ).toBeNull(),
      { timeout: FLASH_MS * 3 },
    )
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
