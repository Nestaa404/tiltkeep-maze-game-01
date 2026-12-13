# TILTKEEP — The Rotating Vault

[![make.fun](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/c/best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/Nestaa404/tiltkeep-maze-game-01/rank.svg)](https://make.fun/c/best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/Nestaa404/tiltkeep-maze-game-01/reward.svg)](https://make.fun/c/best-maze-game-20261212-1200)

A maze game where the maze itself turns. Press **Q / E** and the whole vault
rotates 90° — gravity then slides you across the board until a wall stops
you. Collect **3 ★ Star Shards** in each vault to unlock the **EXIT** portal,
dodge sentry drones, spikes and lava pits (a touch sends you back to START,
+10 seconds, shards kept), and spend route-changing tools — **Magnet Boots**,
**Shield**, **Time Freeze** — across **8 named vaults** that grow from 13×9
to 29×19, then endless deeper vaults. The map fills in as you explore; every
run is timed, step-counted, scored and star-rated against par.

Built for the [make.fun best maze game bounty](https://make.fun/c/best-maze-game-20261212-1200).
Plain static files, no build step, no network requests, no external assets —
Canvas 2D and procedural sound only.

## How to play

| Input | Action |
| --- | --- |
| WASD / arrow keys / click neighbour / swipe | step |
| **Q / E** or the ROTATE buttons | rotate the vault 90°, gravity slides you ▼ |
| 1 / 2 / 3 | Magnet (pull nearby ★) · Shield (one free mistake) · Freeze (sentries stop 5s) |
| H | hint route (−25 score) |
| P / Esc | pause |
| R | restart vault |
| M | mute |
| digits on title | change the seed (same seed = same vaults) |

Serve `game/` with any static HTTP server and open `game/index.html`, or just
open the file in desktop Chrome. Add `?seed=12345` for a specific set of vaults.

## Layout

- `game/index.html` — the page (canvas + status line)
- `game/src/main.js` — game state and rules: move, rotate, slide, tools, sentries
- `game/src/maze-gen.js` — seeded vault generation (backtracker + braid, BFS placement)
- `game/src/solver.js` — BFS distances, paths, best shard route, hint route
- `game/src/gravity.js` — orientation math and the gravity slide
- `game/src/vaults.js` — the 8 named vaults and endless scaling
- `game/src/render.js` — board, hero, shards, sentries, EXIT portal, screens
- `game/src/hud.js` — big HUD, filling map, tool stock, ROTATE buttons
- `game/src/input.js` — keyboard / mouse / touch actions
- `game/src/audio.js` — procedural sound effects
- `game/src/rng.js` — deterministic seeded randomness
- `tools/verify.mjs` — solver gate: every vault × 25 seeds solvable, no isolated
  cells, hazards off the best route, rotation slides never soft-lock
- `tools/playtest.mjs` — headless-Chrome playtest (real key events) and
  screenshot capture (`--shots`)
- `main.ts` + `vendor/makefun-game.ts` — the make.fun hand-in (copies `game/`
  and `screenshots/` to the output and writes `dossier.json`)

## Checks

```sh
node tools/verify.mjs      # solver gate, prints counts
node tools/playtest.mjs    # plays the game in headless Chrome, 0 console errors
node tools/playtest.mjs --shots   # retake the 4 screenshots (1280×720 JPEG)
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # build the dossier
```

MIT licensed — see `LICENSE`.
