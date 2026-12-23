/* 荣耀峡谷 — Canvas 渲染（全部为程序化绘制，无图片资源；人物造型见 figure.js） */
(function (root) {
  'use strict';
  const M = root.MOBA;
  const W = M.WORLD;
  const TAU = Math.PI * 2;
  const TEAM = M.TEAM_COLOR;
  const TEAM_DARK = ['#1c4a7a', '#7a2323', '#5e4a12'];
  const ME_COLOR = '#6dff8f';
  const FONT = '"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif';
  const FOOT = 14; // 英雄脚底相对单位坐标的下移量：人物站在碰撞圆的下沿附近
  const MINION_SCALE = { melee: 0.64, ranged: 0.6, siege: 1, super: 0.95 };

  function seeded(seed) {
    let a = seed;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function rgba(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }

  class Renderer {
    constructor(canvas, mini) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.mini = mini;
      this.mctx = mini.getContext('2d');
      this.cam = { x: W / 2, y: W / 2 };
      this.scale = 1;
      this.dpr = 1;
      this.shake = 0;
      this.focus = null;
      this.clock = 0;
      this.dt = 0;
      this.anim = new WeakMap(); // 每个单位的造型动画状态（朝向、步伐、挥击进度）
      this.terrain = this.buildTerrain();
      this.miniBg = document.createElement('canvas');
      this.miniBg.width = this.miniBg.height = 256;
      this.miniBg.getContext('2d').drawImage(this.terrain, 0, 0, 256, 256);
      this.resize();
    }

    resize() {
      const w = window.innerWidth;
      const h = window.innerHeight;
      // 限制画布总像素（约 500 万），避免大屏高分屏下每帧填充过多像素
      const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(5e6 / (w * h))));
      this.dpr = dpr;
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      const s = Math.min(h / 880, w / 1350);
      this.scale = Math.max(0.42, Math.min(1.5, s)) * dpr;
      const ms = Math.round(this.mini.clientWidth * dpr) || 360;
      this.mini.width = this.mini.height = ms;
    }

    snap(x, y) {
      this.cam.x = x;
      this.cam.y = y;
    }

    screenToWorld(sx, sy) {
      return {
        x: (sx * this.dpr - this.canvas.width / 2) / this.scale + this.cam.x,
        y: (sy * this.dpr - this.canvas.height / 2) / this.scale + this.cam.y,
      };
    }

    /* ---------- 地形（只绘制一次） ---------- */

    buildTerrain() {
      const S = 0.5;
      const c = document.createElement('canvas');
      c.width = c.height = W * S;
      const x = c.getContext('2d');
      x.scale(S, S);
      const rnd = seeded(20261113);

      const g = x.createLinearGradient(0, W, W, 0);
      g.addColorStop(0, '#1b3a35');
      g.addColorStop(0.5, '#25432c');
      g.addColorStop(1, '#3b3a27');
      x.fillStyle = g;
      x.fillRect(0, 0, W, W);
      for (let i = 0; i < 1100; i++) {
        const px = rnd() * W;
        const py = rnd() * W;
        const r = 40 + rnd() * 150;
        x.fillStyle = rnd() < 0.5 ? 'rgba(120,170,90,0.045)' : 'rgba(8,24,18,0.07)';
        x.beginPath();
        x.arc(px, py, r, 0, TAU);
        x.fill();
      }

      // 河道：沿对角线，与中路垂直
      const river = () => {
        x.beginPath();
        x.moveTo(560, 560);
        x.bezierCurveTo(1100, 900, 1300, 1500, 2000, 2000);
        x.bezierCurveTo(2700, 2500, 2900, 3100, 3440, 3440);
      };
      x.lineCap = 'round';
      x.lineJoin = 'round';
      river();
      x.strokeStyle = 'rgba(12,40,52,0.55)';
      x.lineWidth = 330;
      x.stroke();
      river();
      x.strokeStyle = '#1f5f7c';
      x.lineWidth = 280;
      x.stroke();
      river();
      x.strokeStyle = '#2b7b98';
      x.lineWidth = 200;
      x.stroke();
      river();
      x.strokeStyle = 'rgba(120,210,230,0.16)';
      x.lineWidth = 90;
      x.stroke();
      for (let i = 0; i < 260; i++) {
        const t = rnd();
        const bx = 560 + (3440 - 560) * t + (rnd() - 0.5) * 220;
        const by = 560 + (3440 - 560) * t + (rnd() - 0.5) * 220;
        x.strokeStyle = 'rgba(190,240,250,0.16)';
        x.lineWidth = 3;
        x.beginPath();
        x.moveTo(bx - 14, by);
        x.quadraticCurveTo(bx, by - 6, bx + 14, by);
        x.stroke();
      }

      // 基地平台
      for (let team = 0; team < 2; team++) {
        const F = M.FOUNTAIN[team];
        const C = M.CRYSTAL[team];
        x.strokeStyle = '#4a4a44';
        x.lineWidth = 260;
        x.beginPath();
        x.moveTo(F.x, F.y);
        x.lineTo(C.x, C.y);
        x.stroke();
        x.fillStyle = '#4a4a44';
        x.beginPath();
        x.arc(C.x, C.y, 330, 0, TAU);
        x.fill();
        x.beginPath();
        x.arc(F.x, F.y, M.FOUNTAIN_R + 30, 0, TAU);
        x.fill();
      }

      // 兵线
      const lanePath = (lane) => {
        x.beginPath();
        lane.pts.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py)));
      };
      for (const [w, col] of [[262, '#2c2b22'], [236, '#676350'], [210, '#7a7560']]) {
        for (const id of M.LANE_IDS) {
          lanePath(M.LANES[id]);
          x.strokeStyle = col;
          x.lineWidth = w;
          x.stroke();
        }
      }
      for (let i = 0; i < 5200; i++) {
        const px = rnd() * W;
        const py = rnd() * W;
        let on = false;
        for (const id of M.LANE_IDS) {
          if (M.laneProject(M.LANES[id], px, py).d < 96) {
            on = true;
            break;
          }
        }
        if (!on) continue;
        x.fillStyle = rnd() < 0.5 ? 'rgba(255,245,210,0.07)' : 'rgba(20,18,10,0.1)';
        x.beginPath();
        x.ellipse(px, py, 6 + rnd() * 16, 4 + rnd() * 9, rnd() * 3, 0, TAU);
        x.fill();
      }

      // 基地装饰
      for (let team = 0; team < 2; team++) {
        const F = M.FOUNTAIN[team];
        const C = M.CRYSTAL[team];
        const col = TEAM[team];
        x.fillStyle = '#5a5a52';
        x.beginPath();
        x.arc(C.x, C.y, 290, 0, TAU);
        x.fill();
        x.strokeStyle = rgba(col, 0.5);
        x.lineWidth = 8;
        x.beginPath();
        x.arc(C.x, C.y, 250, 0, TAU);
        x.stroke();
        x.strokeStyle = rgba(col, 0.25);
        x.lineWidth = 4;
        x.beginPath();
        x.arc(C.x, C.y, 150, 0, TAU);
        x.stroke();
        const fg = x.createRadialGradient(F.x, F.y, 40, F.x, F.y, M.FOUNTAIN_R);
        fg.addColorStop(0, rgba(col, 0.34));
        fg.addColorStop(0.75, rgba(col, 0.1));
        fg.addColorStop(1, 'rgba(70,70,64,1)');
        x.fillStyle = fg;
        x.beginPath();
        x.arc(F.x, F.y, M.FOUNTAIN_R, 0, TAU);
        x.fill();
        x.strokeStyle = rgba(col, 0.6);
        x.lineWidth = 8;
        x.beginPath();
        x.arc(F.x, F.y, M.FOUNTAIN_R, 0, TAU);
        x.stroke();
      }

      // 野区营地石环
      for (const c2 of M.CAMPS) {
        const R = c2.type === 'boss' ? 190 : 130;
        x.fillStyle = 'rgba(10,20,16,0.28)';
        x.beginPath();
        x.arc(c2.x, c2.y, R, 0, TAU);
        x.fill();
        const n = c2.type === 'boss' ? 14 : 10;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + rnd() * 0.2;
          x.fillStyle = c2.type === 'boss' ? '#4b4660' : '#5c5f58';
          x.beginPath();
          x.ellipse(c2.x + Math.cos(a) * R, c2.y + Math.sin(a) * R, 16 + rnd() * 10, 12 + rnd() * 8, a, 0, TAU);
          x.fill();
        }
      }

      // 草丛、碎石、花
      const offLane = (px, py) => {
        for (const id of M.LANE_IDS) if (M.laneProject(M.LANES[id], px, py).d < 150) return false;
        for (let team = 0; team < 2; team++) {
          if (Math.hypot(px - M.FOUNTAIN[team].x, py - M.FOUNTAIN[team].y) < M.FOUNTAIN_R + 60) return false;
          if (Math.hypot(px - M.CRYSTAL[team].x, py - M.CRYSTAL[team].y) < 350) return false;
        }
        return true;
      };
      for (let i = 0; i < 3600; i++) {
        const px = rnd() * W;
        const py = rnd() * W;
        if (!offLane(px, py)) continue;
        const inRiver = Math.abs(px - py) < 190 && px > 520 && px < 3480;
        const k = rnd();
        if (inRiver) {
          if (k < 0.25) {
            x.fillStyle = 'rgba(60,150,90,0.55)';
            x.beginPath();
            x.arc(px, py, 9 + rnd() * 8, 0.3, TAU - 0.3);
            x.lineTo(px, py);
            x.fill();
          }
          continue;
        }
        if (k < 0.62) {
          x.strokeStyle = rnd() < 0.5 ? 'rgba(126,186,96,0.5)' : 'rgba(70,130,74,0.6)';
          x.lineWidth = 3;
          for (let j = -1; j <= 1; j++) {
            x.beginPath();
            x.moveTo(px + j * 5, py);
            x.lineTo(px + j * 10, py - 12 - rnd() * 8);
            x.stroke();
          }
        } else if (k < 0.8) {
          x.fillStyle = 'rgba(14,34,24,0.4)';
          x.beginPath();
          x.ellipse(px + 3, py + 4, 18, 11, 0, 0, TAU);
          x.fill();
          x.fillStyle = rnd() < 0.5 ? '#6b7068' : '#585c55';
          x.beginPath();
          x.ellipse(px, py, 10 + rnd() * 10, 7 + rnd() * 6, rnd() * 3, 0, TAU);
          x.fill();
        } else if (k < 0.9) {
          x.fillStyle = ['#f2d16b', '#e88fb0', '#bfe0ff'][(rnd() * 3) | 0];
          for (let j = 0; j < 3; j++) {
            x.beginPath();
            x.arc(px + (rnd() - 0.5) * 22, py + (rnd() - 0.5) * 22, 3, 0, TAU);
            x.fill();
          }
        } else {
          x.fillStyle = 'rgba(40,96,56,0.5)';
          x.beginPath();
          x.arc(px, py, 22 + rnd() * 22, 0, TAU);
          x.fill();
          x.fillStyle = 'rgba(70,130,74,0.4)';
          x.beginPath();
          x.arc(px - 6, py - 6, 14 + rnd() * 10, 0, TAU);
          x.fill();
        }
      }

      x.strokeStyle = '#0d1a16';
      x.lineWidth = 40;
      x.strokeRect(0, 0, W, W);
      return c;
    }

    /* ---------- 每帧绘制 ---------- */

    draw(game, me, dt) {
      const ctx = this.ctx;
      const cw = this.canvas.width;
      const ch = this.canvas.height;
      const s = this.scale;
      this.clock += dt;
      this.dt = dt;

      const follow = this.focus || me;
      if (follow) {
        const k = Math.min(1, dt * (this.focus ? 3 : 12));
        this.cam.x += (follow.x - this.cam.x) * k;
        this.cam.y += (follow.y - this.cam.y) * k;
      }
      const vw = cw / s;
      const vh = ch / s;
      const pad = 160;
      this.cam.x = vw >= W + pad * 2 ? W / 2 : Math.max(vw / 2 - pad, Math.min(W - vw / 2 + pad, this.cam.x));
      this.cam.y = vh >= W + pad * 2 ? W / 2 : Math.max(vh / 2 - pad, Math.min(W - vh / 2 + pad, this.cam.y));

      let ox = 0;
      let oy = 0;
      if (this.shake > 0) {
        this.shake = Math.max(0, this.shake - dt * 30);
        ox = (Math.random() - 0.5) * this.shake * s;
        oy = (Math.random() - 0.5) * this.shake * s;
      }

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#08110e';
      ctx.fillRect(0, 0, cw, ch);
      ctx.setTransform(s, 0, 0, s, cw / 2 - this.cam.x * s + ox, ch / 2 - this.cam.y * s + oy);
      ctx.drawImage(this.terrain, 0, 0, W, W);

      const x0 = this.cam.x - vw / 2 - 200;
      const x1 = this.cam.x + vw / 2 + 200;
      const y0 = this.cam.y - vh / 2 - 200;
      const y1 = this.cam.y + vh / 2 + 200;
      const vis = (o, m) => o.x > x0 - (m || 0) && o.x < x1 + (m || 0) && o.y > y0 - (m || 0) && o.y < y1 + (m || 0);
      const myTeam = me ? me.team : 0;

      this.drawFountains(ctx);
      for (const z of game.zones) if (vis(z, z.radius)) this.drawZone(ctx, z);
      for (const f of game.fx) if (vis(f, 300)) this.drawFxGround(ctx, f);
      if (me && me.alive && me.input.moveTo) this.drawMoveMarker(ctx, me.input.moveTo);

      for (const st of game.structures) if (vis(st, 600)) this.drawStructure(ctx, game, st, me);

      const list = [];
      for (const u of game.units) {
        if (!u.alive || u.kind === 'tower' || u.kind === 'crystal') continue;
        if (vis(u)) list.push(u);
      }
      list.sort((a, b) => a.y - b.y);
      for (const u of list) {
        if (u.kind === 'minion') this.drawMinion(ctx, u, myTeam);
        else if (u.kind === 'monster') this.drawMonster(ctx, u);
        else this.drawHero(ctx, u, me);
      }

      for (const p of game.projectiles) if (vis(p)) this.drawProjectile(ctx, p);
      for (const f of game.fx) if (vis(f, 300)) this.drawFxTop(ctx, f);
      this.drawTexts(ctx, game);

      this.drawMinimap(game, me, vw, vh);
    }

    drawFountains(ctx) {
      const t = this.clock;
      for (let team = 0; team < 2; team++) {
        const F = M.FOUNTAIN[team];
        const k = (t * 0.4 + team * 0.5) % 1;
        ctx.strokeStyle = rgba(TEAM[team], (1 - k) * 0.5);
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(F.x, F.y, 60 + k * (M.FOUNTAIN_R - 80), 0, TAU);
        ctx.stroke();
      }
    }

    drawMoveMarker(ctx, p) {
      const k = (this.clock * 1.6) % 1;
      ctx.strokeStyle = `rgba(109,255,143,${0.8 - k * 0.6})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 10 + k * 16, 0, TAU);
      ctx.stroke();
    }

    drawZone(ctx, z) {
      const pre = z.t < z.delay;
      ctx.fillStyle = rgba(z.color, pre ? 0.12 : 0.2);
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = rgba(z.color, 0.75);
      ctx.lineWidth = 4;
      ctx.setLineDash([18, 12]);
      ctx.lineDashOffset = -this.clock * 60;
      ctx.stroke();
      ctx.setLineDash([]);
      if (pre) {
        ctx.fillStyle = rgba(z.color, 0.25);
        ctx.beginPath();
        ctx.arc(z.x, z.y, z.radius * (z.t / z.delay), 0, TAU);
        ctx.fill();
      } else {
        // 多段法术：落下的流星
        const n = 5;
        for (let i = 0; i < n; i++) {
          const ph = (this.clock * 2.2 + i / n) % 1;
          const a = i * 2.4 + Math.floor(this.clock * 2.2 + i / n) * 1.7;
          const px = z.x + Math.cos(a) * z.radius * 0.6;
          const py = z.y + Math.sin(a) * z.radius * 0.6;
          ctx.strokeStyle = rgba(z.color, 0.9 * (1 - ph));
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.moveTo(px + 60 * (1 - ph), py - 160 * (1 - ph));
          ctx.lineTo(px + 30 * (1 - ph), py - 80 * (1 - ph));
          ctx.stroke();
        }
      }
    }

    drawFxGround(ctx, f) {
      const k = f.t / f.life;
      switch (f.type) {
        case 'telegraph':
          ctx.fillStyle = rgba(f.color, 0.14);
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, TAU);
          ctx.fill();
          ctx.strokeStyle = rgba(f.color, 0.8);
          ctx.lineWidth = 4;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r * (1 - k), 0, TAU);
          ctx.stroke();
          break;
        case 'burst':
          ctx.fillStyle = rgba(f.color, (1 - k) * 0.42);
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r * (0.55 + 0.45 * k), 0, TAU);
          ctx.fill();
          break;
        case 'trail':
          ctx.fillStyle = rgba(f.color, (1 - k) * 0.4);
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, TAU);
          ctx.fill();
          break;
        case 'boom': {
          ctx.fillStyle = `rgba(255,180,80,${(1 - k) * 0.5})`;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r * (0.3 + 0.7 * k), 0, TAU);
          ctx.fill();
          ctx.strokeStyle = `rgba(255,240,200,${1 - k})`;
          ctx.lineWidth = 10 * (1 - k) + 2;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r * k * 1.3, 0, TAU);
          ctx.stroke();
          break;
        }
      }
    }

    drawFxTop(ctx, f) {
      const k = f.t / f.life;
      switch (f.type) {
        case 'ring':
          ctx.strokeStyle = rgba(f.color, 1 - k);
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r0 + (f.r1 - f.r0) * k, 0, TAU);
          ctx.stroke();
          break;
        case 'spin': {
          const a = k * TAU * 1.2;
          ctx.strokeStyle = rgba(f.color, 1 - k);
          ctx.lineWidth = 16;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r * 0.82, a, a + 3.6);
          ctx.stroke();
          ctx.strokeStyle = `rgba(255,255,255,${(1 - k) * 0.7})`;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r * 0.9, a + 0.4, a + 3.2);
          ctx.stroke();
          ctx.lineCap = 'butt';
          break;
        }
        case 'slash': {
          const spread = f.wide ? 1.4 : 0.85;
          ctx.strokeStyle = rgba(f.color, 1 - k);
          ctx.lineWidth = f.wide ? 12 : 7;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r * (0.75 + 0.25 * k), f.a - spread, f.a + spread);
          ctx.stroke();
          ctx.strokeStyle = `rgba(255,255,255,${(1 - k) * 0.8})`;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r * (0.8 + 0.25 * k), f.a - spread * 0.7, f.a + spread * 0.7);
          ctx.stroke();
          ctx.lineCap = 'butt';
          break;
        }
        case 'line':
          ctx.strokeStyle = rgba(f.color, 1 - k);
          ctx.lineWidth = 8 * (1 - k) + 1;
          ctx.beginPath();
          ctx.moveTo(f.x, f.y);
          ctx.lineTo(f.x2, f.y2);
          ctx.stroke();
          break;
        case 'pop':
          ctx.strokeStyle = rgba(TEAM[f.team], 1 - k);
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r * (1 + k * 1.4), 0, TAU);
          ctx.stroke();
          break;
        case 'death': {
          ctx.strokeStyle = rgba(TEAM[f.team], 1 - k);
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r * (1 + k * 3), 0, TAU);
          ctx.stroke();
          ctx.strokeStyle = `rgba(255,255,255,${1 - k})`;
          ctx.lineWidth = 4;
          for (let i = 0; i < 8; i++) {
            const a = (i / 8) * TAU;
            ctx.beginPath();
            ctx.moveTo(f.x + Math.cos(a) * (20 + k * 60), f.y + Math.sin(a) * (20 + k * 60));
            ctx.lineTo(f.x + Math.cos(a) * (34 + k * 90), f.y + Math.sin(a) * (34 + k * 90));
            ctx.stroke();
          }
          break;
        }
        case 'levelup': {
          const u = f.unit;
          if (!u.alive) break;
          ctx.strokeStyle = `rgba(255,220,110,${1 - k})`;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.ellipse(u.x, u.y + FOOT - k * 60, 40, 15, 0, 0, TAU);
          ctx.stroke();
          ctx.font = `bold 20px ${FONT}`;
          ctx.textAlign = 'center';
          ctx.fillStyle = `rgba(255,226,130,${1 - k})`;
          ctx.fillText('升级！', u.x, u.y - 112 - k * 30);
          break;
        }
      }
    }

    bar(ctx, x, y, w, h, ratio, color, shieldRatio) {
      ctx.fillStyle = 'rgba(0,0,0,0.72)';
      ctx.fillRect(x - 1.5, y - 1.5, w + 3, h + 3);
      ctx.fillStyle = color;
      const r = Math.max(0, Math.min(1, ratio));
      ctx.fillRect(x, y, w * r, h);
      if (shieldRatio > 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        const sw = Math.min(w, w * shieldRatio);
        ctx.fillRect(Math.min(x + w * r, x + w - sw), y, sw, h);
      }
    }

    drawStructure(ctx, game, st, me) {
      const col = TEAM[st.team];
      const t = this.clock;
      if (!st.alive) {
        if (st.kind === 'crystal') return;
        ctx.fillStyle = 'rgba(20,20,18,0.5)';
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r + 6, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#4c4c46';
        for (let i = 0; i < 7; i++) {
          const a = i * 0.9 + st.id;
          ctx.beginPath();
          ctx.ellipse(st.x + Math.cos(a) * 22, st.y + Math.sin(a) * 18, 15, 10, a, 0, TAU);
          ctx.fill();
        }
        return;
      }
      const enemy = me && st.team !== me.team;
      const aimingMe = me && st.target === me;
      if (enemy && me.alive) {
        const d = Math.hypot(me.x - st.x, me.y - st.y);
        if (d < st.range + 320) {
          ctx.strokeStyle = aimingMe ? 'rgba(255,70,70,0.9)' : 'rgba(255,110,110,0.4)';
          ctx.lineWidth = aimingMe ? 5 : 3;
          ctx.setLineDash([22, 14]);
          ctx.lineDashOffset = -t * 40;
          ctx.beginPath();
          ctx.arc(st.x, st.y, st.range, 0, TAU);
          ctx.stroke();
          ctx.setLineDash([]);
          if (aimingMe) {
            ctx.fillStyle = 'rgba(255,60,60,0.07)';
            ctx.fill();
          }
        }
      }
      if (st.target && st.target.alive) {
        ctx.strokeStyle = aimingMe ? 'rgba(255,80,80,0.75)' : rgba(col, 0.28);
        ctx.lineWidth = aimingMe ? 4 : 2;
        ctx.beginPath();
        ctx.moveTo(st.x, st.y - 30);
        ctx.lineTo(st.target.x, st.target.y);
        ctx.stroke();
      }

      const vulnerable = game.vulnerable(st);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.ellipse(st.x + 6, st.y + st.r * 0.5, st.r * 1.15, st.r * 0.6, 0, 0, TAU);
      ctx.fill();

      if (st.kind === 'tower') {
        ctx.fillStyle = '#3d3f3c';
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = TEAM_DARK[st.team];
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.fillStyle = '#5a5d58';
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU + Math.PI / 6;
          const px = st.x + Math.cos(a) * (st.r - 10);
          const py = st.y - 8 + Math.sin(a) * (st.r - 10);
          if (i) ctx.lineTo(px, py);
          else ctx.moveTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        const pulse = 0.75 + Math.sin(t * 3 + st.id) * 0.25;
        ctx.fillStyle = rgba(col, 0.25 * pulse);
        ctx.beginPath();
        ctx.arc(st.x, st.y - 14, 30, 0, TAU);
        ctx.fill();
        ctx.fillStyle = st.flash > 0 ? '#ffffff' : col;
        ctx.beginPath();
        ctx.moveTo(st.x, st.y - 44);
        ctx.lineTo(st.x + 17, st.y - 14);
        ctx.lineTo(st.x, st.y + 12);
        ctx.lineTo(st.x - 17, st.y - 14);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.beginPath();
        ctx.moveTo(st.x, st.y - 44);
        ctx.lineTo(st.x + 17, st.y - 14);
        ctx.lineTo(st.x, st.y - 14);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = '#34363a';
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = col;
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.strokeStyle = rgba(col, 0.7);
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r + 18, t * 0.8, t * 0.8 + 1.8);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r + 18, t * 0.8 + Math.PI, t * 0.8 + Math.PI + 1.8);
        ctx.stroke();
        const bob = Math.sin(t * 2) * 5;
        const pulse = 0.7 + Math.sin(t * 2.5) * 0.3;
        ctx.fillStyle = rgba(col, 0.3 * pulse);
        ctx.beginPath();
        ctx.arc(st.x, st.y - 24 + bob, 62, 0, TAU);
        ctx.fill();
        ctx.fillStyle = st.flash > 0 ? '#ffffff' : col;
        ctx.beginPath();
        ctx.moveTo(st.x, st.y - 84 + bob);
        ctx.lineTo(st.x + 36, st.y - 24 + bob);
        ctx.lineTo(st.x, st.y + 30 + bob);
        ctx.lineTo(st.x - 36, st.y - 24 + bob);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.beginPath();
        ctx.moveTo(st.x, st.y - 84 + bob);
        ctx.lineTo(st.x + 36, st.y - 24 + bob);
        ctx.lineTo(st.x, st.y - 24 + bob);
        ctx.closePath();
        ctx.fill();
      }

      const bw = st.kind === 'crystal' ? 130 : 96;
      const by = st.y - (st.kind === 'crystal' ? 112 : 74);
      this.bar(ctx, st.x - bw / 2, by, bw, 8, st.hp / st.maxHp, col, 0);
      if (!vulnerable) {
        ctx.font = `bold 14px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffe9a3';
        ctx.strokeStyle = 'rgba(0,0,0,0.8)';
        ctx.lineWidth = 3;
        ctx.strokeText('不可攻击', st.x, by - 8);
        ctx.fillText('不可攻击', st.x, by - 8);
        ctx.strokeStyle = 'rgba(255,233,163,0.55)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r + 8, 0, TAU);
        ctx.stroke();
      }
    }

    // 根据单位的位移与出手时机推进造型动画；每帧每个可见单位调用一次
    animState(u) {
      let a = this.anim.get(u);
      if (!a) {
        a = { x: u.x, y: u.y, flip: Math.cos(u.facing) >= 0 ? 1 : -1, phase: (u.id * 1.7) % TAU, mv: 0, atk: 1, timer: u.atkTimer || 0 };
        this.anim.set(u, a);
      }
      const dt = this.dt;
      const c = Math.cos(u.facing);
      if (c > 0.15) a.flip = 1;
      else if (c < -0.15) a.flip = -1;
      const timer = u.atkTimer || 0;
      if (timer > a.timer + 0.05) a.atk = 0; // 攻击计时器被重置，说明刚出手
      a.timer = timer;
      if (dt > 0) {
        // 传送（回城、复活）会产生极大的瞬时速度，这里限幅
        const sp = Math.min(420, Math.hypot(u.x - a.x, u.y - a.y) / dt);
        a.mv += (Math.min(1, sp / 110) - a.mv) * Math.min(1, dt * 12);
        a.phase += sp * dt * 0.045;
        if (a.atk < 1) a.atk = Math.min(1, a.atk + dt / 0.36);
      }
      a.x = u.x;
      a.y = u.y;
      return a;
    }

    drawMinion(ctx, m, myTeam) {
      const a = this.animState(m);
      const k = MINION_SCALE[m.mtype] || 0.64;
      const fy = m.y + m.r * 0.55;
      const top = M.Figure.minionTop(m.mtype) * k;
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath();
      ctx.ellipse(m.x, fy, m.r, m.r * 0.42, 0, 0, TAU);
      ctx.fill();
      if (m.mtype === 'super') {
        ctx.strokeStyle = '#ffd24a';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
      ctx.save();
      ctx.translate(m.x, fy);
      ctx.scale(a.flip * k, k);
      M.Figure.minion(ctx, m.mtype, {
        team: m.team, walk: Math.sin(a.phase) * a.mv, mv: a.mv, atk: a.atk, t: this.clock, seed: m.id, flash: m.flash > 0, phase: a.phase,
      });
      ctx.restore();
      if (m.stunT > 0) this.drawStun(ctx, m, fy - top + 4);
      const w = m.r * 2 + 4;
      this.bar(ctx, m.x - w / 2, fy - top - 9, w, 4, m.hp / m.maxHp, m.team === myTeam ? '#59c2ff' : '#ff6a6a', 0);
    }

    drawMonster(ctx, m) {
      const boss = m.mtype === 'boss';
      const t = this.clock;
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.ellipse(m.x, m.y + m.r * 0.7, m.r * 1.1, m.r * 0.5, 0, 0, TAU);
      ctx.fill();
      const body = boss ? '#5b3f8f' : '#8a7a5c';
      ctx.fillStyle = m.flash > 0 ? '#ffffff' : body;
      ctx.strokeStyle = boss ? '#2a1a4a' : '#4c4130';
      ctx.lineWidth = 4;
      ctx.beginPath();
      const n = boss ? 12 : 9;
      for (let i = 0; i < n * 2; i++) {
        const a = (i / (n * 2)) * TAU + (boss ? t * 0.3 : 0);
        const rr = i % 2 ? m.r * 0.86 : m.r * (boss ? 1.22 : 1.12);
        const px = m.x + Math.cos(a) * rr;
        const py = m.y + Math.sin(a) * rr;
        if (i) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      const ex = Math.cos(m.facing);
      const ey = Math.sin(m.facing);
      ctx.fillStyle = boss ? '#ff5fd2' : '#ffd24a';
      for (const sgn of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(m.x + ex * m.r * 0.4 - ey * sgn * m.r * 0.3, m.y + ey * m.r * 0.4 + ex * sgn * m.r * 0.3, boss ? 7 : 5, 0, TAU);
        ctx.fill();
      }
      if (m.stunT > 0) this.drawStun(ctx, m, m.y - m.r - 4);
      const w = boss ? 120 : 70;
      this.bar(ctx, m.x - w / 2, m.y - m.r - 26, w, 6, m.hp / m.maxHp, boss ? '#c77dff' : '#e0b44a', 0);
      ctx.font = `bold 13px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = boss ? '#e6c8ff' : '#f1e3bd';
      ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      ctx.lineWidth = 3;
      ctx.strokeText(m.name, m.x, m.y - m.r - 32);
      ctx.fillText(m.name, m.x, m.y - m.r - 32);
    }

    drawStun(ctx, u, cy) {
      const t = this.clock * 5;
      ctx.fillStyle = '#ffe66b';
      for (let i = 0; i < 3; i++) {
        const a = t + (i / 3) * TAU;
        ctx.beginPath();
        ctx.arc(u.x + Math.cos(a) * u.r * 0.8, cy + Math.sin(a) * 5, 4, 0, TAU);
        ctx.fill();
      }
    }

    drawHero(ctx, h, me) {
      const isMe = h === me;
      const ally = me && h.team === me.team;
      const ring = isMe ? ME_COLOR : TEAM[h.team];
      const t = this.clock;
      const r = h.r;
      const a = this.animState(h);
      const fy = h.y + FOOT;
      const top = M.Figure.heroTop(h.defId);

      // 脚下：阴影、阵营光环与各种状态圈（压扁成椭圆，贴在地面上）
      ctx.save();
      ctx.translate(h.x, fy);
      ctx.scale(1, 0.45);
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.05, 0, TAU);
      ctx.fill();
      ctx.fillStyle = rgba(ring, 0.16);
      ctx.fill();
      ctx.strokeStyle = ring;
      ctx.lineWidth = 3.5;
      ctx.stroke();
      if (isMe) {
        ctx.strokeStyle = 'rgba(109,255,143,0.5)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, r + 11 + Math.sin(t * 4) * 2, 0, TAU);
        ctx.stroke();
      }
      if (h.recallT > 0) {
        const k = 1 - h.recallT / M.RECALL_TIME;
        ctx.strokeStyle = 'rgba(143,208,255,0.35)';
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.arc(0, 0, r + 24, 0, TAU);
        ctx.stroke();
        ctx.fillStyle = 'rgba(143,208,255,0.14)';
        ctx.fill();
        ctx.strokeStyle = '#8fd0ff';
        ctx.beginPath();
        ctx.arc(0, 0, r + 24, -Math.PI / 2, -Math.PI / 2 + k * TAU);
        ctx.stroke();
      }
      if (h.buffT > 0) {
        ctx.strokeStyle = rgba(h.def.color, 0.6 + Math.sin(t * 12) * 0.3);
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, r + 6, t * 5, t * 5 + 4.2);
        ctx.stroke();
      }
      if (h.slowT > 0) {
        ctx.strokeStyle = 'rgba(120,200,255,0.85)';
        ctx.lineWidth = 3;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.8, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // 朝向箭头
      ctx.rotate(h.facing);
      ctx.fillStyle = ring;
      ctx.beginPath();
      ctx.moveTo(r + 20, 0);
      ctx.lineTo(r + 5, -9);
      ctx.lineTo(r + 5, 9);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      if (h.recallT > 0) {
        const beam = ctx.createLinearGradient(0, fy - top - 30, 0, fy);
        beam.addColorStop(0, 'rgba(143,208,255,0)');
        beam.addColorStop(1, 'rgba(143,208,255,0.3)');
        ctx.fillStyle = beam;
        ctx.fillRect(h.x - r - 6, fy - top - 30, (r + 6) * 2, top + 30);
      }

      // 人物本体
      const leap = h.dash && h.dash.leap ? 20 : 0;
      ctx.save();
      ctx.translate(h.x, fy - leap);
      ctx.scale(a.flip, 1);
      M.Figure.hero(ctx, h.defId, {
        team: h.team, walk: Math.sin(a.phase) * a.mv, mv: a.mv, atk: a.atk, t, seed: h.id, dash: !!h.dash, flash: h.flash > 0,
      });
      ctx.restore();

      if (h.healT > 0) {
        ctx.fillStyle = '#7dff9b';
        ctx.font = `bold 18px ${FONT}`;
        ctx.textAlign = 'center';
        for (let i = 0; i < 3; i++) {
          const ph = (t * 1.2 + i / 3) % 1;
          ctx.globalAlpha = 1 - ph;
          ctx.fillText('+', h.x + (i - 1) * 22, fy - 10 - ph * 50);
        }
        ctx.globalAlpha = 1;
      }
      if (h.shield > 0) {
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(h.x, fy - top * 0.46, r + 8, top * 0.6, 0, 0, TAU);
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.fill();
      }
      if (h.stunT > 0) this.drawStun(ctx, h, fy - top + 8);

      // 血条、等级与名字
      const bw = 78;
      const bx = h.x - bw / 2 + 8;
      const by = fy - top - 16;
      const hpCol = isMe ? '#5fe36a' : ally || (!me && h.team === 0) ? '#4aa8ff' : '#ff5b5b';
      this.bar(ctx, bx, by, bw, 9, h.hp / h.maxHp, hpCol, h.shield / h.maxHp);
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      const step = (1000 / h.maxHp) * bw;
      for (let px = step; px < bw - 1; px += step) ctx.fillRect(bx + px - 0.5, by, 1.2, 5);
      ctx.fillStyle = '#14161f';
      ctx.strokeStyle = ring;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(bx - 10, by + 4.5, 10.5, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.font = `bold 12px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(String(h.level), bx - 10, by + 9);
      ctx.font = `bold 13px ${FONT}`;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      const label = isMe ? h.def.name + '（我）' : h.def.name;
      ctx.strokeText(label, h.x + 4, by - 7);
      ctx.fillStyle = isMe ? '#b9ffca' : ally || (!me && h.team === 0) ? '#cfe8ff' : '#ffd0d0';
      ctx.fillText(label, h.x + 4, by - 7);
    }

    drawProjectile(ctx, p) {
      if (p.kind === 'homing') {
        const r = p.big ? 11 : p.src.kind === 'hero' ? 7 : 4.5;
        const a = p.a || 0;
        ctx.strokeStyle = rgba(p.color, 0.55);
        ctx.lineWidth = r * 1.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - Math.cos(a) * r * 4, p.y - Math.sin(a) * r * 4);
        ctx.stroke();
        ctx.lineCap = 'butt';
        ctx.fillStyle = rgba(p.color, 0.35);
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 1.9, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 0.75, 0, TAU);
        ctx.fill();
        return;
      }
      const a = Math.atan2(p.vy, p.vx);
      if (p.radius > 60) {
        // 冲击波
        ctx.strokeStyle = rgba(p.color, 0.9);
        ctx.lineWidth = 14;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(p.x - Math.cos(a) * p.radius * 0.6, p.y - Math.sin(a) * p.radius * 0.6, p.radius, a - 0.95, a + 0.95);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.7)';
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.strokeStyle = rgba(p.color, 0.4);
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.arc(p.x - Math.cos(a) * (p.radius * 0.6 + 50), p.y - Math.sin(a) * (p.radius * 0.6 + 50), p.radius, a - 0.8, a + 0.8);
        ctx.stroke();
        ctx.lineCap = 'butt';
        return;
      }
      const len = Math.min(140, 40 + p.speed * 0.06);
      ctx.strokeStyle = rgba(p.color, 0.5);
      ctx.lineWidth = p.radius * 0.9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - Math.cos(a) * len, p.y - Math.sin(a) * len);
      ctx.stroke();
      ctx.lineCap = 'butt';
      ctx.fillStyle = rgba(p.color, 0.4);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius * 1.3, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius * 0.55, 0, TAU);
      ctx.fill();
    }

    drawTexts(ctx, game) {
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      for (const f of game.texts) {
        const k = f.t / 0.9;
        ctx.globalAlpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
        ctx.font = `bold ${f.big ? 26 : f.gold ? 19 : 20}px ${FONT}`;
        const y = f.y - k * 55;
        ctx.strokeText(f.txt, f.x, y);
        ctx.fillStyle = f.color;
        ctx.fillText(f.txt, f.x, y);
      }
      ctx.globalAlpha = 1;
    }

    drawMinimap(game, me, vw, vh) {
      const c = this.mctx;
      const N = this.mini.width;
      const k = N / W;
      const u = N / 180;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.drawImage(this.miniBg, 0, 0, N, N);
      c.fillStyle = 'rgba(0,0,0,0.25)';
      c.fillRect(0, 0, N, N);
      for (const m of game.monsters) {
        if (!m.alive) continue;
        c.fillStyle = m.mtype === 'boss' ? '#d58bff' : '#e0b44a';
        c.beginPath();
        c.arc(m.x * k, m.y * k, (m.mtype === 'boss' ? 4 : 2.6) * u, 0, TAU);
        c.fill();
      }
      for (const un of game.units) {
        if (un.kind !== 'minion' || !un.alive) continue;
        c.fillStyle = TEAM[un.team];
        c.fillRect(un.x * k - u, un.y * k - u, 2 * u, 2 * u);
      }
      for (const st of game.structures) {
        if (!st.alive) continue;
        const px = st.x * k;
        const py = st.y * k;
        const sz = (st.kind === 'crystal' ? 6.5 : 4.2) * u;
        c.fillStyle = TEAM[st.team];
        c.strokeStyle = '#0b0f14';
        c.lineWidth = u;
        c.beginPath();
        c.moveTo(px, py - sz);
        c.lineTo(px + sz, py);
        c.lineTo(px, py + sz);
        c.lineTo(px - sz, py);
        c.closePath();
        c.fill();
        c.stroke();
      }
      for (const h of game.heroes) {
        if (!h.alive || h === me) continue;
        c.fillStyle = TEAM[h.team];
        c.strokeStyle = '#ffffff';
        c.lineWidth = 1.2 * u;
        c.beginPath();
        c.arc(h.x * k, h.y * k, 5 * u, 0, TAU);
        c.fill();
        c.stroke();
      }
      if (me && me.alive) {
        c.fillStyle = ME_COLOR;
        c.strokeStyle = '#0b2a14';
        c.lineWidth = 1.5 * u;
        c.beginPath();
        c.arc(me.x * k, me.y * k, 6 * u, 0, TAU);
        c.fill();
        c.stroke();
      }
      c.strokeStyle = 'rgba(255,255,255,0.75)';
      c.lineWidth = 1.2 * u;
      c.strokeRect((this.cam.x - vw / 2) * k, (this.cam.y - vh / 2) * k, vw * k, vh * k);
    }
  }

  M.Renderer = Renderer;
})(window);
