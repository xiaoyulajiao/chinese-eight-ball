import { Peer, type DataConnection } from 'peerjs';
import type { EngineSnapshot, MatchEngine } from '../game/match.ts';

/**
 * 联网对战：基于 WebRTC 点对点数据通道（PeerJS 公共信令服务器），无需自建后端，可直接部署到 GitHub Pages。
 * 规则：每个房间对应一个固定的 Peer ID。先进入房间的人占用该 ID 成为「房主」（P1，先开球），
 * 后进入的人连接房主成为「挑战者」（P2）；第三个人进入会收到「房间已满」。
 * 对局中双方通过可靠有序的数据通道交换摆球/出杆指令，各自确定性推演物理；
 * 房主在每杆结束后广播权威快照用于校正，因此即使两端帧率不同也能保持一致。
 */
const PEER_PREFIX = 'zsh8b-v1';
export const PRESET_ROOMS = 12;

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    {
      urls: [
        'stun:stun.cloudflare.com:3478',
        'stun:stun.l.google.com:19302',
        'stun:stun.qq.com:3478',
        'stun:stun.miwifi.com:3478',
      ],
    },
    {
      urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443', 'turn:openrelay.metered.ca:443?transport=tcp'],
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
  ],
};

export type OnlinePhase = 'idle' | 'joining' | 'waiting' | 'joined';

export interface OnlineCallbacks {
  onChange(): void;
  onToast(text: string, tone: 'good' | 'bad' | 'neutral', duration?: number): void;
}

interface NetMsg {
  t?: string;
  snapshot?: EngineSnapshot;
  angle?: number;
  power?: number;
  spinX?: number;
  spinY?: number;
  x?: number;
  y?: number;
}

const DEFAULT_NOTICE = '选择一个房间，或输入 4 位房号；好友进入同一房间即可对战';

export class OnlineClient {
  phase: OnlinePhase = 'idle';
  /** 房间展示名（如 "3" 或 "4321"），用于界面展示 */
  room: string | null = null;
  /** 本地座位：0 = 房主（先进入、先开球），1 = 挑战者 */
  seat: number | null = null;
  error = '';
  notice = DEFAULT_NOTICE;

  private engine: MatchEngine;
  private cb: OnlineCallbacks | null = null;
  private attempt = 0;
  private peer: Peer | null = null;
  private signalPeer: Peer | null = null;
  private conn: DataConnection | null = null;
  private isHost = false;
  private roomId: string | null = null;
  private roomLabel: string | null = null;
  private pendingSync: EngineSnapshot | null = null;
  private rematchPending = false;

  constructor(engine: MatchEngine) {
    this.engine = engine;
  }

  setCallbacks(cb: OnlineCallbacks): void {
    this.cb = cb;
  }

  // ---------------------------------------------------------------- 进入/离开房间

  enterPreset(n: number): void {
    this.enterRoom(String(n), `${PEER_PREFIX}-p${n}`, `房间 ${n}`);
  }

  enterCustom(raw: string): void {
    const code = raw.trim();
    if (!/^\d{4}$/.test(code)) {
      this.error = '请输入 4 位数字房号，或直接点击上方房间';
      this.emit();
      return;
    }
    this.enterRoom(code, `${PEER_PREFIX}-c${code}`, `房间 ${code}`);
  }

  /** 取消等待/加入（主菜单内），回到可选择房间的状态 */
  cancelWaiting(): void {
    if (this.phase === 'waiting' || this.phase === 'joining') this.closeRoom(false);
  }

  /** 退出当前对局并回到主菜单 */
  leaveToMenu(): void {
    if (this.phase === 'joined') this.send({ t: 'bye' });
    this.closeRoom(true);
  }

  get inSession(): boolean {
    return this.phase === 'joined';
  }

