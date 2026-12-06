import { describe, it, expect } from 'vitest'
import { findThreats, cardCounter, rateMove, candidates, adviseGoStop, nextGoValue, fmt } from './coach'
import { suggestPlayerCard } from './ai'
import { initState } from './rules'
import { calcScore } from './scoring'
import { GamePhase, HUMAN } from './gameState'
import { card, rig } from '../test/simulate'
import { useGameStore, newSession } from '../store/gameStore'
import type { GameState, Seat } from './gameState'

const t = (k: string) => k
const nameOf = (seat: number) => `seat${seat}`

/** A hand-built position for 2 or 3 seats (cards by id); scores follow the piles */
function table(p: {
  hands?: number[][]; captured?: number[][]; field?: number[]; pile?: number[]
  seats?: Partial<Seat>[]
} & Partial<Omit<GameState, 'players' | 'field' | 'drawPile'>>): GameState {
  const { hands = [[], []], captured = hands.map(() => []), field = [], pile = [], seats = [], ...rest } = p
  const n = hands.length
  const base = initState({ deck: rig({}, n), participants: n })
  const players = base.players.map((s, i) => {
    const cap = captured[i].map(card)
    const { points, breakdown } = calcScore(cap)
    return { ...s, hand: hands[i].map(card), captured: cap, score: points, breakdown, ...seats[i] }
  })
  return { ...base, players, field: field.map(card), drawPile: pile.map(card), pendingPoktan: null, pendingShake: [], turn: HUMAN, phase: GamePhase.SELECT, ...rest }
}

describe('fmt', () => {
  it('fills every placeholder', () => {
    expect(fmt(k => (k === 'x' ? '{{a}} and {{a}}, {{b}}' : k), 'x', { a: 1, b: 'two' })).toBe('1 and 1, two')
  })
})

describe('findThreats: an opponent one card from a combo', () => {
  // The AI holds two 고도리 birds (Feb 5, Apr 13); the third is the Aug geese (30)
  it('the missing card is on the field and you can take it → take', () => {
    const th = findThreats(table({ hands: [[31, 11], []], captured: [[], [5, 13]], field: [30, 12] }))
    expect(th).toEqual([expect.objectContaining({ seat: 1, combo: 'godori', advice: 'take' })])
    expect(th[0].card.id).toBe(30)
  })

  it('the missing card is in your hand with no field match → hold it back', () => {
    const th = findThreats(table({ hands: [[30, 11], []], captured: [[], [5, 13]], field: [12] }))
    expect(th.map(x => [x.card.id, x.advice])).toEqual([[30, 'hold']])
  })

  it('the missing card is unseen and you hold its month → avoid discarding that month', () => {
    const th = findThreats(table({ hands: [[31, 11], []], captured: [[], [5, 13]], field: [12] }))
    expect(th.map(x => [x.card.id, x.advice])).toEqual([[30, 'avoid']])
  })

  it('no threat once the card is gone or the combo is already blocked', () => {
    expect(findThreats(table({ hands: [[31], []], captured: [[30], [5, 13]], field: [] }))).toEqual([])
    // only one bird: two cards still missing
    expect(findThreats(table({ hands: [[31], []], captured: [[], [5]], field: [30] }))).toEqual([])
  })

  it('삼광: two brights, every bright still in play completes it', () => {
    const th = findThreats(table({ hands: [[10, 42], []], captured: [[], [1, 29]], field: [9, 41] }))
    expect(th.map(x => x.card.id).sort((a, b) => a - b)).toEqual([9, 41])
    expect(th.every(x => x.combo === 'gwang' && x.advice === 'take')).toBe(true)
  })

  it('checks every opponent at a table of three', () => {
    const th = findThreats(table({ hands: [[3, 23], [], []], captured: [[], [6, 10], [22, 34]], field: [2, 38] }))
    expect(th.map(x => [x.seat, x.combo]).sort()).toEqual([[1, 'hongdan']])
    // cheongdan's last card (38) is on the field but you hold no October card
  })
})

