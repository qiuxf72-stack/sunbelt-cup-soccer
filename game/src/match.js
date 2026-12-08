// 核心 60Hz 固定步长足球比赛状态机：传球、直塞、蓄力射门、逼抢、门将扑救、上下半场与终场结算

import { PITCH, PHYSICS, MATCH_RULES, FORMATIONS } from './config.js';
import { SeededRng } from './rng.js';
import { createBall, resetBall, launchBall, stepBallPhysics } from './physics.js';
import { getFormationTarget, findBestPassTarget, decideAiAction } from './tactics.js';

export function createMatchState(homeClub, awayClub, options = {}) {
  const rng = new SeededRng(options.seed ?? 20261208);
  const crowd = buildStadiumCrowd(rng);

  const state = {
    mode: options.mode ?? 'quick', // 'quick' | 'cup'
    roundName: options.roundName ?? 'CAMPUS EXHIBITION',
    seed: options.seed ?? 20261208,
    rng,
    homeClub,
    awayClub,
    homeFormation: 'balanced',
    awayFormation: options.awayFormation ?? 'balanced',
    phase: 'playing', // 'kickoff' | 'playing' | 'goal' | 'halftime' | 'fulltime'
    half: 1,
    elapsedHalfSec: 0,
    matchClock: 0, // 0..90 虚拟分钟
    phaseTimer: 0,
    slowMoTimer: 0,
    cameraShake: 0,
    crowdExcitement: 0.15,
    score: { home: 0, away: 0 },
    stats: {
      homeShots: 0,
      awayShots: 0,
      homeOnTarget: 0,
      awayOnTarget: 0,
      homePasses: 0,
      awayPasses: 0,
      homePossessionSec: 0.5,
      awayPossessionSec: 0.5,
      homeTackles: 0,
      awayTackles: 0,
    },
    scorerBanner: null,
    bannerTimer: 0,
    lastEventText: 'KICKOFF — SHAPE YOUR BUILD-UP',
    activeHomeId: 'home-5',
    pressingActive: false,
    shotCharge: 0,
    shotCharging: false,
    netRipple: { left: 0, right: 0 },
    ball: createBall(),
    players: [],
    particles: [],
    crowd,
    goalsLog: [],
    mvpName: homeClub.roster[5],
  };

  state.players = spawnSquads(homeClub, awayClub, state.homeFormation, state.awayFormation);
  setupKickoff(state, 'home');
  return state;
}

function buildStadiumCrowd(rng) {
  const spectators = [];
  const palette = ['#f59e0b', '#2563eb', '#f8fafc', '#10b981', '#ef4444', '#facc15', '#e2e8f0', '#38bdf8'];
  // 顶部与底部看台观众
  for (let row = 0; row < 2; row++) {
    const topY = 76 + row * 18;
    const botY = PITCH.y + PITCH.h + 28 + row * 18;
    for (let x = PITCH.x + 12; x <= PITCH.x + PITCH.w - 12; x += 20) {
      spectators.push({
        x: x + rng.range(-4, 4),
        y: topY + rng.range(-2, 2),
        color: rng.pick(palette),
        phase: rng.range(0, Math.PI * 2),
        band: 'top',
      });
      spectators.push({
        x: x + rng.range(-4, 4),
        y: botY + rng.range(-2, 2),
        color: rng.pick(palette),
        phase: rng.range(0, Math.PI * 2),
        band: 'bottom',
      });
    }
  }
  return spectators;
}

