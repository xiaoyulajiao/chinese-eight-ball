import Phaser from 'phaser';
import { W, H, R, D, POCKETS, CHARGE_MS, MIN_POWER, HEAD_STRING_X } from '../game/constants.ts';
import type { Ball, Group, MatchState, ShotResult } from '../game/types.ts';
import { PLAYER_NAMES, groupLabel } from '../game/types.ts';
import type { MatchEngine } from '../game/match.ts';
import { predictAim } from '../game/aim.ts';
import { chooseAiPlacement, chooseAiShot, viewFromParts, type AiView } from '../game/ai.ts';
import { createBallTextures, createTableTexture, createChalkTexture } from './textures.ts';
import { OX, OY, toScreenX, toScreenY, toWorldX, toWorldY } from './layout.ts';
import { CUE_STYLES, cueTextureKey, getCueStyleId } from './cues.ts';
import type { Sfx } from '../audio/sfx.ts';
import type { Hud } from '../ui/hud.ts';
import type { OnlineClient } from '../net/online.ts';

export interface SceneCtx {
  engine: MatchEngine;
  sfx: Sfx;
  hud: Hud;
  net: OnlineClient;
}

const BALL_DISPLAY = D * (64 / 60); // 贴图内球体占 120/128，使显示半径正好等于物理半径
const MAX_PULL = 170; // 向后拖拽多少世界单位达到满力
const CUE_DISPLAY_LEN = 292; // 球杆在画布中的显示长度（基准画布 px）

export class TableScene extends Phaser.Scene {
  private engine!: MatchEngine;
  private sfx!: Sfx;
  private hud!: Hud;
  private net!: OnlineClient;

  private ballImages: Phaser.GameObjects.Image[] = [];
  private shadows!: Phaser.GameObjects.Graphics;
  private aimG!: Phaser.GameObjects.Graphics;
  private cueShadow!: Phaser.GameObjects.Image;
  private cueImg!: Phaser.GameObjects.Image;
  private cueShownId = 0;
  private particles!: Phaser.GameObjects.Particles.ParticleEmitter;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;

  private aimAngle = 0;
  private power = 0;
  private charging = false;
  private chargeStart = 0;
  private chargeByKeyboard = false;
  private dragStartX = 0;
  private dragStartY = 0;

  private placingDrag = false;
  private placeX = 0;
  private placeY = 0;
  private placeValid = true;

  private aiStage: 'idle' | 'thinking' | 'aiming' | 'charging' = 'idle';
  private aiStageStart = 0;
  private aiKey = '';
  private aiPlan = { angle: 0, power: 0 };
  private aiStartAngle = 0;

  private lastKey = '';

  constructor() {
    super({ key: 'TableScene' });
  }

  preload(): void {
    for (const style of CUE_STYLES) {
      this.load.image(cueTextureKey(style.id), style.url);
    }
  }

