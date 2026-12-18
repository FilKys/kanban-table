import { useCallback, useEffect, useRef, useState } from 'react'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { canScroll } from './can-scroll'
import {
  SortableContext,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  ALFA_ID,
  BETA_ID,
  apiGet,
  apiSend,
  apiSendJson,
  assigneeName,
  type AssigneeFilter,
  type Board,
  type BoardAccess,
  type Card,
  type Column,
  type Label,
  type SystemUser,
  getAccess,
  getMe,
  getUsers,
  inviteUser,
  revokeAccess,
} from './api'
import { connectLive, type LiveConnection } from './live'
import { FLASH_MS } from './board-flash'
import CardSheet from './CardSheet'

type Status = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready' }

type Filter = { assignee: AssigneeFilter; labelIds: string[] }

const NO_FILTER: Filter = { assignee: 'all', labelIds: [] }

type DragKind = { type: 'card'; cardId: string } | { type: 'column'; columnId: string }

function matchesFilter(card: Card, filter: Filter): boolean {
  const assigneeOk =
    filter.assignee === 'all'
      ? true
      : filter.assignee === 'none'
        ? card.assigneeId === null
        : filter.assignee === 'alfa'
          ? card.assigneeId === ALFA_ID
          : card.assigneeId === BETA_ID
  const labelsOk = filter.labelIds.length === 0 || filter.labelIds.some((id) => card.labelIds.includes(id))
  return assigneeOk && labelsOk
}

