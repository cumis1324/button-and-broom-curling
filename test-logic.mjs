/* ============================================================================
 * BUTTON & BROOM — automated logic tests (Node, no browser).
 * Exercises the exact game/logic.js shipped in the browser: physics,
 * curl, sweeping, collisions, removal rules, free-guard zone, scoring,
 * hammer, AI strategy + difficulty error spread, full AI-vs-AI match.
 * Run: node test-logic.mjs   (exit code 0 = all pass)
 * ==========================================================================*/
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const L = require('./game/logic.js');
const { SHEET } = L;

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  PASS  ${name}${detail ? '  [' + detail + ']' : ''}`); }
  else { fail++; failures.push(name); console.log(`  FAIL  ${name}${detail ? '  [' + detail + ']' : ''}`); }
}
function near(a, b, tol) { return Math.abs(a - b) <= tol; }
function stddev(xs) {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
}
const drawShot = (power, curlDir = 1, extra = {}) => L.simulateDelivery([], {
  team: 'you', angleDeg: L.solveAimAngle({ x: SHEET.buttonX, y: 0 }, power, curlDir),
  power, curlDir
}, { throwIndex: 8, ...extra });

console.log('== Power calibration (AC-A2) ==');
{
  const r58 = drawShot(58);
  check('58% power draws to the button', L.distToButton(r58.delivered) < 0.45,
    `stop=(${r58.delivered.x.toFixed(2)},${r58.delivered.y.toFixed(2)}) dist=${L.distToButton(r58.delivered).toFixed(2)}m`);
  const r55 = drawShot(55), r65 = drawShot(65);
  check('55% lands in the house', L.inHouse(r55.delivered) && !r55.delivered.removed,
    `x=${r55.delivered.x.toFixed(2)}`);
  check('65% stays in play at back of house', !r65.delivered.removed && r65.delivered.x > SHEET.buttonX,
    `x=${r65.delivered.x.toFixed(2)}`);
  const r100 = drawShot(100);
  check('100% blows through the back line (removed)', r100.delivered.removed === true);
  check('powerToSpeed monotonic', L.powerToSpeed(20) < L.powerToSpeed(60) && L.powerToSpeed(60) < L.powerToSpeed(100));
}

console.log('== Friction & stopping (AC-A5) ==');
{
  const slow = drawShot(46), fast = drawShot(58);
  check('more power travels farther', fast.delivered.x > slow.delivered.x + 1.5,
    `46% x=${slow.delivered.x.toFixed(2)} 58% x=${fast.delivered.x.toFixed(2)}`);
  check('draw takes a believable 4-7s', fast.time > 4 && fast.time < 7, `t=${fast.time.toFixed(2)}s`);
  const analytic = L.stoppingDistance(L.powerToSpeed(58));
  const travelled = Math.hypot(fast.delivered.x - SHEET.releaseX, fast.delivered.y);
  check('simulated distance matches friction model', near(travelled, analytic, 1.2),
    `sim=${travelled.toFixed(2)}m analytic=${analytic.toFixed(2)}m`);
}

console.log('== Curl (AC-A3) ==');
{
  const right = L.simulateDelivery([], { team: 'you', angleDeg: 0, power: 58, curlDir: 1 }, { throwIndex: 8 });
  const left = L.simulateDelivery([], { team: 'you', angleDeg: 0, power: 58, curlDir: -1 }, { throwIndex: 8 });
  check('curl +1 bends toward +y by >= 1 stone width', right.delivered.y >= SHEET.stoneR * 2,
    `y=${right.delivered.y.toFixed(2)}m`);
  check('curl -1 bends toward -y by >= 1 stone width', left.delivered.y <= -SHEET.stoneR * 2,
    `y=${left.delivered.y.toFixed(2)}m`);
  check('curl directions are symmetric', near(right.delivered.y, -left.delivered.y, 0.05));
  const tr = L.simulateTrajectory([], { team: 'you', angleDeg: 0, power: 58, curlDir: 1 });
  check('trajectory preview is curved (late curl)', tr.points.length > 8 &&
    tr.stop.y > tr.points[3].y + 0.25, `points=${tr.points.length} stopY=${tr.stop.y.toFixed(2)}`);
}

console.log('== Sweeping (AC-A4) ==');
{
  const plain = drawShot(50);
  const swept = drawShot(50, 1, { sweep: 'always' });
  const dPlain = plain.delivered.x - SHEET.releaseX;
  const dSwept = swept.delivered.x - SHEET.releaseX;
  check('sweeping extends distance by >= 15%', dSwept >= dPlain * 1.15,
    `plain=${dPlain.toFixed(2)}m swept=${dSwept.toFixed(2)}m (+${((dSwept / dPlain - 1) * 100).toFixed(0)}%)`);
  const curlPlain = L.simulateDelivery([], { team: 'you', angleDeg: 0, power: 52, curlDir: 1 }, { throwIndex: 8 });
  const curlSwept = L.simulateDelivery([], { team: 'you', angleDeg: 0, power: 52, curlDir: 1 },
    { throwIndex: 8, sweep: 'always' });
  /* Lateral deviation per metre travelled is what sweeping straightens. */
  const ratioPlain = Math.abs(curlPlain.delivered.y) / (curlPlain.delivered.x - SHEET.releaseX);
  const ratioSwept = Math.abs(curlSwept.delivered.y) / (curlSwept.delivered.x - SHEET.releaseX);
  check('sweeping reduces curl rate', ratioSwept < ratioPlain * 0.8,
    `plain=${ratioPlain.toFixed(3)} swept=${ratioSwept.toFixed(3)}`);
}

console.log('== Collisions & takeout (AC-A5/A10) ==');
{
  const target = L.createStone('cpu', SHEET.buttonX, 0, { number: 1 });
  const hit = L.simulateDelivery([target], {
    team: 'you', angleDeg: L.solveAimAngle({ x: SHEET.buttonX, y: 0 }, 86, 1),
    power: 86, curlDir: 1
  }, { throwIndex: 10 });
  const targetAfter = hit.stones.find(s => s.id === target.id);
  check('takeout knocks shot stone out of the house',
    targetAfter.removed || !L.inHouse(targetAfter),
    `target x=${targetAfter.x.toFixed(2)} removed=${targetAfter.removed}`);
  check('collision was registered', hit.collisions >= 1, `collisions=${hit.collisions}`);

  /* Momentum: head-on hit transfers velocity, attacker slows sharply. */
  const a = L.createStone('you', 10, 0); a.vx = 4;
  const b = L.createStone('cpu', 10.62, 0);
  const stones = [a, b];
  for (let t = 0; t < 30; t++) L.stepPhysics(stones, 1 / 240, { deliveredId: a.id });
  check('stationary stone gains momentum', L.stoneSpeed(b) > 2.5,
    `b speed=${L.stoneSpeed(b).toFixed(2)} m/s`);
  check('attacker loses most of its speed', L.stoneSpeed(a) < 1.2,
    `a speed=${L.stoneSpeed(a).toFixed(2)} m/s`);
  check('stones do not interpenetrate',
    Math.hypot(a.x - b.x, a.y - b.y) >= SHEET.stoneR * 2 - 0.01);
}

console.log('== Removal rules: hog / back / side (AC-A5) ==');
{
  const short = drawShot(38);
  check('stone short of far hog line is removed', short.delivered.removed &&
    short.removed.some(r => r.reason === 'hog-line'), `x=${short.delivered.x.toFixed(2)}`);
  const wide = L.simulateDelivery([], { team: 'you', angleDeg: 7, power: 72, curlDir: 1 }, { throwIndex: 8 });
  check('stone touching side line is removed', wide.delivered.removed === true,
    `y=${wide.delivered.y.toFixed(2)}`);
  /* Hog exception: delivered stone hits a guard short of hog, stays. */
  const guard = L.createStone('cpu', 16.4, 0.1, { number: 1 });
  const raise = L.simulateDelivery([guard], {
    team: 'you', angleDeg: L.solveAimAngle({ x: 16.4, y: 0.1 }, 44, 1), power: 44, curlDir: 1
  }, { throwIndex: 9 });
  check('stone that touched another short of hog stays in play',
    !raise.delivered.removed || raise.delivered.x + SHEET.stoneR >= SHEET.farHogX,
    `x=${raise.delivered.x.toFixed(2)} removed=${raise.delivered.removed}`);
}

console.log('== Free-guard zone, 5-rock rule (AC-A10) ==');
{
  const mkGuard = () => L.createStone('cpu', 18.3, 0.2, { number: 1 });
  const blast = (throwIndex) => {
    const g = mkGuard();
    const res = L.simulateDelivery([g], {
      team: 'you', angleDeg: L.solveAimAngle({ x: 18.3, y: 0.2 }, 90, 1), power: 90, curlDir: 1
    }, { throwIndex });
    return { g, res };
  };
  const early = blast(2);
  const guardAfter = early.res.stones.find(s => s.id === early.g.id);
  check('early guard removal is a violation: guard restored',
    early.res.fgzViolation === true && guardAfter && !guardAfter.removed &&
    near(guardAfter.x, 18.3, 0.001));
  check('violating delivered stone is removed', early.res.delivered.removed === true);
  const late = blast(6);
  check('same hit after 5th stone is legal', late.res.fgzViolation === false);
}

console.log('== Scoring (AC-A6) ==');
{
  const S = (team, x, y) => L.createStone(team, x, y);
  let r = L.scoreEnd([S('you', 20.8, 0), S('you', 21.4, 0.2), S('cpu', 22.2, 0)]);
  check('two counters score 2-0', r.team === 'you' && r.points === 2, `points=${r.points}`);
  r = L.scoreEnd([S('you', 18.5, 0), S('cpu', 19.0, 1.8)]);
  check('no stones in house = blank end', r.blank === true && r.points === 0);
  r = L.scoreEnd([S('cpu', 21.1, 0.1), S('you', 20.6, 0.5), S('you', 21.3, -0.4), S('cpu', 22.0, 0.3)]);
  check('only stones closer than opponent best count', r.team === 'cpu' && r.points === 1,
    `team=${r.team} points=${r.points}`);
  r = L.scoreEnd([S('you', SHEET.buttonX + SHEET.houseR + SHEET.stoneR - 0.05, 0)]);
  check('stone touching outer ring counts', r.team === 'you' && r.points === 1);
  r = L.scoreEnd([S('you', SHEET.buttonX + SHEET.houseR + SHEET.stoneR + 0.2, 0)]);
  check('stone outside house counts nothing', r.blank === true);
  r = L.scoreEnd([S('you', 20.9, 0), S('cpu', 21.1, 0)]);
  check('equidistant closest stones: neither team scores', r.points === 0 && r.team === null && r.tied === true);
}

console.log('== Hammer & throw order (AC-A7) ==');
{
  check('hammer passes to non-scoring team',
    L.nextHammer('you', { team: 'you', points: 2, blank: false }) === 'cpu');
  check('hammer stays on blank end',
    L.nextHammer('cpu', { team: null, points: 0, blank: true }) === 'cpu');
  check('steal keeps hammer with hammer team',
    L.nextHammer('cpu', { team: 'you', points: 1, blank: false }) === 'cpu');
  const order = L.throwOrder('cpu');
  check('throw order: 16 stones, hammer last, alternating',
    order.length === 16 && order[15] === 'cpu' && order[0] === 'you' &&
    order.filter(t => t === 'you').length === 8);
}

console.log('== AI strategy & difficulty (AC-A8) ==');
{
  const rng = L.mulberry32(7);
  let shot = L.aiChooseShot({ stones: [], team: 'cpu', throwIndex: 1, stonesLeft: 8 }, 'club', rng);
  check('AI draws when house is empty', shot.strategy === 'draw');
  const oppShot = [L.createStone('you', 21.0, 0.1, { number: 5 })];
  shot = L.aiChooseShot({ stones: oppShot, team: 'cpu', throwIndex: 11, stonesLeft: 3 }, 'club', rng);
  check('AI takes out opponent shot stone late in end', shot.strategy === 'takeout',
    `power=${shot.power.toFixed(0)}%`);
  const myShot = [L.createStone('cpu', 20.9, -0.2, { number: 3 })];
  shot = L.aiChooseShot({ stones: myShot, team: 'cpu', throwIndex: 5, stonesLeft: 6 }, 'club', rng);
  check('AI guards its own shot stone', shot.strategy === 'guard');

  /* Error spread per difficulty, same empty-house draw, seeded. */
  const spreads = {};
  for (const diff of ['rookie', 'club', 'olympic']) {
    const r2 = L.mulberry32(2026);
    const angleErrs = [], powerErrs = [];
    for (let k = 0; k < 240; k++) {
      const s = L.aiChooseShot({ stones: [], team: 'cpu', throwIndex: 1, stonesLeft: 8 }, diff, r2);
      angleErrs.push(s.angleError); powerErrs.push(s.powerError);
    }
    spreads[diff] = { angle: stddev(angleErrs), power: stddev(powerErrs) };
  }
  check('angle error: Olympic < Club < Rookie',
    spreads.olympic.angle < spreads.club.angle && spreads.club.angle < spreads.rookie.angle,
    `oly=${spreads.olympic.angle.toFixed(2)} club=${spreads.club.angle.toFixed(2)} rookie=${spreads.rookie.angle.toFixed(2)} deg`);
  check('power error: Olympic < Club < Rookie',
    spreads.olympic.power < spreads.club.power && spreads.club.power < spreads.rookie.power,
    `oly=${spreads.olympic.power.toFixed(2)} club=${spreads.club.power.toFixed(2)} rookie=${spreads.rookie.power.toFixed(2)} %`);
}

console.log('== Full match simulation (AC-A8/A9) ==');
{
  const m = L.simulateMatch({ seed: 7, ends: 4, diffYou: 'club', diffCpu: 'olympic' });
  check('AI-vs-AI 4-end match completes with a winner',
    m.winner === 'you' || m.winner === 'cpu',
    `score YOU ${m.scores.you}-${m.scores.cpu} CPU, ends=${m.endsPlayed}`);
  check('per-end record matches total',
    m.perEnd.reduce((a, e) => a + (e.team === 'you' ? e.points : 0), 0) === m.scores.you &&
    m.perEnd.reduce((a, e) => a + (e.team === 'cpu' ? e.points : 0), 0) === m.scores.cpu);
  let allOk = true, totalEnds = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const mm = L.simulateMatch({ seed: seed * 131, ends: 4 });
    totalEnds += mm.endsPlayed;
    if (!mm.winner || mm.endsPlayed < 4 || mm.endsPlayed > 8) allOk = false;
  }
  check('12 seeded matches all terminate (extra end resolves ties)', allOk,
    `avg ends=${(totalEnds / 12).toFixed(2)}`);
  const strong = L.simulateMatch({ seed: 99, ends: 6, diffYou: 'rookie', diffCpu: 'olympic' });
  check('6-end match option works', strong.endsPlayed >= 6 && !!strong.winner,
    `score ${strong.scores.you}-${strong.scores.cpu}`);
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed, ${pass + fail} total`);
if (fail > 0) { console.log('Failures:', failures.join('; ')); process.exit(1); }
