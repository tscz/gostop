// ═══════════════════════════════════════════════════════════════
// PRACTICE PUZZLES (#22) — one prepared position, one goal, one move.
// The move is played by the real rules engine, so what happens on the
// table (and the coach lines) is exactly what would happen in a game.
// Texts: pz_<id>_title / _goal / _hint / _why in the translation files.
// ═══════════════════════════════════════════════════════════════
import { DECK } from './cards'
import { calcScore } from './scoring'
import { GamePhase, HUMAN } from './gameState'
import { applyTurn, applyPoktan, applyShake, detectPoktan, detectShake, emptySeat } from './rules'
import type { Card } from './cards'
import type { GameState } from './gameState'

export type PuzzleAction =
  | { kind: 'play'; card: number; match?: number }
  | { kind: 'poktan' } | { kind: 'shake' } | { kind: 'go' } | { kind: 'stop' }

export interface Puzzle {
  id: string
  topic: string             // short tag shown on the list: 쪽, 따닥, 뻑 …
  hand: number[]
  field: number[]
  pile?: number[]           // top first; the top card is shown when `showPile`
  showPile?: boolean
  mine?: number[]           // your captured cards
  theirs?: number[]         // the opponent's captured cards
  ppeokBy?: Record<number, number>
  goStop?: boolean          // the position is a GO/STOP decision
  /** Is this move a solution? */
  solves: (a: PuzzleAction) => boolean
  /** Coach line the engine produces for the solution (checked by the tests) */
  expectKey?: string
}

const play = (card: number, match?: number) => (a: PuzzleAction) =>
  a.kind === 'play' && a.card === card && (match === undefined || a.match === match)

export const PUZZLES: Puzzle[] = [
  {
    // March junk has no match, but the pile shows the other March junk
    id: 'chok', topic: '쪽', hand: [11, 15], field: [21, 26], pile: [12], showPile: true, theirs: [7, 8],
    solves: play(11), expectKey: 'coachChok',
  },
  {
    // Jan junk matches two Jan cards and the pile turns up the 4th Jan
    id: 'ttadak', topic: '따닥', hand: [3, 22], field: [1, 2, 25], pile: [4], showPile: true, theirs: [7, 8],
    solves: a => a.kind === 'play' && a.card === 3, expectKey: 'coachTtadak',
  },
  {
    // Mar bright + Mar junk on the field + Mar junk from the pile = 뻑; June takes two pairs instead
    id: 'avoidPpeok', topic: '뻑', hand: [9, 22], field: [11, 21], pile: [12], showPile: true,
    solves: play(22),
  },
  {
    // The opponent's 뻑 of May lies on the field: the 4th May card takes it all
    id: 'ppeokTake', topic: '뻑 먹기', hand: [20, 31], field: [17, 18, 19, 30], pile: [40], ppeokBy: { 5: 1 }, theirs: [7, 8],
    solves: play(20), expectKey: 'coachPpeokTake',
  },
  {
    // Take the March junk with the bright, the pile May card takes the last one: field cleared
    id: 'sweep', topic: '싹쓸이', hand: [9, 25], field: [11, 19], pile: [20], showPile: true, theirs: [7, 8],
    solves: play(9), expectKey: 'coachSweep',
  },
  {
    id: 'poktan', topic: '폭탄', hand: [33, 34, 35, 2], field: [36, 5], pile: [10], theirs: [7, 8],
    solves: a => a.kind === 'poktan', expectKey: 'poktanDone',
  },
  {
    id: 'shake', topic: '흔들기', hand: [37, 38, 39, 3], field: [1, 21], pile: [10],
    solves: a => a.kind === 'shake', expectKey: 'shakeDone',
  },
  {
    // The opponent holds two 고도리 birds; the August geese are on the field
    id: 'blockGodori', topic: '고도리', hand: [31, 11], field: [30, 12], pile: [40], theirs: [5, 13],
    solves: play(31),
  },
  {
    // Two January cards to choose from: the ribbon completes your 홍단
    id: 'chooseHongdan', topic: '홍단', hand: [3, 26], field: [1, 2, 25], pile: [40], mine: [6, 10],
    solves: play(3, 2),
  },
  {
    // 8 points, the opponent needs only 2 more, 3 cards left in hand
    id: 'stop', topic: 'STOP', goStop: true, hand: [14, 15, 16], field: [27],
    mine: [1, 9, 29, 5, 13, 30, 3, 4, 7, 8, 11, 12], theirs: [2, 6, 10, 18, 22, 47],
    solves: a => a.kind === 'stop',
  },
  {
    // 8 points, the opponent has nothing, 6 cards left in hand
    id: 'go', topic: 'GO', goStop: true, hand: [14, 15, 16, 17, 18, 19], field: [27],
    mine: [1, 9, 29, 5, 13, 30, 3, 4, 7, 8, 11, 12], theirs: [20],
    solves: a => a.kind === 'go',
  },
]

