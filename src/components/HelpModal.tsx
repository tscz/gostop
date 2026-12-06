import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CARD_IMAGE_URL, MONTHS } from '../core/cards'

interface HelpModalProps {
  onClose: () => void
}

type Tab = 'howto' | 'scoring' | 'special'
type Lang = 'en' | 'de' | 'ko'

// ── Hardcoded content per language ───────────────────────────────────────────

const TABS: Record<Lang, [string, string, string]> = {
  en: ['How to Play', 'Scoring', 'Special Rules'],
  de: ['Spielregeln', 'Punkte', 'Sonderregeln'],
  ko: ['게임 방법', '점수 계산', '특수 규칙'],
}

const TITLES: Record<Lang, string> = {
  en: 'How to Play Go-Stop',
  de: 'Spielanleitung Go-Stop',
  ko: '고스톱 게임 방법',
}

// ── BRIGHT combos ─────────────────────────────────────────────────────────────
const BRIGHT_ROWS = {
  en: [
    { name: '오광', desc: 'All 5 Brights', pts: '15 pts', cards: [1, 9, 29, 41, 45] as number[] },
    { name: '사광', desc: 'Any 4 Brights', pts: '4 pts', cards: [1, 9, 29, 41] as number[] },
    { name: '삼광', desc: '3 Brights (no Rain)', pts: '3 pts', cards: [1, 9, 29] as number[] },
    { name: '비삼광', desc: '3 Brights incl. December (Rain)', pts: '2 pts', cards: [1, 9, 45] as number[] },
  ],
  de: [
    { name: '오광', desc: 'Alle 5 Lichter', pts: '15 Punkte', cards: [1, 9, 29, 41, 45] as number[] },
    { name: '사광', desc: 'Beliebige 4 Lichter', pts: '4 Punkte', cards: [1, 9, 29, 41] as number[] },
    { name: '삼광', desc: '3 Lichter (ohne Regen)', pts: '3 Punkte', cards: [1, 9, 29] as number[] },
    { name: '비삼광', desc: '3 Lichter inkl. Dezember (Regen)', pts: '2 Punkte', cards: [1, 9, 45] as number[] },
  ],
  ko: [
    { name: '오광', desc: '광 5장 모두', pts: '15점', cards: [1, 9, 29, 41, 45] as number[] },
    { name: '사광', desc: '광 4장', pts: '4점', cards: [1, 9, 29, 41] as number[] },
    { name: '삼광', desc: '광 3장 (비 제외)', pts: '3점', cards: [1, 9, 29] as number[] },
    { name: '비삼광', desc: '광 3장 (12월 포함)', pts: '2점', cards: [1, 9, 45] as number[] },
  ],
}

const RIBBON_SETS = {
  en: [
    { name: '홍단 Hongdan', desc: 'Poetry Ribbons — Jan + Feb + Mar', pts: '3 pts', cards: [2, 6, 10] as number[] },
    { name: '청단 Cheongdan', desc: 'Blue Ribbons — Jun + Sep + Oct', pts: '3 pts', cards: [22, 34, 38] as number[] },
    { name: '초단 Chodan', desc: 'Plain Ribbons — Apr + May + Jul', pts: '3 pts', cards: [14, 18, 26] as number[] },
  ],
  de: [
    { name: '홍단 Hongdan', desc: 'Dichterbänder — Jan + Feb + Mär', pts: '3 Punkte', cards: [2, 6, 10] as number[] },
    { name: '청단 Cheongdan', desc: 'Blaue Bänder — Jun + Sep + Okt', pts: '3 Punkte', cards: [22, 34, 38] as number[] },
    { name: '초단 Chodan', desc: 'Einfache Bänder — Apr + Mai + Jul', pts: '3 Punkte', cards: [14, 18, 26] as number[] },
  ],
  ko: [
    { name: '홍단', desc: '1월 + 2월 + 3월 띠', pts: '3점', cards: [2, 6, 10] as number[] },
    { name: '청단', desc: '6월 + 9월 + 10월 띠', pts: '3점', cards: [22, 34, 38] as number[] },
    { name: '초단', desc: '4월 + 5월 + 7월 띠', pts: '3점', cards: [14, 18, 26] as number[] },
  ],
}

