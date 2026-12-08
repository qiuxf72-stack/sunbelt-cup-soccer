// 2.5D 足球运动物理：包含高度 z、重力、旋转弧线、立柱碰撞与球网波纹判定

import { PITCH, PHYSICS } from './config.js';

export function createBall() {
  return {
    x: PITCH.cx,
    y: PITCH.cy,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    spin: 0,
    rollAngle: 0,
    ownerId: null,
    lastTouchTeam: null,
    lastTouchPlayerId: null,
    trail: [],
  };
}

export function resetBall(ball, x = PITCH.cx, y = PITCH.cy) {
  ball.x = x;
  ball.y = y;
  ball.z = 0;
  ball.vx = 0;
  ball.vy = 0;
  ball.vz = 0;
  ball.spin = 0;
  ball.ownerId = null;
  ball.trail.length = 0;
}

export function launchBall(ball, vx, vy, vz = 0, spin = 0, team = null, playerId = null) {
  const horizSpeed = Math.hypot(vx, vy);
  if (horizSpeed > PHYSICS.maxBallSpeed) {
    const scale = PHYSICS.maxBallSpeed / horizSpeed;
    vx *= scale;
    vy *= scale;
  }
  ball.vx = vx;
  ball.vy = vy;
  ball.vz = vz;
  ball.spin = spin;
  ball.ownerId = null;
  if (team !== null) ball.lastTouchTeam = team;
  if (playerId !== null) ball.lastTouchPlayerId = playerId;
}

export function stepBallPhysics(ball, dt, netRipple) {
  const events = {
    goalScoredBy: null, // 'home' | 'away'
    postHit: false,
    outOfBounds: null,
  };

  // 马格努斯弧线效应（仅在高速飞行时生效）
  const speed = Math.hypot(ball.vx, ball.vy);
  if (Math.abs(ball.spin) > 0.01 && speed > 90) {
    const nx = -ball.vy / speed;
    const ny = ball.vx / speed;
    const curveAccel = ball.spin * speed * 0.55;
    ball.vx += nx * curveAccel * dt;
    ball.vy += ny * curveAccel * dt;
    ball.spin *= 0.985;
  }

  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.z += ball.vz * dt;

  if (ball.z > 0 || ball.vz > 0) {
    ball.vz -= PHYSICS.gravity * dt;
    ball.vx *= Math.pow(PHYSICS.airDrag, dt * 60);
    ball.vy *= Math.pow(PHYSICS.airDrag, dt * 60);
    if (ball.z <= 0) {
      ball.z = 0;
      if (Math.abs(ball.vz) > 75) {
        ball.vz = -ball.vz * PHYSICS.bounceRestitution;
      } else {
        ball.vz = 0;
      }
    }
  } else {
    ball.vx *= Math.pow(PHYSICS.groundFriction, dt * 60);
    ball.vy *= Math.pow(PHYSICS.groundFriction, dt * 60);
    if (Math.hypot(ball.vx, ball.vy) < 4) {
      ball.vx = 0;
      ball.vy = 0;
    }
  }

  ball.rollAngle += (Math.hypot(ball.vx, ball.vy) * dt) / PHYSICS.ballRadius;

  // 记录球尾迹用于渲染传球与射门弧线
  if (Math.hypot(ball.vx, ball.vy) > 130 || ball.z > 6) {
    ball.trail.push({ x: ball.x, y: ball.y, z: ball.z, speed });
    if (ball.trail.length > 18) ball.trail.shift();
  } else if (ball.trail.length > 0) {
    ball.trail.shift();
  }

  const leftLine = PITCH.x;
  const rightLine = PITCH.x + PITCH.w;
  const topLine = PITCH.y;
  const bottomLine = PITCH.y + PITCH.h;
  const goalTop = PITCH.cy - PITCH.goalWidth / 2;
  const goalBottom = PITCH.cy + PITCH.goalWidth / 2;
  const r = PHYSICS.ballRadius;

  // 球门立柱碰撞检测（四个立柱）
  const posts = [
    { x: leftLine, y: goalTop },
    { x: leftLine, y: goalBottom },
    { x: rightLine, y: goalTop },
    { x: rightLine, y: goalBottom },
  ];
  for (const post of posts) {
    const dx = ball.x - post.x;
    const dy = ball.y - post.y;
    const dist = Math.hypot(dx, dy);
    const minDist = r + 5;
    if (dist > 0 && dist < minDist && ball.z <= PITCH.goalHeight + 6) {
      const nx = dx / dist;
      const ny = dy / dist;
      ball.x = post.x + nx * minDist;
      ball.y = post.y + ny * minDist;
      const dot = ball.vx * nx + ball.vy * ny;
      if (dot < 0) {
        ball.vx = (ball.vx - 2 * dot * nx) * 0.78;
        ball.vy = (ball.vy - 2 * dot * ny) * 0.78;
        events.postHit = true;
      }
    }
  }

  // 边线弹性阻尼（快节奏街机模式：边线柔和回弹保持比赛流畅）
  if (ball.y - r < topLine) {
    ball.y = topLine + r;
    ball.vy = Math.abs(ball.vy) * 0.72;
  } else if (ball.y + r > bottomLine) {
    ball.y = bottomLine - r;
    ball.vy = -Math.abs(ball.vy) * 0.72;
  }

  // 球门判定与球网碰撞
  const inGoalMouthY = ball.y > goalTop + r * 0.4 && ball.y < goalBottom - r * 0.4;
  const underCrossbar = ball.z < PITCH.goalHeight;

  if (ball.x - r < leftLine) {
    if (inGoalMouthY && underCrossbar) {
      if (ball.x < leftLine - r * 0.5) {
        events.goalScoredBy = 'away';
        netRipple.left = Math.min(1, netRipple.left + 0.9);
      }
      // 球网后壁阻挡
      if (ball.x - r < leftLine - PITCH.goalDepth) {
        ball.x = leftLine - PITCH.goalDepth + r;
        ball.vx = Math.abs(ball.vx) * 0.28;
        ball.vy *= 0.45;
      }
    } else {
      ball.x = leftLine + r;
      ball.vx = Math.abs(ball.vx) * 0.72;
    }
  } else if (ball.x + r > rightLine) {
    if (inGoalMouthY && underCrossbar) {
      if (ball.x > rightLine + r * 0.5) {
        events.goalScoredBy = 'home';
        netRipple.right = Math.min(1, netRipple.right + 0.9);
      }
      if (ball.x + r > rightLine + PITCH.goalDepth) {
        ball.x = rightLine + PITCH.goalDepth - r;
        ball.vx = -Math.abs(ball.vx) * 0.28;
        ball.vy *= 0.45;
      }
    } else {
      ball.x = rightLine - r;
      ball.vx = -Math.abs(ball.vx) * 0.72;
    }
  }

  netRipple.left = Math.max(0, netRipple.left - dt * 1.4);
  netRipple.right = Math.max(0, netRipple.right - dt * 1.4);

  return events;
}
