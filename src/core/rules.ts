import { CardType, MONTHS } from './cards'
import { GamePhase, HUMAN } from './gameState'
import { calcScore, finaliseScore, collectFromLosers, applyNagariMultiplier, cardValue } from './scoring'
import { buildExplanation } from './moveExplainer'
import { breakdownLabel } from './labels'
import { deal } from './deck'
import type { Card } from './cards'
import type { GameState, MoveExplanation, PendingPoktan, PendingShake, ScoreBreakdown, Seat } from './gameState'

// Points needed to call GO/STOP: 7 in two-player 맞고, 3 with three players
export function goStopThreshold(players: number): number {
  return players === 2 ? 7 : 3
}

// ═══════════════════════════════════════════════════════════════
// RESOLVE GAME END — shared by every way a round can end
// Takes the seats with their final (GO/shake-multiplied) scores. Nagari
// (natural ends only): nobody reached the threshold and nobody called GO.
// Otherwise the highest score wins and collects from every loser, with
// loser penalties and the nagari multiplier; a tie for the top is a draw.
// ═══════════════════════════════════════════════════════════════
export interface GameEndResult {
  players: Seat[]
  winner: GameState['winner']
  isNagari: boolean
}

export function resolveGameEnd(players: Seat[], nagariMultiplier: number, isNaturalEnd: boolean): GameEndResult {
  const threshold = goStopThreshold(players.length)
  if (isNaturalEnd && players.every(p => p.goCount === 0 && p.score < threshold)) {
    return { players, winner: null, isNagari: true }
  }
  const top = Math.max(...players.map(p => p.score))
  const leaders = players.flatMap((p, i) => (p.score === top ? [i] : []))
  if (leaders.length > 1) return { players, winner: 'draw', isNagari: false }
  const w = leaders[0]
  const win = players[w]
  let { finalScore, breakdown } = collectFromLosers(win.score, win.breakdown, win.captured, players.filter((_, i) => i !== w))
  ;({ finalScore, breakdown } = applyNagariMultiplier(finalScore, breakdown, nagariMultiplier))
  return {
    players: players.map((p, i) => (i === w ? { ...p, score: finalScore, breakdown } : p)),
    winner: w,
    isNagari: false,
  }
}

// GO + shake multipliers on every seat's live score (only you can call GO or
// shake, so the AI seats keep their score), then resolve the winner.
export function endRound(players: Seat[], nagariMultiplier: number, isNaturalEnd: boolean): GameEndResult {
  const finalised = players.map(p => {
    const { finalScore, breakdown } = finaliseScore(p.score, p.goCount, p.shakeCount, p.breakdown)
    return { ...p, score: finalScore, breakdown }
  })
  return resolveGameEnd(finalised, nagariMultiplier, isNaturalEnd)
}

// ═══════════════════════════════════════════════════════════════
// SHARED HELPERS
// ═══════════════════════════════════════════════════════════════
const isJunk = (c: Card) => c.type === CardType.JUNK || c.type === CardType.DOUBLE_JUNK

// A move in progress: the mover's growing pile, everyone's seats, the table.
interface Move {
  players: Seat[]
  mover: number
  captured: Card[]
  field: Card[]
  pile: Card[]
}

function startMove(state: GameState): Move {
  return {
    players: state.players,
    mover: state.turn,
    captured: [...state.players[state.turn].captured],
    field: [...state.field],
    pile: [...state.drawPile],
  }
}

// 쪽 · 따닥 · 싹쓸이 · 폭탄: take one junk card from every opponent who has one
function stealJunk(m: Move): void {
  m.players = m.players.map((p, i) => {
    if (i === m.mover) return p
    const junk = p.captured.find(isJunk)
    if (!junk) return p
    m.captured = [...m.captured, junk]
    return { ...p, captured: p.captured.filter(c => c.id !== junk.id) }
  })
}

interface DrawResult {
  drawn: Card | undefined
  drawnMatches: Card[]
  special: 'ppeok' | 'ttadak' | null
}