const card = (id: number): Card => DECK.find(c => c.id === id)!

/** Cards no part of the puzzle uses, from months it doesn't use (no accidental matches) */
function filler(p: Puzzle, count: number): Card[] {
  const used = [...p.hand, ...p.field, ...(p.pile ?? []), ...(p.mine ?? []), ...(p.theirs ?? [])]
  const months = new Set(used.map(id => card(id).month))
  return DECK.filter(c => !used.includes(c.id) && !months.has(c.month)).slice(0, count)
}

function rest(p: Puzzle, spare: Card[]): Card[] {
  const used = new Set([...p.hand, ...p.field, ...(p.pile ?? []), ...(p.mine ?? []), ...(p.theirs ?? []), ...spare.map(c => c.id)])
  return DECK.filter(c => !used.has(c.id))
}

/** The position as a two-player game state, you to move */
export function puzzleState(p: Puzzle): GameState {
  const spare = filler(p, 8)
  const hand = p.hand.map(card)
  const field = p.field.map(card)
  const seat = (id: number, h: Card[], ids: number[] = []) => {
    const captured = ids.map(card)
    const { points, breakdown } = calcScore(captured)
    return { ...emptySeat(id, h), captured, score: points, breakdown }
  }
  return {
    players: [seat(0, hand, p.mine), seat(1, spare.slice(0, 4), p.theirs)],
    sittingOut: null,
    field,
    // The rest of the deck lies under the puzzle's pile cards
    drawPile: [...(p.pile ?? []).map(card), ...spare.slice(4), ...rest(p, spare)],
    turn: HUMAN,
    phase: p.goStop ? GamePhase.GOSTOP : GamePhase.SELECT,
    lastExp: null,
    history: [],
    pendingChoose: null,
    pendingPoktan: p.goStop ? null : detectPoktan(hand, field),
    pendingShake: p.goStop ? [] : detectShake(hand, field),
    ppeokBy: { ...p.ppeokBy },
    message: '',
    winner: null,
    _hadTwoMatches: false,
    isNagari: false,
    nagariMultiplier: 1,
    endReason: null,
  }
}

export interface PuzzleResult {
  solved: boolean
  state: GameState      // the position after the move (unchanged for GO/STOP)
  lines: string[]       // the engine's explanation of the move
}

export function playPuzzle(p: Puzzle, a: PuzzleAction, t: (key: string) => string): PuzzleResult {
  const s = puzzleState(p)
  let next = s
  if (a.kind === 'play') {
    const c = card(a.card)
    const matches = s.field.filter(f => f.month === c.month)
    const chosen = matches.length === 2 ? card(a.match ?? matches[0].id) : undefined
    next = applyTurn(s, c, t, chosen)
  } else if (a.kind === 'poktan' && s.pendingPoktan) {
    next = applyPoktan(s, t)
  } else if (a.kind === 'shake' && s.pendingShake.length) {
    next = applyShake(s, s.pendingShake[0], t)
  }
  return { solved: p.solves(a), state: next, lines: next.lastExp?.lines ?? [] }
}

// Solved puzzles are kept per device
const KEY = 'gostop-puzzles'
export function loadSolved(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]) } catch { return new Set() }
}
export function saveSolved(ids: Set<string>): void {
  try { localStorage.setItem(KEY, JSON.stringify([...ids])) } catch { /* ignore */ }
}
