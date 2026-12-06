import { describe, it, expect } from 'vitest'
import { calcScore, cardValue, applyGoMultiplier, applyShakeMultiplier, finaliseScore, applyLoserPenalties, comboProgress, collectFromLosers } from './scoring'
import { DECK, CardType } from './cards'

const c = (id: number) => DECK.find(card => card.id === id)!

// Brights: 1=Jan, 9=Mar, 29=Aug, 41=Nov, 45=Dec(Rain)
// Godori animals: 5=Feb, 13=Apr, 30=Aug
// Poetry ribbons: 2=Jan, 6=Feb, 10=Mar
// Plain ribbons: 14=Apr, 18=May, 26=Jul
// Blue ribbons: 22=Jun, 34=Sep, 38=Oct
// Double junk: 43=Nov, 48=Dec
// countsAsDoublePi: 33=Sep(국진, animal or double junk); 17=May is a plain animal

// ─────────────────────────────────────────────
// applyLoserPenalties
// ─────────────────────────────────────────────
describe('applyLoserPenalties', () => {
  // Brights: 1=Jan, 9=Mar, 29=Aug, 41=Nov
  // Junks: 3=Jan, 4=Jan, 7=Feb, 8=Feb, 11=Mar, 12=Mar, 15=Apr, 16=Apr
  // Double junk: 43=Nov

  // 6 pi + 1 bright: safe loser (no penalties trigger)
  const loserSafe = [c(3), c(4), c(7), c(8), c(11), c(12), c(9)]

  it('no conditions met → score and breakdown unchanged', () => {
    const base = [{ key: 'test', emoji: '✅', label: 'test', pts: 10 }]
    const { finalScore, breakdown } = applyLoserPenalties(10, base, [c(1)], loserSafe, 0)
    expect(finalScore).toBe(10)
    expect(breakdown).toHaveLength(1)
  })

  it('고박: loser called GO → ×2', () => {
    const base = [{ key: 'test', emoji: '✅', label: 'test', pts: 10 }]
    const { finalScore, breakdown } = applyLoserPenalties(10, base, [c(1)], loserSafe, 1)
    expect(finalScore).toBe(20)
    expect(breakdown.find(b => b.key === 'gobak')).toBeDefined()
    expect(breakdown.find(b => b.key === 'gobak')!.pts).toBe(10)
  })

  it('광박: winner has brights, loser has none → ×2', () => {
    const base = [{ key: 'samgwang', emoji: '💫', label: '삼광', pts: 10 }]
    const loserJunks = [c(3), c(4), c(7), c(8), c(11), c(12)] // 6 pi, no brights
    const { finalScore, breakdown } = applyLoserPenalties(10, base, [c(1), c(9), c(29)], loserJunks, 0)
    expect(finalScore).toBe(20)
    expect(breakdown.find(b => b.key === 'gwangbak')).toBeDefined()
  })

  it('광박 does not trigger when winner has no brights', () => {
    const base = [{ key: 'test', emoji: '✅', label: 'test', pts: 10 }]
    const loserJunks = [c(3), c(4), c(7), c(8), c(11), c(12)]
    const { finalScore } = applyLoserPenalties(10, base, [], loserJunks, 0)
    expect(finalScore).toBe(10)
  })

  it('광박 does not trigger when loser has brights', () => {
    const base = [{ key: 'test', emoji: '✅', label: 'test', pts: 10 }]
    const { finalScore } = applyLoserPenalties(10, base, [c(1)], loserSafe, 0)
    expect(finalScore).toBe(10)
  })

  it('피박: loser has fewer than 6 pi → ×2', () => {
    const base = [{ key: 'pi', emoji: '🃏', label: '피', pts: 10 }]
    const loserFewJunks = [c(3), c(4), c(7), c(8), c(11)] // 5 pi, no brights
    const { finalScore, breakdown } = applyLoserPenalties(10, base, [], loserFewJunks, 0)
    expect(finalScore).toBe(20)
    expect(breakdown.find(b => b.key === 'pibak')).toBeDefined()
  })

  it('피박: double junk counts as 2 pi', () => {
    const base = [{ key: 'test', emoji: '✅', label: 'test', pts: 10 }]
    // 4 junks + 1 double junk = 6 pi → no pi bak
    const cards = [c(3), c(4), c(7), c(8), c(43)] // c(43) = Nov double junk
    const { finalScore } = applyLoserPenalties(10, base, [], cards, 0)
    expect(finalScore).toBe(10)
  })

  it('고박 + 광박 stack to ×4', () => {
    const base = [{ key: 'samgwang', emoji: '💫', label: '삼광', pts: 10 }]
    const loserJunks = [c(3), c(4), c(7), c(8), c(11), c(12)] // 6 pi, no brights
    const { finalScore } = applyLoserPenalties(10, base, [c(1), c(9), c(29)], loserJunks, 1)
    expect(finalScore).toBe(40) // go bak ×2 then gwang bak ×2
  })

  it('광박 + 피박 stack to ×4', () => {
    const base = [{ key: 'samgwang', emoji: '💫', label: '삼광', pts: 5 }, { key: 'pi', emoji: '🃏', label: '피', pts: 5 }]
    const loserFewJunks = [c(3), c(4)] // 2 pi, no brights
    const { finalScore } = applyLoserPenalties(10, base, [c(1), c(9), c(29)], loserFewJunks, 0)
    expect(finalScore).toBe(40)
  })

  it('고박 + 광박 + 피박 stack to ×8', () => {
    const base = [{ key: 'samgwang', emoji: '💫', label: '삼광', pts: 5 }, { key: 'pi', emoji: '🃏', label: '피', pts: 5 }]
    const loserFewJunks = [c(3), c(4)] // 2 pi, no brights
    const { finalScore, breakdown } = applyLoserPenalties(10, base, [c(1), c(9), c(29)], loserFewJunks, 1)
    expect(finalScore).toBe(80)
    expect(breakdown.find(b => b.key === 'gobak')).toBeDefined()
    expect(breakdown.find(b => b.key === 'gwangbak')).toBeDefined()
    expect(breakdown.find(b => b.key === 'pibak')).toBeDefined()
    expect(breakdown.reduce((s, b) => s + b.pts, 0)).toBe(80)
  })

  it('breakdown pts sum equals finalScore when base sums to input score', () => {
    const base5 = [{ key: 'test', emoji: '✅', label: 'test', pts: 5 }]
    const loserFewJunks = [c(3), c(4)] // triggers gwang bak + pi bak
    const { finalScore, breakdown } = applyLoserPenalties(5, base5, [c(1)], loserFewJunks, 1)
    expect(breakdown.reduce((s, b) => s + b.pts, 0)).toBe(finalScore)
  })
})

