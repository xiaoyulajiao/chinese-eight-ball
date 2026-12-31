import { W, H, R, D, POCKETS } from './constants.ts';
import type { Ball } from './types.ts';

export interface AimPreview {
  dirX: number;
  dirY: number;
  endX: number;
  endY: number;
  hit: {
    id: number;
    ghostX: number;
    ghostY: number;
    objDirX: number;
    objDirY: number;
    cueDirX: number;
    cueDirY: number;
  } | null;
  bounce: { x: number; y: number; dirX: number; dirY: number } | null;
  pocketIndex: number; // 目标线直达的袋口（-1 表示没有）
  cueScratchPocket: number; // 白球沿瞄准线会直接落袋的袋口（-1 表示没有）
}

/**
 * 瞄准预测：从白球沿角度发出射线，求最近一次碰撞（球 / 库边 / 袋口），
 * 返回引导线终点、幽灵球位置、目标球走向与白球分离方向。
 */
export function predictAim(balls: Ball[], angle: number): AimPreview {
  const cue = balls[0];
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const out: AimPreview = {
    dirX: dx,
    dirY: dy,
    endX: cue.x,
    endY: cue.y,
    hit: null,
    bounce: null,
    pocketIndex: -1,
    cueScratchPocket: -1,
  };
  if (!cue.onTable) return out;

  let bestT = Infinity;
  let bestKind: 'ball' | 'cushion' | 'pocket' = 'cushion';

  // 1. 与其他球的碰撞（扩大半径 2R 的圆）
  let hitBall: Ball | null = null;
  for (const b of balls) {
    if (b.id === 0 || !b.onTable) continue;
    const fx = b.x - cue.x;
    const fy = b.y - cue.y;
    const proj = fx * dx + fy * dy;
    if (proj <= 0) continue;
    const perp2 = fx * fx + fy * fy - proj * proj;
    const rr = D * D;
    if (perp2 > rr) continue;
    const t = proj - Math.sqrt(rr - perp2);
    if (t < 0) continue;
    if (t < bestT) {
      bestT = t;
      bestKind = 'ball';
      hitBall = b;
    }
  }

  // 2. 库边
  let tCushion = Infinity;
  if (dx > 1e-8) tCushion = Math.min(tCushion, (W - R - cue.x) / dx);
  if (dx < -1e-8) tCushion = Math.min(tCushion, (R - cue.x) / dx);
  if (dy > 1e-8) tCushion = Math.min(tCushion, (H - R - cue.y) / dy);
  if (dy < -1e-8) tCushion = Math.min(tCushion, (R - cue.y) / dy);
  if (tCushion > 0 && tCushion < bestT) {
    bestT = tCushion;
    bestKind = 'cushion';
    hitBall = null;
  }

  // 3. 袋口（白球直接落袋 / 目标球入袋提示）
  for (let pi = 0; pi < POCKETS.length; pi++) {
    const p = POCKETS[pi];
    const fx = p.x - cue.x;
    const fy = p.y - cue.y;
    const proj = fx * dx + fy * dy;
    if (proj <= 0) continue;
    const perp2 = fx * fx + fy * fy - proj * proj;
    const rp = p.r * 0.82;
    if (perp2 > rp * rp) continue;
    const t = proj - Math.sqrt(rp * rp - perp2);
    if (t < 0) continue;
    if (t < bestT) {
      bestT = t;
      bestKind = 'pocket';
      hitBall = null;
      out.cueScratchPocket = pi;
    }
  }

  if (bestT === Infinity) {
    out.endX = cue.x + dx * 2000;
    out.endY = cue.y + dy * 2000;
    return out;
  }

  const ex = cue.x + dx * bestT;
  const ey = cue.y + dy * bestT;
  out.endX = ex;
  out.endY = ey;

  if (bestKind === 'ball' && hitBall) {
    const nx = (hitBall.x - ex) / D;
    const ny = (hitBall.y - ey) / D;
    // 目标球走向 = 球心连线方向
    // 白球分离方向 = 切向分量
    const dot = dx * nx + dy * ny;
    let tx = dx - nx * dot;
    let ty = dy - ny * dot;
    const tl = Math.hypot(tx, ty);
    if (tl > 1e-5) {
      tx /= tl;
      ty /= tl;
    } else {
      tx = 0;
      ty = 0;
    }
    out.hit = {
      id: hitBall.id,
      ghostX: ex,
      ghostY: ey,
      objDirX: nx,
      objDirY: ny,
      cueDirX: tx,
      cueDirY: ty,
    };
    // 目标球走向是否指向某个袋口
    for (let pi = 0; pi < POCKETS.length; pi++) {
      const p = POCKETS[pi];
      const px = p.x - hitBall.x;
      const py = p.y - hitBall.y;
      const dist = Math.hypot(px, py);
      if (dist < 1) continue;
      if ((px * nx + py * ny) / dist > 0.992) {
        out.pocketIndex = pi;
        break;
      }
    }
  } else if (bestKind === 'cushion') {
    let bx = dx;
    let by = dy;
    // 判断撞的是哪条库：比较到达各库距离
    const eps = 0.01;
    if ((Math.abs(ex - R) < eps && dx < 0) || (Math.abs(ex - (W - R)) < eps && dx > 0)) bx = -bx;
    else by = -by;
    out.bounce = { x: ex, y: ey, dirX: bx, dirY: by };
  }
  return out;
}
