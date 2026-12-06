import { create } from 'zustand'
import i18n from '../i18n'
import { GamePhase, HUMAN } from '../core/gameState'
import { initState, applyTurn, applyPoktan, applyShake, applySkipTurn, endRound, goStopThreshold } from '../core/rules'
import { finaliseScore } from '../core/scoring'
import { selectAiCard } from '../core/ai'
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
  }
}

// Helper to get current translation function
function getT() {
  return (key: string) => i18n.t(key)
}

// A seat's score with its GO and shake multipliers applied — what it would
// be worth if the round ended now
function effectiveScore(p: Seat): number {
  return finaliseScore(p.score, p.goCount, p.shakeCount, p.breakdown).finalScore
}

const updateSeat = (players: Seat[], i: number, change: Partial<Seat>) =>
  players.map((p, j) => (j === i ? { ...p, ...change } : p))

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
      return { state: applyTurn(prev, card, getT()) }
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
      return { state: applyTurn(adjusted, played, getT(), matchCard) }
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
      const ge = endRound(prev.players, prev.nagariMultiplier, false)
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
          state: initState({ nagariMultiplier: session.nagariMultiplier, participants: session.participants, round: session.round }),
          session,
        }
      }
      const newNagariMultiplier = s.isNagari ? s.nagariMultiplier * 2 : 1
      const winnerSeat = typeof s.winner === 'number' ? s.players[s.winner] : null
      const roundResult: RoundResult = {
        round: session.round,
        winner: winnerSeat ? winnerSeat.id : s.winner === 'draw' ? 'draw' : null,
        score: winnerSeat?.score ?? 0,
        isNagari: s.isNagari,
      }
      const newSessionState: SessionState = {
        ...session,
        round: session.round + 1,
        totals: session.totals.map((v, id) => (winnerSeat?.id === id ? v + winnerSeat.score : v)),
        rounds: [...session.rounds, roundResult],
        nagariMultiplier: newNagariMultiplier,
      }
      return {
        state: initState({ nagariMultiplier: newNagariMultiplier, participants: session.participants, round: newSessionState.round }),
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
      const prev = store.state
      if (prev.turn === HUMAN || prev.phase !== GamePhase.SELECT) return store
      const mover = prev.turn
      const seat = prev.players[mover]

      // The AI moves: always declares Poktan when available; after its own
      // Poktan it may have an empty hand and uses a bonus draw
      const newState = prev.pendingPoktan
        ? applyPoktan(prev, getT())
        : seat.hand.length === 0 && seat.skips > 0
          ? applySkipTurn(prev, getT())
          : applyTurn(prev, selectAiCard(prev), getT())

      // AI Go/Stop decision after its turn: STOP only when strictly ahead of
      // everyone (counting your GO/shake bonuses) — on a tie, keep playing
      const me = newState.players[mover]
      if (newState.phase !== GamePhase.GAME_OVER && me.score >= goStopThreshold(newState.players.length)) {
        const best = Math.max(...newState.players.filter((_, i) => i !== mover).map(effectiveScore))
        if (me.score > best) {
          const ge = endRound(newState.players, newState.nagariMultiplier, false)
          return {
            state: {
              ...newState,
              phase: GamePhase.GAME_OVER,
              winner: ge.winner,
              players: ge.players,
              pendingShake: [],
              endReason: 'aiStop',
              message: 'AI: STOP!',
            },
          }
        }
      }

      return { state: newState }
    })
  },
}))
