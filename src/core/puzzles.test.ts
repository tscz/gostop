import { describe, it, expect } from 'vitest'
import { PUZZLES, puzzleState, playPuzzle } from './puzzles'
import type { PuzzleAction } from './puzzles'
import { adviseGoStop } from './coach'
import { checkState } from '../test/simulate'
import en from '../i18n/en.json'
import de from '../i18n/de.json'
import ko from '../i18n/ko.json'

const t = (k: string) => k

/** Every move the puzzle offers (each hand card, both targets with two matches, the buttons) */
function moves(id: string): PuzzleAction[] {
  const p = PUZZLES.find(x => x.id === id)!
  const s = puzzleState(p)
  if (p.goStop) return [{ kind: 'go' }, { kind: 'stop' }]
  const plays = s.players[0].hand.flatMap(c => {
    const m = s.field.filter(f => f.month === c.month)
    return m.length === 2 ? m.map(x => ({ kind: 'play' as const, card: c.id, match: x.id })) : [{ kind: 'play' as const, card: c.id }]
  })
  return [...plays, ...(s.pendingPoktan ? [{ kind: 'poktan' as const }] : []), ...(s.pendingShake.length ? [{ kind: 'shake' as const }] : [])]
}

describe('practice puzzles', () => {
  it('at least 8 puzzles covering 쪽, 따닥, 뻑, 싹쓸이, 폭탄, 흔들기 and GO/STOP', () => {
    expect(PUZZLES.length).toBeGreaterThanOrEqual(8)
    const topics = PUZZLES.map(p => p.topic)
    for (const topic of ['쪽', '따닥', '뻑', '싹쓸이', '폭탄', '흔들기', 'GO', 'STOP']) expect(topics).toContain(topic)
    expect(new Set(PUZZLES.map(p => p.id)).size).toBe(PUZZLES.length)
  })

  it.each(PUZZLES.map(p => p.id))('%s: a legal position with exactly the intended solution', id => {
    const p = PUZZLES.find(x => x.id === id)!
    const s = puzzleState(p)
    checkState(s, id)
    const all = moves(id)
    const good = all.filter(a => p.solves(a))
    expect(good.length).toBeGreaterThan(0)
    expect(good.length).toBeLessThan(all.length) // a wrong answer is possible
    for (const a of good) {
      const r = playPuzzle(p, a, t)
      expect(r.solved).toBe(true)
      if (p.expectKey) expect(r.lines.join(' ')).toContain(p.expectKey)
    }
    for (const a of all.filter(x => !p.solves(x))) {
      const r = playPuzzle(p, a, t)
      expect(r.solved).toBe(false)
      if (p.expectKey) expect(r.lines.join(' ')).not.toContain(p.expectKey)
    }
  })

  it('avoid the 뻑: the wrong card really makes a 뻑, the right one captures two pairs', () => {
    const p = PUZZLES.find(x => x.id === 'avoidPpeok')!
    expect(playPuzzle(p, { kind: 'play', card: 9 }, t).state.players[0].ppeoks).toBe(1)
    expect(playPuzzle(p, { kind: 'play', card: 22 }, t).state.players[0].captured).toHaveLength(4)
  })

  it('the GO/STOP puzzles agree with the GO/STOP advisor', () => {
    for (const p of PUZZLES.filter(x => x.goStop)) {
      const advice = adviseGoStop(puzzleState(p), t, String)
      expect(p.solves({ kind: advice.recommend }), p.id).toBe(true)
    }
  })

  it('every puzzle has its texts in EN / DE / KO', () => {
    for (const dict of [en, de, ko] as Record<string, string>[]) {
      for (const p of PUZZLES) {
        for (const part of ['title', 'goal', 'hint', 'why']) expect(dict[`pz_${p.id}_${part}`], `pz_${p.id}_${part}`).toBeTypeOf('string')
      }
    }
  })
})
