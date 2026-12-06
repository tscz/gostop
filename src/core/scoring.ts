import { CardType } from './cards'
import type { Card } from './cards'
import type { ScoreBreakdown } from './gameState'

// ═══════════════════════════════════════════════════════════════
// CALC SCORE
// ═══════════════════════════════════════════════════════════════
export interface ScoreResult {
  points: number
  breakdown: ScoreBreakdown[]
}

// The September animal (국진) counts as 끗 or as 쌍피, whichever scores more
// (on a tie it stays 쌍피).
export function calcScore(captured: Card[]): ScoreResult {
  const asPi = scoreWith(captured, true)
  if (!captured.some(c => c.countsAsDoublePi)) return asPi
  const asAnimal = scoreWith(captured, false)
  return asAnimal.points > asPi.points ? asAnimal : asPi
}

function scoreWith(captured: Card[], dualAsPi: boolean): ScoreResult {
  const brights = captured.filter(c => c.type === CardType.BRIGHT)
  const animals = captured.filter(c => c.type === CardType.ANIMAL && !(dualAsPi && c.countsAsDoublePi))
  // Every ribbon counts towards 띠, the December (rain) ribbon included; it
  // just belongs to none of the three ribbon sets
  const ribbons = captured.filter(c => c.type === CardType.RIBBON)
  const pi = piCount(captured, dualAsPi)

  let points = 0
  const breakdown: ScoreBreakdown[] = []

  // Gwang
  const hasRain = brights.some(c => c.month === 12)
  if (brights.length === 5) {
    points += 15
    breakdown.push({ key: 'ogwang', emoji: '🌟', label: '오광 Five Brights', pts: 15, cards: brights })
  } else if (brights.length === 4) {
    points += 4
    breakdown.push({ key: 'sagwang', emoji: '✨', label: '사광 Four Brights', pts: 4, cards: brights })
  } else if (brights.length === 3) {
    if (hasRain) {
      points += 2
      breakdown.push({ key: 'bisamgwang', emoji: '🌧️', label: '비삼광 Wet 3 Brights', pts: 2, cards: brights })
    } else {
      points += 3
      breakdown.push({ key: 'samgwang', emoji: '💫', label: '삼광 Three Brights', pts: 3, cards: brights })
    }
  }

  // Godori
  const godori = captured.filter(c => [2, 4, 8].includes(c.month) && c.type === CardType.ANIMAL)
  if (godori.length === 3) {
    points += 5
    breakdown.push({ key: 'godori', emoji: '🐦', label: '고도리 Five Birds', pts: 5, cards: godori })
  }

  // Ribbons
  const poetry = ribbons.filter(c => c.ribbonType === 'poetry')
  const plain = ribbons.filter(c => c.ribbonType === 'plain')
  const blue = ribbons.filter(c => c.ribbonType === 'blue')
  if (poetry.length === 3) {
    points += 3
    breakdown.push({ key: 'hongdan', emoji: '📜', label: '홍단 Poetry Ribbons', pts: 3, cards: poetry })
  }
  if (plain.length === 3) {
    points += 3
    breakdown.push({ key: 'chodan', emoji: '🎗️', label: '초단 Plain Ribbons', pts: 3, cards: plain })
  }
  if (blue.length === 3) {
    points += 3
    breakdown.push({ key: 'cheongdan', emoji: '💙', label: '청단 Blue Ribbons', pts: 3, cards: blue })
  }
  if (ribbons.length >= 5) {
    const b = ribbons.length - 4
    points += b
    breakdown.push({ key: 'tti', emoji: '🎀', label: `띠 ${ribbons.length} Ribbons`, n: ribbons.length, pts: b, cards: ribbons })
  }

  // Animals
  if (animals.length >= 5) {
    const b = animals.length - 4
    points += b
    breakdown.push({ key: 'kkeus', emoji: '🦋', label: `끗 ${animals.length} Animals`, n: animals.length, pts: b, cards: animals })
  }

  // Pi
  const piCards = captured.filter(
    c => c.type === CardType.JUNK || c.type === CardType.DOUBLE_JUNK || (dualAsPi && c.countsAsDoublePi),
  )
  if (pi >= 10) {
    const b = pi - 9
    points += b
    breakdown.push({ key: 'pi', emoji: '🃏', label: `피 ${pi} Junk`, n: pi, pts: b, cards: piCards })
  }

  return { points, breakdown }
}

// ═══════════════════════════════════════════════════════════════
// SHAKE MULTIPLIER
// Doubles the player's final score for each shake declared.
// ═══════════════════════════════════════════════════════════════
export function applyShakeMultiplier(score: number, shakeCount: number): number {
  return shakeCount > 0 ? score * Math.pow(2, shakeCount) : score
}

