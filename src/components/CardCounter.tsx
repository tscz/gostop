import { useTranslation } from 'react-i18next'
import { MONTHS } from '../core/cards'
import { cardCounter } from '../core/coach'
import type { GameState } from '../core/gameState'
import { participantStyle } from '../lib/participants'
import CardSVG from './CardSVG'
import Sheet from './Sheet'

// Every month's four cards and where they are: your hand, the field, someone's
// captures — or not seen yet (another hand or the pile). (#21)
export default function CardCounter({ state, onClose }: { state: GameState; onClose: () => void }) {
  const { t } = useTranslation()
  const rows = cardCounter(state)
  return (
    <Sheet title={`🧮 ${t('counter')}`} onClose={onClose}>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-white/60 mb-3">
        <span><span className="inline-block w-2.5 h-2.5 rounded-sm bg-blue-400 mr-1" />{t('counterHand')}</span>
        <span><span className="inline-block w-2.5 h-2.5 rounded-sm bg-emerald-400 mr-1" />{t('counterField')}</span>
        <span>👤🤖🦊🐯 {t('counterTaken')}</span>
        <span><span className="inline-block w-2.5 h-2.5 rounded-sm bg-white/20 mr-1" />{t('counterNotSeen')}</span>
      </div>
      <div className="flex flex-col gap-1.5">
        {rows.map(r => (
          <div key={r.month} className="flex items-center gap-2" data-month={r.month}>
            <span className="w-14 text-xs text-white/70 flex-shrink-0">{MONTHS[r.month - 1].flower} {MONTHS[r.month - 1].ko}</span>
            <div className="flex gap-1.5 flex-1">
              {r.cards.map(c => (
                <div key={c.card.id} className="relative" data-where={c.where}>
                  <div
                    className={`rounded-md ${c.where === 'hand' ? 'ring-2 ring-blue-400' : c.where === 'field' ? 'ring-2 ring-emerald-400' : ''}`}
                    style={{ opacity: c.where === 'unseen' ? 1 : c.where === 'captured' ? 0.35 : 1 }}
                  >
                    <CardSVG card={c.card} size={30} />
                  </div>
                  {c.where === 'captured' && c.by !== undefined && (
                    <span className="absolute -top-1.5 -right-1.5 text-[11px] leading-none">{participantStyle(state.players[c.by].id).emoji}</span>
                  )}
                </div>
              ))}
            </div>
            <span className={`text-[11px] tabular-nums w-20 text-right flex-shrink-0 ${r.unseen ? 'text-amber-200/80' : 'text-white/30'}`}>
              {t('counterUnseen').replace('{{n}}', String(r.unseen))}
            </span>
          </div>
        ))}
      </div>
    </Sheet>
  )
}
