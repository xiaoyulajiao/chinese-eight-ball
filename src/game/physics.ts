import {
  W,
  H,
  R,
  D,
  FRICTION,
  STOP_SPEED,
  BALL_REST,
  CUSHION_REST,
  CUSHION_TANGENT,
  POCKETS,
} from './constants.ts';
import type { Ball, PhysicsEvents } from './types.ts';

/** 单杆的白球旋转状态：top 高(+) / 低(-)，side 右(+) / 左(-)，取值 -1..1 */
export interface ShotSpin {
  top: number;
  side: number;
  usedTop: boolean;
}

/** 一次球球接触：用于在密集球堆中同步迭代求解法向冲量 */
interface Contact {
  a: Ball;
  b: Ball;
  nx: number;
  ny: number;
  vn0: number;
  p: number;
}

const SOLVER_ITERATIONS = 16;

/**
 * 推进一个物理子步：摩擦积分 → 袋口捕获 → 库边反弹 → 球球弹性碰撞。
 * 事件写入 ev，供音效 / 粒子 / 规则追踪使用。
 * spin 不为空时，给白球叠加高杆跟进 / 低杆回缩 / 塞球碰库偏移。
 */
export function stepPhysics(balls: Ball[], dt: number, ev: PhysicsEvents, spin?: ShotSpin | null): void {
  // 1. 摩擦 + 位移
  for (const b of balls) {
    if (!b.onTable) continue;
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > 0) {
      const dec = FRICTION * dt;
      if (sp <= Math.max(dec, STOP_SPEED)) {
        b.vx = 0;
        b.vy = 0;
      } else {
        const k = (sp - dec) / sp;
        b.vx *= k;
        b.vy *= k;
      }
    }
    b.x += b.vx * dt;
    b.y += b.vy * dt;
  }

  // 2. 落袋判定
  for (const b of balls) {
    if (!b.onTable) continue;
    for (let pi = 0; pi < POCKETS.length; pi++) {
      const p = POCKETS[pi];
      const dx = b.x - p.x;
      const dy = b.y - p.y;
      if (dx * dx + dy * dy < p.r * p.r) {
        const speed = Math.hypot(b.vx, b.vy);
        // 把球心收进袋口中心一点，避免视觉上停在袋外
        b.x = p.x + dx * 0.35;
        b.y = p.y + dy * 0.35;
        b.onTable = false;
        b.vx = 0;
        b.vy = 0;
        ev.pocketed.push({ id: b.id, pocket: pi, x: b.x, y: b.y, speed });
        break;
      }
    }
  }

  // 3. 库边反弹（袋口捕获半径已覆盖库边缺口）
  for (const b of balls) {
    if (!b.onTable) continue;
    if (b.x < R) {
      b.x = R;
      if (b.vx < 0) {
        const inVx = b.vx;
        const inVy = b.vy;
        const sp = Math.abs(inVx);
        b.vx = -b.vx * CUSHION_REST;
        b.vy *= CUSHION_TANGENT;
        applyCushionSpin(b, inVx, inVy, spin);
        if (sp > 18) ev.cushionHits.push({ id: b.id, x: b.x, y: b.y, speed: sp, side: 'left' });
      }
    } else if (b.x > W - R) {
      b.x = W - R;
      if (b.vx > 0) {
        const inVx = b.vx;
        const inVy = b.vy;
        const sp = Math.abs(inVx);
        b.vx = -b.vx * CUSHION_REST;
        b.vy *= CUSHION_TANGENT;
        applyCushionSpin(b, inVx, inVy, spin);
        if (sp > 18) ev.cushionHits.push({ id: b.id, x: b.x, y: b.y, speed: sp, side: 'right' });
      }
    }
    if (b.y < R) {
      b.y = R;
      if (b.vy < 0) {
        const inVx = b.vx;
        const inVy = b.vy;
        const sp = Math.abs(inVy);
        b.vy = -b.vy * CUSHION_REST;
        b.vx *= CUSHION_TANGENT;
        applyCushionSpin(b, inVx, inVy, spin);
        if (sp > 18) ev.cushionHits.push({ id: b.id, x: b.x, y: b.y, speed: sp, side: 'top' });
      }
    } else if (b.y > H - R) {
      b.y = H - R;
      if (b.vy > 0) {
        const inVx = b.vx;
        const inVy = b.vy;
        const sp = Math.abs(inVy);
        b.vy = -b.vy * CUSHION_REST;
        b.vx *= CUSHION_TANGENT;
        applyCushionSpin(b, inVx, inVy, spin);
        if (sp > 18) ev.cushionHits.push({ id: b.id, x: b.x, y: b.y, speed: sp, side: 'bottom' });
      }
    }
  }

  // 4. 球与球碰撞（等质量弹性碰撞）
  // 先收集所有接触并分离重叠，再用「投影高斯-赛德尔」迭代同步求解法向冲量：
  // 密集球堆（如开球三角）里一颗球会同时顶住两颗球，逐个按顺序结算会把能量偏给先碰到的那一颗，
  // 导致只有个别球飞出、其余球几乎原地不动；迭代求解能得到对称、均匀的能量分布，开球自然散开。
  const contacts: Contact[] = [];
  let cue: Ball | null = null;
  let cuePreVx = 0;
  let cuePreVy = 0;
  let cuePreSpeed = 0;
  if (spin && !spin.usedTop) {
    for (const b of balls) {
      if (b.id === 0 && b.onTable) {
        cue = b;
        break;
      }
    }
    if (cue) {
      cuePreVx = cue.vx;
      cuePreVy = cue.vy;
      cuePreSpeed = Math.hypot(cuePreVx, cuePreVy);
    }
  }
  let cueTouching = false;

  for (let i = 0; i < balls.length; i++) {
    const a = balls[i];
    if (!a.onTable) continue;
    for (let j = i + 1; j < balls.length; j++) {
      const b = balls[j];
      if (!b.onTable) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= D * D) continue;
      let d = Math.sqrt(d2);
      let nx: number;
      let ny: number;
      if (d > 1e-6) {
        nx = dx / d;
        ny = dy / d;
      } else {
        nx = 1;
        ny = 0;
        d = 0;
      }
      // 分离重叠
      const overlap = (D - d) * 0.5 + 0.001;
      a.x -= nx * overlap;
      a.y -= ny * overlap;
      b.x += nx * overlap;
      b.y += ny * overlap;
      // 法向接近速度（a 相对 b 朝 b 运动时 vn0 > 0）
      const vn0 = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (vn0 > 0) {
        contacts.push({ a, b, nx, ny, vn0, p: 0 });
        if (a.id === 0 || b.id === 0) cueTouching = true;
      }
    }
  }

  // 迭代求解：每个接触累计法向冲量 p（不可为拉），目标相对法向速度 = -e * 初始接近速度
  for (let it = 0; it < SOLVER_ITERATIONS && contacts.length > 0; it++) {
    let maxDelta = 0;
    for (const c of contacts) {
      const { a, b, nx, ny } = c;
      const vn = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      const target = -BALL_REST * c.vn0;
      let pNew = c.p + (vn - target) * 0.5;
      if (pNew < 0) pNew = 0;
      const dp = pNew - c.p;
      if (dp === 0) continue;
      c.p = pNew;
      a.vx -= dp * nx;
      a.vy -= dp * ny;
      b.vx += dp * nx;
      b.vy += dp * ny;
      const adp = Math.abs(dp);
      if (adp > maxDelta) maxDelta = adp;
    }
    if (maxDelta < 0.005) break;
  }

  // 白球高杆跟进（top>0）/ 低杆回缩（top<0）：沿白球碰撞前方向叠加一段速度
  if (spin && !spin.usedTop && cue && cueTouching && cuePreSpeed > 40) {
    const k = spin.top * cuePreSpeed * 0.52;
    cue.vx += (cuePreVx / cuePreSpeed) * k;
    cue.vy += (cuePreVy / cuePreSpeed) * k;
    spin.usedTop = true;
  }

  for (const c of contacts) {
    if (c.vn0 > 14) {
      ev.ballHits.push({
        a: c.a.id,
        b: c.b.id,
        x: (c.a.x + c.b.x) * 0.5,
        y: (c.a.y + c.b.y) * 0.5,
        speed: c.vn0,
      });
    }
  }
}

/** 白球带塞碰库：沿行进方向的右侧（side>0）或左侧给出切向踢力，并衰减旋转 */
function applyCushionSpin(b: Ball, inVx: number, inVy: number, spin?: ShotSpin | null): void {
  if (!spin || b.id !== 0) return;
  if (Math.abs(spin.side) < 0.02) return;
  const inSpeed = Math.hypot(inVx, inVy);
  if (inSpeed < 40) return;
  const nx = inVx / inSpeed;
  const ny = inVy / inSpeed;
  const kick = spin.side * inSpeed * 0.3;
  // 屏幕坐标 y 向下：行进方向右侧 = (-ny, nx)
  b.vx += -ny * kick;
  b.vy += nx * kick;
  spin.side *= 0.5;
}

export function maxBallSpeed(balls: Ball[]): number {
  let m = 0;
  for (const b of balls) {
    if (!b.onTable) continue;
    const s = Math.hypot(b.vx, b.vy);
    if (s > m) m = s;
  }
  return m;
}

export function allStopped(balls: Ball[]): boolean {
  for (const b of balls) {
    if (b.onTable && (b.vx !== 0 || b.vy !== 0)) return false;
  }
  return true;
}
