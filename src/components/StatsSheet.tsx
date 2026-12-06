import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { loadStats, saveStats, emptyStats, mistakes } from '../core/stats'
import Sheet from './Sheet'

// Learning stats across sessions, stored per device (#23)
export default function StatsSheet({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const [stats, setStats] = useState(loadStats)
  const [confirm, setConfirm] = useState(false)
  const rated = stats.moves.good + stats.moves.ok + stats.moves.better
  const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : '–')
  const tips = mistakes(stats, t)

  const reset = () => { const e = emptyStats(); saveStats(e); setStats(e); setConfirm(false) }

  return (
    <Sheet title={`📊 ${t('stats')}`} onClose={onClose}>
      {stats.rounds === 0 ? (
        <p className="text-white/50 text-sm">{t('statsEmpty')}</p>
      ) : (
        <div className="flex flex-col gap-4 text-sm">
          <div className="grid grid-cols-4 gap-2 text-center">
            {([['statsRounds', stats.rounds, 'text-white'], ['statsWins', stats.wins, 'text-emerald-300'], ['statsLosses', stats.losses, 'text-red-300'], ['statsNagari', stats.nagari, 'text-purple-300']] as const).map(([k, v, c]) => (
              <div key={k} className="rounded-xl bg-white/5 py-2">
                <p className={`text-xl font-black tabular-nums ${c}`}>{v}</p>
                <p className="text-[10px] text-white/50">{t(k)}</p>
              </div>
            ))}
          </div>
          <div className="flex justify-between border-b border-white/8 pb-2">
            <span className="text-white/70">{t('statsAvg')}</span>
            <span className="font-bold tabular-nums">{stats.wins ? (stats.pointsWon / stats.wins).toFixed(1) : '–'}</span>
          </div>
          <div className="border-b border-white/8 pb-2">
            <p className="text-white/70 mb-1.5">{t('statsMoves')}</p>
            <div className="flex h-2 rounded-full overflow-hidden bg-white/5">
              <div className="bg-emerald-400" style={{ width: pct(stats.moves.good, rated) }} />
              <div className="bg-blue-400" style={{ width: pct(stats.moves.ok, rated) }} />
              <div className="bg-amber-400" style={{ width: pct(stats.moves.better, rated) }} />
            </div>
            <div className="flex gap-3 text-[11px] text-white/60 mt-1">
              <span>👍 {t('statsGood')} {pct(stats.moves.good, rated)}</span>
              <span>👌 {t('statsOk')} {pct(stats.moves.ok, rated)}</span>
              <span>💡 {t('statsBetter')} {pct(stats.moves.better, rated)}</span>
            </div>
          </div>
          <div className="flex justify-between border-b border-white/8 pb-2">
            <span className="text-white/70">{t('statsHints')}</span>
            <span className="font-bold tabular-nums">{stats.hints.followed}/{stats.hints.used}</span>
          </div>
          <div>
            <p className="text-white/70 mb-1.5">{t('statsMistakes')}</p>
            {tips.length ? (
              <ul className="flex flex-col gap-1">
                {tips.map(m => <li key={m} className="text-amber-100/90 text-xs leading-snug">• {m}</li>)}
              </ul>
            ) : (
              <p className="text-emerald-200/80 text-xs">{t('statsNoMistakes')}</p>
            )}
          </div>
        </div>
      )}
      <div className="mt-5 pt-3 border-t border-white/8">
        {confirm ? (
          <div className="flex items-center gap-2">
            <span className="flex-1 text-xs text-white/80">{t('statsResetConfirm')}</span>
            <button onClick={reset} className="bg-red-600 hover:bg-red-500 text-white text-xs font-bold px-3 py-1.5 rounded-lg">{t('statsReset')}</button>
            <button onClick={() => setConfirm(false)} className="bg-white/10 text-white text-xs font-bold px-3 py-1.5 rounded-lg">{t('cancel')}</button>
          </div>
        ) : (
          <button onClick={() => setConfirm(true)} disabled={stats.rounds === 0} className="text-xs text-white/50 hover:text-white/80 disabled:opacity-30">
            {t('statsReset')}
          </button>
        )}
      </div>
    </Sheet>
  )
}