function Board({ boardId, onClose }: { boardId: string; onClose: () => void }) {
  const [board, setBoard] = useState<Board | null>(null)
  const [labels, setLabels] = useState<Label[]>([])
  const [status, setStatus] = useState<Status>({ kind: 'loading' })
  const [filter, setFilter] = useState<Filter>(NO_FILTER)
  const [openCardId, setOpenCardId] = useState<string | null>(null)
  const [disconnected, setDisconnected] = useState(false)
  const [assistantActive, setAssistantActive] = useState(false)
  const [moving, setMoving] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [dragKind, setDragKind] = useState<DragKind | null>(null)
  const [overId, setOverId] = useState<string | null>(null)
  const [landedId, setLandedId] = useState<string | null>(null)
  const landedTimerRef = useRef<number | null>(null)
  const [bornIds, setBornIds] = useState<ReadonlySet<string>>(new Set())
  const bornTimerRef = useRef<number | null>(null)
  const [leavingIds, setLeavingIds] = useState<ReadonlySet<string>>(new Set())
  // Копии удаляемых элементов только для показа (не серверное состояние): живут, пока id в leavingIds.
  const [ghosts, setGhosts] = useState<ReadonlyMap<string, Ghost>>(new Map())
  // Таймер применения снимка у каждого удаляемого элемента свой (FR-007). confirmed —
  // снимок уже подтверждён ответом и ждёт применения: отказ другого запроса его не отменяет.
  const leavingTimersRef = useRef<Map<string, { timer: number; confirmed: boolean }>>(new Map())
  const [meId, setMeId] = useState<string | null>(null)
  const [access, setAccess] = useState<BoardAccess | null>(null)
  const [users, setUsers] = useState<SystemUser[]>([])
  const [accessOpen, setAccessOpen] = useState(false)
  const [accessError, setAccessError] = useState<string | null>(null)
  const revisionRef = useRef(0)

  const boardRef = useRef<Board | null>(null)

  const applyBoard = useCallback((next: Board) => {
    revisionRef.current = next.revision
    boardRef.current = next
    setBoard(next)
  }, [])

  // Вспышка посадки: класс is-landed на FLASH_MS, таймер чистим при размонтировании
  // и при повторной посадке. При reduced-motion класс не ставим вовсе (FR-011).
  useEffect(
    () => () => {
      if (landedTimerRef.current !== null) window.clearTimeout(landedTimerRef.current)
      if (bornTimerRef.current !== null) window.clearTimeout(bornTimerRef.current)
      for (const { timer } of leavingTimersRef.current.values()) window.clearTimeout(timer)
      leavingTimersRef.current.clear()
    },
    [],
  )

  // Вспышка появления: класс is-born только на новых id на FLASH_MS, таймер чистим
  // при размонтировании и при повторном появлении. При reduced-motion не ставим (FR-011).
  function flashBorn(ids: string[]) {
    if (ids.length === 0) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    if (bornTimerRef.current !== null) window.clearTimeout(bornTimerRef.current)
    setBornIds(new Set(ids))
    bornTimerRef.current = window.setTimeout(() => {
      bornTimerRef.current = null
      setBornIds(new Set())
    }, FLASH_MS)
  }

  function flashLanded(id: string) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    if (landedTimerRef.current !== null) window.clearTimeout(landedTimerRef.current)
    setLandedId(id)
    landedTimerRef.current = window.setTimeout(() => {
      landedTimerRef.current = null
      setLandedId(null)
    }, FLASH_MS)
  }

  // Вспышка удаления: класс is-leaving на момент решения, при reduced-motion не ставим (FR-011).
  // Класс и таймер применения — только у этого элемента, чужие удаления не трогаем (FR-007).
  // Копия удаляемого элемента нужна только для показа: живой канал может убрать его из доски
  // раньше FLASH_MS. В boardRef копию не кладём — там остаётся снимок сервера.
  function flashLeaving(id: string) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const ghost = board === null ? null : makeGhost(board, id)
    if (ghost !== null) setGhosts((current) => new Map(current).set(id, ghost))
    setLeavingIds((current) => new Set(current).add(id))
  }

  // Отказ удаления: вспышка снята в тот же тик, что и баннер, доска не тронута (FR-009).
  // Но если для элемента уже есть подтверждённый снимок в ожидании, отказ не трогает
  // ни таймер, ни класс — снимок применится не позже FLASH_MS (FR-007).
  function stopLeaving(id: string) {
    const pending = leavingTimersRef.current.get(id)
    if (pending?.confirmed) return
    if (pending !== undefined) {
      window.clearTimeout(pending.timer)
      leavingTimersRef.current.delete(id)
    }
    setLeavingIds((current) => {
      const next = new Set(current)
      next.delete(id)
      return next
    })
    setGhosts((current) => {
      if (!current.has(id)) return current
      const next = new Map(current)
      next.delete(id)
      return next
    })
  }

  // Снимок после удаления: при reduced-motion или устаревшей ревизии — сразу, иначе
  // применяем не позже FLASH_MS от успешного ответа DELETE (answeredAt), а не от
  // перечитывания: окно истекло — применяем без второй паузы, перед применением
  // перепроверяем ревизию (FR-007, FR-010). Чужие элементы не трогаем.
  function applyAfterLeaving(next: Board, id: string, answeredAt: number) {
    const applyNow = () => {
      leavingTimersRef.current.delete(id)
      stopLeaving(id)
      if (next.revision <= revisionRef.current) return
      applyBoard(next)
    }
    // Устаревший снимок не применится (applyNow перепроверит), но копию удалённого держим
    // до конца окна: живой канал мог убрать элемент с доски раньше FLASH_MS.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      applyNow()
      return
    }
    const remaining = FLASH_MS - (performance.now() - answeredAt)
    if (remaining <= 0) {
      applyNow()
      return
    }
    leavingTimersRef.current.set(id, {
      timer: window.setTimeout(() => {
        applyNow()
      }, remaining),
      confirmed: true,
    })
  }

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const [nextBoard, labelList] = await Promise.all([
          apiGet<Board>(`/api/boards/${boardId}`),
          apiGet<Label[]>('/api/labels'),
        ])
        if (cancelled) return
        applyBoard(nextBoard)
        setLabels(labelList)
        setStatus({ kind: 'ready' })
      } catch (error) {
        if (!cancelled) {
          setStatus({ kind: 'error', message: error instanceof Error ? error.message : 'Сервер недоступен' })
        }
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [boardId, applyBoard])

  // Живой канал: снимок подменяет доску целиком и убирает баннер отказа.
  useEffect(() => {
    let live: LiveConnection | null = null
    live = connectLive(boardId, {
      getRevision: () => revisionRef.current,
      onSnapshot: (snapshot) => {
        applyBoard(snapshot)
        setDisconnected(false)
      },
      onConnect: () => setDisconnected(false),
      onDisconnect: () => setDisconnected(true),
      // Доступ отозван сервером — открытый вид доски уходит к списку (US2).
      onDenied: () => onClose(),
      onAssistant: (active) => setAssistantActive(active),
    })
    return () => live?.close()
  }, [boardId, applyBoard])

  // Кто вошёл: без этого нельзя отличить автора доски от приглашённого.
  // Сбой /api/me не ломает доску — просто кнопка «Доступ» не появится.
  useEffect(() => {
    let cancelled = false
    getMe()
      .then((me) => {
        if (!cancelled) setMeId(me.id)
      })
      .catch(() => {
        // остаёмся без идентификатора — управление допуском не показываем
      })
    return () => {
      cancelled = true
    }
  }, [])

  const isAuthor = board !== null && meId !== null && board.authorId === meId

  // Состав допуска нужен только автору: сервер отдаёт его лишь автору (403 остальным).
  useEffect(() => {
    if (!isAuthor) return
    let cancelled = false
    getAccess(boardId)
      .then((next) => {
        if (!cancelled) setAccess(next)
      })
      .catch(() => {
        // состава нет — кнопка остаётся, плита покажет отказ при открытии
      })
    return () => {
      cancelled = true
    }
  }, [isAuthor, boardId])

  async function reloadAccess() {
    setAccessError(null)
    try {
      setAccess(await getAccess(boardId))
    } catch (error) {
      setAccessError(error instanceof Error ? error.message : 'Сервер недоступен')
    }
  }

  async function openAccess() {
    setAccessOpen(true)
    setAccessError(null)
    try {
      setUsers(await getUsers())
    } catch (error) {
      setAccessError(error instanceof Error ? error.message : 'Сервер недоступен')
    }
  }

  async function invite(user: SystemUser) {
    setAccessError(null)
    try {
      await inviteUser(boardId, user.id)
      await reloadAccess()
    } catch (error) {
      setAccessError(error instanceof Error ? error.message : 'Сервер недоступен')
    }
  }

  async function revoke(user: SystemUser) {
    setAccessError(null)
    try {
      await revokeAccess(boardId, user.id)
      await reloadAccess()
    } catch (error) {
      setAccessError(error instanceof Error ? error.message : 'Сервер недоступен')
    }
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  async function runMove(request: () => Promise<Board>, movedId?: string) {
    setMoving(true)
    setActionError(null)
    // FR-004: вспышка посадки только при реальной смене места — сравниваем
    // положение элемента в снимке ДО запроса и в снимке ПОСЛЕ ответа.
    const before = board !== null && movedId !== undefined ? elementPosition(board, movedId) : null
    try {
      // Перенос возвращает полный снимок доски — показываем то, что вернул сервер.
      const next = await request()
      applyBoard(next)
      if (movedId !== undefined && before !== null && elementPosition(next, movedId) !== before) {
        flashLanded(movedId)
      }
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Сервер недоступен')
    } finally {
      setMoving(false)
    }
  }

  function onDragStart(event: DragStartEvent) {
    const kind = event.active.data.current as DragKind | undefined
    setDragKind(kind ?? null)
  }

  function onDragOver(event: { active: { id: string | number }; over: { id: string | number } | null }) {
    setOverId(event.over ? String(event.over.id) : null)
  }

  function onDragEnd(event: DragEndEvent) {
    setDragKind(null)
    setOverId(null)
    if (!board || !event.over) return
    const activeId = String(event.active.id)
    const targetId = String(event.over.id)
    if (activeId === targetId) return

    const kind = event.active.data.current as DragKind | undefined
    if (kind?.type === 'column') {
      const index = board.columns.findIndex((column) => column.id === targetId)
      if (index < 0) return
      void runMove(() => apiSendJson<Board>('POST', `/api/columns/${activeId}/move`, { index }), activeId)
      return
    }
    const move = cardMove(board, activeId, targetId)
    if (move === null) return
    void runMove(() => apiSendJson<Board>('POST', `/api/cards/${activeId}/move`, move), activeId)
  }

  async function createColumn(name: string) {
    setActionError(null)
    try {
      // Создание колонки возвращает полный снимок доски. Вспыхивают только колонки,
      // которых не было на доске в момент отправки и чьё имя совпадает с отправленным:
      // живое эхо с той же колонкой может прийти раньше ответа POST — набор id берём
      // на момент отправки, чтобы свою колонку не пропустить (FR-005). Если имени нет
      // среди кандидатов, ничего не вспыхивает.
      const beforeColumnIds = new Set((boardRef.current?.columns ?? []).map((column) => column.id))
      const next = await apiSendJson<Board>('POST', `/api/boards/${boardId}/columns`, { name })
      applyBoard(next)
      const bornIds = next.columns
        .filter((column) => !beforeColumnIds.has(column.id) && column.name === name)
        .map((column) => column.id)
      if (bornIds.length > 0) flashBorn(bornIds)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Сервер недоступен')
    }
  }

  async function renameColumn(columnId: string, name: string) {
    setActionError(null)
    try {
      applyBoard(await apiSendJson<Board>('PATCH', `/api/columns/${columnId}`, { name }))
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Сервер недоступен')
    }
  }

  // Общий ход удаления: DELETE сразу, затем перечитывание доски; рамка и таймер
  // применения снимка — per-element (FR-007). Порядок запросов не менять.
  // rethrow — для карточки: плита должна увидеть отказ и остаться открытой; колонка глотает ошибку.
  async function runDelete(id: string, request: () => Promise<unknown>, rethrow = false) {
    setActionError(null)
    flashLeaving(id)
    try {
      await request()
      // Окно вспышки считается от успешного ответа DELETE, перечитывание идёт внутри него.
      const answeredAt = performance.now()
      const next = await apiGet<Board>(`/api/boards/${boardId}`)
      applyAfterLeaving(next, id, answeredAt)
    } catch (error) {
      stopLeaving(id)
      setActionError(error instanceof Error ? error.message : 'Сервер недоступен')
      if (rethrow) {
        throw error
      }
    }
  }

  async function deleteColumn(columnId: string) {
    await runDelete(columnId, () => apiSend('DELETE', `/api/columns/${columnId}`))
  }

  async function createCard(columnId: string, title: string): Promise<boolean> {
    setActionError(null)
    let createdId: string | null = null
    try {
      // Создание карточки возвращает только карточку — после 201 перечитываем доску целиком.
      const created = await apiSendJson<Card>('POST', `/api/columns/${columnId}/cards`, { title })
      createdId = created.id
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Сервер недоступен')
      return false
    }
    try {
      const next = await apiGet<Board>(`/api/boards/${boardId}`)
      applyBoard(next)
      // Вспыхивает только созданная карточка, если она видна в перечитанном снимке.
      const visible = next.columns.some((column) => column.cards.some((card) => card.id === createdId))
      if (createdId !== null && visible) {
        flashBorn([createdId])
      }
    } catch (error) {
      // Карточка уже создана, но снимок доски не получен — доску не трогаем, показываем ошибку.
      setActionError(error instanceof Error ? error.message : 'Сервер недоступен')
    }
    return true
  }

  function patchCard(next: Card) {
    // Карточка вернулась от сервера — ставим её на место в текущей доске.
    setBoard((current) => {
      if (!current) return current
      return {
        ...current,
        columns: current.columns.map((column) => ({
          ...column,
          cards: column.cards.map((card) => (card.id === next.id ? next : card)),
        })),
      }
    })
  }

  async function deleteCard(cardId: string) {
    // Отказ пробрасывается плите карточки: вопрос «Удалить карточку?» не снимается.
    await runDelete(cardId, () => apiSend('DELETE', `/api/cards/${cardId}`), true)
  }

  if (status.kind === 'loading') {
    return (
      <section className="board-view">
        <div className="loading-stripe" aria-hidden="true" />
      </section>
    )
  }
  if (status.kind === 'error' || board === null) {
    return (
      <section className="board-view">
        <p className="banner banner-error" role="status">
          {status.kind === 'error' ? status.message : 'Сервер недоступен'}
        </p>
        <button className="quiet-button" type="button" onClick={onClose}>
          К списку досок
        </button>
      </section>
    )
  }

  const openCard = findCard(board, openCardId)
  const displayColumns = withGhosts(board.columns, ghosts, leavingIds)
  const shownColumns = displayColumns.map((column) => ({
    column,
    visible: column.cards.filter((card) => matchesCard(card, filter)),
  }))

  function toggleLabelFilter(labelId: string) {
    setFilter((current) => ({
      ...current,
      labelIds: current.labelIds.includes(labelId)
        ? current.labelIds.filter((id) => id !== labelId)
        : [...current.labelIds, labelId],
    }))
  }

  return (
    <section className="board-view">
      <div className="board-head">
        <button className="quiet-button" type="button" onClick={onClose}>
          К списку досок
        </button>
        <h2 className="section-title">{board.name}</h2>
        <span className="board-revision">ревизия {board.revision}</span>
        {isAuthor && (
          <button className="quiet-button" type="button" onClick={() => void openAccess()}>
            Доступ
          </button>
        )}
      </div>

      {disconnected && (
        <p className="banner banner-error" role="status">
          Обрыв связи — переподключение…
        </p>
      )}
      {actionError && (
        <p className="banner banner-error" role="status">
          {actionError}
        </p>
      )}
      {moving && <div className="loading-stripe" aria-hidden="true" />}

      <form
        className="filter-bar"
        onSubmit={(event) => event.preventDefault()}
        aria-label="Фильтр карточек"
      >
        <label className="field-label" htmlFor="filter-assignee">
          Исполнитель
        </label>
        <select
          id="filter-assignee"
          className="field field-compact"
          value={filter.assignee}
          onChange={(event) => setFilter((current) => ({ ...current, assignee: event.target.value as AssigneeFilter }))}
        >
          <option value="all">Все</option>
          <option value="alfa">Альфа</option>
          <option value="beta">Бета</option>
          <option value="none">Без исполнителя</option>
        </select>
        <span className="field-label">Метки</span>
        <div className="filter-labels">
          {labels.map((label) => (
            <button
              key={label.id}
              type="button"
              className={`label-chip chip-${label.color} ${filter.labelIds.includes(label.id) ? 'chip-on' : 'chip-off'}`}
              aria-pressed={filter.labelIds.includes(label.id)}
              onClick={() => toggleLabelFilter(label.id)}
            >
              {label.name}
            </button>
          ))}
          {labels.length === 0 && <span className="empty-note">Метки не заданы</span>}
        </div>
        {(filter.assignee !== 'all' || filter.labelIds.length > 0) && (
          <button className="quiet-button" type="button" onClick={() => setFilter(NO_FILTER)}>
            Сбросить
          </button>
        )}
      </form>

      {assistantActive && <p className="assistant-notice">Это делает Брелло</p>}

      <DndContext
        sensors={sensors}
        autoScroll={{ canScroll }}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={() => { setDragKind(null); setOverId(null) }}
      >
        <SortableContext items={displayColumns.map((column) => column.id)} strategy={horizontalListSortingStrategy}>
          <div className="columns-row">
            {displayColumns.map((entry) => (
              <SortableColumn
                key={entry.id}
                column={entry}
                labels={labels}
                filter={filter}
                dragKind={dragKind}
                overId={overId}
                landedId={landedId}
                bornIds={bornIds}
                leavingIds={leavingIds}
                onRename={renameColumn}
                onDelete={deleteColumn}
                onCreateCard={createCard}
                onOpenCard={setOpenCardId}
              />
            ))}
            <NewColumnForm onCreate={createColumn} />
          </div>
        </SortableContext>
      </DndContext>

      {shownColumns.every((entry) => entry.visible.length === 0) && (
        <p className="empty-note">Ничего не найдено</p>
      )}

      {openCard !== null && (
        <CardSheet
          card={openCard}
          labels={labels}
          onClose={() => setOpenCardId(null)}
          onCard={patchCard}
          onDeleteCard={deleteCard}
        />
      )}

      {accessOpen && access !== null && (
        <AccessPanel access={access} users={users} error={accessError} onInvite={invite} onRevoke={revoke} onClose={() => setAccessOpen(false)} />
      )}
    </section>
  )
}