describe('cardCounter', () => {
  it('places all 48 cards, and the unseen ones are exactly the AI hands and the pile', () => {
    const s = table({ hands: [[1, 2], [3, 9]], captured: [[5], [13]], field: [21], pile: [25, 30] })
    const rows = cardCounter(s)
    expect(rows).toHaveLength(12)
    const all = rows.flatMap(r => r.cards)
    expect(all).toHaveLength(48)
    const where = (id: number) => all.find(c => c.card.id === id)!
    expect(where(1).where).toBe('hand')
    expect(where(21).where).toBe('field')
    expect(where(13)).toEqual(expect.objectContaining({ where: 'captured', by: 1 }))
    expect(where(3).where).toBe('unseen')
    expect(where(30).where).toBe('unseen')
    expect(rows[0].unseen).toBe(2) // Jan: 3 in the AI hand, 4 never dealt in this position
  })
})

describe('rateMove: your card against the best option', () => {
  it('taking the Bright is good; discarding instead gets the better move named', () => {
    const s = table({ hands: [[3, 42], []], field: [1, 21] })
    const good = rateMove(s, card(3), undefined, t)!
    expect(good.verdict).toBe('good')
    expect(good.text).toContain('reviewGood')
    const bad = rateMove(s, card(42), undefined, t)!
    expect(bad.verdict).toBe('better')
    expect(bad.best).toBe(3)
    expect(bad.text).toContain('reviewBetter')
  })

  it('with two matches, taking the junk instead of the Bright says which card to take', () => {
    const s = table({ hands: [[3, 21], []], field: [1, 4, 25] })
    const r = rateMove(s, card(3), card(4), k => (k === 'reviewBetter' || k === 'reviewOk' ? '{{alt}}' : k))!
    expect(r.verdict).not.toBe('good')
    expect(r.best).toBe(3)
    expect(r.text).toContain('actChoose')
  })

  it('blocking an opponent beats an equal capture elsewhere', () => {
    const s = table({ hands: [[31, 11], []], captured: [[], [5, 13]], field: [30, 12] })
    const best = candidates(s).reduce((a, b) => (b.value > a.value ? b : a))
    expect(best.card.id).toBe(31)
    expect(best.reason).toBe('block')
    expect(best.blocked).toBe(1)
    const r = rateMove(s, card(11), undefined, t, nameOf)!
    expect(r.verdict).toBe('better')
    expect(r.best).toBe(31)
  })

  it('completing a combo is named as the reason', () => {
    const s = table({ hands: [[9, 42], []], captured: [[2, 6], []], field: [10, 21] })
    const best = candidates(s).find(c => c.card.id === 9)!
    expect(best.reason).toBe('complete')
    expect(best.combo).toBe('bd_hongdan')
  })

  it('discarding a card that hands an opponent their combo is the worst option', () => {
    const s = table({ hands: [[30, 11], []], captured: [[], [5, 13]], field: [21] })
    const opts = candidates(s)
    expect(opts.find(c => c.card.id === 30)!.reason).toBe('giveAway')
    expect(rateMove(s, card(30), undefined, t)!.verdict).toBe('better')
  })

  it('the hint suggests exactly the move the review rates best', () => {
    const s = table({ hands: [[31, 11, 3, 45], []], captured: [[], [5, 13]], field: [30, 12, 1] })
    const hint = suggestPlayerCard(s)!
    expect(rateMove(s, hint.card, hint.target ?? undefined, t)!.verdict).toBe('good')
  })
})

describe('the store rates every card you play', () => {
  it('your move carries a review; the AI move does not', () => {
    const s = table({ hands: [[42, 3], [21]], field: [1, 30], pile: [25, 26, 27] })
    useGameStore.setState({ state: s, session: newSession(2) })
    useGameStore.getState().playCard(card(42))
    const exp = useGameStore.getState().state.lastExp!
    expect(exp.who).toBe(HUMAN)
    expect(exp.review?.verdict).toBe('better')
    expect(exp.review?.best).toBe(3)
    expect(useGameStore.getState().state.history.slice(-1)[0]).toBe(exp)
    useGameStore.getState().playAiTurn()
    expect(useGameStore.getState().state.lastExp!.review).toBeUndefined()
  })
})

