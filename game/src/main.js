// 游戏主入口：固定 60Hz 步长主循环、模式管理（快赛/校园杯/点球决胜）与确定性场景初始化

import { CANVAS_WIDTH, CANVAS_HEIGHT, CLUBS, PHYSICS, PITCH } from './config.js';
import { StadiumAudio } from './audio.js';
import { MatchInput } from './input.js';
import { createMatchState, stepMatch, setHomeFormation, finishMatch } from './match.js';
import { createPenaltyState, stepPenaltyShootout } from './penalties.js';
import { loadProfile, createCupRun, getCurrentCupRound, recordMatchReward, unlockClub } from './tournament.js';
import { renderMatchFrame, renderPenaltyFrame } from './renderer.js';

const canvas = document.getElementById('pitch-canvas');
const ctx = canvas.getContext('2d');
canvas.width = CANVAS_WIDTH;
canvas.height = CANVAS_HEIGHT;

const audio = new StadiumAudio();
const input = new MatchInput(canvas);
let profile = loadProfile();

let activeMode = 'quick'; // 'quick' | 'cup' | 'penalties'
let selectedHomeId = 'solaris';
let selectedAwayId = 'harbor';
let cupRun = null;
let matchState = createMatchState(CLUBS[0], CLUBS[1], { mode: 'quick', seed: 20261208 });
let penaltyState = null;
let rewardRecorded = false;
let simTimeSec = 0;

// DOM 控件绑定
const btnQuick = document.getElementById('btn-quick');
const btnCup = document.getElementById('btn-cup');
const btnPen = document.getElementById('btn-penalties');
const btnRestart = document.getElementById('btn-restart');
const btnMute = document.getElementById('btn-mute');
const clubSelect = document.getElementById('club-select');
const pointsBadge = document.getElementById('points-badge');
const cupStatusEl = document.getElementById('cup-status');
const actionModal = document.getElementById('postmatch-bar');
const btnNextCup = document.getElementById('btn-next-cup');
const btnRematch = document.getElementById('btn-rematch');

function getClubById(id) {
  return CLUBS.find((c) => c.id === id) || CLUBS[0];
}

function populateClubSelector() {
  if (!clubSelect) return;
  clubSelect.innerHTML = '';
  for (const club of CLUBS) {
    const unlocked = profile.unlockedClubIds.includes(club.id);
    const opt = document.createElement('option');
    opt.value = club.id;
    opt.textContent = unlocked
      ? `${club.name} (OVR ${club.rating})`
      : `${club.name} [Unlock: ${club.unlockCost} pts]`;
    if (club.id === selectedHomeId) opt.selected = true;
    clubSelect.appendChild(opt);
  }
  updateHeaderBadges();
}

function updateHeaderBadges() {
  if (pointsBadge) {
    pointsBadge.textContent = `PTS ${profile.cupPoints} · CUPS ${profile.cupsWon}`;
  }
  btnQuick?.classList.toggle('primary', activeMode === 'quick');
  btnCup?.classList.toggle('primary', activeMode === 'cup');
  btnPen?.classList.toggle('primary', activeMode === 'penalties');

  if (cupStatusEl) {
    if (activeMode === 'cup' && cupRun) {
      const info = getCurrentCupRound(cupRun);
      cupStatusEl.textContent = cupRun.completed
        ? cupRun.champion
          ? 'CUP CHAMPION!'
          : 'CUP RUN ENDED'
        : `CUP · ${info.roundName}`;
    } else if (activeMode === 'penalties') {
      cupStatusEl.textContent = 'PENALTY SHOOTOUT';
    } else {
      cupStatusEl.textContent = 'QUICK MATCH · 6V6';
    }
  }
}

function startQuickMatch(seed = 20261208) {
  activeMode = 'quick';
  cupRun = null;
  penaltyState = null;
  rewardRecorded = false;
  const home = getClubById(selectedHomeId);
  const away = getClubById(selectedAwayId === selectedHomeId ? 'harbor' : selectedAwayId);
  matchState = createMatchState(home, away, {
    mode: 'quick',
    roundName: 'QUICK MATCH',
    seed,
  });
  hidePostmatchBar();
  updateHeaderBadges();
}