const SPECIAL_RULES = {
  en: [
    {
      name: '뻑 Ppeok', color: 'text-blue-400',
      trigger: 'Your hand card matches 1 field card, and the pile card you flip is the 3rd of that month',
      effect: 'You take nothing: all 3 cards stay on the field. Three 뻑 in one round (3뻑) win at once (10 points)',
    },
    {
      name: '뻑 먹기 Taking a Ppeok', color: 'text-cyan-400',
      trigger: 'You play or flip the 4th card of a month while its other 3 lie on the field',
      effect: 'Capture all 4 cards + steal 1 junk; 2 junk if it was your own 뻑 (자뻑)',
    },
    {
      name: '촉 Chok', color: 'text-yellow-400',
      trigger: 'Your hand card had no match, and the pile card you flip matches it',
      effect: 'Take both + steal 1 junk card from your opponent',
    },
    {
      name: '따닥 Ttadak', color: 'text-orange-400',
      trigger: 'Your hand card matches 2 field cards, and the pile card is the 4th of that month',
      effect: 'Capture all 4 cards + steal 1 junk',
    },
    {
      name: '싹쓸이 Sweep', color: 'text-purple-400',
      trigger: 'After your move the field is empty',
      effect: 'Steal 1 junk',
    },
    {
      name: '2 matches', color: 'text-emerald-400',
      trigger: 'A card matches 2 field cards of its month',
      effect: 'With a hand card you choose which one to take; the flipped pile card takes the more valuable one',
    },
    {
      name: '폭탄 Poktan', color: 'text-red-400',
      trigger: 'You hold 3 hand cards of the same month and 1 is on the field — declare at the start of your turn',
      effect: 'Play all 3 at once: capture all 4 cards + steal 1 junk, then flip the pile as usual. You get 2 bonus draws (Skip) later for the extra cards you played. If you win the round, your score doubles',
    },
    {
      name: '흔들기 Shake', color: 'text-fuchsia-400',
      trigger: 'You hold 3 hand cards of the same month and none of that month is on the field',
      effect: 'Show the 3 cards to your opponent. No card is played and you keep your turn. If you win the round your score is doubled (×2, shaking twice ×4); if you lose, nothing happens. The only cost is that your opponent knows your cards, which this AI ignores, so here it is always worth it. If that month later lands on the field, the same 3 cards become a Poktan',
    },
    {
      name: '총통 Chongtong', color: 'text-amber-400',
      trigger: 'All 4 cards of one month are dealt into your hand',
      effect: 'Instant win: 10 points from every opponent',
    },
    {
      name: '3–4 Players', color: 'text-sky-400',
      trigger: 'You chose 2 or 3 opponents on the title screen',
      effect: 'Three play at once: 7 cards each, 6 on the field, 21 in the pile, and GO/STOP from 3 points (instead of 7). Steals (Chok, Ttadak, Sweep, Poktan) take 1 junk from every opponent. The winner collects from each loser separately, each with their own penalties; a loser who called GO pays every loser\'s share instead of paying double (고박). With 3 opponents one AI sits out each round, taking turns; you always play',
    },
  ],
  de: [
    {
      name: '뻑 Ppeok', color: 'text-blue-400',
      trigger: 'Deine Handkarte trifft 1 Tischkarte, und die aufgedeckte Stapelkarte ist die 3. dieses Monats',
      effect: 'Du nimmst nichts: alle 3 Karten bleiben liegen. Drei 뻑 in einer Runde (3뻑) gewinnen sofort (10 Punkte)',
    },
    {
      name: '뻑 먹기 Ppeok nehmen', color: 'text-cyan-400',
      trigger: 'Du spielst oder deckst die 4. Karte eines Monats auf, dessen 3 andere auf dem Tisch liegen',
      effect: 'Alle 4 Karten nehmen + 1 Pi stehlen; 2 Pi, wenn es dein eigener 뻑 war (자뻑)',
    },
    {
      name: '촉 Chok', color: 'text-yellow-400',
      trigger: 'Deine Handkarte hatte kein Match, und die aufgedeckte Stapelkarte passt zu ihr',
      effect: 'Beide nehmen + 1 Junk vom Gegner stehlen',
    },
    {
      name: '따닥 Ttadak', color: 'text-orange-400',
      trigger: 'Deine Handkarte trifft 2 Tischkarten, und die Stapelkarte ist die 4. dieses Monats',
      effect: 'Alle 4 Karten nehmen + 1 Junk stehlen',
    },
    {
      name: '싹쓸이 Abräumen', color: 'text-purple-400',
      trigger: 'Nach deinem Zug ist der Tisch leer',
      effect: '1 Pi stehlen',
    },
    {
      name: '2 Treffer', color: 'text-emerald-400',
      trigger: 'Eine Karte trifft 2 Tischkarten ihres Monats',
      effect: 'Mit der Handkarte wählst du, welche du nimmst; die aufgedeckte Stapelkarte nimmt die wertvollere',
    },
    {
      name: '폭탄 Poktan', color: 'text-red-400',
      trigger: '3 Handkarten gleichen Monats + 1 Tischkarte — am Zuganfang deklarieren',
      effect: 'Alle 3 auf einmal spielen: alle 4 Karten nehmen + 1 Pi stehlen, danach wie üblich vom Stapel ziehen. Für die extra gespielten Karten bekommst du später 2 Gratis-Züge (Überspringen). Gewinnst du die Runde, verdoppeln sich deine Punkte',
    },
    {
      name: '흔들기 Schütteln', color: 'text-fuchsia-400',
      trigger: '3 Handkarten gleichen Monats, keine Karte dieses Monats auf dem Tisch',
      effect: 'Zeige dem Gegner die 3 Karten. Es wird keine Karte gespielt und du bleibst am Zug. Gewinnst du die Runde, verdoppeln sich deine Punkte (×2, zweimal geschüttelt ×4); verlierst du, passiert nichts. Einziger Nachteil: der Gegner kennt deine Karten – diese KI nutzt das nicht, hier lohnt es sich also immer. Landet später eine Karte dieses Monats auf dem Tisch, werden dieselben 3 Karten zum Poktan',
    },
    {
      name: '총통 Chongtong', color: 'text-amber-400',
      trigger: 'Alle 4 Karten eines Monats werden dir ausgeteilt',
      effect: 'Sofortsieg: 10 Punkte von jedem Gegner',
    },
    {
      name: '3–4 Spieler', color: 'text-sky-400',
      trigger: 'Auf dem Startbildschirm 2 oder 3 Gegner gewählt',
      effect: 'Es spielen drei gleichzeitig: je 7 Karten, 6 auf dem Tisch, 21 im Stapel, GO/STOP schon ab 3 Punkten (statt 7). Beim Stehlen (Chok, Ttadak, Abräumen, Poktan) gibt jeder Gegner 1 Pi ab. Der Gewinner kassiert von jedem Verlierer einzeln, jeweils mit dessen eigenen Strafen; wer GO gesagt hat und verliert, zahlt statt doppelt für alle Verlierer (고박). Bei 3 Gegnern setzt pro Runde reihum eine KI aus; du spielst immer mit',
    },
  ],
  ko: [
    {
      name: '뻑', color: 'text-blue-400',
      trigger: '낸 패가 바닥 1장과 맞았는데 뒤집은 패가 같은 달 세 번째',
      effect: '아무것도 못 먹고 3장이 바닥에 남음. 한 판에 3뻑이면 즉시 승리 (10점)',
    },
    {
      name: '뻑 먹기', color: 'text-cyan-400',
      trigger: '바닥의 뻑 3장에 같은 달 네 번째 패를 내거나 뒤집음',
      effect: '4장 모두 획득 + 피 1장 빼앗기, 자뻑이면 피 2장',
    },
    {
      name: '쪽', color: 'text-yellow-400',
      trigger: '낸 패가 매칭이 없었는데 뒤집은 패가 그 패와 맞음',
      effect: '두 장 획득 + 상대에게서 피 1장을 가져옴',
    },
    {
      name: '따닥', color: 'text-orange-400',
      trigger: '낸 패가 바닥 2장과 맞고 뒤집은 패가 같은 달 네 번째',
      effect: '4장 모두 획득 + 피 1장 빼앗기',
    },
    {
      name: '싹쓸이', color: 'text-purple-400',
      trigger: '내 차례가 끝났을 때 바닥이 비어 있음',
      effect: '피 1장 빼앗기',
    },
    {
      name: '두 장 매칭', color: 'text-emerald-400',
      trigger: '같은 달 바닥 패 2장과 맞음',
      effect: '낸 패는 어느 것을 먹을지 고르고, 뒤집은 패는 더 좋은 패를 먹음',
    },
    {
      name: '폭탄', color: 'text-red-400',
      trigger: '손패 3장이 바닥 카드 1장과 같은 달 — 턴 시작 시 선언',
      effect: '3장을 한 번에 내서 4장 모두 획득 + 피 1장 빼앗기, 이후 평소처럼 더미에서 뒤집기. 추가로 낸 패 대신 나중에 2번 무료로 뒤집기(건너뛰기). 이번 판을 이기면 점수 2배',
    },
    {
      name: '흔들기', color: 'text-fuchsia-400',
      trigger: '같은 달 손패 3장, 바닥에는 그 달 패가 없음',
      effect: '상대에게 3장을 보여줍니다. 패를 내지 않고 계속 내 차례입니다. 이번 판을 이기면 점수 2배 (두 번 흔들면 4배), 지면 아무 일도 없습니다. 상대가 내 패를 안다는 것이 유일한 단점인데 이 AI는 이를 이용하지 않으므로 항상 이득입니다. 나중에 그 달 패가 바닥에 깔리면 같은 3장으로 폭탄을 할 수 있습니다',
    },
    {
      name: '총통', color: 'text-amber-400',
      trigger: '같은 달 4장이 모두 손패로 들어옴',
      effect: '즉시 승리: 상대마다 10점',
    },
    {
      name: '3~4인 게임', color: 'text-sky-400',
      trigger: '시작 화면에서 상대 2명 또는 3명 선택',
      effect: '세 명이 함께 칩니다: 각 7장, 바닥 6장, 더미 21장, 3점부터 고/스톱 (7점 대신). 피를 빼앗을 때 (쪽, 따닥, 싹쓸이, 폭탄) 상대 모두에게서 1장씩 가져옵니다. 이긴 사람은 진 사람 각각에게서 따로 받으며, 박도 각자 따로 계산합니다. 고를 부르고 진 사람은 두 배 대신 모든 패자의 몫을 혼자 냅니다 (고박). 상대가 3명이면 판마다 AI 한 명이 돌아가며 쉽니다 (광 팔기). 나는 항상 참여합니다',
    },
  ],
}