function spawnSquads(homeClub, awayClub, homeFormId, awayFormId) {
  const players = [];
  const homeAnchors = FORMATIONS[homeFormId].anchors;
  const awayAnchors = FORMATIONS[awayFormId].anchors;

  homeAnchors.forEach((anchor, idx) => {
    players.push({
      id: `home-${idx}`,
      team: 'home',
      slotIndex: idx,
      role: anchor.role,
      number: idx === 0 ? 1 : idx + 5,
      name: homeClub.roster[idx] || `Home #${idx + 1}`,
      x: PITCH.x + anchor.x * PITCH.w,
      y: PITCH.y + anchor.y * PITCH.h,
      vx: 0,
      vy: 0,
      facing: 0,
      stamina: 100,
      kickCooldown: 0,
      tackleCooldown: 0,
      stunTimer: 0,
      aiHoldTimer: 0,
      diveTimer: 0,
      diveDirY: 0,
      stridePhase: idx * 1.1,
      goals: 0,
      assists: 0,
      rating: 6.5,
      speedMod: homeClub.speedMod,
      shotMod: homeClub.shotMod,
    });
  });

  awayAnchors.forEach((anchor, idx) => {
    players.push({
      id: `away-${idx}`,
      team: 'away',
      slotIndex: idx,
      role: anchor.role,
      number: idx === 0 ? 1 : idx + 4,
      name: awayClub.roster[idx] || `Away #${idx + 1}`,
      x: PITCH.x + (1 - anchor.x) * PITCH.w,
      y: PITCH.y + (1 - anchor.y) * PITCH.h,
      vx: 0,
      vy: 0,
      facing: Math.PI,
      stamina: 100,
      kickCooldown: 0,
      tackleCooldown: 0,
      stunTimer: 0,
      aiHoldTimer: 0,
      diveTimer: 0,
      diveDirY: 0,
      stridePhase: idx * 1.3,
      goals: 0,
      assists: 0,
      rating: 6.5,
      speedMod: awayClub.speedMod,
      shotMod: awayClub.shotMod,
    });
  });

  return players;
}

export function setupKickoff(state, kickoffTeam) {
  resetBall(state.ball, PITCH.cx, PITCH.cy);
  const homeAnchors = FORMATIONS[state.homeFormation].anchors;
  const awayAnchors = FORMATIONS[state.awayFormation].anchors;

  for (const p of state.players) {
    const anchors = p.team === 'home' ? homeAnchors : awayAnchors;
    const a = anchors[p.slotIndex] || anchors[0];
    const halfScale = 0.46;
    if (p.team === 'home') {
      p.x = PITCH.x + Math.min(0.47, a.x * halfScale + 0.04) * PITCH.w;
      p.y = PITCH.y + a.y * PITCH.h;
      p.facing = 0;
    } else {
      p.x = PITCH.x + Math.max(0.53, 1 - (a.x * halfScale + 0.04)) * PITCH.w;
      p.y = PITCH.y + (1 - a.y) * PITCH.h;
      p.facing = Math.PI;
    }
    p.vx = 0;
    p.vy = 0;
    p.kickCooldown = 0.25;
    p.stunTimer = 0;
    p.diveTimer = 0;
  }

  const striker = state.players.find((p) => p.team === kickoffTeam && p.slotIndex === 5);
  if (striker) {
    striker.x = PITCH.cx + (kickoffTeam === 'home' ? -22 : 22);
    striker.y = PITCH.cy;
    state.ball.ownerId = striker.id;
    state.ball.lastTouchTeam = kickoffTeam;
    state.ball.lastTouchPlayerId = striker.id;
    if (kickoffTeam === 'home') state.activeHomeId = striker.id;
  }

  state.phase = 'kickoff';
  state.phaseTimer = MATCH_RULES.kickoffFreezeSec;
}

export function setHomeFormation(state, formationId) {
  if (!FORMATIONS[formationId]) return;
  state.homeFormation = formationId;
  state.lastEventText = `TACTICS: ${FORMATIONS[formationId].name}`;
}

export function switchActivePlayer(state) {
  const homeField = state.players.filter((p) => p.team === 'home' && p.role !== 'GK');
  if (!homeField.length) return;
  homeField.sort((a, b) => {
    const da = Math.hypot(a.x - state.ball.x, a.y - state.ball.y);
    const db = Math.hypot(b.x - state.ball.x, b.y - state.ball.y);
    return da - db;
  });
  const candidate = homeField.find((p) => p.id !== state.activeHomeId) || homeField[0];
  state.activeHomeId = candidate.id;
}

