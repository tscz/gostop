import { DECK } from './cards'
import type { Card } from './cards'

// ═══════════════════════════════════════════════════════════════
// RANDOMNESS — swappable so tests can replay a game from a seed
// ═══════════════════════════════════════════════════════════════
export type Rng = () => number

let rng: Rng = Math.random

/** Use a custom random source for shuffling (null restores Math.random). */
export function setRandom(fn: Rng | null): void {
  rng = fn ?? Math.random
}

/** Small, fast seeded PRNG (mulberry32) — same seed, same sequence. */
export function seededRandom(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ═══════════════════════════════════════════════════════════════
// SHUFFLE
// ═══════════════════════════════════════════════════════════════
export function shuffle<T>(arr: T[], random: Rng = rng): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// ═══════════════════════════════════════════════════════════════
// COUNT BY MONTH
// ═══════════════════════════════════════════════════════════════
export function countByMonth(cards: Card[]): Record<number, number> {
  const counts: Record<number, number> = {}
  for (const c of cards) counts[c.month] = (counts[c.month] || 0) + 1
  return counts
}

// ═══════════════════════════════════════════════════════════════
// DEAL
// 2 players (맞고): 10 cards each, 8 on the field, 20 in the pile.
// 3 players:        7 cards each, 6 on the field, 21 in the pile.
// (With four participants one sits out, so a round never has more than 3.)
// ═══════════════════════════════════════════════════════════════
export const DEAL_SIZES: Record<number, { hand: number; field: number }> = {
  2: { hand: 10, field: 8 },
  3: { hand: 7, field: 6 },
}

export interface DealResult {
  hands: Card[][]
  field: Card[]
  drawPile: Card[]
  instantWin: number | null  // seat holding all four cards of a month
}

function sizes(players: number) {
  const s = DEAL_SIZES[players]
  if (!s) throw new Error(`deal: ${players} players not supported`)
  return s
}

// Split a 48-card order into hands, field and pile: the hands first (seat 0,
// seat 1, …), then the field, then the pile (its first card is drawn first).
function split(deck: Card[], players: number): Omit<DealResult, 'instantWin'> {
  const { hand, field } = sizes(players)
  const hands = Array.from({ length: players }, (_, i) => deck.slice(i * hand, (i + 1) * hand))
  const f = players * hand
  return { hands, field: deck.slice(f, f + field), drawPile: deck.slice(f + field) }
}

const hasBomb = (hand: Card[]) => Object.values(countByMonth(hand)).some(v => v === 4)

// The one seat holding all four cards of a month, or null (none, or several)
function bombOwner(hands: Card[][]): number | null {
  const owners = hands.flatMap((h, i) => (hasBomb(h) ? [i] : []))
  return owners.length === 1 ? owners[0] : null
}

/**
 * Deal a round for `players` seats. Pass `order` (all 48 cards) to deal a
 * fixed deck — used by scripted tests; it skips the reshuffle rules but still
 * detects instant wins.
 */
export function deal(players = 2, order?: Card[]): DealResult {
  sizes(players)
  if (order) {
    if (order.length !== 48 || new Set(order.map(c => c.id)).size !== 48) {
      throw new Error('deal(order): need all 48 distinct cards')
    }
    const parts = split(order, players)
    return { ...parts, instantWin: bombOwner(parts.hands) }
  }
  for (let attempt = 0; attempt < 20; attempt++) {
    const parts = split(shuffle(DECK), players)

    // Rule: if 4 cards of same month on field → reshuffle
    if (Object.values(countByMonth(parts.field)).some(v => v >= 4)) continue

    // Rule: if more than one player holds all 4 cards of a month → reshuffle;
    // a single one wins instantly
    if (parts.hands.filter(hasBomb).length > 1) continue

    return { ...parts, instantWin: bombOwner(parts.hands) }
  }
  // Fallback: accept whatever deck, still check rules
  const parts = split(shuffle(DECK), players)
  return { ...parts, instantWin: bombOwner(parts.hands) }
}
