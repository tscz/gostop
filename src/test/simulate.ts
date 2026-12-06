// Test kit: drive complete rounds through the real store and check the rules
// after every single action. Used by simulation.test.ts and scenarios.test.ts.
// Works for every table size: seat 0 is you, the other seats are AI players.
import { useGameStore, newSession } from '../store/gameStore'
import { GamePhase, HUMAN } from '../core/gameState'
import { DECK, MONTHS } from '../core/cards'
import { calcScore, cardValue } from '../core/scoring'
import { suggestPlayerCard } from '../core/ai'
import { initState, detectShake, detectPoktan, goStopThreshold, canStop } from '../core/rules'
import en from '../i18n/en.json'
import { seededRandom, setRandom, countByMonth, DEAL_SIZES } from '../core/deck'
import type { GameState } from '../core/gameState'
import type { Card } from '../core/cards'
import type { Rng } from '../core/deck'

export const card = (id: number): Card => DECK.find(c => c.id === id)!
const store = () => useGameStore.getState()
const isJunk = (c: Card) => c.type === 'junk' || c.type === 'double_junk'
const ids = (cs: Card[]) => cs.map(c => c.id)
const minus = (a: Card[], b: Card[]) => a.filter(x => !b.some(y => y.id === x.id))
const me = (s: GameState) => s.players[HUMAN]

// ── Player strategies ─────────────────────────────────────────────────────────
export interface Decision {
  card: (s: GameState) => Card
  choose: (s: GameState) => Card
  goOrStop: (s: GameState) => 'go' | 'stop'
  shake: (s: GameState) => boolean
  poktan: (s: GameState) => boolean
  skipEarly: (s: GameState) => boolean   // use a bonus draw while still holding cards
}

export function strategies(rnd: Rng): Record<string, Decision> {
  const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]
  const best = (s: GameState) => suggestPlayerCard(s)!.card
  return {
    // Every legal choice at random — explores odd paths (early skips, random GO)
    random: {
      card: s => pick(me(s).hand),
      choose: s => pick(s.pendingChoose!.matches),
      goOrStop: () => (rnd() < 0.5 ? 'go' : 'stop'),
      shake: () => rnd() < 0.5,
      poktan: () => rnd() < 0.5,
      skipEarly: () => rnd() < 0.3,
    },
    // Hint-style play, takes every bonus, stops at once
    greedy: {
      card: best,
      choose: s => s.pendingChoose!.matches.reduce((a, b) => (cardValue(b) > cardValue(a) ? b : a)),
      goOrStop: () => 'stop',
      shake: () => true,
      poktan: () => true,
      skipEarly: () => false,
    },
    // Keeps calling GO (up to 4×) to exercise GO bonuses and 고박
    goHappy: {
      card: best,
      choose: s => s.pendingChoose!.matches[0],
      goOrStop: s => (me(s).goCount < 4 ? 'go' : 'stop'),
      shake: () => true,
      poktan: () => true,
      skipEarly: () => false,
    },
    // Weakest card first, declines every bonus
    passive: {
      card: s => me(s).hand.reduce((a, b) => (cardValue(b) < cardValue(a) ? b : a)),
      choose: s => s.pendingChoose!.matches[1],
      goOrStop: () => 'stop',
      shake: () => false,
      poktan: () => false,
      skipEarly: () => false,
    },
  }
}

// ── Invariants checked after every action ─────────────────────────────────────
type Action = 'play' | 'choose' | 'poktan' | 'shake' | 'skip' | 'go' | 'stop' | 'ai'

export class RuleViolation extends Error {}

function fail(msg: string, ctx: string): never {
  throw new RuleViolation(`${msg}\n  at ${ctx}`)
}

function allCards(s: GameState): Card[] {
  return [
    ...s.players.flatMap(p => [...p.hand, ...p.captured]),
    ...s.field, ...s.drawPile,
    ...(s.pendingChoose ? [s.pendingChoose.played] : []),
  ]
}

// Text of every i18n key — a move message containing one means a missing translation
const I18N_KEYS = Object.keys(en).filter(k => /[A-Z]/.test(k))