export function stepMatch(state, input, audio, dt = PHYSICS.fixedDt) {
  // 粒子与镜头特效始终更新
  updateParticles(state, dt);
  state.cameraShake = Math.max(0, state.cameraShake - dt * 18);
  state.crowdExcitement = Math.max(0.15, state.crowdExcitement - dt * 0.35);
  state.bannerTimer = Math.max(0, state.bannerTimer - dt);

  if (state.phase === 'fulltime') {
    return;
  }

  // 进球后短暂慢动作定格
  const simDt = state.slowMoTimer > 0 ? dt * 0.38 : dt;
  state.slowMoTimer = Math.max(0, state.slowMoTimer - dt);

  if (state.phase === 'kickoff') {
    state.phaseTimer -= dt;
    if (state.phaseTimer <= 0) {
      state.phase = 'playing';
      if (audio) audio.playWhistle(false);
    }
    return;
  }

  if (state.phase === 'halftime') {
    state.phaseTimer -= dt;
    if (state.phaseTimer <= 0) {
      state.half = 2;
      state.elapsedHalfSec = 0;
      setupKickoff(state, 'away');
      state.lastEventText = 'SECOND HALF UNDERWAY';
    }
    return;
  }

  if (state.phase === 'goal') {
    state.phaseTimer -= dt;
    stepBallPhysics(state.ball, simDt, state.netRipple);
    if (state.phaseTimer <= 0) {
      const concedingTeam = state.scorerBanner?.team === 'home' ? 'away' : 'home';
      setupKickoff(state, concedingTeam);
    }
    return;
  }

  // 推进比赛时钟
  state.elapsedHalfSec += dt;
  const halfProgress = Math.min(1, state.elapsedHalfSec / MATCH_RULES.halfDurationSec);
  state.matchClock = (state.half - 1) * MATCH_RULES.virtualMinutesPerHalf + halfProgress * MATCH_RULES.virtualMinutesPerHalf;

  if (state.elapsedHalfSec >= MATCH_RULES.halfDurationSec) {
    if (state.half === 1) {
      state.phase = 'halftime';
      state.phaseTimer = 1.6;
      state.lastEventText = `HALF TIME ${state.score.home} - ${state.score.away}`;
      if (audio) audio.playWhistle(false);
      return;
    } else {
      finishMatch(state, audio);
      return;
    }
  }

  // 处理玩家切换与阵型切换
  if (input.consumeSwitch()) switchActivePlayer(state);
  const reqForm = input.consumeFormation();
  if (reqForm) setHomeFormation(state, reqForm);
  state.pressingActive = input.isPressing();

  // 如果主队有球员持球，自动锁定操作该球员
  const owner = state.players.find((p) => p.id === state.ball.ownerId) || null;
  if (owner && owner.team === 'home') {
    state.activeHomeId = owner.id;
  } else if (!owner) {
    // 球处于自由状态时，如果当前球员距离球太远则自动切换到最近主队外场球员
    const cur = state.players.find((p) => p.id === state.activeHomeId);
    const homeOutfield = state.players.filter((p) => p.team === 'home' && p.role !== 'GK');
    let nearest = cur;
    let nearestDist = cur ? Math.hypot(cur.x - state.ball.x, cur.y - state.ball.y) : Infinity;
    for (const p of homeOutfield) {
      const d = Math.hypot(p.x - state.ball.x, p.y - state.ball.y);
      if (d + 48 < nearestDist) {
        nearest = p;
        nearestDist = d;
      }
    }
    if (nearest) state.activeHomeId = nearest.id;
  }

  // 统计控球时间
  if (owner) {
    if (owner.team === 'home') state.stats.homePossessionSec += dt;
    else state.stats.awayPossessionSec += dt;
  } else if (state.ball.lastTouchTeam === 'home') {
    state.stats.homePossessionSec += dt * 0.4;
  } else if (state.ball.lastTouchTeam === 'away') {
    state.stats.awayPossessionSec += dt * 0.4;
  }

  // 确定每个队谁去逼抢球
  const homeChasers = pickChasers(state, 'home', state.pressingActive ? 2 : 1);
  const awayChasers = pickChasers(state, 'away', FORMATIONS[state.awayFormation].pressIntensity > 0.7 ? 2 : 1);

  const homeTeam = state.players.filter((p) => p.team === 'home');
  const awayTeam = state.players.filter((p) => p.team === 'away');

  for (const player of state.players) {
    player.kickCooldown = Math.max(0, player.kickCooldown - simDt);
    player.tackleCooldown = Math.max(0, player.tackleCooldown - simDt);
    player.stunTimer = Math.max(0, player.stunTimer - simDt);
    player.diveTimer = Math.max(0, player.diveTimer - simDt);

    const isOwner = state.ball.ownerId === player.id;
    const isHuman = player.id === state.activeHomeId;
    const teammates = player.team === 'home' ? homeTeam : awayTeam;
    const opponents = player.team === 'home' ? awayTeam : homeTeam;
    const hasTeamBall = owner ? owner.team === player.team : state.ball.lastTouchTeam === player.team;

    if (player.stunTimer > 0) {
      player.vx *= 0.84;
      player.vy *= 0.84;
      applyPlayerMotion(player, simDt, false);
      continue;
    }

    if (isHuman) {
      stepHumanPlayer(state, player, input, teammates, opponents, isOwner, audio, simDt);
    } else {
      const chasers = player.team === 'home' ? homeChasers : awayChasers;
      stepAiPlayer(state, player, teammates, opponents, isOwner, hasTeamBall, chasers.includes(player.id), audio, simDt);
    }
  }

  // 球员间柔和防重叠碰撞
  resolvePlayerSeparation(state.players);

  // 更新球的位置与物理
  const currentOwner = state.players.find((p) => p.id === state.ball.ownerId) || null;
  if (currentOwner) {
    const holdDist = PHYSICS.playerRadius + PHYSICS.ballRadius + 1.5;
    state.ball.x = currentOwner.x + Math.cos(currentOwner.facing) * holdDist;
    state.ball.y = currentOwner.y + Math.sin(currentOwner.facing) * holdDist;
    state.ball.z = 0;
    state.ball.vx = currentOwner.vx;
    state.ball.vy = currentOwner.vy;
    state.ball.vz = 0;
    state.ball.rollAngle += (Math.hypot(currentOwner.vx, currentOwner.vy) * simDt) / PHYSICS.ballRadius;
  } else {
    const events = stepBallPhysics(state.ball, simDt, state.netRipple);
    if (events.postHit) {
      state.cameraShake = 6;
      state.crowdExcitement = Math.min(1, state.crowdExcitement + 0.45);
      state.lastEventText = 'OFF THE WOODWORK!';
      if (audio) audio.playPostHit();
    }
    if (events.goalScoredBy) {
      handleGoalScored(state, events.goalScoredBy, audio);
      return;
    }
    checkBallInterceptionAndSaves(state, audio);
  }
}

