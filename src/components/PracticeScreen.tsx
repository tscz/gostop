import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { useTranslation } from 'react-i18next'
import { PUZZLES, puzzleState, playPuzzle, loadSolved, saveSolved } from '../core/puzzles'
import type { Puzzle, PuzzleAction, PuzzleResult } from '../core/puzzles'
import type { Card } from '../core/cards'
import { HUMAN } from '../core/gameState'
import { buzz, blip } from '../lib/feedback'
import CardSVG from './CardSVG'

// Practice mode (#22): short puzzles, each teaching one rule or tactic.
// Progress is kept per device.
export default function PracticeScreen({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation()
  const [solved, setSolved] = useState(loadSolved)
  const [current, setCurrent] = useState<number | null>(null)

  const markSolved = (id: string) => {
    const next = new Set(solved).add(id)
    setSolved(next)
    saveSolved(next)
  }

  return (
    <div
      className="min-h-screen text-white flex flex-col select-none"
      style={{
        background: 'radial-gradient(ellipse 120% 80% at 50% 0%, #0c1a2e 0%, #060810 60%, #000 100%)',
        paddingTop: 'max(8px, env(safe-area-inset-top, 0px))',
        paddingBottom: 'max(16px, env(safe-area-inset-bottom, 0px))',
      }}
    >
      <header className="flex items-center gap-2 px-3 py-2 border-b border-white/6">
        <button
          onClick={current === null ? onBack : () => setCurrent(null)}
          className="px-3 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white/80 text-sm"
        >
          ← {t('back')}
        </button>
        <h1 className="flex-1 text-base font-black truncate">🧩 {t('practiceTitle')}</h1>
        <span className="text-white/50 text-xs tabular-nums">
          {t('practiceSolved').replace('{{n}}', String(PUZZLES.filter(p => solved.has(p.id)).length)).replace('{{total}}', String(PUZZLES.length))}
        </span>
      </header>

      {current === null ? (
        <div className="p-3 grid grid-cols-1 sm:grid-cols-2 gap-2 max-w-2xl w-full mx-auto">
          {PUZZLES.map((p, i) => (
            <button
              key={p.id}
              onClick={() => setCurrent(i)}
              className="text-left rounded-2xl border border-white/8 bg-white/4 hover:bg-white/8 px-3 py-2.5 flex items-center gap-3"
            >
              <span className="text-[11px] font-bold rounded-full bg-white/10 px-2 py-0.5 flex-shrink-0">{p.topic}</span>
              <span className="flex-1 text-sm text-white/90">{t(`pz_${p.id}_title`)}</span>
              <span className={solved.has(p.id) ? 'text-emerald-400' : 'text-white/20'}>{solved.has(p.id) ? '✓' : '○'}</span>
            </button>
          ))}
        </div>
      ) : (
        <PuzzleView
          key={PUZZLES[current].id}
          puzzle={PUZZLES[current]}
          onSolved={() => markSolved(PUZZLES[current].id)}
          onNext={current + 1 < PUZZLES.length ? () => setCurrent(current + 1) : null}
        />
      )}
    </div>
  )
}

function PuzzleView({ puzzle, onSolved, onNext }: { puzzle: Puzzle; onSolved: () => void; onNext: (() => void) | null }) {
  const { t } = useTranslation()
  const state = useMemo(() => puzzleState(puzzle), [puzzle])
  const [result, setResult] = useState<PuzzleResult | null>(null)
  const [choosing, setChoosing] = useState<Card | null>(null)
  const me = state.players[HUMAN]
  const opp = state.players[1]
  const done = result !== null

  const act = (a: PuzzleAction) => {
    const r = playPuzzle(puzzle, a, t)
    setResult(r)
    setChoosing(null)
    if (r.solved) { onSolved(); buzz([20, 60, 20]); blip('chord') } else buzz(40)
  }

  const tapHand = (c: Card) => {
    if (done) return
    const matches = state.field.filter(f => f.month === c.month)
    if (matches.length === 2) setChoosing(c)
    else act({ kind: 'play', card: c.id })
  }

  const pileTop = state.drawPile[0]

  return (
    <div className="p-3 max-w-2xl w-full mx-auto flex flex-col gap-3">
      <div>
        <p className="text-white/40 text-[10px] uppercase tracking-widest">{puzzle.topic}</p>
        <h2 className="text-xl font-black">{t(`pz_${puzzle.id}_title`)}</h2>
        <p className="text-white/80 text-sm mt-1"><span className="text-yellow-300/90 font-bold">{t('puzzleGoal')}:</span> {t(`pz_${puzzle.id}_goal`)}</p>
      </div>

      {/* Opponent */}
      <div className="rounded-2xl border border-white/6 bg-white/3 px-3 py-2">
        <div className="flex justify-between text-xs mb-1">
          <span className="text-red-300/90 font-bold">🤖 {t('theirCaptured')}</span>
          <span className="text-red-300 font-black tabular-nums">{opp.score} {t('pts')}</span>
        </div>
        <div className="flex flex-wrap gap-1 min-h-[2rem]">
          {opp.captured.length ? opp.captured.map(c => <CardSVG key={c.id} card={c} size={26} />) : <span className="text-white/25 text-xs">–</span>}
        </div>
      </div>

      {/* Field + pile */}
      <div className="rounded-2xl border border-emerald-900/40 bg-emerald-950/15 px-3 py-2">
        <p className="text-emerald-500/80 text-sm font-semibold mb-1.5">🍀 {t('field')}</p>
        <div className="flex items-center gap-2">
          <div className="flex flex-wrap gap-2 flex-1">
            {state.field.map(c => {
              const choosable = choosing !== null && c.month === choosing.month
              const inPpeok = puzzle.ppeokBy?.[c.month] !== undefined
              return (
                <div key={c.id} className="relative">
                  <CardSVG
                    card={c}
                    size={50}
                    highlighted={choosable}
                    onClick={choosable ? () => act({ kind: 'play', card: choosing!.id, match: c.id }) : null}
                  />
                  {inPpeok && <span className="absolute -top-1.5 -left-1 text-[10px] bg-blue-500 text-white rounded-full px-1 font-bold">뻑</span>}
                </div>
              )
            })}
          </div>
          {pileTop && (
            <div className="flex flex-col items-center gap-0.5 flex-shrink-0">
              {puzzle.showPile ? <CardSVG card={pileTop} size={44} /> : <CardSVG card={{ id: 'pile', month: 0 }} faceDown size={44} />}
              <span className="text-[9px] text-white/50">{t('pileTop')}</span>
            </div>
          )}
        </div>
        {choosing && <p className="text-yellow-300 text-xs font-bold mt-2">{t('chooseMatch')}</p>}
      </div>

      {/* You */}
      <div className="rounded-2xl border border-white/6 bg-white/3 px-3 py-2">
        <div className="flex justify-between text-xs mb-1">
          <span className="text-blue-300/90 font-bold">👤 {t('yourHand')}</span>
          <span className="text-blue-300 font-black tabular-nums">{me.score} {t('pts')}</span>
        </div>
        {me.captured.length > 0 && (
          <div className="flex flex-wrap gap-1 mb-2 opacity-80">
            {me.captured.map(c => <CardSVG key={c.id} card={c} size={22} />)}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {me.hand.map(c => (
            <motion.div key={c.id} whileTap={!done && !puzzle.goStop ? { scale: 0.95 } : undefined}>
              <CardSVG
                card={c}
                size={56}
                selected={choosing?.id === c.id}
                onClick={!done && !puzzle.goStop ? () => tapHand(c) : null}
              />
            </motion.div>
          ))}
        </div>
        {!done && (
          <div className="flex flex-wrap gap-2 mt-3">
            {state.pendingPoktan && (
              <button onClick={() => act({ kind: 'poktan' })} className="bg-orange-600 hover:bg-orange-500 text-white font-black px-4 py-2 rounded-xl text-sm">💣 {t('poktanTitle')}</button>
            )}
            {state.pendingShake.length > 0 && (
              <button onClick={() => act({ kind: 'shake' })} className="bg-purple-600 hover:bg-purple-500 text-white font-black px-4 py-2 rounded-xl text-sm">👋 {t('shakeTitle')}</button>
            )}
            {puzzle.goStop && (
              <>
                <button onClick={() => act({ kind: 'go' })} className="bg-emerald-600 hover:bg-emerald-500 text-white font-black px-5 py-2.5 rounded-xl">{t('go')}</button>
                <button onClick={() => act({ kind: 'stop' })} className="bg-red-600 hover:bg-red-500 text-white font-black px-5 py-2.5 rounded-xl">{t('stop')}</button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Result */}
      {result && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          role="status"
          data-testid="puzzle-result"
          className={`rounded-2xl border-2 p-3 ${result.solved ? 'border-emerald-500/60 bg-emerald-950/50' : 'border-red-500/50 bg-red-950/40'}`}
        >
          <p className="font-black text-lg">{result.solved ? `✅ ${t('puzzleSolved')}` : `❌ ${t('puzzleWrong')}`}</p>
          <p className="text-sm text-white/85 mt-1">{t(`pz_${puzzle.id}_${result.solved ? 'why' : 'hint'}`)}</p>
          {result.lines.length > 0 && (
            <div className="mt-2 pt-2 border-t border-white/10">
              <p className="text-white/40 text-[10px] uppercase tracking-widest mb-0.5">{t('whatHappened')}</p>
              {result.lines.map((l, i) => <p key={i} className="text-xs text-white/70 leading-snug">{l}</p>)}
            </div>
          )}
          <div className="flex gap-2 mt-3">
            {!result.solved && (
              <button onClick={() => setResult(null)} className="bg-white/15 hover:bg-white/25 font-bold px-4 py-2 rounded-xl text-sm">↺ {t('retry')}</button>
            )}
            {result.solved && onNext && (
              <button onClick={onNext} className="bg-yellow-500 hover:bg-yellow-400 text-black font-black px-4 py-2 rounded-xl text-sm">{t('nextPuzzle')} →</button>
            )}
          </div>
        </motion.div>
      )}
    </div>
  )
}