// ─────────────────────────────────────────────
// cardValue
// ─────────────────────────────────────────────
describe('cardValue', () => {
  it('returns 50 for bright', () => {
    expect(cardValue(c(1))).toBe(50)
  })
  it('returns 25 for animal', () => {
    expect(cardValue(c(5))).toBe(25)
  })
  it('returns 14 for the September animal (국진, also a double junk)', () => {
    expect(cardValue(c(33))).toBe(14)
  })
  it('returns 25 for the May animal (a plain animal)', () => {
    expect(cardValue(c(17))).toBe(25)
  })
  it('returns 14 for ribbon', () => {
    expect(cardValue(c(2))).toBe(14)
  })
  it('returns 4 for double junk', () => {
    expect(cardValue(c(43))).toBe(4)
  })
  it('returns 1 for junk', () => {
    expect(cardValue(c(3))).toBe(1)
  })
  it('returns 0 for null/undefined', () => {
    expect(cardValue(null)).toBe(0)
    expect(cardValue(undefined)).toBe(0)
  })
})

// ─────────────────────────────────────────────
// applyGoMultiplier
// ─────────────────────────────────────────────
describe('applyGoMultiplier', () => {
  it('0 GO → raw score unchanged', () => {
    expect(applyGoMultiplier(10, 0)).toBe(10)
  })
  it('1 GO → +1 bonus point', () => {
    expect(applyGoMultiplier(10, 1)).toBe(11)
  })
  it('2 GOs → +2 bonus points', () => {
    expect(applyGoMultiplier(10, 2)).toBe(12)
  })
  it('3 GOs → score × 2', () => {
    expect(applyGoMultiplier(10, 3)).toBe(20)
  })
  it('4 GOs → score × 4', () => {
    expect(applyGoMultiplier(10, 4)).toBe(40)
  })
  it('5 GOs → score × 8', () => {
    expect(applyGoMultiplier(10, 5)).toBe(80)
  })
})

// ─────────────────────────────────────────────
// applyShakeMultiplier
// ─────────────────────────────────────────────
describe('applyShakeMultiplier', () => {
  it('0 shakes → score unchanged', () => {
    expect(applyShakeMultiplier(10, 0)).toBe(10)
  })
  it('1 shake → score × 2', () => {
    expect(applyShakeMultiplier(10, 1)).toBe(20)
  })
  it('2 shakes → score × 4', () => {
    expect(applyShakeMultiplier(10, 2)).toBe(40)
  })
  it('0 score stays 0 regardless of shakeCount', () => {
    expect(applyShakeMultiplier(0, 3)).toBe(0)
  })
})