  create(): void {
    const ctx = this.registry.get('ctx') as SceneCtx;
    this.engine = ctx.engine;
    this.sfx = ctx.sfx;
    this.hud = ctx.hud;
    this.net = ctx.net;

    this.cameras.main.setBackgroundColor('#050908');
    createTableTexture(this);
    createBallTextures(this);
    createChalkTexture(this);

    this.add.image(0, 0, 'table-bg').setOrigin(0, 0).setDepth(0);
    this.shadows = this.add.graphics().setDepth(4);
    this.aimG = this.add.graphics().setDepth(30);
    // 球杆（图片贴图）：杆头在右端，以杆头为轴心旋转；下方叠一层投影
    this.cueShadow = this.add
      .image(0, 0, cueTextureKey(1))
      .setOrigin(1, 0.5)
      .setDepth(29)
      .setTint(0x000000)
      .setAlpha(0.28)
      .setVisible(false);
    this.cueImg = this.add.image(0, 0, cueTextureKey(1)).setOrigin(1, 0.5).setDepth(30).setVisible(false);

    for (let id = 0; id <= 15; id++) {
      const img = this.add
        .image(0, 0, `ball-${id}`)
        .setDisplaySize(BALL_DISPLAY, BALL_DISPLAY)
        .setDepth(10)
        .setVisible(false);
      this.ballImages[id] = img;
    }

    this.particles = this.add.particles(0, 0, 'chalk', {
      speed: { min: 20, max: 140 },
      lifespan: { min: 160, max: 420 },
      scale: { start: 0.55, end: 0 },
      alpha: { start: 0.75, end: 0 },
      quantity: 0,
      emitting: false,
      blendMode: Phaser.BlendModes.ADD,
    });
    this.particles.setDepth(40);

    this.input.on('pointerdown', this.onPointerDown, this);
    this.input.on('pointermove', this.onPointerMove, this);
    this.input.on('pointerup', this.onPointerUp, this);
    this.input.on('pointerupoutside', this.onPointerUp, this);

    if (this.input.keyboard) {
      this.keys = this.input.keyboard.addKeys('A,D,LEFT,RIGHT,SPACE,SHIFT') as Record<string, Phaser.Input.Keyboard.Key>;
      this.input.keyboard.addCapture([Phaser.Input.Keyboard.KeyCodes.SPACE, Phaser.Input.Keyboard.KeyCodes.LEFT, Phaser.Input.Keyboard.KeyCodes.RIGHT]);
    } else {
      this.keys = {};
    }
  }

  // ---------------------------------------------------------------- 主循环

  update(time: number, delta: number): void {
    const dt = Math.min(delta / 1000, 1 / 30);
    const s = this.engine.state;
    this.handleStateEntry(s);

    if (!s.paused && s.phase === 'shooting') {
      const step = this.engine.step(dt);
      this.processEvents(step.events);
      if (step.settled && step.result) this.onShotSettled(step.result);
    }
    if (!s.paused) {
      this.updateAi(time);
      this.updateKeyboardInput(time, dt);
    }

    this.syncSprites();
    this.drawAim(time);

    const humanCharging = this.charging && s.phase === 'aiming' && this.isHumanTurn(s);
    const aiCharging = this.aiStage === 'charging' && s.phase === 'aiming';
    const show = humanCharging || aiCharging;
    this.hud.setPower(show ? this.power : 0, show);
    this.hud.refresh();
  }

  private isHumanTurn(s: MatchState): boolean {
    if (s.mode === 'ai') return s.current !== 1;
    if (s.mode === 'online') return this.net.phase === 'joined' && this.net.seat === s.current;
    return true;
  }

  private playerName(player: number, state: MatchState): string {
    return PLAYER_NAMES[state.mode][player];
  }

