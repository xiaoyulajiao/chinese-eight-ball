import { W, H, R, HEAD_STRING_X, FOOT_SPOT_X, FOOT_SPOT_Y, powerToSpeed, BREAK_POWER_MULT } from './constants.ts';
import { emptyEvents, groupIds } from './types.ts';
import type {
  Ball,
  Difficulty,
  Group,
  MatchState,
  Mode,
  PhysicsEvents,
  ShotResult,
  ShotTracker,
} from './types.ts';
import { stepPhysics, maxBallSpeed, allStopped } from './physics.ts';
import type { ShotSpin } from './physics.ts';
import { rackBalls, createInitialState, createMatchState, canPlaceCue, findFreeSpot } from './table.ts';
import { resolveShot } from './rules.ts';

export interface StepResult {
  events: PhysicsEvents;
  settled: boolean;
  result: ShotResult | null;
}

/** 联机同步用的完整对局快照（JSON 可序列化） */
export interface EngineSnapshot {
  balls: Ball[];
  state: MatchState;
  cueSpinX: number;
  cueSpinY: number;
}

/** 对局引擎：持有球台物理状态 + 对局规则状态，纯逻辑、不依赖 Phaser */
export class MatchEngine {
  balls: Ball[] = [];
  state: MatchState = createInitialState();
  tracker: ShotTracker | null = null;
  private shotElapsed = 0;
  // 玩家当前选择的白球击球点（-1..1，圆内）
  cueSpinX = 0; // 左(-) / 右(+)
  cueSpinY = 0; // 低(-) / 高(+)
  private shotSpin: ShotSpin | null = null;
  // 每次应用联机快照递增，供渲染层识别状态被远端更新
  snapshotVersion = 0;

  snapshot(): EngineSnapshot {
    return JSON.parse(
      JSON.stringify({ balls: this.balls, state: this.state, cueSpinX: this.cueSpinX, cueSpinY: this.cueSpinY }),
    ) as EngineSnapshot;
  }

  applySnapshot(snap: EngineSnapshot): void {
    const copy = JSON.parse(JSON.stringify(snap)) as EngineSnapshot;
    this.balls = copy.balls;
    this.state = copy.state;
    this.cueSpinX = copy.cueSpinX;
    this.cueSpinY = copy.cueSpinY;
    this.tracker = null;
    this.shotElapsed = 0;
    this.shotSpin = null;
    this.snapshotVersion += 1;
  }

  get cue(): Ball {
    return this.balls[0];
  }

  setCueSpin(x: number, y: number): void {
    let nx = Math.max(-1, Math.min(1, x));
    let ny = Math.max(-1, Math.min(1, y));
    const len = Math.hypot(nx, ny);
    if (len > 1) {
      nx /= len;
      ny /= len;
    }
    this.cueSpinX = nx;
    this.cueSpinY = ny;
  }

  resetToMenu(): void {
    this.balls = [];
    this.state = createInitialState();
    this.tracker = null;
    this.shotElapsed = 0;
    this.shotSpin = null;
    this.cueSpinX = 0;
    this.cueSpinY = 0;
  }

  start(mode: Mode, difficulty: Difficulty): void {
    this.balls = rackBalls();
    this.state = createMatchState(mode, difficulty);
    this.tracker = null;
    this.shotElapsed = 0;
    this.shotSpin = null;
    this.cueSpinX = 0;
    this.cueSpinY = 0;
    if (!canPlaceCue(this.cue.x, this.cue.y, this.balls, true)) {
      const spot = findFreeSpot(this.balls, 0, HEAD_STRING_X - 30, H / 2, true);
      this.cue.x = spot.x;
      this.cue.y = spot.y;
    }
  }

  ballById(id: number): Ball | undefined {
    return this.balls.find((b) => b.id === id);
  }

  remaining(group: Group): Ball[] {
    const ids = groupIds(group);
    return this.balls.filter((b) => b.onTable && ids.includes(b.id));
  }

  isOnEight(player: number): boolean {
    const g = this.state.groups[player];
    return g !== null && this.remaining(g).length === 0;
  }

  /** 当前（或指定）玩家本杆的合法目标球 id 列表 */
  legalTargetIds(player: number = this.state.current): number[] {
    const g = this.state.groups[player];
    if (g) {
      const rem = this.remaining(g);
      if (rem.length === 0) return [8];
      return rem.map((b) => b.id);
    }
    return this.balls.filter((b) => b.onTable && b.id !== 0 && b.id !== 8).map((b) => b.id);
  }

  canPlace(x: number, y: number): boolean {
    return canPlaceCue(x, y, this.balls, !this.state.breakDone);
  }

  /** 放置阶段的起始参考点（白球当前位置，或在袋中时返回默认合法点） */
  placementStart(): { x: number; y: number } {
    const cue = this.cue;
    if (cue.onTable) return { x: cue.x, y: cue.y };
    const breakMode = !this.state.breakDone;
    return findFreeSpot(this.balls, 0, breakMode ? HEAD_STRING_X - 30 : W * 0.4, H / 2, breakMode);
  }

