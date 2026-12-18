import { earlierSearchIsOpen } from './earlier-search'
import { getThemeUi } from './theme-engine'
import { useAiSettings } from '../store/ai-settings'
import { completeIsOpen } from '../store/brief-complete'
import { useIdeas } from '../store/ideas'
import { statusMenuIsOpen } from '../store/status-menu'

function commandKey(event: KeyboardEvent): boolean {
  const mac = /Mac/i.test(navigator.userAgent)
  return mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
}

// A panel that owns the keyboard takes Cmd/Ctrl+I away from the backlog shortcut, so the key the
// person is already using keeps doing what it was doing.
function capturesKeys(): boolean {
  return (
    useAiSettings.getState().open ||
    getThemeUi().open ||
    earlierSearchIsOpen() ||
    completeIsOpen() ||
    statusMenuIsOpen()
  )
}

export function installIdeasShortcut(): () => void {
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.isComposing || event.key === 'Process' || event.repeat) return
    if (event.key.toLowerCase() !== 'i' || event.altKey || event.shiftKey || !commandKey(event)) return
    if (capturesKeys()) return
    // It fires inside a task field on purpose, where the same key would otherwise italicise.
    event.preventDefault()
    event.stopPropagation()
    useIdeas.getState().toggle()
  }
  document.addEventListener('keydown', onKeyDown, true)
  return () => document.removeEventListener('keydown', onKeyDown, true)
}