// Flip the top pile card and resolve it against the field (no hand card involved):
// used by Poktan and by Skip turns.
function resolveDraw(m: Move): DrawResult {
  const drawn = m.pile.shift()
  let special: DrawResult['special'] = null
  if (!drawn) return { drawn, drawnMatches: [], special }
  const drawnMatches = m.field.filter(f => f.month === drawn.month)
  if (drawnMatches.length === 0) {
    m.field = [...m.field, drawn]
  } else if (drawnMatches.length === 1) {
    m.field = m.field.filter(f => f.id !== drawnMatches[0].id)
    m.captured = [...m.captured, drawn, drawnMatches[0]]
  } else if (drawnMatches.length === 2) {
    // Ppeok: drawn hits 2 field cards → all 3 stay
    special = 'ppeok'
    m.field = [...m.field, drawn]
  } else {
    // Ttadak from draw pile: all 4 collected + steal
    special = 'ttadak'
    m.field = m.field.filter(f => !drawnMatches.some(x => x.id === f.id))
    m.captured = [...m.captured, drawn, ...drawnMatches]
    stealJunk(m)
  }
  return { drawn, drawnMatches, special }
}

// Round ends when every hand and the pile are empty, or when the player about
// to move has no hand card and cannot skip (no skips left or nothing to draw).
function isRoundOver(players: Seat[], drawPile: Card[], next: number): boolean {
  if (players.every(p => p.hand.length === 0) && drawPile.length === 0) return true
  const p = players[next]
  return p.hand.length === 0 && (p.skips === 0 || drawPile.length === 0)
}

// Shared tail of every move: re-score all piles (a steal can cost a victim
// points), check for the end of the round, offer GO/STOP to you, pass the
// turn on and detect the next mover's Poktan (and your Shake).
function finishMove(state: GameState, m: Move, seat: Partial<Seat>, exp: MoveExplanation): GameState {
  let players = m.players.map((p, i) => {
    const s = i === m.mover ? { ...p, ...seat, captured: m.captured } : p
    const { points, breakdown } = calcScore(s.captured)
    return { ...s, score: points, breakdown }
  })
  const next = (m.mover + 1) % players.length
  const gameOver = isRoundOver(players, m.pile, next)
  let phase: GameState['phase'] = GamePhase.SELECT
  let winner: GameState['winner'] = null
  let isNagari = false
  if (gameOver) {
    const end = endRound(players, state.nagariMultiplier, true)
    players = end.players
    winner = end.winner
    isNagari = end.isNagari
    phase = GamePhase.GAME_OVER
  } else if (m.mover === HUMAN) {
    // R9: after calling GO, you must gain ≥1 point before calling GO/STOP again
    const me = players[HUMAN]
    const gained = me.goCount > 0 ? me.score > me.scoreAtLastGo : true
    if (me.score >= goStopThreshold(players.length) && gained) phase = GamePhase.GOSTOP
  }
  // During your GO/STOP decision the pending Poktan already belongs to the next mover
  const pendingPoktan = !gameOver ? detectPoktan(players[next].hand, m.field) : null
  // Shake is only offered to you (the AI never shakes)
  const pendingShake = !gameOver && next === HUMAN
    ? detectShake(players[HUMAN].hand, m.field, players[HUMAN].shakenMonths)
    : []
  return {
    ...state,
    _hadTwoMatches: false,
    players,
    field: m.field,
    drawPile: m.pile,
    // While you decide GO/STOP the turn stays with you; callGo passes it on
    turn: phase === GamePhase.GOSTOP ? m.mover : next,
    phase,
    lastExp: exp,
    history: [...state.history, exp],
    pendingChoose: null,
    pendingPoktan,
    pendingShake,
    winner,
    isNagari,
    endReason: gameOver ? 'natural' : null,
  }
}

function newCategoryLines(breakdown: ScoreBreakdown[], prevBD: ScoreBreakdown[], t: (key: string) => string): string[] {
  return breakdown
    .filter(b => !prevBD.some(p => p.key === b.key))
    .map(b => t('coachNewCategory').replace('{{emoji}}', b.emoji).replace('{{label}}', breakdownLabel(b, t)).replace('{{pts}}', String(b.pts)))
}

// ═══════════════════════════════════════════════════════════════
// DETECT POKTAN
// Returns the first month where the given hand has 3 cards and
// the field has at least 1 card of that month. Since each month
// has 4 cards, 3 in hand guarantees at most 1 can be on the field.
// ═══════════════════════════════════════════════════════════════
export function detectPoktan(hand: Card[], field: Card[]): PendingPoktan | null {
  const byMonth = new Map<number, Card[]>()
  for (const c of hand) {
    if (!byMonth.has(c.month)) byMonth.set(c.month, [])
    byMonth.get(c.month)!.push(c)
  }
  for (const [month, cards] of byMonth) {
    if (cards.length >= 3) {
      const fieldCard = field.find(f => f.month === month)
      if (fieldCard) return { handCards: cards.slice(0, 3), fieldCard }
    }
  }
  return null
}

