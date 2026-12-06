// ═══════════════════════════════════════════════════════════════
// ROUND REVIEW & LEARNING STATS (#23)
//   • keyMoments: the 2–3 moments of a finished round worth looking at
//   • summarizeRound / addRound: learning stats across sessions
//   • mistakes: what keeps costing you points lately
// Pure functions; the UI keeps the stats in localStorage.
// ═══════════════════════════════════════════════════════════════
import { HUMAN } from './gameState'
import { fmt } from './coach'
import type { GameState } from './gameState'
import type { Translate } from './coach'

const PENALTIES = ['gobak', 'gwangbak', 'pibak'] as const
type Penalty = (typeof PENALTIES)[number]

export interface Moment {
  move?: number   // 1-based move number in the round (all players' moves)
  kind: 'penalty' | 'missed' | 'best'
  text: string
}

/** Penalty lines of the winner's score that you paid */
function penaltiesPaid(state: GameState, me = HUMAN) {
  if (state.winner === null || state.winner === me) return []
  const myId = state.players[me].id
  return state.players[state.winner].breakdown.filter(b =>
    (PENALTIES as readonly string[]).includes(b.key) && (b.from === undefined || b.from === myId))
}

/**
 * Up to three moments: penalties you paid, the moves where a clearly better
 * option existed (largest first), and your best scoring move.
 */
export function keyMoments(state: GameState, t: Translate, me = HUMAN): Moment[] {
  const out: Moment[] = penaltiesPaid(state, me).map(b => ({
    kind: 'penalty' as const,
    text: fmt(t, 'momentPenalty', { label: t(`pen_${b.key}`), pts: b.pts }),
  }))
  const mine = state.history.map((h, i) => ({ h, move: i + 1 })).filter(x => x.h.who === me)
  const missed = mine
    .filter(x => x.h.review?.verdict === 'better')
    .sort((a, b) => b.h.review!.gap - a.h.review!.gap)
    .slice(0, 2)
  for (const x of missed) out.push({ kind: 'missed', move: x.move, text: fmt(t, 'momentMove', { n: x.move, text: x.h.review!.text }) })
  const best = mine.filter(x => x.h.delta > 0).sort((a, b) => b.h.delta - a.h.delta)[0]
  if (best) out.push({ kind: 'best', move: best.move, text: fmt(t, 'momentBest', { n: best.move, d: best.h.delta, line: best.h.lines[0] ?? '' }) })
  return out.slice(0, 3)
}

// ───────────────────────────────────────────────────────────────
// Learning stats
// ───────────────────────────────────────────────────────────────
export interface RoundSummary {
  result: 'win' | 'loss' | 'nagari'
  score: number                 // your score when you won
  moves: { good: number; ok: number; better: number }
  hints: { used: number; followed: number }
  penalties: Penalty[]          // penalties you paid
}

export interface LearningStats {
  rounds: number
  wins: number
  losses: number
  nagari: number
  pointsWon: number
  moves: { good: number; ok: number; better: number }
  hints: { used: number; followed: number }
  recent: RoundSummary[]        // the last RECENT rounds, newest last
}

export const RECENT = 10

export function emptyStats(): LearningStats {
  return { rounds: 0, wins: 0, losses: 0, nagari: 0, pointsWon: 0, moves: { good: 0, ok: 0, better: 0 }, hints: { used: 0, followed: 0 }, recent: [] }
}

export function summarizeRound(state: GameState, hints: { used: number; followed: number }, me = HUMAN): RoundSummary {
  const moves = { good: 0, ok: 0, better: 0 }
  for (const h of state.history) if (h.who === me && h.review) moves[h.review.verdict]++
  const result = state.isNagari || state.winner === null ? 'nagari' : state.winner === me ? 'win' : 'loss'
  return {
    result,
    score: result === 'win' ? state.players[me].score : 0,
    moves,
    hints,
    penalties: penaltiesPaid(state, me).map(b => b.key as Penalty),
  }
}

export function addRound(stats: LearningStats, r: RoundSummary): LearningStats {
  return {
    rounds: stats.rounds + 1,
    wins: stats.wins + (r.result === 'win' ? 1 : 0),
    losses: stats.losses + (r.result === 'loss' ? 1 : 0),
    nagari: stats.nagari + (r.result === 'nagari' ? 1 : 0),
    pointsWon: stats.pointsWon + r.score,
    moves: {
      good: stats.moves.good + r.moves.good,
      ok: stats.moves.ok + r.moves.ok,
      better: stats.moves.better + r.moves.better,
    },
    hints: { used: stats.hints.used + r.hints.used, followed: stats.hints.followed + r.hints.followed },
    recent: [...stats.recent, r].slice(-RECENT),
  }
}

/** Your most frequent mistakes in the recent rounds, with a tip each (most frequent first) */
export function mistakes(stats: LearningStats, t: Translate): string[] {
  const rounds = stats.recent.length
  if (!rounds) return []
  const found: Array<{ n: number; text: string }> = []
  for (const p of PENALTIES) {
    const n = stats.recent.reduce((s, r) => s + r.penalties.filter(x => x === p).length, 0)
    if (n > 0) found.push({ n, text: fmt(t, `mistake_${p}`, { n, rounds }) })
  }
  const missed = stats.recent.reduce((s, r) => s + r.moves.better, 0)
  const rated = stats.recent.reduce((s, r) => s + r.moves.good + r.moves.ok + r.moves.better, 0)
  // More than one move in five had a clearly better option
  if (rated && missed / rated > 0.2) found.push({ n: missed, text: fmt(t, 'mistake_missed', { n: missed, rounds }) })
  return found.sort((a, b) => b.n - a.n).map(f => f.text)
}

// Persistence (per device)
const KEY = 'gostop-stats'
export function loadStats(): LearningStats {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? { ...emptyStats(), ...(JSON.parse(raw) as LearningStats) } : emptyStats()
  } catch { return emptyStats() }
}
export function saveStats(s: LearningStats): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* ignore */ }
}
