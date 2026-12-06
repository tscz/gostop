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

// Instant wins (총통: all four cards of a month dealt to you; 3뻑: a third 뻑
// in one round) are worth a fixed score
export const INSTANT_WIN_POINTS = 10

/**
 * May this seat call STOP right now? It needs the threshold, and after a GO
 * at least one more point than when it called GO (R9).
 */
export function canStop(p: Seat, players: number): boolean {
  return p.score >= goStopThreshold(players) && (p.goCount === 0 || p.score > p.scoreAtLastGo)
}

// ═══════════════════════════════════════════════════════════════
// ROUND END
// A round has a winner only when someone STOPs: you or an AI calling STOP,
// or the last mover of the round when it may stop (it stops automatically).
// Otherwise — nobody reached the threshold, or the GO caller didn't score
// again before the cards ran out — the round is Nagari.
// The winner's score gets its GO / shake / poktan / 멍따 bonuses, then it
// collects from every loser with their penalties, times the Nagari multiplier.
// ═══════════════════════════════════════════════════════════════
export interface GameEndResult {
  players: Seat[]
  winner: number | null
  isNagari: boolean
}

export type RoundEnd =
  | { stopper: number }      // seat that called STOP
  | { lastMover: number }    // the cards ran out after this seat's move

function finalise(p: Seat): Seat {
  const { finalScore, breakdown } = finaliseScore(p.score, p.goCount, p.shakeCount, p.breakdown, p.poktans)
  return { ...p, score: finalScore, breakdown }
}

/** Pay out a round won by `w`: bonuses, every loser's share, Nagari multiplier */
export function settleRound(players: Seat[], nagariMultiplier: number, w: number): Seat[] {
  const finalised = players.map(finalise)
  const win = finalised[w]
  let { finalScore, breakdown } = collectFromLosers(win.score, win.breakdown, win.captured, finalised.filter((_, i) => i !== w))
  ;({ finalScore, breakdown } = applyNagariMultiplier(finalScore, breakdown, nagariMultiplier))
  return finalised.map((p, i) => (i === w ? { ...p, score: finalScore, breakdown } : p))
}

export function endRound(players: Seat[], nagariMultiplier: number, end: RoundEnd): GameEndResult {
  const w = 'stopper' in end ? end.stopper : canStop(players[end.lastMover], players.length) ? end.lastMover : null
  if (w === null) return { players: players.map(finalise), winner: null, isNagari: true }
  return { players: settleRound(players, nagariMultiplier, w), winner: w, isNagari: false }
}

/** An instant win (총통, 3뻑): a fixed score, collected from every loser */
function instantWin(players: Seat[], w: number, entry: ScoreBreakdown, nagariMultiplier: number): Seat[] {
  const fixed = players.map((p, i) => (i === w
    ? { ...p, score: entry.pts, breakdown: [entry], goCount: 0, shakeCount: 0, poktans: 0 }
    : p))
  const win = fixed[w]
  let { finalScore, breakdown } = collectFromLosers(win.score, win.breakdown, win.captured, fixed.filter((_, i) => i !== w))
  ;({ finalScore, breakdown } = applyNagariMultiplier(finalScore, breakdown, nagariMultiplier))
  return fixed.map((p, i) => (i === w ? { ...p, score: finalScore, breakdown } : p))
}

// ═══════════════════════════════════════════════════════════════
// SHARED HELPERS
// ═══════════════════════════════════════════════════════════════
// A move in progress: the mover's growing pile, everyone's seats, the table.
interface Move {
  players: Seat[]
  mover: number
  captured: Card[]
  field: Card[]
  pile: Card[]
  ppeokBy: Record<number, number>  // month → seat that made the 뻑 still on the field
  stolen: boolean
}

function startMove(state: GameState): Move {
  return {
    players: state.players,
    mover: state.turn,
    captured: [...state.players[state.turn].captured],
    field: [...state.field],
    pile: [...state.drawPile],
    ppeokBy: { ...(state.ppeokBy ?? {}) },
    stolen: false,
  }
}