  private enterRoom(room: string, roomId: string, label: string): void {
    if (this.phase !== 'idle') return;
    const token = ++this.attempt;
    this.error = '';
    this.room = room;
    this.roomLabel = label;
    this.roomId = roomId;
    this.phase = 'joining';
    this.notice = `正在进入 ${label}…`;
    this.emit();

    let hostPeer: Peer;
    try {
      hostPeer = new Peer(roomId, { debug: 0, config: RTC_CONFIG });
    } catch {
      this.fail(token, '当前浏览器不支持联机对战');
      return;
    }
    this.signalPeer = hostPeer;

    const hostTimer = window.setTimeout(() => {
      if (token === this.attempt && this.phase === 'joining' && this.signalPeer === hostPeer) {
        this.fail(token, '连接联机服务器超时，请检查网络后重试');
      }
    }, 12000);

    const onHostOpen = (): void => {
      if (token !== this.attempt) return;
      window.clearTimeout(hostTimer);
      hostPeer.removeListener('error', onHostError);
      this.signalPeer = null;
      this.peer = hostPeer;
      this.isHost = true;
      this.seat = 0;
      this.phase = 'waiting';
      this.error = '';
      this.notice = `${label} 已创建 · 等待对手进入…（让好友选择同一个房间）`;
      hostPeer.on('connection', (c) => this.onIncoming(token, c));
      hostPeer.on('error', () => {
        /* 对局期信令错误不影响已建立的数据通道 */
      });
      this.emit();
    };

    const onHostError = (err: { type?: string }): void => {
      if (token !== this.attempt) return;
      if (err.type === 'unavailable-id') {
        // 房间已存在：改为挑战者加入同一房间
        window.clearTimeout(hostTimer);
        hostPeer.removeListener('open', onHostOpen);
        hostPeer.removeListener('error', onHostError);
        try {
          hostPeer.destroy();
        } catch {
          /* 忽略 */
        }
        if (this.signalPeer === hostPeer) this.signalPeer = null;
        this.startGuest(token, roomId, label);
      } else if (err.type === 'browser-incompatible') {
        window.clearTimeout(hostTimer);
        this.fail(token, '当前浏览器不支持 WebRTC 联机');
      } else if (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error' || err.type === 'socket-closed') {
        window.clearTimeout(hostTimer);
        this.fail(token, '联机服务器连接失败，请检查网络后重试');
      }
    };

    hostPeer.on('open', onHostOpen);
    hostPeer.on('error', onHostError);
  }

  private startGuest(token: number, roomId: string, label: string): void {
    if (token !== this.attempt) return;
    this.phase = 'joining';
    this.notice = `正在进入 ${label}…`;
    this.seat = 1;
    this.isHost = false;
    this.emit();
    let gp: Peer;
    try {
      gp = new Peer({ debug: 0, config: RTC_CONFIG });
    } catch {
      this.fail(token, '当前浏览器不支持 WebRTC 联机');
      return;
    }
    this.signalPeer = gp;
    let gotWelcome = false;
    const totalTimer = window.setTimeout(() => {
      if (token === this.attempt && this.phase === 'joining') this.fail(token, `${label} 进入超时，请重试`);
    }, 18000);

    gp.on('open', () => {
      if (token !== this.attempt) return;
      let c: DataConnection;
      try {
        c = gp.connect(roomId, { reliable: true });
      } catch {
        this.fail(token, `${label} 无法建立连接，请重试`);
        return;
      }
      this.conn = c;
      c.on('open', () => {
        if (token !== this.attempt) return;
        // 等待房主 welcome（最多 6 秒）
        window.setTimeout(() => {
          if (token === this.attempt && !gotWelcome && this.phase === 'joining') {
            this.fail(token, `${label} 已满或房主无响应`);
          }
        }, 6000);
      });
      c.on('data', (raw) => {
        if (token !== this.attempt) return;
        const msg = raw as NetMsg;
        if (this.phase === 'joining') {
          if (msg.t === 'welcome' && msg.snapshot) {
            gotWelcome = true;
            window.clearTimeout(totalTimer);
            this.signalPeer = null;
            this.peer = gp;
            this.conn = c;
            this.seat = 1;
            this.isHost = false;
            this.phase = 'joined';
            this.error = '';
            this.engine.applySnapshot(msg.snapshot);
            this.toast('已进入房间，等待房主开球', 'good');
            this.emit();
          } else if (msg.t === 'full') {
            window.clearTimeout(totalTimer);
            this.fail(token, `${label} 已满或正在对局中`);
          }
          return;
        }
        this.onRoomMsg(msg);
      });
      c.on('close', () => {
        if (token !== this.attempt) return;
        this.onConnClosed();
      });
      c.on('error', () => {
        if (token !== this.attempt) return;
        if (this.phase === 'joining') this.fail(token, `${label} 连接失败，请重试`);
        else this.onConnClosed();
      });
    });
    gp.on('error', (err: { type?: string }) => {
      if (token !== this.attempt) return;
      if (this.phase !== 'joining') return;
      if (err.type === 'peer-unavailable') {
        window.clearTimeout(totalTimer);
        this.fail(token, `${label} 不存在或对手不在线`);
      } else if (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error' || err.type === 'socket-closed') {
        window.clearTimeout(totalTimer);
        this.fail(token, '联机服务器连接失败，请检查网络后重试');
      }
    });
  }

