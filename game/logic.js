/* ============================================================================
 * BUTTON & BROOM — pure game logic (no DOM, no rendering, no audio)
 * ----------------------------------------------------------------------------
 * Loaded by game/index.html as a classic script (works from file://) and
 * require()-d by test-logic.mjs under Node, so the exact physics / scoring /
 * AI code that ships in the browser is what the automated tests exercise.
 *
 * Coordinate system (metres, top-down sheet, throw direction = +x):
 *   x: 0 (back boards, hack end) .. 26 (far boards)
 *   y: -3.2 .. +3.2 across the sheet, +y = bottom of screen
 *   curlDir +1 = stone curls toward +y (right-hand turn), -1 toward -y.
 * ==========================================================================*/
(function (global) {
  'use strict';

  /* ============================ CONFIG / SHEET ============================ */
  var SHEET = {
    length: 26,            // boards to boards, metres
    halfWidth: 3.2,        // side line at |y| = 3.2
    hackX: 1.6,            // foothold
    releaseX: 3.0,         // stone leaves the hand here
    nearHogX: 6.0,         // near hog line
    farHogX: 17.6,         // far hog line (must cross, or be removed)
    buttonX: 21.0,         // centre of the house
    buttonY: 0,
    teeX: 21.0,
    backX: 23.4,           // back line (fully over = removed)
    houseR: 2.05,          // outer (12-foot) ring radius, stylised
    ringR: [2.05, 1.42, 0.82, 0.24], // 12ft / 8ft / 4ft / button
    stoneR: 0.30,
    stonesPerTeam: 8
  };

  var PHYSICS = {
    friction: 1.22,        // m/s^2 deceleration on clean ice
    sweepFrictionMul: 0.78,// sweeping cuts friction -> stone runs farther
    sweepCurlMul: 0.55,    // sweeping also straightens the curl
    curlAccel: 0.064,      // base lateral acceleration from rotation, m/s^2
    curlLateBoost: 1.15,   // curl bites harder as the stone slows
    restitution: 0.92,     // stone-stone collision elasticity
    tangentialDamp: 0.94,  // tangential velocity kept through a hit
    stopSpeed: 0.035       // below this a stone is at rest
  };

  /* Power (%) -> release speed (m/s).
   * Calibrated so ~58% is a draw to the button (18 m from release),
   * 55-65% lands in the house, and 100% blows through the back line. */
  function powerToSpeed(power) {
    var p = Math.max(0, Math.min(100, power)) / 100;
    return 3.4 + 5.6 * p;
  }
  function speedToPower(speed) {
    var p = (speed - 3.4) / 5.6 * 100;
    return Math.max(0, Math.min(100, p));
  }
  /* Release speed that stops after travelling `dist` metres (no sweeping). */
  function speedForDistance(dist) {
    return Math.sqrt(2 * PHYSICS.friction * Math.max(0, dist));
  }
  /* Analytic stopping distance for a release speed. */
  function stoppingDistance(speed, sweeping) {
    var a = PHYSICS.friction * (sweeping ? PHYSICS.sweepFrictionMul : 1);
    return speed * speed / (2 * a);
  }

  /* ================================ RNG ================================== */
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  /* Standard-normal sample (Box-Muller) from a uniform rng. */
  function gauss(rng) {
    var u = Math.max(1e-9, rng()), v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  /* =============================== STONES ================================ */
  var nextStoneId = 1;
  function createStone(team, x, y, opts) {
    opts = opts || {};
    return {
      id: opts.id != null ? opts.id : nextStoneId++,
      team: team,                       // 'you' | 'cpu'
      x: x, y: y, vx: 0, vy: 0,
      curlDir: opts.curlDir || 0,       // only the delivered stone curls
      angle: opts.angle || 0,           // handle rotation, radians (visual)
      spin: 0,                          // handle spin rate, rad/s (visual)
      number: opts.number || 0,         // 1..8 within the team
      touched: false,                   // has collided this delivery
      removed: false
    };
  }
  function cloneStones(stones) {
    return stones.map(function (s) {
      var c = {}; for (var k in s) c[k] = s[k]; return c;
    });
  }
  function stoneSpeed(s) { return Math.hypot(s.vx, s.vy); }
  function distToButton(s) {
    return Math.hypot(s.x - SHEET.buttonX, s.y - SHEET.buttonY);
  }
  function inHouse(s) { return distToButton(s) <= SHEET.houseR + SHEET.stoneR; }
  function otherTeam(team) { return team === 'you' ? 'cpu' : 'you'; }

  /* ============================ PHYSICS STEP ============================= */
  /* Advance every stone by dt. opts: { sweeping: bool (delivered stone is
   * being swept), deliveredId }. Returns collision events for sound/FX:
   * [{type:'collision', a, b, x, y, impact}] with impact = closing speed. */
  function stepPhysics(stones, dt, opts) {
    opts = opts || {};
    var events = [];
    var i, j, s, sp;

    for (i = 0; i < stones.length; i++) {
      s = stones[i];
      if (s.removed) continue;
      sp = stoneSpeed(s);
      if (sp > 0) {
        var isDelivered = s.id === opts.deliveredId;
        var swept = isDelivered && opts.sweeping;
        var a = PHYSICS.friction * (swept ? PHYSICS.sweepFrictionMul : 1);
        var ux = s.vx / sp, uy = s.vy / sp;

        /* Curl: lateral acceleration perpendicular to travel, growing as
         * the stone slows (the classic late curl). Sweeping reduces it. */
        if (isDelivered && s.curlDir !== 0) {
          var late = 1 + PHYSICS.curlLateBoost * Math.max(0, 1 - sp / 7);
          var aCurl = s.curlDir * PHYSICS.curlAccel * late *
                      (swept ? PHYSICS.sweepCurlMul : 1);
          s.vx += -uy * aCurl * dt;
          s.vy += ux * aCurl * dt;
        }
        /* Friction along travel direction. */
        var drop = a * dt;
        if (sp <= drop + PHYSICS.stopSpeed * dt * 60) {
          if (sp <= PHYSICS.stopSpeed + drop) { s.vx = 0; s.vy = 0; }
          else { s.vx -= ux * drop; s.vy -= uy * drop; }
        } else {
          s.vx -= ux * drop; s.vy -= uy * drop;
        }
        if (stoneSpeed(s) < PHYSICS.stopSpeed && sp <= PHYSICS.stopSpeed + drop) {
          s.vx = 0; s.vy = 0;
        }
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.angle += s.spin * dt;
        s.spin *= Math.pow(0.55, dt); // handle spin decays
      }
    }

    /* Stone-stone collisions: equal mass, near-elastic, momentum transfer
     * along the line of centres (takeouts and raises both fall out of this). */
    var minDist = SHEET.stoneR * 2;
    for (i = 0; i < stones.length; i++) {
      for (j = i + 1; j < stones.length; j++) {
        var A = stones[i], B = stones[j];
        if (A.removed || B.removed) continue;
        var dx = B.x - A.x, dy = B.y - A.y;
        var d2 = dx * dx + dy * dy;
        if (d2 >= minDist * minDist || d2 === 0) continue;
        var d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
        /* Positional separation so stones never interpenetrate. */
        var push = (minDist - d) / 2;
        A.x -= nx * push; A.y -= ny * push;
        B.x += nx * push; B.y += ny * push;
        /* Relative velocity along the normal. */
        var rvx = B.vx - A.vx, rvy = B.vy - A.vy;
        var vn = rvx * nx + rvy * ny;
        if (vn < 0) {
          var e = PHYSICS.restitution;
          var impulse = -(1 + e) * vn / 2; // equal masses
          A.vx -= impulse * nx; A.vy -= impulse * ny;
          B.vx += impulse * nx; B.vy += impulse * ny;
          /* A little tangential friction, and spin kick for the visuals. */
          var tx = -ny, ty = nx;
          var vt = (B.vx - A.vx) * tx + (B.vy - A.vy) * ty;
          var tImp = vt * (1 - PHYSICS.tangentialDamp) / 2;
          A.vx += tImp * tx; A.vy += tImp * ty;
          B.vx -= tImp * tx; B.vy -= tImp * ty;
          A.spin += vt * 0.6; B.spin -= vt * 0.6;
          A.touched = true; B.touched = true;
          events.push({
            type: 'collision', a: A.id, b: B.id,
            x: (A.x + B.x) / 2, y: (A.y + B.y) / 2,
            impact: -vn
          });
        }
      }
    }
    return events;
  }

  /* ========================= REMOVAL RULES =============================== */
  function fullyOverBackLine(s) { return s.x - SHEET.stoneR > SHEET.backX; }
  function touchingSideLine(s) {
    return Math.abs(s.y) + SHEET.stoneR > SHEET.halfWidth;
  }
  function shortOfHogLine(s) { return s.x + SHEET.stoneR < SHEET.farHogX; }
  /* Free-guard zone: between far hog and tee, outside the house. */
  function inFreeGuardZone(s) {
    return s.x > SHEET.farHogX && s.x < SHEET.teeX && !inHouse(s);
  }

  /* Apply end-of-delivery removals in place. The delivered stone is removed
   * if it fails to cross the far hog line without touching another stone;
   * any stone fully over the back line or touching a side line is removed.
   * Returns [{stone, reason}] for messaging/FX. */
  function applyRemovals(stones, deliveredId) {
    var removed = [];
    stones.forEach(function (s) {
      if (s.removed) return;
      var reason = null;
      if (fullyOverBackLine(s)) reason = 'back-line';
      else if (touchingSideLine(s)) reason = 'side-line';
      else if (s.id === deliveredId && !s.touched && shortOfHogLine(s)) {
        reason = 'hog-line';
      }
      if (reason) { s.removed = true; s.vx = 0; s.vy = 0; removed.push({ stone: s, reason: reason }); }
    });
    return removed;
  }

  /* =========================== DELIVERY SIM ============================== */
  /* Simulate one full delivery on a clone of `stones`.
   * delivery: {team, angleDeg, power, curlDir, number}
   * opts: {sweep: 'never'|'always', throwIndex (0-based in end), maxTime}
   * Enforces the 5-rock free-guard rule: before the 5th stone of the end,
   * knocking an opponent free guard out of play restores the guard and
   * removes the delivered stone instead. */
  function simulateDelivery(stones, delivery, opts) {
    opts = opts || {};
    var work = cloneStones(stones.filter(function (s) { return !s.removed; }));
    var snapshot = cloneStones(work);
    var angle = delivery.angleDeg * Math.PI / 180;
    var speed = powerToSpeed(delivery.power);
    var delivered = createStone(delivery.team, SHEET.releaseX, 0, {
      curlDir: delivery.curlDir || 0, number: delivery.number || 0
    });
    delivered.vx = Math.cos(angle) * speed;
    delivered.vy = Math.sin(angle) * speed;
    delivered.spin = (delivery.curlDir || 0) * 2.4;
    work.push(delivered);

    var dt = 1 / 240, t = 0, maxTime = opts.maxTime || 25;
    var collisions = 0, path = [{ x: delivered.x, y: delivered.y }];
    while (t < maxTime) {
      var sweeping = opts.sweep === 'always';
      var ev = stepPhysics(work, dt, { sweeping: sweeping, deliveredId: delivered.id });
      collisions += ev.length;
      /* Stones that leave play mid-slide are taken off immediately. */
      work.forEach(function (s) {
        if (!s.removed && (fullyOverBackLine(s) || touchingSideLine(s))) {
          s.removed = true; s.vx = 0; s.vy = 0;
        }
      });
      t += dt;
      if (path.length === 0 || Math.hypot(delivered.x - path[path.length - 1].x,
                                         delivered.y - path[path.length - 1].y) > 0.35) {
        path.push({ x: delivered.x, y: delivered.y });
      }
      var anyMoving = work.some(function (s) { return !s.removed && stoneSpeed(s) > 0; });
      if (!anyMoving) break;
    }

    var removed = applyRemovals(work, delivered.id);

    /* Free-guard-zone rule (first four stones of the end). */
    var fgzViolation = false;
    if (opts.throwIndex != null && opts.throwIndex < 4) {
      var opp = otherTeam(delivery.team);
      snapshot.forEach(function (before) {
        if (before.team !== opp || !inFreeGuardZone(before)) return;
        var now = work.filter(function (s) { return s.id === before.id; })[0];
        if (now && now.removed) fgzViolation = true;
      });
      if (fgzViolation) {
        work = snapshot;                 // guards restored where they lay
        delivered.removed = true;        // delivered stone is taken off
        work.push(delivered);
        removed = [{ stone: delivered, reason: 'free-guard-zone' }];
      }
    }

    return {
      stones: work, delivered: delivered, removed: removed,
      collisions: collisions, time: t, path: path, fgzViolation: fgzViolation
    };
  }

  /* Trajectory preview points for the aim line: steps the delivered stone
   * alone (with curl) until it stops or would touch another stone.
   * Returns {points, stop:{x,y}, hitStoneId|null}. */
  function simulateTrajectory(stones, delivery) {
    var angle = delivery.angleDeg * Math.PI / 180;
    var speed = powerToSpeed(delivery.power);
    var ghost = createStone(delivery.team, SHEET.releaseX, 0, {
      curlDir: delivery.curlDir || 0
    });
    ghost.vx = Math.cos(angle) * speed;
    ghost.vy = Math.sin(angle) * speed;
    var others = stones.filter(function (s) { return !s.removed; });
    var points = [{ x: ghost.x, y: ghost.y }];
    var dt = 1 / 120, hit = null;
    for (var t = 0; t < 25 && stoneSpeed(ghost) > 0; t += dt) {
      stepPhysics([ghost], dt, { deliveredId: ghost.id, sweeping: false });
      if (Math.hypot(ghost.x - points[points.length - 1].x,
                     ghost.y - points[points.length - 1].y) > 0.3) {
        points.push({ x: ghost.x, y: ghost.y });
      }
      for (var i = 0; i < others.length; i++) {
        if (Math.hypot(ghost.x - others[i].x, ghost.y - others[i].y) < SHEET.stoneR * 2) {
          hit = others[i].id; break;
        }
      }
      if (hit != null) break;
    }
    points.push({ x: ghost.x, y: ghost.y });
    return { points: points, stop: { x: ghost.x, y: ghost.y }, hitStoneId: hit };
  }

  /* Solve the release angle that puts a stone of the given power/curl onto
   * target (x,y), by bisection on simulated lateral miss. Used by the AI
   * (the human gets the trajectory preview instead). */
  function solveAimAngle(target, power, curlDir) {
    var base = Math.atan2(target.y - 0, target.x - SHEET.releaseX) * 180 / Math.PI;
    function miss(angleDeg) {
      var tr = simulateTrajectory([], {
        team: 'cpu', angleDeg: angleDeg, power: power, curlDir: curlDir
      });
      /* Lateral position when crossing the target's x, else final y. */
      var pts = tr.points;
      for (var i = 1; i < pts.length; i++) {
        if (pts[i - 1].x <= target.x && pts[i].x >= target.x) {
          var f = (target.x - pts[i - 1].x) / Math.max(1e-9, pts[i].x - pts[i - 1].x);
          return (pts[i - 1].y + f * (pts[i].y - pts[i - 1].y)) - target.y;
        }
      }
      return tr.stop.y - target.y;
    }
    var lo = base - 6, hi = base + 6, mLo = miss(lo), mHi = miss(hi);
    if (mLo === 0) return lo;
    if (mHi === 0) return hi;
    for (var it = 0; it < 22; it++) {
      var mid = (lo + hi) / 2, mMid = miss(mid);
      if ((mLo < 0) === (mMid < 0)) { lo = mid; mLo = mMid; }
      else { hi = mid; mHi = mMid; }
    }
    return (lo + hi) / 2;
  }

  /* ============================== SCORING ================================ */
  /* Score a finished end. Only the team with the stone closest to the
   * button scores: one point per stone closer than the opponent's best.
   * Stones not touching the house count for nothing. Blank end = 0-0. */
  function scoreEnd(stones) {
    var live = stones.filter(function (s) { return !s.removed && inHouse(s); });
    if (live.length === 0) {
      return { team: null, points: 0, counting: [], shotStoneId: null, blank: true };
    }
    var sorted = live.slice().sort(function (a, b) {
      return distToButton(a) - distToButton(b);
    });
    var shot = sorted[0];
    var oppBest = Infinity;
    sorted.forEach(function (s) {
      if (s.team !== shot.team) oppBest = Math.min(oppBest, distToButton(s));
    });
    /* Exactly equidistant closest stones: neither team scores. */
    if (oppBest <= distToButton(shot) + 1e-9) {
      return {
        team: null, points: 0, counting: [], shotStoneId: shot.id,
        blank: true, tied: true, closestDist: distToButton(shot)
      };
    }
    var counting = sorted.filter(function (s) {
      return s.team === shot.team && distToButton(s) < oppBest - 1e-9;
    });
    return {
      team: shot.team, points: counting.length,
      counting: counting.map(function (s) { return s.id; }),
      shotStoneId: shot.id, blank: false,
      closestDist: distToButton(shot)
    };
  }

  /* Live "who is counting right now" — same maths, mid-end. */
  function projectedScore(stones) { return scoreEnd(stones); }

  /* Hammer passes to the team that did NOT score; a blank end keeps it. */
  function nextHammer(currentHammer, result) {
    if (!result || result.blank || result.points === 0) return currentHammer;
    return otherTeam(result.team);
  }

  /* Throw order for an end: non-hammer team leads, hammer throws last. */
  function throwOrder(hammer) {
    var order = [], lead = otherTeam(hammer);
    for (var i = 0; i < SHEET.stonesPerTeam * 2; i++) {
      order.push(i % 2 === 0 ? lead : hammer);
    }
    return order;
  }

  /* ================================= AI ================================== */
  var DIFFICULTY = {
    rookie:  { label: 'Rookie',  angleSigma: 1.55, powerSigma: 5.6, takeoutBias: 0.35 },
    club:    { label: 'Club',    angleSigma: 0.80, powerSigma: 2.9, takeoutBias: 0.65 },
    olympic: { label: 'Olympic', angleSigma: 0.34, powerSigma: 1.4, takeoutBias: 0.9 }
  };

  /* Choose a shot for `team`. Strategy:
   *  - opponent holds shot stone in the house -> takeout (hit weight),
   *    unless very early and the shot stone is deep: draw around / guard.
   *  - we hold shot stone -> guard in front of it (or draw a second counter).
   *  - house empty -> draw to the button.
   * Aim is solved against the same physics, then difficulty error is added:
   * gaussian angle/power noise with sigma from DIFFICULTY. */
  function aiChooseShot(state, difficultyKey, rng) {
    var diff = DIFFICULTY[difficultyKey] || DIFFICULTY.club;
    var team = state.team, opp = otherTeam(team);
    var stones = state.stones.filter(function (s) { return !s.removed; });
    var proj = projectedScore(stones);
    var shotStone = stones.filter(function (s) { return s.id === proj.shotStoneId; })[0];
    var throwIndex = state.throwIndex || 0;
    var stonesLeft = state.stonesLeft != null ? state.stonesLeft : 8;

    var strategy, target, arriveSpeed = 0;
    var guards = stones.filter(function (s) { return inFreeGuardZone(s); });
    var myGuard = guards.filter(function (s) { return s.team === team; })[0];

    if (shotStone && shotStone.team === opp) {
      var wantTakeout = throwIndex >= 4 &&
        (stonesLeft <= 4 || proj.closestDist < 1.25 || rng() < diff.takeoutBias);
      if (wantTakeout) {
        strategy = 'takeout';
        target = { x: shotStone.x, y: shotStone.y };
        arriveSpeed = 2.7; // hit weight: arrive still moving fast
      } else if (!myGuard && throwIndex < 8) {
        strategy = 'guard';
        target = { x: SHEET.buttonX - 3.3, y: shotStone.y * 0.75 };
      } else {
        strategy = 'draw';
        target = { x: SHEET.buttonX - 0.25, y: -shotStone.y * 0.6 };
      }
    } else if (shotStone && shotStone.team === team) {
      if (!myGuard && stonesLeft > 1 && throwIndex < 12) {
        strategy = 'guard';
        target = { x: SHEET.buttonX - 3.3, y: shotStone.y * 0.8 };
      } else {
        strategy = 'draw';
        target = { x: SHEET.buttonX + 0.3, y: shotStone.y > 0 ? -0.55 : 0.55 };
      }
    } else {
      strategy = 'draw';
      target = { x: SHEET.buttonX - 0.1, y: (rng() - 0.5) * 0.5 };
    }

    var dist = Math.hypot(target.x - SHEET.releaseX, target.y);
    var releaseSpeed = Math.sqrt(arriveSpeed * arriveSpeed +
                                 2 * PHYSICS.friction * dist);
    var power = speedToPower(releaseSpeed);
    /* Curl toward the centre line for draws/guards; into the stone for hits. */
    var curlDir = target.y > 0.15 ? -1 : (target.y < -0.15 ? 1 : (rng() < 0.5 ? -1 : 1));
    var angleDeg = solveAimAngle(target, power, curlDir);

    /* Difficulty error: the only difference between Rookie and Olympic. */
    var angleError = gauss(rng) * diff.angleSigma;
    var powerError = gauss(rng) * diff.powerSigma;
    return {
      strategy: strategy, target: target,
      angleDeg: angleDeg + angleError,
      power: Math.max(5, Math.min(100, power + powerError)),
      curlDir: curlDir,
      angleError: angleError, powerError: powerError
    };
  }

  /* ============================ MATCH SIM ================================ */
  /* Full AI-vs-AI match through the real rules (used by tests, and proof a
   * whole match terminates with a valid score). */
  function simulateMatch(opts) {
    opts = opts || {};
    var rng = mulberry32(opts.seed || 12345);
    var endsTotal = opts.ends || 4;
    var hammer = opts.firstHammer || 'you';
    var scores = { you: 0, cpu: 0 }, perEnd = [];
    var end = 0, guard = 0;
    while ((end < endsTotal || scores.you === scores.cpu) && guard++ < 40) {
      end++;
      var stones = [], order = throwOrder(hammer);
      var thrown = { you: 0, cpu: 0 };
      for (var i = 0; i < order.length; i++) {
        var team = order[i];
        thrown[team]++;
        var shot = aiChooseShot({
          stones: stones, team: team, throwIndex: i,
          stonesLeft: SHEET.stonesPerTeam - thrown[team] + 1
        }, team === 'you' ? (opts.diffYou || 'club') : (opts.diffCpu || 'club'), rng);
        var res = simulateDelivery(stones, {
          team: team, angleDeg: shot.angleDeg, power: shot.power,
          curlDir: shot.curlDir, number: thrown[team]
        }, { throwIndex: i, sweep: rng() < 0.3 ? 'always' : 'never' });
        stones = res.stones;
      }
      var result = scoreEnd(stones);
      if (result.team) scores[result.team] += result.points;
      perEnd.push({ end: end, team: result.team, points: result.points, hammer: hammer });
      hammer = nextHammer(hammer, result);
      if (end >= endsTotal && scores.you !== scores.cpu) break;
    }
    return {
      scores: scores, perEnd: perEnd, endsPlayed: end,
      winner: scores.you > scores.cpu ? 'you' : (scores.cpu > scores.you ? 'cpu' : null)
    };
  }

  /* =============================== EXPORT ================================ */
  var API = {
    SHEET: SHEET, PHYSICS: PHYSICS, DIFFICULTY: DIFFICULTY,
    powerToSpeed: powerToSpeed, speedToPower: speedToPower,
    speedForDistance: speedForDistance, stoppingDistance: stoppingDistance,
    mulberry32: mulberry32, gauss: gauss,
    createStone: createStone, cloneStones: cloneStones,
    stoneSpeed: stoneSpeed, distToButton: distToButton, inHouse: inHouse,
    otherTeam: otherTeam,
    stepPhysics: stepPhysics,
    fullyOverBackLine: fullyOverBackLine, touchingSideLine: touchingSideLine,
    shortOfHogLine: shortOfHogLine, inFreeGuardZone: inFreeGuardZone,
    applyRemovals: applyRemovals,
    simulateDelivery: simulateDelivery, simulateTrajectory: simulateTrajectory,
    solveAimAngle: solveAimAngle,
    scoreEnd: scoreEnd, projectedScore: projectedScore,
    nextHammer: nextHammer, throwOrder: throwOrder,
    aiChooseShot: aiChooseShot, simulateMatch: simulateMatch
  };
  global.CurlLogic = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
