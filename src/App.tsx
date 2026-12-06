import { useState } from 'react'
import './i18n'
import { CARD_IMAGE_URL } from './core/cards'
import GameBoard from './components/GameBoard'
import TitleScreen from './components/TitleScreen'
import PracticeScreen from './components/PracticeScreen'
import { useGameStore } from './store/gameStore'

const preloadStyle: React.CSSProperties = {
  position: 'absolute',
  width: 0,
  height: 0,
  overflow: 'hidden',
  pointerEvents: 'none',
}

export default function App() {
  // The board (and with it the AI's first move) only mounts after "Play"
  const [screen, setScreen] = useState<'title' | 'game' | 'practice'>('title')

  return (
    <>
      {/* Preload all card SVGs so they're cached before they appear in game */}
      <div style={preloadStyle} aria-hidden="true">
        {Object.values(CARD_IMAGE_URL).map(url => (
          <img key={url} src={url} alt="" />
        ))}
      </div>
      {screen === 'game' ? <GameBoard />
        : screen === 'practice' ? <PracticeScreen onBack={() => setScreen('title')} />
        : <TitleScreen onPlay={n => { useGameStore.getState().endSession(n + 1); setScreen('game') }} onPractice={() => setScreen('practice')} />}
    </>
  )
}