type SortableColumnProps = {
  column: Column
  labels: Label[]
  filter: Filter
  dragKind: DragKind | null
  overId: string | null
  landedId: string | null
  bornIds: ReadonlySet<string>
  leavingIds: ReadonlySet<string>
  onRename: (columnId: string, name: string) => Promise<void>
  onDelete: (columnId: string) => Promise<void>
  onCreateCard: (columnId: string, title: string) => Promise<boolean>
  onOpenCard: (cardId: string) => void
}

function SortableColumn(props: SortableColumnProps) {
  const { column, filter, dragKind, overId, landedId, bornIds, leavingIds } = props
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, isDragging } = useSortable({
    id: column.id,
    data: { type: 'column', columnId: column.id },
    transition: null,
  })
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState(column.name)
  const [cardTitle, setCardTitle] = useState('')
  // Один завершённый ввод = один PATCH: blur срабатывает и после submit, и после Escape.
  const renameDoneRef = useRef(true)

  function openRename() {
    // Поле каждый раз открывается с именем, которое сейчас на колонке, а не с черновиком.
    setName(column.name)
    renameDoneRef.current = false
    setRenaming(true)
  }

  function finishRename() {
    if (renameDoneRef.current) return
    renameDoneRef.current = true
    const trimmed = name.trim()
    // Пустое имя или совпадающее с текущим после обрезки — без запроса.
    if (trimmed !== '' && trimmed !== column.name) void props.onRename(column.id, trimmed)
    setRenaming(false)
  }

  function cancelRename() {
    renameDoneRef.current = true
    setRenaming(false)
  }
  const [creatingCard, setCreatingCard] = useState(false)

  const visibleCards = column.cards.filter((card) => matchesCard(card, filter))
  const showGap = dragKind?.type === 'column' && overId === column.id && dragKind.columnId !== column.id

  return (
    <>
      {showGap && <div className="drop-gap drop-gap-column" aria-hidden="true" />}
      <article
        ref={setNodeRef}
        className={`column ${isDragging ? 'is-dragging' : ''} ${landedId === column.id ? 'is-landed' : ''} ${bornIds.has(column.id) ? 'is-born' : ''} ${leavingIds.has(column.id) ? 'is-leaving' : ''}`}
        style={transform ? { transform: CSS.Transform.toString(transform) } : undefined}
        {...attributes}
      >
        <header className="column-head">
          {renaming ? (
            <form
              className="inline-form"
              onSubmit={(event) => {
                event.preventDefault()
                finishRename()
              }}
            >
              <input
                className="field field-compact"
                value={name}
                autoFocus
                aria-label="Название колонки"
                onChange={(event) => setName(event.target.value)}
                onBlur={finishRename}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') cancelRename()
                }}
              />
            </form>
          ) : (
            <h3 className="column-title">{column.name}</h3>
          )}
          <span className="card-count">{visibleCards.length}</span>
          <button
            ref={setActivatorNodeRef}
            className="drag-handle"
            type="button"
            aria-label={`Перенести колонку ${column.name}`}
            {...listeners}
          >
            ⠿
          </button>
          <button className="quiet-button" type="button" onClick={openRename}>
            Переименовать
          </button>
          <button
            className="quiet-button"
            type="button"
            aria-label={`Удалить колонку ${column.name}`}
            onClick={() => void props.onDelete(column.id)}
          >
            Удалить
          </button>
        </header>
        <SortableContext items={column.cards.map((card) => card.id)} strategy={verticalListSortingStrategy}>
          <ul className="card-list">
            {column.cards.map((card) => (
              <SortableCard
                key={card.id}
                card={card}
                shown={visibleCards.includes(card)}
                labels={props.labels}
                dragKind={dragKind}
                overId={overId}
                landedId={landedId}
                bornIds={props.bornIds}
                leavingIds={props.leavingIds}
                onOpen={() => props.onOpenCard(card.id)}
              />
            ))}
            {visibleCards.length === 0 && <li className="empty-note">Пусто</li>}
          </ul>
        </SortableContext>
        <form
          className="inline-form"
          onSubmit={(event) => {
            event.preventDefault()
            const title = cardTitle.trim()
            if (title !== '' && !creatingCard) {
              setCreatingCard(true)
              // Поле чистим после успеха и только если автор не начал вводить новый заголовок.
              void props.onCreateCard(column.id, title).then((ok) => {
                setCreatingCard(false)
                if (ok) setCardTitle((current) => (current.trim() === title ? '' : current))
              })
            }
          }}
        >
          <input
            className="field field-compact"
            placeholder="Новая карточка"
            aria-label={`Новая карточка в колонке ${column.name}`}
            value={cardTitle}
            onChange={(event) => setCardTitle(event.target.value)}
          />
          <button className="quiet-button" type="submit" disabled={creatingCard}>
            Добавить
          </button>
        </form>
      </article>
    </>
  )
}

