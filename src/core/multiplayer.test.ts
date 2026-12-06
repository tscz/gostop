import { describe, it, expect } from 'vitest'
import { useGameStore, newSession } from '../store/gameStore'
import { GamePhase } from './gameState'
import { initState, seating, goStopThreshold, endRound, emptySeat } from './rules'
import { calcScore } from './scoring'
import { card, dealFixed, rig, checkState } from '../test/simulate'
import type { GameState, Seat } from './gameState'

// Three at the table: you (seat 0) and two AI players. Pins down what changes
// with more players: dealing, turn order, the 3-point threshold, steals from
// every opponent, every loser paying, and who sits out with four.

const api = () => useGameStore.getState()
const st = () => useGameStore.getState().state
const capIds = (seat: number) => st().players[seat].captured.map(c => c.id).sort((a, b) => a - b)

/** A hand-built three-seat position (cards by id). Scores follow the piles. */
function position(p: {
  hands?: number[][]; captured?: number[][]; field?: number[]; pile?: number[]
  seat0?: Partial<Seat>
} & Partial<Omit<GameState, 'players' | 'field' | 'drawPile'>>) {
  const { hands = [[], [], []], captured = [[], [], []], field = [], pile = [], seat0 = {}, ...rest } = p
  const base = initState({ deck: rig({}, 3), participants: 3 })
  const players = base.players.map((s, i) => {
    const cap = captured[i].map(card)
    const { points, breakdown } = calcScore(cap)
    return { ...s, hand: hands[i].map(card), captured: cap, score: points, breakdown, ...(i === 0 ? seat0 : {}) }
  })
  useGameStore.setState({
    state: { ...base, players, field: field.map(card), drawPile: pile.map(card), pendingPoktan: null, pendingShake: [], ...rest },
    session: newSession(3, rest.nagariMultiplier ?? 1),
  })
}

describe('three players: dealing and turns', () => {
  it('deals 7 / 7 / 7, 6 on the field, 21 in the pile; you lead', () => {
    dealFixed(rig({}, 3), 1, 3)
    expect(st().players.map(p => p.hand.length)).toEqual([7, 7, 7])
    expect(st().field).toHaveLength(6)
    expect(st().drawPile).toHaveLength(21)
    expect(st().players.map(p => p.id)).toEqual([0, 1, 2])
    expect(st().turn).toBe(0)
    checkState(st(), 'deal')
  })

  it('turns go around the table: you → AI 1 → AI 2 → you', () => {
    dealFixed(rig({ player: [1], ai: [5], ai2: [9], field: [13], pile: [17, 21, 25] }, 3), 1, 3)
    api().playCard(card(1))
    expect(st().turn).toBe(1)
    api().playAiTurn()
    expect(st().turn).toBe(2)
    expect(st().lastExp!.who).toBe(1)
    api().playAiTurn()
    expect(st().turn).toBe(0)
    expect(st().lastExp!.who).toBe(2)
  })

  it('the AI cannot move on your turn, and you cannot move on theirs', () => {
    dealFixed(rig({}, 3), 1, 3)
    const before = st()
    api().playAiTurn()
    expect(st()).toBe(before)
    api().playCard(st().players[0].hand[0])
    const afterYou = st()
    api().playCard(st().players[0].hand[0])
    expect(st()).toBe(afterYou)
  })
})

