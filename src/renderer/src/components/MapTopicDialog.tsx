import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { X } from 'lucide-react'
import { TOPIC_NAME_MAX_CHARS, topicColorToken, topicNameError } from '@shared/map-topics'
import type { TopicColor } from '@shared/types'
import { MapTopicSwatches } from './MapTopicSwatches'
import { useMap } from '../store/map'

const DEFAULT_COLOR: TopicColor = 'accent-dot'

// One panel for both sides of an assignment: the chain picks a topic, the hub edits itself.
export function MapTopicDialog() {
  const dialog = useMap((state) => state.dialog)
  const topics = useMap((state) => state.topics)
  const chainTopics = useMap((state) => state.chainTopics)
  const error = useMap((state) => state.error)
  const closeDialog = useMap((state) => state.closeDialog)
  const assignTopic = useMap((state) => state.assignTopic)
  const createTopic = useMap((state) => state.createTopic)
  const renameTopic = useMap((state) => state.renameTopic)
  const removeTopic = useMap((state) => state.removeTopic)
  const editing = dialog?.kind === 'topic' ? topics.find((topic) => topic.id === dialog.topicId) : undefined
  const [name, setName] = useState(editing?.name ?? '')
  const [color, setColor] = useState<TopicColor>(editing?.color ?? DEFAULT_COLOR)
  const [busy, setBusy] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    field.current?.focus()
  }, [])
  if (!dialog) return null

  const assignedId =
    dialog.kind === 'assign' ? chainTopics.find((link) => link.chainId === dialog.chainId)?.topicId ?? null : null
  const invalid = topicNameError(name)
  const run = (task: () => Promise<void>): void => {
    setBusy(true)
    void task().finally(() => setBusy(false))
  }
  const submitRename = (event: FormEvent): void => {
    event.preventDefault()
    if (dialog.kind !== 'topic' || invalid) return
    run(() => renameTopic(dialog.topicId, name, color))
  }
  const submitCreate = (event: FormEvent): void => {
    event.preventDefault()
    if (dialog.kind !== 'assign' || invalid) return
    run(() => createTopic(name, color, dialog.chainId))
  }
  const title = dialog.kind === 'topic' ? 'Topic' : 'Add to topic'
  const label = dialog.kind === 'topic' ? (editing?.name ?? '') : dialog.label
  const members = dialog.kind === 'topic' ? chainTopics.filter((link) => link.topicId === dialog.topicId).length : 0

  return (
    <div
      className="map-topic-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeDialog()
      }}
    >
      <div
        className="map-topic-dialog"
        role="dialog"
        aria-label={title}
        onKeyDown={(event) => {
          if (event.key === 'Escape') closeDialog()
        }}
      >
        <header className="map-topic-head">
          <span className="map-topic-title">{title}</span>
          <span className="map-topic-subject" title={label}>
            {label}
          </span>
          <button type="button" className="map-topic-close" aria-label="Close" onClick={closeDialog}>
            <X size={14} strokeWidth={1.5} />
          </button>
        </header>
        {dialog.kind === 'topic' ? (
          <form className="map-topic-form" onSubmit={submitRename}>
            <input
              ref={field}
              className="map-topic-input"
              value={name}
              maxLength={TOPIC_NAME_MAX_CHARS}
              aria-label="Topic name"
              onChange={(event) => setName(event.target.value)}
            />
            <MapTopicSwatches color={color} setColor={setColor} />
            <p className="map-topic-hint">
              {members === 1
                ? '1 chain attached. Deleting the topic only unlinks it.'
                : `${members} chains attached. Deleting the topic only unlinks them.`}
            </p>
            {invalid ? <p className="map-topic-error">{invalid}</p> : null}
            {error && !invalid ? <p className="map-topic-error">{error}</p> : null}
            <div className="map-topic-actions">
              <button type="submit" className="map-topic-save" disabled={busy || invalid !== null}>
                Save
              </button>
              <button
                type="button"
                className="map-topic-delete"
                disabled={busy}
                onClick={() => run(() => removeTopic(dialog.topicId))}
              >
                Delete topic
              </button>
            </div>
          </form>
        ) : (
          <>
            {topics.length > 0 ? (
              <ul className="map-topic-options">
                {assignedId ? (
                  <li>
                    <button type="button" className="map-topic-option" onClick={() => run(() => assignTopic(dialog.chainId, null))}>
                      No topic
                    </button>
                  </li>
                ) : null}
                {topics.map((topic) => (
                  <li key={topic.id}>
                    <button
                      type="button"
                      className="map-topic-option"
                      data-current={topic.id === assignedId ? '1' : undefined}
                      style={{ '--map-topic-color': topicColorToken(topic.color) } as CSSProperties}
                      onClick={() => run(() => assignTopic(dialog.chainId, topic.id === assignedId ? null : topic.id))}
                    >
                      <span className="map-topic-dot" aria-hidden="true" />
                      <span className="map-topic-option-name">{topic.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <form className="map-topic-form" onSubmit={submitCreate}>
              <input
                ref={field}
                className="map-topic-input"
                value={name}
                maxLength={TOPIC_NAME_MAX_CHARS}
                placeholder="New topic"
                aria-label="New topic name"
                onChange={(event) => setName(event.target.value)}
              />
              <MapTopicSwatches color={color} setColor={setColor} />
              {invalid && name !== '' ? <p className="map-topic-error">{invalid}</p> : null}
              {error ? <p className="map-topic-error">{error}</p> : null}
              <div className="map-topic-actions">
                <button type="submit" className="map-topic-save" disabled={busy || invalid !== null}>
                  {topics.length === 0 ? 'Create topic' : 'Create and add'}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  )
}
