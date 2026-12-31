import Phaser from 'phaser';
import { W, H, POCKETS, BALL_COLORS } from '../game/constants.ts';
import { VIEW_W, VIEW_H, OX, OY, RAIL, FRAME_X, FRAME_Y, FRAME_W, FRAME_H } from './layout.ts';

function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return { canvas, ctx };
}

/** 生成 16 颗球的贴图（128px，带高光、边缘阴影、号码圆与花色条带） */
export function createBallTextures(scene: Phaser.Scene): void {
  const size = 128;
  const c = size / 2;
  const r = 60;
  for (let id = 0; id <= 15; id++) {
    const key = `ball-${id}`;
    if (scene.textures.exists(key)) continue;
    const { canvas, ctx } = makeCanvas(size, size);
    const color = BALL_COLORS[id];
    const isStripe = id >= 9 && id <= 15;

    ctx.save();
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.clip();

    if (id === 0) {
      const g = ctx.createRadialGradient(c - 20, c - 22, 4, c, c, r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.55, '#f7f2e4');
      g.addColorStop(1, '#cfc7b4');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
      // 红点母球
      ctx.fillStyle = 'rgba(196, 48, 40, 0.82)';
      for (const [dx, dy] of [
        [-26, -24],
        [26, -24],
        [-26, 24],
        [26, 24],
        [0, 0],
      ]) {
        ctx.beginPath();
        ctx.arc(c + dx, c + dy, 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (isStripe) {
      const base = ctx.createRadialGradient(c - 20, c - 22, 4, c, c, r);
      base.addColorStop(0, '#ffffff');
      base.addColorStop(0.6, '#f5f1e6');
      base.addColorStop(1, '#c9c2b0');
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, size, size);

      const band = ctx.createLinearGradient(0, 30, 0, 98);
      band.addColorStop(0, color);
      band.addColorStop(0.5, lighten(color, 0.22));
      band.addColorStop(1, darken(color, 0.18));
      ctx.fillStyle = band;
      ctx.fillRect(0, 30, size, 68);
    } else {
      const g = ctx.createRadialGradient(c - 20, c - 22, 4, c, c, r);
      if (id === 8) {
        g.addColorStop(0, '#4b4f56');
        g.addColorStop(0.45, '#1d2024');
        g.addColorStop(1, '#050607');
      } else {
        g.addColorStop(0, lighten(color, 0.35));
        g.addColorStop(0.55, color);
        g.addColorStop(1, darken(color, 0.32));
      }
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
    }

    // 号码白圆
    if (id !== 0) {
      const nc = ctx.createLinearGradient(c, c - 23, c, c + 23);
      nc.addColorStop(0, '#ffffff');
      nc.addColorStop(1, '#e6e1d4');
      ctx.beginPath();
      ctx.arc(c, c, 23, 0, Math.PI * 2);
      ctx.fillStyle = nc;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.stroke();

      ctx.fillStyle = '#17191c';
      ctx.font = `900 ${id >= 10 ? 29 : 34}px "Arial Black", "Arial", "Microsoft YaHei", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(id), c, c + 2);
    }

    // 球体高光
    const hl = ctx.createRadialGradient(c - 22, c - 26, 1, c - 22, c - 26, 34);
    hl.addColorStop(0, 'rgba(255,255,255,0.72)');
    hl.addColorStop(0.5, 'rgba(255,255,255,0.18)');
    hl.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = hl;
    ctx.fillRect(0, 0, size, size);

    // 点状镜面高光
    ctx.save();
    ctx.translate(c - 23, c - 28);
    ctx.rotate(-0.55);
    const sp = ctx.createRadialGradient(0, 0, 0, 0, 0, 10);
    sp.addColorStop(0, 'rgba(255,255,255,0.95)');
    sp.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.scale(1.25, 0.72);
    ctx.fillStyle = sp;
    ctx.beginPath();
    ctx.arc(0, 0, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 边缘暗角
    const rim = ctx.createRadialGradient(c - 8, c - 8, r * 0.5, c, c, r);
    rim.addColorStop(0, 'rgba(0,0,0,0)');
    rim.addColorStop(0.8, 'rgba(0,0,0,0.16)');
    rim.addColorStop(1, 'rgba(0,0,0,0.5)');
    ctx.fillStyle = rim;
    ctx.fillRect(0, 0, size, size);

    // 底部反光弧
    ctx.beginPath();
    ctx.arc(c, c, r - 5, Math.PI * 0.12, Math.PI * 0.72);
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 5;
    ctx.stroke();

    ctx.restore();

    // 外轮廓
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.stroke();

    scene.textures.addCanvas(key, canvas);
  }
}

/** 击球粉尘粒子贴图 */
export function createChalkTexture(scene: Phaser.Scene): void {
  const key = 'chalk';
  if (scene.textures.exists(key)) return;
  const { canvas, ctx } = makeCanvas(24, 24);
  const g = ctx.createRadialGradient(12, 12, 0, 12, 12, 12);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.4, 'rgba(255,250,235,0.55)');
  g.addColorStop(1, 'rgba(255,250,235,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 24, 24);
  scene.textures.addCanvas(key, canvas);
}

/** 生成整张球桌场景背景（暗色球房 + 木框 + 台呢 + 库边 + 袋口 + 瞄准点） */
export function createTableTexture(scene: Phaser.Scene): void {
  const key = 'table-bg';
  if (scene.textures.exists(key)) return;
  const { canvas, ctx } = makeCanvas(VIEW_W, VIEW_H);

  // ---- 球房背景 ----
  const bg = ctx.createRadialGradient(VIEW_W / 2, VIEW_H * 0.48, 80, VIEW_W / 2, VIEW_H * 0.5, 760);
  bg.addColorStop(0, '#16241f');
  bg.addColorStop(0.45, '#0c1512');
  bg.addColorStop(1, '#050908');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  // 背景细微颗粒
  for (let i = 0; i < 2600; i++) {
    const x = Math.random() * VIEW_W;
    const y = Math.random() * VIEW_H;
    ctx.fillStyle = `rgba(${Math.random() > 0.5 ? '255,255,255' : '0,0,0'},${0.015 + Math.random() * 0.02})`;
    ctx.fillRect(x, y, 1.2, 1.2);
  }

  // ---- 木框 ----
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.72)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 14;
  roundRect(ctx, FRAME_X, FRAME_Y, FRAME_W, FRAME_H, 22);
  const wood = ctx.createLinearGradient(0, FRAME_Y, 0, FRAME_Y + FRAME_H);
  wood.addColorStop(0, '#7a4a28');
  wood.addColorStop(0.18, '#5d3520');
  wood.addColorStop(0.5, '#4a2917');
  wood.addColorStop(0.82, '#3a2013');
  wood.addColorStop(1, '#2a160d');
  ctx.fillStyle = wood;
  ctx.fill();
  ctx.restore();

  // 木纹
  ctx.save();
  roundRect(ctx, FRAME_X, FRAME_Y, FRAME_W, FRAME_H, 22);
  ctx.clip();
  for (let i = 0; i < 150; i++) {
    const y = FRAME_Y + Math.random() * FRAME_H;
    ctx.strokeStyle = `rgba(${Math.random() > 0.5 ? '255,214,170' : '20,8,2'},${0.025 + Math.random() * 0.045})`;
    ctx.lineWidth = 1 + Math.random() * 1.4;
    ctx.beginPath();
    ctx.moveTo(FRAME_X, y);
    const wob = (Math.random() - 0.5) * 8;
    ctx.bezierCurveTo(FRAME_X + FRAME_W * 0.33, y + wob, FRAME_X + FRAME_W * 0.66, y - wob, FRAME_X + FRAME_W, y + wob * 0.4);
    ctx.stroke();
  }
  // 顶部倒角高光
  const bev = ctx.createLinearGradient(0, FRAME_Y, 0, FRAME_Y + 10);
  bev.addColorStop(0, 'rgba(255,220,170,0.35)');
  bev.addColorStop(1, 'rgba(255,220,170,0)');
  ctx.fillStyle = bev;
  ctx.fillRect(FRAME_X, FRAME_Y, FRAME_W, 10);
  ctx.restore();

  // 外描边 + 内嵌黄铜细线
  roundRect(ctx, FRAME_X, FRAME_Y, FRAME_W, FRAME_H, 22);
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = 'rgba(20,10,4,0.85)';
  ctx.stroke();

  roundRect(ctx, FRAME_X + 7, FRAME_Y + 7, FRAME_W - 14, FRAME_H - 14, 16);
  ctx.lineWidth = 1.3;
  ctx.strokeStyle = 'rgba(214, 170, 92, 0.34)';
  ctx.stroke();

  // ---- 台呢 ----
  ctx.save();
  ctx.beginPath();
  ctx.rect(OX, OY, W, H);
  ctx.clip();
  const cloth = ctx.createRadialGradient(OX + W * 0.46, OY + H * 0.42, 30, OX + W / 2, OY + H / 2, W * 0.68);
  cloth.addColorStop(0, '#1e7a5c');
  cloth.addColorStop(0.5, '#17654c');
  cloth.addColorStop(1, '#0e4736');
  ctx.fillStyle = cloth;
  ctx.fillRect(OX, OY, W, H);

  // 台呢绒毛质感
  for (let i = 0; i < 9000; i++) {
    const x = OX + Math.random() * W;
    const y = OY + Math.random() * H;
    const light = Math.random() > 0.5;
    ctx.fillStyle = light ? `rgba(120,220,180,${0.02 + Math.random() * 0.025})` : `rgba(0,30,20,${0.025 + Math.random() * 0.035})`;
    ctx.fillRect(x, y, 1.3, 1.3);
  }

  // 台面边缘暗角
  const edge = ctx.createLinearGradient(OX, OY, OX, OY + H);
  edge.addColorStop(0, 'rgba(0,0,0,0.32)');
  edge.addColorStop(0.08, 'rgba(0,0,0,0)');
  edge.addColorStop(0.92, 'rgba(0,0,0,0)');
  edge.addColorStop(1, 'rgba(0,0,0,0.32)');
  ctx.fillStyle = edge;
  ctx.fillRect(OX, OY, W, H);
  const edge2 = ctx.createLinearGradient(OX, OY, OX + W, OY);
  edge2.addColorStop(0, 'rgba(0,0,0,0.26)');
  edge2.addColorStop(0.06, 'rgba(0,0,0,0)');
  edge2.addColorStop(0.94, 'rgba(0,0,0,0)');
  edge2.addColorStop(1, 'rgba(0,0,0,0.26)');
  ctx.fillStyle = edge2;
  ctx.fillRect(OX, OY, W, H);

  // 台面灯光反射
  const sheen = ctx.createLinearGradient(OX, OY, OX + W * 0.55, OY + H);
  sheen.addColorStop(0, 'rgba(210,255,235,0.07)');
  sheen.addColorStop(0.4, 'rgba(210,255,235,0.015)');
  sheen.addColorStop(1, 'rgba(210,255,235,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(OX, OY, W, H);

  // 开球线 & 置球点
  ctx.strokeStyle = 'rgba(235, 245, 235, 0.14)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(OX + W * 0.25, OY);
  ctx.lineTo(OX + W * 0.25, OY + H);
  ctx.stroke();

  ctx.fillStyle = 'rgba(10, 30, 22, 0.42)';
  ctx.beginPath();
  ctx.arc(OX + W * 0.75, OY + H / 2, 3.4, 0, Math.PI * 2);
  ctx.fill();

  // 台面四周内阴影
  const inner = ctx.createLinearGradient(OX, OY, OX, OY + 22);
  inner.addColorStop(0, 'rgba(0,0,0,0.38)');
  inner.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = inner;
  ctx.fillRect(OX, OY, W, 22);
  const innerB = ctx.createLinearGradient(OX, OY + H - 22, OX, OY + H);
  innerB.addColorStop(0, 'rgba(0,0,0,0)');
  innerB.addColorStop(1, 'rgba(0,0,0,0.38)');
  ctx.fillStyle = innerB;
  ctx.fillRect(OX, OY + H - 22, W, 22);
  ctx.restore();

  // ---- 库边（带袋口缺口） ----
  drawCushions(ctx);

  // ---- 瞄准点（钻石标记） ----
  const diamond = (x: number, y: number) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = 'rgba(244, 228, 190, 0.86)';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 3;
    ctx.fillRect(-2.9, -2.9, 5.8, 5.8);
    ctx.restore();
  };
  const railMidTop = FRAME_Y + RAIL / 2;
  const railMidBottom = FRAME_Y + FRAME_H - RAIL / 2;
  for (let k = 1; k <= 7; k++) {
    if (k === 4) continue;
    diamond(OX + (W * k) / 8, railMidTop);
    diamond(OX + (W * k) / 8, railMidBottom);
  }
  for (const frac of [0.25, 0.5, 0.75]) {
    diamond(FRAME_X + RAIL / 2, OY + H * frac);
    diamond(FRAME_X + FRAME_W - RAIL / 2, OY + H * frac);
  }

  // ---- 袋口 ----
  drawPockets(ctx);

  scene.textures.addCanvas(key, canvas);
}

function drawCushions(ctx: CanvasRenderingContext2D): void {
  const thick = 17;
  const cornerGap = 30;
  const sideGap = 31;
  const seg = (x: number, y: number, w: number, h: number, horizontal: boolean) => {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 2;
    roundRect(ctx, x, y, w, h, 4);
    const g = horizontal ? ctx.createLinearGradient(0, y, 0, y + h) : ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, '#0c3d2d');
    g.addColorStop(0.45, '#176149');
    g.addColorStop(1, '#238060');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();
    // 内侧高光棱线
    ctx.strokeStyle = 'rgba(140, 230, 190, 0.35)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    if (horizontal) {
      const ly = y + h - 2;
      ctx.moveTo(x + 4, ly);
      ctx.lineTo(x + w - 4, ly);
    } else {
      const lx = x + w - 2;
      ctx.moveTo(lx, y + 4);
      ctx.lineTo(lx, y + h - 4);
    }
    ctx.stroke();
  };

  // 上下库：左右两段
  for (const top of [true, false]) {
    const y = top ? OY - thick : OY + H;
    seg(OX + cornerGap, y, W / 2 - sideGap - cornerGap, thick, true);
    seg(OX + W / 2 + sideGap, y, W / 2 - sideGap - cornerGap, thick, true);
  }
  // 左右库：整段
  seg(OX - thick, OY + cornerGap, thick, H - cornerGap * 2, false);
  seg(OX + W, OY + cornerGap, thick, H - cornerGap * 2, false);
}

function drawPockets(ctx: CanvasRenderingContext2D): void {
  for (const p of POCKETS) {
    const sx = OX + p.x;
    const sy = OY + p.y;
    const vr = p.r + 5.5;

    // 皮革/黄铜外圈
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.7)';
    ctx.shadowBlur = 8;
    const rim = ctx.createRadialGradient(sx - vr * 0.35, sy - vr * 0.35, vr * 0.2, sx, sy, vr + 1);
    rim.addColorStop(0, '#7a5a30');
    rim.addColorStop(0.55, '#3a2614');
    rim.addColorStop(1, '#150d07');
    ctx.beginPath();
    ctx.arc(sx, sy, vr, 0, Math.PI * 2);
    ctx.fillStyle = rim;
    ctx.fill();
    ctx.restore();

    // 洞
    const hole = ctx.createRadialGradient(sx + vr * 0.12, sy + vr * 0.15, 1, sx, sy, vr * 0.86);
    hole.addColorStop(0, '#000000');
    hole.addColorStop(0.72, '#020806');
    hole.addColorStop(1, '#0a1c14');
    ctx.beginPath();
    ctx.arc(sx, sy, vr * 0.86, 0, Math.PI * 2);
    ctx.fillStyle = hole;
    ctx.fill();

    // 高光弧
    ctx.beginPath();
    ctx.arc(sx, sy, vr - 1.5, Math.PI * 1.05, Math.PI * 1.62);
    ctx.strokeStyle = 'rgba(255, 226, 170, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function parseHex(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function lighten(hex: string, amt: number): string {
  const [r, g, b] = parseHex(hex);
  const f = (v: number) => Math.round(v + (255 - v) * amt);
  return `rgb(${f(r)}, ${f(g)}, ${f(b)})`;
}

function darken(hex: string, amt: number): string {
  const [r, g, b] = parseHex(hex);
  const f = (v: number) => Math.round(v * (1 - amt));
  return `rgb(${f(r)}, ${f(g)}, ${f(b)})`;
}
