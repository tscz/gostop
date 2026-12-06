import { create } from 'zustand'
import i18n from '../i18n'
import { GamePhase, HUMAN } from '../core/gameState'
import { initState, applyTurn, applyPoktan, applyShake, applySkipTurn, endRound, canStop, detectShake } from '../core/rules'
import { selectAiCard, aiWantsGo } from '../core/ai'
import { rateMove } from '../core/coach'
import { participantLabel } from '../lib/participants'
import type { GameState, PendingShake, SessionState, RoundResult, Seat } from '../core/gameState'
import type { Card } from '../core/cards'

// ═══════════════════════════════════════════════════════════════
// STORE INTERFACE
// ═══════════════════════════════════════════════════════════════
interface GameStore {
  state: GameState
  session: SessionState

  // Actions
  playCard: (card: Card) => void
  chooseMatch: (matchCard: Card) => void
  declarePoktan: () => void
  declareShake: (shake: PendingShake) => void
  callGo: () => void
  callStop: () => void
  skipHandCard: () => void
  newGame: () => void
  /** Start over; pass a participant count (2–4: you + 1–3 AI) to change it */
  endSession: (participants?: number) => void
  playAiTurn: () => void
}

export function newSession(participants = 2, nagariMultiplier = 1): SessionState {
  return {
    participants,
    round: 1,
    totals: Array.from({ length: participants }, () => 0),
    rounds: [],
    nagariMultiplier,
    leader: 0,
  }
}

// Helper to get current translation function
function getT() {
  return (key: string) => i18n.t(key)
}

const updateSeat = (players: Seat[], i: number, change: Partial<Seat>) =>
  players.map((p, j) => (j === i ? { ...p, ...change } : p))

// Your move, rated by the coach against the best option in the position
// before it; the rating rides along on the move's explanation
function withReview(before: GameState, after: GameState, played: Card, chosen: Card | undefined, participants: number): GameState {
  const t = getT()
  const review = rateMove(before, played, chosen, t, seat => participantLabel(before.players[seat].id, participants, t))
  if (!review || !after.lastExp || after.lastExp.who !== HUMAN) return after
  const exp = { ...after.lastExp, review }
  return { ...after, lastExp: exp, history: [...after.history.slice(0, -1), exp] }
}