function startCampusCup(seed = 20261210) {
  activeMode = 'cup';
  penaltyState = null;
  rewardRecorded = false;
  cupRun = createCupRun(selectedHomeId);
  launchCurrentCupRound(seed);
}

function launchCurrentCupRound(seed = 20261210) {
  const info = getCurrentCupRound(cupRun);
  rewardRecorded = false;
  matchState = createMatchState(getClubById(selectedHomeId), info.opponent, {
    mode: 'cup',
    roundName: info.roundName,
    awayFormation: info.roundIndex === 2 ? 'press' : 'balanced',
    seed: seed + info.roundIndex * 17,
  });
  hidePostmatchBar();
  updateHeaderBadges();
}

function startPenaltyMode(seed = 20261212) {
  activeMode = 'penalties';
  rewardRecorded = false;
  const home = getClubById(selectedHomeId);
  const away = getClubById(selectedAwayId === selectedHomeId ? 'harbor' : selectedAwayId);
  matchState = createMatchState(home, away, { mode: 'quick', roundName: 'PENALTIES', seed });
  penaltyState = createPenaltyState(home, away, seed);
  hidePostmatchBar();
  updateHeaderBadges();
}

function hidePostmatchBar() {
  if (actionModal) actionModal.classList.add('hidden');
}

function showPostmatchBar(canAdvanceCup) {
  if (!actionModal) return;
  actionModal.classList.remove('hidden');
  if (btnNextCup) {
    btnNextCup.style.display = canAdvanceCup ? 'inline-flex' : 'none';
  }
}

// 绑定 UI 按钮
window.addEventListener('pointerdown', () => audio.unlock(), { once: true });
window.addEventListener('keydown', () => audio.unlock(), { once: true });

btnQuick?.addEventListener('click', () => startQuickMatch(20261208));
btnCup?.addEventListener('click', () => startCampusCup(20261210));
btnPen?.addEventListener('click', () => startPenaltyMode(20261212));
btnRestart?.addEventListener('click', () => {
  if (activeMode === 'cup' && cupRun) launchCurrentCupRound(20261215);
  else if (activeMode === 'penalties') startPenaltyMode(20261216);
  else startQuickMatch(20261217);
});
btnMute?.addEventListener('click', () => {
  const muted = audio.toggleMute();
  btnMute.textContent = muted ? 'AUDIO: OFF' : 'AUDIO: ON';
});
btnRematch?.addEventListener('click', () => {
  if (activeMode === 'cup') startCampusCup(20261218);
  else if (activeMode === 'penalties') startPenaltyMode(20261219);
  else startQuickMatch(20261220);
});
btnNextCup?.addEventListener('click', () => {
  if (cupRun && !cupRun.completed) launchCurrentCupRound(20261221);
});

clubSelect?.addEventListener('change', () => {
  const id = clubSelect.value;
  if (!profile.unlockedClubIds.includes(id)) {
    const ok = unlockClub(profile, id);
    if (!ok) {
      clubSelect.value = selectedHomeId;
      return;
    }
  }
  selectedHomeId = id;
  populateClubSelector();
  startQuickMatch(20261208);
});

