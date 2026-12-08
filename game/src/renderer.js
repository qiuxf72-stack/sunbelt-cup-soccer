// Canvas 2D 体育转播级渲染器：草皮球场、立体球门网、2.5D 足球投影、球员动画、观众反应与广播级比分牌

import { CANVAS_WIDTH, CANVAS_HEIGHT, PITCH, PHYSICS, FORMATIONS } from './config.js';
import { formatMatchClock, getPossessionPercent } from './match.js';

export function renderMatchFrame(ctx, state, timeSec) {
  ctx.save();

  // 进球或中柱时轻微镜头震动
  if (state.cameraShake > 0.2) {
    const sx = Math.sin(timeSec * 52) * state.cameraShake * 0.55;
    const sy = Math.cos(timeSec * 44) * state.cameraShake * 0.45;
    ctx.translate(sx, sy);
  }

  drawStadiumSurround(ctx);
  drawCrowd(ctx, state.crowd, timeSec, state.crowdExcitement);
  drawPitchAndMarkings(ctx);
  drawGoal(ctx, 'left', state.netRipple.left, timeSec);
  drawGoal(ctx, 'right', state.netRipple.right, timeSec);

  // 传球目标指引与射门尾迹
  drawBallTrail(ctx, state.ball);

  // 按 Y 坐标排序绘制球员，获得自然前后遮挡
  const sortedPlayers = [...state.players].sort((a, b) => a.y - b.y);
  for (const p of sortedPlayers) {
    const isControlled = p.id === state.activeHomeId;
    const isOwner = p.id === state.ball.ownerId;
    const club = p.team === 'home' ? state.homeClub : state.awayClub;
    drawPlayer(ctx, p, club, isControlled, isOwner, state.shotCharging && isControlled ? state.shotCharge : 0);
  }

  drawBall(ctx, state.ball);
  drawParticles(ctx, state.particles);

  ctx.restore();

  // 顶层转播 HUD（不受镜头震动影响）
  drawBroadcastScoreboard(ctx, state);
  drawBottomTacticalBar(ctx, state);
  drawTacticalMinimap(ctx, state);

  if (state.bannerTimer > 0 && state.scorerBanner) {
    drawGoalBanner(ctx, state.scorerBanner, state.bannerTimer);
  }

  if (state.phase === 'fulltime') {
    drawFulltimeOverlay(ctx, state);
  }
}

export function renderPenaltyFrame(ctx, pen, baseMatch, timeSec) {
  ctx.save();
  drawStadiumSurround(ctx);
  drawCrowd(ctx, baseMatch.crowd, timeSec, pen.phase === 'result' ? 0.95 : 0.42);
  drawPitchAndMarkings(ctx);
  drawGoal(ctx, 'left', 0, timeSec);
  drawGoal(ctx, 'right', pen.phase === 'result' ? 0.65 : 0, timeSec);

  // 两侧中圈附近站着两队等待点球的队员（确保任何截图都能清楚看到两支完整球队）
  drawPenaltyBenchSquads(ctx, pen.homeClub, pen.awayClub);

  // 点球手与门将
  const kickerClub = pen.turn === 'home' ? pen.homeClub : pen.awayClub;
  const keeperClub = pen.turn === 'home' ? pen.awayClub : pen.homeClub;
  const spotX = PITCH.x + PITCH.w - PITCH.penaltySpotDist;

  const kicker = {
    x: spotX - 30,
    y: PITCH.cy + 4,
    facing: 0,
    role: 'ST',
    number: 9,
    stamina: 92,
    stridePhase: timeSec * 2,
    diveTimer: 0,
    diveDirY: 0,
    name: kickerClub.roster[5],
  };
  const keeper = {
    x: PITCH.x + PITCH.w - 16,
    y: pen.keeperY,
    facing: Math.PI,
    role: 'GK',
    number: 1,
    stamina: 96,
    stridePhase: 0,
    diveTimer: pen.phase === 'flight' || pen.phase === 'result' ? 0.4 : 0,
    diveDirY: pen.keeperDive,
    name: keeperClub.roster[0],
  };

  // 瞄准弧线与射门力度条
  if (pen.phase === 'aim' || pen.phase === 'charge') {
    const targetY = PITCH.cy + pen.aimY * (PITCH.goalWidth * 0.44);
    ctx.save();
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.92)';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(spotX, PITCH.cy);
    ctx.lineTo(PITCH.x + PITCH.w - 6, targetY);
    ctx.stroke();
    ctx.setLineDash([]);

    // 靶心准星
    ctx.beginPath();
    ctx.arc(PITCH.x + PITCH.w - 6, targetY, 11, 0, Math.PI * 2);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();

    // 力度条
    const barX = spotX - 58;
    const barY = PITCH.cy + 36;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    roundRect(ctx, barX, barY, 116, 14, 7);
    ctx.fill();
    const grad = ctx.createLinearGradient(barX, 0, barX + 116, 0);
    grad.addColorStop(0, '#22c55e');
    grad.addColorStop(0.65, '#facc15');
    grad.addColorStop(1, '#ef4444');
    ctx.fillStyle = grad;
    roundRect(ctx, barX + 2, barY + 2, 112 * pen.power, 10, 5);
    ctx.fill();
  }

  drawBallTrail(ctx, pen.ball);
  drawPlayer(ctx, kicker, kickerClub, pen.turn === 'home', false, 0);
  drawPlayer(ctx, keeper, keeperClub, pen.turn === 'away', false, 0);
  drawBall(ctx, pen.ball);
  ctx.restore();

  // 点球模式专用顶部转播比分牌（同样显示两队、比分、点球轮次时钟与5轮点球点）
  drawPenaltyScoreboard(ctx, pen);
}

