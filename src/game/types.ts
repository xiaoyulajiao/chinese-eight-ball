export type Group = 'solid' | 'stripe';
export type Mode = 'ai' | 'pvp' | 'online';
export type Difficulty = 'easy' | 'normal' | 'hard';
export type Phase = 'menu' | 'placing' | 'aiming' | 'shooting' | 'gameover';

export interface Ball {
  id: number; // 0=白球, 1-7=全色, 8=黑八, 9-15=花色
  x: number;
  y: number;
  vx: number;
  vy: number;
  onTable: boolean;
}

export interface PhysicsEvents {
  ballHits: { a: number; b: number; x: number; y: number; speed: number }[];
  cushionHits: { id: number; x: number; y: number; speed: number; side: 'left' | 'right' | 'top' | 'bottom' }[];
  pocketed: { id: number; pocket: number; x: number; y: number; speed: number }[];
}

export function emptyEvents(): PhysicsEvents {
  return { ballHits: [], cushionHits: [], pocketed: [] };
}

export interface ShotTracker {
  firstContact: number | null;
  railAfterContact: boolean;
  potted: number[];
  scratch: boolean;
  // 记录击球前状态，供规则判定
  beforeOnEight: boolean;
  beforeGroup: Group | null;
  beforeOpenTable: boolean;
  beforeBreak: boolean;
}

export interface ShotResult {
  foul: boolean;
  foulReason: string;
  scratch: boolean;
  pottedObjects: number[];
  respotEight: boolean;
  assignedGroup: Group | null;
  continueTurn: boolean;
  gameOver: boolean;
  winner: number | null;
  winReason: string;
  nextBallInHand: boolean;
  headline: string;
  detail: string;
  tone: 'good' | 'bad' | 'neutral';
}

export interface MatchState {
  mode: Mode;
  difficulty: Difficulty;
  phase: Phase;
  paused: boolean;
  current: 0 | 1; // 0 = 玩家1/你, 1 = 玩家2/电脑
  groups: [Group | null, Group | null];
  openTable: boolean;
  breakDone: boolean;
  ballInHand: boolean;
  winner: number | null;
  winReason: string;
  shots: number;
  fouls: [number, number];
  lastResult: ShotResult | null;
}

export function groupOfBall(id: number): Group | null {
  if (id >= 1 && id <= 7) return 'solid';
  if (id >= 9 && id <= 15) return 'stripe';
  return null;
}

export function groupIds(group: Group): number[] {
  return group === 'solid' ? [1, 2, 3, 4, 5, 6, 7] : [9, 10, 11, 12, 13, 14, 15];
}

export function groupLabel(group: Group): string {
  return group === 'solid' ? '全色球 1-7' : '花色球 9-15';
}

export const PLAYER_NAMES: Record<Mode, [string, string]> = {
  ai: ['你', '电脑'],
  pvp: ['玩家 1', '玩家 2'],
  online: ['房主', '挑战者'],
};