// 确定性实机演示场景（通过真实引擎步进生成，便于回归测试与实机截图）
function applyDeterministicSceneIfRequested() {
  const params = new URLSearchParams(window.location.search);
  const scene = params.get('scene');
  if (!scene) return false;

  const dummyInput = {
    getMoveVector: () => ({ x: 0.72, y: -0.18 }),
    getAimDirection: () => ({ x: 0.96, y: -0.22 }),
    isSprinting: () => true,
    isShootHeld: () => false,
    isPressing: () => true,
    consumePass: () => false,
    consumeThrough: () => false,
    consumeSwitch: () => false,
    consumeFormation: () => null,
  };

  if (scene === 'action') {
    startQuickMatch(101);
    setHomeFormation(matchState, 'press');
    for (let i = 0; i < 110; i++) stepMatch(matchState, dummyInput, null, PHYSICS.fixedDt);
    matchState.half = 2;
    matchState.elapsedHalfSec = 38.6;
    matchState.matchClock = 68.2;
    matchState.score = { home: 2, away: 1 };
    matchState.stats.homeShots = 7;
    matchState.stats.homeOnTarget = 5;
    matchState.stats.awayShots = 4;
    matchState.stats.awayOnTarget = 2;
    matchState.stats.homePasses = 24;
    matchState.stats.awayPasses = 18;
    matchState.stats.homePossessionSec = 57;
    matchState.stats.awayPossessionSec = 43;
    matchState.lastEventText = 'ALVAREZ THROUGH BALL TO MORALES — HIGH PRESS';
    // 在禁区前沿展现极具层次感的直塞与起球推进
    const striker = matchState.players.find((p) => p.id === 'home-5');
    if (striker) {
      striker.x = PITCH.cx + 215;
      striker.y = PITCH.cy - 42;
      striker.facing = 0.14;
      striker.stamina = 76;
      matchState.ball.ownerId = null;
      matchState.ball.x = striker.x + 88;
      matchState.ball.y = striker.y + 18;
      matchState.ball.z = 26;
      matchState.ball.vx = 540;
      matchState.ball.vy = 60;
      matchState.ball.trail = [
        { x: striker.x - 108, y: striker.y + 44, z: 2 },
        { x: striker.x - 52, y: striker.y + 28, z: 12 },
        { x: striker.x + 12, y: striker.y + 14, z: 21 },
        { x: striker.x + 88, y: striker.y + 18, z: 26 },
      ];
      matchState.activeHomeId = striker.id;
      matchState.shotCharging = true;
      matchState.shotCharge = 0.72;
    }
    simTimeSec = 14.2;
    renderMatchFrame(ctx, matchState, simTimeSec);
    return true;
  }

  if (scene === 'goal') {
    startCampusCup(202);
    for (let i = 0; i < 220; i++) stepMatch(matchState, dummyInput, null, PHYSICS.fixedDt);
    matchState.half = 2;
    matchState.matchClock = 76.4;
    matchState.score = { home: 3, away: 1 };
    matchState.stats.homeShots = 9;
    matchState.stats.homeOnTarget = 6;
    matchState.stats.awayShots = 5;
    matchState.stats.homePasses = 29;
    matchState.stats.awayPasses = 21;
    matchState.stats.homePossessionSec = 58;
    matchState.stats.awayPossessionSec = 42;
    matchState.ball.ownerId = null;
    matchState.ball.x = PITCH.x + PITCH.w + 22;
    matchState.ball.y = PITCH.cy - 28;
    matchState.ball.z = 36;
    matchState.ball.trail = [
      { x: PITCH.x + PITCH.w - 145, y: PITCH.cy + 14, z: 6 },
      { x: PITCH.x + PITCH.w - 92, y: PITCH.cy + 1, z: 24 },
      { x: PITCH.x + PITCH.w - 38, y: PITCH.cy - 14, z: 38 },
      { x: PITCH.x + PITCH.w + 22, y: PITCH.cy - 28, z: 36 },
    ];
    matchState.netRipple.right = 0.92;
    matchState.crowdExcitement = 1.0;
    const awayGk = matchState.players.find((p) => p.team === 'away' && p.role === 'GK');
    if (awayGk) {
      awayGk.x = PITCH.x + PITCH.w - 22;
      awayGk.y = PITCH.cy - 12;
      awayGk.diveTimer = 0.4;
      awayGk.diveDirY = -1;
    }
    matchState.scorerBanner = {
      team: 'home',
      clubName: matchState.homeClub.name,
      color: matchState.homeClub.primary,
      scorerName: 'D. Morales',
      minute: 76,
    };
    matchState.bannerTimer = 2.0;
    matchState.lastEventText = 'GOAL! D. MORALES TOP-CORNER RISING STRIKE (76\')';
    // 生成彩带粒子
    for (let i = 0; i < 48; i++) {
      matchState.particles.push({
        x: PITCH.x + PITCH.w - 20 + ((i * 37) % 90) - 45,
        y: PITCH.cy - 95 + ((i * 53) % 190),
        vx: 0,
        vy: 0,
        size: 6,
        color: ['#f59e0b', '#fef3c7', '#ffffff', '#38bdf8', '#22c55e'][i % 5],
        life: 1.6,
        maxLife: 2.0,
        rot: i * 0.4,
        vrot: 0,
      });
    }
    simTimeSec = 22.8;
    renderMatchFrame(ctx, matchState, simTimeSec);
    return true;
  }

  if (scene === 'penalties') {
    startPenaltyMode(303);
    penaltyState.round = 4;
    penaltyState.homeLog = [true, true, false];
    penaltyState.awayLog = [true, false, true];
    penaltyState.score = { home: 2, away: 2 };
    penaltyState.phase = 'charge';
    penaltyState.aimY = -0.68;
    penaltyState.power = 0.78;
    penaltyState.banner = 'ROUND 4 SUDDEN PRESSURE — AIM TOP CORNER & RELEASE SPACE';
    simTimeSec = 9.4;
    renderPenaltyFrame(ctx, penaltyState, matchState, simTimeSec);
    return true;
  }

  if (scene === 'fulltime') {
    startCampusCup(404);
    for (let i = 0; i < 180; i++) stepMatch(matchState, dummyInput, null, PHYSICS.fixedDt);
    matchState.score = { home: 3, away: 2 };
    matchState.stats.homeShots = 11;
    matchState.stats.homeOnTarget = 7;
    matchState.stats.awayShots = 7;
    matchState.stats.awayOnTarget = 4;
    matchState.stats.homePasses = 36;
    matchState.stats.awayPasses = 28;
    matchState.stats.homeTackles = 8;
    matchState.stats.awayTackles = 6;
    matchState.stats.homePossessionSec = 56;
    matchState.stats.awayPossessionSec = 44;
    const mvpPlayer = matchState.players.find((p) => p.id === 'home-5');
    if (mvpPlayer) mvpPlayer.rating = 9.2;
    finishMatch(matchState, null);
    showPostmatchBar(true);
    simTimeSec = 31.0;
    renderMatchFrame(ctx, matchState, simTimeSec);
    return true;
  }

  return false;
}

