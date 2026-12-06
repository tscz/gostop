import { useEffect, useRef, useState, useMemo } from 'react'
import { flushSync } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { useTranslation } from 'react-i18next'
import { useGameStore } from '../store/gameStore'
import { GamePhase, HUMAN } from '../core/gameState'
import { selectAiCard, suggestPlayerCard } from '../core/ai'
import { cardValue } from '../core/scoring'
import { breakdownLabel } from '../core/labels'
import { DECK, MONTHS } from '../core/cards'
import type { Card } from '../core/cards'
import type { ScoreBreakdown, Seat } from '../core/gameState'
import { blip, buzz, cardSound } from '../lib/feedback'
import { planThrow } from '../lib/throwPlan'
import type { Staged } from '../lib/throwPlan'
import CardSVG from './CardSVG'
import Timeline from './Timeline'
import CapturedArea from './CapturedArea'
import Header from './Header'
import HelpModal from './HelpModal'
import { CaptureSummary, ScoreButton } from './PlayerStrip'
import { participantLabel, participantName, participantStyle } from '../lib/participants'
import { adviseGoStop, findThreats, threatText } from '../core/coach'
import { keyMoments, summarizeRound, addRound, loadStats, saveStats } from '../core/stats'
import { useCoachEnabled } from '../lib/coachPrefs'
import CardCounter from './CardCounter'

const HINTS_PER_ROUND = 3
// Breakdown entries that are multipliers/penalties, not combos worth celebrating
const NON_COMBO_KEYS = new Set(['go_bonus', 'shake_bonus', 'gobak', 'gwangbak', 'pibak', 'nagari_bonus', 'bomb', 'each_pays', 'poktan_bonus', 'meongtta', 'gobak_all', 'three_ppeok'])

// Move pacing (ms). One table so the feel can be tuned in one place.
const T = {
  aiStart: 650,    // pause after the player's move before the AI acts
  aiReveal: 950,   // AI card shown face-up in its row before it is thrown
  land: 430,       // flight time until a thrown card smacks down
  throwRest: 800,  // after the hand card lands, before the pile flips
  flip: 700,       // pile card flip
  drawRest: 950,   // after the pile card lands, before captures are taken
}
// Flight of a thrown card (shared-layout animation from hand/pile to the table)
const FLIGHT = { type: 'spring' as const, stiffness: 190, damping: 24 }
// Captured cards slide toward whoever took them (down for the player, up for the AI).
// They are animated as short-lived copies and removed by a timer instead of
// AnimatePresence exits, which left captured cards stuck invisibly in the DOM.
const LEAVE_MS = 600
interface Leaving { card: Card; x: number; y: number; rot: number; dir: number }
// Small, stable tilt per card so stacked cards look tossed, not placed
const tilt = (id: number) => ((id * 37) % 9) - 4

const TYPE_KEY: Record<string, string> = {
  bright: 'typeBright', animal: 'typeAnimal', ribbon: 'typeRibbon', junk: 'typeJunk', double_junk: 'typeDoubleJunk',
}

