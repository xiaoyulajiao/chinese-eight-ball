import Phaser from 'phaser';
import './style.css';
import { MatchEngine } from './game/match.ts';
import { Sfx } from './audio/sfx.ts';
import { Hud } from './ui/hud.ts';
import { TableScene, type SceneCtx } from './render/TableScene.ts';
import { VIEW_W, VIEW_H } from './render/layout.ts';
import { OnlineClient } from './net/online.ts';

const engine = new MatchEngine();
const sfx = new Sfx();
const online = new OnlineClient(engine);

function backToMenu(): void {
  if (engine.state.mode === 'online' && online.inSession) {
    online.leaveToMenu();
    return;
  }
  engine.resetToMenu();
}

const hud = new Hud(
  engine,
  {
    startGame(mode, difficulty) {
      if (mode === 'online') return;
      engine.start(mode, difficulty);
    },
    restart() {
      const s = engine.state;
      if (s.mode === 'online') {
        online.requestRematch();
        return;
      }
      engine.start(s.mode, s.difficulty);
    },
    backToMenu,
    togglePause() {
      const s = engine.state;
      if (s.phase === 'menu' || s.phase === 'gameover') return;
      s.paused = !s.paused;
    },
    toggleMute() {
      sfx.setMuted(!sfx.muted);
      hud.setMuted(sfx.muted);
    },
    uiClick() {
      sfx.unlock();
      sfx.click();
    },
    setSpin(x, y) {
      engine.setCueSpin(x, y);
    },
  },
  online,
);

online.setCallbacks({
  onChange: () => hud.refreshOnline(),
  onToast: (text, tone, duration) => hud.toast(text, tone, duration),
});

const ctx: SceneCtx = { engine, sfx, hud, net: online };

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: VIEW_W,
  height: VIEW_H,
  backgroundColor: '#050908',
  scene: [TableScene],
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  render: {
    antialias: true,
    roundPixels: false,
  },
  audio: { noAudio: true },
  banner: false,
  callbacks: {
    preBoot: (g) => {
      g.registry.set('ctx', ctx);
    },
  },
});

// 首次交互解锁音频
window.addEventListener('pointerdown', () => sfx.unlock(), { once: true });

// Esc 暂停 / 关闭叠加层
window.addEventListener('keydown', (e) => {
  if (e.code !== 'Escape') return;
  const s = engine.state;
  if (s.phase === 'menu') return;
  if (s.phase === 'gameover') {
    backToMenu();
    return;
  }
  s.paused = !s.paused;
  sfx.click();
});

// 切到后台自动暂停（联网对战不自动暂停，避免对手回合推进时画面停滞）
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  const s = engine.state;
  if (s.mode === 'online') return;
  if (s.phase === 'placing' || s.phase === 'aiming' || s.phase === 'shooting') s.paused = true;
});

// 调试 / 自动化测试入口
(window as unknown as { __billiards?: unknown }).__billiards = { engine, game, sfx, hud, online };
