import { useEffect, useRef } from 'react'
import { useNotebook } from '../store/notebook'
import { useTodayKey } from './today'

// A day view left open while the clock rolls keeps typing into the day that just ended, and the carry
// engine then copies those rows forward onto today as though they had waited a day. So when the day on
// screen stops being today, follow the clock. It only ever moves the view the clock outran: a day the
// person opened on purpose is never the day that just ended, so it stays where they left it.
export function useDayRollover(): void {
  const today = useTodayKey()
  const ended = useRef(today)

  useEffect(() => {
    const previous = ended.current
    ended.current = today
    // Only a clock that moved ahead leaves a day behind. A rewind — a time zone change, a
    // corrected clock — has outrun nothing, so it must not drag an open view with it.
    if (previous >= today) return
    const state = useNotebook.getState()
    if (state.currentDate !== previous) return
    void state.goToDate(today)
  }, [today])
}
