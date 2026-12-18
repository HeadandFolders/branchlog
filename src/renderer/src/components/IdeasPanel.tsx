import { useEffect, useLayoutEffect, useRef, useState, type DragEvent as ReactDragEvent } from 'react'
import { Apple, Axe, GripVertical, X } from 'lucide-react'
import { localDateKey } from '@shared/dates'
import type { IdeaEntry } from '@shared/types'
import { dayLabel } from '../lib/day-label'
import { startIdeaDrag } from '../lib/idea-drop'
import { TASK_ACTION_ICON } from './TaskActionButton'
import { useDeleteNotice } from '../store/delete-notice'
import { filterIdeas, useIdeas } from '../store/ideas'

interface IdeaCardProps {
  idea: IdeaEntry
  today: string
}

function IdeaCard({ idea, today }: IdeaCardProps) {
  const textRef = useRef<HTMLDivElement>(null)
  const [editing, setEditing] = useState(false)
  const rename = useIdeas((state) => state.rename)
  const remove = useIdeas((state) => state.remove)

  // The card owns the text, so the field is written once by React on the way in and read by the
  // store on the way out — the same shape a task row on the page uses.
  useLayoutEffect(() => {
    const element = textRef.current
    if (!element || editing || element.textContent === idea.text) return
    element.textContent = idea.text
  }, [editing, idea.text])

  return (
    <article
      className="idea-card"
      draggable
      onDragStart={(event: ReactDragEvent<HTMLElement>) => startIdeaDrag(event, idea.id)}
    >
      <GripVertical aria-hidden="true" size={14} strokeWidth={1.5} className="idea-grip shrink-0" />
      <div className="idea-body">
        <div
          ref={textRef}
          className="idea-text"
          role="textbox"
          aria-label="Idea"
          tabIndex={0}
          draggable={false}
          contentEditable="plaintext-only"
          suppressContentEditableWarning
          onFocus={() => setEditing(true)}
          onBlur={(event) => {
            setEditing(false)
            const text = event.currentTarget.textContent ?? ''
            if (text !== idea.text) rename(idea.id, text)
          }}
          onInput={(event) => rename(idea.id, event.currentTarget.textContent ?? '')}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              event.currentTarget.blur()
            }
          }}
        />
        <p className="idea-meta">
          <span>{dayLabel(idea.dateCreated, today)}</span>
        </p>
        {idea.contextNote ? <p className="idea-note">{idea.contextNote}</p> : null}
      </div>
      <button
        type="button"
        className="task-action idea-delete"
        aria-label="Delete idea"
        title="Delete idea"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => remove(idea.id)}
      >
        <Axe {...TASK_ACTION_ICON} />
      </button>
    </article>
  )
}

export function IdeasPanel() {
  const open = useIdeas((state) => state.open)
  const blocked = useIdeas((state) => state.blocked)
  const query = useIdeas((state) => state.query)
  const entries = useIdeas((state) => state.entries)
  const error = useIdeas((state) => state.error)
  const pendingUndo = useIdeas((state) => state.pendingUndo)
  const setQuery = useIdeas((state) => state.setQuery)
  const hide = useIdeas((state) => state.hide)
  const undoRemove = useIdeas((state) => state.undoRemove)
  const searchRef = useRef<HTMLInputElement>(null)
  const notice = useDeleteNotice()
  const shown = filterIdeas(entries, query)
  const today = localDateKey()

  useEffect(() => {
    if (!open) return
    searchRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      hide()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, hide])

  return (
    <>
      {open ? <div className="ideas-scrim" onPointerDown={hide} /> : null}
      <aside
        className="ideas-panel"
        data-open={open ? 'true' : 'false'}
        aria-label="Idea backlog"
        inert={!open}
      >
        <header className="ideas-head">
          <h2 className="ideas-title">
            <Apple size={14} strokeWidth={1.5} aria-hidden="true" />
            Ideas
            <span className="ideas-count">{entries.length}</span>
          </h2>
          <button
            type="button"
            className="task-action"
            aria-label="Close the idea backlog"
            title="Close the idea backlog"
            onClick={hide}
          >
            <X {...TASK_ACTION_ICON} />
          </button>
        </header>
        <input
          ref={searchRef}
          className="ideas-search"
          type="search"
          placeholder="Search ideas"
          aria-label="Search ideas"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <div className="ideas-list">
          {shown.map((idea) => (
            <IdeaCard key={idea.id} idea={idea} today={today} />
          ))}
          {shown.length === 0 ? (
            <p className="ideas-empty">
              {entries.length === 0
                ? 'Mark a task with the apple to park an idea here.'
                : 'No idea matches that search.'}
            </p>
          ) : null}
          {error ? <p className="ideas-empty">{error}</p> : null}
        </div>
        {notice && pendingUndo ? (
          <p className="idea-undo" role="status">
            Deleted from the backlog.{' '}
            <button type="button" onClick={undoRemove}>
              Undo
            </button>
          </p>
        ) : null}
      </aside>
      {open && blocked ? (
        <p className="ideas-cue" role="status">
          An idea can only land on today.
        </p>
      ) : null}
    </>
  )
}
