// BUTTON & BROOM — Curling. Entry program for the make.fun curling bounty
// (best-curling-game-20261228-2125), Node 22, standard library only.
//
// The game itself is the static site in game/ (index.html + logic.js, no
// network, no libraries): a complete curling match against an AI opponent —
// curved aim line, oscillating power meter with a draw zone, handle/curl
// control, sweeping with two broom figures and a brush trail, elastic
// stone-stone collisions and takeouts, hog/back/side removal, free-guard-zone
// protection, house scoring, hammer passing, blank ends, extra end, and
// synthesized WebAudio sound. Physics, scoring and AI live in game/logic.js
// as pure functions; test-logic.mjs proves them with 44 assertions.
//
// This program hands the entry in: it copies game/ and screenshots/ beside
// this file into the output directory and writes dossier.json, the summary
// the judge reads, with the vendored make.fun library (vendor/makefun-game.ts,
// copied from the kit unchanged).
//
// Run locally:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Play locally: node serve.ts   (then open http://localhost:8080)

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps for this bounty: at most 4 screenshots of 256 KiB each,
// game/ within its file/byte/path budgets, dossier text capped so the judge
// reads the game's own outline rather than an unbounded dump.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  // Byte length, not character length: the dossier carries the game's text,
  // and the caps above are all in bytes.
  console.log(`BUTTON & BROOM: dossier.json written (${Buffer.byteLength(dossier)} bytes)`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  process.exitCode = 1;
}
