// ═══════════════════════════════════════════════════════════════
// COACH — pure helpers behind the trainer's advice:
//   • rateMove / bestCandidate: what each hand card is worth right now and
//     how the card you played compares with the best one (#19)
//   • adviseGoStop: GO or STOP, with the reasons (#20)
//   • findThreats / cardCounter: reading the opponents, counting cards (#21)
// Everything works from what you can see: your hand, the field and every
// captured pile. The order of the draw pile and the AI hands stay hidden.
// ═══════════════════════════════════════════════════════════════
import { DECK, MONTHS, CardType } from './cards'
import { calcScore, cardValue, comboProgress, piCount } from './scoring'
import { HUMAN } from './gameState'
import { goStopThreshold } from './rules'
import type { Card } from './cards'
import type { GameState, MoveReview } from './gameState'

export type Translate = (key: string) => string

/** t(key) with {{name}} placeholders filled in */
export function fmt(t: Translate, key: string, params: Record<string, string | number> = {}): string {
  return Object.entries(params).reduce((s, [k, v]) => s.split(`{{${k}}}`).join(String(v)), t(key))
}

const TYPE_KEY: Record<string, string> = {
  bright: 'typeBright', animal: 'typeAnimal', ribbon: 'typeRibbon', junk: 'typeJunk', double_junk: 'typeDoubleJunk',
}
/** "매화 Animal (끗)" */
export const cardName = (c: Card, t: Translate) => `${MONTHS[c.month - 1].ko} ${t(TYPE_KEY[c.type])}`
const monthName = (m: number) => MONTHS[m - 1].ko

// ───────────────────────────────────────────────────────────────
// THREATS — an opponent one card away from a combo
// ───────────────────────────────────────────────────────────────
const BRIGHTS = [1, 9, 29, 41, 45]
/** Combos made of fixed cards; the label key is the score line's (bd_…) */
const NAMED_COMBOS: Array<{ key: string; label: string; cards: number[] }> = [
  { key: 'gwang', label: 'bd_samgwang', cards: BRIGHTS },
  { key: 'godori', label: 'bd_godori', cards: [5, 13, 30] },
  { key: 'hongdan', label: 'bd_hongdan', cards: [2, 6, 10] },
  { key: 'cheongdan', label: 'bd_cheongdan', cards: [22, 34, 38] },
  { key: 'chodan', label: 'bd_chodan', cards: [14, 18, 26] },
]

export type ThreatAdvice = 'take' | 'hold' | 'avoid'

export interface Threat {
  seat: number        // the opponent close to the combo
  combo: string       // gwang | godori | hongdan | cheongdan | chodan
  label: string       // i18n key of the combo name
  card: Card          // a card that completes it
  advice: ThreatAdvice
}

/**
 * Opponents who need exactly one more card for a combo, with what you can do
 * about it on your turn:
 *  - take:  the card is on the field (or in your hand with a field match) — capture it first
 *  - hold:  it is in your hand with nothing to match — don't throw it away
 *  - avoid: it is unseen; you hold a card of its month that would land on the field
 * Threats you can do nothing about are left out.
 */
export function findThreats(state: GameState, me = HUMAN): Threat[] {
  const mine = state.players[me]
  const takenBy = new Map<number, number>()
  state.players.forEach((p, i) => p.captured.forEach(c => takenBy.set(c.id, i)))
  const onField = new Set(state.field.map(c => c.id))
  const inHand = new Set(mine.hand.map(c => c.id))
  const fieldMonths = new Set(state.field.map(c => c.month))
  const handMonths = new Set(mine.hand.map(c => c.month))

  const threats: Threat[] = []
  state.players.forEach((p, seat) => {
    if (seat === me) return
    for (const combo of NAMED_COMBOS) {
      const have = combo.cards.filter(id => takenBy.get(id) === seat).length
      const need = 3 - have
      if (need !== 1) continue
      for (const id of combo.cards) {
        if (takenBy.has(id)) continue // already gone
        const card = DECK.find(c => c.id === id)!
        let advice: ThreatAdvice | null = null
        if (onField.has(id)) advice = handMonths.has(card.month) ? 'take' : null
        else if (inHand.has(id)) advice = fieldMonths.has(card.month) ? 'take' : 'hold'
        else if (handMonths.has(card.month) && !fieldMonths.has(card.month)) advice = 'avoid'
        if (advice) threats.push({ seat, combo: combo.key, label: combo.label, card, advice })
      }
    }
  })
  return threats
}

export function threatText(th: Threat, name: string, t: Translate): string {
  const key = th.advice === 'take' ? 'threatTake' : th.advice === 'hold' ? 'threatHold' : 'threatAvoid'
  return fmt(t, key, { name, card: cardName(th.card, t), combo: t(th.label), month: monthName(th.card.month) })
}

// ───────────────────────────────────────────────────────────────
// CARD COUNTER — where every card of every month is, as far as you know
// ───────────────────────────────────────────────────────────────
export type CardWhere = 'hand' | 'field' | 'captured' | 'unseen'
export interface CountedCard { card: Card; where: CardWhere; by?: number }