// ═══════════════════════════════════════════════════════════════
// DETECT SHAKE (흔들기)
// Returns cards if the hand has 3 of the same month with NO
// matching card on the field (distinct from Poktan which requires
// exactly 1 matching field card).
// ═══════════════════════════════════════════════════════════════
export function detectShake(hand: Card[], field: Card[], alreadyShaken: number[] = []): PendingShake[] {
  const byMonth = new Map<number, Card[]>()
  for (const c of hand) {
    if (!byMonth.has(c.month)) byMonth.set(c.month, [])
    byMonth.get(c.month)!.push(c)
  }
  const result: PendingShake[] = []
  for (const [month, cards] of byMonth) {
    // Each month can be shaken only once per round
    if (cards.length >= 3 && !alreadyShaken.includes(month)) {
      const fieldCard = field.find(f => f.month === month)
      if (!fieldCard) result.push({ handCards: cards.slice(0, 3) })
    }
  }
  return result
}

// ═══════════════════════════════════════════════════════════════
// APPLY SHAKE (흔들기)
// You declare a shake: increments shakeCount, clears the pending
// flag. The turn stays with you — you still play.
// ═══════════════════════════════════════════════════════════════
export function applyShake(
  state: GameState,
  shake: PendingShake,
  t: (key: string) => string,
): GameState {
  const me = state.players[HUMAN]
  const exp: MoveExplanation = {
    lines: [`👋 ${t('shakeDone')}`],
    quality: 'good',
    delta: 0,
    newPts: me.score,
    who: HUMAN,
  }
  return {
    ...state,
    players: state.players.map((p, i) => (i === HUMAN
      ? { ...p, shakeCount: p.shakeCount + 1, shakenMonths: [...p.shakenMonths, shake.handCards[0].month] }
      : p)),
    pendingShake: [],
    lastExp: exp,
    history: [...state.history, exp],
  }
}

// ═══════════════════════════════════════════════════════════════
// SEATING — who plays this round
// Up to three participants all play. With four (you + 3 AI) one AI sits
// out each round, in turn (광 팔기 seat): round 1 → AI 1, round 2 → AI 2, …
// You always play and always lead.
// ═══════════════════════════════════════════════════════════════
export function seating(participants: number, round: number): { ids: number[]; sittingOut: number | null } {
  if (participants < 2 || participants > 4) throw new Error(`seating: ${participants} participants not supported`)
  const all = Array.from({ length: participants }, (_, i) => i)
  if (participants < 4) return { ids: all, sittingOut: null }
  const sittingOut = 1 + ((round - 1) % 3)
  return { ids: all.filter(id => id !== sittingOut), sittingOut }
}

export function emptySeat(id: number, hand: Card[] = []): Seat {
  return {
    id, hand, captured: [], score: 0, breakdown: [],
    goCount: 0, scoreAtLastGo: 0, shakeCount: 0, shakenMonths: [], skips: 0,
  }
}

// ═══════════════════════════════════════════════════════════════
// INIT STATE
// ═══════════════════════════════════════════════════════════════
export interface InitOpts {
  nagariMultiplier?: number
  /** Fixed 48-card order instead of a shuffle (tests) */
  deck?: Card[]
  /** You + AI opponents: 2–4 (default 2) */
  participants?: number
  /** Session round (1-based) — decides who sits out with 4 participants */
  round?: number
}

export function initState(opts: InitOpts = {}): GameState {
  const { ids, sittingOut } = seating(opts.participants ?? 2, opts.round ?? 1)
  const { hands, field, drawPile, instantWin } = deal(ids.length, opts.deck)
  const nagariMultiplier = opts.nagariMultiplier ?? 1
  const players = ids.map((id, i) => emptySeat(id, hands[i]))

  const base: GameState = {
    players,
    sittingOut,
    field,
    drawPile,
    turn: HUMAN,
    phase: GamePhase.SELECT,
    lastExp: null,
    history: [],
    pendingChoose: null,
    pendingPoktan: detectPoktan(players[HUMAN].hand, field),
    pendingShake: detectShake(players[HUMAN].hand, field),
    message: '',
    winner: null,
    _hadTwoMatches: false,
    isNagari: false,
    nagariMultiplier,
    endReason: null,
  }

  // Rule: a player with 4 of same month in hand wins immediately (5pts, scaled by nagariMultiplier)
  if (instantWin !== null) {
    const bomb = { key: 'bomb', emoji: '💣', label: '네 장 폭탄! Instant Win', pts: 5 }
    const { finalScore, breakdown } = applyNagariMultiplier(5, [bomb], nagariMultiplier)
    return {
      ...base,
      players: players.map((p, i) => (i === instantWin ? { ...p, score: finalScore, breakdown } : p)),
      turn: instantWin,
      phase: GamePhase.GAME_OVER,
      pendingPoktan: null,
      pendingShake: [],
      message: instantWin === HUMAN ? '💣 4장 폭탄! 즉시 승리!' : '💣 AI 4장 폭탄!',
      winner: instantWin,
      endReason: 'instant',
    }
  }
  return base
}

