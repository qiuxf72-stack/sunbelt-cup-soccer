// 战术阵型定位、无球跑位、高压逼抢与守门员 AI 决策系统

import { PITCH, FORMATIONS } from './config.js';

export function getFormationTarget(player, formationId, ball, hasTeamPossession) {
  const form = FORMATIONS[formationId] || FORMATIONS.balanced;
  const anchor = form.anchors[player.slotIndex] || form.anchors[0];
  const isHome = player.team === 'home';

  const ballNormX = (ball.x - PITCH.x) / PITCH.w;
  const ballNormY = (ball.y - PITCH.y) / PITCH.h;

  // 门将始终镇守小禁区并随球纵向平移封堵近角
  if (player.role === 'GK') {
    const gkX = isHome ? PITCH.x + 34 : PITCH.x + PITCH.w - 34;
    const clampedY = Math.max(
      PITCH.cy - PITCH.goalWidth * 0.44,
      Math.min(PITCH.cy + PITCH.goalWidth * 0.44, PITCH.cy + (ball.y - PITCH.cy) * 0.42),
    );
    return { x: gkX, y: clampedY };
  }

  let nx = isHome ? anchor.x : 1 - anchor.x;
  let ny = isHome ? anchor.y : 1 - anchor.y;

  // 根据控球权与球位动态伸缩阵型
  const dir = isHome ? 1 : -1;
  const attackPush = hasTeamPossession ? 0.12 : -0.07;
  const ballInfluenceX = (ballNormX - 0.5) * 0.36;
  const ballInfluenceY = (ballNormY - 0.5) * 0.24;

  nx += dir * (attackPush + form.lineShift) + ballInfluenceX;
  ny += ballInfluenceY;

  nx = Math.max(0.11, Math.min(0.89, nx));
  ny = Math.max(0.10, Math.min(0.90, ny));

  return {
    x: PITCH.x + nx * PITCH.w,
    y: PITCH.y + ny * PITCH.h,
  };
}

export function findBestPassTarget(passer, teammates, opponents, aimDirX = 0, aimDirY = 0) {
  let best = null;
  let bestScore = -Infinity;
  const attackDir = passer.team === 'home' ? 1 : -1;
  const hasAim = Math.hypot(aimDirX, aimDirY) > 0.2;

  for (const mate of teammates) {
    if (mate.id === passer.id) continue;
    const dx = mate.x - passer.x;
    const dy = mate.y - passer.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 42 || dist > 560) continue;

    const dirX = dx / dist;
    const dirY = dy / dist;

    // 计算接球方向与期望方向的一致性
    let alignScore = 0;
    if (hasAim) {
      alignScore = (dirX * aimDirX + dirY * aimDirY) * 140;
      if (alignScore < -20) continue;
    } else {
      alignScore = dirX * attackDir * 90;
    }

    // 检查传球路线上是否有防守球员拦截风险
    let laneRisk = 0;
    for (const opp of opponents) {
      const ox = opp.x - passer.x;
      const oy = opp.y - passer.y;
      const proj = ox * dirX + oy * dirY;
      if (proj > 12 && proj < dist - 10) {
        const perp = Math.abs(ox * -dirY + oy * dirX);
        if (perp < 34) laneRisk += (34 - perp) * 3.8;
      }
    }

    const forwardBonus = (mate.x - passer.x) * attackDir * 0.28;
    const distBonus = 110 - Math.abs(dist - 210) * 0.32;
    const gkPenalty = mate.role === 'GK' ? -80 : 0;
    const score = alignScore + forwardBonus + distBonus - laneRisk + gkPenalty;

    if (score > bestScore) {
      bestScore = score;
      best = mate;
    }
  }
  return best;
}

export function decideAiAction(player, state, teammates, opponents, rng) {
  const isHome = player.team === 'home';
  const targetGoalX = isHome ? PITCH.x + PITCH.w : PITCH.x;
  const distToGoal = Math.hypot(targetGoalX - player.x, PITCH.cy - player.y);

  // 门将持球后快速向前场出球
  if (player.role === 'GK') {
    const target = findBestPassTarget(player, teammates, opponents, isHome ? 1 : -1, 0);
    if (target) {
      return { type: 'pass', target };
    }
    return { type: 'clear', dirX: isHome ? 1 : -1, dirY: rng.range(-0.35, 0.35) };
  }

  // 进入射程且角度合适时果断起脚射门
  if (distToGoal < 305 && Math.abs(player.y - PITCH.cy) < 195) {
    const cornerY = PITCH.cy + rng.range(-PITCH.goalWidth * 0.36, PITCH.goalWidth * 0.36);
    const angle = Math.atan2(cornerY - player.y, targetGoalX - player.x);
    return {
      type: 'shoot',
      dirX: Math.cos(angle),
      dirY: Math.sin(angle),
      power: rng.range(0.68, 0.96),
    };
  }

  // 检查是否受到近身逼抢
  let nearestOppDist = Infinity;
  for (const opp of opponents) {
    const d = Math.hypot(opp.x - player.x, opp.y - player.y);
    if (d < nearestOppDist) nearestOppDist = d;
  }

  if (nearestOppDist < 68 || player.aiHoldTimer > 1.25) {
    const target = findBestPassTarget(player, teammates, opponents, isHome ? 1 : -1, 0);
    if (target) {
      const isThrough = (target.x - player.x) * (isHome ? 1 : -1) > 120;
      return { type: isThrough ? 'through' : 'pass', target };
    }
  }

  // 否则向球门方向带球推进，并稍微拉开空间
  const desiredY = PITCH.cy + Math.sin(state.matchClock * 0.9 + player.slotIndex) * 95;
  const angle = Math.atan2(desiredY - player.y, targetGoalX - player.x);
  return {
    type: 'dribble',
    dirX: Math.cos(angle),
    dirY: Math.sin(angle),
    sprint: nearestOppDist < 120 && player.stamina > 36,
  };
}