export default function GameBoard() {
  const { t } = useTranslation()
  const { state: g, session, playCard, chooseMatch, declarePoktan, declareShake, callGo, callStop, skipHandCard, newGame, playAiTurn } = useGameStore()
  const me = g.players[HUMAN]
  const participants = session.participants
  // Seat index → "🦊 AI 2" (or "🤖 AI" in a two-player session)
  const nameOf = (seat: number) => participantLabel(g.players[seat].id, participants, t)
  // Every step of a move animation is a timer here, so it can be cancelled as one
  const moveTimers = useRef<ReturnType<typeof setTimeout>[]>([])
  const later = (ms: number, fn: () => void) => { moveTimers.current.push(setTimeout(fn, ms)) }
  const clearMove = () => { moveTimers.current.forEach(clearTimeout); moveTimers.current = [] }
  // Cards thrown onto the table but not yet resolved by the rules engine
  const [staged, setStaged] = useState<Staged[]>([])
  const [busy, setBusy] = useState(false)
  const lastMover = useRef<'player' | 'ai'>('player')
  const [leaving, setLeaving] = useState<Leaving[]>([])
  const leavingTimer = useRef<ReturnType<typeof setTimeout>>()
  const fieldRef = useRef<HTMLDivElement>(null)
  useEffect(() => () => clearTimeout(leavingTimer.current), [])

  // Where every card on the table is right now (field cards and thrown cards on top)
  const snapshotTable = () =>
    [...(fieldRef.current?.querySelectorAll<HTMLElement>('[data-card-id]') ?? [])].map(el => {
      const r = el.getBoundingClientRect()
      return { id: Number(el.dataset.cardId), x: r.left, y: r.top, rot: Number(el.dataset.tilt ?? 0) }
    })
  const [helpOpen, setHelpOpen] = useState(false)
  const [shakeWhy, setShakeWhy] = useState(false)
  // The card an AI is about to throw, shown face-up in that AI's row
  const [aiReveal, setAiReveal] = useState<{ seat: number; card: Card } | null>(null)
  const [drawnCard, setDrawnCard] = useState<Card | null>(null)
  // match-highlighting state
  const [selectedHandCard, setSelectedHandCard] = useState<Card | null>(null)
  const [hoverMonth, setHoverMonth] = useState<number | null>(null)
  // move toast
  const [toastVisible, setToastVisible] = useState(false)
  const [toastExpanded, setToastExpanded] = useState(false)
  const toastTimerRef = useRef<ReturnType<typeof setTimeout>>()
  // hint
  const [hintsLeft, setHintsLeft] = useState(HINTS_PER_ROUND)
  const [hint, setHint] = useState<{ cardId: number; text: string } | null>(null)
  // combo celebration
  const [celebration, setCelebration] = useState<ScoreBreakdown | null>(null)
  const prevPlayerKeys = useRef<Set<string>>(new Set())
  // coach
  const coach = useCoachEnabled()
  const [counterOpen, setCounterOpen] = useState(false)
  // Learning stats: hints used / followed this round, recorded once at round end
  const hintStats = useRef({ used: 0, followed: 0 })
  const recorded = useRef(false)

  // Play one move as a sequence: throw hand card(s) onto the table → slap →
  // flip the pile card → throw it onto its match → slap → commit to the store.
  const runThrow = (opts: {
    who: 'player' | 'ai'
    thrown: Card[]
    target: Card | null
    startAt?: number
    commit: () => void
  }) => {
    const { who, thrown, target, commit } = opts
    const top = g.drawPile[0] ?? null
    const plan = planThrow(g.field, thrown, target, top, who)
    const takes = target !== null || (plan.draw?.onto ?? null) !== null
    lastMover.current = who
    setBusy(true)
    let at = opts.startAt ?? 0
    if (plan.hand.length) {
      later(at, () => { setAiReveal(null); setStaged(plan.hand) })
      later(at + T.land, () => slap(who, target !== null))
      at += T.throwRest
    }
    if (plan.draw) {
      const d = plan.draw
      later(at, () => setDrawnCard(d.card))
      at += T.flip
      later(at, () => { setDrawnCard(null); setStaged(prev => [...prev, d]) })
      later(at + T.land, () => slap(who, d.onto !== null))
      at += T.drawRest
    }
    later(at, () => {
      const before = snapshotTable()
      commit()
      // The store updates synchronously: whatever left the table was captured
      const onField = new Set(useGameStore.getState().state.field.map(c => c.id))
      const gone = before.filter(b => !onField.has(b.id))
      if (gone.length) {
        const dir = who === 'player' ? 1 : -1
        // flushSync: render the leaving copies in the same pass as the store update,
        // otherwise a frame can paint where the captured cards have just vanished
        flushSync(() => setLeaving(gone.map(b => ({ card: DECK.find(c => c.id === b.id)!, x: b.x, y: b.y, rot: b.rot, dir }))))
        clearTimeout(leavingTimer.current)
        leavingTimer.current = setTimeout(() => setLeaving([]), LEAVE_MS + 100)
      }
      setStaged([])
      setBusy(false)
      if (takes) cardSound('swish')
    })
  }

  const slap = (who: 'player' | 'ai', onMatch: boolean) => {
    cardSound('slap', onMatch)
    if (who === 'player') buzz(onMatch ? 28 : 12)
  }

  const resetSelection = () => {
    setSelectedHandCard(null)
    setHoverMonth(null)
    setHint(null)
  }

  const handlePlayCard = (c: Card) => {
    if (hint?.cardId === c.id) hintStats.current.followed++
    resetSelection()
    const matches = g.field.filter(f => f.month === c.month)
    // Two possible captures: ask first, the throw happens after the choice
    if (matches.length === 2) { playCard(c); return }
    runThrow({ who: 'player', thrown: [c], target: matches[0] ?? null, commit: () => playCard(c) })
  }

  const handleChoose = (m: Card) => {
    const played = g.pendingChoose?.played
    if (!played || busy) return
    runThrow({ who: 'player', thrown: [played], target: m, commit: () => chooseMatch(m) })
  }

  // F4: tap-to-select, second-tap-to-play
  const handleCardTap = (c: Card) => {
    if (!isPlayer) return
    if (selectedHandCard?.id === c.id) {
      handlePlayCard(c)
    } else {
      setSelectedHandCard(c)
    }
  }

  // Show move toast after each turn, auto-dismiss after 5 s (unless expanded)
  useEffect(() => {
    if (!g.lastExp) return
    setToastVisible(true)
    setToastExpanded(false)
    clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => setToastVisible(false), 5000)
    return () => clearTimeout(toastTimerRef.current)
  }, [g.history.length]) // eslint-disable-line react-hooks/exhaustive-deps

  // New round → reset hints and celebration tracking
  useEffect(() => {
    if (g.history.length === 0) {
      setHintsLeft(HINTS_PER_ROUND)
      setHint(null)
      prevPlayerKeys.current = new Set()
      hintStats.current = { used: 0, followed: 0 }
      recorded.current = false
    }
  }, [g.history.length])

  // A finished round goes into the learning stats (once)
  useEffect(() => {
    if (g.phase !== GamePhase.GAME_OVER || recorded.current) return
    recorded.current = true
    saveStats(addRound(loadStats(), summarizeRound(g, hintStats.current)))
  }, [g.phase]) // eslint-disable-line react-hooks/exhaustive-deps

  // Celebrate newly unlocked player combos (오광, 고도리, 홍단 …)
  useEffect(() => {
    const fresh = me.breakdown.find(b => !NON_COMBO_KEYS.has(b.key) && !prevPlayerKeys.current.has(b.key))
    prevPlayerKeys.current = new Set(me.breakdown.map(b => b.key))
    if (!fresh || g.phase === GamePhase.GAME_OVER) return
    setCelebration(fresh)
    buzz([20, 60, 20])
    blip('chord')
    const id = setTimeout(() => setCelebration(null), 2200)
    return () => clearTimeout(id)
  }, [me.breakdown]) // eslint-disable-line react-hooks/exhaustive-deps

  // AI turn: pause → reveal its card in the AI row → throw it onto the table →
  // flip + throw the pile card → commit. Same sequence as the player's move.
  const moverHandSize = g.players[g.turn]?.hand.length ?? 0
  useEffect(() => {
    if (g.turn !== HUMAN && g.phase === GamePhase.SELECT) {
      const seat = g.turn
      const poktan = g.pendingPoktan
      // Empty hand → the AI is taking a post-poktan bonus draw: only the pile flips
      const card = poktan ? poktan.handCards[0] : moverHandSize ? selectAiCard(g) : null
      const thrown = poktan ? poktan.handCards : card ? [card] : []
      // Same capture the rules engine will make (highest-value match)
      const matches = card ? g.field.filter(f => f.month === card.month) : []
      const target = poktan
        ? poktan.fieldCard
        : matches.length ? matches.reduce((a, b) => (cardValue(b) >= cardValue(a) ? b : a)) : null
      if (card) later(T.aiStart, () => { setToastVisible(false); setAiReveal({ seat, card }) })
      runThrow({
        who: 'ai',
        thrown,
        target,
        startAt: card ? T.aiStart + T.aiReveal : T.aiStart,
        commit: playAiTurn,
      })
    }
    return () => {
      clearMove()
      setStaged([])
      setBusy(false)
      setAiReveal(null)
      setDrawnCard(null)
    }
  }, [g.turn, g.phase, moverHandSize, playAiTurn]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => clearMove, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Clear selection when it's no longer the player's turn
  useEffect(() => {
    if (g.turn !== HUMAN || g.phase !== GamePhase.SELECT) { setSelectedHandCard(null); setHint(null) }
  }, [g.turn, g.phase])

  // Responsive card sizes — larger on wide desktop
  const is2xl = useMemo(() => window.matchMedia('(min-width: 1536px)').matches, [])
  const sz = useMemo(() => ({
    ai: is2xl ? 54 : 44,
    field: is2xl ? 64 : 52,
    hand: is2xl ? 72 : 58,
    pile: is2xl ? 54 : 44,
  }), [is2xl])

  // Block player interaction while a move is animating
  const isPlayer = g.turn === HUMAN && g.phase === GamePhase.SELECT && !drawnCard && !busy
  const isGoStop = g.phase === GamePhase.GOSTOP
  const isChoose = g.phase === GamePhase.CHOOSE_MATCH
  const isAI = g.turn !== HUMAN && g.phase === GamePhase.SELECT
  const isOver = g.phase === GamePhase.GAME_OVER
  const canPoktan = isPlayer && g.pendingPoktan !== null
  const canShake = isPlayer && g.pendingShake.length > 0
  const canSkip = isPlayer && me.skips > 0
  // Covers SELECT, GOSTOP, CHOOSE_MATCH — any phase where player must act
  const isPlayerTurn = g.turn === HUMAN && !isOver
  const sheetOpen = (isChoose || canPoktan || canShake || canSkip) && !busy

  const playerGlow = participantStyle(HUMAN).glow

  const toastBorder: Record<string, string> = {
    excellent: 'border-yellow-500/50', good: 'border-emerald-500/50',
    ok: 'border-blue-500/40', poor: 'border-red-500/50', neutral: 'border-slate-600/40',
  }
  const toastBg: Record<string, string> = {
    excellent: 'bg-yellow-950/95', good: 'bg-emerald-950/95',
    ok: 'bg-blue-950/95', poor: 'bg-red-950/95', neutral: 'bg-slate-900/95',
  }

  // F4: month to highlight on field — hover preview takes priority over selection
  const highlightMonth: number | null = hoverMonth ?? selectedHandCard?.month ?? null

  const typeName = (c: Card) => t(TYPE_KEY[c.type])

  const showHint = () => {
    if (!isPlayer || hintsLeft <= 0) return
    const s = suggestPlayerCard(g)
    if (!s) return
    const month = MONTHS[s.card.month - 1].ko
    const text = s.target
      ? t('hintCapture').replace('{{month}}', month).replace('{{type}}', typeName(s.target))
      : t('hintDiscard').replace('{{month}}', month).replace('{{type}}', typeName(s.card))
    setHint({ cardId: s.card.id, text })
    setSelectedHandCard(s.card)
    setHintsLeft(n => n - 1)
    hintStats.current.used++
  }

  const handleGo = () => { buzz(30); blip('go'); callGo() }

  // Poktan: all three hand cards are slapped onto the field card, then the pile flips
  const handlePoktan = () => {
    const pk = g.pendingPoktan
    if (!pk) return
    resetSelection()
    runThrow({ who: 'player', thrown: pk.handCards, target: pk.fieldCard, commit: declarePoktan })
  }

  // Skip (post-poktan bonus draw): only the pile card is thrown
  const handleSkip = () => {
    resetSelection()
    runThrow({ who: 'player', thrown: [], target: null, commit: skipHandCard })
  }

  // Choose-match advice: recommend the more valuable card
  const chooseAdvice = (() => {
    if (!g.pendingChoose) return null
    const [a, b] = g.pendingChoose.matches
    if (cardValue(a) === cardValue(b)) return { best: null, text: t('chooseEqual') }
    const best = cardValue(a) > cardValue(b) ? a : b
    return { best, text: t('chooseRecommend').replace('{{type}}', typeName(best)) }
  })()

  // Coach: who is one card from a combo (your turn), GO/STOP advice, the round's key moments
  const threats = coach && isPlayer ? findThreats(g).slice(0, 2) : []
  const goStopAdvice = coach && isGoStop ? adviseGoStop(g, t, nameOf) : null
  const moments = isOver ? keyMoments(g, t) : []

  const endReasonText = g.isNagari
    ? t('endNagari')
    : g.endReason === 'stop' ? t('endStop')
    : g.endReason === 'aiStop'
      ? (participants > 2 && typeof g.winner === 'number'
        ? t('endAiStopNamed').replace('{{name}}', nameOf(g.winner))
        : t('endAiStop'))
    : g.endReason === 'instant' ? t('endInstant')
    : g.endReason === 'threePpeok' ? t('endThreePpeok')
    : t('endNatural')

  // Cards on the table but not yet in state leave the hand/AI row/pile right away
  const stagedIds = new Set(staged.map(s => s.card.id))
  const handShown = me.hand.filter(c => !stagedIds.has(c.id))
  const pileTopStaged = g.drawPile[0] !== undefined && stagedIds.has(g.drawPile[0].id)
  const pileCount = g.drawPile.length - (pileTopStaged ? 1 : 0)
  // The store updates synchronously on commit, so for one render a card can be both
  // staged and already on the field — the field copy wins.
  const fieldIds = new Set(g.field.map(c => c.id))
  const onTable = staged.filter(s => !fieldIds.has(s.card.id))
  // Table = field cards + thrown cards that landed on an empty spot
  const tableCards: Card[] = [...g.field, ...onTable.filter(s => s.onto === null).map(s => s.card)]

  // Thrown cards resting on top of `id` (recursively: a pile card can land on a thrown card)
  const renderStack = (id: number, depth = 0): React.ReactNode =>
    onTable.filter(s => s.onto === id).map((s, i) => (
      <motion.div
        key={s.card.id}
        layoutId={`card-${s.card.id}`}
        data-card-id={s.card.id}
        data-tilt={tilt(s.card.id)}
        className="absolute"
        style={{ left: 9 + 3 * i, top: 11 + 3 * i, zIndex: 10 + depth * 5 + i }}
        initial={{ opacity: 0, y: s.who === 'ai' ? -70 : 70, scale: 1.18 }}
        animate={{ opacity: 1, y: 0, rotate: tilt(s.card.id), scale: [1.18, 1.18, 0.93, 1] }}
        transition={{
          layout: FLIGHT,
          default: FLIGHT,
          scale: { duration: (T.land + 180) / 1000, times: [0, 0.7, 0.85, 1] },
        }}
      >
        <div style={{ filter: 'drop-shadow(0 6px 10px rgba(0,0,0,0.6))' }}>
          <CardSVG card={s.card} size={sz.field} />
        </div>
        {renderStack(s.card.id, depth + 1)}
      </motion.div>
    ))

  return (
    <div
      className="min-h-screen text-white flex flex-col select-none"
      style={{
        fontFamily: "'Noto Sans KR','Nanum Gothic',system-ui,sans-serif",
        background:
          'radial-gradient(ellipse 120% 80% at 50% 0%, #0c1a2e 0%, #060810 60%, #000 100%)',
      }}
    >
      <Header onHelpOpen={() => setHelpOpen(true)} />
      {helpOpen && <HelpModal onClose={() => setHelpOpen(false)} />}
      {counterOpen && <CardCounter state={g} onClose={() => setCounterOpen(false)} />}

      <div
        className="flex-1 flex flex-col xl:flex-row gap-2 p-2 sm:p-3 xl:p-5 w-full"
        style={{ paddingBottom: sheetOpen ? 140 : undefined }}
      >

        {/* BOARD */}
        <div className="flex-1 flex flex-col gap-2 min-w-0">

          {/* AI rows — one per opponent at the table */}
          {g.players.map((p, seat) => seat === HUMAN ? null : (
            <OpponentRow
              key={p.id}
              seat={p}
              name={nameOf(seat)}
              active={isAI && g.turn === seat}
              dimmed={isPlayerTurn || (isAI && g.turn !== seat)}
              compact={g.players.length > 2}
              stagedIds={stagedIds}
              reveal={aiReveal?.seat === seat ? aiReveal.card : null}
              revealSize={sz.ai}
            />
          ))}

          {/* With four participants one AI sits out each round */}
          {g.sittingOut !== null && !isOver && (
            <p className="text-white/40 text-[11px] px-1 -mt-1">
              💤 {t('sitsOut').replace('{{name}}', participantLabel(g.sittingOut, participants, t))}
            </p>
          )}

          {/* Nagari multiplier — stable indicator, shown between rounds */}
          {g.nagariMultiplier > 1 && !isOver && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 px-3 py-1 flex items-center gap-2">
              <span className="text-amber-400 text-sm">🔄</span>
              <span className="text-amber-300/80 text-xs font-semibold">
                {t('nagariMultiplier').replace('{{n}}', String(g.nagariMultiplier))}
              </span>
            </div>
          )}

          {/* Field */}
          <div className="rounded-2xl border border-emerald-900/40 bg-emerald-950/15 px-3 py-2">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-emerald-500/80 text-sm font-semibold">🍀 {t('field')}</span>
              {coach && (
                <button
                  onClick={() => setCounterOpen(true)}
                  className="text-xs px-2 py-1 rounded-lg border border-white/10 bg-white/5 text-white/70 hover:bg-white/10"
                >
                  🧮 {t('counter')}
                </button>
              )}
            </div>
            <div className="flex gap-2 min-h-[5rem] items-center">
              <div ref={fieldRef} className="flex gap-2 flex-wrap flex-1 items-center">
                  {tableCards.length === 0 ? (
                    <span className="text-slate-700 text-sm italic">–</span>
                  ) : (
                    tableCards.map(c => {
                      const isMatch = highlightMonth !== null && c.month === highlightMonth
                      const isDimmed = highlightMonth !== null && c.month !== highlightMonth
                      const thrownHere = onTable.find(s => s.card.id === c.id)
                      const hit = onTable.some(s => s.onto === c.id)
                      return (
                        <motion.div
                          key={c.id}
                          layoutId={`card-${c.id}`}
                          layout
                          data-card-id={c.id}
                          initial={thrownHere ? { scale: 1.18 } : { scale: 0.6, opacity: 0, y: -20 }}
                          animate={{
                            scale: thrownHere ? [1.18, 1.18, 0.93, 1] : isMatch ? 1.08 : 1,
                            opacity: isDimmed ? 0.35 : 1,
                            y: isMatch ? -4 : 0,
                            // the card underneath jolts when something is slapped onto it
                            x: hit ? [0, 0, -3, 3, -1, 0] : 0,
                          }}
                          transition={{
                            layout: FLIGHT,
                            default: { type: 'spring', stiffness: 260, damping: 24 },
                            scale: thrownHere ? { duration: (T.land + 180) / 1000, times: [0, 0.7, 0.85, 1] } : { type: 'spring', stiffness: 260, damping: 24 },
                            x: { duration: (T.land + 250) / 1000, times: [0, 0.62, 0.72, 0.82, 0.92, 1] },
                          }}
                          style={{ position: 'relative' }}
                        >
                          <CardSVG card={c} size={sz.field} highlighted={isMatch} />
                          {renderStack(c.id)}
                        </motion.div>
                      )
                    })
                  )}
              </div>

              {/* Draw pile */}
              <AnimatePresence>
                {(pileCount > 0 || drawnCard) && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.8 }}
                    className="flex-shrink-0 ml-1"
                    style={{ position: 'relative', width: sz.pile + 8, height: Math.round(sz.pile * 1.52) + 8 }}
                  >
                    {pileCount > 2 && (
                      <div style={{ position: 'absolute', top: -4, left: -4, opacity: 0.35 }}>
                        <CardSVG card={{ id: 'pile_2', month: 0 }} faceDown size={sz.pile} />
                      </div>
                    )}
                    {pileCount > 1 && (
                      <div style={{ position: 'absolute', top: -2, left: -2, opacity: 0.65 }}>
                        <CardSVG card={{ id: 'pile_1', month: 0 }} faceDown size={sz.pile} />
                      </div>
                    )}
                    {drawnCard ? (
                      <motion.div
                        layoutId={`card-${drawnCard.id}`}
                        style={{ position: 'absolute', top: 0, left: 0, width: sz.pile, height: Math.round(sz.pile * 1.52) }}
                      >
                        <motion.div
                          style={{ position: 'absolute', top: 0, left: 0, transformOrigin: 'center' }}
                          animate={{ scaleX: [1, 0, 0] }}
                          transition={{ duration: T.flip / 1000 * 0.85, times: [0, 0.45, 1], ease: 'easeInOut' }}
                        >
                          <CardSVG card={{ id: 'pile_top', month: 0 }} faceDown size={sz.pile} />
                        </motion.div>
                        <motion.div
                          style={{ position: 'absolute', top: 0, left: 0, transformOrigin: 'center' }}
                          animate={{ scaleX: [0, 0, 1] }}
                          transition={{ duration: T.flip / 1000 * 0.85, times: [0, 0.45, 1], ease: 'easeInOut' }}
                        >
                          <CardSVG card={drawnCard} size={sz.pile} />
                        </motion.div>
                      </motion.div>
                    ) : (
                      <AnimatePresence>
                        <motion.div
                          key={pileCount}
                          style={{ position: 'absolute', top: 0, left: 0 }}
                          initial={{ y: -18, opacity: 0, scale: 0.85 }}
                          animate={{ y: 0, opacity: 1, scale: 1 }}
                          exit={{ y: -28, opacity: 0, scale: 0.85 }}
                          transition={{ type: 'spring', stiffness: 400, damping: 28 }}
                        >
                          <CardSVG card={{ id: 'pile_top', month: 0 }} faceDown size={sz.pile} />
                        </motion.div>
                      </AnimatePresence>
                    )}
                    <motion.div
                      key={`count-${pileCount}`}
                      initial={{ scale: 1.4, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ type: 'spring', stiffness: 500, damping: 25 }}
                      style={{
                        position: 'absolute', bottom: 0, right: 0,
                        background: 'rgba(0,0,0,0.75)', color: 'rgba(255,255,255,0.7)',
                        fontSize: 10, fontWeight: 'bold', borderRadius: 6, padding: '1px 5px',
                        fontFamily: 'monospace', lineHeight: '16px',
                      }}
                    >
                      {pileCount}
                    </motion.div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Player hand */}
          <motion.div
            className="rounded-2xl border border-white/6 bg-white/3 px-3 py-2 relative"
            animate={{ boxShadow: isPlayerTurn ? playerGlow : 'none', opacity: isAI ? 0.55 : 1 }}
            transition={{ duration: 0.4 }}
            onClick={(e) => { if (e.currentTarget === e.target) setSelectedHandCard(null) }}
          >
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-blue-300/90 font-bold text-sm flex-shrink-0">👤 {t('yourHand')}</span>
                {isPlayer && !hint && (
                  <span className="bg-blue-500/15 border border-blue-500/30 text-blue-300/80 text-xs px-2 py-0.5 rounded-full truncate">
                    {selectedHandCard ? t('tapAgainToPlay') : t('selectHint')}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                {isPlayer && me.hand.length > 0 && (
                  <button
                    onClick={showHint}
                    disabled={hintsLeft <= 0}
                    className="text-xs px-2 py-1 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-200 disabled:opacity-35"
                  >
                    💡 {t('hint')} <span className="text-amber-200/60">{t('hintsLeft').replace('{{n}}', String(hintsLeft))}</span>
                  </button>
                )}
                <ScoreButton
                  label={`👤 ${t('you')}`}
                  score={me.score}
                  breakdown={me.breakdown}
                  captured={me.captured}
                  accent="text-blue-300"
                />
              </div>
            </div>
            {hint && (
              <p className="text-amber-200/90 text-xs mb-1.5 leading-snug">💡 {hint.text}</p>
            )}
            {threats.map(th => (
              <p key={`${th.seat}-${th.card.id}`} className="text-orange-200/90 text-xs mb-1.5 leading-snug" data-testid="threat">
                {threatText(th, nameOf(th.seat), t)}
              </p>
            ))}
            <div className="mb-2">
              <CaptureSummary
                label={`👤 ${t('you')}`}
                score={me.score}
                breakdown={me.breakdown}
                captured={me.captured}
                accent="text-blue-300"
              />
            </div>
            <div className="flex gap-2 flex-wrap min-h-[4rem] items-end">
              <AnimatePresence mode="popLayout">
                {handShown.map(c => {
                  const isSelected = selectedHandCard?.id === c.id
                  const isHinted = hint?.cardId === c.id
                  const isHandDimmed = (!isPlayer && !isChoose) || (highlightMonth !== null && !isSelected && c.month !== highlightMonth)
                  return (
                    <motion.div
                      key={c.id}
                      layoutId={`card-${c.id}`}
                      layout
                      initial={{ scale: 0.7, opacity: 0, y: 16 }}
                      animate={{ scale: 1, opacity: isHandDimmed ? 0.4 : 1, y: 0 }}
                      exit={{ scale: 0.8, opacity: 0, y: -20 }}
                      whileHover={isPlayer ? { scale: 1.1, y: -8 } : undefined}
                      whileTap={isPlayer ? { scale: 0.95 } : undefined}
                      onHoverStart={() => { if (isPlayer) setHoverMonth(c.month) }}
                      onHoverEnd={() => setHoverMonth(null)}
                      transition={{ type: 'spring', stiffness: 280, damping: 24, layout: FLIGHT }}
                      style={{ cursor: isPlayer ? 'pointer' : 'default', position: 'relative' }}
                    >
                      <CardSVG
                        card={c}
                        size={sz.hand}
                        onClick={isPlayer ? () => handleCardTap(c) : null}
                        selected={isSelected}
                        dimmed={false}
                      />
                      {isHinted && (
                        <span className="absolute -top-2 -right-1.5 text-sm bg-amber-400 text-black rounded-full w-5 h-5 flex items-center justify-center shadow pointer-events-none">💡</span>
                      )}
                    </motion.div>
                  )
                })}
              </AnimatePresence>
              {!me.hand.length && <span className="text-slate-700 text-xs">–</span>}
            </div>

            {/* GO / STOP */}
            {isGoStop && (
              <div className="mt-3 pt-3 border-t border-white/8">
                <div className="flex flex-wrap items-center gap-3">
                  <p className="text-yellow-300/90 text-sm font-semibold flex-1">{t('canGoStop')}</p>
                  <button
                    onClick={handleGo}
                    className={`bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-black px-5 py-2.5 rounded-xl text-base shadow-lg shadow-emerald-900/40 transition-all ${goStopAdvice?.recommend === 'go' ? 'ring-2 ring-yellow-300' : ''}`}
                  >
                    {t('go')}
                  </button>
                  <button
                    onClick={callStop}
                    className={`bg-red-600 hover:bg-red-500 active:scale-95 text-white font-black px-5 py-2.5 rounded-xl text-base shadow-lg shadow-red-900/40 transition-all ${goStopAdvice?.recommend === 'stop' ? 'ring-2 ring-yellow-300' : ''}`}
                  >
                    {t('stop')}
                  </button>
                </div>
                {goStopAdvice && (
                  <div className="mt-2 rounded-xl bg-yellow-500/10 border border-yellow-500/25 px-3 py-2" data-testid="gostop-advice">
                    <p className="text-yellow-200 text-xs font-black mb-0.5">🎓 {t(goStopAdvice.recommend === 'go' ? 'gsRecGo' : 'gsRecStop')}</p>
                    {goStopAdvice.reasons.map(r => <p key={r} className="text-yellow-100/80 text-xs leading-snug">• {r}</p>)}
                  </div>
                )}
              </div>
            )}
          </motion.div>

          {/* Game over — result panel */}
          {isOver && (
            <div
              className="rounded-2xl border-2 p-4 flex flex-col gap-3"
              style={{
                borderColor: g.isNagari ? 'rgba(251,191,36,0.5)' : 'rgba(234,179,8,0.5)',
                background: g.isNagari
                  ? 'radial-gradient(ellipse at center, rgba(80,20,120,0.5) 0%, rgba(0,0,0,0.2) 100%)'
                  : 'radial-gradient(ellipse at center, rgba(120,60,0,0.4) 0%, rgba(0,0,0,0.2) 100%)',
              }}
            >
              <div className="text-center">
                <p className="text-4xl mb-1">
                  {g.isNagari || g.winner === null ? '🔄'
                    : g.winner === HUMAN ? '🎉'
                    : participantStyle(g.players[g.winner].id).emoji}
                </p>
                <p className="text-yellow-300 text-xl font-black">
                  {g.isNagari || g.winner === null
                    ? t('nagariDraw')
                    : `${t('winner')}: ${participantName(g.players[g.winner].id, participants, t)} · ${g.players[g.winner].score}${t('pts')}`}
                </p>
                <p className="text-white/75 text-sm mt-1">{endReasonText}</p>
              </div>
              <div className={`grid gap-2 ${g.players.length > 2 ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2'}`}>
                {g.players.map((p, seat) => (
                  <ResultColumn
                    key={p.id}
                    title={nameOf(seat)}
                    score={p.score}
                    breakdown={p.breakdown}
                    empty={t('noPoints')}
                    accent={participantStyle(p.id).accent}
                    fromName={id => participantLabel(id, participants, t)}
                  />
                ))}
              </div>
              {moments.length > 0 && (
                <div className="rounded-xl bg-black/30 border border-white/8 p-2.5" data-testid="key-moments">
                  <p className="text-white/50 text-[10px] uppercase tracking-widest mb-1">🎓 {t('keyMoments')}</p>
                  {moments.map((m, i) => (
                    <p key={i} className={`text-xs leading-snug py-0.5 ${m.kind === 'penalty' ? 'text-red-200/90' : m.kind === 'missed' ? 'text-amber-100/90' : 'text-emerald-200/90'}`}>
                      {m.kind === 'penalty' ? '💸' : m.kind === 'missed' ? '🔍' : '⭐'} {m.text}
                    </p>
                  ))}
                </div>
              )}
              <button
                onClick={newGame}
                className="self-center bg-yellow-500 hover:bg-yellow-400 active:scale-95 text-black font-black px-8 py-2.5 rounded-xl transition-all shadow-lg"
              >
                {t('newRound')} →
              </button>
            </div>
          )}

        </div>

        {/* SIDEBAR */}
        <div className="xl:w-80 2xl:w-96 flex flex-col gap-2.5 min-w-0">

          {/* Session panel — desktop only; mobile shows it compactly in the header */}
          <div className="hidden xl:block rounded-2xl border border-white/6 bg-white/3 p-3">
            <div className="flex items-center justify-between mb-2">
              <p className="text-white/30 text-[10px] uppercase tracking-widest">{t('sessionTitle')}</p>
            </div>
            <div className="flex gap-4 mb-2">
              {session.totals.map((total, id) => (
                <div key={id} className="text-center">
                  <p className={`${participantStyle(id).accent} text-lg font-black tabular-nums`}>{total}</p>
                  <p className={`${participantStyle(id).accent} opacity-50 text-[10px]`}>{participantStyle(id).emoji} {t('sessionTotal')}</p>
                </div>
              ))}
              <div className="text-center ml-auto">
                <p className="text-white/60 text-lg font-black tabular-nums">{session.round}</p>
                <p className="text-white/30 text-[10px]">{t('sessionRound')}</p>
              </div>
            </div>
            {session.rounds.length > 0 && (
              <div className="space-y-0.5">
                {session.rounds.map(r => (
                  <div key={r.round} className="flex items-center gap-2 text-[11px]">
                    <span className="text-white/30 w-5">R{r.round}</span>
                    {r.isNagari || r.winner === null ? (
                      <span className="text-purple-300/70 flex-1">🔄 {t('nagariShort')}</span>
                    ) : (
                      <span className={`${participantStyle(r.winner).accent} opacity-70 flex-1`}>{participantStyle(r.winner).emoji} +{r.score}{t('pts')}</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {g.history.length > 0 && (
            <div className="rounded-2xl border border-white/6 bg-white/3 p-3">
              <p className="text-white/30 text-[10px] uppercase tracking-widest mb-2">
                {t('timeline')}
              </p>
              <Timeline history={g.history} marker={seat => (seat === HUMAN ? 'P' : participants > 2 ? String(g.players[seat]?.id ?? seat) : 'A')} />
            </div>
          )}

          {g.players.map((p, seat) => (
            <div key={p.id} className={`hidden xl:block rounded-2xl border border-white/6 bg-white/3 p-3 ${seat === HUMAN ? 'flex-1 overflow-y-auto' : ''}`}>
              <CapturedArea cards={p.captured} label={`${participantStyle(p.id).emoji} ${t('captured')}`} accent={participantStyle(p.id).accent} />
            </div>
          ))}
        </div>
      </div>

      {/* ── ACTION SHEET — slides up from bottom, never pushes layout ──────── */}
      <AnimatePresence>
        {sheetOpen && (
          <motion.div
            className="fixed bottom-0 left-0 right-0 z-40"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
          >
            <div
              className="bg-slate-900/95 backdrop-blur-md border-t border-white/10 px-3 pt-3 space-y-3"
              style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom, 0px))' }}
            >
              {/* Choose match — with the played card and a recommendation */}
              {isChoose && g.pendingChoose && (
                <div>
                  <p className="text-yellow-300 font-bold text-sm mb-2">{t('chooseMatch')}</p>
                  <div className="flex items-end gap-3">
                    <div className="flex flex-col items-center gap-1 opacity-80">
                      <CardSVG card={g.pendingChoose.played} size={40} />
                      <span className="text-[10px] text-white/50">{t('chooseYouPlayed')}</span>
                    </div>
                    <span className="text-white/40 text-xl pb-6">→</span>
                    {g.pendingChoose.matches.map(c => (
                      <button key={c.id} onClick={() => handleChoose(c)} className="relative transition-transform active:scale-95 hover:scale-105">
                        <CardSVG card={c} size={sz.hand} highlighted />
                        {chooseAdvice?.best?.id === c.id && (
                          <span className="absolute -top-2 -right-2 text-[10px] font-black bg-emerald-500 text-black rounded-full px-1.5 py-0.5 shadow">★</span>
                        )}
                      </button>
                    ))}
                  </div>
                  {chooseAdvice && <p className="text-emerald-200/85 text-xs mt-2">💡 {chooseAdvice.text}</p>}
                </div>
              )}
              {/* Poktan */}
              {canPoktan && g.pendingPoktan && (
                <div className="flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-orange-300 font-black text-sm">💣 {t('poktanTitle')}</p>
                    <p className="text-orange-200/70 text-xs leading-snug">{t('poktanDesc')}</p>
                  </div>
                  <div className="flex gap-1 items-center flex-shrink-0">
                    {[...g.pendingPoktan.handCards, g.pendingPoktan.fieldCard].map((c, i) => (
                      <div key={c.id} className="relative">
                        <CardSVG card={c} size={28} />
                        {i === g.pendingPoktan!.handCards.length && (
                          <span className="absolute -top-1 -right-1 text-[8px] bg-orange-500 text-white rounded-full px-1 font-bold leading-4">F</span>
                        )}
                      </div>
                    ))}
                  </div>
                  <button onClick={handlePoktan} className="bg-orange-600 hover:bg-orange-500 active:scale-95 text-white font-black px-3 py-2 rounded-xl text-sm shadow-lg shadow-orange-900/40 transition-all flex-shrink-0">
                    💣 Go!
                  </button>
                </div>
              )}
              {/* Shake */}
              {canShake && g.pendingShake.map(shake => (
                <div key={shake.handCards[0].month} className="flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-purple-300 font-black text-sm">👋 {t('shakeTitle')}</p>
                    <p className="text-purple-200/70 text-xs leading-snug">
                      {t('shakeDesc')}{' '}
                      <button
                        type="button"
                        onClick={() => setShakeWhy(w => !w)}
                        aria-expanded={shakeWhy}
                        className="underline decoration-dotted text-purple-200/90"
                      >
                        {t('why')}
                      </button>
                    </p>
                    {shakeWhy && <p className="text-purple-100/85 text-xs leading-snug mt-1">{t('shakeWhy')}</p>}
                  </div>
                  <div className="flex gap-1 items-center flex-shrink-0">
                    {shake.handCards.map(c => <CardSVG key={c.id} card={c} size={28} />)}
                  </div>
                  <button onClick={() => { buzz(20); declareShake(shake) }} className="bg-purple-600 hover:bg-purple-500 active:scale-95 text-white font-black px-3 py-2 rounded-xl text-sm shadow-lg shadow-purple-900/40 transition-all flex-shrink-0">
                    👋 Shake
                  </button>
                </div>
              ))}
              {/* Skip */}
              {canSkip && (
                <div className="flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-cyan-300 font-black text-sm">⏭️ {t('skipAvailable')}</p>
                    <p className="text-cyan-200/70 text-xs leading-snug">{t('skipHandCard')} · {me.skips} {t('skipRemaining')}</p>
                  </div>
                  <button onClick={handleSkip} className="bg-cyan-700 hover:bg-cyan-600 active:scale-95 text-white font-black px-4 py-2 rounded-xl text-sm shadow-lg shadow-cyan-900/40 transition-all flex-shrink-0">
                    ⏭️ Skip
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── CAPTURED CARDS LEAVING THE TABLE (timer-removed copies) ─────────── */}
      {leaving.length > 0 && (
        <div className="fixed inset-0 z-30 pointer-events-none" aria-hidden="true">
          {leaving.map(l => (
            <motion.div
              key={l.card.id}
              style={{ position: 'fixed', left: l.x, top: l.y, rotate: l.rot }}
              initial={{ opacity: 1, y: 0, scale: 1 }}
              animate={{ opacity: 0, y: l.dir * 90, scale: 0.55 }}
              transition={{ duration: LEAVE_MS / 1000, ease: 'easeIn' }}
            >
              <CardSVG card={l.card} size={sz.field} />
            </motion.div>
          ))}
        </div>
      )}

      {/* ── MOVE TOAST — top of screen, compact, tap to expand ──────────────── */}
      <AnimatePresence>
        {toastVisible && g.lastExp && !isOver && (
          <motion.div
            key={g.history.length}
            className="fixed left-2 right-2 z-50 sm:left-auto sm:right-4 sm:w-[420px]"
            style={{ top: 'calc(env(safe-area-inset-top, 0px) + 56px)' }}
            initial={{ opacity: 0, y: -12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 400, damping: 28 }}
          >
            <div
              role="status"
              onClick={() => {
                clearTimeout(toastTimerRef.current)
                // Tap expands a multi-line toast; a second tap (or a one-liner) dismisses it
                if (toastExpanded || g.lastExp!.lines.length <= 1) setToastVisible(false)
                else setToastExpanded(true)
              }}
              className={`rounded-xl border ${toastBorder[g.lastExp.quality] ?? toastBorder.neutral} ${toastBg[g.lastExp.quality] ?? toastBg.neutral} px-3 py-2 backdrop-blur-sm shadow-xl cursor-pointer`}
            >
              <div className="flex items-start gap-2">
                <span className="text-xs pt-0.5">{participantStyle(g.players[g.lastExp.who]?.id ?? 0).emoji}</span>
                <div className="flex-1 min-w-0">
                  {(toastExpanded ? g.lastExp.lines : g.lastExp.lines.slice(0, 1)).map((l, i) => (
                    <p key={i} className={`text-white/90 text-[13px] leading-snug ${toastExpanded ? '' : 'truncate'}`}>{l}</p>
                  ))}
                  {coach && g.lastExp.review && (
                    <p
                      data-testid="move-review"
                      className={`text-[12px] leading-snug mt-0.5 ${toastExpanded ? '' : 'truncate'} ${
                        g.lastExp.review.verdict === 'good' ? 'text-emerald-200' : g.lastExp.review.verdict === 'ok' ? 'text-sky-200' : 'text-amber-200'
                      }`}
                    >
                      {g.lastExp.review.text}
                    </p>
                  )}
                </div>
                {g.lastExp.lines.length > 1 && (
                  <span className="text-white/50 text-[11px] pt-0.5 flex-shrink-0">{toastExpanded ? '▴' : `+${g.lastExp.lines.length - 1} ▾`}</span>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── COMBO CELEBRATION ──────────────────────────────────────────────── */}
      <AnimatePresence>
        {celebration && (
          <motion.div
            className="fixed inset-x-0 z-[55] flex justify-center pointer-events-none"
            style={{ top: '38%' }}
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.15 }}
            transition={{ type: 'spring', stiffness: 300, damping: 18 }}
          >
            <div className="mx-4 rounded-2xl border-2 border-yellow-400/70 bg-gradient-to-b from-yellow-500/30 to-amber-900/80 backdrop-blur-md px-6 py-4 text-center shadow-2xl shadow-yellow-900/50">
              <p className="text-4xl leading-none mb-1">{celebration.emoji}</p>
              <p className="text-yellow-200 text-xl font-black">{breakdownLabel(celebration, t)}</p>
              <p className="text-yellow-300 font-black text-lg">+{celebration.pts} {t('pts')}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function ResultColumn({ title, score, breakdown, empty, accent, fromName }: {
  title: string; score: number; breakdown: ScoreBreakdown[]; empty: string; accent: string
  fromName: (id: number) => string  // the loser a penalty line is charged to (3+ players)
}) {
  const { t } = useTranslation()
  return (
    <div className="rounded-xl bg-black/30 border border-white/8 p-2.5 min-w-0">
      <div className="flex justify-between items-baseline mb-1">
        <span className={`text-xs font-bold ${accent}`}>{title}</span>
        <span className={`font-black tabular-nums ${accent}`}>{score}</span>
      </div>
      {breakdown.length === 0 ? (
        <p className="text-white/35 text-[11px] italic">{empty}</p>
      ) : (
        breakdown.map((b, i) => (
          <div key={i} className="flex justify-between gap-1 text-[11px] leading-snug py-0.5">
            <span className="text-white/75 min-w-0">
              {b.emoji} {breakdownLabel(b, t)}
              {b.from !== undefined && <span className="text-white/45"> · {t('penaltyFrom').replace('{{name}}', fromName(b.from))}</span>}
            </span>
            <span className="text-yellow-300/90 font-bold flex-shrink-0">+{b.pts}</span>
          </div>
        ))
      )}
    </div>
  )
}

// One AI opponent: face-down hand, the card it is about to throw, score and
// captures. With two opponents the rows are slimmer so the table still fits.
function OpponentRow({ seat, name, active, dimmed, compact, stagedIds, reveal, revealSize }: {
  seat: Seat
  name: string
  active: boolean
  dimmed: boolean
  compact: boolean
  stagedIds: Set<number>
  reveal: Card | null
  revealSize: number
}) {
  const { t } = useTranslation()
  const style = participantStyle(seat.id)
  const staged = seat.hand.filter(c => stagedIds.has(c.id)).length
  // Face-down cards fan out with overlap so 10 cards always fit (no clipped sliver)
  const backs = Array.from({ length: Math.max(0, seat.hand.length - staged - (reveal ? 1 : 0)) })
  return (
    <motion.div
      className={`rounded-2xl border border-white/6 bg-white/3 px-3 relative ${compact ? 'py-1.5' : 'py-2'}`}
      animate={{ boxShadow: active ? style.glow : 'none', opacity: dimmed ? 0.55 : 1 }}
      transition={{ duration: 0.4 }}
    >
      <div className="flex items-center gap-2">
        <span className={`${style.label} font-bold text-sm flex-shrink-0`}>{name}</span>
        {active && (
          <span className="text-yellow-300/70 text-xs flex-shrink-0">{t('aiThinks')}</span>
        )}
        <div className="flex items-center flex-1 min-w-0 pl-1">
          <AnimatePresence>
            {backs.map((_, i) => (
              <motion.div
                key={i}
                initial={{ scale: 0.5, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.5, opacity: 0 }}
                transition={{ type: 'spring', stiffness: 400, damping: 24 }}
                style={{ flexShrink: 0, marginLeft: i === 0 ? 0 : -6, filter: 'drop-shadow(-1px 0 1px rgba(0,0,0,0.8))' }}
              >
                <CardSVG card={{ id: `back_${seat.id}_${i}`, month: 0 }} faceDown size={compact ? 16 : 20} />
              </motion.div>
            ))}
          </AnimatePresence>
          {!seat.hand.length && !reveal && <span className="text-slate-700 text-xs">–</span>}
          {reveal && (
            // Zero-height anchor: the revealed card floats over the row instead of growing it
            <div className="ml-2 relative flex-shrink-0" style={{ width: revealSize, height: compact ? 24 : 30 }}>
            <motion.div
              layoutId={`card-${reveal.id}`}
              style={{ position: 'absolute', left: 0, top: -4, width: revealSize, height: Math.round(revealSize * 1.52), zIndex: 20 }}
            >
              <motion.div
                style={{ position: 'absolute', transformOrigin: 'center' }}
                animate={{ scaleX: [1, 0, 0] }}
                transition={{ duration: 0.7, times: [0, 0.45, 1], ease: 'easeInOut' }}
              >
                <CardSVG card={{ id: 'back_reveal', month: 0 }} faceDown size={revealSize} />
              </motion.div>
              <motion.div
                style={{ position: 'absolute', transformOrigin: 'center' }}
                animate={{ scaleX: [0, 0, 1] }}
                transition={{ duration: 0.7, times: [0, 0.45, 1], ease: 'easeInOut' }}
              >
                <CardSVG card={reveal} size={revealSize} />
              </motion.div>
            </motion.div>
            </div>
          )}
        </div>
        <ScoreButton label={name} score={seat.score} breakdown={seat.breakdown} captured={seat.captured} accent={style.accent} />
      </div>
      <div className={compact ? 'mt-1' : 'mt-1.5'}>
        <CaptureSummary label={name} score={seat.score} breakdown={seat.breakdown} captured={seat.captured} accent={style.accent} />
      </div>
    </motion.div>
  )
}