// ─────────────────────────────────────────────
// finaliseScore
// ─────────────────────────────────────────────
describe('finaliseScore', () => {
  const base = [{ key: 'samgwang', emoji: '💫', label: '삼광', pts: 3 }]

  it('0 GO + 0 shake → score and breakdown unchanged', () => {
    const { finalScore, breakdown } = finaliseScore(3, 0, 0, base)
    expect(finalScore).toBe(3)
    expect(breakdown).toHaveLength(1)
    expect(breakdown[0].key).toBe('samgwang')
  })

  it('1 GO → +1 bonus, go_bonus entry appended', () => {
    const { finalScore, breakdown } = finaliseScore(3, 1, 0, base)
    expect(finalScore).toBe(4)
    const bonus = breakdown.find(b => b.key === 'go_bonus')
    expect(bonus).toBeDefined()
    expect(bonus!.pts).toBe(1)
    expect(breakdown.reduce((s, b) => s + b.pts, 0)).toBe(finalScore)
  })

  it('1 shake → ×2, shake_bonus entry appended', () => {
    const { finalScore, breakdown } = finaliseScore(3, 0, 1, base)
    expect(finalScore).toBe(6)
    const bonus = breakdown.find(b => b.key === 'shake_bonus')
    expect(bonus).toBeDefined()
    expect(bonus!.pts).toBe(3) // 6 - 3
    expect(breakdown.reduce((s, b) => s + b.pts, 0)).toBe(finalScore)
  })

  it('1 GO + 1 shake → both bonus entries, total matches finalScore', () => {
    const { finalScore, breakdown } = finaliseScore(3, 1, 1, base)
    // applyGoMultiplier(3,1)=4; applyShakeMultiplier(4,1)=8
    expect(finalScore).toBe(8)
    expect(breakdown.find(b => b.key === 'go_bonus')).toBeDefined()
    expect(breakdown.find(b => b.key === 'shake_bonus')).toBeDefined()
    expect(breakdown.reduce((s, b) => s + b.pts, 0)).toBe(8)
  })

  it('does not mutate the input breakdown array', () => {
    const input = [{ key: 'samgwang', emoji: '💫', label: '삼광', pts: 3 }]
    finaliseScore(3, 1, 1, input)
    expect(input).toHaveLength(1)
  })
})