function stepHumanPlayer(state, player, input, teammates, opponents, isOwner, audio, dt) {
  const move = input.getMoveVector();
  const sprinting = input.isSprinting() && player.stamina > 8 && (Math.abs(move.x) > 0.05 || Math.abs(move.y) > 0.05);

  const staminaFactor = player.stamina < PHYSICS.lowStaminaThreshold ? 0.78 : 1.0;
  let maxSpeed = (sprinting ? PHYSICS.sprintSpeed : PHYSICS.baseSpeed) * player.speedMod * staminaFactor;
  if (isOwner) maxSpeed = Math.min(maxSpeed, (sprinting ? 278 : PHYSICS.dribbleSpeed) * player.speedMod * staminaFactor);

  player.vx = move.x * maxSpeed;
  player.vy = move.y * maxSpeed;
  if (Math.hypot(move.x, move.y) > 0.1) {
    player.facing = Math.atan2(move.y, move.x);
  }

  applyPlayerMotion(player, dt, sprinting);

  // 持球动作：蓄力射门、短传、直塞
  if (isOwner) {
    const aim = input.getAimDirection(player);

    if (input.isShootHeld()) {
      state.shotCharging = true;
      state.shotCharge = Math.min(1, state.shotCharge + dt * 1.45);
    } else if (state.shotCharging) {
      executeShot(state, player, aim.x, aim.y, Math.max(0.28, state.shotCharge), audio);
      state.shotCharging = false;
      state.shotCharge = 0;
      return;
    }

    if (input.consumePass()) {
      state.shotCharging = false;
      state.shotCharge = 0;
      const target = findBestPassTarget(player, teammates, opponents, aim.x, aim.y);
      if (target) executePass(state, player, target, false, audio);
      else executeFreeKickPass(state, player, aim.x, aim.y, false, audio);
      return;
    }

    if (input.consumeThrough()) {
      state.shotCharging = false;
      state.shotCharge = 0;
      const target = findBestPassTarget(player, teammates, opponents, aim.x, aim.y);
      if (target) executePass(state, player, target, true, audio);
      else executeFreeKickPass(state, player, aim.x, aim.y, true, audio);
      return;
    }
  } else {
    state.shotCharging = false;
    state.shotCharge = 0;
    // 无球状态下按传球/射门键触发滑铲逼抢
    if ((input.consumePass() || input.consumeThrough()) && player.tackleCooldown <= 0) {
      attemptTackle(state, player, opponents, audio);
    }
  }
}

