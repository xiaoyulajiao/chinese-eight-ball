// 中式黑八：物理与规则常量（世界坐标：球台台面 1000 x 500）
export const W = 1000;
export const H = 500;
export const R = 11.4;
export const D = R * 2;

export const FRICTION = 130; // 台呢滚动减速度（单位/秒²；调低后碰撞/碰库后的球保留更多动能，滚得更远）
export const STOP_SPEED = 5;
export const BALL_REST = 0.99; // 球与球恢复系数（接近弹性碰撞，能量损失更小）
export const CUSHION_REST = 0.83; // 库边恢复系数（碰库后保留更多速度） // 球与库边恢复系数
export const CUSHION_TANGENT = 0.99;

export const MIN_SHOT_SPEED = 96; // 整体击球力度下调 20%（原 120）
export const MAX_SHOT_SPEED = 1424; // 满力出杆初速度（原 1780，整体下调 20%）
export const BREAK_POWER_MULT = 2; // 开球这一杆的出杆速度倍率（开完后恢复正常）
export const MIN_POWER = 0.06;

export const HEAD_STRING_X = W * 0.25; // 开球线
export const FOOT_SPOT_X = W * 0.75; // 置球点
export const FOOT_SPOT_Y = H * 0.5;

export interface PocketDef {
  x: number;
  y: number;
  r: number;
  kind: 'corner' | 'side';
}

// 6 个袋口：四角 + 两个中袋（袋口中心位于台面角点/边中点）
export const POCKETS: PocketDef[] = [
  { x: 0, y: 0, r: D * 1.0, kind: 'corner' },
  { x: W / 2, y: 0, r: D * 0.94, kind: 'side' },
  { x: W, y: 0, r: D * 1.0, kind: 'corner' },
  { x: 0, y: H, r: D * 1.0, kind: 'corner' },
  { x: W / 2, y: H, r: D * 0.94, kind: 'side' },
  { x: W, y: H, r: D * 1.0, kind: 'corner' },
];

export const CHARGE_MS = 1050; // 按住蓄力到满所需时间
export const BALL_COLORS: Record<number, string> = {
  0: '#f6f1e4',
  1: '#f3c22c',
  2: '#2f63d2',
  3: '#d9433c',
  4: '#7a40b8',
  5: '#ef8a2b',
  6: '#1a9a5c',
  7: '#8e2a32',
  8: '#17191c',
  9: '#f3c22c',
  10: '#2f63d2',
  11: '#d9433c',
  12: '#7a40b8',
  13: '#ef8a2b',
  14: '#1a9a5c',
  15: '#8e2a32',
};

export function powerToSpeed(power: number): number {
  const p = Math.max(0, Math.min(1, power));
  return MIN_SHOT_SPEED + p * (MAX_SHOT_SPEED - MIN_SHOT_SPEED);
}

export function speedToPower(speed: number): number {
  return Math.max(MIN_POWER, Math.min(1, (speed - MIN_SHOT_SPEED) / (MAX_SHOT_SPEED - MIN_SHOT_SPEED)));
}