// ─────────────────────────────────────────────
// calcScore
// ─────────────────────────────────────────────
describe('calcScore', () => {
  it('empty captured → 0 points, empty breakdown', () => {
    const { points, breakdown } = calcScore([])
    expect(points).toBe(0)
    expect(breakdown).toHaveLength(0)
  })

  describe('Gwang (Brights)', () => {
    it('5 brights → ogwang 15pts', () => {
      const { points, breakdown } = calcScore([c(1), c(9), c(29), c(41), c(45)])
      expect(points).toBe(15)
      expect(breakdown[0].key).toBe('ogwang')
    })
    it('4 brights → sagwang 4pts', () => {
      const { points, breakdown } = calcScore([c(1), c(9), c(29), c(41)])
      expect(points).toBe(4)
      expect(breakdown[0].key).toBe('sagwang')
    })
    it('3 brights without rain → samgwang 3pts', () => {
      const { points, breakdown } = calcScore([c(1), c(9), c(29)])
      expect(points).toBe(3)
      expect(breakdown[0].key).toBe('samgwang')
    })
    it('3 brights with rain (Dec) → bisamgwang 2pts', () => {
      const { points, breakdown } = calcScore([c(1), c(9), c(45)])
      expect(points).toBe(2)
      expect(breakdown[0].key).toBe('bisamgwang')
    })
    it('2 brights → no gwang score', () => {
      const { points } = calcScore([c(1), c(9)])
      expect(points).toBe(0)
    })
  })

  describe('Godori (Five Birds)', () => {
    it('Feb + Apr + Aug animals → godori 5pts', () => {
      const { points, breakdown } = calcScore([c(5), c(13), c(30)])
      expect(points).toBe(5)
      expect(breakdown[0].key).toBe('godori')
    })
    it('only 2 godori birds → no bonus', () => {
      const { points } = calcScore([c(5), c(13)])
      expect(points).toBe(0)
    })
    it('godori cards include the right cards', () => {
      const { breakdown } = calcScore([c(5), c(13), c(30)])
      expect(breakdown[0].cards).toHaveLength(3)
    })
  })

  describe('Ribbons', () => {
    it('3 poetry ribbons (Jan+Feb+Mar) → hongdan 3pts', () => {
      const { points, breakdown } = calcScore([c(2), c(6), c(10)])
      expect(points).toBe(3)
      expect(breakdown[0].key).toBe('hongdan')
    })
    it('3 plain ribbons (Apr+May+Jul) → chodan 3pts', () => {
      const { points, breakdown } = calcScore([c(14), c(18), c(26)])
      expect(points).toBe(3)
      expect(breakdown[0].key).toBe('chodan')
    })
    it('3 blue ribbons (Jun+Sep+Oct) → cheongdan 3pts', () => {
      const { points, breakdown } = calcScore([c(22), c(34), c(38)])
      expect(points).toBe(3)
      expect(breakdown[0].key).toBe('cheongdan')
    })
    it('5 ribbons → +1 bonus on top of sets', () => {
      // 3 poetry + 2 plain = 5 ribbons
      const { points, breakdown } = calcScore([c(2), c(6), c(10), c(14), c(18)])
      const tti = breakdown.find(b => b.key === 'tti')
      expect(tti).toBeDefined()
      expect(tti!.pts).toBe(1) // ribbons.length(5) - 4 = 1
      expect(points).toBeGreaterThanOrEqual(4) // 3 for hongdan + 1 for tti
    })
    it('Dec ribbon excluded from ribbon counts', () => {
      // card 47 is Dec ribbon, should not count towards ribbon combos
      const { points } = calcScore([c(47)])
      expect(points).toBe(0)
    })
  })

  describe('Animals', () => {
    it('fewer than 5 animals → no kkeus bonus', () => {
      const { points } = calcScore([c(5), c(13), c(21), c(25)])
      expect(points).toBe(0)
    })
    it('5 animals → kkeus +1pt', () => {
      const { points, breakdown } = calcScore([c(5), c(13), c(21), c(25), c(37)])
      const kkeus = breakdown.find(b => b.key === 'kkeus')
      expect(kkeus).toBeDefined()
      expect(kkeus!.pts).toBe(1)
      expect(points).toBeGreaterThanOrEqual(1)
    })
    it('the May animal is a plain animal and counts towards kkeus', () => {
      const { breakdown } = calcScore([c(5), c(13), c(17), c(25), c(37)])
      expect(breakdown.find(b => b.key === 'kkeus')?.pts).toBe(1)
    })
    it('the September animal counts as an animal when that scores more', () => {
      // 4 animals + 국진 = 5 animals (1 pt); as junk it would only add 2 pi (0 pt)
      const { points, breakdown } = calcScore([c(5), c(13), c(25), c(37), c(33)])
      expect(points).toBe(1)
      expect(breakdown.find(b => b.key === 'kkeus')).toBeDefined()
    })
    it('the September animal counts as double junk when that scores more', () => {
      // 4 animals + 국진 + 9 junk: as animal 1 + 0 = 1 pt; as double junk 0 + 11 pi = 2 pt
      const junk = [3, 4, 7, 8, 11, 12, 15, 16, 19].map(c)
      const { points, breakdown } = calcScore([c(5), c(13), c(25), c(37), c(33), ...junk])
      expect(points).toBe(2)
      expect(breakdown.find(b => b.key === 'kkeus')).toBeUndefined()
      expect(breakdown.find(b => b.key === 'pi')?.pts).toBe(2)
    })
    it('멍따: seven or more animals double the score', () => {
      const animals = [5, 13, 17, 21, 25, 30, 37].map(c)
      const raw = calcScore(animals)
      expect(raw.breakdown.find(b => b.key === 'kkeus')?.pts).toBe(3)
      const fin = finaliseScore(raw.points, 0, 0, raw.breakdown)
      expect(fin.breakdown.map(b => b.key)).toContain('meongtta')
    })
  })

  describe('Pi (Junk)', () => {
    it('fewer than 10 pi → no bonus', () => {
      const junks = [c(3), c(4), c(7), c(8), c(11), c(12), c(15), c(16), c(19)]
      const { points } = calcScore(junks) // 9 pi
      expect(points).toBe(0)
    })
    it('10 pi → +1pt', () => {
      const junks = [c(3), c(4), c(7), c(8), c(11), c(12), c(15), c(16), c(19), c(20)]
      const { points, breakdown } = calcScore(junks)
      const pi = breakdown.find(b => b.key === 'pi')
      expect(pi).toBeDefined()
      expect(pi!.pts).toBe(1)
      expect(points).toBe(1)
    })
    it('double junk counts as 2 pi', () => {
      // 8 junks + 1 double junk = 10 pi → bonus
      const cards = [c(3), c(4), c(7), c(8), c(11), c(12), c(15), c(16), c(43)]
      const { points } = calcScore(cards)
      expect(points).toBe(1)
    })
    it('the September animal can count as 2 pi', () => {
      // 8 junks + 국진 (id:33) = 10 pi → bonus
      const cards = [c(3), c(4), c(7), c(8), c(11), c(12), c(15), c(16), c(33)]
      const { points } = calcScore(cards)
      expect(points).toBe(1)
    })
    it('pi breakdown includes the actual junk cards', () => {
      const junks = [c(3), c(4), c(7), c(8), c(11), c(12), c(15), c(16), c(19), c(20)]
      const { breakdown } = calcScore(junks)
      const pi = breakdown.find(b => b.key === 'pi')
      expect(pi?.cards).toBeDefined()
      expect(pi!.cards!.length).toBe(10)
    })
  })

  describe('multiple combinations', () => {
    it('godori + chodan stack correctly', () => {
      const { points } = calcScore([c(5), c(13), c(30), c(14), c(18), c(26)])
      expect(points).toBe(8) // 5 godori + 3 chodan
    })
    it('breakdown lists one entry per achieved combo', () => {
      const { breakdown } = calcScore([c(5), c(13), c(30), c(2), c(6), c(10)])
      expect(breakdown).toHaveLength(2) // godori + hongdan
    })
  })
})

