import { BALL_COLORS } from '../game/constants.ts';
import { PLAYER_NAMES, groupIds } from '../game/types.ts';
import type { Difficulty, MatchState, Mode } from '../game/types.ts';
import type { MatchEngine } from '../game/match.ts';
import { CUE_STYLES, getCueStyleId, setCueStyleId } from '../render/cues.ts';
import { PRESET_ROOMS, type OnlineClient } from '../net/online.ts';

export interface HudActions {
  startGame(mode: Mode, difficulty: Difficulty): void;
  restart(): void;
  backToMenu(): void;
  togglePause(): void;
  toggleMute(): void;
  uiClick(): void;
  setSpin(x: number, y: number): void;
}

const DIFF_LABEL: Record<Difficulty, string> = { easy: '轻松', normal: '标准', hard: '高手' };

const IDS = [
  'hud',
  'bottom-bar',
  'menu',
  'pause',
  'result',
  'toast',
  'power-gauge',
  'power-fill',
  'power-thumb',
  'power-val',
  'hint',
  'turn-chip',
  'turn-main',
  'turn-sub',
  'card-0',
  'card-1',
  'name-0',
  'name-1',
  'chip-0',
  'chip-1',
  'balls-0',
  'balls-1',
  'avatar-0',
  'avatar-1',
  'btn-sound',
  'btn-pause',
  'btn-start',
  'btn-again',
  'btn-resume',
  'btn-restart-pause',
  'btn-menu-pause',
  'btn-menu-result',
  'result-panel',
  'result-title',
  'result-reason',
  'result-stats',
  'result-eyebrow',
  'diff-row',
  'difficulty-label',
  'spin-panel',
  'spin-ball',
  'spin-marker',
  'spin-label',
  'spin-reset',
  'potted-panel',
  'potted-list',
  'potted-count',
  'btn-cue',
  'cue-pop',
  'cue-grid',
  'cue-cur-name',
  'online-panel',
  'online-status',
  'online-room-input',
  'online-join',
  'online-rooms',
  'online-cancel',
] as const;

/** DOM HUD 与菜单：只负责展示与把按钮点击转发为动作，不持有规则 */
export class Hud {
  private engine: MatchEngine;
  private actions: HudActions;
  private online: OnlineClient;
  private selectedMode: Mode = 'ai';
  private selectedDifficulty: Difficulty = 'normal';
  private muted = false;
  private lastSig = '';
  private lastPower = -1;
  private lastPowerActive = false;
  private spinDragging = false;
  private toastTimer = 0;
  private el: Record<string, HTMLElement> = {};
  private pottedEls: HTMLElement[] = [];
  private cueOptEls: HTMLButtonElement[] = [];
  private cuePopOpen = false;
  private roomOptEls: HTMLButtonElement[] = [];

  constructor(engine: MatchEngine, actions: HudActions, online: OnlineClient) {
    this.engine = engine;
    this.actions = actions;
    this.online = online;
    for (const id of IDS) {
      const node = document.getElementById(id);
      if (!node) throw new Error(`HUD element missing: #${id}`);
      this.el[id] = node;
    }
    this.bind();
    this.buildPotted();
  }

  /** 球杆样式：右上角「杆」按钮开关面板，点击选项即时换杆并持久化 */
  private bindCuePicker(): void {
    const grid = this.el['cue-grid'];
    for (const style of CUE_STYLES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cue-opt';
      btn.dataset.cue = String(style.id);
      btn.style.setProperty('--c', style.color);
      btn.title = style.name;
      const thumb = document.createElement('span');
      thumb.className = 'cue-thumb';
      const img = document.createElement('img');
      img.src = style.thumb;
      img.alt = style.name;
      img.draggable = false;
      thumb.appendChild(img);
      const name = document.createElement('span');
      name.className = 'cue-name';
      name.textContent = style.name;
      btn.append(thumb, name);
      btn.addEventListener('click', () => {
        this.actions.uiClick();
        setCueStyleId(style.id);
        this.refreshCueUI();
      });
      grid.appendChild(btn);
      this.cueOptEls.push(btn);
    }
    this.el['btn-cue'].addEventListener('click', () => {
      this.actions.uiClick();
      this.setCuePopOpen(!this.cuePopOpen);
    });
    document.addEventListener('pointerdown', (e) => {
      if (!this.cuePopOpen) return;
      const t = e.target as Node | null;
      if (!t) return;
      if (this.el['cue-pop'].contains(t) || this.el['btn-cue'].contains(t)) return;
      this.setCuePopOpen(false);
    });
    this.refreshCueUI();
  }

