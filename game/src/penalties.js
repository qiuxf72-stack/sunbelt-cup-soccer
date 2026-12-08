// 5 轮 + 突然死亡点球决胜模式：方向瞄准弧、蓄力力度条与门将预判扑救

import { PITCH, MATCH_RULES } from './config.js';
import { SeededRng } from './rng.js';

export function createPenaltyState(homeClub, awayClub, seed = 20261209) {
  const rng = new SeededRng(seed);
  return {
    homeClub,
    awayClub,
    rng,
    turn: 'home', // 'home' | 'away'
    round: 1,
    phase: 'aim', // 'aim' | 'charge' | 'flight' | 'result' | 'finished'
    aimY: 0, // -1 (top corner) .. +1 (bottom corner)
    aimSweepDir: 1,
    power: 0.62,
    powerDir: 1,
    keeperTargetY: 0,
    keeperY: PITCH.cy,
    keeperDive: 0,
    ball: {
      x: PITCH.x + PITCH.w - PITCH.penaltySpotDist,
      y: PITCH.cy,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      trail: [],
    },
    homeLog: [], // true | false
    awayLog: [],
    score: { home: 0, away: 0 },
    timer: 0,
    banner: 'PENALTY SHOOTOUT — PRESS SPACE TO AIM & FIRE',
    winner: null,
  };
}

export function stepPenaltyShootout(pen, input, audio, dt) {
  if (pen.phase === 'finished') return;

  const spotX = PITCH.x + PITCH.w - PITCH.penaltySpotDist;
  const goalLineX = PITCH.x + PITCH.w;
  const halfGoal = PITCH.goalWidth * 0.44;

  if (pen.turn === 'home') {
    if (pen.phase === 'aim') {
      const move = input.getMoveVector();
      if (Math.abs(move.y) > 0.1) {
        pen.aimY = Math.max(-1, Math.min(1, pen.aimY + move.y * dt * 1.9));
      } else {
        pen.aimY += pen.aimSweepDir * dt * 1.15;
        if (pen.aimY > 0.92) { pen.aimY = 0.92; pen.aimSweepDir = -1; }
        if (pen.aimY < -0.92) { pen.aimY = -0.92; pen.aimSweepDir = 1; }
      }
      if (input.isShootHeld() || input.consumePass()) {
        pen.phase = 'charge';
        pen.power = 0.25;
        pen.powerDir = 1;
      }
    } else if (pen.phase === 'charge') {
      pen.power += pen.powerDir * dt * 1.45;
      if (pen.power >= 1) { pen.power = 1; pen.powerDir = -1; }
      if (pen.power <= 0.25) { pen.power = 0.25; pen.powerDir = 1; }
      if (!input.isShootHeld()) {
        firePenaltyShot(pen, spotX, goalLineX, halfGoal, audio);
      }
    }
  } else if (pen.turn === 'away' && pen.phase === 'aim') {
    pen.timer += dt;
    // 允许玩家用上下键控制自家门将扑救方向
    const move = input.getMoveVector();
    pen.keeperTargetY = Math.max(-1, Math.min(1, pen.keeperTargetY + move.y * dt * 2.2));
    if (pen.timer > 0.95) {
      pen.aimY = pen.rng.range(-0.88, 0.88);
      pen.power = pen.rng.range(0.55, 0.92);
      firePenaltyShot(pen, spotX, goalLineX, halfGoal, audio);
    }
  }

  if (pen.phase === 'flight') {
    pen.ball.x += pen.ball.vx * dt;
    pen.ball.y += pen.ball.vy * dt;
    pen.ball.z = Math.max(0, pen.ball.z + pen.ball.vz * dt);
    pen.ball.vz -= 640 * dt;
    pen.ball.trail.push({ x: pen.ball.x, y: pen.ball.y, z: pen.ball.z });
    if (pen.ball.trail.length > 16) pen.ball.trail.shift();

    const targetKeeperPx = PITCH.cy + pen.keeperTargetY * halfGoal;
    pen.keeperY += (targetKeeperPx - pen.keeperY) * Math.min(1, dt * 11);

    if (pen.ball.x >= goalLineX - 8) {
      const saved = Math.abs(pen.ball.y - pen.keeperY) < 28 && pen.power < 0.94;
      const missedHigh = pen.power > 0.985;
      const scored = !saved && !missedHigh;

      if (pen.turn === 'home') {
        pen.homeLog.push(scored);
        if (scored) pen.score.home += 1;
      } else {
        pen.awayLog.push(scored);
        if (scored) pen.score.away += 1;
      }

      pen.banner = scored
        ? `CLINICAL FINISH! (${pen.score.home} - ${pen.score.away})`
        : saved
          ? 'GREAT SAVE BY THE KEEPER!'
          : 'OVER THE CROSSBAR!';

      if (audio) {
        if (scored) audio.playCrowdRoar(0.9);
        else audio.playPostHit();
      }

      pen.phase = 'result';
      pen.timer = 1.25;
    }
  } else if (pen.phase === 'result') {
    pen.timer -= dt;
    if (pen.timer <= 0) {
      advancePenaltyTurn(pen, spotX);
    }
  }
}