type SortableCardProps = {
  card: Card
  shown: boolean
  labels: Label[]
  dragKind: DragKind | null
  overId: string | null
  landedId: string | null
  bornIds: ReadonlySet<string>
  leavingIds: ReadonlySet<string>
  onOpen: () => void
}

function SortableCard({ card, shown, labels, dragKind, overId, landedId, bornIds, leavingIds, onOpen }: SortableCardProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, isDragging } = useSortable({
    id: card.id,
    data: { type: 'card', cardId: card.id },
    transition: null,
    disabled: !shown,
  })
  if (!shown) return null
  const labelById = new Map(labels.map((label) => [label.id, label]))
  const showGap = dragKind?.type === 'card' && overId === card.id && dragKind.cardId !== card.id
  return (
    <>
      {showGap && <li className="drop-gap drop-gap-card" aria-hidden="true" />}
      <li
        ref={setNodeRef}
        className={`card ${isDragging ? 'is-dragging' : ''} ${landedId === card.id ? 'is-landed' : ''} ${bornIds.has(card.id) ? 'is-born' : ''} ${leavingIds.has(card.id) ? 'is-leaving' : ''}`}
        style={transform ? { transform: CSS.Transform.toString(transform) } : undefined}
        {...attributes}
      >
        <button className="card-open" type="button" onClick={onOpen}>
          <span className="card-title">{card.title}</span>
          {card.description !== '' && <span className="card-description">{truncate(card.description, 80)}</span>}
          <span className="card-chips">
            {card.labelIds.map((id) => {
              const label = labelById.get(id)
              return label ? (
                <span key={id} className={`label-chip chip-${label.color} chip-static`}>
                  {label.name}
                </span>
              ) : null
            })}
          </span>
          <span className="card-assignee">{assigneeLabel(card.assigneeId)}</span>
        </button>
        <button ref={setActivatorNodeRef} className="drag-handle" type="button" aria-label={`Перенести карточку ${card.title}`} {...listeners}>
          ⠿
        </button>
      </li>
    </>
  )
}

