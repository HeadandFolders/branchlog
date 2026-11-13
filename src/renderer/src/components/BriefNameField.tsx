import { useState } from 'react'
import { BRIEF_NAME_MAX_CHARS } from '@shared/ai-briefs'

interface Props {
  name: string
  disabled: boolean
  save: (name: string) => Promise<void>
}

// The file keeps its own name on disk; this name is the only part of a brief a person owns, so the row
// holds a field rather than a label. While a write is in flight the field shows the name that is stored,
// so a name the app refuses — blank, taken, something an @ could not answer to — is simply still the old
// one, and never a claim about the notebook that did not land.
export function BriefNameField({ name, disabled, save }: Props) {
  const [draft, setDraft] = useState<string | null>(null)

  const commit = async (): Promise<void> => {
    const typed = draft
    setDraft(null)
    if (typed === null) return
    const trimmed = typed.trim()
    if (trimmed === name) return
    await save(trimmed)
  }

  return (
    <input
      className="briefs-item-name"
      type="text"
      data-brief-name="true"
      aria-label="Project name"
      maxLength={BRIEF_NAME_MAX_CHARS}
      value={draft ?? name}
      disabled={disabled}
      spellCheck={false}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        void commit()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          event.stopPropagation()
          void commit()
          return
        }
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          setDraft(null)
          event.currentTarget.blur()
        }
      }}
    />
  )
}