function stepAiPlayer(state, player, teammates, opponents, isOwner, hasTeamBall, isChaser, audio, dt) {
  const formId = player.team === 'home' ? state.homeFormation : state.awayFormation;

  if (isOwner) {
    player.aiHoldTimer += dt;
    const action = decideAiAction(player, state, teammates, opponents, state.rng);
    if (action.type === 'shoot') {
      executeShot(state, player, action.dirX, action.dirY, action.power, audio);
      player.aiHoldTimer = 0;
      return;
    }
    if (action.type === 'pass' || action.type === 'through') {
      executePass(state, player, action.target, action.type === 'through', audio);
      player.aiHoldTimer = 0;
      return;
    }
    if (action.type === 'clear') {
      executeShot(state, player, action.dirX, action.dirY, 0.72, audio);
      player.aiHoldTimer = 0;
      return;
    }
    const speed = (action.sprint ? 268 : PHYSICS.dribbleSpeed) * player.speedMod;
    player.vx = action.dirX * speed;
    player.vy = action.dirY * speed;
    player.facing = Math.atan2(action.dirY, action.dirX);
    applyPlayerMotion(player, dt, action.sprint);
    return;
  }

  player.aiHoldTimer = 0;
  let target = getFormationTarget(player, formId, state.ball, hasTeamBall);
  let wantsSprint = false;

  // 门将主动扑救飞向球门的高速来球
  if (player.role === 'GK') {
    const ballHeadingToMyGoal =
      (player.team === 'home' && state.ball.vx < -140 && state.ball.x < PITCH.x + PITCH.penaltyAreaW + 90) ||
      (player.team === 'away' && state.ball.vx > 140 && state.ball.x > PITCH.x + PITCH.w - PITCH.penaltyAreaW - 90);
    if (ballHeadingToMyGoal) {
      const timeToLine = Math.abs((player.x - state.ball.x) / (state.ball.vx || 1));
      const predictedY = state.ball.y + state.ball.vy * Math.min(0.45, timeToLine);
      target = {
        x: player.x,
        y: Math.max(PITCH.cy - PITCH.goalWidth * 0.48, Math.min(PITCH.cy + PITCH.goalWidth * 0.48, predictedY)),
      };
      wantsSprint = true;
      if (Math.abs(target.y - player.y) > 22 && player.diveTimer <= 0) {
        player.diveTimer = 0.45;
        player.diveDirY = Math.sign(target.y - player.y);
      }
    }
  } else if (isChaser && !hasTeamBall) {
    target = { x: state.ball.x + state.ball.vx * 0.14, y: state.ball.y + state.ball.vy * 0.14 };
    wantsSprint = player.stamina > 28;
    const distToBall = Math.hypot(state.ball.x - player.x, state.ball.y - player.y);
    if (distToBall < 36 && player.tackleCooldown <= 0 && state.ball.ownerId) {
      attemptTackle(state, player, opponents, audio);
    }
  } else if (hasTeamBall && player.team === 'home' && state.ball.ownerId) {
    // 进攻队友前插拉出传球空当
    target.x = Math.min(PITCH.x + PITCH.w - 75, target.x + 48);
  }

  const dx = target.x - player.x;
  const dy = target.y - player.y;
  const dist = Math.hypot(dx, dy);
  if (dist > 6) {
    const staminaFactor = player.stamina < PHYSICS.lowStaminaThreshold ? 0.78 : 1.0;
    const maxSpeed = (wantsSprint ? PHYSICS.sprintSpeed * 0.92 : PHYSICS.baseSpeed * 0.92) * player.speedMod * staminaFactor;
    const moveSpeed = Math.min(maxSpeed, dist * 5.2);
    player.vx = (dx / dist) * moveSpeed;
    player.vy = (dy / dist) * moveSpeed;
    player.facing = Math.atan2(dy, dx);
  } else {
    player.vx *= 0.7;
    player.vy *= 0.7;
    player.facing = Math.atan2(state.ball.y - player.y, state.ball.x - player.x);
  }

  applyPlayerMotion(player, dt, wantsSprint && dist > 20);
}