// ── Suit composition table ────────────────────────────────────────────────────

// Thumbnail width in the composition table — sized so all 6 columns fit a 360 px phone
const CELL_W = 24

const MONTH_NAMES_EN = ['January','February','March','April','May','June','July','August','September','October','November','December']
const MONTH_NAMES_DE = ['Januar','Februar','März','April','Mai','Juni','Juli','August','September','Oktober','November','Dezember']

// animal: null → card lives in djunk column; show ¹ in animal column
// Dec ribbon (id 47) counts toward 띠 but toward no 단 set — ² marker
const SUIT_DATA: Array<{
  m: number
  bright: number[]
  animal: number[] | null
  ribbon: number[]
  ribbonNote: boolean  // show ² in ribbon column even when no card is rendered (Dec)
  junk: number[]
  junkNote: number[]   // junk-column card IDs that carry the ² overlay marker
  djunk: number[]
}> = [
  { m:  1, bright: [1],  animal: [],   ribbon: [2],  ribbonNote: false, junk: [3, 4],   junkNote: [],   djunk: [] },
  { m:  2, bright: [],   animal: [5],  ribbon: [6],  ribbonNote: false, junk: [7, 8],   junkNote: [],   djunk: [] },
  { m:  3, bright: [9],  animal: [],   ribbon: [10], ribbonNote: false, junk: [11, 12], junkNote: [],   djunk: [] },
  { m:  4, bright: [],   animal: [13], ribbon: [14], ribbonNote: false, junk: [15, 16], junkNote: [],   djunk: [] },
  { m:  5, bright: [],   animal: [17], ribbon: [18], ribbonNote: false, junk: [19, 20], junkNote: [],   djunk: [] },
  { m:  6, bright: [],   animal: [21], ribbon: [22], ribbonNote: false, junk: [23, 24], junkNote: [],   djunk: [] },
  { m:  7, bright: [],   animal: [25], ribbon: [26], ribbonNote: false, junk: [27, 28], junkNote: [],   djunk: [] },
  { m:  8, bright: [29], animal: [30], ribbon: [],   ribbonNote: false, junk: [31, 32], junkNote: [],   djunk: [] },
  { m:  9, bright: [],   animal: null, ribbon: [34], ribbonNote: false, junk: [35, 36], junkNote: [],   djunk: [33] },
  { m: 10, bright: [],   animal: [37], ribbon: [38], ribbonNote: false, junk: [39, 40], junkNote: [],   djunk: [] },
  { m: 11, bright: [41], animal: [],   ribbon: [],   ribbonNote: false, junk: [42, 44], junkNote: [],   djunk: [43] },
  { m: 12, bright: [45], animal: [46], ribbon: [47], ribbonNote: true,  junk: [],       junkNote: [],   djunk: [48] },
]

