# button-and-broom-curling

[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/cumis1324/button-and-broom-curling/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/cumis1324/button-and-broom-curling/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)

**BUTTON & BROOM — Curling**: a complete, original curling game that plays
offline in a desktop browser from its own static files. No network requests,
no libraries, no external assets — every sound is synthesized with WebAudio.

## Play

Open `game/index.html` in a desktop browser, or serve it:

```sh
node serve.ts        # then open http://localhost:8080
```

## The match

You play a full curling match against an AI opponent: 2, 4, 6 or 8 ends,
eight stones per side per end, hammer passing to the team that did not score
(blank ends keep it), an extra end on a tie, then rematch or menu.

- **Aim** with the mouse or arrow keys (0.1° steps). The dashed aim line
  curves with the handle you set, and a ghost stone marks the projected stop
  or the first stone you would hit.
- **Handle/curl** with Q/E: a full handle bends the stone about 0.67 m,
  more than a stone's width.
- **Power** by holding and releasing: the meter oscillates, the draw zone
  (55–65%) stops the stone in the house, full power runs through the back
  line.
- **Sweep** with SPACE, the mouse, or by scrubbing: two broom figures work
  the ice ahead of the stone, leaving a brush trail. Sweeping carries the
  stone about 28% farther and straightens its curl — measured, not vibes.
- **Physics**: elastic stone-stone collisions with momentum transfer, so
  takeouts, raises and guards behave; hog-line, back-line and side-line
  removals are called with reasons; the free guard zone protects guards for
  the first five rocks of an end.
- **AI**: three difficulties (Rookie / Club / Olympic) with measured angular
  error (σ ≈ 1.49° / 0.77° / 0.33°) and real shot choice — draw, takeout or
  guard depending on the house — and it sweeps its own stones.
- **HUD**: end, hammer, score, stones remaining and the counting stone are
  always on screen; the camera zooms to the house as stones arrive.

## Layout

- `game/index.html` — rendering, input, audio, match flow (canvas 1280×800)
- `game/logic.js` — pure physics, scoring and AI; runs in the browser as a
  classic script and under Node for the tests
- `test-logic.mjs` — 44 assertions over physics/scoring/hammer/AI/sweep:
  `node test-logic.mjs`
- `main.ts` — the entry program: copies `game/` and `screenshots/` to the
  output directory and writes `dossier.json` with the vendored make.fun
  library (`vendor/makefun-game.ts`, copied from the kit unchanged)
- `screenshots/` — four real renders of the game (aim, sweep, takeout zoom,
  end score), reproducible via `?shot=1` … `?shot=4` (see `shots.json`)

## License

MIT — see `LICENSE`.
