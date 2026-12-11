import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import BoardList from './BoardList'
import { apiGet, apiSend, type BoardSummary } from './api'

vi.mock('./api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api')>()
  return { ...actual, apiGet: vi.fn(), apiSend: vi.fn() }
})

function board(id: string, name: string): BoardSummary {
  return { id, name, revision: 1 }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(apiGet).mockResolvedValue([board('b-1', 'Проект Альфа')])
})

afterEach(() => {
  cleanup()
  vi.mocked(apiSend).mockReset()
})

function nameInput(): HTMLInputElement {
  const input = screen.getByLabelText('Название доски')
  if (!(input instanceof HTMLInputElement)) throw new Error('поле названия не найдено')
  return input
}

function createButton(): HTMLButtonElement {
  const button = screen.getByRole('button', { name: 'Создать' })
  if (!(button instanceof HTMLButtonElement)) throw new Error('кнопка «Создать» не найдена')
  return button
}

async function flush(): Promise<void> {
  await screen.findByText('Проект Альфа')
}

test('пустое поле: кнопка «Создать» отключена', async () => {
  render(<BoardList onOpen={() => {}} />)
  await flush()

  expect(createButton().disabled).toBe(true)
})

test('поле из одних пробелов: кнопка «Создать» остаётся отключённой', async () => {
  render(<BoardList onOpen={() => {}} />)
  await flush()

  const user = userEvent.setup()
  await user.type(nameInput(), '   ')

  expect(createButton().disabled).toBe(true)
})

test('непустое название: кнопка «Создать» включена', async () => {
  render(<BoardList onOpen={() => {}} />)
  await flush()

  const user = userEvent.setup()
  expect(createButton().disabled).toBe(true)
  await user.type(nameInput(), 'Спринт 42')

  expect(createButton().disabled).toBe(false)
})

test('сабмит с пустым полем: POST /api/boards не отправляется, новая доска не появляется', async () => {
  render(<BoardList onOpen={() => {}} />)
  await flush()

  nameInput().closest('form')?.requestSubmit()

  expect(vi.mocked(apiSend)).not.toHaveBeenCalled()
  expect(screen.queryByText('Новая доска')).toBeNull()
  expect(screen.getAllByRole('listitem')).toHaveLength(1)
})

test('во время запроса создания кнопка отключена, после ответа — снова включается', async () => {
  const gate: { resolve: (() => void) | null } = { resolve: null }
  vi.mocked(apiSend).mockImplementation(
    () =>
      new Promise<Response>((resolve) => {
        gate.resolve = () => {
          vi.mocked(apiGet).mockResolvedValue([board('b-1', 'Проект Альфа'), board('b-2', 'Спринт 42')])
          resolve(new Response(null, { status: 201 }))
        }
      }),
  )
  render(<BoardList onOpen={() => {}} />)
  await flush()

  const user = userEvent.setup()
  await user.type(nameInput(), 'Спринт 42')
  await user.click(createButton())

  expect(createButton().disabled).toBe(true)
  await user.type(nameInput(), 'x')
  expect(vi.mocked(apiSend)).toHaveBeenCalledTimes(1)

  gate.resolve?.()
  await screen.findByText('Спринт 42')
  expect(createButton().disabled).toBe(false)
})
