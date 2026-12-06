<div align="center">

<img src="public/assets/cards/Hwatu_January_Hikari.svg" width="52" title="January – Crane"><img src="public/assets/cards/Hwatu_March_Hikari.svg" width="52" title="March – Curtain"><img src="public/assets/cards/Hwatu_August_Hikari.svg" width="52" title="August – Full Moon"><img src="public/assets/cards/Hwatu_November_Hikari.svg" width="52" title="November – Phoenix"><img src="public/assets/cards/Hwatu_December_Hikari.svg" width="52" title="December – Rain Man">

# 고스톱 Trainer

Browser-based **Go-Stop (고스톱)** trainer against 1, 2 or 3 rule-based AI opponents,  
animated scoring breakdowns, and full 🇩🇪 / 🇺🇸 / 🇰🇷 support.  
No backend. Runs entirely in the browser — installable as a PWA.

[![Play Live](https://img.shields.io/badge/▶_Play_Live-tscz.github.io%2Fgostop-4f46e5?style=for-the-badge)](https://tscz.github.io/gostop)
[![Tests](https://img.shields.io/github/actions/workflow/status/tscz/gostop/build.yml?branch=main&label=tests&style=for-the-badge)](https://github.com/tscz/gostop/actions/workflows/build.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=for-the-badge)](LICENSE)

</div>

---

## Features

- **Full game rules** — matching, go/stop decisions, all standard yaku
- **1–3 AI opponents** — classic 2-player 맞고, or 3 at the table (GO/STOP from 3 points); with 3 opponents one AI sits out each round in turn
- **Coach** — every move you make is rated against the best option ("👍 Good move" / "💡 Better: …"); a GO/STOP advisor with the risks; threat hints when an opponent is one card from a combo; a card counter per month; switchable in the menu
- **Practice puzzles** — 11 short positions for 쪽, 따닥, 뻑, 뻑 먹기, 싹쓸이, 폭탄, 흔들기, blocking, choosing and GO/STOP, with hints and progress per device
- **Round review & learning stats** — key moments after every round; wins, move ratings, hints followed and your most frequent mistakes across sessions
- **Animated score panel** — highlights 광박, 고박, 피박 and combo breakdowns
- **Session scoreboard** — tracks wins across multiple rounds
- **Special rules** — 뻑 / 뻑 먹기 / 자뻑 / 3뻑, 쪽, 따닥, 싹쓸이, 폭탄 (×2), 흔들기 (×2), 총통, 멍따, nagari, post-poktan skip
- **Loser penalties** — 광박 ×2, 고박 ×2, 피박 ×2 (3 at the table: the GO caller pays for every loser)
- **Standard GO/STOP flow** — whoever calls STOP wins, the AI calls GO and shakes too, GO ×2 / ×4 / ×8 from the 3rd GO, the winner leads the next round
- **Multilingual** — full EN / DE / KO translations, switchable in-app
- **PWA** — installable on Android; works offline after first visit

---

## Getting started

```bash
npm install
npm run dev
```

Open [http://localhost:5173/gostop/](http://localhost:5173/gostop/).  
Press **?** in the top-right corner for the in-app rules reference.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the Vite dev server |
| `npm run build` | Type-check + production build |
| `npm run preview` | Preview production build locally |
| `npm test` | Run unit tests (Vitest), incl. ~2,400 simulated rounds checked move by move |
| `npm run coverage` | Unit tests with a coverage report for the game logic (`src/core`) |
| `SIM_ROUNDS=5000 npx vitest run src/core/simulation.test.ts` | Long simulation run (default 300 rounds per strategy), e.g. before a release |
| `node scripts/gen-icons.cjs` | Regenerate PWA icons from the hwatu SVG |

---

## Project structure

```
src/
├── core/           # Pure TypeScript game logic (no React)
├── store/          # Zustand global state
├── components/     # React UI components
├── i18n/           # Translations — de.json  en.json  ko.json
├── App.tsx
└── main.tsx
scripts/
└── gen-icons.cjs   # Renders PWA icons via headless Firefox + Playwright
public/
└── assets/cards/   # 48 hwatu SVGs (CC BY-SA 4.0, Marcus Richert)
```

---

## Deployment

Every push runs CI via `build.yml`.  
Publishing a **GitHub Release** triggers `deploy-release.yml`, which builds and deploys to the `gh-pages` branch automatically.

---

<div align="center">

Hwatu card artwork by **Marcus Richert**, based on Louie Mantia Jr.'s Hanafuda graphics.  
Licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).  
Source: [Wikimedia Commons – Category:SVG Hwatu](https://commons.wikimedia.org/wiki/Category:SVG_Hwatu)

</div>
