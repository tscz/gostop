// Test kit: the two-player view of the game state ("you" vs one AI), as the
// engine stored it before it supported 3+ players. The older rule tests are
// written against this flat shape; they go through these wrappers so every
// one of them still checks the two-player rules unchanged on the seat-based
// engine. New tests should use the engine (players[]) directly.
import * as rules from '../core/rules'
import { HUMAN } from '../core/gameState'
import type { Card } from '../core/cards'
import type { GameState, MoveExplanation, PendingShake, ScoreBreakdown, Seat } from '../core/gameState'

type Who = 'player' | 'ai'
export type LegacyExplanation = Omit<MoveExplanation, 'who'> & { who: Who }

export interface LegacyState extends Omit<GameState, 'players' | 'sittingOut' | 'turn' | 'winner' | 'lastExp' | 'history' | 'ppeokBy'> {
  ppeokBy?: GameState['ppeokBy']
  /** Seat fields the flat view has no names for (AI GO/shake, poktans, 뻑 count), kept across a round trip */
  _seats?: [Partial<Seat>, Partial<Seat>]
  playerHand: Card[]
  aiHand: Card[]
  playerCaptured: Card[]
  aiCaptured: Card[]
  playerScore: number
  aiScore: number
  playerBreakdown: ScoreBreakdown[]
  aiBreakdown: ScoreBreakdown[]
  turn: Who
  winner: Who | null
  lastExp: LegacyExplanation | null
  history: LegacyExplanation[]
  goCount: number
  scoreAtLastGo: number
  shakeCount: number
  shakenMonths: number[]
  poktanSkipsRemaining: number
  aiPoktanSkipsRemaining: number
}

const who = (seat: number): Who => (seat === HUMAN ? 'player' : 'ai')
const seatOf = (w: Who): number => (w === 'player' ? 0 : 1)
const expOut = (e: MoveExplanation): LegacyExplanation => ({ ...e, who: who(e.who) })
const expIn = (e: LegacyExplanation): MoveExplanation => ({ ...e, who: seatOf(e.who) })

export function toFlat(s: GameState): LegacyState {
  if (s.players.length !== 2) throw new Error('toFlat: two-player states only')
  const [p, a] = s.players
  const { players: _p, sittingOut: _s, ...rest } = s
  return {
    ...rest,
    playerHand: p.hand, aiHand: a.hand,
    playerCaptured: p.captured, aiCaptured: a.captured,
    playerScore: p.score, aiScore: a.score,
    playerBreakdown: p.breakdown, aiBreakdown: a.breakdown,
    goCount: p.goCount, scoreAtLastGo: p.scoreAtLastGo,
    shakeCount: p.shakeCount, shakenMonths: p.shakenMonths,
    poktanSkipsRemaining: p.skips, aiPoktanSkipsRemaining: a.skips,
    turn: who(s.turn),
    winner: s.winner === null ? null : who(s.winner),
    _seats: [
      { poktans: p.poktans, ppeoks: p.ppeoks },
      { goCount: a.goCount, scoreAtLastGo: a.scoreAtLastGo, shakeCount: a.shakeCount, shakenMonths: a.shakenMonths, poktans: a.poktans, ppeoks: a.ppeoks },
    ],
    lastExp: s.lastExp && expOut(s.lastExp),
    history: s.history.map(expOut),
  }
}

export function fromFlat(f: LegacyState): GameState {
  const {
    playerHand, aiHand, playerCaptured, aiCaptured, playerScore, aiScore, playerBreakdown, aiBreakdown,
    goCount, scoreAtLastGo, shakeCount, shakenMonths, poktanSkipsRemaining, aiPoktanSkipsRemaining,
    turn, winner, lastExp, history, ppeokBy, _seats, ...rest
  } = f
  const player: Seat = {
    id: 0, hand: playerHand, captured: playerCaptured, score: playerScore, breakdown: playerBreakdown,
    goCount, scoreAtLastGo, shakeCount, shakenMonths, skips: poktanSkipsRemaining,
    poktans: 0, ppeoks: 0, ..._seats?.[0],
  }
  const ai: Seat = {
    id: 1, hand: aiHand, captured: aiCaptured, score: aiScore, breakdown: aiBreakdown,
    goCount: 0, scoreAtLastGo: 0, shakeCount: 0, shakenMonths: [], skips: aiPoktanSkipsRemaining,
    poktans: 0, ppeoks: 0, ..._seats?.[1],
  }
  return {
    ...rest,
    players: [player, ai],
    sittingOut: null,
    turn: seatOf(turn),
    winner: winner === null ? null : seatOf(winner),
    ppeokBy: ppeokBy ?? {},
    lastExp: lastExp && expIn(lastExp),
    history: history.map(expIn),
  }
}

// The two-player move functions as they used to be called: `isAI` names the mover
const as = (s: LegacyState, isAI: boolean): GameState => ({ ...fromFlat(s), turn: isAI ? 1 : 0 })

export function applyTurn(s: LegacyState, played: Card, isAI: boolean, t: (k: string) => string, chosenMatch?: Card): LegacyState {
  return toFlat(rules.applyTurn(as(s, isAI), played, t, chosenMatch))
}
export function applyPoktan(s: LegacyState, isAI: boolean, t: (k: string) => string): LegacyState {
  return toFlat(rules.applyPoktan(as(s, isAI), t))
}
export function applySkipTurn(s: LegacyState, t: (k: string) => string, isAI = false): LegacyState {
  return toFlat(rules.applySkipTurn(as(s, isAI), t))
}
export function applyShake(s: LegacyState, shake: PendingShake, t: (k: string) => string): LegacyState {
  return toFlat(rules.applyShake(fromFlat(s), shake, t))
}

export const { detectPoktan, detectShake } = rules