  private onIncoming(token: number, c: DataConnection): void {
    if (token !== this.attempt) {
      try {
        c.close();
      } catch {
        /* 忽略 */
      }
      return;
    }
    if (this.phase === 'waiting' && !this.conn) {
      let opened = false;
      this.conn = c;
      const handleOpen = (): void => {
        if (opened) return;
        opened = true;
        if (token !== this.attempt || this.phase !== 'waiting') return;
        this.engine.start('online', 'normal');
        const snap = this.engine.snapshot();
        this.phase = 'joined';
        this.seat = 0;
        this.isHost = true;
        this.error = '';
        this.bindConn(token, c);
        this.send({ t: 'welcome', snapshot: snap });
        this.toast('对手已进入房间，开始对局', 'good');
        this.emit();
      };
      c.on('open', handleOpen);
      if (c.open) handleOpen();
      c.on('close', () => {
        if (token !== this.attempt) return;
        if (!opened && this.conn === c) this.conn = null;
      });
    } else {
      // 房间已满：告知对方并断开
      const deny = (): void => {
        try {
          c.send({ t: 'full' });
        } catch {
          /* 忽略 */
        }
        window.setTimeout(() => {
          try {
            c.close();
          } catch {
            /* 忽略 */
          }
        }, 600);
      };
      c.on('open', deny);
      if (c.open) deny();
    }
  }

  private bindConn(token: number, c: DataConnection): void {
    c.on('data', (raw) => {
      if (token !== this.attempt) return;
      this.onRoomMsg(raw as NetMsg);
    });
    c.on('close', () => {
      if (token !== this.attempt) return;
      this.onConnClosed();
    });
  }

  private onConnClosed(): void {
    if (this.phase !== 'joined') return;
    this.toast('与对手的连接已断开，房间关闭', 'bad', 2600);
    this.closeRoom(true);
  }

  private fail(token: number, message: string): void {
    if (token !== this.attempt) return;
    this.attempt += 1;
    this.destroyLinks();
    this.room = null;
    this.roomLabel = null;
    this.roomId = null;
    this.seat = null;
    this.isHost = false;
    this.pendingSync = null;
    this.rematchPending = false;
    this.phase = 'idle';
    this.error = message;
    this.notice = DEFAULT_NOTICE;
    this.emit();
  }

  private closeRoom(resetEngine: boolean): void {
    this.attempt += 1;
    this.destroyLinks();
    this.room = null;
    this.roomLabel = null;
    this.roomId = null;
    this.seat = null;
    this.isHost = false;
    this.pendingSync = null;
    this.rematchPending = false;
    if (resetEngine) this.engine.resetToMenu();
    this.phase = 'idle';
    this.error = '';
    this.notice = DEFAULT_NOTICE;
    this.emit();
  }

  private destroyLinks(): void {
    if (this.conn) {
      const c = this.conn;
      this.conn = null;
      try {
        c.close();
      } catch {
        /* 忽略 */
      }
    }
    if (this.peer) {
      const p = this.peer;
      this.peer = null;
      try {
        p.destroy();
      } catch {
        /* 忽略 */
      }
    }
    if (this.signalPeer) {
      const p = this.signalPeer;
      this.signalPeer = null;
      try {
        p.destroy();
      } catch {
        /* 忽略 */
      }
    }
  }