function applyPlayerMotion(player, dt, sprinting) {
  player.x += player.vx * dt;
  player.y += player.vy * dt;

  const pad = PHYSICS.playerRadius + 2;
  player.x = Math.max(PITCH.x + pad, Math.min(PITCH.x + PITCH.w - pad, player.x));
  player.y = Math.max(PITCH.y + pad, Math.min(PITCH.y + PITCH.h - pad, player.y));

  const speed = Math.hypot(player.vx, player.vy);
  if (speed > 15) {
    player.stridePhase += (speed / 70) * dt * 5.5;
  }

  if (sprinting) {
    player.stamina = Math.max(0, player.stamina - PHYSICS.staminaDrain * dt);
  } else {
    const recoverRate = speed < 40 ? PHYSICS.staminaRecover * 1.4 : PHYSICS.staminaRecover;
    player.stamina = Math.min(100, player.stamina + recoverRate * dt);
  }
}

function executePass(state, passer, receiver, isThrough, audio) {
  const lead = isThrough ? 0.42 : 0.22;
  const tx = Math.max(PITCH.x + 20, Math.min(PITCH.x + PITCH.w - 20, receiver.x + receiver.vx * lead));
  const ty = Math.max(PITCH.y + 20, Math.min(PITCH.y + PITCH.h - 20, receiver.y + receiver.vy * lead));
  const dx = tx - passer.x;
  const dy = ty - passer.y;
  const dist = Math.max(1, Math.hypot(dx, dy));
  const baseSpeed = isThrough ? PHYSICS.throughSpeed : PHYSICS.passSpeed;
  const speed = Math.min(baseSpeed, Math.max(360, dist * 1.95));
  const vz = isThrough ? 145 : 32;

  launchBall(state.ball, (dx / dist) * speed, (dy / dist) * speed, vz, 0, passer.team, passer.id);
  passer.kickCooldown = 0.28;
  passer.facing = Math.atan2(dy, dx);
  passer.rating = Math.min(9.9, passer.rating + 0.05);

  if (passer.team === 'home') {
    state.stats.homePasses += 1;
    state.activeHomeId = receiver.id;
  } else {
    state.stats.awayPasses += 1;
  }

  state.lastEventText = `${passer.name} ${isThrough ? 'THREADS THROUGH BALL' : 'PASSES'} TO ${receiver.name}`;
  if (audio) audio.playKick(isThrough ? 0.65 : 0.42);
}

function executeFreeKickPass(state, passer, dirX, dirY, isThrough, audio) {
  const speed = isThrough ? PHYSICS.throughSpeed : PHYSICS.passSpeed;
  const vz = isThrough ? 135 : 28;
  launchBall(state.ball, dirX * speed, dirY * speed, vz, 0, passer.team, passer.id);
  passer.kickCooldown = 0.28;
  if (passer.team === 'home') state.stats.homePasses += 1;
  else state.stats.awayPasses += 1;
  if (audio) audio.playKick(0.5);
}

