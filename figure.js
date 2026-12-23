/* 荣耀峡谷 — 人物造型（程序化绘制的 Q 版角色，无图片资源）
 *
 * 坐标约定：原点在脚底中心，y 轴向上为负，角色默认面朝右（+x）；
 * 需要朝左时由调用方做水平翻转。一个标准身高的角色约 70 个单位高。
 */
(function (root) {
  'use strict';
  const M = root.MOBA;
  const TAU = Math.PI * 2;
  const INK = '#161a28';
  const SKIN = '#f7d7b9';
  const METAL = '#d5dbe6';
  const STEEL = '#565c6b';
  const GOLD = '#f2cc62';
  const WOOD = '#7a5233';

  let FLASH = false; // 受击时整个人物闪白

  const mixCache = new Map();
  function mix(hex, to, k) {
    const key = hex + to + k;
    let v = mixCache.get(key);
    if (v) return v;
    const a = parseInt(hex.slice(1), 16);
    const b = parseInt(to.slice(1), 16);
    const ch = (s) => Math.round(((a >> s) & 255) * (1 - k) + ((b >> s) & 255) * k);
    v = `rgb(${ch(16)},${ch(8)},${ch(0)})`;
    mixCache.set(key, v);
    return v;
  }
  const dk = (c, k) => mix(c, '#000000', k);
  const lt = (c, k) => mix(c, '#ffffff', k);

  /* ---------- 基础图元 ---------- */

  function paint(g, fill, lw) {
    g.fillStyle = FLASH ? '#ffffff' : fill;
    g.fill();
    if (lw !== 0) {
      g.strokeStyle = INK;
      g.lineWidth = lw || 1.6;
      g.lineJoin = 'round';
      g.stroke();
    }
  }

  function poly(g, p, fill, lw) {
    g.beginPath();
    g.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
    g.closePath();
    paint(g, fill, lw);
  }

  function oval(g, x, y, rx, ry, fill, lw, rot) {
    g.beginPath();
    g.ellipse(x, y, rx, ry, rot || 0, 0, TAU);
    paint(g, fill, lw);
  }

  function box(g, x, y, w, h, r, fill, lw) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
    paint(g, fill, lw);
  }

  // 带描边的圆头粗线：手臂、腿、武器杆
  function limb(g, x0, y0, x1, y1, w, fill) {
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.strokeStyle = INK;
    g.lineWidth = w + 3;
    g.stroke();
    g.strokeStyle = FLASH ? '#ffffff' : fill;
    g.lineWidth = w;
    g.stroke();
    g.lineCap = 'butt';
  }

  // 不带描边的装饰线
  function line(g, p, color, w) {
    g.beginPath();
    g.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
    g.strokeStyle = FLASH ? '#ffffff' : color;
    g.lineWidth = w;
    g.lineCap = 'round';
    g.stroke();
    g.lineCap = 'butt';
  }

  function glow(g, x, y, r, color, alpha) {
    if (FLASH || alpha <= 0) return;
    g.globalAlpha = alpha;
    g.fillStyle = color;
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
    g.globalAlpha = 1;
  }

  function star(g, x, y, r, fill) {
    const k = r * 0.32;
    poly(g, [x, y - r, x + k, y - k, x + r, y, x + k, y + k, x, y + r, x - k, y + k, x - r, y, x - k, y - k], fill, 1);
  }

  // 关键帧插值：k = [t0, v0, t1, v1, ...]
  function keys(p, k) {
    if (p <= k[0]) return k[1];
    for (let i = 2; i < k.length; i += 2) {
      if (p <= k[i]) {
        const u = (p - k[i - 2]) / (k[i] - k[i - 2]);
        return k[i - 1] + (k[i + 1] - k[i - 1]) * u * u * (3 - 2 * u);
      }
    }
    return k[k.length - 1];
  }

  /* ---------- 通用身体部件 ---------- */

  // 进入上半身坐标系：随呼吸/步伐起伏，冲刺时前倾
  function upper(g, o) {
    g.save();
    g.translate(0, -18 + o.bob);
    g.rotate(o.lean);
    g.translate(0, 18);
  }

  function legs(g, s, legCol, bootCol, w) {
    const hipY = -19;
    const len = 16.5;
    const side = [-4.5, 4.5];
    for (let i = 0; i < 2; i++) {
      const k = i ? 1 : -1;
      const a = s * k * 0.6;
      const fx = side[i] + Math.sin(a) * len;
      const fy = hipY + Math.cos(a) * len - Math.max(0, -s * k) * 2.5;
      limb(g, side[i], hipY, fx, fy, w || 6.5, i ? legCol : dk(legCol, 0.2));
      oval(g, fx + 1.6, fy + 0.6, 5.2, 3.3, bootCol);
    }
  }

  function torso(g, w, fill, top, bot) {
    const t = top === undefined ? -41 : top;
    const b = bot === undefined ? -17 : bot;
    g.beginPath();
    g.moveTo(-w, t + 4);
    g.quadraticCurveTo(-w, t, -w + 4, t);
    g.lineTo(w - 4, t);
    g.quadraticCurveTo(w, t, w, t + 4);
    g.lineTo(w - 1.5, b);
    g.lineTo(-w + 1.5, b);
    g.closePath();
    paint(g, fill);
  }

  function face(g, x, y, r, eyeDy) {
    oval(g, x, y, r, r, SKIN);
    const ey = y + (eyeDy === undefined ? 1.5 : eyeDy);
    if (!FLASH) {
      g.fillStyle = 'rgba(238,120,105,0.4)';
      g.beginPath();
      g.ellipse(x + r * 0.42, ey + 5, 2.8, 1.6, 0, 0, TAU);
      g.fill();
    }
    g.fillStyle = INK;
    g.beginPath();
    g.ellipse(x + r * 0.2, ey, 1.6, 2.6, 0, 0, TAU);
    g.fill();
    g.beginPath();
    g.ellipse(x + r * 0.72, ey, 1.4, 2.5, 0, 0, TAU);
    g.fill();
  }

  function hand(g, x, y) {
    oval(g, x, y, 3, 3, SKIN, 1.2);
  }

  function sword(g, len, half, guard) {
    box(g, -5, -1.6, 8, 3.2, 1, WOOD, 1.2);
    poly(g, [5, -half, len - 6, -half, len, 0, len - 6, half, 5, half], METAL, 1.4);
    line(g, [7, 0, len - 6, 0], '#9aa3b5', 1);
    box(g, 2, -half - 2.6, 3.4, half * 2 + 5.2, 1, guard, 1.2);
  }

  function dagger(g, guard) {
    box(g, -4, -1.4, 6, 2.8, 1, '#3a3f52', 1);
    poly(g, [2.6, -2.6, 13, -1.6, 18, 0, 13, 1.6, 2.6, 2.6], METAL, 1.2);
    box(g, 1, -3.4, 2, 6.8, 0.8, guard, 1);
  }

  // 近战挥砍：返回 [手臂方向, 武器方向]
  function swing(p, armIdle, wpnIdle) {
    return [
      keys(p, [0, armIdle, 0.2, -1.5, 0.5, 0.5, 1, armIdle]),
      keys(p, [0, wpnIdle, 0.2, -2.5, 0.5, 0.4, 1, wpnIdle]),
    ];
  }

  /* ---------- 英雄 ---------- */

  const HERO = {
    // 岳擎：赤甲重剑，头系束带
    warrior(g, o, A) {
      const C = '#e8763a';
      const HAIR = '#3b2b25';
      const s = o.stride;
      const b = o.back;
      const w = o.wave;

      upper(g, o);
      poly(g, [-7, -40, 5, -40, 2, -22, -9 - b * 0.6 + w * 0.5, -9, -17 - b + w, -12, -11 - b * 0.4, -30], A);
      limb(g, -7, -36, -11 - s * 3, -25, 5.5, dk(C, 0.3));
      g.restore();

      legs(g, s, '#51413c', '#2b2423');

      upper(g, o);
      torso(g, 10, C);
      box(g, -6, -38.5, 13, 9, 2.5, lt(C, 0.28), 1.2);
      box(g, -9.5, -22.5, 19, 4, 1, GOLD, 1.2);

      // 头
      face(g, 1, -53, 12.5);
      poly(g, [-11, -58.5, -20 - b, -57 + w, -19 - b, -53 + w, -11, -55], A, 1.2);
      box(g, -11.5, -59, 25, 4, 1, A, 1.2);
      poly(
        g,
        [-12, -51, -15, -58, -10.5, -60, -12, -67, -5.5, -65, -3, -71.5, 2, -66, 6.5, -71, 9, -65, 14.5, -66.5, 13.5, -59,
          10, -57.5, 7, -61, 3.5, -57, -0.5, -61, -5, -56, -8, -52.5],
        HAIR
      );

      oval(g, 7.5, -39.5, 6.5, 4.8, METAL);
      const [arm, wp] = swing(o.atk, 1.0, -1.15);
      const hx = 6.5 + Math.cos(arm) * 12;
      const hy = -36.5 + Math.sin(arm) * 12;
      g.save();
      g.translate(hx, hy);
      g.rotate(wp);
      sword(g, 40, 3.6, GOLD);
      g.restore();
      limb(g, 6.5, -36.5, hx, hy, 5.5, dk(C, 0.12));
      hand(g, hx, hy);
      g.restore();
    },

    // 洛璃：银发、尖顶法帽与星辰法杖
    mage(g, o, A) {
      const C = '#b06cff';
      const HAIR = '#f1ebff';
      const HAT = dk(C, 0.32);
      const s = o.stride;
      const b = o.back;
      const w = o.wave;

      upper(g, o);
      poly(g, [-11, -57, -14 - b * 0.5, -40, -16 - b + w, -24, -8 - b * 0.5 + w, -20, -3, -34, -2, -50], HAIR);
      poly(g, [-6, -25, -17 - b + w, -13, -13 - b + w, -9, -4, -20], A, 1.2);
      limb(g, -6, -36, -10 - s * 2, -27, 4.5, dk(C, 0.25));
      g.restore();

      // 长袍下摆与露出的鞋尖
      oval(g, -4 + s * 3.5, -1.2, 4.6, 3, '#4b3766');
      oval(g, 5.5 - s * 3.5, -1.2, 4.6, 3, '#4b3766');
      g.beginPath();
      g.moveTo(-8.5, -25 + o.bob);
      g.lineTo(8.5, -25 + o.bob);
      g.lineTo(13.5 + s * 1.5, -5);
      g.quadraticCurveTo(0, -1.5, -13.5 + s * 1.5, -5);
      g.closePath();
      paint(g, C);
      line(g, [-12.4 + s * 1.5, -8, 0, -5.4, 12.4 + s * 1.5, -8], GOLD, 1.5);

      upper(g, o);
      torso(g, 8.5, lt(C, 0.1), -41, -23);
      poly(g, [-10.5, -41.5, 10.5, -41.5, 12.5, -33.5, 0, -30, -12.5, -33.5], A);
      oval(g, 0.5, -34.5, 2.4, 2.4, GOLD, 1);

      face(g, 0.5, -53, 12);
      poly(g, [-11.5, -51.5, -12.5, -60, 13, -60, 12.5, -55, 8.5, -57.5, 5, -53, 1, -57.5, -4, -53, -7.5, -56.5], HAIR);
      oval(g, 0.5, -61.5, 18, 4.6, HAT, 1.6, -0.1);
      poly(g, [-10, -62.5, 11, -64.5, 6, -74, -3, -84, -11, -86, -6, -78, -8, -70], HAT);
      poly(g, [-9.7, -64.3, 10.6, -66.2, 9.4, -69.2, -9, -67.4], A, 1.2);
      star(g, 0.5, -75, 3.2, GOLD);

      const arm = keys(o.atk, [0, 0.55, 0.25, -0.25, 0.55, 0.1, 1, 0.55]);
      const wp = keys(o.atk, [0, -1.4, 0.25, -1.8, 0.5, -0.7, 1, -1.4]);
      const cast = keys(o.atk, [0, 0, 0.4, 1, 1, 0]);
      const hx = 6 + Math.cos(arm) * 11;
      const hy = -36.5 + Math.sin(arm) * 11;
      g.save();
      g.translate(hx, hy);
      g.rotate(wp);
      limb(g, -25, 0, 29, 0, 2.6, WOOD);
      g.beginPath();
      g.arc(33.5, 0, 6, 0.9, TAU - 0.9);
      g.strokeStyle = INK;
      g.lineWidth = 4.4;
      g.stroke();
      g.strokeStyle = FLASH ? '#ffffff' : GOLD;
      g.lineWidth = 2;
      g.stroke();
      glow(g, 33.5, 0, 8 + cast * 7 + Math.sin(o.t * 4) * 1, lt(C, 0.3), 0.3 + cast * 0.3);
      oval(g, 33.5, 0, 3.6, 3.6, lt(C, 0.6), 1);
      g.restore();
      limb(g, 6, -36.5, hx, hy, 4.5, lt(C, 0.12));
      hand(g, hx, hy);
      g.restore();
    },

    // 羿风：翎羽猎帽、背负箭袋的弓手
    marksman(g, o, A) {
      const C = '#f2c94c';
      const HAIR = '#8a5a34';
      const LEATHER = '#7a4f2c';
      const CAP = '#3f7d54';
      const s = o.stride;
      const b = o.back;
      const w = o.wave;

      upper(g, o);
      g.save();
      g.translate(-9.5, -32);
      g.rotate(-0.35);
      for (let i = 0; i < 3; i++) box(g, -3.4 + i * 2.5, -17, 2, 7, 0.6, A, 1);
      box(g, -4, -11, 8, 21, 2, LEATHER);
      g.restore();
      poly(g, [-6, -42, -15 - b + w, -39, -20 - b + w, -33, -13 - b * 0.6, -35.5, -6, -37.5], A, 1.2);
      g.restore();

      legs(g, s, '#56683f', '#5c3d24');

      upper(g, o);
      torso(g, 9.5, C);
      line(g, [-7.5, -39, 7.5, -21], LEATHER, 3);
      box(g, -9, -22.5, 18, 3.8, 1, LEATHER, 1.2);
      box(g, -8, -44, 17, 5.2, 2.6, A, 1.4);

      face(g, 1, -53, 12.3);
      poly(g, [-11.5, -51, -12.3, -60, 13, -60, 12.3, -55, 7.5, -58, 3.5, -54, -1.5, -58, -7, -53], HAIR);
      poly(g, [-4, -67, -15, -80, -9.5, -81.5, -0.5, -70], A, 1.2);
      poly(g, [-13, -59, 15, -61, 22, -58.5, 13, -66, 3, -71, -8, -69, -16.5, -62.5], CAP);

      // 拉弓：0.3 满弦，0.42 放箭
      const pull = keys(o.atk, [0, 0.15, 0.3, 1, 0.42, 0, 1, 0.15]);
      const bx = 18;
      const by = -35;
      const px = bx - 5 - pull * 11;
      limb(g, -5.5, -36, px, by, 4.8, dk(C, 0.18));
      hand(g, px, by);
      line(g, [bx - 5, by - 17, px, by, bx - 5, by + 17], '#efe9da', 1);
      if (o.atk < 0.42 || o.atk > 0.72) {
        line(g, [px, by, px + 23, by], '#c9b089', 1.6);
        poly(g, [px + 22, by - 2.4, px + 28, by, px + 22, by + 2.4], METAL, 1);
      }
      g.beginPath();
      g.moveTo(bx - 5, by - 17);
      g.quadraticCurveTo(bx + 6, by - 9, bx + 2, by);
      g.quadraticCurveTo(bx + 6, by + 9, bx - 5, by + 17);
      g.lineCap = 'round';
      g.strokeStyle = INK;
      g.lineWidth = 5.4;
      g.stroke();
      g.strokeStyle = FLASH ? '#ffffff' : WOOD;
      g.lineWidth = 2.6;
      g.stroke();
      g.lineCap = 'butt';
      limb(g, 6, -36.5, bx, by, 4.8, C);
      hand(g, bx + 1, by);
      g.restore();
    },

    // 夜阑：蒙面、高马尾，长巾随风，双持短刃
    assassin(g, o, A) {
      const C = '#3ed6b5';
      const CLOTH = '#272c42';
      const HAIR = '#3a3c63';
      const s = o.stride;
      const b = o.back;
      const w = o.wave;

      upper(g, o);
      g.rotate(0.08);
      poly(
        g,
        [-5, -43.5, -14 - b, -45 + w, -26 - b * 1.4, -39 - w, -31 - b * 1.5, -31 + w, -20 - b, -35 + w * 0.5, -9, -38],
        A,
        1.2
      );
      poly(g, [-8, -62, -18 - b * 0.7, -67 + w * 0.6, -25 - b, -57 - w * 0.5, -15 - b * 0.5, -58.5, -10, -55], HAIR);
      const bhx = -11 - s * 3;
      g.save();
      g.translate(bhx, -27);
      g.rotate(2.3);
      dagger(g, C);
      g.restore();
      limb(g, -6, -36, bhx, -27, 5, dk(CLOTH, 0.15));
      g.restore();

      legs(g, s, CLOTH, '#171a28');

      upper(g, o);
      g.rotate(0.08);
      torso(g, 9, CLOTH);
      line(g, [-7, -39, 7.5, -21], C, 3.2);
      box(g, -8.5, -22.5, 17, 3.6, 1, C, 1.2);
      box(g, -8.5, -45, 18, 6, 3, A, 1.4);

      face(g, 1, -53.5, 12, -1.2);
      g.beginPath();
      g.arc(1, -53.5, 12, 0.22, Math.PI - 0.22);
      g.closePath();
      paint(g, CLOTH, 1.4);
      line(g, [-9, -50.4, 11, -50.4], C, 1.2);
      poly(g, [-11.5, -52, -13, -61, -8, -66, 2, -67.5, 10, -65, 14, -59, 13, -56.5, 9, -59, 6, -55.5, 1, -59.5, -4, -55.5, -8, -57.5], HAIR);

      const [arm, wp] = swing(o.atk, 0.8, -0.5);
      const hx = 6 + Math.cos(arm) * 12;
      const hy = -36.5 + Math.sin(arm) * 12;
      g.save();
      g.translate(hx, hy);
      g.rotate(wp);
      dagger(g, C);
      g.restore();
      limb(g, 6, -36.5, hx, hy, 5, CLOTH);
      hand(g, hx, hy);
      g.restore();
    },

    // 磐岳：全身板甲，巨盾在前、战锤在后
    tank(g, o, A) {
      const C = '#7fa7c9';
      const s = o.stride * 0.8;
      const b = o.back;
      const w = o.wave;
      const p = o.atk;
      g.save();
      g.scale(1.16, 1.06);

      const hammer = () => {
        const ang = keys(p, [0, -1.75, 0.22, -2.5, 0.5, -0.3, 1, -1.75]);
        const hx = keys(p, [0, -9, 0.22, -10, 0.5, 7, 1, -9]);
        const hy = keys(p, [0, -31, 0.22, -37, 0.5, -34, 1, -31]);
        limb(g, -7, -37, hx, hy, 6.5, dk(C, 0.25));
        g.save();
        g.translate(hx, hy);
        g.rotate(ang);
        limb(g, -6, 0, 23, 0, 3, WOOD);
        box(g, 19, -8.5, 11.5, 17, 2.5, STEEL);
        box(g, 23, -8.5, 3.4, 17, 0, GOLD, 1);
        g.restore();
      };
      const swinging = p > 0.3 && p < 0.85;

      upper(g, o);
      poly(g, [-9, -41, 6, -41, 3, -20, -10 - b * 0.5 + w * 0.4, -8, -17 - b * 0.8 + w, -11, -12 - b * 0.3, -30], A);
      g.restore();

      legs(g, s, dk(C, 0.38), dk(C, 0.58), 8);

      upper(g, o);
      if (!swinging) hammer();
      torso(g, 12, C, -42, -17);
      box(g, -8, -39.5, 16, 11, 3, lt(C, 0.25), 1.2);
      box(g, -11.5, -22.5, 23, 4.5, 1, GOLD, 1.2);
      oval(g, -10.5, -40, 6, 5, dk(C, 0.18));
      oval(g, 10.5, -40, 6.5, 5.2, lt(C, 0.12));

      // 头盔与盔缨
      poly(g, [-9, -58, -9, -70, -1, -74, 8, -69, 5, -64, -2, -65.5, -5, -60], A);
      oval(g, 1, -53, 12.5, 12.5, lt(C, 0.18));
      box(g, 1.5, -56.5, 12.6, 4.6, 1.6, INK, 0);
      if (!FLASH) {
        g.fillStyle = '#ffe9a3';
        g.fillRect(5.2, -55.2, 2.6, 2);
        g.fillRect(10, -55.2, 2.4, 2);
      }
      line(g, [-10.5, -48, 12.5, -48], dk(C, 0.3), 1.3);

      const sx = keys(p, [0, 0, 0.3, 3.5, 1, 0]);
      poly(g, [5 + sx, -43.5, 20.5 + sx, -43.5, 22.5 + sx, -22, 12.7 + sx, -8, 3 + sx, -22], dk(C, 0.4), 1.8);
      poly(g, [7.6 + sx, -40.6, 17.9 + sx, -40.6, 19.6 + sx, -23, 12.7 + sx, -12.5, 5.9 + sx, -23], C, 1);
      poly(g, [12.7 + sx, -34, 16.4 + sx, -28, 12.7 + sx, -22, 9 + sx, -28], A, 1);
      if (swinging) hammer();
      g.restore();
      g.restore();
    },
  };

  /* ---------- 小兵 ---------- */

  function soldier(g, o, T, type) {
    const TD = dk(T, 0.38);
    const s = o.stride;
    const b = o.back;
    const w = o.wave;
    const elite = type === 'super';
    const caster = type === 'ranged';

    upper(g, o);
    if (elite) poly(g, [-8, -41, 6, -41, 3, -20, -10 - b * 0.5 + w * 0.4, -8, -17 - b * 0.8 + w, -11, -12 - b * 0.3, -30], TD);
    if (type === 'melee') {
      oval(g, -8.5, -30, 7.5, 8.5, TD);
      oval(g, -9.5, -30, 2.6, 3, METAL, 1);
    }
    limb(g, -6.5, -36, -10.5 - s * 3, -26, 5.2, TD);
    g.restore();

    if (caster) {
      oval(g, -4 + s * 3.5, -1.2, 4.6, 3, '#2c2f3a');
      oval(g, 5.5 - s * 3.5, -1.2, 4.6, 3, '#2c2f3a');
      g.beginPath();
      g.moveTo(-9, -25 + o.bob);
      g.lineTo(9, -25 + o.bob);
      g.lineTo(13 + s * 1.5, -5);
      g.quadraticCurveTo(0, -1.5, -13 + s * 1.5, -5);
      g.closePath();
      paint(g, T);
    } else {
      legs(g, s, elite ? STEEL : '#444a5b', '#23262f', elite ? 7.5 : 6.5);
    }

    upper(g, o);
    torso(g, elite ? 11 : 9.5, T, -41, caster ? -23 : -17);
    if (elite) {
      box(g, -7, -39, 15, 10, 3, METAL, 1.2);
      box(g, -10.5, -22.5, 21, 4.2, 1, GOLD, 1.2);
      oval(g, -9.5, -40, 5.5, 4.6, GOLD);
      oval(g, 9.5, -40, 6, 4.8, GOLD);
    } else {
      box(g, -9, -22.5, 18, 3.6, 1, TD, 1.2);
    }

    face(g, 1, -53, 12, 3);
    if (caster) {
      poly(g, [-13.5, -55, 15, -57.5, 9, -66, -3, -78, -12, -78.5, -8.5, -68], TD);
      line(g, [-12, -57.2, 13.5, -59.4], lt(T, 0.45), 1.6);
    } else {
      if (elite) {
        poly(g, [-9, -62, -19, -70, -13, -58], GOLD, 1.2);
        poly(g, [10, -63, 20, -71, 14, -59], GOLD, 1.2);
      }
      g.beginPath();
      g.arc(1, -54.5, 13, Math.PI, TAU);
      g.closePath();
      paint(g, elite ? STEEL : TD);
      box(g, -12.8, -56.3, 27.6, 3.8, 1.6, elite ? GOLD : METAL, 1.2);
      if (!elite) poly(g, [-1.5, -67, 1, -73, 3.5, -67], T, 1.2);
    }

    const sx = 6.5;
    const sy = -36.5;
    if (caster) {
      const arm = keys(o.atk, [0, 0.55, 0.25, -0.25, 0.55, 0.1, 1, 0.55]);
      const wp = keys(o.atk, [0, -1.35, 0.25, -1.8, 0.5, -0.6, 1, -1.35]);
      const cast = keys(o.atk, [0, 0, 0.4, 1, 1, 0]);
      const hx = sx + Math.cos(arm) * 11;
      const hy = sy + Math.sin(arm) * 11;
      g.save();
      g.translate(hx, hy);
      g.rotate(wp);
      limb(g, -18, 0, 22, 0, 2.6, WOOD);
      glow(g, 25, 0, 8 + cast * 7, lt(T, 0.3), 0.3 + cast * 0.35);
      oval(g, 25, 0, 4.2, 4.2, lt(T, 0.55), 1.2);
      g.restore();
      limb(g, sx, sy, hx, hy, 4.8, T);
      hand(g, hx, hy);
    } else {
      const [arm, wp] = swing(o.atk, 1.0, -1.1);
      const hx = sx + Math.cos(arm) * 12;
      const hy = sy + Math.sin(arm) * 12;
      g.save();
      g.translate(hx, hy);
      g.rotate(wp);
      if (elite) {
        limb(g, -8, 0, 32, 0, 3, WOOD);
        poly(g, [22, -2, 26, -13, 36, -10, 38, 0, 36, 10, 26, 13, 22, 2], METAL, 1.4);
      } else {
        sword(g, 27, 3, TD);
      }
      g.restore();
      limb(g, sx, sy, hx, hy, 5.2, dk(T, 0.12));
      hand(g, hx, hy);
    }
    g.restore();
  }

  // 攻城车：木轮炮车，车尾插着队旗
  function siege(g, o, T) {
    const TD = dk(T, 0.38);
    const recoil = keys(o.atk, [0, 0, 0.12, 5, 1, 0]);
    limb(g, -16, -20, -16, -44, 1.8, WOOD);
    poly(g, [-16, -45, -29 + o.wave, -41, -16, -36], T, 1.2);
    g.save();
    g.translate(-2 - recoil, -23);
    g.rotate(-0.3);
    box(g, -9, -6.5, 33, 13, 4.5, STEEL);
    box(g, 20, -8, 7, 16, 2, '#33373f');
    box(g, -11, -5.5, 5, 11, 2, GOLD, 1.2);
    glow(g, 31, 0, 12, '#ffcf7a', o.atk < 0.2 ? 0.85 * (1 - o.atk / 0.2) : 0);
    g.restore();
    box(g, -18, -21, 33, 12, 3, T);
    box(g, -18, -13, 33, 3.6, 1, TD, 1.2);
    for (const wx of [-11, 9.5]) {
      oval(g, wx, -7.5, 8, 8, '#5d4832');
      for (let i = 0; i < 4; i++) {
        const a = o.roll + (i * Math.PI) / 4;
        line(g, [wx - Math.cos(a) * 7, -7.5 - Math.sin(a) * 7, wx + Math.cos(a) * 7, -7.5 + Math.sin(a) * 7], '#2e2418', 1.2);
      }
      oval(g, wx, -7.5, 2.6, 2.6, METAL, 1);
    }
  }

  /* ---------- 对外接口 ---------- */

  // o: { team, walk(-1..1), mv(0..1), atk(0..1，1 表示没有在攻击), t, seed, dash, flash, phase }
  function pose(o) {
    const mv = o.mv || 0;
    const walk = o.walk || 0;
    const t = o.t || 0;
    const seed = o.seed || 0;
    return {
      atk: o.atk === undefined ? 1 : o.atk,
      t,
      stride: o.dash ? 0.9 : walk,
      bob: -Math.abs(walk) * 1.7 + (1 - mv) * Math.sin(t * 2.4 + seed) * 0.7,
      lean: o.dash ? 0.3 : mv * 0.07,
      back: mv * 5 + (o.dash ? 6 : 0),
      wave: Math.sin(t * 5 + seed) * 1.5,
      roll: o.phase || 0,
    };
  }

  const HERO_TOP = { warrior: 72, mage: 86, marksman: 82, assassin: 68, tank: 79 };
  const MINION_TOP = { melee: 73, ranged: 79, siege: 46, super: 74 };

  const portraits = {};

  M.Figure = {
    // 头顶高度（脚底到造型最高点），用于摆放血条
    heroTop: (id) => HERO_TOP[id] || 74,
    minionTop: (type) => MINION_TOP[type] || 74,

    hero(g, id, o) {
      FLASH = !!o.flash;
      (HERO[id] || HERO.warrior)(g, pose(o), o.accent || M.TEAM_COLOR[o.team || 0]);
      FLASH = false;
    },

    minion(g, type, o) {
      FLASH = !!o.flash;
      const T = M.TEAM_COLOR[o.team || 0];
      if (type === 'siege') siege(g, pose(o), T);
      else soldier(g, pose(o), T, type);
      FLASH = false;
    },

    // 英雄半身头像（data URL，带缓存），供菜单与 HUD 使用
    portrait(id) {
      if (!portraits[id]) {
        const c = document.createElement('canvas');
        c.width = c.height = 168;
        const g = c.getContext('2d');
        const k = 3.1;
        g.translate(84 - 3 * k, (HERO_TOP[id] > 80 ? 84 : 78) * k);
        g.scale(k, k);
        this.hero(g, id, { team: 0 });
        portraits[id] = c.toDataURL();
      }
      return portraits[id];
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
