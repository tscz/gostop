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

export function calcScore(captured: Card[]): ScoreResult {
  const brights = captured.filter(c => c.type === CardType.BRIGHT)
  const animals = captured.filter(c => c.type === CardType.ANIMAL && !c.countsAsDoublePi)
  const ribbons = captured.filter(c => c.type === CardType.RIBBON && c.month !== 12)
  const pi = piCount(captured)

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
    c => c.type === CardType.JUNK || c.type === CardType.DOUBLE_JUNK || c.countsAsDoublePi,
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
): { finalScore: number; breakdown: ScoreBreakdown[] } {
  const goScore = applyGoMultiplier(rawScore, goCount)
  const finalScore = applyShakeMultiplier(goScore, shakeCount)
  let bd = breakdown
  if (goCount > 0) {
    bd = [...bd, { key: 'go_bonus', emoji: '🔥', label: `GO ×${goCount} bonus`, n: goCount, pts: goScore - rawScore }]
  }
  if (shakeCount > 0) {
    bd = [...bd, { key: 'shake_bonus', emoji: '👋', label: `흔들기 ×${Math.pow(2, shakeCount)} bonus`, n: Math.pow(2, shakeCount), pts: finalScore - goScore }]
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
  let total = 0
  const penalties: ScoreBreakdown[] = []
  for (const l of losers) {
    const paid = applyLoserPenalties(winnerScore, winnerBreakdown, winnerCaptured, l.captured, l.goCount)
    total += paid.finalScore
    penalties.push(...paid.breakdown.slice(winnerBreakdown.length).map(b => ({ ...b, from: l.id })))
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
// GO MULTIPLIER — official rules
// 1 GO  → +1 bonus point
// 2 GOs → +2 bonus points
// 3 GOs → score × 2
// 4 GOs → score × 2 × 3  (= ×6)
// 5 GOs → score × 2 × 3 × 4  (= ×24)  etc.
// ═══════════════════════════════════════════════════════════════
export function applyGoMultiplier(rawScore: number, goCount: number): number {
  if (goCount === 0) return rawScore
  if (goCount === 1) return rawScore + 1
  if (goCount === 2) return rawScore + 2
  // 3rd GO doubles, each subsequent GO multiplies by one more integer
  let score = rawScore * 2
  for (let i = 4; i <= goCount; i++) score *= i - 1
  return score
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

export function piCount(captured: Card[]): number {
  return captured.reduce((s, c) => {
    if (c.type === CardType.DOUBLE_JUNK || c.countsAsDoublePi) return s + 2
    if (c.type === CardType.JUNK) return s + 1
    return s
  }, 0)
}

export function comboProgress(captured: Card[]): ComboProgress[] {
  const brights = captured.filter(c => c.type === CardType.BRIGHT).length
  const animals = captured.filter(c => c.type === CardType.ANIMAL && !c.countsAsDoublePi).length
  const ribbons = captured.filter(c => c.type === CardType.RIBBON && c.month !== 12)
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