  private setCuePopOpen(open: boolean): void {
    this.cuePopOpen = open;
    this.el['cue-pop'].classList.toggle('hidden', !open);
    this.el['btn-cue'].classList.toggle('active', open);
  }

  private refreshCueUI(): void {
    const cur = getCueStyleId();
    for (const btn of this.cueOptEls) {
      btn.classList.toggle('sel', Number(btn.dataset.cue) === cur);
    }
    const style = CUE_STYLES.find((s) => s.id === cur) ?? CUE_STYLES[0];
    this.el['cue-cur-name'].textContent = style.name;
  }

  /** 左侧长条：一次性生成 1-15 号球槽位，之后只切换进袋状态 */
  private buildPotted(): void {
    const list = this.el['potted-list'];
    for (let id = 1; id <= 15; id++) {
      const cls = id === 8 ? 'eight' : id > 8 ? 'stripe' : '';
      const span = document.createElement('span');
      span.className = `potted-ball ${cls}`.trim();
      span.style.setProperty('--c', BALL_COLORS[id] ?? '#8e8e8e');
      const inner = document.createElement('i');
      inner.textContent = `${id}`;
      span.appendChild(inner);
      list.appendChild(span);
      this.pottedEls[id] = span;
    }
  }

  private refreshPotted(): void {
    let potted = 0;
    for (let id = 1; id <= 15; id++) {
      const b = this.engine.ballById(id);
      const gone = !b || !b.onTable;
      if (gone) potted++;
      this.pottedEls[id]?.classList.toggle('in', gone);
    }
    this.el['potted-count'].textContent = `${potted}/15`;
  }