// ═══════════════════════════════════════════════════════════════
// APPLY POKTAN
// Executes a Poktan declaration by the player to move: capture 3 hand
// cards + 1 field card, steal 1 junk from each opponent, flip the pile.
// ═══════════════════════════════════════════════════════════════
export function applyPoktan(
  state: GameState,
  t: (key: string) => string,
): GameState {
  const { handCards, fieldCard } = state.pendingPoktan!
  const m = startMove(state)
  const seat = state.players[m.mover]
  const isAI = m.mover !== HUMAN

  // Capture all 4 cards
  m.captured = [...m.captured, ...handCards, fieldCard]
  const handCardIds = new Set(handCards.map(c => c.id))
  const hand = seat.hand.filter(c => !handCardIds.has(c.id))
  m.field = m.field.filter(f => f.id !== fieldCard.id)

  stealJunk(m)

  // A bomb turn still flips the top pile card, like any other turn
  const draw = resolveDraw(m)

  const { points: newPts, breakdown } = calcScore(m.captured)
  const delta = newPts - seat.score
  const exp: MoveExplanation = {
    lines: [
      `💣 ${t(isAI ? 'poktanDoneAi' : 'poktanDone')}`,
      ...drawLines(draw, isAI, t),
      ...(delta > 0 ? [`+${delta} ${t('pts')} (${t('total')}: ${newPts})`] : []),
      ...newCategoryLines(breakdown, seat.breakdown, t),
    ],
    quality: 'excellent',
    delta,
    newPts,
    who: m.mover,
  }

  // Poktan grants the bomber 2 skip turns (they played 2 extra cards)
  return { ...finishMove(state, m, { hand, skips: seat.skips + 2 }, exp), message: '' }
}

// ═══════════════════════════════════════════════════════════════
// APPLY TURN — the player to move (state.turn) plays `played`
// ═══════════════════════════════════════════════════════════════
export function applyTurn(
  state: GameState,
  played: Card,
  t: (key: string) => string,
  /** With two field matches: the one you chose (AI picks the more valuable) */
  chosenMatch?: Card,
): GameState {
  const m = startMove(state)
  const seat = state.players[m.mover]
  let special: string | null = null
  // Flag from chooseMatch: you had 2 field matches for played.month
  let hadTwoMatches = state._hadTwoMatches || false

  // Hand card
  const handMatches = m.field.filter(f => f.month === played.month)
  if (handMatches.length === 0) {
    m.field = [...m.field, played]
  } else if (handMatches.length === 1) {
    m.field = m.field.filter(f => f.id !== handMatches[0].id)
    m.captured = [...m.captured, played, handMatches[0]]
  } else if (handMatches.length === 2) {
    // You: the card picked in CHOOSE_MATCH. AI: the higher-value match.
    const chosen = chosenMatch && handMatches.some(x => x.id === chosenMatch.id)
      ? chosenMatch
      : handMatches.reduce((best, x) => cardValue(x) >= cardValue(best) ? x : best)
    m.field = m.field.filter(f => f.id !== chosen.id)
    m.captured = [...m.captured, played, chosen]
    hadTwoMatches = true // needed so the draw-phase ttadak check fires
  } else if (handMatches.length === 3) {
    // Sa-ssak (싹쓸이): played card sweeps all 3 remaining field cards of same month
    m.field = m.field.filter(f => !handMatches.some(x => x.id === f.id))
    m.captured = [...m.captured, played, ...handMatches]
    special = 'sassak'
    stealJunk(m)
  }

  // Draw card
  const drawn = m.pile.shift()
  let drawnMatches: Card[] = []
  if (drawn) {
    drawnMatches = m.field.filter(f => f.month === drawn.month)

    if (drawnMatches.length === 0) {
      // No match: drawn goes to field
      m.field = [...m.field, drawn]
    } else if (drawnMatches.length === 1) {
      // R4: Ttadak — 2 field matches, chose 1, unchosen is still on field,
      // and drawn card is the 4th card of same month → collect all 4 + steal pi
      if (!special && hadTwoMatches && drawn.month === played.month) {
        m.field = m.field.filter(f => f.id !== drawnMatches[0].id)
        m.captured = [...m.captured, drawn, drawnMatches[0]]
        special = 'ttadak'
        stealJunk(m)
      } else {
        // Normal capture of drawn + field card
        m.field = m.field.filter(f => f.id !== drawnMatches[0].id)
        m.captured = [...m.captured, drawn, drawnMatches[0]]
        // Chok: hand card had no match (discarded), drawn matched it
        if (!special && handMatches.length === 0 && drawnMatches[0].id === played.id) {
          special = 'chok'
          stealJunk(m)
        }
      }
    } else if (drawnMatches.length === 2) {
      // R2: Ppeok — drawn hits 2 field cards of same month → all 3 stay on field
      special = 'ppeok'
      m.field = [...m.field, drawn]
    } else if (drawnMatches.length === 3) {
      // Ttadak from draw pile hitting 3 field cards → all 4 collected
      m.field = m.field.filter(f => !drawnMatches.some(x => x.id === f.id))
      m.captured = [...m.captured, drawn, ...drawnMatches]
      special = 'ttadak'
      stealJunk(m)
    }
  }

  const { points: newPts, breakdown } = calcScore(m.captured)
  const exp: MoveExplanation = buildExplanation({
    played,
    handMatches,
    drawn,
    drawnMatches,
    prevPts: seat.score,
    newPts,
    breakdown,
    prevBreakdown: seat.breakdown,
    special,
    who: m.mover,
    threshold: goStopThreshold(state.players.length),
    t,
  })

  // Skips are only consumed by applySkipTurn — playing a real card keeps them banked
  return finishMove(state, m, { hand: seat.hand.filter(c => c.id !== played.id) }, exp)
}

