import { W, H, R, D, POCKETS, HEAD_STRING_X, FOOT_SPOT_X, FOOT_SPOT_Y } from './constants.ts';
import type { Ball, MatchState, Mode, Difficulty } from './types.ts';

export function createBall(id: number, x: number, y: number): Ball {
  return { id, x, y, vx: 0, vy: 0, onTable: true };
}

/** 标准三角摆球：黑八居中，底排两角一全色一花色 */
export function rackBalls(): Ball[] {
  const balls: Ball[] = [createBall(0, HEAD_STRING_X, H / 2)];
  const rows: number[][] = [
    [1],
    [9, 2],
    [10, 8, 3],
    [11, 4, 12, 5],
    [6, 13, 7, 14, 15],
  ];
  const dx = D * 0.8660254 + 0.45;
  const dy = D + 0.45;
  for (let k = 0; k < rows.length; k++) {
    const row = rows[k];
    for (let j = 0; j < row.length; j++) {
      const x = FOOT_SPOT_X + k * dx;
      const y = FOOT_SPOT_Y + (j - (row.length - 1) / 2) * dy;
      balls.push(createBall(row[j], x, y));
    }
  }
  // 按 id 排序，方便按 id 索引
  balls.sort((a, b) => a.id - b.id);
  return balls;
}

export function createInitialState(): MatchState {
  return {
    mode: 'ai',
    difficulty: 'normal',
    phase: 'menu',
    paused: false,
    current: 0,
    groups: [null, null],
    openTable: true,
    breakDone: false,
    ballInHand: false,
    winner: null,
    winReason: '',
    shots: 0,
    fouls: [0, 0],
    lastResult: null,
  };
}

export function createMatchState(mode: Mode, difficulty: Difficulty): MatchState {
  return {
    ...createInitialState(),
    mode,
    difficulty,
    phase: 'placing',
    ballInHand: true,
  };
}

/** 白球是否可以放在 (x, y)：台面内、不与其他球重叠、不压袋口；开球前限制在开球线后 */
export function canPlaceCue(x: number, y: number, balls: Ball[], breakMode: boolean): boolean {
  const m = R + 0.8;
  if (x < m || x > W - m || y < m || y > H - m) return false;
  if (breakMode && x > HEAD_STRING_X) return false;
  for (const p of POCKETS) {
    const dx = x - p.x;
    const dy = y - p.y;
    if (dx * dx + dy * dy < (p.r + R * 0.5) * (p.r + R * 0.5)) return false;
  }
  for (const b of balls) {
    if (!b.onTable || b.id === 0) continue;
    const dx = x - b.x;
    const dy = y - b.y;
    if (dx * dx + dy * dy < (D + 0.6) * (D + 0.6)) return false;
  }
  return true;
}

/** 为白球寻找最近的合法位置（如重置黑八、开球默认位被占） */
export function findFreeSpot(balls: Ball[], id: number, preferX: number, preferY: number, breakMode = false): { x: number; y: number } {
  const check = (x: number, y: number): boolean => {
    if (x < R + 1 || x > W - R - 1 || y < R + 1 || y > H - R - 1) return false;
    for (const p of POCKETS) {
      const dx = x - p.x;
      const dy = y - p.y;
      if (dx * dx + dy * dy < (p.r + R) * (p.r + R)) return false;
    }
    for (const b of balls) {
      if (!b.onTable || b.id === id) continue;
      const dx = x - b.x;
      const dy = y - b.y;
      if (dx * dx + dy * dy < (D + 0.8) * (D + 0.8)) return false;
    }
    return true;
  };
  if (check(preferX, preferY)) return { x: preferX, y: preferY };
  const step = D + 1;
  for (let ring = 1; ring <= 20; ring++) {
    for (let k = 0; k <= ring * 2; k++) {
      const off = (k - ring) * step;
      const cands: [number, number][] = [
        [preferX + off, preferY - ring * step],
        [preferX + off, preferY + ring * step],
        [preferX - ring * step, preferY + off],
        [preferX + ring * step, preferY + off],
      ];
      for (const [cx, cy] of cands) {
        if (breakMode && cx > HEAD_STRING_X) continue;
        if (check(cx, cy)) return { x: cx, y: cy };
      }
    }
  }
  return { x: preferX, y: preferY };
}