// 쪽 · 따닥 · 뻑 먹기 · 싹쓸이 · 폭탄: take `n` pi from every opponent who has
// one. A plain pi is handed over before a 쌍피.
function stealJunk(m: Move, n = 1): void {
  m.players = m.players.map((p, i) => {
    if (i === m.mover) return p
    let captured = p.captured
    for (let k = 0; k < n; k++) {
      const junk = captured.find(c => c.type === CardType.JUNK) ?? captured.find(c => c.type === CardType.DOUBLE_JUNK)
      if (!junk) break
      m.captured = [...m.captured, junk]
      captured = captured.filter(c => c.id !== junk.id)
      m.stolen = true
    }
    return captured === p.captured ? p : { ...p, captured }
  })
}

// Taking a 뻑 pile (the 4th card of its month): all four + 1 pi from each
// opponent, 2 pi if it was your own 뻑 (자뻑)
function takePpeok(m: Move, month: number): boolean {
  const own = m.ppeokBy[month] === m.mover
  delete m.ppeokBy[month]
  stealJunk(m, own ? 2 : 1)
  return own
}

// Of two same-month field cards, the more valuable one is taken (the later one on a tie)
export const bestOf = (cards: Card[]) => cards.reduce((best, x) => (cardValue(x) >= cardValue(best) ? x : best))

interface DrawResult {
  drawn: Card | undefined
  drawnMatches: Card[]
  special: 'ppeokTake' | null
  ownPpeok: boolean
}

// Flip the top pile card and resolve it against the field (no hand card involved):
// used by Poktan and by Skip turns.
function resolveDraw(m: Move): DrawResult {
  const drawn = m.pile.shift()
  if (!drawn) return { drawn, drawnMatches: [], special: null, ownPpeok: false }
  const drawnMatches = m.field.filter(f => f.month === drawn.month)
  if (drawnMatches.length === 0) {
    m.field = [...m.field, drawn]
  } else if (drawnMatches.length <= 2) {
    // One match: take it. Two: take the more valuable one, the other stays.
    const taken = bestOf(drawnMatches)
    m.field = m.field.filter(f => f.id !== taken.id)
    m.captured = [...m.captured, drawn, taken]
    return { drawn, drawnMatches: [taken], special: null, ownPpeok: false }
  } else {
    // The 4th card of a 뻑 pile: all four + steal
    m.field = m.field.filter(f => !drawnMatches.some(x => x.id === f.id))
    m.captured = [...m.captured, drawn, ...drawnMatches]
    const ownPpeok = takePpeok(m, drawn.month)
    return { drawn, drawnMatches, special: 'ppeokTake', ownPpeok }
  }
  return { drawn, drawnMatches, special: null, ownPpeok: false }
}

// 싹쓸이: a move that clears the field takes 1 pi from every opponent
function sweep(m: Move, capturedBefore: number): boolean {
  if (m.field.length > 0 || m.captured.length === capturedBefore) return false
  stealJunk(m)
  return true
}

// Round ends when every hand and the pile are empty, or when the player about
// to move has no hand card and cannot skip (no skips left or nothing to draw).
function isRoundOver(players: Seat[], drawPile: Card[], next: number): boolean {
  if (players.every(p => p.hand.length === 0) && drawPile.length === 0) return true
  const p = players[next]
  return p.hand.length === 0 && (p.skips === 0 || drawPile.length === 0)
}