function drawStadiumSurround(ctx) {
  const bg = ctx.createLinearGradient(0, 0, 0, CANVAS_HEIGHT);
  bg.addColorStop(0, '#0f172a');
  bg.addColorStop(0.18, '#1e293b');
  bg.addColorStop(0.84, '#1e293b');
  bg.addColorStop(1, '#0f172a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  // 球场外圈跑道缓冲区
  ctx.fillStyle = '#14532d';
  roundRect(ctx, PITCH.x - 24, PITCH.y - 16, PITCH.w + 48, PITCH.h + 32, 14);
  ctx.fill();

  // 顶部与底部场边广告挡板
  drawAdBoards(ctx, PITCH.y - 14);
  drawAdBoards(ctx, PITCH.y + PITCH.h + 4);
}

function drawAdBoards(ctx, y) {
  const labels = ['SUNBELT CUP', 'CAMPUS LEAGUE', 'FAIR PLAY', 'MATCHDAY LIVE', 'SUNBELT CUP', '6V6 ARENA'];
  const segW = PITCH.w / labels.length;
  for (let i = 0; i < labels.length; i++) {
    const x = PITCH.x + i * segW;
    ctx.fillStyle = i % 2 === 0 ? '#0f172a' : '#1d4ed8';
    ctx.fillRect(x + 2, y, segW - 4, 10);
    ctx.fillStyle = i % 2 === 0 ? '#facc15' : '#e0f2fe';
    ctx.font = '700 7.5px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(labels[i], x + segW / 2, y + 5.5);
  }
}

function drawCrowd(ctx, spectators, timeSec, excitement) {
  // 看台台阶底色
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(PITCH.x - 10, 62, PITCH.w + 20, 44);
  ctx.fillRect(PITCH.x - 10, PITCH.y + PITCH.h + 18, PITCH.w + 20, 46);

  for (const s of spectators) {
    const bounceAmp = 1.2 + excitement * 6.5;
    const bounce = Math.abs(Math.sin(timeSec * (3.5 + excitement * 7.5) + s.phase)) * bounceAmp;
    const y = s.y - bounce;
    ctx.fillStyle = s.color;
    ctx.beginPath();
    ctx.arc(s.x, y, 4.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.arc(s.x, y - 4.2, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPitchAndMarkings(ctx) {
  // 交替深浅草皮割草条纹
  const stripes = 12;
  const stripeW = PITCH.w / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#2e8b47' : '#277a3e';
    ctx.fillRect(PITCH.x + i * stripeW, PITCH.y, stripeW + 0.5, PITCH.h);
  }

  // 午后柔和阳光高光
  const sun = ctx.createRadialGradient(PITCH.cx, PITCH.cy - 40, 80, PITCH.cx, PITCH.cy, 620);
  sun.addColorStop(0, 'rgba(254, 249, 195, 0.10)');
  sun.addColorStop(1, 'rgba(0, 0, 0, 0.14)');
  ctx.fillStyle = sun;
  ctx.fillRect(PITCH.x, PITCH.y, PITCH.w, PITCH.h);

  // 清晰白色球场标线
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.lineWidth = 2.6;

  // 外边线
  ctx.strokeRect(PITCH.x, PITCH.y, PITCH.w, PITCH.h);

  // 中线与中圈
  ctx.beginPath();
  ctx.moveTo(PITCH.cx, PITCH.y);
  ctx.lineTo(PITCH.cx, PITCH.y + PITCH.h);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(PITCH.cx, PITCH.cy, PITCH.centerCircleR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(PITCH.cx, PITCH.cy, 4.2, 0, Math.PI * 2);
  ctx.fill();

  // 左右大禁区与小禁区
  const penY = PITCH.cy - PITCH.penaltyAreaH / 2;
  const goalAreaY = PITCH.cy - PITCH.goalAreaH / 2;
  ctx.strokeRect(PITCH.x, penY, PITCH.penaltyAreaW, PITCH.penaltyAreaH);
  ctx.strokeRect(PITCH.x, goalAreaY, PITCH.goalAreaW, PITCH.goalAreaH);

  ctx.strokeRect(PITCH.x + PITCH.w - PITCH.penaltyAreaW, penY, PITCH.penaltyAreaW, PITCH.penaltyAreaH);
  ctx.strokeRect(PITCH.x + PITCH.w - PITCH.goalAreaW, goalAreaY, PITCH.goalAreaW, PITCH.goalAreaH);

  // 左右点球点与禁区弧
  const leftSpotX = PITCH.x + PITCH.penaltySpotDist;
  const rightSpotX = PITCH.x + PITCH.w - PITCH.penaltySpotDist;
  ctx.beginPath();
  ctx.arc(leftSpotX, PITCH.cy, 3.6, 0, Math.PI * 2);
  ctx.arc(rightSpotX, PITCH.cy, 3.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(leftSpotX, PITCH.cy, 58, -0.72, 0.72);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(rightSpotX, PITCH.cy, 58, Math.PI - 0.72, Math.PI + 0.72);
  ctx.stroke();

  // 四个角球弧与角旗
  const r = PITCH.cornerArcR;
  const corners = [
    { x: PITCH.x, y: PITCH.y, s: 0, e: Math.PI / 2 },
    { x: PITCH.x + PITCH.w, y: PITCH.y, s: Math.PI / 2, e: Math.PI },
    { x: PITCH.x + PITCH.w, y: PITCH.y + PITCH.h, s: Math.PI, e: Math.PI * 1.5 },
    { x: PITCH.x, y: PITCH.y + PITCH.h, s: Math.PI * 1.5, e: Math.PI * 2 },
  ];
  for (const c of corners) {
    ctx.beginPath();
    ctx.arc(c.x, c.y, r, c.s, c.e);
    ctx.stroke();
    ctx.fillStyle = '#facc15';
    ctx.fillRect(c.x - 2, c.y - 10, 4, 10);
  }
}

function drawGoal(ctx, side, ripple, timeSec) {
  const isLeft = side === 'left';
  const lineX = isLeft ? PITCH.x : PITCH.x + PITCH.w;
  const backX = isLeft ? lineX - PITCH.goalDepth : lineX + PITCH.goalDepth;
  const topY = PITCH.cy - PITCH.goalWidth / 2;
  const botY = PITCH.cy + PITCH.goalWidth / 2;

  ctx.save();
  // 球门内部草地阴影
  ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
  ctx.fillRect(Math.min(lineX, backX), topY, PITCH.goalDepth, PITCH.goalWidth);

  // 动态球网网格
  ctx.strokeStyle = 'rgba(241, 245, 249, 0.52)';
  ctx.lineWidth = 1.2;
  const wave = ripple * Math.sin(timeSec * 28) * 7;

  for (let y = topY; y <= botY; y += 12) {
    ctx.beginPath();
    ctx.moveTo(lineX, y);
    ctx.quadraticCurveTo((lineX + backX) / 2 + wave, y, backX + wave * 0.6, y);
    ctx.stroke();
  }
  const steps = 4;
  for (let i = 1; i <= steps; i++) {
    const gx = lineX + ((backX - lineX) * i) / steps + wave * (i / steps);
    ctx.beginPath();
    ctx.moveTo(gx, topY);
    ctx.lineTo(gx, botY);
    ctx.stroke();
  }

  // 白色球门框架与立柱高光
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.moveTo(lineX, topY);
  ctx.lineTo(backX, topY);
  ctx.lineTo(backX, botY);
  ctx.lineTo(lineX, botY);
  ctx.stroke();

  // 立柱端点
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(lineX, topY, 5, 0, Math.PI * 2);
  ctx.arc(lineX, botY, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawPlayer(ctx, p, club, isControlled, isOwner, shotCharge) {
  ctx.save();
  ctx.translate(p.x, p.y);

  // 脚下投影
  ctx.fillStyle = 'rgba(0, 0, 0, 0.30)';
  ctx.beginPath();
  ctx.ellipse(0, 10, 14, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  // 操控者脚下亮色光环 + 体力弧
  if (isControlled) {
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, 0, PHYSICS.playerRadius + 6, 0, Math.PI * 2);
    ctx.stroke();

    // 体力环
    const stamRatio = Math.max(0, Math.min(1, p.stamina / 100));
    ctx.strokeStyle = stamRatio < 0.25 ? '#ef4444' : '#4ade80';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(0, 0, PHYSICS.playerRadius + 10, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * stamRatio);
    ctx.stroke();

    // 蓄力射门条
    if (shotCharge > 0.02) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      roundRect(ctx, -20, -34, 40, 7, 3);
      ctx.fill();
      ctx.fillStyle = shotCharge > 0.8 ? '#ef4444' : '#facc15';
      roundRect(ctx, -19, -33, 38 * shotCharge, 5, 2);
      ctx.fill();
    }
  } else if (isOwner) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, PHYSICS.playerRadius + 4, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 门将扑救时横向伸展姿态
  if (p.diveTimer > 0 && p.role === 'GK') {
    ctx.rotate(p.diveDirY * 0.45);
  }

  // 摆动的双脚
  const stride = Math.sin(p.stridePhase) * 5;
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(Math.cos(p.facing + 0.5) * 9 + stride * 0.4, Math.sin(p.facing + 0.5) * 9, 4.2, 0, Math.PI * 2);
  ctx.arc(Math.cos(p.facing - 0.5) * 9 - stride * 0.4, Math.sin(p.facing - 0.5) * 9, 4.2, 0, Math.PI * 2);
  ctx.fill();

  // 球衣主体
  const jerseyColor = p.role === 'GK' ? club.gkColor : club.primary;
  ctx.fillStyle = jerseyColor;
  ctx.beginPath();
  ctx.arc(0, 0, PHYSICS.playerRadius, 0, Math.PI * 2);
  ctx.fill();

  // 球衣肩部装饰环与边线
  ctx.strokeStyle = club.secondary;
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // 朝向鼻尖/前胸指示
  ctx.fillStyle = club.trim;
  ctx.beginPath();
  ctx.arc(Math.cos(p.facing) * 10, Math.sin(p.facing) * 10, 3.4, 0, Math.PI * 2);
  ctx.fill();

  // 背号
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 11px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(p.number), 0, 0.5);

  // 受控球员头顶名字标签
  if (isControlled) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    roundRect(ctx, -34, 18, 68, 15, 4);
    ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.font = '700 9.5px system-ui, -apple-system, sans-serif';
    ctx.fillText(p.name, 0, 26);
  }

  ctx.restore();
}

function drawBallTrail(ctx, ball) {
  if (!ball.trail || ball.trail.length < 2) return;
  ctx.save();
  for (let i = 1; i < ball.trail.length; i++) {
    const prev = ball.trail[i - 1];
    const curr = ball.trail[i];
    const alpha = (i / ball.trail.length) * 0.65;
    ctx.strokeStyle = curr.z > 14 ? `rgba(250, 204, 21, ${alpha})` : `rgba(255, 255, 255, ${alpha})`;
    ctx.lineWidth = 2.5 + (i / ball.trail.length) * 4.5;
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y - prev.z * 0.52);
    ctx.lineTo(curr.x, curr.y - curr.z * 0.52);
    ctx.stroke();
  }
  ctx.restore();
}

function drawBall(ctx, ball) {
  const elev = ball.z * 0.52;
  const scale = 1 + Math.min(0.65, ball.z / 135);
  const r = PHYSICS.ballRadius * scale;

  ctx.save();
  // 地面影子（球升高时影子变小变淡并留在草坪上，清晰表现起球高度）
  const shadowScale = Math.max(0.45, 1 - ball.z / 210);
  ctx.fillStyle = `rgba(0, 0, 0, ${0.36 * shadowScale})`;
  ctx.beginPath();
  ctx.ellipse(ball.x, ball.y + 4, PHYSICS.ballRadius * 1.15 * shadowScale, PHYSICS.ballRadius * 0.65 * shadowScale, 0, 0, Math.PI * 2);
  ctx.fill();

  // 球体本身
  const bx = ball.x;
  const by = ball.y - elev;
  ctx.translate(bx, by);

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();

  // 经典五边形旋转花纹，高速运动时依然极具辨识度
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.fillStyle = '#1e293b';
  const a = ball.rollAngle || 0;
  ctx.beginPath();
  ctx.arc(Math.cos(a) * r * 0.38, Math.sin(a) * r * 0.38, r * 0.32, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(Math.cos(a + 2.2) * r * 0.62, Math.sin(a + 2.2) * r * 0.62, r * 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawParticles(ctx, particles) {
  for (const pt of particles) {
    ctx.save();
    ctx.translate(pt.x, pt.y);
    ctx.rotate(pt.rot);
    ctx.globalAlpha = Math.max(0, Math.min(1, pt.life / pt.maxLife));
    ctx.fillStyle = pt.color;
    ctx.fillRect(-pt.size / 2, -pt.size / 3, pt.size, pt.size * 0.65);
    ctx.restore();
  }
}

function drawBroadcastScoreboard(ctx, state) {
  const poss = getPossessionPercent(state.stats);
  const clockStr = formatMatchClock(state.matchClock, state.phase);
  const halfLabel = state.phase === 'fulltime' ? 'FT' : state.half === 1 ? '1ST' : '2ND';

  // 顶部中央转播级主比分牌
  const boxW = 620;
  const boxH = 48;
  const boxX = (CANVAS_WIDTH - boxW) / 2;
  const boxY = 10;

  ctx.save();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
  roundRect(ctx, boxX, boxY, boxW, boxH, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // 主队色条与队名
  ctx.fillStyle = state.homeClub.primary;
  roundRect(ctx, boxX + 8, boxY + 8, 10, 32, 4);
  ctx.fill();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 15px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(state.homeClub.name.toUpperCase(), boxX + 26, boxY + 18);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 10.5px system-ui, -apple-system, sans-serif';
  ctx.fillText(`SHOTS ${state.stats.homeShots} · POSS ${poss.home}%`, boxX + 26, boxY + 35);

  // 中央比分与时钟胶囊
  ctx.fillStyle = '#1e293b';
  roundRect(ctx, boxX + 216, boxY + 5, 188, 38, 8);
  ctx.fill();

  ctx.fillStyle = '#facc15';
  ctx.font = '900 24px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${state.score.home}  -  ${state.score.away}`, boxX + 310, boxY + 20);

  ctx.fillStyle = '#38bdf8';
  ctx.font = '800 11px system-ui, -apple-system, sans-serif';
  ctx.fillText(`${halfLabel}  ${clockStr}  ·  ${state.roundName}`, boxX + 310, boxY + 37);

  // 客队色条与队名
  ctx.fillStyle = state.awayClub.primary;
  roundRect(ctx, boxX + boxW - 18, boxY + 8, 10, 32, 4);
  ctx.fill();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 15px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(state.awayClub.name.toUpperCase(), boxX + boxW - 26, boxY + 18);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 10.5px system-ui, -apple-system, sans-serif';
  ctx.fillText(`POSS ${poss.away}% · SHOTS ${state.stats.awayShots}`, boxX + boxW - 26, boxY + 35);

  // 左上角当前战术指示牌
  const form = FORMATIONS[state.homeFormation] || FORMATIONS.balanced;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  roundRect(ctx, 18, 14, 240, 38, 8);
  ctx.fill();
  ctx.fillStyle = '#facc15';
  ctx.font = '800 11px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`TACTIC [1-3]: ${form.name}`, 30, 27);
  ctx.fillStyle = state.pressingActive ? '#4ade80' : '#cbd5e1';
  ctx.font = '600 10px system-ui, -apple-system, sans-serif';
  ctx.fillText(state.pressingActive ? 'TEAM PRESSING: ACTIVE [E]' : 'PRESS [E] · SWITCH [Q] · SPRINT [SHIFT]', 30, 42);

  ctx.restore();
}

function drawBottomTacticalBar(ctx, state) {
  ctx.save();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  roundRect(ctx, 18, CANVAS_HEIGHT - 38, 1020, 28, 7);
  ctx.fill();

  ctx.fillStyle = '#38bdf8';
  ctx.font = '800 11px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('LIVE:', 30, CANVAS_HEIGHT - 24);

  const eventMsg = state.lastEventText.length > 52
    ? `${state.lastEventText.slice(0, 49)}...`
    : state.lastEventText;
  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 11px system-ui, -apple-system, sans-serif';
  ctx.fillText(eventMsg, 68, CANVAS_HEIGHT - 24);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 10.5px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('WASD Move · J/Click Pass · K/RClick Through · Hold Space Shot', 1024, CANVAS_HEIGHT - 24);
  ctx.restore();
}

function drawTacticalMinimap(ctx, state) {
  const mw = 172;
  const mh = 84;
  const mx = CANVAS_WIDTH - mw - 20;
  const my = CANVAS_HEIGHT - mh - 12;

  ctx.save();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  roundRect(ctx, mx - 5, my - 5, mw + 10, mh + 10, 8);
  ctx.fill();

  ctx.fillStyle = '#15803d';
  ctx.fillRect(mx, my, mw, mh);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
  ctx.lineWidth = 1;
  ctx.strokeRect(mx, my, mw, mh);
  ctx.beginPath();
  ctx.moveTo(mx + mw / 2, my);
  ctx.lineTo(mx + mw / 2, my + mh);
  ctx.stroke();

  for (const p of state.players) {
    const px = mx + ((p.x - PITCH.x) / PITCH.w) * mw;
    const py = my + ((p.y - PITCH.y) / PITCH.h) * mh;
    ctx.fillStyle = p.team === 'home' ? state.homeClub.primary : state.awayClub.primary;
    ctx.beginPath();
    ctx.arc(px, py, p.id === state.activeHomeId ? 4 : 3, 0, Math.PI * 2);
    ctx.fill();
  }

  const bx = mx + ((state.ball.x - PITCH.x) / PITCH.w) * mw;
  const by = my + ((state.ball.y - PITCH.y) / PITCH.h) * mh;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(bx, by, 2.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawGoalBanner(ctx, banner, timer) {
  const alpha = Math.min(1, timer * 1.4);
  ctx.save();
  ctx.globalAlpha = alpha;
  const bw = 440;
  const bh = 74;
  const bx = (CANVAS_WIDTH - bw) / 2;
  const by = 148;

  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  roundRect(ctx, bx, by, bw, bh, 12);
  ctx.fill();
  ctx.strokeStyle = banner.color;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#facc15';
  ctx.font = '900 30px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('GOAL!', CANVAS_WIDTH / 2, by + 27);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 14px system-ui, -apple-system, sans-serif';
  ctx.fillText(`${banner.clubName.toUpperCase()} · ${banner.scorerName} (${banner.minute}')`, CANVAS_WIDTH / 2, by + 54);
  ctx.restore();
}

function drawFulltimeOverlay(ctx, state) {
  const poss = getPossessionPercent(state.stats);
  const cw = 470;
  const ch = 228;
  const cx = (CANVAS_WIDTH - cw) / 2;
  const cy = PITCH.cy - ch / 2 + 12;

  ctx.save();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
  roundRect(ctx, cx, cy, cw, ch, 14);
  ctx.fill();
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  ctx.fillStyle = '#facc15';
  ctx.font = '900 22px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('FULL TIME — MATCH SUMMARY', CANVAS_WIDTH / 2, cy + 30);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 32px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    `${state.homeClub.abbr}  ${state.score.home}  -  ${state.score.away}  ${state.awayClub.abbr}`,
    CANVAS_WIDTH / 2,
    cy + 72,
  );

  const rows = [
    ['SHOTS (ON TARGET)', `${state.stats.homeShots} (${state.stats.homeOnTarget})`, `${state.stats.awayShots} (${state.stats.awayOnTarget})`],
    ['POSSESSION', `${poss.home}%`, `${poss.away}%`],
    ['PASSES COMPLETED', `${state.stats.homePasses}`, `${state.stats.awayPasses}`],
    ['CLEAN TACKLES', `${state.stats.homeTackles}`, `${state.stats.awayTackles}`],
  ];

  ctx.font = '700 13px system-ui, -apple-system, sans-serif';
  rows.forEach((row, idx) => {
    const ry = cy + 110 + idx * 24;
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'left';
    ctx.fillText(row[1], cx + 38, ry);
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ctx.fillText(row[0], CANVAS_WIDTH / 2, ry);
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'right';
    ctx.fillText(row[2], cx + cw - 38, ry);
  });

  ctx.fillStyle = '#38bdf8';
  ctx.textAlign = 'center';
  ctx.font = '800 13px system-ui, -apple-system, sans-serif';
  ctx.fillText(`MAN OF THE MATCH: ${state.mvpName}`, CANVAS_WIDTH / 2, cy + ch - 18);
  ctx.restore();
}

function drawPenaltyBenchSquads(ctx, homeClub, awayClub) {
  for (let i = 0; i < 5; i++) {
    const hp = {
      x: PITCH.cx - 32 - i * 24,
      y: PITCH.cy - 92 + (i % 2) * 14,
      facing: 0,
      role: 'ST',
      number: i + 4,
      stamina: 90,
      stridePhase: 0,
      diveTimer: 0,
      diveDirY: 0,
      name: '',
    };
    const ap = {
      x: PITCH.cx - 32 - i * 24,
      y: PITCH.cy + 92 - (i % 2) * 14,
      facing: 0,
      role: 'ST',
      number: i + 5,
      stamina: 90,
      stridePhase: 0,
      diveTimer: 0,
      diveDirY: 0,
      name: '',
    };
    drawPlayer(ctx, hp, homeClub, false, false, 0);
    drawPlayer(ctx, ap, awayClub, false, false, 0);
  }
}

function drawPenaltyScoreboard(ctx, pen) {
  const bw = 640;
  const bh = 50;
  const bx = (CANVAS_WIDTH - bw) / 2;
  const by = 10;

  ctx.save();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
  roundRect(ctx, bx, by, bw, bh, 10);
  ctx.fill();
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.fillStyle = pen.homeClub.primary;
  roundRect(ctx, bx + 10, by + 9, 10, 32, 4);
  ctx.fill();
  ctx.fillStyle = pen.awayClub.primary;
  roundRect(ctx, bx + bw - 20, by + 9, 10, 32, 4);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 15px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(pen.homeClub.name.toUpperCase(), bx + 28, by + 20);
  ctx.textAlign = 'right';
  ctx.fillText(pen.awayClub.name.toUpperCase(), bx + bw - 28, by + 20);

  // 5 轮点球指示灯
  for (let i = 0; i < 5; i++) {
    const hv = pen.homeLog[i];
    ctx.fillStyle = hv === true ? '#22c55e' : hv === false ? '#ef4444' : '#475569';
    ctx.beginPath();
    ctx.arc(bx + 36 + i * 18, by + 37, 5, 0, Math.PI * 2);
    ctx.fill();

    const av = pen.awayLog[i];
    ctx.fillStyle = av === true ? '#22c55e' : av === false ? '#ef4444' : '#475569';
    ctx.beginPath();
    ctx.arc(bx + bw - 36 - i * 18, by + 37, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = '#facc15';
  ctx.font = '900 22px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`PEN  ${pen.score.home} - ${pen.score.away}`, CANVAS_WIDTH / 2, by + 22);

  ctx.fillStyle = '#38bdf8';
  ctx.font = '800 10.5px system-ui, -apple-system, sans-serif';
  ctx.fillText(`ROUND ${pen.round} / 5 · CLOCK 120:00 AET`, CANVAS_WIDTH / 2, by + 40);

  // 底部提示栏
  ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
  roundRect(ctx, 220, CANVAS_HEIGHT - 40, 840, 28, 7);
  ctx.fill();
  ctx.fillStyle = '#fef08a';
  ctx.font = '800 12px system-ui, -apple-system, sans-serif';
  ctx.fillText(pen.banner, CANVAS_WIDTH / 2, CANVAS_HEIGHT - 22);
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