describe('three players: rules', () => {
  it('GO/STOP is offered at 3 points (not 7)', () => {
    expect(goStopThreshold(2)).toBe(7)
    expect(goStopThreshold(3)).toBe(3)
    // You hold two brights; Jan bright in hand takes the Jan ribbon → 삼광
    position({ hands: [[1, 13], [21], [25]], captured: [[9, 29], [], []], field: [2], pile: [33, 35] })
    api().playCard(card(1))
    expect(st().players[0].score).toBe(3)
    expect(st().phase).toBe(GamePhase.GOSTOP)
    expect(st().turn).toBe(0)
    api().callGo()
    expect(st().turn).toBe(1)
    expect(st().players[0].goCount).toBe(1)
  })

  it('쪽 Chok steals one junk from EACH opponent', () => {
    position({ hands: [[3, 13], [21], [25]], captured: [[], [7], [8]], field: [9], pile: [4, 33] })
    api().playCard(card(3))
    expect(capIds(0)).toEqual([3, 4, 7, 8])
    expect(capIds(1)).toEqual([])
    expect(capIds(2)).toEqual([])
  })

  it('every loser pays the winner, each with their own penalties', () => {
    // You stop on 삼광 + 고도리 = 8. AI 1 has a bright (no 광박), AI 2 has none (광박 ×2)
    position({
      phase: GamePhase.GOSTOP,
      captured: [[1, 9, 29, 5, 13, 30], [41, 7, 8, 11, 12, 15, 16], [19, 20, 23, 24, 27, 28]],
    })
    api().callStop()
    const me = st().players[0]
    expect(st().winner).toBe(0)
    expect(me.score).toBe(8 + 16) // AI 1 pays 8, AI 2 pays 8 ×2
    expect(me.breakdown.find(b => b.key === 'each_pays')?.pts).toBe(8)
    const gb = me.breakdown.filter(b => b.key === 'gwangbak')
    expect(gb).toHaveLength(1)
    expect(gb[0].from).toBe(2)
    expect(me.breakdown.reduce((t, b) => t + b.pts, 0)).toBe(me.score)
  })

  it('an AI that reaches 3 points late in the round stops and wins, even behind another seat', () => {
    // AI 1 takes the Mar bright → 삼광 (3) while AI 2 already holds 고도리 (5)
    position({ turn: 1, hands: [[27], [9], [25]], captured: [[], [1, 29], [5, 13, 30]], field: [10], pile: [33] })
    expect(st().players[2].score).toBe(5)
    api().playAiTurn()
    expect(st().endReason).toBe('aiStop')
    expect(st().winner).toBe(1)
  })

  it('the winner leads the next round', () => {
    position({ turn: 1, hands: [[27], [9], [25]], captured: [[], [1, 29], []], field: [10], pile: [33] })
    api().playAiTurn()
    expect(st().winner).toBe(1)
    api().newGame()
    expect(st().players[st().turn].id).toBe(1)
    expect(api().session.leader).toBe(1)
  })

  it('an AI with three cards of a month (none on the field) shakes before it plays', () => {
    // AI 1 holds all of Jan except one in the pile; no Jan card on the field
    position({ turn: 1, hands: [[27], [1, 2, 3, 21], [25]], field: [10], pile: [33, 34, 35, 36, 37, 38, 39, 40, 42] })
    api().playAiTurn()
    const ai = st().players[1]
    expect(ai.shakeCount).toBe(1)
    expect(ai.shakenMonths).toEqual([1])
    expect(st().lastExp!.who).toBe(1)
    expect(st().lastExp!.lines.join(' ')).toMatch(/흔들기/)
  })

  it('an AI calls GO early in the round while everyone else is far behind', () => {
    const pile = [33, 34, 35, 36, 37, 38, 39, 40, 42]
    position({ turn: 1, hands: [[27, 28], [9, 14], [25, 26]], captured: [[], [1, 29], []], field: [10], pile })
    api().playAiTurn()
    expect(st().phase).toBe(GamePhase.SELECT)
    expect(st().players[1].goCount).toBe(1)
    expect(st().turn).toBe(2)
    expect(st().lastExp!.lines.join(' ')).toMatch(/GO/)
  })

  it('natural end below 3 points for everyone and no GO is Nagari', () => {
    position({ turn: 2, hands: [[], [], [3]], captured: [[7], [8], [11]], field: [13], pile: [21] })
    api().playAiTurn()
    expect(st().phase).toBe(GamePhase.GAME_OVER)
    expect(st().isNagari).toBe(true)
    expect(st().winner).toBeNull()
  })

  it('whoever stops wins, even when another seat holds more points', () => {
    const seat = (id: number, cards: number[]) => {
      const captured = cards.map(card)
      const { points, breakdown } = calcScore(captured)
      return { ...emptySeat(id), captured, score: points, breakdown }
    }
    const players = [seat(0, [1, 9, 29]), seat(1, [5, 13, 30]), seat(2, [])]
    expect(players.map(p => p.score)).toEqual([3, 5, 0])
    const r = endRound(players, 1, { stopper: 0 })
    expect(r.winner).toBe(0)
    expect(r.isNagari).toBe(false)
  })

  it('a natural end: the last mover wins only if they may stop', () => {
    const seat = (id: number, cards: number[], extra: Partial<Seat> = {}) => {
      const captured = cards.map(card)
      const { points, breakdown } = calcScore(captured)
      return { ...emptySeat(id), captured, score: points, breakdown, ...extra }
    }
    // Last mover AI 2 has 3 points → wins
    expect(endRound([seat(0, []), seat(1, []), seat(2, [1, 9, 29])], 1, { lastMover: 2 }).winner).toBe(2)
    // Last mover has called GO at 3 and scored nothing since → Nagari
    const r = endRound([seat(0, []), seat(1, []), seat(2, [1, 9, 29], { goCount: 1, scoreAtLastGo: 3 })], 1, { lastMover: 2 })
    expect(r.isNagari).toBe(true)
    expect(r.winner).toBeNull()
  })
})

describe('four participants: one AI sits out each round', () => {
  it('the AIs take turns sitting out; you always play', () => {
    expect(seating(2, 1)).toEqual({ ids: [0, 1], sittingOut: null })
    expect(seating(3, 5)).toEqual({ ids: [0, 1, 2], sittingOut: null })
    expect(seating(4, 1)).toEqual({ ids: [0, 2, 3], sittingOut: 1 })
    expect(seating(4, 2)).toEqual({ ids: [0, 1, 3], sittingOut: 2 })
    expect(seating(4, 3)).toEqual({ ids: [0, 1, 2], sittingOut: 3 })
    expect(seating(4, 4)).toEqual({ ids: [0, 2, 3], sittingOut: 1 })
  })

  it('a round is dealt for the three who play, and the winner is credited by participant', () => {
    dealFixed(rig({}, 3), 1, 4)
    expect(st().sittingOut).toBe(1)
    expect(st().players.map(p => p.id)).toEqual([0, 2, 3])
    // Seat 1 (= AI 2) wins by stopping
    const s = st()
    const winning = [1, 9, 29].map(card) // 삼광 = 3
    const players = s.players.map((p, i) => (i === 1
      ? { ...p, hand: [card(13)], captured: winning, score: calcScore(winning).points, breakdown: calcScore(winning).breakdown }
      : { ...p, captured: [], score: 0, breakdown: [] }))
    useGameStore.setState({
      state: { ...s, players, turn: 1, field: [], drawPile: [card(21)], pendingPoktan: null },
    })
    api().playAiTurn()
    expect(st().winner).toBe(1)
    const won = st().players[1].score
    api().newGame()
    const session = api().session
    expect(session.totals).toEqual([0, 0, won, 0])
    expect(session.rounds[0].winner).toBe(2)
    expect(st().sittingOut).toBe(2)
    expect(st().players.map(p => p.id)).toEqual([0, 1, 3])
  })
})