function firePenaltyShot(pen, spotX, goalLineX, halfGoal, audio) {
  const targetY = PITCH.cy + pen.aimY * halfGoal;
  const dx = goalLineX - spotX + 26;
  const dy = targetY - PITCH.cy;
  const dist = Math.hypot(dx, dy);
  const speed = 520 + pen.power * 360;
  pen.ball.vx = (dx / dist) * speed;
  pen.ball.vy = (dy / dist) * speed;
  pen.ball.vz = 110 + pen.power * 180;
  pen.ball.trail = [];

  if (pen.turn === 'home') {
    // 门将 AI 预判扑救方向
    pen.keeperTargetY = pen.rng.next() < 0.42 ? pen.aimY * 0.88 : pen.rng.range(-0.85, 0.85);
  }
  pen.keeperDive = Math.sign(pen.keeperTargetY || 1);
  pen.phase = 'flight';
  pen.timer = 0;
  if (audio) audio.playKick(0.85);
}

function advancePenaltyTurn(pen, spotX) {
  const hTaken = pen.homeLog.length;
  const aTaken = pen.awayLog.length;
  const maxR = MATCH_RULES.penaltyRounds;

  // 检查常规 5 轮提前决胜或突然死亡决胜
  if (hTaken <= maxR && aTaken <= maxR) {
    const hRem = maxR - hTaken;
    const aRem = maxR - aTaken;
    if (pen.score.home > pen.score.away + aRem) {
      pen.winner = 'home';
      pen.phase = 'finished';
      pen.banner = `${pen.homeClub.name.toUpperCase()} WINS SHOOTOUT ${pen.score.home}-${pen.score.away}!`;
      return;
    }
    if (pen.score.away > pen.score.home + hRem) {
      pen.winner = 'away';
      pen.phase = 'finished';
      pen.banner = `${pen.awayClub.name.toUpperCase()} WINS SHOOTOUT ${pen.score.home}-${pen.score.away}!`;
      return;
    }
  } else if (hTaken === aTaken && pen.score.home !== pen.score.away) {
    pen.winner = pen.score.home > pen.score.away ? 'home' : 'away';
    pen.phase = 'finished';
    pen.banner = `${(pen.winner === 'home' ? pen.homeClub : pen.awayClub).name.toUpperCase()} WINS SUDDEN DEATH!`;
    return;
  }

  if (pen.turn === 'home') {
    pen.turn = 'away';
    pen.banner = 'DEFEND! USE UP/DOWN TO DIVE';
  } else {
    pen.turn = 'home';
    pen.round += 1;
    pen.banner = `ROUND ${pen.round} — AIM & HOLD SPACE TO SHOOT`;
  }

  pen.phase = 'aim';
  pen.timer = 0;
  pen.keeperY = PITCH.cy;
  pen.keeperDive = 0;
  pen.ball = { x: spotX, y: PITCH.cy, z: 0, vx: 0, vy: 0, vz: 0, trail: [] };
}
