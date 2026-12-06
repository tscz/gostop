import { describe, it, expect, beforeEach } from 'vitest'
import { keyMoments, summarizeRound, addRound, emptyStats, mistakes, loadStats, saveStats, RECENT } from './stats'
import { emptySeat } from './rules'
import { GamePhase } from './gameState'
import type { GameState, MoveExplanation, ScoreBreakdown, Seat } from './gameState'
import type { RoundSummary } from './stats'

const t = (k: string) => k
const fill = (k: string) => (
  { momentPenalty: '{{label}} −{{pts}}', momentMove: '#{{n}} {{text}}', momentBest: '#{{n}} +{{d}}', mistake_pibak: '{{n}}× pibak / {{rounds}}', mistake_missed: '{{n}} missed' } as Record<string, string>
)[k] ?? k

const exp = (who: number, delta: number, review?: MoveExplanation['review']): MoveExplanation =>
  ({ lines: [`line ${delta}`], quality: 'neutral', delta, newPts: 0, who, review })
const better = (gap: number) => ({ verdict: 'better' as const, gap, best: 1, text: `better ${gap}` })

function finished(p: { winner: number | null; breakdown?: ScoreBreakdown[]; history?: MoveExplanation[]; players?: number; isNagari?: boolean }): GameState {
  const players: Seat[] = Array.from({ length: p.players ?? 2 }, (_, i) => emptySeat(i))
  if (p.winner !== null) players[p.winner] = { ...players[p.winner], score: 12, breakdown: p.breakdown ?? [] }
  return {
    players, sittingOut: null, field: [], drawPile: [], turn: 0, phase: GamePhase.GAME_OVER,
    lastExp: null, history: p.history ?? [], pendingChoose: null, pendingPoktan: null, pendingShake: [],
    ppeokBy: {}, message: '', winner: p.winner, _hadTwoMatches: false,
    isNagari: p.isNagari ?? false, nagariMultiplier: 1, endReason: 'stop',
  }
}

const pibak: ScoreBreakdown = { key: 'pibak', emoji: '🃏', label: '피박', pts: 6 }

describe('keyMoments', () => {
  it('penalties you paid, the two biggest misses and your best move — at most three', () => {
    const s = finished({
      winner: 1,
      breakdown: [{ key: 'pi', emoji: '', label: 'pi', pts: 6 }, pibak],
      history: [exp(0, 0, better(20)), exp(1, 3), exp(0, 2, better(40)), exp(1, 0), exp(0, 0, better(30)), exp(0, 3)],
    })
    const m = keyMoments(s, fill)
    expect(m.map(x => x.kind)).toEqual(['penalty', 'missed', 'missed'])
    expect(m[0].text).toBe('pen_pibak −6')
    expect(m[1].text).toBe('#3 better 40')
    expect(m[2].text).toBe('#5 better 30')
  })

  it('a clean win shows your best scoring move', () => {
    const s = finished({ winner: 0, history: [exp(0, 1), exp(1, 2), exp(0, 5)] })
    expect(keyMoments(s, fill)).toEqual([{ kind: 'best', move: 3, text: '#3 +5' }])
  })

  it('3 at the table: only penalties charged to you count', () => {
    const s = finished({ winner: 1, players: 3, breakdown: [{ ...pibak, from: 2 }, { ...pibak, key: 'gwangbak', from: 0 }] })
    expect(keyMoments(s, t).map(x => x.text)).toEqual(['momentPenalty'])
  })
})

describe('learning stats', () => {
  const round = (result: RoundSummary['result'], extra: Partial<RoundSummary> = {}): RoundSummary => ({
    result, score: result === 'win' ? 7 : 0, moves: { good: 4, ok: 1, better: 0 }, hints: { used: 1, followed: 1 }, penalties: [], ...extra,
  })

  it('summarizes a round: result, move ratings, hints, penalties paid', () => {
    const s = finished({ winner: 1, breakdown: [pibak], history: [exp(0, 0, better(20)), exp(0, 0, { verdict: 'good', gap: 0, best: 1, text: '' }), exp(1, 0)] })
    expect(summarizeRound(s, { used: 2, followed: 1 })).toEqual({
      result: 'loss', score: 0, moves: { good: 1, ok: 0, better: 1 }, hints: { used: 2, followed: 1 }, penalties: ['pibak'],
    })
    expect(summarizeRound(finished({ winner: null, isNagari: true }), { used: 0, followed: 0 }).result).toBe('nagari')
    expect(summarizeRound(finished({ winner: 0 }), { used: 0, followed: 0 })).toEqual(expect.objectContaining({ result: 'win', score: 12 }))
  })

  it('adds rounds up and keeps only the last ten in detail', () => {
    let st = emptyStats()
    for (let i = 0; i < 12; i++) st = addRound(st, round(i % 3 === 0 ? 'win' : i % 3 === 1 ? 'loss' : 'nagari'))
    expect(st).toEqual(expect.objectContaining({ rounds: 12, wins: 4, losses: 4, nagari: 4, pointsWon: 28 }))
    expect(st.moves).toEqual({ good: 48, ok: 12, better: 0 })
    expect(st.hints).toEqual({ used: 12, followed: 12 })
    expect(st.recent).toHaveLength(RECENT)
  })

  it('names frequent mistakes with a tip', () => {
    let st = emptyStats()
    st = addRound(st, round('loss', { penalties: ['pibak'] }))
    st = addRound(st, round('loss', { penalties: ['pibak', 'gwangbak'] }))
    st = addRound(st, round('win', { moves: { good: 2, ok: 0, better: 5 } }))
    expect(mistakes(st, fill)).toEqual(['5 missed', '2× pibak / 3', 'mistake_gwangbak'])
    expect(mistakes(emptyStats(), fill)).toEqual([])
  })

  describe('persistence', () => {
    const store = new Map<string, string>()
    beforeEach(() => {
      store.clear()
      ;(globalThis as { localStorage?: unknown }).localStorage = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
      }
    })

    it('survives a reload and starts empty after a reset', () => {
      expect(loadStats()).toEqual(emptyStats())
      saveStats(addRound(emptyStats(), round('win')))
      expect(loadStats().wins).toBe(1)
      saveStats(emptyStats())
      expect(loadStats()).toEqual(emptyStats())
    })
  })
})
