// Who is who at the table: one emoji and one colour per participant, so every
// AI opponent is recognisable at a glance in its row, the move toast, the
// timeline and the results. Participant ids: 0 = you, 1–3 = AI 1–3.
// (Class names are spelled out in full so Tailwind keeps them.)

export interface ParticipantStyle {
  emoji: string
  accent: string   // score / name colour
  label: string    // row title colour
  glow: string     // box-shadow while it is this player's turn
}

const STYLES: ParticipantStyle[] = [
  { emoji: '👤', accent: 'text-blue-300', label: 'text-blue-300/90', glow: '0 0 0 2px rgba(147,197,253,0.7), 0 0 20px rgba(147,197,253,0.25)' },
  { emoji: '🤖', accent: 'text-red-300', label: 'text-red-400/90', glow: '0 0 0 2px rgba(248,113,113,0.7), 0 0 20px rgba(248,113,113,0.25)' },
  { emoji: '🦊', accent: 'text-orange-300', label: 'text-orange-400/90', glow: '0 0 0 2px rgba(251,146,60,0.7), 0 0 20px rgba(251,146,60,0.25)' },
  { emoji: '🐯', accent: 'text-violet-300', label: 'text-violet-400/90', glow: '0 0 0 2px rgba(167,139,250,0.7), 0 0 20px rgba(167,139,250,0.25)' },
]

export function participantStyle(id: number): ParticipantStyle {
  return STYLES[id] ?? STYLES[1]
}

/** "You", "AI" — or "AI 2" once there is more than one AI in the session */
export function participantName(id: number, participants: number, t: (key: string) => string): string {
  if (id === 0) return t('you')
  return participants > 2 ? `${t('aiLabel')} ${id}` : t('aiLabel')
}

/** Emoji + name, e.g. "🦊 AI 2" */
export function participantLabel(id: number, participants: number, t: (key: string) => string): string {
  return `${participantStyle(id).emoji} ${participantName(id, participants, t)}`
}

// Number of AI opponents picked on the title screen, remembered per device
const KEY = 'gostop-opponents'

export function savedOpponents(): number {
  try {
    const n = Number(localStorage.getItem(KEY))
    return n >= 1 && n <= 3 ? n : 1
  } catch {
    return 1
  }
}

export function saveOpponents(n: number): void {
  try { localStorage.setItem(KEY, String(n)) } catch { /* ignore */ }
}
