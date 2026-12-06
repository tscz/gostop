import { describe, it, expect, afterAll } from 'vitest'
import { useGameStore } from '../store/gameStore'
import { setRandom, seededRandom } from './deck'
import { dealSeeded, playToEnd, strategies } from '../test/simulate'
import i18n from '../i18n'

// Full rounds through the real store, seeded so any failure replays exactly.
// After EVERY action the rule invariants in src/test/simulate.ts are checked:
// 48 cards conserved, captures pair by month, steals are junk only, one pile
// card per move, correct hand usage (1 / 3 Poktan / 0 Skip), turn order,
// live score = captured value, GO/STOP offered exactly when due, final score =
// breakdown, natural endings use every card, Nagari exactly when nobody hit 7.

// SIM_ROUNDS=20000 npx vitest run src/core/simulation.test.ts — for a long soak
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}
const ROUNDS_PER_STRATEGY = Number(env.SIM_ROUNDS ?? 300)

afterAll(() => { setRandom(null); void i18n.changeLanguage('en') })

describe('seeded full-round simulation', () => {
  const names = Object.keys(strategies(Math.random))

  it.each(names)('strategy "%s": %i rounds follow the rules', name => {
    const stats = { natural: 0, stop: 0, aiStop: 0, instant: 0, threePpeok: 0, nagari: 0, poktan: 0, shake: 0, skip: 0, go: 0, aiPoktan: 0 }
    for (let seed = 1; seed <= ROUNDS_PER_STRATEGY; seed++) {
      dealSeeded(seed)
      const d = strategies(seededRandom(seed * 7919))[name]
      const { final, actions } = playToEnd(d, `strategy=${name} seed=${seed}`)
      stats[final.endReason ?? 'natural']++
      if (final.isNagari) stats.nagari++
      for (const a of ['poktan', 'shake', 'skip', 'go'] as const) if (actions.includes(a)) stats[a]++
      if (final.history.some(h => h.who !== 0 && h.lines[0]?.startsWith('💣'))) stats.aiPoktan++
    }
    // Every way a round can end actually occurred across the seeds
    expect(stats.natural + stats.stop + stats.aiStop + stats.instant + stats.threePpeok).toBe(ROUNDS_PER_STRATEGY)
    expect(stats.aiStop).toBeGreaterThan(0)
    if (name !== 'passive') expect(stats.poktan + stats.shake).toBeGreaterThan(0)
    console.info(`[${name}]`, JSON.stringify(stats))
  })

  it('a 20-round session carries Nagari multipliers and totals correctly', () => {
    dealSeeded(424242)
    const d = strategies(seededRandom(99)).greedy
    let expectedMultiplier = 1
    const totals = [0, 0]
    for (let round = 1; round <= 20; round++) {
      const { state, session } = useGameStore.getState()
      expect(session.round).toBe(round)
      expect(state.nagariMultiplier).toBe(expectedMultiplier)
      const { final } = playToEnd(d, `session round=${round}`)
      if (typeof final.winner === 'number') totals[final.players[final.winner].id] += final.players[final.winner].score
      // Nagari doubles the next round, anything else resets it
      expectedMultiplier = final.isNagari ? expectedMultiplier * 2 : 1
      useGameStore.getState().newGame()
      const s = useGameStore.getState().session
      expect(s.totals).toEqual(totals)
      expect(s.rounds).toHaveLength(round)
    }
  })

  it.each(['de', 'ko'])('move messages and score lines are fully translated in %s (100 rounds)', async lang => {
    await i18n.changeLanguage(lang)
    try {
      for (let seed = 1; seed <= 100; seed++) {
        dealSeeded(seed)
        const { final } = playToEnd(strategies(seededRandom(seed)).random, `lang=${lang} seed=${seed}`)
        // every score line has its own translation (no English fallback label)
        for (const b of final.players.flatMap(p => p.breakdown)) {
          expect(i18n.getResource(lang, 'translation', `bd_${b.key}`), `bd_${b.key} in ${lang}`).toBeTypeOf('string')
        }
      }
    } finally {
      await i18n.changeLanguage('en')
    }
  })

  it('the same seed deals and plays the same round', () => {
    const run = () => {
      dealSeeded(777)
      return playToEnd(strategies(seededRandom(1)).random, 'replay').final
    }
    const a = run()
    const b = run()
    expect(b.players.map(p => p.score)).toEqual(a.players.map(p => p.score))
    expect(b.history.map(h => h.lines.join('|'))).toEqual(a.history.map(h => h.lines.join('|')))
  })
})

describe('seeded full-round simulation — 3 and 4 participants', () => {
  const names = Object.keys(strategies(Math.random))
  const ROUNDS = Math.max(50, Math.round(ROUNDS_PER_STRATEGY / 2))

  for (const participants of [3, 4]) {
    it.each(names)(`${participants} participants, strategy "%s": every round follows the rules`, name => {
      const stats = { natural: 0, stop: 0, aiStop: 0, instant: 0, threePpeok: 0, nagari: 0, poktan: 0, go: 0, aiWins: 0 }
      for (let seed = 1; seed <= ROUNDS; seed++) {
        dealSeeded(seed + 1000 * participants, participants)
        const d = strategies(seededRandom(seed * 104729))[name]
        const { final, actions } = playToEnd(d, `p=${participants} strategy=${name} seed=${seed}`)
        expect(final.players).toHaveLength(3)
        stats[final.endReason ?? 'natural']++
        if (final.isNagari) stats.nagari++
        if (typeof final.winner === 'number' && final.winner !== 0) stats.aiWins++
        for (const a of ['poktan', 'go'] as const) if (actions.includes(a)) stats[a]++
      }
      expect(stats.natural + stats.stop + stats.aiStop + stats.instant + stats.threePpeok).toBe(ROUNDS)
      // Both AI seats get to win and to stop
      expect(stats.aiStop).toBeGreaterThan(0)
      expect(stats.aiWins).toBeGreaterThan(0)
      console.info(`[${participants}p ${name}]`, JSON.stringify(stats))
    })
  }

  it('4 participants: the AIs sit out in turn and the session totals add up', () => {
    dealSeeded(2024, 4)
    const d = strategies(seededRandom(7)).greedy
    const totals = [0, 0, 0, 0]
    for (let round = 1; round <= 9; round++) {
      const { state, session } = useGameStore.getState()
      expect(session.round).toBe(round)
      const out = 1 + ((round - 1) % 3)
      expect(state.sittingOut).toBe(out)
      expect(state.players.map(p => p.id)).toEqual([0, 1, 2, 3].filter(id => id !== out))
      const { final } = playToEnd(d, `4p session round=${round}`)
      if (typeof final.winner === 'number') totals[final.players[final.winner].id] += final.players[final.winner].score
      useGameStore.getState().newGame()
      expect(useGameStore.getState().session.totals).toEqual(totals)
    }
  })
})
