export function getCsrfToken(): string {
  const match = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]*)/)
  return match ? decodeURIComponent(match[1]) : ''
}

// ----- Типы контракта (contracts/http.md, camelCase) -----

export type BoardSummary = { id: string; name: string; revision: number }

export type Card = {
  id: string
  title: string
  description: string
  position: number
  assigneeId: string | null
  labelIds: string[]
}

export type Column = { id: string; name: string; position: number; cards: Card[] }

export type Board = { id: string; name: string; revision: number; authorId: string; columns: Column[] }

export type Label = { id: string; name: string; color: string }

// Допуск (specs/008-board-access/contracts/access.md)
export type SystemUser = { id: string; displayName: string }

export type BoardAccess = { authorId: string; invitees: SystemUser[] }

// Помощник (specs/012-brello-assistant/contracts/assistant.md). Поля summary в контракте нет.
export type AssistantEntry = {
  id: string
  kind: 'user' | 'tool' | 'marker'
  body: string
  toolName: string | null
}

export type AssistantTurn = 'idle' | 'queued' | 'running' | 'unavailable' | 'rejected'

export type AssistantDialog = {
  id: string
  title: string
  status: 'active' | 'archived'
  boardId: string | null
  openBoardId: string | null
  promptTokens: number
  contextTokens: number
  turn: AssistantTurn
  position: number | null
  entries: AssistantEntry[]
}

// Строка поиска сессий (US2, specs/015-assistant-board-sessions): GET /api/assistant/dialogs?archived=&q=
export type AssistantSearchRow = {
  id: string
  title: string
  status: 'active' | 'archived'
  boardId: string | null
  boardName: string | null
  snippet: string
}

export type Me = { id: string; login: string; displayName: string }

// Демо-исполнители засеяны с фиксированными id (002-seed-users.yaml).
export const ALFA_ID = '00000000-0000-0000-0000-000000000001'
export const BETA_ID = '00000000-0000-0000-0000-000000000002'

export function assigneeName(assigneeId: string | null): string {
  if (assigneeId === ALFA_ID) return 'Альфа'
  if (assigneeId === BETA_ID) return 'Бета'
  return ''
}

export type AssigneeFilter = 'all' | 'alfa' | 'beta' | 'none'

// ----- Запросы -----

async function errorOf(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { message?: string }
    if (typeof body.message === 'string' && body.message !== '') return body.message
  } catch {
    // тело не JSON — берём общий текст
  }
  return `Ошибка ${response.status}`
}

export async function apiGet<T>(path: string): Promise<T> {
  const response = await fetch(path)
  if (!response.ok) throw new Error(await errorOf(response))
  return (await response.json()) as T
}

/** Меняющий запрос: CSRF-заголовок и JSON-тело. Возвращает ответ без разбора. */
export async function apiSend(method: string, path: string, body?: unknown): Promise<Response> {
  const response = await fetch(path, {
    method,
    headers: {
      'X-XSRF-TOKEN': getCsrfToken(),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  if (!response.ok) throw new Error(await errorOf(response))
  return response
}

/** Меняющий запрос, возвращающий JSON (например, полный снимок доски). */
export async function apiSendJson<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await apiSend(method, path, body)
  return (await response.json()) as T
}

// ----- Допуск -----

/** Кто вошёл: id нужен, чтобы отличить автора доски от приглашённого. */
export function getMe(): Promise<Me> {
  return apiGet<Me>('/api/me')
}

/** Все учётки системы: для списка «Пригласить» на плите доступа. */
export function getUsers(): Promise<SystemUser[]> {
  return apiGet<SystemUser[]>('/api/users')
}

/** Состав допуска доски; сервер отдаёт его только автору (иначе 403/404). */
export function getAccess(boardId: string): Promise<BoardAccess> {
  return apiGet<BoardAccess>(`/api/boards/${boardId}/access`)
}

/** Пригласить пользователя на доску. */
export async function inviteUser(
  boardId: string,
  userId: string,
): Promise<void> {
  await apiSend('POST', `/api/boards/${boardId}/access`, { userId })
}

/** Забрать приглашение. */
export async function revokeAccess(
  boardId: string,
  userId: string,
): Promise<void> {
  await apiSend('DELETE', `/api/boards/${boardId}/access/${userId}`)
}