  private handleStateEntry(s: MatchState): void {
    const key = `${s.phase}|${s.shots}|${s.current}|${s.mode}|${this.engine.snapshotVersion}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    this.charging = false;
    this.power = 0;
    this.placingDrag = false;

    if (s.phase === 'placing') {
      const st = this.engine.placementStart();
      this.placeX = st.x;
      this.placeY = st.y;
      this.placeValid = true;
      this.aiStage = 'idle';
    } else if (s.phase === 'aiming') {
      this.autoAimAngle();
      this.aiStage = 'idle';
    } else if (s.phase === 'menu') {
      this.aiStage = 'idle';
    } else if (s.phase === 'gameover') {
      this.aiStage = 'idle';
    }
  }

  private autoAimAngle(): void {
    const cue = this.engine.cue;
    if (!cue || !cue.onTable) return;
    const ids = this.engine.legalTargetIds();
    let best: Ball | null = null;
    let bestD = Infinity;
    for (const id of ids) {
      const b = this.engine.ballById(id);
      if (!b || !b.onTable) continue;
      const d = Math.hypot(b.x - cue.x, b.y - cue.y);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    if (best) this.aimAngle = Math.atan2(best.y - cue.y, best.x - cue.x);
  }

  // ---------------------------------------------------------------- 输入

  private onPointerMove(pointer: Phaser.Input.Pointer): void {
    const s = this.engine.state;
    if (s.paused) return;
    if (s.phase === 'placing' && this.placingDrag && this.isHumanTurn(s)) {
      this.movePlacementPreview(pointer);
      return;
    }
    if (s.phase === 'aiming' && this.isHumanTurn(s)) {
      if (this.charging && !this.chargeByKeyboard) this.updatePull(pointer);
      else if (!this.charging) this.aimFromPointer(pointer);
    }
  }

  private onPointerDown(pointer: Phaser.Input.Pointer): void {
    const s = this.engine.state;
    if (s.paused || s.phase === 'menu' || s.phase === 'gameover' || s.phase === 'shooting') return;
    if (!this.isHumanTurn(s)) return;
    this.sfx.unlock();

    if (s.phase === 'placing') {
      this.placingDrag = true;
      this.movePlacementPreview(pointer);
      return;
    }
    if (s.phase === 'aiming') {
      if (pointer.button !== 0 && !pointer.wasTouch) return;
      this.aimFromPointer(pointer);
      this.dragStartX = toWorldX(pointer.x);
      this.dragStartY = toWorldY(pointer.y);
      this.charging = true;
      this.chargeByKeyboard = false;
      this.power = 0;
    }
  }

  private onPointerUp(pointer: Phaser.Input.Pointer): void {
    const s = this.engine.state;
    if (s.paused) return;
    if (s.phase === 'placing' && this.placingDrag) {
      this.placingDrag = false;
      if (!this.isHumanTurn(s)) return;
      if (this.engine.placeCue(this.placeX, this.placeY)) {
        this.sfx.click();
        this.net.notifyLocalPlace(this.placeX, this.placeY);
      } else {
        const st = this.engine.placementStart();
        this.placeX = st.x;
        this.placeY = st.y;
        this.placeValid = true;
        this.hud.toast('此处不能放置白球', 'bad');
      }
      return;
    }
    if (this.charging && !this.chargeByKeyboard && s.phase === 'aiming') {
      const p = this.power;
      this.charging = false;
      // 力度归零（推回前方 / 未后拉）则取消出杆，保持可重新瞄准
      if (p > 0.015) this.fireShot();
      else this.power = 0;
    }
    void pointer;
  }

  /** 按住后沿球杆方向向后拖拽蓄力，向前推回则力度减小直至归零 */
  private updatePull(pointer: Phaser.Input.Pointer): void {
    const wx = toWorldX(pointer.x);
    const wy = toWorldY(pointer.y);
    const dx = wx - this.dragStartX;
    const dy = wy - this.dragStartY;
    // 拖拽位移在瞄准方向上的投影取反：向球杆后方拉为正，向前方推为负
    const pull = -(dx * Math.cos(this.aimAngle) + dy * Math.sin(this.aimAngle));
    this.power = Math.max(0, Math.min(1, pull / MAX_PULL));
  }

  private aimFromPointer(pointer: Phaser.Input.Pointer): void {
    const cue = this.engine.cue;
    if (!cue || !cue.onTable) return;
    const wx = toWorldX(pointer.x);
    const wy = toWorldY(pointer.y);
    const dx = wx - cue.x;
    const dy = wy - cue.y;
    if (dx * dx + dy * dy > R * R * 0.8) {
      this.aimAngle = Math.atan2(dy, dx);
    }
  }

  private movePlacementPreview(pointer: Phaser.Input.Pointer): void {
    const wx = toWorldX(pointer.x);
    const wy = toWorldY(pointer.y);
    const x = Math.max(R, Math.min(W - R, wx));
    const y = Math.max(R, Math.min(H - R, wy));
    this.placeX = x;
    this.placeY = y;
    this.placeValid = this.engine.canPlace(x, y);
  }

  private updateKeyboardInput(time: number, dt: number): void {
    const s = this.engine.state;
    if (s.phase !== 'aiming' || !this.isHumanTurn(s) || s.paused) return;
    const left = this.keys.A?.isDown || this.keys.LEFT?.isDown;
    const right = this.keys.D?.isDown || this.keys.RIGHT?.isDown;
    if (left !== right && !this.charging) {
      const slow = this.keys.SHIFT?.isDown;
      const rate = slow ? 0.14 : 0.5;
      this.aimAngle += (right ? 1 : -1) * rate * dt;
    }
    const space = this.keys.SPACE;
    if (space) {
      if (space.isDown && !this.charging) {
        this.charging = true;
        this.chargeByKeyboard = true;
        this.chargeStart = time;
        this.power = MIN_POWER;
      }
      if (this.charging && this.chargeByKeyboard) {
        this.power = Math.max(MIN_POWER, Math.min(1, (time - this.chargeStart) / CHARGE_MS));
        if (!space.isDown) {
          const held = time - this.chargeStart;
          this.charging = false;
          if (held >= 110) this.fireShot();
          else this.power = 0;
        }
      }
    }
  }

  private fireShot(): void {
    const s = this.engine.state;
    if (s.phase !== 'aiming') return;
    const power = Math.max(MIN_POWER, this.power);
    const spinX = this.engine.cueSpinX;
    const spinY = this.engine.cueSpinY;
    if (this.engine.shoot(this.aimAngle, power, { x: spinX, y: spinY })) {
      this.sfx.cue(power);
      this.net.notifyLocalShoot(this.aimAngle, power, spinX, spinY);
    }
    this.charging = false;
    this.power = 0;
  }

  // ---------------------------------------------------------------- AI

  private aiView(): AiView {
    const s = this.engine.state;
    return viewFromParts(
      this.engine.balls,
      s.groups[1] as Group | null,
      this.engine.isOnEight(1),
      s.openTable,
      !s.breakDone,
    );
  }

  private updateAi(time: number): void {
    const s = this.engine.state;
    const isAi = s.mode === 'ai' && s.current === 1;
    if (!isAi) {
      this.aiStage = 'idle';
      return;
    }
    const key = `${s.phase}|${s.shots}`;
    if (key !== this.aiKey) {
      this.aiKey = key;
      this.aiStage = 'idle';
    }

    if (s.phase === 'placing') {
      if (this.aiStage === 'idle') {
        this.aiStage = 'thinking';
        this.aiStageStart = time;
      } else if (this.aiStage === 'thinking' && time - this.aiStageStart > 480) {
        const spot = chooseAiPlacement(this.aiView(), s.difficulty);
        if (!this.engine.placeCue(spot.x, spot.y)) {
          const fb = this.engine.placementStart();
          this.engine.placeCue(fb.x, fb.y);
        }
        this.aiStage = 'idle';
      }
      return;
    }

    if (s.phase !== 'aiming') return;

    if (this.aiStage === 'idle') {
      this.aiStage = 'thinking';
      this.aiStageStart = time;
    } else if (this.aiStage === 'thinking') {
      if (time - this.aiStageStart > 620) {
        this.aiPlan = chooseAiShot(this.aiView(), s.difficulty);
        this.aiStartAngle = this.aimAngle;
        this.aiStage = 'aiming';
        this.aiStageStart = time;
      }
    } else if (this.aiStage === 'aiming') {
      const t = Math.min(1, (time - this.aiStageStart) / 440);
      const ease = 1 - Math.pow(1 - t, 3);
      const delta = normalizeAngle(this.aiPlan.angle - this.aiStartAngle);
      this.aimAngle = this.aiStartAngle + delta * ease;
      if (t >= 1) {
        this.aimAngle = this.aiPlan.angle;
        this.aiStage = 'charging';
        this.aiStageStart = time;
      }
    } else if (this.aiStage === 'charging') {
      const t = Math.min(1, (time - this.aiStageStart) / 420);
      this.power = this.aiPlan.power * t;
      if (t >= 1) {
        this.power = this.aiPlan.power;
        if (this.engine.shoot(this.aiPlan.angle, this.aiPlan.power)) this.sfx.cue(this.aiPlan.power);
        this.aiStage = 'idle';
        this.power = 0;
      }
    }
  }

  // ---------------------------------------------------------------- 事件反馈

  private processEvents(events: ReturnType<MatchEngine['step']>['events']): void {
    for (const h of events.ballHits) {
      this.sfx.ballHit(h.speed);
      if (h.speed > 90) {
        this.particles.emitParticleAt(toScreenX(h.x), toScreenY(h.y), h.speed > 500 ? 4 : 2);
      }
      if (h.speed > 850) {
        this.cameras.main.shake(90, Math.min(0.0035, (h.speed - 850) * 0.000006));
      }
    }
    for (const c of events.cushionHits) {
      this.sfx.cushion(c.speed);
    }
    for (const p of events.pocketed) {
      this.sfx.pot();
      const pk = POCKETS[p.pocket];
      const sx = toScreenX(pk.x);
      const sy = toScreenY(pk.y);
      this.particles.emitParticleAt(sx, sy, 7);
      const ring = this.add.circle(sx, sy, 12, 0xffe9b0, 0.45).setDepth(25);
      this.tweens.add({
        targets: ring,
        scale: 2.4,
        alpha: 0,
        duration: 420,
        ease: 'Cubic.easeOut',
        onComplete: () => ring.destroy(),
      });
    }
  }

  private onShotSettled(result: ShotResult): void {
    this.net.onLocalSettled();
    const s = this.engine.state;
    if (result.gameOver) {
      this.hud.toast(result.winReason, result.tone, 2600);
      const humanWon = s.mode === 'online' ? s.winner === this.net.seat : s.winner === 0;
      this.time.delayedCall(320, () => (humanWon ? this.sfx.win() : this.sfx.lose()));
      return;
    }
    if (result.foul) {
      this.sfx.foul();
      this.hud.toast(result.detail, 'bad');
      return;
    }
    if (result.assignedGroup) {
      this.sfx.assign();
      const shooter = s.current;
      const chg = s.lastResult?.assignedGroup;
      this.hud.toast(
        `${this.playerName(shooter, s)} 球组确定：${groupLabel(chg ?? result.assignedGroup)} · 继续击球`,
        'good',
      );
      return;
    }
    if (result.continueTurn) {
      this.hud.toast(result.detail, 'good');
    } else {
      this.hud.toast(result.detail, 'neutral');
    }
  }

  // ---------------------------------------------------------------- 渲染同步

  private syncSprites(): void {
    const s = this.engine.state;
    const balls = this.engine.balls;
    this.shadows.clear();

    if (s.phase === 'menu' || balls.length === 0) {
      for (const img of this.ballImages) img.setVisible(false);
      return;
    }

    for (const b of balls) {
      const img = this.ballImages[b.id];
      if (!img) continue;
      let sx = toScreenX(b.x);
      let sy = toScreenY(b.y);
      let visible = b.onTable;
      img.setAlpha(1);
      if (b.id === 0 && s.phase === 'placing') {
        visible = true;
        sx = toScreenX(this.placeX);
        sy = toScreenY(this.placeY);
        img.setAlpha(0.95);
      }
      img.setVisible(visible);
      if (!visible) continue;
      img.setPosition(sx, sy);
      img.setDepth(10 + b.y * 0.01);
      this.shadows.fillStyle(0x000000, 0.34);
      this.shadows.fillEllipse(sx + 3.2, sy + 5.4, R * 2.02, R * 1.62);
    }
  }

  private drawAim(time: number): void {
    const s = this.engine.state;
    const g = this.aimG;
    g.clear();
    this.cueImg.setVisible(false);
    this.cueShadow.setVisible(false);
    if (s.phase === 'menu' || s.phase === 'gameover' || s.phase === 'shooting') return;

    if (s.phase === 'placing') {
      this.drawPlacement(g, time, s);
      return;
    }
    if (s.phase !== 'aiming') return;

    const cue = this.engine.cue;
    if (!cue || !cue.onTable) return;
    const sRX = toScreenX(cue.x);
    const sRY = toScreenY(cue.y);
    const isHuman = this.isHumanTurn(s);
    const showAim = isHuman || this.aiStage === 'aiming' || this.aiStage === 'charging';
    if (!showAim) return;

    const preview = predictAim(this.engine.balls, this.aimAngle);
    const dx = preview.dirX;
    const dy = preview.dirY;

    // 1) 主引导虚线
    const lx1 = toScreenX(cue.x + dx * (R + 2.5));
    const ly1 = toScreenY(cue.y + dy * (R + 2.5));
    const lx2 = toScreenX(preview.endX);
    const ly2 = toScreenY(preview.endY);
    g.lineStyle(4, 0xffffff, 0.1);
    g.lineBetween(lx1, ly1, lx2, ly2);
    g.lineStyle(1.8, 0xffffff, 0.72);
    dashedLine(g, lx1, ly1, lx2, ly2, 9, 7);

    // 2) 碰撞结果预测
    if (preview.hit) {
      const hit = preview.hit;
      const gx = toScreenX(hit.ghostX);
      const gy = toScreenY(hit.ghostY);
      // 鬼球辅助圈（缩小，仅标记碰撞时的白球球心位置）
      const ghostRingR = R * 0.52;
      g.lineStyle(1.4, 0xffffff, 0.72);
      g.strokeCircle(gx, gy, ghostRingR);
      g.fillStyle(0xffffff, 0.07);
      g.fillCircle(gx, gy, ghostRingR);

      const target = this.engine.ballById(hit.id);
      if (target) {
        const tx = toScreenX(target.x);
        const ty = toScreenY(target.y);
        const len = 108;
        const straight = this.clipToRail(target.x, target.y, hit.objDirX, hit.objDirY, len);
        const ex = toScreenX(straight.x);
        const ey = toScreenY(straight.y);
        g.lineStyle(3.2, 0xffcf70, 0.22);
        g.lineBetween(tx, ty, ex, ey);
        g.lineStyle(1.8, 0xffd47e, 0.92);
        g.lineBetween(tx, ty, ex, ey);
        // 目标球方向箭头
        const ax = ex;
        const ay = ey;
        const nx = -hit.objDirY;
        const ny = hit.objDirX;
        g.fillStyle(0xffd47e, 0.95);
        g.fillTriangle(
          ax + hit.objDirX * 8,
          ay + hit.objDirY * 8,
          ax + nx * 4.2,
          ay + ny * 4.2,
          ax - nx * 4.2,
          ay - ny * 4.2,
        );
      }

      // 白球分离方向
      const cl = Math.hypot(hit.cueDirX, hit.cueDirY);
      if (cl > 0.1) {
        g.lineStyle(1.6, 0x9fe0ff, 0.5);
        dashedLine(
          g,
          toScreenX(hit.ghostX + hit.cueDirX * (R + 1)),
          toScreenY(hit.ghostY + hit.cueDirY * (R + 1)),
          toScreenX(hit.ghostX + hit.cueDirX * 62),
          toScreenY(hit.ghostY + hit.cueDirY * 62),
          6,
          5,
        );
      }

    } else if (preview.bounce) {
      const bx = toScreenX(preview.bounce.x);
      const by = toScreenY(preview.bounce.y);
      const b = preview.bounce;
      const clipped = this.clipToRail(
        toWorldX(bx),
        toWorldY(by),
        b.dirX,
        b.dirY,
        190,
      );
      const ex = toScreenX(clipped.x);
      const ey = toScreenY(clipped.y);
      g.lineStyle(1.6, 0xffffff, 0.34);
      dashedLine(g, bx, by, ex, ey, 8, 7);
    }

    // 3) 球杆（贴图素材，随蓄力后拉）
    this.updateCueSprite(sRX, sRY, dx, dy, this.power);

    // 4) 蓄力环
    const chargingNow = (this.charging && isHuman) || this.aiStage === 'charging';
    if (chargingNow) {
      const rr = R + 8.5;
      g.lineStyle(3.6, 0xffffff, 0.14);
      g.strokeCircle(sRX, sRY, rr);
      const start = -Math.PI / 2;
      const end = start + Math.PI * 2 * Math.max(0.02, this.power);
      const col = this.power < 0.5 ? 0x62e0b0 : this.power < 0.8 ? 0xffc65c : 0xff6b5a;
      g.lineStyle(3.8, col, 0.95);
      g.beginPath();
      g.arc(sRX, sRY, rr, start, end, false);
      g.strokePath();
    }
  }

  /** 贴图球杆：杆头（贴图右端）贴近白球，沿瞄准方向反向延伸，并随蓄力后拉 */
  private updateCueSprite(cx: number, cy: number, dx: number, dy: number, power: number): void {
    const id = getCueStyleId();
    if (this.cueShownId !== id) {
      this.cueShownId = id;
      const key = cueTextureKey(id);
      this.cueImg.setTexture(key);
      this.cueShadow.setTexture(key);
      const scale = CUE_DISPLAY_LEN / this.cueImg.width;
      this.cueImg.setScale(scale);
      this.cueShadow.setScale(scale);
    }
    const pull = 9 + power * 68;
    const tipGap = R + 7 + pull;
    const bx = cx - dx * tipGap;
    const by = cy - dy * tipGap;
    const rot = Math.atan2(dy, dx);
    this.cueImg.setPosition(bx, by).setRotation(rot).setVisible(true);
    this.cueShadow.setPosition(bx + 3.5, by + 5).setRotation(rot).setVisible(true);
  }

  private drawPlacement(g: Phaser.GameObjects.Graphics, time: number, s: MatchState): void {
    const isHuman = this.isHumanTurn(s);
    // 开球阶段：限制在开球线后（左侧）
    if (!s.breakDone) {
      const lineX = toScreenX(HEAD_STRING_X);
      g.fillStyle(0x000000, 0.26);
      g.fillRect(lineX, OY, OX + W - lineX, H);
      g.lineStyle(2, 0xffd47e, 0.45);
      dashedLine(g, lineX, OY, lineX, OY + H, 10, 8);
    }
    // 合法的自由球区域也可用细边框提示
    const sx = toScreenX(this.placeX);
    const sy = toScreenY(this.placeY);
    const pulse = 0.5 + 0.5 * Math.sin(time * 0.006);
    const col = !isHuman ? 0xffd47e : this.placeValid ? 0x6ff0b8 : 0xff6b5a;
    g.lineStyle(2.2, col, 0.55 + pulse * 0.35);
    g.strokeCircle(sx, sy, R + 6 + pulse * 1.8);
    if (isHuman && this.placingDrag && !this.placeValid) {
      g.lineStyle(2.4, 0xff6b5a, 0.9);
      g.lineBetween(sx - R * 0.55, sy - R * 0.55, sx + R * 0.55, sy + R * 0.55);
      g.lineBetween(sx - R * 0.55, sy + R * 0.55, sx + R * 0.55, sy - R * 0.55);
    }
    // 开球线一侧文字提示由 DOM 承担；此处仅绘制虚线
  }

  private clipToRail(wx: number, wy: number, dx: number, dy: number, maxLen: number): { x: number; y: number } {
    let t = maxLen;
    if (dx > 1e-6) t = Math.min(t, (W - R - wx) / dx);
    if (dx < -1e-6) t = Math.min(t, (R - wx) / dx);
    if (dy > 1e-6) t = Math.min(t, (H - R - wy) / dy);
    if (dy < -1e-6) t = Math.min(t, (R - wy) / dy);
    t = Math.max(0, t);
    return { x: wx + dx * t, y: wy + dy * t };
  }
}

function normalizeAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function dashedLine(g: Phaser.GameObjects.Graphics, x1: number, y1: number, x2: number, y2: number, dash: number, gap: number): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 0.5) return;
  const ux = dx / len;
  const uy = dy / len;
  let d = 0;
  while (d < len) {
    const e = Math.min(len, d + dash);
    g.lineBetween(x1 + ux * d, y1 + uy * d, x1 + ux * e, y1 + uy * e);
    d += dash + gap;
  }
}
