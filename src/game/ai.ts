import {
  W,
  H,
  R,
  D,
  FRICTION,
  POCKETS,
  FOOT_SPOT_X,
  FOOT_SPOT_Y,
  HEAD_STRING_X,
  speedToPower,
} from './constants.ts';
import { groupIds } from './types.ts';
import type { Ball, Difficulty, Group } from './types.ts';
import { canPlaceCue } from './table.ts';

export interface AiView {
  balls: Ball[];
  group: Group | null;
  onEight: boolean;
  openTable: boolean;
  breakMode: boolean;
}

interface PotCandidate {
  score: number;
  angle: number;
  power: number;
  targetId: number;
  pocketIndex: number;
}

const AIM_ERROR: Record<Difficulty, number> = { easy: 0.028, normal: 0.012, hard: 0.0045 };
const POWER_ERROR: Record<Difficulty, number> = { easy: 0.09, normal: 0.05, hard: 0.02 };

function gauss(): number {
  return (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const abx = bx - ax;
  const aby = by - ay;
  const len2 = abx * abx + aby * aby;
  let t = len2 > 0 ? ((px - ax) * abx + (py - ay) * aby) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  return Math.hypot(px - cx, py - cy);
}

function segmentClear(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  balls: Ball[],
  ignoreIds: number[],
  clearance: number,
): boolean {
  for (const b of balls) {
    if (!b.onTable || ignoreIds.includes(b.id)) continue;
    if (distToSegment(b.x, b.y, ax, ay, bx, by) < clearance) return false;
  }
  return true;
}

function ghostFree(gx: number, gy: number, balls: Ball[], ignoreIds: number[]): boolean {
  if (gx < R + 0.2 || gx > W - R - 0.2 || gy < R + 0.2 || gy > H - R - 0.2) return false;
  for (const p of POCKETS) {
    if (Math.hypot(gx - p.x, gy - p.y) < p.r + R * 0.45) return false;
  }
  for (const b of balls) {
    if (!b.onTable || ignoreIds.includes(b.id)) continue;
    if (Math.hypot(b.x - gx, b.y - gy) < D * 0.99) return false;
  }
  return true;
}

export function legalTargets(balls: Ball[], group: Group | null, onEight: boolean): Ball[] {
  const active = balls.filter((b) => b.onTable && b.id !== 0);
  if (onEight) return active.filter((b) => b.id === 8);
  if (group) {
    const ids = groupIds(group);
    return active.filter((b) => ids.includes(b.id));
  }
  return active.filter((b) => b.id !== 8);
}

/** 以给定白球位置枚举所有可进球的候选（目标球 + 袋口），按评分降序 */
function potCandidates(balls: Ball[], view: AiView, cueX: number, cueY: number, minCos: number): PotCandidate[] {
  const targets = legalTargets(balls, view.group, view.onEight);
  const list: PotCandidate[] = [];
  for (const t of targets) {
    for (let pi = 0; pi < POCKETS.length; pi++) {
      const p = POCKETS[pi];
      const tpx = p.x - t.x;
      const tpy = p.y - t.y;
      const distTP = Math.hypot(tpx, tpy);
      if (distTP < 4) continue;
      const ux = tpx / distTP;
      const uy = tpy / distTP;
      const gx = t.x - ux * D;
      const gy = t.y - uy * D;
      const cgx = gx - cueX;
      const cgy = gy - cueY;
      const distCG = Math.hypot(cgx, cgy);
      if (distCG < 2) continue;
      const ax = cgx / distCG;
      const ay = cgy / distCG;
      const cosCut = ax * ux + ay * uy;
      if (cosCut < minCos) continue;
      // 幽灵球位置不能被其他球占据
      if (!ghostFree(gx, gy, balls, [0, t.id])) continue;
      // 白球线路与目标球线路均需无遮挡
      if (!segmentClear(cueX, cueY, gx, gy, balls, [0, t.id], D * 1.0)) continue;
      if (!segmentClear(t.x, t.y, p.x, p.y, balls, [t.id], D * 0.94)) continue;

      // 力度估算：目标球到袋口 + 白球到幽灵球
      const vObj = Math.sqrt(2 * FRICTION * distTP) * 1.35 + 26;
      const vImpact = vObj / Math.max(cosCut, 0.3);
      const v0 = Math.sqrt(vImpact * vImpact + 2 * FRICTION * distCG) * 1.12;
      const power = Math.max(0.16, Math.min(0.9, speedToPower(v0)));

      const cornerPenalty = p.kind === 'corner' ? 0 : 6;
      const eightPenalty = t.id === 8 ? 4 : 0;
      let score = 200 * Math.pow(cosCut, 1.7) - 0.05 * distCG - 0.06 * distTP - cornerPenalty - eightPenalty;
      if (power >= 0.895) score -= 25; // 需要满力才够的球风险高
      list.push({ score, angle: Math.atan2(ay, ax), power, targetId: t.id, pocketIndex: pi });
    }
  }
  list.sort((a, b) => b.score - a.score);
  return list;
}

/** 无进球机会时的安全球：找到一条能先碰到合法目标球的线路 */
function safetyShot(balls: Ball[], view: AiView, cueX: number, cueY: number): { angle: number; power: number } {
  const cue = { x: cueX, y: cueY };
  const targets = legalTargets(balls, view.group, view.onEight);
  let best: { angle: number; power: number; value: number } | null = null;
  for (const t of targets) {
    const dx = t.x - cue.x;
    const dy = t.y - cue.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) continue;
    const angle = Math.atan2(dy, dx);
    // 检查线路上是否先碰到别的球
    let blocked = false;
    for (const b of balls) {
      if (!b.onTable || b.id === 0 || b.id === t.id) continue;
      const proj = (b.x - cue.x) * (dx / dist) + (b.y - cue.y) * (dy / dist);
      if (proj <= 0 || proj >= dist - D * 0.5) continue;
      if (distToSegment(b.x, b.y, cue.x, cue.y, t.x, t.y) < D * 0.96) {
        blocked = true;
        break;
      }
    }
    const legal = view.openTable ? t.id !== 8 : true;
    const value = (blocked ? -1000 : 0) + (legal ? 100 : 0) - dist * 0.15;
    // 让目标球至少能滚向库边并碰库
    const v0 = Math.sqrt(2 * FRICTION * Math.max(dist, 80)) * 1.35 + 240;
    const power = Math.max(0.28, Math.min(0.66, speedToPower(v0)));
    if (!best || value > best.value) best = { angle, power, value };
  }
  if (!best) {
    return { angle: Math.PI, power: 0.4 };
  }
  return { angle: best.angle, power: best.power };
}