// 主循环
populateClubSelector();
const isFrozenScene = applyDeterministicSceneIfRequested();

let lastFrameMs = performance.now();
let accumulator = 0;

function tick(nowMs) {
  const frameDt = Math.min(0.05, (nowMs - lastFrameMs) / 1000);
  lastFrameMs = nowMs;
  accumulator += frameDt;

  while (accumulator >= PHYSICS.fixedDt) {
    simTimeSec += PHYSICS.fixedDt;
    if (activeMode === 'penalties' && penaltyState) {
      stepPenaltyShootout(penaltyState, input, audio, PHYSICS.fixedDt);
      if (penaltyState.phase === 'finished' && !rewardRecorded) {
        rewardRecorded = true;
        recordMatchReward(profile, penaltyState.score.home, penaltyState.score.away, null);
        populateClubSelector();
        showPostmatchBar(false);
      }
    } else {
      stepMatch(matchState, input, audio, PHYSICS.fixedDt);
      if (matchState.phase === 'fulltime' && !rewardRecorded) {
        rewardRecorded = true;
        recordMatchReward(profile, matchState.score.home, matchState.score.away, cupRun);
        populateClubSelector();
        showPostmatchBar(Boolean(cupRun && !cupRun.completed));
      }
    }
    accumulator -= PHYSICS.fixedDt;
  }

  if (activeMode === 'penalties' && penaltyState) {
    renderPenaltyFrame(ctx, penaltyState, matchState, simTimeSec);
  } else {
    renderMatchFrame(ctx, matchState, simTimeSec);
  }

  requestAnimationFrame(tick);
}

if (!isFrozenScene) {
  requestAnimationFrame(tick);
}