const SUIT_TABLE_LABELS = {
  en: {
    title: 'Card Composition',
    month: 'Month',
    bright: '광|Bright',
    animal: '끗|Animal',
    ribbon: '띠|Ribbon',
    junk: '피|Junk',
    djunk: '쌍피|2× Junk',
    notes: [
      '¹ The September animal (국진) counts as an animal or as 쌍피 (double junk), whichever scores more.',
      '² The December ribbon counts toward 띠 (5+ ribbons) but belongs to no 단 set.',
    ],
  },
  de: {
    title: 'Kartenzusammensetzung',
    month: 'Monat',
    bright: '광|Licht',
    animal: '끗|Tier',
    ribbon: '띠|Band',
    junk: '피|Pi',
    djunk: '쌍피|2× Pi',
    notes: [
      '¹ Das September-Tier (국진) zählt als Tier oder als 쌍피 (Doppel-Pi), je nachdem, was mehr Punkte bringt.',
      '² Das Dezember-Band zählt für 띠 (ab 5 Bändern), gehört aber zu keinem 단-Set.',
    ],
  },
  ko: {
    title: '카드 구성',
    month: '달',
    bright: '광',
    animal: '끗',
    ribbon: '띠',
    junk: '피',
    djunk: '쌍피',
    notes: [
      '¹ 9월 국진은 끗 또는 쌍피 중 점수가 더 높은 쪽으로 계산됩니다.',
      '² 12월 띠는 띠 점수(5장 이상)에는 포함되지만 단에는 속하지 않습니다.',
    ],
  },
}