export function cardCounter(state: GameState, me = HUMAN): Array<{ month: number; cards: CountedCard[]; unseen: number }> {
  const hand = new Set(state.players[me].hand.map(c => c.id))
  const field = new Set(state.field.map(c => c.id))
  const takenBy = new Map<number, number>()
  state.players.forEach((p, i) => p.captured.forEach(c => takenBy.set(c.id, i)))
  return MONTHS.map(m => {
    const cards: CountedCard[] = DECK.filter(c => c.month === m.id).map(card =>
      hand.has(card.id) ? { card, where: 'hand' }
        : field.has(card.id) ? { card, where: 'field' }
        : takenBy.has(card.id) ? { card, where: 'captured', by: takenBy.get(card.id) }
        : { card, where: 'unseen' })
    return { month: m.id, cards, unseen: cards.filter(c => c.where === 'unseen').length }
  })
}

// ───────────────────────────────────────────────────────────────
// MOVE RATING — the value of playing each hand card now
// ───────────────────────────────────────────────────────────────
// Combo progress weights: a step towards a 3-card combo matters far more
// than one more ribbon, animal or pi
const PROGRESS_WEIGHT: Record<string, number> = {
  gwang: 9, godori: 9, hongdan: 7, cheongdan: 7, chodan: 7, tti: 2, kkeut: 2, pi: 1.5,
}

export type ReasonKind = 'complete' | 'block' | 'progress' | 'capture' | 'ppeokTake' | 'discardLow' | 'giveAway' | 'discard'

export interface Candidate {
  card: Card
  target: Card | null   // the field card taken (null: discard)
  value: number
  reason: ReasonKind
  combo?: string        // label of the combo completed / advanced / blocked
  n?: number            // count shown in that label (띠 5, 피 10 …)
  blocked?: number      // seat whose combo the move blocks or helps
}

function evaluate(state: GameState, me: number, card: Card, target: Card | null, threats: Threat[]): Candidate {
  const seat = state.players[me]
  const matches = state.field.filter(f => f.month === card.month)
  if (!matches.length) {
    // Discard: you lose the card's value, worse if it hands an opponent a combo card
    const gift = threats.find(th => th.card.id === card.id || (th.advice === 'avoid' && th.card.month === card.month))
    const lowest = seat.hand.every(h => cardValue(h) >= cardValue(card))
    if (gift) return { card, target: null, value: -cardValue(card) / 5 - 30, reason: 'giveAway', combo: gift.label, blocked: gift.seat }
    return { card, target: null, value: -cardValue(card) / 5, reason: lowest ? 'discardLow' : 'discard' }
  }
  const tgt = target ?? matches.reduce((a, b) => (cardValue(b) >= cardValue(a) ? b : a))
  const gained = matches.length === 3 ? [card, ...matches] : [card, tgt]
  const before = calcScore(seat.captured)
  const after = calcScore([...seat.captured, ...gained])
  const pointGain = after.points - before.points
  const oldRows = comboProgress(seat.captured)
  const newRows = comboProgress([...seat.captured, ...gained])
  let progress = 0
  let bestRow: { key: string; label: string; have: number; need: number; gain: number } | null = null
  newRows.forEach((r, i) => {
    const o = oldRows[i]
    const step = (Math.min(r.have, r.need) - Math.min(o.have, o.need)) * PROGRESS_WEIGHT[r.key]
    progress += step
    if (step > 0 && (!bestRow || step > bestRow.gain)) bestRow = { key: r.key, label: r.label, have: r.have, need: r.need, gain: step }
  })
  const block = threats.find(th => gained.some(g => g.id === th.card.id))
  const value = pointGain * 40 + progress + gained.reduce((s, c) => s + cardValue(c), 0) / 5
    + (block ? 30 : 0) + (matches.length === 3 ? 12 : 0)

  if (pointGain > 0) {
    const fresh = after.breakdown.find(b => !before.breakdown.some(x => x.key === b.key)) ?? after.breakdown.find(b => {
      const old = before.breakdown.find(x => x.key === b.key)
      return old && b.pts > old.pts
    })
    return { card, target: tgt, value, reason: 'complete', combo: fresh ? `bd_${fresh.key}` : undefined, n: fresh?.n }
  }
  if (block) return { card, target: tgt, value, reason: 'block', combo: block.label, blocked: block.seat }
  if (matches.length === 3) return { card, target: tgt, value, reason: 'ppeokTake' }
  const row = bestRow as { label: string; have: number; need: number; gain: number } | null
  if (row && row.gain >= 7) return { card, target: tgt, value, reason: 'progress', combo: `${row.label} ${Math.min(row.have, row.need)}/${row.need}` }
  return { card, target: tgt, value, reason: 'capture' }
}

/** Every playable option in hand (each of two possible targets counts separately) */
export function candidates(state: GameState, me = HUMAN): Candidate[] {
  const threats = findThreats(state, me)
  return state.players[me].hand.flatMap(card => {
    const matches = state.field.filter(f => f.month === card.month)
    if (matches.length === 2) return matches.map(m => evaluate(state, me, card, m, threats))
    return [evaluate(state, me, card, null, threats)]
  })
}