  // ---------------------------------------------------------------- 对局同步接口（供场景调用）

  notifyLocalPlace(x: number, y: number): void {
    if (this.phase !== 'joined' || this.engine.state.current !== this.seat) return;
    this.send({ t: 'place', x, y });
  }

  notifyLocalShoot(angle: number, power: number, spinX: number, spinY: number): void {
    if (this.phase !== 'joined' || this.engine.state.current !== this.seat) return;
    this.send({ t: 'shoot', angle, power, spinX, spinY });
  }

  onLocalSettled(): void {
    if (this.phase !== 'joined') return;
    if (this.isHost) {
      this.sendSnapshot();
      return;
    }
    if (this.pendingSync) {
      const snap = this.pendingSync;
      this.pendingSync = null;
      this.engine.applySnapshot(snap);
    }
  }

  requestRematch(): void {
    if (this.phase !== 'joined') return;
    if (this.isHost) {
      this.hostStartNewGame();
    } else {
      if (this.rematchPending) return;
      this.rematchPending = true;
      this.send({ t: 'rematch-req' });
      this.toast('已向房主发起再来一局请求…', 'neutral');
    }
  }

  private hostStartNewGame(): void {
    this.engine.start('online', 'normal');
    this.rematchPending = false;
    this.send({ t: 'newgame', snapshot: this.engine.snapshot() });
    this.toast('新对局开始', 'good');
  }

  private sendSnapshot(): void {
    this.send({ t: 'sync', snapshot: this.engine.snapshot() });
  }

  // ---------------------------------------------------------------- 房间内消息

  private onRoomMsg(msg: NetMsg): void {
    if (this.phase !== 'joined') return;
    const otherSeat = this.seat === 0 ? 1 : 0;
    switch (msg.t) {
      case 'bye':
        this.toast('对手已离开，房间关闭', 'neutral', 2600);
        this.closeRoom(true);
        return;
      case 'sync':
        if (msg.snapshot && !this.isHost) {
          if (this.engine.state.phase === 'shooting') this.pendingSync = msg.snapshot;
          else this.engine.applySnapshot(msg.snapshot);
        }
        return;
      case 'newgame':
        if (msg.snapshot && !this.isHost) {
          this.rematchPending = false;
          this.pendingSync = null;
          this.engine.applySnapshot(msg.snapshot);
          this.toast('新对局开始', 'good');
        }
        return;
      case 'rematch-req':
        if (this.isHost) this.hostStartNewGame();
        return;
      case 'shoot': {
        const s = this.engine.state;
        if (
          s.mode === 'online' &&
          s.phase === 'aiming' &&
          s.current === otherSeat &&
          typeof msg.angle === 'number' &&
          typeof msg.power === 'number'
        ) {
          const ok = this.engine.shoot(msg.angle, msg.power, { x: msg.spinX ?? 0, y: msg.spinY ?? 0 });
          if (!ok) this.requestResync();
        } else {
          this.requestResync();
        }
        return;
      }
      case 'place': {
        const s = this.engine.state;
        if (
          s.mode === 'online' &&
          s.phase === 'placing' &&
          s.current === otherSeat &&
          typeof msg.x === 'number' &&
          typeof msg.y === 'number'
        ) {
          const ok = this.engine.placeCue(msg.x, msg.y);
          if (!ok) this.requestResync();
        } else {
          this.requestResync();
        }
        return;
      }
      case 'resync':
        if (this.isHost) this.sendSnapshot();
        return;
      default:
        return;
    }
  }

  private requestResync(): void {
    if (this.isHost) this.sendSnapshot();
    else this.send({ t: 'resync' });
  }

  // ---------------------------------------------------------------- 底层收发

  private send(obj: Record<string, unknown>): void {
    if (!this.conn || !this.conn.open) return;
    try {
      this.conn.send(obj);
    } catch {
      /* 忽略瞬时发送失败 */
    }
  }

  private emit(): void {
    this.cb?.onChange();
  }

  private toast(text: string, tone: 'good' | 'bad' | 'neutral', duration?: number): void {
    this.cb?.onToast(text, tone, duration);
  }
}