function executeShot(state, shooter, dirX, dirY, power, audio) {
  const clampedPower = Math.max(0.25, Math.min(1, power));
  const speed = (PHYSICS.shotMinSpeed + (PHYSICS.shotMaxSpeed - PHYSICS.shotMinSpeed) * clampedPower) * shooter.shotMod;
  const vz = 115 + clampedPower * (PHYSICS.shotMaxVz - 115);
  const spin = (shooter.y < PITCH.cy ? 0.55 : -0.55) * clampedPower;

  launchBall(state.ball, dirX * speed, dirY * speed, vz, spin, shooter.team, shooter.id);
  shooter.kickCooldown = 0.38;
  shooter.facing = Math.atan2(dirY, dirX);

  const onTarget = Math.abs(dirY) < 0.65;
  if (shooter.team === 'home') {
    state.stats.homeShots += 1;
    if (onTarget) state.stats.homeOnTarget += 1;
  } else {
    state.stats.awayShots += 1;
    if (onTarget) state.stats.awayOnTarget += 1;
  }

  state.crowdExcitement = Math.min(1, state.crowdExcitement + 0.38);
  state.lastEventText = `RISING STRIKE BY ${shooter.name.toUpperCase()}!`;
  if (audio) audio.playKick(0.85 + clampedPower * 0.15);
}

function attemptTackle(state, tackler, opponents, audio) {
  tackler.tackleCooldown = 0.9;
  const owner = opponents.find((p) => p.id === state.ball.ownerId);
  if (!owner) return;
  const dist = Math.hypot(owner.x - tackler.x, owner.y - tackler.y);
  if (dist < 42) {
    owner.stunTimer = 0.55;
    owner.kickCooldown = 0.45;
    state.ball.ownerId = tackler.id;
    state.ball.lastTouchTeam = tackler.team;
    state.ball.lastTouchPlayerId = tackler.id;
    tackler.rating = Math.min(9.9, tackler.rating + 0.12);
    if (tackler.team === 'home') {
      state.stats.homeTackles += 1;
      state.activeHomeId = tackler.id;
    } else {
      state.stats.awayTackles += 1;
    }
    state.lastEventText = `CLEAN TACKLE BY ${tackler.name.toUpperCase()}!`;
    if (audio) audio.playKick(0.35);
  }
}

function checkBallInterceptionAndSaves(state, audio) {
  if (state.ball.z > 48) return; // 高空吊球越过头顶

  for (const p of state.players) {
    if (p.kickCooldown > 0 || p.stunTimer > 0) continue;
    const reach = p.role === 'GK' ? PHYSICS.playerRadius + PHYSICS.ballRadius + 11 : PHYSICS.playerRadius + PHYSICS.ballRadius + 3;
    const dist = Math.hypot(state.ball.x - p.x, state.ball.y - p.y);
    if (dist <= reach) {
      const ballSpeed = Math.hypot(state.ball.vx, state.ball.vy);
      if (p.role === 'GK' && ballSpeed > 420 && state.ball.lastTouchTeam !== p.team) {
        // 门将飞身托出底线或扑出禁区
        const deflectDir = p.team === 'home' ? 1 : -1;
        launchBall(state.ball, deflectDir * 320, state.rng.range(-210, 210), 120, 0, p.team, p.id);
        p.kickCooldown = 0.35;
        p.rating = Math.min(9.9, p.rating + 0.35);
        state.crowdExcitement = Math.min(1, state.crowdExcitement + 0.5);
        state.lastEventText = `DIVING SAVE BY ${p.name.toUpperCase()}!`;
        if (audio) audio.playKick(0.75);
        return;
      }

      // 接球控球
      state.ball.ownerId = p.id;
      state.ball.lastTouchTeam = p.team;
      state.ball.lastTouchPlayerId = p.id;
      state.ball.vx = 0;
      state.ball.vy = 0;
      state.ball.vz = 0;
      state.ball.z = 0;
      if (p.team === 'home') state.activeHomeId = p.id;
      return;
    }
  }
}