describe('comboProgress', () => {
  const card = (id: number) => DECK.find(x => x.id === id)!
  it('counts progress per combo, pi doubles for 쌍피', () => {
    // Jan bright, Feb bird, Jan poetry ribbon, Nov 쌍피, Jan junk
    const rows = comboProgress([card(1), card(5), card(2), card(43), card(3)])
    const by = Object.fromEntries(rows.map(r => [r.key, r]))
    expect(by.gwang).toMatchObject({ have: 1, need: 3, done: false })
    expect(by.godori).toMatchObject({ have: 1, need: 3 })
    expect(by.hongdan).toMatchObject({ have: 1, need: 3 })
    expect(by.pi).toMatchObject({ have: 3, need: 10 })
  })
  it('marks completed combos as done', () => {
    const rows = comboProgress([card(5), card(13), card(30)])
    expect(rows.find(r => r.key === 'godori')?.done).toBe(true)
  })
})

// ─────────────────────────────────────────────
// 폭탄 doubling and 3-player 고박
// ─────────────────────────────────────────────
describe('finaliseScore: 폭탄', () => {
  it('one 폭탄 doubles the score, two quadruple it', () => {
    const one = finaliseScore(7, 0, 0, [], 1)
    expect(one.finalScore).toBe(14)
    expect(one.breakdown).toContainEqual(expect.objectContaining({ key: 'poktan_bonus', n: 2, pts: 7 }))
    expect(finaliseScore(7, 0, 0, [], 2).finalScore).toBe(28)
  })
  it('stacks with GO and 흔들기', () => {
    // 7 + 1 GO = 8, ×2 shake = 16, ×2 폭탄 = 32
    const r = finaliseScore(7, 1, 1, [], 1)
    expect(r.finalScore).toBe(32)
    expect(r.breakdown.reduce((t, b) => t + b.pts, 7)).toBe(32)
  })
})

describe('collectFromLosers: 3 at the table', () => {
  // Winner: 삼광 (3). Both losers hold a bright and 6+ pi → no 광박/피박
  const winner = [c(1), c(9), c(29)]
  const safe = (bright: number) => [c(bright), c(3), c(4), c(7), c(8), c(11), c(12)]
  const bd = calcScore(winner).breakdown

  it('each loser pays the winner\'s score', () => {
    const r = collectFromLosers(3, bd, winner, [{ id: 1, captured: safe(41), goCount: 0 }, { id: 2, captured: safe(45), goCount: 0 }])
    expect(r.finalScore).toBe(6)
  })
  it('고박: a loser who called GO doesn\'t double, but is named as paying every share', () => {
    const r = collectFromLosers(3, bd, winner, [{ id: 1, captured: safe(41), goCount: 1 }, { id: 2, captured: safe(45), goCount: 0 }])
    expect(r.finalScore).toBe(6)
    expect(r.breakdown.filter(b => b.key === 'gobak')).toHaveLength(0)
    expect(r.breakdown).toContainEqual(expect.objectContaining({ key: 'gobak_all', pts: 0, from: 1 }))
    expect(r.breakdown.reduce((t, b) => t + b.pts, 0)).toBe(r.finalScore)
  })
})
