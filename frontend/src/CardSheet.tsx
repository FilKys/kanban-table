import { useEffect, useState } from 'react'
import { ALFA_ID, BETA_ID, apiSend, apiSendJson, assigneeName, type Card, type Label } from './api'

type Status = { kind: 'idle' } | { kind: 'saving' } | { kind: 'error'; message: string }

type CardSheetProps = {
  card: Card
  labels: Label[]
  onClose: () => void
  /** Сервер вернул новую карточку — доска показывает то, что вернул сервер. */
  onCard: (card: Card) => void
  /** Удаление с плиты: первый клик «Удалить» только спрашивает подтверждение. */
  onDeleteCard: (cardId: string) => Promise<void>
}

function CardSheet({ card: initialCard, labels, onClose, onCard, onDeleteCard }: CardSheetProps) {
  const [card, setCard] = useState(initialCard)
  const [title, setTitle] = useState(initialCard.title)
  const [description, setDescription] = useState(initialCard.description)
  const [assigneeId, setAssigneeId] = useState<string | null>(initialCard.assigneeId)
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  // Карточка удалена: плита закрывается сама (доска под ней уберёт её и по своему состоянию).
  const [deleted, setDeleted] = useState(false)

  // Открытая плита держит фокус: закрытие — Escape.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // После успешного удаления плиты больше нет.
  if (deleted) return null

  async function save() {
    setStatus({ kind: 'saving' })
    try {
      const patch: { title?: string; description?: string; assigneeId?: string | null } = {}
      if (title.trim() !== '' && title !== card.title) patch.title = title
      if (description !== card.description) patch.description = description
      if (assigneeId !== card.assigneeId) patch.assigneeId = assigneeId
      if (Object.keys(patch).length === 0) {
        onClose()
        return
      }
      const updated = await apiSendJson<Card>('PATCH', `/api/cards/${card.id}`, patch)
      setCard(updated)
      setTitle(updated.title)
      setDescription(updated.description)
      setAssigneeId(updated.assigneeId)
      onCard(updated)
      setStatus({ kind: 'idle' })
    } catch (error) {
      setStatus({ kind: 'error', message: error instanceof Error ? error.message : 'Сервер недоступен' })
    }
  }

  async function toggleLabel(labelId: string, attached: boolean) {
    setStatus({ kind: 'saving' })
    try {
      if (attached) {
        await apiSend('DELETE', `/api/cards/${card.id}/labels/${labelId}`)
        setCard((current) => ({ ...current, labelIds: current.labelIds.filter((id) => id !== labelId) }))
        onCard({ ...card, labelIds: card.labelIds.filter((id) => id !== labelId) })
      } else {
        await apiSend('POST', `/api/cards/${card.id}/labels`, { labelId })
        setCard((current) =>
          current.labelIds.includes(labelId)
            ? current
            : { ...current, labelIds: [...current.labelIds, labelId] },
        )
        onCard({
          ...card,
          labelIds: card.labelIds.includes(labelId) ? card.labelIds : [...card.labelIds, labelId],
        })
      }
      setStatus({ kind: 'idle' })
    } catch (error) {
      setStatus({ kind: 'error', message: error instanceof Error ? error.message : 'Сервер недоступен' })
    }
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <section
        className="sheet-plate"
        role="dialog"
        aria-modal="true"
        aria-label={`Карточка ${card.title}`}
        onClick={(event) => event.stopPropagation()}
      >
        <h3 className="sheet-title">{card.title}</h3>
        <label className="field-label" htmlFor="sheet-title">
          Название
        </label>
        <input id="sheet-title" className="field" value={title} onChange={(event) => setTitle(event.target.value)} />
        <label className="field-label" htmlFor="sheet-description">
          Описание
        </label>
        <textarea
          id="sheet-description"
          className="field sheet-description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
        <label className="field-label" htmlFor="sheet-assignee">
          Исполнитель
        </label>
        <select
          id="sheet-assignee"
          className="field"
          value={assigneeId ?? ''}
          onChange={(event) => setAssigneeId(event.target.value === '' ? null : event.target.value)}
        >
          <option value="">Никто</option>
          <option value={ALFA_ID}>Альфа</option>
          <option value={BETA_ID}>Бета</option>
        </select>

        <p className="field-label">Метки</p>
        <ul className="sheet-labels">
          {labels.map((label) => {
            const attached = card.labelIds.includes(label.id)
            return (
              <li key={label.id}>
                <button
                  type="button"
                  className={`label-chip chip-${label.color} ${attached ? 'chip-on' : 'chip-off'}`}
                  aria-pressed={attached}
                  onClick={() => void toggleLabel(label.id, attached)}
                >
                  {label.name}
                </button>
              </li>
            )
          })}
          {labels.length === 0 && <li className="empty-note">Метки не заданы</li>}
        </ul>

        {status.kind === 'error' && (
          <p className="banner banner-error" role="status">
            {status.message}
          </p>
        )}
        {/* Удаление только с плиты: первый клик показывает вопрос, DELETE уходит после «Подтвердить». */}
        {confirmingDelete ? (
          <div className="sheet-confirm">
            <span className="sheet-confirm-question">Удалить карточку?</span>
            <button
              className="quiet-button"
              type="button"
              disabled={status.kind === 'saving'}
              onClick={() => {
                setStatus({ kind: 'saving' })
                // Вопрос не прячем на всё окно DELETE: при отказе он остаётся, плита показывает отказ.
                void onDeleteCard(card.id)
                  .then(() => {
                    setStatus({ kind: 'idle' })
                    // Успех — плита закрывается: и сама, и через доску (карточки на ней больше нет).
                    setDeleted(true)
                    onClose()
                  })
                  .catch((error: unknown) => {
                    // Плита остаётся открытой, карточка на месте — показываем отказ.
                    setStatus({ kind: 'error', message: error instanceof Error ? error.message : 'Сервер недоступен' })
                  })
              }}
            >
              Подтвердить
            </button>
            <button className="quiet-button" type="button" onClick={() => setConfirmingDelete(false)}>
              Отмена
            </button>
          </div>
        ) : (
          <div className="sheet-actions">
            <button className="primary-button" type="button" disabled={status.kind === 'saving'} onClick={() => void save()}>
              Сохранить
            </button>
            <button
              className="quiet-button sheet-delete-button"
              type="button"
              onClick={() => setConfirmingDelete(true)}
            >
              Удалить
            </button>
            <button className="quiet-button" type="button" onClick={onClose}>
              Закрыть
            </button>
          </div>
        )}
        <p className="demo-hint">Исполнитель: {assigneeName(card.assigneeId) === '' ? 'никто' : assigneeName(card.assigneeId)}</p>
      </section>
    </div>
  )
}
export default CardSheet