// ═══════════════════════════════════════════════════════════════
// FINALISE SCORE
// Applies GO and shake multipliers to a raw score and appends
// bonus entries to the breakdown so the displayed total always
// matches the breakdown sum.
// ═══════════════════════════════════════════════════════════════
export function finaliseScore(
  rawScore: number,
  goCount: number,
  shakeCount: number,
  breakdown: ScoreBreakdown[],
  poktanCount = 0,
): { finalScore: number; breakdown: ScoreBreakdown[] } {
  const goScore = applyGoMultiplier(rawScore, goCount)
  const shakeScore = applyShakeMultiplier(goScore, shakeCount)
  // 폭탄 doubles like a shake
  const poktanScore = applyShakeMultiplier(shakeScore, poktanCount)
  // 멍따: 7 or more animals doubles the score
  const kkeus = breakdown.find(b => b.key === 'kkeus')
  const meongtta = (kkeus?.n ?? 0) >= 7
  const finalScore = meongtta ? poktanScore * 2 : poktanScore
  let bd = breakdown
  if (goCount > 0) {
    bd = [...bd, { key: 'go_bonus', emoji: '🔥', label: `GO ×${goCount} bonus`, n: goCount, pts: goScore - rawScore }]
  }
  if (shakeCount > 0) {
    bd = [...bd, { key: 'shake_bonus', emoji: '👋', label: `흔들기 ×${Math.pow(2, shakeCount)} bonus`, n: Math.pow(2, shakeCount), pts: shakeScore - goScore }]
  }
  if (poktanCount > 0) {
    bd = [...bd, { key: 'poktan_bonus', emoji: '💣', label: `폭탄 ×${Math.pow(2, poktanCount)} bonus`, n: Math.pow(2, poktanCount), pts: poktanScore - shakeScore }]
  }
  if (meongtta) {
    bd = [...bd, { key: 'meongtta', emoji: '🦋', label: '멍따 7+ Animals ×2', pts: finalScore - poktanScore }]
  }
  return { finalScore, breakdown: bd }
}

// ═══════════════════════════════════════════════════════════════
// LOSER PENALTIES — 고박 · 광박 · 피박
// Applied to the WINNER's score after all other multipliers.
// Each condition doubles the winner's score, and they stack.
//
// 고박 (go bak):   loser previously called GO
// 광박 (gwang bak): winner holds ≥1 bright, loser holds none
// 피박 (pi bak):   loser's pi count < 6
// ═══════════════════════════════════════════════════════════════
export function applyLoserPenalties(
  winnerScore: number,
  winnerBreakdown: ScoreBreakdown[],
  winnerCaptured: Card[],
  loserCaptured: Card[],
  loserGoCount: number,
): { finalScore: number; breakdown: ScoreBreakdown[] } {
  let score = winnerScore
  let bd = winnerBreakdown

  if (loserGoCount > 0) {
    const prev = score
    score *= 2
    bd = [...bd, { key: 'gobak', emoji: '🔄', label: '고박 Loser called GO ×2', pts: score - prev }]
  }

  const loserBrights = loserCaptured.filter(c => c.type === CardType.BRIGHT)
  const winnerHasBrightScore = winnerBreakdown.some(b =>
    ['ogwang', 'sagwang', 'samgwang', 'bisamgwang'].includes(b.key)
  )
  if (winnerHasBrightScore && loserBrights.length === 0) {
    const prev = score
    score *= 2
    bd = [...bd, { key: 'gwangbak', emoji: '🌟', label: '광박 Loser has no Brights ×2', pts: score - prev }]
  }

  const loserPiCount = piCount(loserCaptured)
  const winnerHasPiScore = winnerBreakdown.some(b => b.key === 'pi')
  if (winnerHasPiScore && loserPiCount < 6) {
    const prev = score
    score *= 2
    bd = [...bd, { key: 'pibak', emoji: '🃏', label: '피박 Loser has fewer than 6 pi ×2', pts: score - prev }]
  }

  return { finalScore: score, breakdown: bd }
}

// ═══════════════════════════════════════════════════════════════
// COLLECT FROM LOSERS — every loser pays the winner separately, with
// their own penalties (3 players: both losers pay).
// The breakdown keeps summing to the total: the winner's own lines, each
// loser's penalty lines (tagged `from`), and one "each loser pays" line
// for the base score paid by every loser beyond the first.
// With a single loser this is exactly applyLoserPenalties.
// ═══════════════════════════════════════════════════════════════
export interface Loser {
  id: number
  captured: Card[]
  goCount: number
}