type AccessPanelProps = {
  access: BoardAccess
  users: SystemUser[]
  error: string | null
  onInvite: (user: SystemUser) => Promise<void>
  onRevoke: (user: SystemUser) => Promise<void>
  onClose: () => void
}

/** Плита «Доступ» поверх доски: приглашённые с «Забрать», остальные с «Пригласить». Пятого экрана нет. */
function AccessPanel({ access, users, error, onInvite, onRevoke, onClose }: AccessPanelProps) {
  const invitedIds = new Set(access.invitees.map((user) => user.id))
  const others = users.filter((user) => user.id !== access.authorId && !invitedIds.has(user.id))

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <section
        className="sheet-plate access-plate"
        role="dialog"
        aria-modal="true"
        aria-label="Доступ к доске"
        onClick={(event) => event.stopPropagation()}
      >
        <h3 className="sheet-title">Доступ к доске</h3>

        <p className="field-label">Приглашённые</p>
        <ul className="access-list">
          {access.invitees.map((user) => (
            <li key={user.id} className="access-row">
              <span className="access-name">{user.displayName}</span>
              <button
                className="quiet-button"
                type="button"
                aria-label={`Забрать доступ у ${user.displayName}`}
                onClick={() => void onRevoke(user)}
              >
                Забрать
              </button>
            </li>
          ))}
          {access.invitees.length === 0 && <li className="empty-note">Никого не приглашено</li>}
        </ul>

        {others.length > 0 && (
          <>
            <p className="field-label">Кого можно пригласить</p>
            <ul className="access-list">
              {others.map((user) => (
                <li key={user.id} className="access-row">
                  <span className="access-name">{user.displayName}</span>
                  <button
                    className="quiet-button"
                    type="button"
                    aria-label={`Пригласить ${user.displayName}`}
                    onClick={() => void onInvite(user)}
                  >
                    Пригласить
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        {error && (
          <p className="banner banner-error" role="status">
            {error}
          </p>
        )}
        <div className="sheet-actions">
          <button className="quiet-button" type="button" onClick={onClose}>
            Закрыть
          </button>
        </div>
      </section>
    </div>
  )
}

function NewColumnForm({ onCreate }: { onCreate: (name: string) => Promise<void> }) {
  const [name, setName] = useState('')
  return (
    <form
      className="column new-column"
      onSubmit={(event) => {
        event.preventDefault()
        const trimmed = name.trim()
        if (trimmed !== '') {
          void onCreate(trimmed)
          setName('')
        }
      }}
    >
      <h3 className="column-title">Новая колонка</h3>
      <input
        className="field field-compact"
        placeholder="Название"
        aria-label="Название новой колонки"
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <button className="quiet-button" type="submit">
        Добавить
      </button>
    </form>
  )
}

function matchesCard(card: Card, filter: Filter): boolean {
  return matchesFilter(card, filter)
}

function assigneeLabel(assigneeId: string | null): string {
  const name = assigneeName(assigneeId)
  return name === '' ? '' : name
}

/** Копия удаляемого элемента для показа: колонка целиком с карточками либо карточка с колонкой и индексом. */
type Ghost =
  | { kind: 'column'; column: Column; index: number }
  | { kind: 'card'; card: Card; columnId: string; index: number }

function ghostId(ghost: Ghost): string {
  return ghost.kind === 'column' ? ghost.column.id : ghost.card.id
}

function makeGhost(board: Board, id: string): Ghost | null {
  const columnIndex = board.columns.findIndex((column) => column.id === id)
  if (columnIndex >= 0) return { kind: 'column', column: board.columns[columnIndex], index: columnIndex }
  for (const column of board.columns) {
    const index = column.cards.findIndex((card) => card.id === id)
    if (index >= 0) return { kind: 'card', card: column.cards[index], columnId: column.id, index }
  }
  return null
}

/**
 * Колонки для показа: снимок сервера плюс копии удаляемых элементов, которых в снимке уже нет.
 * Если id ещё в снимке, рисуется версия снимка (переименование побеждает), дубля нет.
 */
function withGhosts(columns: Column[], ghosts: ReadonlyMap<string, Ghost>, leavingIds: ReadonlySet<string>): Column[] {
  if (ghosts.size === 0) return columns
  const present = new Set<string>()
  for (const column of columns) {
    present.add(column.id)
    for (const card of column.cards) present.add(card.id)
  }
  const active = [...ghosts.values()]
    .filter((ghost) => leavingIds.has(ghostId(ghost)) && !present.has(ghostId(ghost)))
    .sort((a, b) => a.index - b.index)
  if (active.length === 0) return columns

  const result = columns.map((column) => {
    const mine = active.filter((ghost) => ghost.kind === 'card' && ghost.columnId === column.id)
    if (mine.length === 0) return column
    const cards = [...column.cards]
    for (const ghost of mine) {
      if (ghost.kind === 'card') cards.splice(Math.min(ghost.index, cards.length), 0, ghost.card)
    }
    return { ...column, cards }
  })
  for (const ghost of active) {
    if (ghost.kind === 'column') result.splice(Math.min(ghost.index, result.length), 0, ghost.column)
  }
  return result
}

function findCard(board: Board, cardId: string | null): Card | null {
  if (cardId === null) return null
  for (const column of board.columns) {
    const card = column.cards.find((entry) => entry.id === cardId)
    if (card !== undefined) return card
  }
  return null
}

/** Положение элемента на доске: индекс колонки либо пара «колонка + индекс карточки». */
function elementPosition(board: Board, id: string): string {
  const columnIndex = board.columns.findIndex((column) => column.id === id)
  if (columnIndex >= 0) return `column:${columnIndex}`
  for (const column of board.columns) {
    const cardIndex = column.cards.findIndex((card) => card.id === id)
    if (cardIndex >= 0) return `card:${column.id}:${cardIndex}`
  }
  return 'absent'
}

function cardMove(board: Board, activeId: string, targetId: string): { columnId: string; index: number } | null {
  const from = board.columns.find((column) => column.cards.some((card) => card.id === activeId))
  if (from === undefined) return null
  const oldIndex = from.cards.findIndex((card) => card.id === activeId)

  const targetColumn = board.columns.find((column) => column.id === targetId)
  if (targetColumn !== undefined) {
    if (targetColumn.id === from.id && oldIndex === from.cards.length - 1) return null
    const index = targetColumn.id === from.id ? from.cards.length - 1 : targetColumn.cards.length
    return { columnId: targetColumn.id, index }
  }

  for (const column of board.columns) {
    const index = column.cards.findIndex((card) => card.id === targetId)
    if (index < 0) continue
    if (column.id === from.id && index === oldIndex) return null
    const adjusted = column.id === from.id && oldIndex < index ? index - 1 : index
    return { columnId: column.id, index: adjusted }
  }
  return null
}

function truncate(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text
}

export default Board