  placeCue(x: number, y: number): boolean {
    const s = this.state;
    if (s.phase !== 'placing') return false;
    if (!this.canPlace(x, y)) return false;
    const cue = this.cue;
    cue.x = x;
    cue.y = y;
    cue.vx = 0;
    cue.vy = 0;
    cue.onTable = true;
    s.ballInHand = false;
    s.phase = 'aiming';
    return true;
  }

  shoot(angle: number, power: number, spin?: { x: number; y: number }): boolean {
    const s = this.state;
    if (s.phase !== 'aiming') return false;
    const cue = this.cue;
    if (!cue.onTable) return false;
    // 开球这一杆力度翻倍，开完后（breakDone）恢复正常力度
    const speed = powerToSpeed(power) * (s.breakDone ? 1 : BREAK_POWER_MULT);
    cue.vx = Math.cos(angle) * speed;
    cue.vy = Math.sin(angle) * speed;
    // 未传入击球点（如电脑出杆）时视为中杆无旋转
    this.shotSpin = { top: spin?.y ?? 0, side: spin?.x ?? 0, usedTop: false };
    const shooter = s.current;
    this.tracker = {
      firstContact: null,
      railAfterContact: false,
      potted: [],
      scratch: false,
      beforeOnEight: this.isOnEight(shooter),
      beforeGroup: s.groups[shooter],
      beforeOpenTable: s.openTable,
      beforeBreak: !s.breakDone,
    };
    s.shots += 1;
    s.ballInHand = false;
    s.phase = 'shooting';
    s.lastResult = null;
    this.shotElapsed = 0;
    return true;
  }

  step(dt: number): StepResult {
    const ev = emptyEvents();
    const s = this.state;
    if (s.phase !== 'shooting') return { events: ev, settled: false, result: null };
    this.shotElapsed += dt;
    const vmax = maxBallSpeed(this.balls);
    const substeps = Math.max(1, Math.min(24, Math.ceil((vmax * dt) / (R * 0.45))));
    const h = dt / substeps;
    for (let i = 0; i < substeps; i++) stepPhysics(this.balls, h, ev, this.shotSpin);
    this.feedTracker(ev);
    if (this.shotElapsed > 32) {
      for (const b of this.balls) {
        b.vx = 0;
        b.vy = 0;
      }
    }
    if (allStopped(this.balls)) {
      const result = this.finishShot();
      return { events: ev, settled: true, result };
    }
    return { events: ev, settled: false, result: null };
  }

  private feedTracker(ev: PhysicsEvents): void {
    const tr = this.tracker;
    if (!tr) return;
    for (const hit of ev.ballHits) {
      if (tr.firstContact === null) {
        if (hit.a === 0) tr.firstContact = hit.b;
        else if (hit.b === 0) tr.firstContact = hit.a;
      }
    }
    if (tr.firstContact !== null && ev.cushionHits.length > 0) tr.railAfterContact = true;
    for (const p of ev.pocketed) {
      tr.potted.push(p.id);
      if (p.id === 0) tr.scratch = true;
    }
  }

  private finishShot(): ShotResult | null {
    const tr = this.tracker;
    if (!tr) return null;
    const s = this.state;
    const result = resolveShot(s, tr);
    const shooter = s.current;
    const other = (1 - shooter) as 0 | 1;

    s.breakDone = true;
    if (result.assignedGroup) {
      s.groups[shooter] = result.assignedGroup;
      s.groups[other] = result.assignedGroup === 'solid' ? 'stripe' : 'solid';
      s.openTable = false;
    }
    if (result.respotEight) this.respotEight();
    if (result.foul) s.fouls[shooter] += 1;
    s.lastResult = result;
    this.tracker = null;
    this.shotSpin = null;

    if (result.gameOver) {
      s.winner = result.winner;
      s.winReason = result.winReason;
      s.phase = 'gameover';
      s.ballInHand = false;
    } else if (result.foul) {
      s.current = other;
      s.ballInHand = true;
      s.phase = 'placing';
    } else {
      if (!result.continueTurn) s.current = other;
      s.ballInHand = false;
      s.phase = 'aiming';
      if (!this.cue.onTable) {
        const spot = findFreeSpot(this.balls, 0, HEAD_STRING_X - 30, H / 2);
        this.cue.x = spot.x;
        this.cue.y = spot.y;
        this.cue.onTable = true;
      }
    }
    this.cue.vx = 0;
    this.cue.vy = 0;
    return result;
  }

  private respotEight(): void {
    const eight = this.ballById(8);
    if (!eight) return;
    const spot = findFreeSpot(this.balls, 8, FOOT_SPOT_X, FOOT_SPOT_Y);
    eight.x = spot.x;
    eight.y = spot.y;
    eight.vx = 0;
    eight.vy = 0;
    eight.onTable = true;
  }
}