export function collectFromLosers(
  winnerScore: number,
  winnerBreakdown: ScoreBreakdown[],
  winnerCaptured: Card[],
  losers: Loser[],
): { finalScore: number; breakdown: ScoreBreakdown[] } {
  if (losers.length === 1) {
    const [l] = losers
    return applyLoserPenalties(winnerScore, winnerBreakdown, winnerCaptured, l.captured, l.goCount)
  }
  // With 3+ players 고박 doesn't double: the loser who called GO pays every
  // loser's share alone (shown as a line worth 0 extra points)
  let total = 0
  const penalties: ScoreBreakdown[] = []
  for (const l of losers) {
    const paid = applyLoserPenalties(winnerScore, winnerBreakdown, winnerCaptured, l.captured, 0)
    total += paid.finalScore
    penalties.push(...paid.breakdown.slice(winnerBreakdown.length).map(b => ({ ...b, from: l.id })))
  }
  for (const l of losers.filter(x => x.goCount > 0)) {
    penalties.push({ key: 'gobak_all', emoji: '🔄', label: '고박 Called GO: pays for every loser', pts: 0, from: l.id })
  }
  const extra = winnerScore * (losers.length - 1)
  const breakdown = [...winnerBreakdown]
  if (extra > 0) {
    breakdown.push({ key: 'each_pays', emoji: '👥', label: `Each of ${losers.length} losers pays`, n: losers.length, pts: extra })
  }
  return { finalScore: total, breakdown: [...breakdown, ...penalties] }
}

// ═══════════════════════════════════════════════════════════════
// NAGARI MULTIPLIER — #9
// Applied to the WINNER's score in the game after a nagari.
// Stacks: ×2 after one nagari, ×4 after two, etc.
// ═══════════════════════════════════════════════════════════════
export function applyNagariMultiplier(
  score: number,
  breakdown: ScoreBreakdown[],
  multiplier: number,
): { finalScore: number; breakdown: ScoreBreakdown[] } {
  if (multiplier <= 1) return { finalScore: score, breakdown }
  const finalScore = score * multiplier
  return {
    finalScore,
    breakdown: [
      ...breakdown,
      { key: 'nagari_bonus', emoji: '🔄', label: `나가리 ×${multiplier}`, n: multiplier, pts: finalScore - score },
    ],
  }
}

// ═══════════════════════════════════════════════════════════════
// CARD VALUE (for AI scoring)
// ═══════════════════════════════════════════════════════════════
export function cardValue(card: Card | null | undefined): number {
  if (!card) return 0
  if (card.type === CardType.BRIGHT) return 50
  if (card.type === CardType.ANIMAL) return card.countsAsDoublePi ? 14 : 25
  if (card.type === CardType.RIBBON) return 14
  if (card.type === CardType.DOUBLE_JUNK) return 4
  return 1
}

// ═══════════════════════════════════════════════════════════════
// GO MULTIPLIER
// 1 GO  → +1 bonus point
// 2 GOs → +2 bonus points
// 3 GOs → score × 2
// 4 GOs → score × 4, 5 GOs → × 8 … (every GO from the 3rd doubles)
// ═══════════════════════════════════════════════════════════════
export function applyGoMultiplier(rawScore: number, goCount: number): number {
  if (goCount === 0) return rawScore
  if (goCount === 1) return rawScore + 1
  if (goCount === 2) return rawScore + 2
  return rawScore * Math.pow(2, goCount - 2)
}

// ═══════════════════════════════════════════════════════════════
// COMBO PROGRESS — how close a captured pile is to each scoring combo.
// Used by the trainer UI to show "피 7/10", "홍단 2/3" etc.
// `need` is the count at which the combo first scores.
// ═══════════════════════════════════════════════════════════════
export interface ComboProgress {
  key: string
  label: string
  have: number
  need: number
  done: boolean
}

/** Pi value of a pile; the September animal counts as 쌍피 unless `dualAsPi` is false */
export function piCount(captured: Card[], dualAsPi = true): number {
  return captured.reduce((s, c) => {
    if (c.type === CardType.DOUBLE_JUNK || (dualAsPi && c.countsAsDoublePi)) return s + 2
    if (c.type === CardType.JUNK) return s + 1
    return s
  }, 0)
}

export function comboProgress(captured: Card[]): ComboProgress[] {
  const brights = captured.filter(c => c.type === CardType.BRIGHT).length
  const animals = captured.filter(c => c.type === CardType.ANIMAL && !c.countsAsDoublePi).length
  const ribbons = captured.filter(c => c.type === CardType.RIBBON)
  const godori = captured.filter(c => [2, 4, 8].includes(c.month) && c.type === CardType.ANIMAL).length
  const rib = (t: string) => ribbons.filter(c => c.ribbonType === t).length
  const rows: Array<[string, string, number, number]> = [
    ['gwang', '광', brights, 3],
    ['godori', '고도리', godori, 3],
    ['hongdan', '홍단', rib('poetry'), 3],
    ['cheongdan', '청단', rib('blue'), 3],
    ['chodan', '초단', rib('plain'), 3],
    ['tti', '띠', ribbons.length, 5],
    ['kkeut', '끗', animals, 5],
    ['pi', '피', piCount(captured), 10],
  ]
  return rows.map(([key, label, have, need]) => ({ key, label, have, need, done: have >= need }))
}