export function bestCandidate(state: GameState, me = HUMAN): Candidate | null {
  const all = candidates(state, me)
  if (!all.length) return null
  // Ties: the earlier card in hand
  return all.reduce((a, b) => (b.value > a.value ? b : a))
}

/** Short reason why a candidate is good (or bad), e.g. "completes 홍단" */
export function reasonText(c: Candidate, t: Translate, nameOf: (seat: number) => string): string {
  const p = {
    card: cardName(c.card, t),
    target: c.target ? cardName(c.target, t) : '',
    combo: c.combo ? (c.combo.startsWith('bd_') ? t(c.combo).replace('{{n}}', String(c.n ?? '')).trim() : c.combo) : '',
    name: c.blocked !== undefined ? nameOf(c.blocked) : '',
  }
  return fmt(t, `why_${c.reason}`, p)
}

/** "play 매화 to take the Animal (끗)" / "discard 송학 Junk (피)" */
function actionText(c: Candidate, t: Translate): string {
  return c.target
    ? fmt(t, 'actTake', { month: monthName(c.card.month), target: cardName(c.target, t) })
    : fmt(t, 'actDiscard', { card: cardName(c.card, t) })
}

// Rating thresholds on the value gap to the best option
const GOOD_GAP = 4
const OK_GAP = 15

/**
 * Rate the card you played (and, with two matches, the one you took)
 * against the best option in the same position.
 */
export function rateMove(
  state: GameState, played: Card, chosen: Card | undefined, t: Translate,
  nameOf: (seat: number) => string = () => '', me = HUMAN,
): MoveReview | null {
  const all = candidates(state, me)
  if (!all.length) return null
  const best = all.reduce((a, b) => (b.value > a.value ? b : a))
  const mine = all.find(c => c.card.id === played.id && (!chosen || c.target?.id === chosen.id))
    ?? all.find(c => c.card.id === played.id)
  if (!mine) return null
  const gap = Math.max(0, best.value - mine.value)
  if (gap <= GOOD_GAP) {
    return { verdict: 'good', gap, best: best.card.id, text: `👍 ${fmt(t, 'reviewGood', { why: reasonText(mine, t, nameOf) })}` }
  }
  const sameCard = best.card.id === played.id
  const alt = sameCard && best.target ? fmt(t, 'actChoose', { target: cardName(best.target, t) }) : actionText(best, t)
  const why = reasonText(best, t, nameOf)
  if (gap <= OK_GAP) return { verdict: 'ok', gap, best: best.card.id, text: `👌 ${fmt(t, 'reviewOk', { alt, why })}` }
  return { verdict: 'better', gap, best: best.card.id, text: `💡 ${fmt(t, 'reviewBetter', { alt, why })}` }
}

// ───────────────────────────────────────────────────────────────
// GO / STOP ADVISOR
// ───────────────────────────────────────────────────────────────
export interface GoStopAdvice {
  recommend: 'go' | 'stop'
  reasons: string[]   // 2–3 short lines, most important first
}

/** What the next GO is worth: "+1", "+2", "×2", "×4" … */
export function nextGoValue(goCount: number): string {
  const n = goCount + 1
  return n <= 2 ? `+${n}` : `×${Math.pow(2, n - 2)}`
}

export function adviseGoStop(state: GameState, t: Translate, nameOf: (seat: number) => string, me = HUMAN): GoStopAdvice {
  const n = state.players.length
  const threshold = goStopThreshold(n)
  const seat = state.players[me]
  const opps = state.players.map((p, i) => ({ i, need: Math.max(0, threshold - p.score) })).filter(o => o.i !== me)
  const closest = opps.reduce((a, b) => (b.need < a.need ? b : a))
  const turnsLeft = seat.hand.length
  const danger = closest.need <= (n === 2 ? 2 : 1)
  const brights = seat.captured.filter(c => c.type === CardType.BRIGHT).length
  const pi = piCount(seat.captured)
  const exposure = [
    ...(pi < 6 ? [fmt(t, 'gsPibak', { n: pi })] : []),
    ...(brights === 0 ? [t('gsGwangbak')] : []),
  ]
  const late = turnsLeft <= 2
  const exposed = exposure.length > 0 && closest.need <= Math.ceil(threshold / 2)
  const go = !danger && !late && !exposed

  const oppLine = closest.need === 0
    ? fmt(t, 'gsOppReady', { name: nameOf(closest.i) })
    : fmt(t, 'gsOppNeeds', { name: nameOf(closest.i), n: closest.need })
  const turnsLine = fmt(t, late ? 'gsTurnsFew' : 'gsTurns', { n: turnsLeft })
  const riskLine = fmt(t, 'gsRisk', { extra: exposure.length ? ` + ${exposure.join(' + ')}` : '' })
  const valueLine = fmt(t, 'gsValue', { v: nextGoValue(seat.goCount) })

  const reasons = go
    ? [oppLine, turnsLine, valueLine]
    : danger ? [oppLine, riskLine, turnsLine]
    : late ? [turnsLine, oppLine, riskLine]
    : [riskLine, oppLine, turnsLine]
  return { recommend: go ? 'go' : 'stop', reasons }
}