  private bind(): void {
    document.querySelectorAll<HTMLButtonElement>('.mode-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.actions.uiClick();
        this.selectedMode = (btn.dataset.mode as Mode) ?? 'ai';
        document.querySelectorAll('.mode-card').forEach((b) => b.classList.toggle('selected', b === btn));
        if (this.selectedMode !== 'online') this.online.cancelWaiting();
        this.updateMenuDeps();
      });
    });

    this.buildOnlineRooms();
    const roomInput = this.el['online-room-input'] as HTMLInputElement;
    roomInput.addEventListener('input', () => {
      roomInput.value = roomInput.value.replace(/\D/g, '').slice(0, 4);
    });
    roomInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        this.actions.uiClick();
        this.online.enterCustom(roomInput.value);
      }
    });
    this.el['online-join'].addEventListener('click', () => {
      this.actions.uiClick();
      this.online.enterCustom(roomInput.value);
    });
    this.el['online-cancel'].addEventListener('click', () => {
      this.actions.uiClick();
      this.online.cancelWaiting();
    });

    document.querySelectorAll<HTMLButtonElement>('.diff-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.actions.uiClick();
        this.selectedDifficulty = (btn.dataset.diff as Difficulty) ?? 'normal';
        document.querySelectorAll('.diff-pill').forEach((b) => b.classList.toggle('selected', b === btn));
      });
    });

    this.el['btn-start'].addEventListener('click', () => {
      this.actions.uiClick();
      this.actions.startGame(this.selectedMode, this.selectedDifficulty);
    });
    this.el['btn-sound'].addEventListener('click', () => this.actions.toggleMute());
    this.el['btn-pause'].addEventListener('click', () => this.actions.togglePause());
    this.el['btn-resume'].addEventListener('click', () => this.actions.togglePause());
    this.el['btn-restart-pause'].addEventListener('click', () => this.actions.restart());
    this.el['btn-menu-pause'].addEventListener('click', () => this.actions.backToMenu());
    this.el['btn-again'].addEventListener('click', () => this.actions.restart());
    this.el['btn-menu-result'].addEventListener('click', () => this.actions.backToMenu());
    this.bindSpin();
    this.bindCuePicker();
    this.updateMenuDeps();
  }

  /** 白球击球点：点击或拖动白球放大图选择高/低/左/右塞 */
  private bindSpin(): void {
    const ball = this.el['spin-ball'];
    const editable = (): boolean => !this.el['spin-panel'].classList.contains('idle');
    ball.addEventListener('pointerdown', (e) => {
      if (!editable()) return;
      e.preventDefault();
      try {
        ball.setPointerCapture(e.pointerId);
      } catch {
        /* 忽略捕获失败 */
      }
      this.spinDragging = true;
      this.actions.uiClick();
      this.applySpinFromEvent(e);
    });
    ball.addEventListener('pointermove', (e) => {
      if (this.spinDragging) this.applySpinFromEvent(e);
    });
    const endDrag = (e: PointerEvent): void => {
      if (!this.spinDragging) return;
      this.spinDragging = false;
      try {
        ball.releasePointerCapture(e.pointerId);
      } catch {
        /* 忽略释放失败 */
      }
    };
    ball.addEventListener('pointerup', endDrag);
    ball.addEventListener('pointercancel', endDrag);
    this.el['spin-reset'].addEventListener('click', () => {
      if (!editable()) return;
      this.actions.uiClick();
      this.actions.setSpin(0, 0);
    });
  }

  private applySpinFromEvent(e: PointerEvent): void {
    const ball = this.el['spin-ball'];
    const rect = ball.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const rad = rect.width * 0.42;
    let nx = (e.clientX - cx) / rad;
    let ny = (e.clientY - cy) / rad;
    const len = Math.hypot(nx, ny);
    if (len > 1) {
      nx /= len;
      ny /= len;
    }
    // 屏幕向上为高杆（正），向下为低杆（负）
    this.actions.setSpin(Math.round(nx * 100) / 100, Math.round(-ny * 100) / 100);
  }

  private updateMenuDeps(): void {
    const dim = this.selectedMode !== 'ai';
    this.el['diff-row'].classList.toggle('dim', dim);
    this.el['difficulty-label'].classList.toggle('dim', dim);
    const onlineMode = this.selectedMode === 'online';
    this.el['online-panel'].classList.toggle('hidden', !onlineMode);
    this.el['btn-start'].classList.toggle('hidden', onlineMode);
    if (onlineMode) this.refreshOnline();
  }

  /** 生成固定房间按钮（1~PRESET_ROOMS 号房） */
  private buildOnlineRooms(): void {
    const roomsEl = this.el['online-rooms'];
    for (let i = 1; i <= PRESET_ROOMS; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'online-room-btn';
      btn.dataset.room = String(i);
      btn.textContent = `房间 ${i}`;
      btn.addEventListener('click', () => {
        this.actions.uiClick();
        this.online.enterPreset(i);
      });
      roomsEl.appendChild(btn);
      this.roomOptEls.push(btn);
    }
  }

  /** 联网对战面板：房间选择、状态提示与自定义房号入口 */
  refreshOnline(): void {
    const o = this.online;
    const status = this.el['online-status'];
    status.classList.toggle('err', !!o.error);
    status.textContent = o.error || o.notice || '选择一个房间，或输入 4 位房号；好友进入同一房间即可对战';
    const busy = o.phase !== 'idle';
    const input = this.el['online-room-input'] as HTMLInputElement;
    const joinBtn = this.el['online-join'] as HTMLButtonElement;
    input.disabled = busy;
    joinBtn.disabled = busy;
    for (const btn of this.roomOptEls) {
      btn.disabled = busy;
      btn.classList.toggle('sel', o.phase === 'waiting' && o.room === btn.dataset.room);
    }
    this.el['online-cancel'].classList.toggle('hidden', !(o.phase === 'waiting' || o.phase === 'joining'));
  }

  /** 本地玩家当前是否拥有操作权 */
  private isHuman(s: MatchState): boolean {
    if (s.mode === 'ai') return s.current !== 1;
    if (s.mode === 'online') return this.online.phase === 'joined' && this.online.seat === s.current;
    return true;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.el['btn-sound'].classList.toggle('muted', muted);
    this.lastSig = '';
  }

  setPower(power: number, active: boolean): void {
    if (power === this.lastPower && active === this.lastPowerActive) return;
    this.lastPower = power;
    this.lastPowerActive = active;
    this.el['power-gauge'].classList.toggle('active', active);
    const pct = Math.round(power * 100);
    const p = Math.max(0, Math.min(1, power));
    this.el['power-fill'].style.height = `calc((100% - 4px) * ${p})`;
    this.el['power-thumb'].style.bottom = `calc(2px + (100% - 4px) * ${p})`;
    this.el['power-val'].textContent = `${pct}%`;
  }

  toast(text: string, tone: 'good' | 'bad' | 'neutral', duration = 2300): void {
    const t = this.el['toast'];
    t.textContent = text;
    t.className = `toast show ${tone}`;
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      t.className = 'toast';
    }, duration);
  }

  refresh(): void {
    const s = this.engine.state;
    let onTableSig = '';
    for (const id of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]) {
      const b = this.engine.ballById(id);
      if (b && b.onTable) onTableSig += `${id},`;
    }
    const sig = [
      s.phase,
      s.paused,
      s.current,
      s.groups[0] ?? '-',
      s.groups[1] ?? '-',
      s.openTable,
      s.breakDone,
      s.ballInHand,
      s.winner ?? '-',
      s.winReason,
      s.shots,
      s.fouls[0],
      s.fouls[1],
      s.mode,
      s.difficulty,
      this.muted,
      onTableSig,
      this.engine.cueSpinX,
      this.engine.cueSpinY,
    ].join('|');
    if (sig === this.lastSig) return;
    this.lastSig = sig;

    const inMenu = s.phase === 'menu';
    this.el['menu'].classList.toggle('hidden', !inMenu);
    this.el['hud'].classList.toggle('hidden', inMenu);
    this.el['bottom-bar'].classList.toggle('hidden', inMenu);
    const showPause = s.paused && !inMenu && s.phase !== 'gameover';
    this.el['pause'].classList.toggle('hidden', !showPause);
    const showResult = s.phase === 'gameover';
    this.el['result'].classList.toggle('hidden', !showResult);
    if ((inMenu || s.phase === 'gameover') && this.cuePopOpen) this.setCuePopOpen(false);

    if (inMenu) return;

    this.refreshPlayers(s);
    this.refreshTurn(s);
    this.refreshSpin(s);
    this.refreshPotted();
    this.refreshResult(s, showResult);
    this.el['hint'].textContent = this.hintText(s);
  }

  private refreshSpin(s: MatchState): void {
    const sx = this.engine.cueSpinX;
    const sy = this.engine.cueSpinY;
    const marker = this.el['spin-marker'];
    marker.style.left = `${50 + sx * 42}%`;
    marker.style.top = `${50 - sy * 42}%`;

    const parts: string[] = [];
    if (sy > 0.22) parts.push('高杆');
    else if (sy < -0.22) parts.push('低杆');
    if (sx > 0.22) parts.push('右塞');
    else if (sx < -0.22) parts.push('左塞');
    this.el['spin-label'].textContent = parts.length ? parts.join('·') : '中杆';

    const human = this.isHuman(s);
    const idle = s.paused || s.phase === 'gameover' || s.phase === 'shooting' || !human;
    this.el['spin-panel'].classList.toggle('idle', idle);
    if (idle) this.spinDragging = false;
  }

  private refreshPlayers(s: MatchState): void {
    const names = PLAYER_NAMES[s.mode];
    for (let p = 0; p < 2; p++) {
      const card = this.el[`card-${p}`];
      const active = s.phase === 'gameover' ? s.winner === p : s.current === p;
      card.classList.toggle('active', active);
      let nm = names[p];
      if (s.mode === 'online' && this.online.seat === p) nm += '（你）';
      this.el[`name-${p}`].textContent = nm;
      this.el[`avatar-${p}`].textContent = `P${p + 1}`;

      const chip = this.el[`chip-${p}`];
      const balls = this.el[`balls-${p}`];
      const group = s.groups[p];
      if (!group) {
        chip.textContent = '球组待定';
        chip.className = 'group-chip pending';
        balls.innerHTML = `<span class="open-note">${s.openTable ? '开放球台 · 首球定组' : '—'}</span>`;
        continue;
      }
      const ids = groupIds(group);
      const remaining = new Set(this.engine.remaining(group).map((b) => b.id));
      let html = ids
        .map(
          (id) =>
            `<span class="mini-ball ${group === 'stripe' ? 'stripe' : ''} ${remaining.has(id) ? '' : 'gone'}" style="--c:${BALL_COLORS[id]}"><i>${id}</i></span>`,
        )
        .join('');
      if (remaining.size === 0) {
        html += `<span class="mini-ball eight" style="--c:#17191c"><i>8</i></span>`;
        chip.textContent = '目标：黑八';
        chip.className = 'group-chip eight';
      } else {
        chip.textContent = group === 'solid' ? '全色 1-7' : '花色 9-15';
        chip.className = 'group-chip own';
      }
      balls.innerHTML = html;
    }
  }

  private refreshTurn(s: MatchState): void {
    const chip = this.el['turn-chip'];
    let main = '';
    let sub = '';
    let cls = '';

    if (s.phase === 'gameover') {
      main = '对局结束';
      sub = `${PLAYER_NAMES[s.mode][s.winner ?? 0]} 获胜`;
    } else if (s.mode === 'online') {
      const mine = this.isHuman(s);
      cls = s.current === 0 ? 'p1' : 'p2';
      if (s.phase === 'placing') {
        main = mine ? (!s.breakDone ? '开球摆位' : '自由球') : !s.breakDone ? '对手开球摆位' : '对手自由球';
        sub = `第 ${s.shots + 1} 杆`;
      } else {
        main = mine
          ? s.phase === 'shooting'
            ? '你击球中'
            : '你的回合'
          : s.phase === 'shooting'
            ? '对手击球中'
            : '对手回合';
        sub = s.phase === 'shooting' ? `第 ${s.shots} 杆 · 击球中` : `第 ${s.shots + 1} 杆`;
      }
    } else if (s.phase === 'placing') {
      const human = !(s.mode === 'ai' && s.current === 1);
      if (!s.breakDone) main = human ? '开球摆位' : '电脑开球';
      else main = human ? '自由球' : '电脑自由球';
      sub = `第 ${s.shots + 1} 杆`;
      cls = s.current === 0 ? 'p1' : 'p2';
    } else {
      const isAi = s.mode === 'ai' && s.current === 1;
      const nm = PLAYER_NAMES[s.mode][s.current];
      main = isAi ? '电脑回合' : s.mode === 'ai' ? '你的回合' : `${nm}回合`;
      sub = s.phase === 'shooting' ? `第 ${s.shots} 杆 · 击球中` : `第 ${s.shots + 1} 杆`;
      cls = s.current === 0 ? 'p1' : 'p2';
    }
    chip.className = `turn-chip ${cls}`;
    this.el['turn-main'].textContent = main;
    this.el['turn-sub'].textContent = sub;
  }

  private refreshResult(s: MatchState, show: boolean): void {
    if (!show) return;
    const names = PLAYER_NAMES[s.mode];
    const w = s.winner ?? 0;
    const online = s.mode === 'online';
    const win = s.mode === 'ai' ? w === 0 : online ? w === this.online.seat : true;
    const panel = this.el['result-panel'];
    panel.classList.toggle('win', win);
    panel.classList.toggle('lose', !win);
    this.el['result-eyebrow'].textContent = s.mode === 'ai' || online ? (win ? 'YOU WIN' : 'GOOD GAME') : 'RACK COMPLETE';
    this.el['result-title'].textContent = s.mode === 'ai' || online ? (win ? '胜利' : '惜败') : `${names[w]} 获胜`;
    this.el['result-reason'].textContent =
      s.mode === 'ai'
        ? `${w === 0 ? '你' : '电脑'} ${s.winReason}，拿下本局。`
        : `${names[w]} ${s.winReason}，拿下本局。`;
    const modeLabel =
      s.mode === 'ai'
        ? `单人挑战 · ${DIFF_LABEL[s.difficulty]}`
        : s.mode === 'online'
          ? `联网对战 · 房间 ${this.online.room ?? '----'}`
          : '双人对战';
    this.el['result-stats'].innerHTML = `
      <div class="stat"><span>总杆数</span><b>${s.shots}</b></div>
      <div class="stat"><span>犯规次数</span><b>${names[0]} ${s.fouls[0]} · ${names[1]} ${s.fouls[1]}</b></div>
      <div class="stat"><span>对局模式</span><b>${modeLabel}</b></div>
    `;
  }

  private hintText(s: MatchState): string {
    if (s.mode === 'online') {
      const mine = this.isHuman(s);
      if (s.phase === 'gameover') return '对局结束 · 点击「再来一局」或「返回主菜单」';
      if (s.phase === 'shooting') return mine ? '击球中，等待球停稳…' : '对手击球中…';
      if (s.phase === 'placing') {
        if (!mine) return s.breakDone ? '等待对手摆放自由球…' : '等待对手开球摆位…';
        if (!s.breakDone) return '开球摆位：按住白球拖到开球线左侧，松开确认';
        return '自由球：拖动白球到任意合法位置，松开确认';
      }
      if (!mine) return '等待对手击球…';
      return '移动瞄准 · 按住向球杆后方拖拽蓄力 · 松开击球 · 前推归零可取消';
    }
    const human = !(s.mode === 'ai' && s.current === 1);
    if (s.phase === 'gameover') return '对局结束 · 点击「再来一局」继续';
    if (s.phase === 'shooting') return human ? '击球中，等待球停稳…' : '电脑出杆中…';
    if (s.phase === 'placing') {
      if (!human) return s.breakDone ? '电脑正在摆放自由球…' : '电脑准备开球…';
      if (!s.breakDone) return '开球摆位：按住白球拖到开球线左侧，松开确认';
      return '自由球：拖动白球到任意合法位置，松开确认';
    }
    if (!human) return '电脑正在思考出杆…';
    return '移动瞄准 · 按住向球杆后方拖拽蓄力 · 松开击球 · 前推归零可取消';
  }
}
