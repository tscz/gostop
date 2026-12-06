import type { Card } from './cards'

// ═══════════════════════════════════════════════════════════════
// GAME PHASE
// ═══════════════════════════════════════════════════════════════
export const GamePhase = {
  SELECT: 'select',
  GOSTOP: 'goStop',
  GAME_OVER: 'gameOver',
  CHOOSE_MATCH: 'choose_match',
} as const

export type GamePhase = (typeof GamePhase)[keyof typeof GamePhase]

// ═══════════════════════════════════════════════════════════════
// SCORE BREAKDOWN
// ═══════════════════════════════════════════════════════════════
export interface ScoreBreakdown {
  key: string
  emoji: string
  label: string
  pts: number
  cards?: Card[]
  n?: number  // count or multiplier shown in the label (띠 6, GO ×2, …)
  from?: number  // participant id of the loser a penalty line is charged to (3+ players)
}

// ═══════════════════════════════════════════════════════════════
// MOVE EXPLANATION
// ═══════════════════════════════════════════════════════════════
export interface MoveExplanation {
  lines: string[]
  quality: 'excellent' | 'good' | 'ok' | 'poor' | 'neutral'
  delta: number
  newPts: number
  who: number  // seat index of the mover (0 = you)
  review?: MoveReview  // the coach's rating of your card choice (your moves only)
}

// ═══════════════════════════════════════════════════════════════
// MOVE REVIEW — your card compared with the best option (coach)
// ═══════════════════════════════════════════════════════════════
export interface MoveReview {
  verdict: 'good' | 'ok' | 'better'
  text: string
  gap: number   // how much better the best option was (0 = yours was best)
  best: number  // id of the best card to play
}

// ═══════════════════════════════════════════════════════════════
// PENDING CHOOSE
// ═══════════════════════════════════════════════════════════════
export interface PendingChoose {
  played: Card
  matches: Card[]
}

// ═══════════════════════════════════════════════════════════════
// PENDING POKTAN
// ═══════════════════════════════════════════════════════════════
export interface PendingPoktan {
  handCards: Card[]   // the 3 hand cards of same month
  fieldCard: Card     // the 1 matching field card
}

// ═══════════════════════════════════════════════════════════════
// PENDING SHAKE (흔들기)
// ═══════════════════════════════════════════════════════════════
export interface PendingShake {
  handCards: Card[]   // the 3 hand cards of same month (no field card)
}

// ═══════════════════════════════════════════════════════════════
// SEAT — one player at the table
// Seat 0 is always you; seats 1… are the AI opponents. `id` names the
// participant (0 = you, 1–3 = AI 1–3): with four participants one AI sits
// out each round, so seat index and id can differ.
// ═══════════════════════════════════════════════════════════════
export interface Seat {
  id: number
  hand: Card[]
  captured: Card[]
  score: number
  breakdown: ScoreBreakdown[]
  goCount: number
  scoreAtLastGo: number    // score when GO was last called
  shakeCount: number
  shakenMonths: number[]   // months already shaken this round (once each)
  skips: number            // post-poktan bonus draws left
  poktans: number          // 폭탄 declared this round (each doubles a win)
  ppeoks: number           // 뻑 made this round (the third wins: 3뻑)
}

export const HUMAN = 0

// ═══════════════════════════════════════════════════════════════
// GAME STATE
// ═══════════════════════════════════════════════════════════════
export interface GameState {
  players: Seat[]
  sittingOut: number | null   // participant id sitting out this round (4 participants)
  field: Card[]
  drawPile: Card[]
  turn: number                // seat index of the player to move
  phase: GamePhase
  lastExp: MoveExplanation | null
  history: MoveExplanation[]
  pendingChoose: PendingChoose | null
  pendingPoktan: PendingPoktan | null   // for the seat that moves next
  pendingShake: PendingShake[]          // only ever offered to you
  ppeokBy: Record<number, number>       // month → seat that made the 뻑 still on the field
  message: string
  winner: number | null                 // seat index
  _hadTwoMatches: boolean
  // #9 — nagari
  isNagari: boolean
  nagariMultiplier: number  // ×1 normally; doubles with each consecutive nagari
  // Why the round ended — drives the result panel copy
  endReason: 'stop' | 'aiStop' | 'natural' | 'instant' | 'threePpeok' | null
}

// ═══════════════════════════════════════════════════════════════
// SESSION STATE — persists across rounds
// ═══════════════════════════════════════════════════════════════
export interface RoundResult {
  round: number
  winner: number | null  // participant id
  score: number                   // the winner's score
  isNagari: boolean
}

export interface SessionState {
  participants: number   // 2–4 (you + 1–3 AI)
  round: number
  totals: number[]       // by participant id
  rounds: RoundResult[]
  nagariMultiplier: number  // pending multiplier to carry into next game
  leader: number            // participant id who leads the next round (the last winner)
}