export function chooseAiShot(view: AiView, difficulty: Difficulty): { angle: number; power: number } {
  const { balls, breakMode } = view;
  const cue = balls[0];

  if (breakMode) {
    // 开球：正对顶球略微偏一点角度
    const apex = balls.filter((b) => b.onTable && b.id !== 0).sort((a, b) => a.x - b.x)[0];
    if (!apex) return { angle: 0, power: 0.9 };
    const noise = (Math.random() - 0.5) * 0.018;
    return {
      angle: Math.atan2(apex.y - cue.y, apex.x - cue.x) + noise,
      power: 0.94 + Math.random() * 0.04,
    };
  }

  const minCos = difficulty === 'easy' ? 0.58 : difficulty === 'normal' ? 0.48 : 0.42;
  let cands = potCandidates(balls, view, cue.x, cue.y, minCos);
  if (difficulty === 'easy' && cands.length > 2 && Math.random() < 0.4) {
    // 简单难度偶尔选择次优路线
    cands = [cands[1], cands[0], ...cands.slice(2)];
  }

  let angle: number;
  let power: number;
  if (cands.length > 0 && cands[0].score > -30) {
    const pick = cands[0];
    angle = pick.angle;
    power = pick.power;
  } else {
    const s = safetyShot(balls, view, cue.x, cue.y);
    angle = s.angle;
    power = s.power;
  }

  angle += gauss() * AIM_ERROR[difficulty];
  power = Math.max(0.12, Math.min(0.98, power * (1 + gauss() * POWER_ERROR[difficulty])));
  return { angle, power };
}

/** 自由球 / 开球摆位：在合法网格中挑选最容易起手的位置 */
export function chooseAiPlacement(view: AiView, difficulty: Difficulty): { x: number; y: number } {
  const { balls, breakMode } = view;
  if (breakMode) {
    const y = H / 2 + (Math.random() - 0.5) * 26;
    return { x: HEAD_STRING_X - 8, y };
  }
  const minCos = difficulty === 'easy' ? 0.58 : 0.48;
  let best: { x: number; y: number; score: number } | null = null;
  const xs = [130, 195, 260, 325, 390, 455, 520, 585, 650, 715, 780, 845];
  const ys = [85, 135, 185, 250, 315, 365, 415];
  for (const x of xs) {
    for (const y of ys) {
      if (!canPlaceCue(x, y, balls, false)) continue;
      const cands = potCandidates(balls, view, x, y, minCos);
      let score = cands.length > 0 ? cands[0].score : -200;
      if (score < -30) score = safetyPlacementScore(balls, view, x, y);
      score -= Math.hypot(x - W / 2, y - H / 2) * 0.03; // 稍偏向台面中部
      if (!best || score > best.score) best = { x, y, score };
    }
  }
  if (best) return { x: best.x, y: best.y };
  // 兜底：沿置球线附近找合法点
  for (let x = 140; x <= 860; x += 24) {
    for (let y = 60; y <= 440; y += 24) {
      if (canPlaceCue(x, y, balls, false)) return { x, y };
    }
  }
  return { x: FOOT_SPOT_X - 160, y: FOOT_SPOT_Y };
}

function safetyPlacementScore(balls: Ball[], view: AiView, cueX: number, cueY: number): number {
  const targets = legalTargets(balls, view.group, view.onEight);
  let best = -300;
  for (const t of targets) {
    const dist = Math.hypot(t.x - cueX, t.y - cueY);
    if (segmentClear(cueX, cueY, t.x, t.y, balls, [0, t.id], D * 1.0)) {
      best = Math.max(best, 60 - dist * 0.12);
    }
  }
  return best;
}

export function viewFromParts(balls: Ball[], group: Group | null, onEight: boolean, openTable: boolean, breakMode: boolean): AiView {
  return { balls, group, onEight, openTable, breakMode };
}