function checkText(lines: string[], ctx: string): void {
  for (const l of lines) {
    if (!l.trim()) fail('empty message line', ctx)
    if (/\{\{|undefined|NaN|\bnull\b|\[object/.test(l)) fail(`unfilled message: "${l}"`, ctx)
    const key = I18N_KEYS.find(k => new RegExp(`\\b${k}\\b`).test(l))
    if (key) fail(`untranslated key "${key}" in message: "${l}"`, ctx)
  }
}

export function checkState(s: GameState, ctx: string): void {
  const n = s.players.length
  const threshold = goStopThreshold(n)
  if (n < 2 || n > 3) fail(`${n} players at the table`, ctx)
  if (s.players[HUMAN].id !== 0) fail('seat 0 is not you', ctx)
  if (new Set(s.players.map(p => p.id)).size !== n) fail('duplicate participant at the table', ctx)
  if (s.sittingOut !== null && s.players.some(p => p.id === s.sittingOut)) fail('the sitting-out player is at the table', ctx)
  if (s.turn < 0 || s.turn >= n) fail(`turn ${s.turn} is not a seat`, ctx)
  if (s.players.some(p => p.score < 0)) fail('negative score', ctx)
  if (s.lastExp) checkText(s.lastExp.lines, ctx)
  for (const b of s.players.flatMap(p => p.breakdown)) {
    if (!b.label || !Number.isFinite(b.pts)) fail(`bad breakdown entry ${JSON.stringify(b)}`, ctx)
  }
  // 48 cards, each exactly once
  const all = ids(allCards(s))
  if (all.length !== 48 || new Set(all).size !== 48) {
    fail(`card count ${all.length}, distinct ${new Set(all).size} (expected 48)`, ctx)
  }
  // A month can never have all 4 cards on the field (the 4th always captures)
  for (const [m, c] of Object.entries(countByMonth(s.field))) {
    if (c > 3) fail(`${c} cards of month ${m} on the field`, ctx)
  }
  if (s.players.some(p => p.skips < 0)) fail('negative skip counter', ctx)
  if (s.phase === GamePhase.GOSTOP && s.turn !== HUMAN) fail('GO/STOP decision but turn is not yours', ctx)

  if (s.phase !== GamePhase.GAME_OVER) {
    // Live scores always equal the captured piles' value
    s.players.forEach((p, i) => {
      const v = calcScore(p.captured).points
      if (p.score !== v) fail(`seat ${i} score ${p.score} ≠ captured value ${v}`, ctx)
    })
    // Offered specials must be real
    if (s.pendingPoktan) {
      const pk = s.pendingPoktan
      // During your GO/STOP decision the turn is still yours, but the pending
      // Poktan belongs to the next seat, which moves after a GO
      const owner = s.phase === GamePhase.GOSTOP ? (s.turn + 1) % n : s.turn
      const hand = s.players[owner].hand
      const m = pk.handCards[0].month
      if (pk.handCards.length !== 3 || pk.handCards.some(c => c.month !== m || !hand.some(h => h.id === c.id))) {
        fail('pendingPoktan does not match 3 hand cards of one month', ctx)
      }
      if (pk.fieldCard.month !== m || !s.field.some(f => f.id === pk.fieldCard.id)) fail('pendingPoktan field card missing', ctx)
    }
    const you = me(s)
    s.players.forEach((p, i) => {
      if (p.shakeCount !== p.shakenMonths.length || new Set(p.shakenMonths).size !== p.shakenMonths.length) {
        fail(`seat ${i}: shakeCount ${p.shakeCount} but shaken months [${p.shakenMonths}]`, ctx)
      }
    })
    // A 뻑 pile is three cards of its month on the field
    for (const [m, seat] of Object.entries(s.ppeokBy)) {
      if (s.field.filter(f => f.month === Number(m)).length !== 3) fail(`뻑 of month ${m} without three cards on the field`, ctx)
      if (seat < 0 || seat >= n) fail(`뻑 of month ${m} owned by seat ${seat}`, ctx)
    }
    for (const sh of s.pendingShake) {
      const m = sh.handCards[0].month
      if (you.shakenMonths.includes(m)) fail(`month ${m} offered for a second shake`, ctx)
      if (sh.handCards.some(c => c.month !== m || !you.hand.some(h => h.id === c.id))) fail('pendingShake cards not in hand', ctx)
      if (s.field.some(f => f.month === m)) fail('pendingShake offered while that month is on the field', ctx)
    }
    if (s.phase === GamePhase.CHOOSE_MATCH) {
      const pc = s.pendingChoose
      if (!pc || pc.matches.length !== 2 || pc.matches.some(m => m.month !== pc.played.month || !s.field.some(f => f.id === m.id))) {
        fail('CHOOSE_MATCH without two same-month field cards', ctx)
      }
    }
  } else {
    // Final scores equal their itemised breakdown
    s.players.forEach((p, i) => {
      const sum = p.breakdown.reduce((t, b) => t + b.pts, 0)
      if (p.score !== sum) fail(`seat ${i} final score ${p.score} ≠ breakdown sum ${sum}`, ctx)
    })
    if (s.isNagari !== (s.winner === null)) fail(`isNagari=${s.isNagari} but winner ${s.winner}`, ctx)
    if (s.isNagari && s.endReason !== 'natural') fail(`Nagari after ${s.endReason}`, ctx)
    if (s.winner !== null && s.players[s.winner].score < 1) fail(`seat ${s.winner} wins with ${s.players[s.winner].score} points`, ctx)
    if (s.endReason === 'natural') {
      // Every turn was used: all hands and the pile are empty
      if (s.players.some(p => p.hand.length) || s.drawPile.length) {
        fail(`natural end with cards left (hands ${s.players.map(p => p.hand.length)}, pile ${s.drawPile.length})`, ctx)
      }
    }
  }
}

export function checkTransition(prev: GameState, next: GameState, action: Action, ctx: string): void {
  checkState(next, ctx)
  if (prev.phase === GamePhase.GAME_OVER) fail('action after game over', ctx)

  const n = prev.players.length
  const moverIsAI = action === 'ai'
  const mover = moverIsAI ? prev.turn : HUMAN
  if (moverIsAI && mover === HUMAN) fail('AI move on your turn', ctx)
  const moved = ['play', 'choose', 'poktan', 'skip', 'ai'].includes(action) && next.phase !== GamePhase.CHOOSE_MATCH
  // Captures: mover never loses cards; opponents only lose stolen junk (one
  // each per steal); every other newly captured card has a same-month partner.
  const mPrev = prev.players[mover].captured
  const mNext = next.players[mover].captured
  if (minus(mPrev, mNext).length) fail('mover lost captured cards', ctx)
  if (moved) {
    const gained = minus(mNext, mPrev)
    let stolen: Card[] = []
    prev.players.forEach((p, i) => {
      if (i === mover) return
      const q = next.players[i]
      const lost = minus(p.captured, q.captured)
      if (minus(q.captured, p.captured).length) fail(`seat ${i} gained captured cards on seat ${mover}'s turn`, ctx)
      if (lost.some(c => !isJunk(c))) fail('stole a non-junk card', ctx)
      // At most: 뻑 먹기 by hand and by pile card (2 each when it's your own 뻑) + 싹쓸이
      if (lost.length > 5) fail(`stole ${lost.length} cards from seat ${i} in one move`, ctx)
      stolen = [...stolen, ...lost]
    })
    if (minus(stolen, gained).length) fail('stolen card went missing', ctx)
    const won = minus(gained, stolen)
    for (const c of won) {
      if (won.filter(o => o.month === c.month).length < 2) fail(`captured ${MONTHS[c.month - 1].ko} (${c.id}) without a same-month partner`, ctx)
    }
    // Exactly one pile card per move (if any were left)
    const drew = prev.drawPile.length - next.drawPile.length
    if (drew !== Math.min(1, prev.drawPile.length)) fail(`move drew ${drew} cards`, ctx)
    // Hand cards used: 1 for a play, 3 for a Poktan, 0 for a skip
    const handPrev = prev.players[mover].hand.length + (!moverIsAI && prev.pendingChoose ? 1 : 0)
    const used = handPrev - next.players[mover].hand.length
    const expected = action === 'poktan' || (moverIsAI && prev.pendingPoktan) ? 3
      : action === 'skip' || (moverIsAI && prev.players[mover].hand.length === 0) ? 0 : 1
    if (used !== expected) fail(`${action} used ${used} hand cards, expected ${expected}`, ctx)
    if (next.history.length !== prev.history.length + 1) fail('move did not add exactly one history entry', ctx)
    if (next.history[next.history.length - 1].who !== mover) fail('history entry names the wrong mover', ctx)
    if (next.phase !== GamePhase.GAME_OVER) {
      const expectTurn = next.phase === GamePhase.GOSTOP ? HUMAN : (mover + 1) % n
      if (next.turn !== expectTurn) fail(`turn is ${next.turn} after ${action}, expected ${expectTurn}`, ctx)
    }
    // GO/STOP is offered exactly when you reached the threshold (and gained since the last GO)
    if (!moverIsAI && next.phase !== GamePhase.GAME_OVER) {
      const y = me(next)
      const due = y.score >= goStopThreshold(n) && (y.goCount === 0 || y.score > y.scoreAtLastGo)
      if (due !== (next.phase === GamePhase.GOSTOP)) fail(`GO/STOP offered=${next.phase === GamePhase.GOSTOP}, due=${due} at ${y.score} pts`, ctx)
    }
  }
  // Completeness: when it's your move, every legal special is offered
  if (next.phase === GamePhase.SELECT && next.turn === HUMAN && moved) {
    const y = me(next)
    const shakes = detectShake(y.hand, next.field, y.shakenMonths).map(x => x.handCards[0].month).sort()
    const offered = next.pendingShake.map(x => x.handCards[0].month).sort()
    if (shakes.join() !== offered.join()) fail(`Shake offered for [${offered}] but eligible [${shakes}]`, ctx)
    const pk = detectPoktan(y.hand, next.field)
    if (!!pk !== !!next.pendingPoktan) fail(`Poktan offered=${!!next.pendingPoktan}, eligible=${!!pk}`, ctx)
  }
  if (me(next).goCount < me(prev).goCount) fail('GO count went down', ctx)
  if (moverIsAI && prev.players[mover].hand.length === 0 && prev.players[mover].skips > 0) {
    if (next.players[mover].skips !== prev.players[mover].skips - 1) fail('AI bonus draw did not use a skip', ctx)
  }
  // Who wins: whoever calls STOP; at a natural end the last mover if it may
  // stop (raw score, GO rule), otherwise Nagari; 3뻑 wins at once
  const rawSeat = (i: number) => {
    const p = next.players[i]
    return { ...p, score: calcScore(p.captured).points }
  }
  if (next.phase === GamePhase.GAME_OVER) {
    const expectWinner = next.endReason === 'aiStop' || next.endReason === 'threePpeok' ? mover
      : next.endReason === 'stop' ? HUMAN
      : next.endReason === 'natural' ? (canStop(rawSeat(mover), n) ? mover : null)
      : next.winner
    if (next.winner !== expectWinner) fail(`${next.endReason} end: winner ${next.winner}, expected ${expectWinner}`, ctx)
    if (next.endReason === 'aiStop' && !canStop(rawSeat(mover), n)) fail('AI stopped without being allowed to', ctx)
    if (next.endReason === 'threePpeok' && next.players[mover].ppeoks < 3) fail('3뻑 win with fewer than 3 뻑', ctx)
  }

  if (action === 'shake') {
    if (me(next).shakeCount !== me(prev).shakeCount + 1) fail('shake did not count', ctx)
    if (ids(me(next).hand).join() !== ids(me(prev).hand).join() || next.turn !== HUMAN) fail('shake changed hand or turn', ctx)
  }
  if (action === 'go' && (me(next).goCount !== me(prev).goCount + 1 || next.turn !== 1)) fail('GO did not count or pass the turn', ctx)
}

// ── Round driver ──────────────────────────────────────────────────────────────
/** Rule events a round went through, read off the state changes */
export type RuleEvent = 'ppeok' | 'ppeokTake' | 'ownPpeok' | 'sweep' | 'aiGo' | 'aiShake'

export interface RoundLog {
  final: GameState
  actions: Action[]
  events: Set<RuleEvent>
}

function ruleEvents(s: GameState, next: GameState, events: Set<RuleEvent>): void {
  const mover = s.turn
  if (next.players.some((p, i) => p.ppeoks > s.players[i].ppeoks)) events.add('ppeok')
  for (const [m, owner] of Object.entries(s.ppeokBy)) {
    if (!(m in next.ppeokBy)) {
      events.add('ppeokTake')
      if (owner === mover) events.add('ownPpeok')
    }
  }
  if (s.field.length > 0 && next.field.length === 0) events.add('sweep')
  next.players.forEach((p, i) => {
    if (i === HUMAN) return
    if (p.goCount > s.players[i].goCount) events.add('aiGo')
    if (p.shakeCount > s.players[i].shakeCount) events.add('aiShake')
  })
}

/** Play the current store round to the end, checking every action. */
export function playToEnd(d: Decision, ctx: string, maxActions = 120): RoundLog {
  const actions: Action[] = []
  const events = new Set<RuleEvent>()
  checkState(store().state, `${ctx} deal`)
  for (let i = 0; i < maxActions; i++) {
    const s = store().state
    if (s.phase === GamePhase.GAME_OVER) return { final: s, actions, events }
    let action: Action
    const api = store()
    if (s.phase === GamePhase.GOSTOP) {
      action = d.goOrStop(s)
      action === 'go' ? api.callGo() : api.callStop()
    } else if (s.phase === GamePhase.CHOOSE_MATCH) {
      action = 'choose'; api.chooseMatch(d.choose(s))
    } else if (s.turn !== HUMAN) {
      action = 'ai'; api.playAiTurn()
    } else if (s.pendingShake.length && d.shake(s)) {
      action = 'shake'; api.declareShake(s.pendingShake[0])
    } else if (s.pendingPoktan && d.poktan(s)) {
      action = 'poktan'; api.declarePoktan()
    } else if (me(s).skips > 0 && (!me(s).hand.length || d.skipEarly(s))) {
      action = 'skip'; api.skipHandCard()
    } else {
      action = 'play'; api.playCard(d.card(s))
    }
    const next = store().state
    if (next === s) fail(`${action} was ignored by the store`, `${ctx} #${i}`)
    actions.push(action)
    checkTransition(s, next, action, `${ctx} #${i} ${action}`)
    ruleEvents(s, next, events)
  }
  fail(`round did not finish within ${maxActions} actions`, ctx)
}

/** Start a fresh session dealt from `seed` (participants: you + 1–3 AI). */
export function dealSeeded(seed: number, participants = 2): void {
  setRandom(seededRandom(seed))
  store().endSession(participants)
}

/** Start a session from a fixed deck order. */
export function dealFixed(deck: Card[], nagariMultiplier = 1, participants = 2): void {
  useGameStore.setState({
    state: initState({ deck, nagariMultiplier, participants }),
    session: newSession(participants, nagariMultiplier),
  })
}

/**
 * Build a full deck order from the cards a scenario cares about. Unlisted
 * slots are filled round-robin across months the scenario doesn't use, so the
 * filler doesn't create accidental matches. `players` = seats at the table
 * (2: you + AI, 3: you + AI + AI2).
 */
export function rig(
  spec: { player?: number[]; ai?: number[]; ai2?: number[]; field?: number[]; pile?: number[] },
  players = 2,
): Card[] {
  const handSpecs = [spec.player, spec.ai, spec.ai2].slice(0, players)
  const used = new Set([...handSpecs.flatMap(h => h ?? []), ...(spec.field ?? []), ...(spec.pile ?? [])])
  const months = new Set([...used].map(id => card(id).month))
  const rest = DECK.filter(c => !used.has(c.id))
  // round-robin: unused months first, one card per month per pass
  const byMonth = new Map<number, Card[]>()
  for (const c of rest) byMonth.set(c.month, [...(byMonth.get(c.month) ?? []), c])
  const order = [...byMonth.keys()].sort((a, b) => Number(months.has(a)) - Number(months.has(b)) || a - b)
  const filler: Card[] = []
  for (let pass = 0; filler.length < rest.length; pass++) {
    for (const m of order) { const c = byMonth.get(m)![pass]; if (c) filler.push(c) }
  }
  const take = (ids: number[] = [], n: number) => {
    const out = ids.map(card)
    while (out.length < n) out.push(filler.shift()!)
    return out
  }
  const { hand, field } = DEAL_SIZES[players]
  const hands = handSpecs.map(h => take(h, hand))
  const f = take(spec.field, field)
  const pile = take(spec.pile, 48 - players * hand - field)
  return [...hands.flat(), ...f, ...pile]
}
