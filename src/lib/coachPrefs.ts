// Coach tips (move feedback, threat hints, card counter, GO/STOP advice) can
// be switched off for practice without help. Remembered per device; every
// component reading it re-renders when it changes.
import { useSyncExternalStore } from 'react'

const KEY = 'gostop-coach'
const listeners = new Set<() => void>()

function read(): boolean {
  try { return localStorage.getItem(KEY) !== 'off' } catch { return true }
}

let enabled = read()

export function setCoachEnabled(on: boolean): void {
  enabled = on
  try { localStorage.setItem(KEY, on ? 'on' : 'off') } catch { /* ignore */ }
  listeners.forEach(l => l())
}

export function useCoachEnabled(): boolean {
  return useSyncExternalStore(
    l => { listeners.add(l); return () => listeners.delete(l) },
    () => enabled,
  )
}