// ═══════════════════════════════════════════════════════════════
// APPLY SKIP TURN — post-poktan bonus draw
// The mover flips a pile card without playing a hand card and uses
// up one skip. Works for you and the AI.
// ═══════════════════════════════════════════════════════════════
export function applySkipTurn(
  state: GameState,
  t: (key: string) => string,
): GameState {
  const m = startMove(state)
  const seat = state.players[m.mover]
  const isAI = m.mover !== HUMAN
  const draw = resolveDraw(m)

  const { points: newPts, breakdown } = calcScore(m.captured)
  const delta = newPts - seat.score
  const exp: MoveExplanation = {
    lines: [
      `⏭️ ${t(isAI ? 'skipDoneAi' : 'skipHandCard')}`,
      ...drawLines(draw, isAI, t),
      ...(delta > 0 ? [`+${delta} ${t('pts')} (${t('total')}: ${newPts})`] : []),
      ...newCategoryLines(breakdown, seat.breakdown, t),
    ],
    quality: 'neutral',
    delta,
    newPts,
    who: m.mover,
  }

  return finishMove(state, m, { skips: Math.max(0, seat.skips - 1) }, exp)
}

// Coach lines for a pile flip that isn't tied to a hand card (Poktan, Skip)
function drawLines(draw: DrawResult, isAI: boolean, t: (key: string) => string): string[] {
  if (!draw.drawn) return []
  const month = MONTHS[draw.drawn.month - 1].ko
  const typeKey: Record<string, string> = {
    bright: 'typeBright', animal: 'typeAnimal', ribbon: 'typeRibbon', junk: 'typeJunk', double_junk: 'typeDoubleJunk',
  }
  if (draw.special === 'ppeok') return [t('coachPpeok').replace('{{month}}', month)]
  if (draw.drawnMatches.length > 0) {
    const best = [draw.drawn, ...draw.drawnMatches].reduce((a, b) => (cardValue(b) > cardValue(a) ? b : a))
    const line = t(isAI ? 'coachAiDrewMatch' : 'coachDrewMatch').replace('{{month}}', month).replace('{{type}}', t(typeKey[best.type]))
    return draw.special === 'ttadak' ? [line, t(isAI ? 'coachAiTtadak' : 'coachTtadak')] : [line]
  }
  return [
    isAI
      ? t('coachAiDrewField').replace('{{month}}', month)
      : t('coachDrewField').replace('{{month}}', month).replace('{{type}}', t(typeKey[draw.drawn.type])),
  ]
}