function handleGoalScored(state, team, audio) {
  state.score[team] += 1;
  state.phase = 'goal';
  state.phaseTimer = MATCH_RULES.goalCelebrationSec;
  state.slowMoTimer = 0.75;
  state.cameraShake = 11;
  state.crowdExcitement = 1.0;

  const scorer =
    state.players.find((p) => p.id === state.ball.lastTouchPlayerId && p.team === team) ||
    state.players.find((p) => p.team === team && p.slotIndex === 5);

  if (scorer) {
    scorer.goals += 1;
    scorer.rating = Math.min(9.9, scorer.rating + 0.9);
  }

  const club = team === 'home' ? state.homeClub : state.awayClub;
  const minute = Math.max(1, Math.min(90, Math.round(state.matchClock)));
  state.goalsLog.push({
    team,
    minute,
    scorer: scorer ? scorer.name : club.abbr,
  });

  state.scorerBanner = {
    team,
    clubName: club.name,
    color: club.primary,
    scorerName: scorer ? scorer.name : club.name,
    minute,
  };
  state.bannerTimer = 2.4;
  state.lastEventText = `GOAL! ${scorer ? scorer.name.toUpperCase() : club.name} (${minute}')`;

  // 触发球门后看台彩带粒子爆发
  const burstX = team === 'home' ? PITCH.x + PITCH.w + 18 : PITCH.x - 18;
  spawnGoalConfetti(state, burstX, PITCH.cy, club.primary, club.trim);
  if (audio) {
    audio.playWhistle(false);
    audio.playCrowdRoar(1.0);
  }
}

function spawnGoalConfetti(state, x, y, primary, trim) {
  const colors = [primary, trim, '#ffffff', '#facc15', '#38bdf8'];
  for (let i = 0; i < 65; i++) {
    const angle = state.rng.range(0, Math.PI * 2);
    const speed = state.rng.range(90, 340);
    state.particles.push({
      x: x + state.rng.range(-25, 25),
      y: y + state.rng.range(-70, 70),
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 60,
      size: state.rng.range(4, 8),
      color: state.rng.pick(colors),
      life: state.rng.range(1.1, 2.2),
      maxLife: 2.2,
      rot: state.rng.range(0, Math.PI * 2),
      vrot: state.rng.range(-8, 8),
    });
  }
}

function updateParticles(state, dt) {
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const pt = state.particles[i];
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vy += 220 * dt;
    pt.vx *= 0.96;
    pt.rot += pt.vrot * dt;
    pt.life -= dt;
    if (pt.life <= 0) state.particles.splice(i, 1);
  }
}

function pickChasers(state, team, count) {
  const candidates = state.players
    .filter((p) => p.team === team && p.role !== 'GK' && p.id !== state.activeHomeId)
    .map((p) => ({ id: p.id, d: Math.hypot(p.x - state.ball.x, p.y - state.ball.y) }))
    .sort((a, b) => a.d - b.d);
  return candidates.slice(0, count).map((c) => c.id);
}

function resolvePlayerSeparation(players) {
  const minDist = PHYSICS.playerRadius * 1.95;
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i];
      const b = players[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.01 && dist < minDist) {
        const push = (minDist - dist) * 0.5;
        const nx = dx / dist;
        const ny = dy / dist;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;
      }
    }
  }
}

export function finishMatch(state, audio) {
  state.phase = 'fulltime';
  state.matchClock = 90;
  let mvp = state.players[0];
  for (const p of state.players) {
    if (p.rating > mvp.rating) mvp = p;
  }
  state.mvpName = `${mvp.name} (${mvp.rating.toFixed(1)})`;
  state.lastEventText = `FULL TIME ${state.homeClub.abbr} ${state.score.home} - ${state.score.away} ${state.awayClub.abbr}`;
  if (audio) {
    audio.playWhistle(true);
    audio.playCrowdRoar(0.8);
  }
}

export function formatMatchClock(matchClock, phase) {
  if (phase === 'fulltime') return '90:00';
  const totalSec = Math.floor(matchClock * 60);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function getPossessionPercent(stats) {
  const total = Math.max(0.01, stats.homePossessionSec + stats.awayPossessionSec);
  const home = Math.round((stats.homePossessionSec / total) * 100);
  return { home, away: 100 - home };
}