describe('adviseGoStop', () => {
  // You: 삼광 + 고도리 = 8 points, a bright and 6+ pi
  const strong = [1, 9, 29, 5, 13, 30, 3, 4, 7, 8, 11, 12]

  it('recommends GO early, with every opponent far away', () => {
    const s = table({ hands: [[14, 15, 16, 17, 18], []], captured: [strong, [19]], phase: GamePhase.GOSTOP })
    const a = adviseGoStop(s, t, nameOf)
    expect(a.recommend).toBe('go')
    expect(a.reasons).toEqual(['gsOppNeeds', 'gsTurns', 'gsValue'])
  })

  it('recommends STOP when an opponent is close, naming them first', () => {
    const s = table({ hands: [[14, 15, 16, 17, 18], []], captured: [strong, [2, 6, 10, 14, 18, 22]], phase: GamePhase.GOSTOP })
    expect(s.players[1].score).toBe(5)
    const a = adviseGoStop(s, k => (k === 'gsOppNeeds' ? '{{name}} needs {{n}}' : k), nameOf)
    expect(a.recommend).toBe('stop')
    expect(a.reasons[0]).toBe('seat1 needs 2')
    expect(a.reasons).toContain('gsRisk')
  })

  it('recommends STOP late in the round', () => {
    const s = table({ hands: [[14], []], captured: [strong, []], phase: GamePhase.GOSTOP })
    const a = adviseGoStop(s, t, nameOf)
    expect(a.recommend).toBe('stop')
    expect(a.reasons[0]).toBe('gsTurnsFew')
  })

  it('recommends STOP when you would pay 피박 / 광박 and an opponent is half way', () => {
    // You: 고도리 + 7 animals (멍따), but no brights and no pi
    const s = table({
      hands: [[14, 15, 16, 17, 18], []],
      captured: [[5, 13, 30, 21, 25, 37, 46], [41, 45, 3, 4]],
      phase: GamePhase.GOSTOP,
    })
    expect(s.players[1].score).toBe(0)
    const near = table({
      hands: [[14, 15, 16, 17, 18], []],
      captured: [[5, 13, 30, 21, 25, 37, 46], [1, 9, 29, 3]],
      phase: GamePhase.GOSTOP,
    })
    expect(near.players[1].score).toBe(3)
    const risky = adviseGoStop(near, k => (k === 'gsRisk' ? 'risk{{extra}}' : k), nameOf)
    expect(risky.recommend).toBe('stop')
    expect(risky.reasons[0]).toBe('risk + gsPibak + gsGwangbak')
    expect(adviseGoStop(s, t, nameOf).recommend).toBe('go')
  })

  it('uses the 3-point threshold at a table of three', () => {
    const at = (ai1: number[]) => table({ hands: [[14, 15, 16, 17], [], []], captured: [[1, 9, 29], ai1, []], phase: GamePhase.GOSTOP })
    // Both AIs on 0 (need 3): GO, although you have no pi
    expect(adviseGoStop(at([5, 13]), t, nameOf).recommend).toBe('go')
    // AI 1 on 1 point (5 ribbons) needs 2 of 3: with your 피박 exposure → STOP
    const s = at([2, 6, 14, 22, 47])
    expect(s.players[1].score).toBe(1)
    expect(adviseGoStop(s, t, nameOf).recommend).toBe('stop')
    // AI 1 needs 1 → STOP for that alone
    expect(adviseGoStop(at([2, 6, 14, 22, 47, 18]), t, nameOf).reasons[0]).toBe('gsOppNeeds')
  })

  it('the next GO is worth +1, +2, then ×2, ×4 …', () => {
    expect([0, 1, 2, 3, 4].map(nextGoValue)).toEqual(['+1', '+2', '×2', '×4', '×8'])
  })
})