// ═══════════════════════════════════════════════════════════════
// ZUSTAND STORE
// ═══════════════════════════════════════════════════════════════
export const useGameStore = create<GameStore>((set) => ({
  state: initState(),
  session: newSession(),

  playCard: (card: Card) => {
    set(store => {
      const prev = store.state
      if (prev.turn !== HUMAN || prev.phase !== GamePhase.SELECT) return store

      const matches = prev.field.filter(f => f.month === card.month)
      if (matches.length === 2) {
        // Remove card from hand immediately to prevent double-play
        return {
          state: {
            ...prev,
            phase: GamePhase.CHOOSE_MATCH,
            players: updateSeat(prev.players, HUMAN, { hand: prev.players[HUMAN].hand.filter(c => c.id !== card.id) }),
            pendingChoose: { played: card, matches },
          },
        }
      }
      return { state: withReview(prev, applyTurn(prev, card, getT()), card, undefined, store.session.participants) }
    })
  },

  declarePoktan: () => {
    set(store => {
      const prev = store.state
      if (prev.turn !== HUMAN || prev.phase !== GamePhase.SELECT || !prev.pendingPoktan) return store
      return { state: applyPoktan(prev, getT()) }
    })
  },

  declareShake: (shake: PendingShake) => {
    set(store => {
      const prev = store.state
      if (prev.turn !== HUMAN || prev.phase !== GamePhase.SELECT) return store
      if (!prev.pendingShake.some(s => s.handCards[0].month === shake.handCards[0].month)) return store
      return { state: applyShake(prev, shake, getT()) }
    })
  },

  chooseMatch: (matchCard: Card) => {
    set(store => {
      const prev = store.state
      if (prev.phase !== GamePhase.CHOOSE_MATCH || !prev.pendingChoose) return store

      const { played } = prev.pendingChoose
      // Both matches are still on the field; applyTurn captures the chosen one
      // and leaves the other (it may still be taken by a 따닥 draw).
      const adjusted: GameState = {
        ...prev,
        phase: GamePhase.SELECT,
        pendingChoose: null,
        // Re-add played card so applyTurn can remove it cleanly
        players: updateSeat(prev.players, HUMAN, { hand: [...prev.players[HUMAN].hand, played] }),
      }
      return { state: withReview(adjusted, applyTurn(adjusted, played, getT(), matchCard), played, matchCard, store.session.participants) }
    })
  },

  callGo: () => {
    set(store => {
      const prev = store.state
      if (prev.phase !== GamePhase.GOSTOP) return store
      const me = prev.players[HUMAN]
      return {
        state: {
          ...prev,
          // record score at time of GO
          players: updateSeat(prev.players, HUMAN, { goCount: me.goCount + 1, scoreAtLastGo: me.score }),
          phase: GamePhase.SELECT,
          turn: (HUMAN + 1) % prev.players.length,
          message: `GO! ×${me.goCount + 1}`,
          pendingShake: [],
        },
      }
    })
  },

  callStop: () => {
    set(store => {
      const prev = store.state
      // Guard against double-click: only act when in GOSTOP phase
      if (prev.phase !== GamePhase.GOSTOP) return store

      const { goCount, shakeCount } = prev.players[HUMAN]
      // Whoever calls STOP wins the round
      const ge = endRound(prev.players, prev.nagariMultiplier, { stopper: HUMAN })
      const pts = ge.players[HUMAN].score

      return {
        state: {
          ...prev,
          players: ge.players,
          phase: GamePhase.GAME_OVER,
          pendingShake: [],
          winner: ge.winner,
          endReason: 'stop',
          message:
            goCount > 0 && shakeCount > 0
              ? `STOP! GO×${goCount} 흔들기×${Math.pow(2, shakeCount)} → ${pts}P`
              : goCount > 0
                ? `STOP! GO×${goCount} → ${pts}P`
                : shakeCount > 0
                  ? `STOP! 흔들기×${Math.pow(2, shakeCount)} → ${pts}P`
                  : 'STOP!',
        },
      }
    })
  },

  skipHandCard: () => {
    set(store => {
      const prev = store.state
      if (prev.turn !== HUMAN || prev.phase !== GamePhase.SELECT || prev.players[HUMAN].skips === 0) return store
      return { state: applySkipTurn(prev, getT()) }
    })
  },

  newGame: () => {
    set(store => {
      const s = store.state
      const session = store.session
      if (s.phase !== GamePhase.GAME_OVER) {
        return {
          state: initState({ nagariMultiplier: session.nagariMultiplier, participants: session.participants, round: session.round, leader: session.leader }),
          session,
        }
      }
      const newNagariMultiplier = s.isNagari ? s.nagariMultiplier * 2 : 1
      const winnerSeat = typeof s.winner === 'number' ? s.players[s.winner] : null
      const roundResult: RoundResult = {
        round: session.round,
        winner: winnerSeat ? winnerSeat.id : null,
        score: winnerSeat?.score ?? 0,
        isNagari: s.isNagari,
      }
      const newSessionState: SessionState = {
        ...session,
        round: session.round + 1,
        totals: session.totals.map((v, id) => (winnerSeat?.id === id ? v + winnerSeat.score : v)),
        rounds: [...session.rounds, roundResult],
        nagariMultiplier: newNagariMultiplier,
        // The winner leads the next round; after a Nagari the leader stays
        leader: winnerSeat?.id ?? session.leader,
      }
      return {
        state: initState({
          nagariMultiplier: newNagariMultiplier, participants: session.participants,
          round: newSessionState.round, leader: newSessionState.leader,
        }),
        session: newSessionState,
      }
    })
  },

  endSession: (participants?: number) => {
    set(store => {
      const n = participants ?? store.session.participants
      return { state: initState({ participants: n }), session: newSession(n) }
    })
  },

  playAiTurn: () => {
    set(store => {
      let prev = store.state
      if (prev.turn === HUMAN || prev.phase !== GamePhase.SELECT) return store
      const mover = prev.turn
      const t = getT()

      // 흔들기 first: shaking costs the AI nothing and doubles a win
      const shakes = prev.pendingPoktan ? [] : detectShake(prev.players[mover].hand, prev.field, prev.players[mover].shakenMonths)
      if (shakes.length) {
        prev = {
          ...prev,
          players: updateSeat(prev.players, mover, {
            shakeCount: prev.players[mover].shakeCount + shakes.length,
            shakenMonths: [...prev.players[mover].shakenMonths, ...shakes.map(x => x.handCards[0].month)],
          }),
        }
      }
      const seat = prev.players[mover]

      // The AI moves: always declares Poktan when available; after its own
      // Poktan it may have an empty hand and uses a bonus draw
      let newState = prev.pendingPoktan
        ? applyPoktan(prev, t)
        : seat.hand.length === 0 && seat.skips > 0
          ? applySkipTurn(prev, t)
          : applyTurn(prev, selectAiCard(prev), t)

      // One coach entry per move: the shake and a GO go into the move's lines
      const amend = (s: GameState, before: string[], after: string[]): GameState => {
        if (!s.lastExp || (!before.length && !after.length)) return s
        const exp = { ...s.lastExp, lines: [...before, ...s.lastExp.lines, ...after] }
        return { ...s, lastExp: exp, history: [...s.history.slice(0, -1), exp] }
      }
      newState = amend(newState, shakes.length ? [`👋 ${t('shakeDoneAi')}`] : [], [])

      // GO or STOP once it may stop; whoever calls STOP wins
      const me = newState.players[mover]
      if (newState.phase !== GamePhase.GAME_OVER && canStop(me, newState.players.length)) {
        if (aiWantsGo(newState, mover)) {
          return {
            state: amend({
              ...newState,
              players: updateSeat(newState.players, mover, { goCount: me.goCount + 1, scoreAtLastGo: me.score }),
              message: `AI: GO! ×${me.goCount + 1}`,
            }, [], [t('coachAiGo').replace('{{n}}', String(me.goCount + 1))]),
          }
        }
        const ge = endRound(newState.players, newState.nagariMultiplier, { stopper: mover })
        return {
          state: {
            ...newState,
            phase: GamePhase.GAME_OVER,
            winner: ge.winner,
            isNagari: false,
            players: ge.players,
            pendingPoktan: null,
            pendingShake: [],
            endReason: 'aiStop',
            message: 'AI: STOP!',
          },
        }
      }

      return { state: newState }
    })
  },
}))