function SuitTable({ lang }: { lang: Lang }) {
  const L = SUIT_TABLE_LABELS[lang]
  return (
    <Section title={L.title}>
      <div className="overflow-x-auto rounded-xl border border-slate-800">
        <table className="w-full text-xs border-collapse table-fixed">
          <colgroup><col style={{ width: '22%' }} /><col /><col /><col /><col style={{ width: '22%' }} /><col /></colgroup>
          <thead>
            <tr className="bg-slate-800/80 text-center">
              <th className="text-left px-1.5 py-1.5 text-slate-400 font-semibold">{L.month}</th>
              <th className="px-0.5 py-1.5 text-yellow-400 font-semibold"><HeadLabel text={L.bright} /></th>
              <th className="px-0.5 py-1.5 text-green-400 font-semibold"><HeadLabel text={L.animal} /></th>
              <th className="px-0.5 py-1.5 text-orange-300 font-semibold"><HeadLabel text={L.ribbon} /></th>
              <th className="px-0.5 py-1.5 text-slate-400 font-semibold"><HeadLabel text={L.junk} /></th>
              <th className="px-0.5 py-1.5 text-slate-300 font-semibold"><HeadLabel text={L.djunk} /></th>
            </tr>
          </thead>
          <tbody>
            {SUIT_DATA.map((row, i) => {
              const m = MONTHS[row.m - 1]
              const calName = lang === 'ko' ? m.ko : lang === 'de' ? MONTH_NAMES_DE[row.m - 1] : MONTH_NAMES_EN[row.m - 1]
              const flowerName = lang === 'de' ? m.de : m.en
              return (
                <tr key={row.m} className={i % 2 === 0 ? 'bg-slate-900/50' : ''}>
                  <td className="px-1.5 py-1 text-slate-300">
                    <div className="tabular-nums leading-tight">{row.m}. {m.ko}</div>
                    <div className="text-slate-500 text-[10px] leading-tight truncate" title={calName}>{lang === 'ko' ? calName : flowerName}</div>
                  </td>
                  <td className="px-1 py-1">
                    <div className="flex justify-center gap-0.5">
                      {row.bright.map(id => <CardImg key={id} id={id} width={CELL_W} />)}
                    </div>
                  </td>
                  <td className="px-1 py-1 text-center">
                    {row.animal === null
                      ? <span className="text-slate-500 font-bold text-xl">¹</span>
                      : <div className="flex justify-center gap-0.5">
                          {row.animal.map(id => <CardImg key={id} id={id} width={CELL_W} />)}
                        </div>
                    }
                  </td>
                  <td className="px-1 py-1 text-center">
                    <div className="flex justify-center gap-0.5">
                      {row.ribbon.map(id => <CardImg key={id} id={id} width={CELL_W} />)}
                      {row.ribbonNote && <span className="text-slate-500 font-bold text-xl self-center">²</span>}
                    </div>
                  </td>
                  <td className="px-1 py-1">
                    <div className="flex justify-center gap-0.5">
                      {row.junk.map(id => (
                        <div key={id} className="relative">
                          <CardImg id={id} width={CELL_W} />
                          {row.junkNote.includes(id) && (
                            <span className="absolute -top-0.5 -right-0.5 text-slate-300 font-bold text-sm leading-none bg-slate-900 rounded-full px-px">²</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </td>
                  <td className="px-1 py-1">
                    <div className="flex justify-center gap-0.5">
                      {row.djunk.map(id => <CardImg key={id} id={id} width={CELL_W} />)}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-2 space-y-0.5">
        {L.notes.map(note => (
          <p key={note} className="text-slate-500 text-xs">{note}</p>
        ))}
      </div>
    </Section>
  )
}

// ── Sub-components ────────────────────────────────────────────────────────────

function CardImg({ id, width = 56 }: { id: number; width?: number }) {
  return (
    <img
      src={CARD_IMAGE_URL[id]}
      alt={`Card ${id}`}
      width={width}
      style={{ width, minWidth: width }}
      className="rounded-md shadow-md flex-shrink-0"
      draggable={false}
    />
  )
}

// "광|Bright" → Korean on top, translation underneath
function HeadLabel({ text }: { text: string }) {
  const [ko, tr] = text.split('|')
  return (
    <span className="flex flex-col items-center leading-tight">
      <span>{ko}</span>
      {tr && <span className="text-[9px] font-normal opacity-70 whitespace-nowrap">{tr}</span>}
    </span>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-white font-bold text-sm mb-2.5">{title}</h3>
      {children}
    </div>
  )
}

function Divider() {
  return <div className="border-b border-slate-800/60" />
}

// ── Tab content ───────────────────────────────────────────────────────────────

function HowToTab({ lang }: { lang: Lang }) {
  if (lang === 'de') return (
    <div className="flex flex-col gap-5 text-sm">
      <p className="text-slate-400 leading-relaxed">
        Go-Stop (고스톱) ist ein koreanisches Kartenspiel mit 48 <strong className="text-white">Hwatu</strong>-Karten — 12 Monate, je 4 Karten.
        In dieser 2-Spieler-Variante (Matgo / 맞고) erhält jeder Spieler <strong className="text-white">10 Karten</strong>,
        8 liegen auf dem <strong className="text-white">Tisch</strong> und 20 bilden den <strong className="text-white">Zugstapel</strong>.
      </p>

      <SuitTable lang={lang} />

      <Divider />

      <Section title="Ein Zug">
        <p className="text-slate-400 mb-2">1. Spiele eine Karte aus deiner Hand auf den Tisch:</p>
        <ul className="flex flex-col gap-1.5 mb-3 ml-2">
          {[
            ['1 Tischkarte gleichen Monats', '→ beide nehmen'],
            ['2 Tischkarten gleichen Monats', '→ eine auswählen, die andere bleibt'],
            ['3 Tischkarten gleichen Monats', '→ alle 4 nehmen + 1 Pi stehlen (뻑 먹기)'],
            ['Kein Match', '→ Karte bleibt auf dem Tisch'],
          ].map(([a, b]) => (
            <li key={a} className="flex gap-2 text-slate-300">
              <span className="text-slate-600 shrink-0">•</span>
              <span><strong className="text-white">{a}</strong> {b}</span>
            </li>
          ))}
        </ul>
        <p className="text-slate-400">2. Eine Karte wird automatisch vom Stapel gezogen und aufgelöst.</p>
      </Section>

      <Divider />

      <Section title="GO oder STOP">
        <p className="text-slate-400 mb-3">Ab <strong className="text-white">7 Punkten</strong> kannst du nach jedem eigenen Zug wählen:</p>
        <div className="flex gap-3 mb-4">
          <div className="flex-1 rounded-xl bg-emerald-950/50 border border-emerald-800/40 p-3">
            <p className="text-emerald-400 font-black text-xs mb-1">고 GO</p>
            <p className="text-slate-400 text-xs">Weiterspielen für mehr Punkte (riskant!)</p>
          </div>
          <div className="flex-1 rounded-xl bg-red-950/50 border border-red-800/40 p-3">
            <p className="text-red-400 font-black text-xs mb-1">스톱 STOP</p>
            <p className="text-slate-400 text-xs">Spiel beenden und Punkte kassieren</p>
          </div>
        </div>
        <p className="text-white/50 text-xs font-semibold uppercase tracking-widest mb-2">GO-Multiplikator</p>
        <div className="flex flex-col gap-1">
          {[
            ['1× GO', '+1 Bonuspunkt', false],
            ['2× GO', '+2 Bonuspunkte', false],
            ['3× GO', 'Punkte × 2', true],
            ['4× GO', 'Punkte × 4', true],
            ['5× GO', 'Punkte × 8', true],
          ].map(([label, effect, orange]) => (
            <div key={label as string} className="flex justify-between items-center py-1 border-b border-slate-800/50 last:border-0">
              <span className="text-slate-400 text-xs">{label}</span>
              <span className={`text-xs font-bold ${orange ? 'text-orange-400' : 'text-yellow-400'}`}>{effect}</span>
            </div>
          ))}
        </div>
        <p className="text-slate-500 text-xs mt-2">Wer STOP sagt, gewinnt die Runde, auch wenn ein anderer mehr Punkte hat. Nach einem GO darfst du erst wieder STOP sagen, wenn du neue Punkte gemacht hast. Sagt jemand GO und verliert, zahlt er doppelt (고박). Die KI sagt früh in der Runde auch GO, wenn alle anderen weit zurückliegen. Sind alle Karten gespielt, gewinnt der letzte Spieler, falls er STOP sagen dürfte, sonst ist es Nagari. Der Gewinner beginnt die nächste Runde.</p>
      </Section>
    </div>
  )

  if (lang === 'ko') return (
    <div className="flex flex-col gap-5 text-sm">
      <p className="text-slate-400 leading-relaxed">
        고스톱은 48장의 <strong className="text-white">화투</strong>로 하는 한국 카드 게임입니다 — 12달, 각 4장.
        이 2인용 버전(맞고)에서 각 플레이어는 <strong className="text-white">10장</strong>을 받고,
        8장은 <strong className="text-white">바닥</strong>에 깔고, 20장은 <strong className="text-white">뽑기 더미</strong>가 됩니다.
      </p>

      <SuitTable lang={lang} />

      <Divider />

      <Section title="나의 차례">
        <p className="text-slate-400 mb-2">1. 손패에서 카드 한 장을 바닥에 냅니다:</p>
        <ul className="flex flex-col gap-1.5 mb-3 ml-2">
          {[
            ['같은 달 바닥 카드 1장', '→ 두 장 모두 획득'],
            ['같은 달 바닥 카드 2장', '→ 한 장 선택, 나머지는 바닥에'],
            ['같은 달 바닥 카드 3장', '→ 4장 모두 획득 + 피 1장 빼앗기 (뻑 먹기)'],
            ['매칭 없음', '→ 카드가 바닥에 남음'],
          ].map(([a, b]) => (
            <li key={a} className="flex gap-2 text-slate-300">
              <span className="text-slate-600 shrink-0">•</span>
              <span><strong className="text-white">{a}</strong> {b}</span>
            </li>
          ))}
        </ul>
        <p className="text-slate-400">2. 그 다음 더미에서 카드를 자동으로 뽑아 처리합니다.</p>
      </Section>

      <Divider />

      <Section title="고 또는 스톱">
        <p className="text-slate-400 mb-3"><strong className="text-white">7점</strong> 이상이 되면 자신의 차례 후 선택할 수 있습니다:</p>
        <div className="flex gap-3 mb-4">
          <div className="flex-1 rounded-xl bg-emerald-950/50 border border-emerald-800/40 p-3">
            <p className="text-emerald-400 font-black text-xs mb-1">고 GO</p>
            <p className="text-slate-400 text-xs">계속해서 더 높은 점수를 노립니다 (위험!)</p>
          </div>
          <div className="flex-1 rounded-xl bg-red-950/50 border border-red-800/40 p-3">
            <p className="text-red-400 font-black text-xs mb-1">스톱 STOP</p>
            <p className="text-slate-400 text-xs">게임을 끝내고 점수를 획득합니다</p>
          </div>
        </div>
        <p className="text-white/50 text-xs font-semibold uppercase tracking-widest mb-2">고 배율</p>
        <div className="flex flex-col gap-1">
          {[
            ['1× 고', '+1 보너스 점수', false],
            ['2× 고', '+2 보너스 점수', false],
            ['3× 고', '점수 × 2', true],
            ['4× 고', '점수 × 4', true],
            ['5× 고', '점수 × 8', true],
          ].map(([label, effect, orange]) => (
            <div key={label as string} className="flex justify-between items-center py-1 border-b border-slate-800/50 last:border-0">
              <span className="text-slate-400 text-xs">{label}</span>
              <span className={`text-xs font-bold ${orange ? 'text-orange-400' : 'text-yellow-400'}`}>{effect}</span>
            </div>
          ))}
        </div>
        <p className="text-slate-500 text-xs mt-2">스톱을 외친 사람이 이깁니다 — 다른 사람의 점수가 더 높아도 마찬가지입니다. 고를 부른 뒤에는 점수가 더 나야 다시 스톱할 수 있습니다. 고를 부르고 지면 두 배(고박)를 냅니다. AI도 판 초반에 다른 사람들이 크게 뒤처져 있으면 고를 부릅니다. 패를 모두 내면 마지막으로 낸 사람이 스톱할 수 있는 경우 이기고, 아니면 나가리입니다. 이긴 사람이 다음 판을 먼저 시작합니다.</p>
      </Section>
    </div>
  )

  // EN (default)
  return (
    <div className="flex flex-col gap-5 text-sm">
      <p className="text-slate-400 leading-relaxed">
        Go-Stop (고스톱) is a Korean card game played with 48 <strong className="text-white">Hwatu</strong> cards — 12 months, 4 cards each.
        In this 2-player version (Matgo / 맞고), each player receives <strong className="text-white">10 cards</strong>,
        8 are placed on the <strong className="text-white">field</strong>, and 20 form the <strong className="text-white">draw pile</strong>.
      </p>

      <SuitTable lang={lang} />

      <Divider />

      <Section title="A Turn">
        <p className="text-slate-400 mb-2">1. Play a card from your hand onto the field:</p>
        <ul className="flex flex-col gap-1.5 mb-3 ml-2">
          {[
            ['1 field card of the same month', '→ capture both'],
            ['2 field cards of the same month', '→ choose one; the other stays'],
            ['3 field cards of the same month', '→ capture all 4 + steal 1 junk (뻑 먹기)'],
            ['No match', '→ your card stays on the field'],
          ].map(([a, b]) => (
            <li key={a} className="flex gap-2 text-slate-300">
              <span className="text-slate-600 shrink-0">•</span>
              <span><strong className="text-white">{a}</strong> {b}</span>
            </li>
          ))}
        </ul>
        <p className="text-slate-400">2. A card is drawn from the pile and resolved automatically.</p>
      </Section>

      <Divider />

      <Section title="GO or STOP">
        <p className="text-slate-400 mb-3">Once you reach <strong className="text-white">7 points</strong>, choose after each of your turns:</p>
        <div className="flex gap-3 mb-4">
          <div className="flex-1 rounded-xl bg-emerald-950/50 border border-emerald-800/40 p-3">
            <p className="text-emerald-400 font-black text-xs mb-1">고 GO</p>
            <p className="text-slate-400 text-xs">Keep playing for more points (risky!)</p>
          </div>
          <div className="flex-1 rounded-xl bg-red-950/50 border border-red-800/40 p-3">
            <p className="text-red-400 font-black text-xs mb-1">스톱 STOP</p>
            <p className="text-slate-400 text-xs">End the game and collect your score</p>
          </div>
        </div>
        <p className="text-white/50 text-xs font-semibold uppercase tracking-widest mb-2">GO Multiplier</p>
        <div className="flex flex-col gap-1">
          {[
            ['1× GO', '+1 bonus point', false],
            ['2× GO', '+2 bonus points', false],
            ['3× GO', 'score × 2', true],
            ['4× GO', 'score × 4', true],
            ['5× GO', 'score × 8', true],
          ].map(([label, effect, orange]) => (
            <div key={label as string} className="flex justify-between items-center py-1 border-b border-slate-800/50 last:border-0">
              <span className="text-slate-400 text-xs">{label}</span>
              <span className={`text-xs font-bold ${orange ? 'text-orange-400' : 'text-yellow-400'}`}>{effect}</span>
            </div>
          ))}
        </div>
        <p className="text-slate-500 text-xs mt-2">Whoever calls STOP wins the round, even if someone else has more points. After a GO you may only stop again once you have scored more. Call GO and lose, and you pay double (고박). The AI calls GO too, early in a round while everyone else is far behind. When all cards are played, the last player to move wins if they could call STOP; otherwise it is Nagari. The winner leads the next round.</p>
      </Section>
    </div>
  )
}

function ScoringTab({ lang }: { lang: Lang }) {
  const cardTypes = {
    en: [
      { name: 'Bright', ko: '광', desc: 'Highest value — 5 per deck' },
      { name: 'Animal', ko: '끗', desc: 'Bird and animal motifs' },
      { name: 'Ribbon', ko: '띠', desc: 'Coloured or inscribed ribbons' },
      { name: 'Junk', ko: '피', desc: 'Plain cards — quantity matters' },
    ],
    de: [
      { name: 'Licht', ko: '광', desc: 'Höchster Wert — 5 im Spiel' },
      { name: 'Tier', ko: '끗', desc: 'Vogel- und Tiermotive' },
      { name: 'Band', ko: '띠', desc: 'Farbige oder beschriftete Bänder' },
      { name: 'Junk', ko: '피', desc: 'Einfache Karten — Menge zählt' },
    ],
    ko: [
      { name: '광', ko: '광', desc: '가장 높은 가치 — 5장' },
      { name: '끗', ko: '끗', desc: '새 및 동물 그림' },
      { name: '띠', ko: '띠', desc: '색깔 또는 글자가 있는 리본' },
      { name: '피', ko: '피', desc: '일반 카드 — 수량이 중요' },
    ],
  }

  const sectionTitles = {
    en: { types: 'Card Types', gwang: '광 Gwang — Bright Combinations', godori: '고도리 Godori — Five Birds', ribbons: '단 Dan — Ribbon Sets', ribbonExtra: 'Extra Ribbons — 띠 Tti', animals: '끗 Kkeus — Animals', junk: '피 Pi — Junk Cards' },
    de: { types: 'Kartentypen', gwang: '광 Gwang — Licht-Kombinationen', godori: '고도리 Godori — Fünf Vögel', ribbons: '단 Dan — Bänder-Sets', ribbonExtra: 'Extra Bänder — 띠 Tti', animals: '끗 Kkeus — Tiere', junk: '피 Pi — Junk-Karten' },
    ko: { types: '카드 종류', gwang: '광 — 광 조합', godori: '고도리 — 다섯 새', ribbons: '단 — 띠 세트', ribbonExtra: '추가 띠', animals: '끗 — 끗 조합', junk: '피 — 피 조합' },
  }

  const notes = {
    en: {
      godori: '+5 points — capture the Animal cards from February, April, and August.',
      ribbonExtra: '5 or more ribbons total: +1 point per ribbon above 4.',
      animals: '5 or more Animal cards: +1 point per animal above 4.',
      animalsNote: 'The September Animal (sake cup, 국진) counts as an Animal or as double junk (피×2), whichever scores more. 멍따: 7 or more Animals double your score.',
      junk: '10 or more junk points: +1 point per junk above 9.',
      junkNote: 'Regular junk = 1 pi · Double-junk cards (Nov & Dec) = 2 pi · the September Animal = 2 pi when that scores more'
    },
    de: {
      godori: '+5 Punkte — fange die Tier-Karten von Februar, April und August.',
      ribbonExtra: '5 oder mehr Bänder gesamt: +1 Punkt pro Band über 4.',
      animals: '5 oder mehr Tier-Karten: +1 Punkt pro Tier über 4.',
      animalsNote: 'Das September-Tier (Sake-Schale, 국진) zählt als Tier oder als Doppel-Pi (피×2), je nachdem, was mehr Punkte bringt. 멍따: ab 7 Tieren verdoppeln sich deine Punkte.',
      junk: '10 oder mehr Junk-Punkte: +1 Punkt pro Junk über 9.',
      junkNote: 'Normaler Junk = 1 pi · Doppel-Junk (Nov & Dez) = 2 pi · September-Tier = 2 pi, wenn das mehr Punkte bringt'
    },
    ko: {
      godori: '+5점 — 2월, 4월, 8월의 끗 카드를 획득하세요.',
      ribbonExtra: '띠 5장 이상: 4장 초과 1장당 +1점.',
      animals: '끗 5장 이상: 4장 초과 1장당 +1점.',
      animalsNote: '9월 국진은 끗 또는 쌍피 중 점수가 더 높은 쪽으로 계산됩니다. 멍따: 끗 7장 이상이면 점수 2배.',
      junk: '피 10점 이상: 9점 초과 1점당 +1점.',
      junkNote: '일반 피 = 1pi · 쌍피(11월·12월) = 2pi · 9월 국진 = 점수가 더 높으면 2pi'
    },
  }

  const t = sectionTitles[lang]
  const n = notes[lang]
  const types = cardTypes[lang]
  const brightRows = BRIGHT_ROWS[lang]
  const ribbonSets = RIBBON_SETS[lang]

  return (
    <div className="flex flex-col gap-5">
      {/* Card types */}
      <Section title={t.types}>
        <div className="rounded-xl overflow-hidden border border-slate-800">
          {types.map((row, i) => (
            <div key={row.ko} className={`flex items-center gap-3 px-3 py-2 text-xs ${i % 2 === 0 ? 'bg-slate-900/60' : ''}`}>
              <span className="text-white font-bold w-8 shrink-0">{row.ko}</span>
              <span className="text-slate-300 font-semibold w-16 shrink-0">{row.name}</span>
              <span className="text-slate-500">{row.desc}</span>
            </div>
          ))}
        </div>
      </Section>

      <Divider />

      {/* Gwang */}
      <Section title={t.gwang}>
        <div className="flex flex-col gap-4">
          {brightRows.map(row => (
            <div key={row.name}>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-white font-semibold text-xs">{row.name} — {row.desc}</span>
                <span className="text-yellow-400 font-black text-xs">{row.pts}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {row.cards.map(id => <CardImg key={id} id={id} />)}
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Divider />

      {/* Godori */}
      <Section title={t.godori}>
        <p className="text-slate-400 text-xs mb-2">{n.godori}</p>
        <div className="flex gap-1.5">
          {[5, 13, 30].map(id => <CardImg key={id} id={id} />)}
        </div>
      </Section>

      <Divider />

      {/* Ribbon sets */}
      <Section title={t.ribbons}>
        <div className="flex flex-col gap-4">
          {ribbonSets.map(set => (
            <div key={set.name}>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-white font-semibold text-xs">{set.name} — {set.desc}</span>
                <span className="text-yellow-400 font-black text-xs">{set.pts}</span>
              </div>
              <div className="flex gap-1.5">
                {set.cards.map(id => <CardImg key={id} id={id} />)}
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section title={t.ribbonExtra}>
        <p className="text-slate-400 text-xs">{n.ribbonExtra}</p>
      </Section>

      <Divider />

      {/* Animals */}
      <Section title={t.animals}>
        <p className="text-slate-400 text-xs mb-2">{n.animals}</p>
        <div className="flex flex-wrap gap-1.5 mb-2">
          {[5, 13, 21, 25, 37].map(id => <CardImg key={id} id={id} />)}
        </div>
        <p className="text-slate-500 text-xs">{n.animalsNote}</p>
      </Section>

      <Divider />

      {/* Junk */}
      <Section title={t.junk}>
        <p className="text-slate-400 text-xs mb-2">{n.junk}</p>
        <div className="flex flex-wrap gap-1.5 mb-2">
          {[3, 4, 7, 8, 11, 12, 44, 48].map(id => <CardImg key={id} id={id} />)}
        </div>
        <p className="text-slate-500 text-xs">{n.junkNote}</p>
      </Section>
    </div>
  )
}

function SpecialTab({ lang }: { lang: Lang }) {
  const intros = {
    en: 'These rules trigger automatically during play and can swing the game dramatically.',
    de: 'Diese Regeln lösen sich automatisch aus und können das Spiel entscheidend beeinflussen.',
    ko: '이 규칙들은 게임 중 자동으로 발동되며 게임 흐름을 크게 바꿀 수 있습니다.',
  }
  const labels = {
    en: ['Trigger', 'Effect'],
    de: ['Auslöser', 'Effekt'],
    ko: ['발동 조건', '효과'],
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-slate-400 text-sm">{intros[lang]}</p>
      {SPECIAL_RULES[lang].map(rule => (
        <div key={rule.name} className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          <p className={`font-black text-base mb-3 ${rule.color}`}>{rule.name}</p>
          <div className="flex flex-col gap-2">
            <div className="flex gap-2 text-xs">
              <span className="text-slate-500 shrink-0 w-20">{labels[lang][0]}</span>
              <span className="text-slate-300">{rule.trigger}</span>
            </div>
            <div className="flex gap-2 text-xs">
              <span className="text-slate-500 shrink-0 w-20">{labels[lang][1]}</span>
              <span className="text-slate-300">{rule.effect}</span>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

// ── Main modal ────────────────────────────────────────────────────────────────

export default function HelpModal({ onClose }: HelpModalProps) {
  const { i18n } = useTranslation()
  const [tab, setTab] = useState<Tab>('howto')

  const lang: Lang = (i18n.language in TABS ? i18n.language : 'en') as Lang
  const [tabHowTo, tabScoring, tabSpecial] = TABS[lang]

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.82)', backdropFilter: 'blur(6px)' }}
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl max-h-[90vh] flex flex-col rounded-3xl border border-slate-700/60 bg-slate-950 shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-slate-800 shrink-0">
          <h2 className="text-white font-bold text-lg">{TITLES[lang]}</h2>
          <button
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white/60 hover:text-white transition-all"
          >
            ✕
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 px-5 pt-3 shrink-0">
          {([['howto', tabHowTo], ['scoring', tabScoring], ['special', tabSpecial]] as const).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                tab === id ? 'bg-white/15 text-white' : 'text-white/40 hover:text-white/70 hover:bg-white/5'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="overflow-y-auto flex-1 px-5 py-4">
          {tab === 'howto' && <HowToTab lang={lang} />}
          {tab === 'scoring' && <ScoringTab lang={lang} />}
          {tab === 'special' && <SpecialTab lang={lang} />}
        </div>
      </div>
    </div>
  )
}