// Shared tail of every move: re-score all piles (a steal can cost a victim
// points), check for 3뻑 and the end of the round, offer GO/STOP to you,
// pass the turn on and detect the next mover's Poktan (and your Shake).
function finishMove(state: GameState, m: Move, seat: Partial<Seat>, exp: MoveExplanation): GameState {
  let players = m.players.map((p, i) => {
    const s = i === m.mover ? { ...p, ...seat, captured: m.captured } : p
    const { points, breakdown } = calcScore(s.captured)
    return { ...s, score: points, breakdown }
  })
  const n = players.length
  const next = (m.mover + 1) % n
  const base = {
    ...state,
    _hadTwoMatches: false,
    field: m.field,
    drawPile: m.pile,
    ppeokBy: m.ppeokBy,
    lastExp: exp,
    history: [...state.history, exp],
    pendingChoose: null,
  }

  // 3뻑: a third 뻑 in one round wins at once
  if (players[m.mover].ppeoks >= 3) {
    const entry = { key: 'three_ppeok', emoji: '💥', label: '3뻑 Three Ppeok: instant win', pts: INSTANT_WIN_POINTS }
    return {
      ...base,
      players: instantWin(players, m.mover, entry, state.nagariMultiplier),
      turn: m.mover,
      phase: GamePhase.GAME_OVER,
      pendingPoktan: null,
      pendingShake: [],
      winner: m.mover,
      isNagari: false,
      endReason: 'threePpeok',
    }
  }

  const gameOver = isRoundOver(players, m.pile, next)
  let phase: GameState['phase'] = GamePhase.SELECT
  let winner: GameState['winner'] = null
  let isNagari = false
  if (gameOver) {
    const end = endRound(players, state.nagariMultiplier, { lastMover: m.mover })
    players = end.players
    winner = end.winner
    isNagari = end.isNagari
    phase = GamePhase.GAME_OVER
  } else if (m.mover === HUMAN && canStop(players[HUMAN], n)) {
    phase = GamePhase.GOSTOP
  }
  // During your GO/STOP decision the pending Poktan already belongs to the next mover
  const pendingPoktan = !gameOver ? detectPoktan(players[next].hand, m.field) : null
  // Shake is offered to you; the AI decides on its own before its move
  const pendingShake = !gameOver && next === HUMAN
    ? detectShake(players[HUMAN].hand, m.field, players[HUMAN].shakenMonths)
    : []
  return {
    ...base,
    players,
    // While you decide GO/STOP the turn stays with you; callGo passes it on
    turn: phase === GamePhase.GOSTOP ? m.mover : next,
    phase,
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

// Extra coach lines for steals that aren't tied to one card (자뻑, 싹쓸이)
function stealLines(ownPpeok: boolean, swept: boolean, isAI: boolean, t: (key: string) => string): string[] {
  return [
    ...(ownPpeok ? [t(isAI ? 'coachAiOwnPpeok' : 'coachOwnPpeok')] : []),
    ...(swept ? [t(isAI ? 'coachAiSweep' : 'coachSweep')] : []),
  ]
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
// The player to move (you, or an AI before its move) shows 3 hand cards
// of a month: ×2 if they win. The turn stays with them — they still play.
// ═══════════════════════════════════════════════════════════════
export function applyShake(
  state: GameState,
  shake: PendingShake,
  t: (key: string) => string,
): GameState {
  const mover = state.turn
  const exp: MoveExplanation = {
    lines: [`👋 ${t(mover === HUMAN ? 'shakeDone' : 'shakeDoneAi')}`],
    quality: 'good',
    delta: 0,
    newPts: state.players[mover].score,
    who: mover,
  }
  return {
    ...state,
    players: state.players.map((p, i) => (i === mover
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
    goCount: 0, scoreAtLastGo: 0, shakeCount: 0, shakenMonths: [], skips: 0, poktans: 0, ppeoks: 0,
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
  /** Participant id who leads (the last winner); you if they sit out or are unknown */
  leader?: number
}

export function initState(opts: InitOpts = {}): GameState {
  const { ids, sittingOut } = seating(opts.participants ?? 2, opts.round ?? 1)
  const { hands, field, drawPile, instantWin: bombSeat } = deal(ids.length, opts.deck)
  const nagariMultiplier = opts.nagariMultiplier ?? 1
  const players = ids.map((id, i) => emptySeat(id, hands[i]))
  const lead = Math.max(0, ids.indexOf(opts.leader ?? HUMAN))

  const base: GameState = {
    players,
    sittingOut,
    field,
    drawPile,
    turn: lead,
    phase: GamePhase.SELECT,
    lastExp: null,
    history: [],
    pendingChoose: null,
    pendingPoktan: detectPoktan(players[lead].hand, field),
    pendingShake: lead === HUMAN ? detectShake(players[HUMAN].hand, field) : [],
    ppeokBy: {},
    message: '',
    winner: null,
    _hadTwoMatches: false,
    isNagari: false,
    nagariMultiplier,
    endReason: null,
  }

  // 총통: a player dealt all 4 cards of a month wins immediately
  if (bombSeat !== null) {
    const entry = { key: 'bomb', emoji: '💣', label: '총통 Four of a month: instant win', pts: INSTANT_WIN_POINTS }
    return {
      ...base,
      players: instantWin(players, bombSeat, entry, nagariMultiplier),
      turn: bombSeat,
      phase: GamePhase.GAME_OVER,
      pendingPoktan: null,
      pendingShake: [],
      message: bombSeat === HUMAN ? '💣 총통! 즉시 승리!' : '💣 AI 총통!',
      winner: bombSeat,
      endReason: 'instant',
    }
  }
  return base
}

// ═══════════════════════════════════════════════════════════════
// APPLY POKTAN (폭탄)
// The player to move plays 3 hand cards of a month onto the 4th on the
// field: captures all 4, steals 1 pi from each opponent, flips the pile,
// doubles their score if they win and gets 2 bonus draws for later.
// ═══════════════════════════════════════════════════════════════
export function applyPoktan(
  state: GameState,
  t: (key: string) => string,
): GameState {
  const { handCards, fieldCard } = state.pendingPoktan!
  const m = startMove(state)
  const seat = state.players[m.mover]
  const isAI = m.mover !== HUMAN
  const before = m.captured.length

  // Capture all 4 cards
  m.captured = [...m.captured, ...handCards, fieldCard]
  const handCardIds = new Set(handCards.map(c => c.id))
  const hand = seat.hand.filter(c => !handCardIds.has(c.id))
  m.field = m.field.filter(f => f.id !== fieldCard.id)

  stealJunk(m)

  // A bomb turn still flips the top pile card, like any other turn
  const draw = resolveDraw(m)
  const swept = sweep(m, before)

  const { points: newPts, breakdown } = calcScore(m.captured)
  const delta = newPts - seat.score
  const exp: MoveExplanation = {
    lines: [
      `💣 ${t(isAI ? 'poktanDoneAi' : 'poktanDone')}`,
      ...drawLines(draw, isAI, t),
      ...stealLines(draw.ownPpeok, swept, isAI, t),
      ...(delta > 0 ? [`+${delta} ${t('pts')} (${t('total')}: ${newPts})`] : []),
      ...newCategoryLines(breakdown, seat.breakdown, t),
    ],
    quality: 'excellent',
    delta,
    newPts,
    who: m.mover,
  }

  // 2 bonus draws for the 2 extra cards played; the poktan doubles a win
  return { ...finishMove(state, m, { hand, skips: seat.skips + 2, poktans: seat.poktans + 1 }, exp), message: '' }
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
  const before = m.captured.length
  let special: string | null = null
  let ownPpeok = false
  // Flag from chooseMatch: you had 2 field matches for played.month
  const hadTwoMatches = state._hadTwoMatches || false

  // ── Hand card ──────────────────────────────────────────────
  const handMatches = m.field.filter(f => f.month === played.month)
  // A single match is only taken after the draw: if the pile card is the
  // third of that month, nothing is taken (뻑)
  let pairWith: Card | null = null
  let twoMatches = hadTwoMatches
  if (handMatches.length === 0) {
    m.field = [...m.field, played]
  } else if (handMatches.length === 1) {
    pairWith = handMatches[0]
  } else if (handMatches.length === 2) {
    // You: the card picked in CHOOSE_MATCH. AI: the higher-value match.
    const chosen = chosenMatch && handMatches.some(x => x.id === chosenMatch.id) ? chosenMatch : bestOf(handMatches)
    m.field = m.field.filter(f => f.id !== chosen.id)
    m.captured = [...m.captured, played, chosen]
    twoMatches = true // needed so the draw-phase ttadak check fires
  } else {
    // 뻑 먹기: the 4th card takes the whole 뻑 pile + steal (2 if it was your own 뻑)
    m.field = m.field.filter(f => !handMatches.some(x => x.id === f.id))
    m.captured = [...m.captured, played, ...handMatches]
    special = 'ppeokTake'
    ownPpeok = takePpeok(m, played.month)
  }

  // ── Pile card ──────────────────────────────────────────────
  const drawn = m.pile.shift()
  let drawnMatches: Card[] = []
  let ppeok = false
  if (drawn && pairWith && drawn.month === played.month) {
    // 뻑: hand card matched one field card and the pile card is the third of
    // that month → all three stay on the field until someone plays the 4th
    m.field = [...m.field, played, drawn]
    special = 'ppeok'
    ppeok = true
    m.ppeokBy[played.month] = m.mover
    drawnMatches = [pairWith]
  } else {
    if (pairWith) {
      m.field = m.field.filter(f => f.id !== pairWith!.id)
      m.captured = [...m.captured, played, pairWith]
    }
    if (drawn) {
      const matches = m.field.filter(f => f.month === drawn.month)
      if (matches.length === 0) {
        // No match: drawn goes to field
        m.field = [...m.field, drawn]
      } else if (matches.length === 1) {
        m.field = m.field.filter(f => f.id !== matches[0].id)
        m.captured = [...m.captured, drawn, matches[0]]
        drawnMatches = matches
        if (!special && twoMatches && drawn.month === played.month) {
          // 따닥: 2 field matches, chose 1, and the pile card is the 4th → all 4 + steal
          special = 'ttadak'
          stealJunk(m)
        } else if (!special && handMatches.length === 0 && matches[0].id === played.id) {
          // 쪽: the discarded card is matched by the pile card → both + steal
          special = 'chok'
          stealJunk(m)
        }
      } else if (matches.length === 2) {
        // The pile card matches two field cards: take the more valuable one
        const taken = bestOf(matches)
        m.field = m.field.filter(f => f.id !== taken.id)
        m.captured = [...m.captured, drawn, taken]
        drawnMatches = [taken]
      } else {
        // The pile card is the 4th of a 뻑 pile: all four + steal
        m.field = m.field.filter(f => !matches.some(x => x.id === f.id))
        m.captured = [...m.captured, drawn, ...matches]
        drawnMatches = matches
        if (!special) special = 'ppeokTake'
        ownPpeok = takePpeok(m, drawn.month) || ownPpeok
      }
    }
  }
  const swept = sweep(m, before)

  const { points: newPts, breakdown } = calcScore(m.captured)
  const exp: MoveExplanation = buildExplanation({
    played,
    handMatches: ppeok ? [] : handMatches,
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
  exp.lines.push(...stealLines(ownPpeok, swept, m.mover !== HUMAN, t))

  // Skips are only consumed by applySkipTurn — playing a real card keeps them banked
  return finishMove(state, m, {
    hand: seat.hand.filter(c => c.id !== played.id),
    ppeoks: seat.ppeoks + (ppeok ? 1 : 0),
  }, exp)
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
  const before = m.captured.length
  const draw = resolveDraw(m)
  const swept = sweep(m, before)

  const { points: newPts, breakdown } = calcScore(m.captured)
  const delta = newPts - seat.score
  const exp: MoveExplanation = {
    lines: [
      `⏭️ ${t(isAI ? 'skipDoneAi' : 'skipHandCard')}`,
      ...drawLines(draw, isAI, t),
      ...stealLines(draw.ownPpeok, swept, isAI, t),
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
  if (draw.drawnMatches.length > 0) {
    const best = [draw.drawn, ...draw.drawnMatches].reduce((a, b) => (cardValue(b) > cardValue(a) ? b : a))
    const line = t(isAI ? 'coachAiDrewMatch' : 'coachDrewMatch').replace('{{month}}', month).replace('{{type}}', t(typeKey[best.type]))
    return draw.special === 'ppeokTake' ? [line, t(isAI ? 'coachAiPpeokTake' : 'coachPpeokTake')] : [line]
  }
  return [
    isAI
      ? t('coachAiDrewField').replace('{{month}}', month)
      : t('coachDrewField').replace('{{month}}', month).replace('{{type}}', t(typeKey[draw.drawn.type])),
  ]
}
