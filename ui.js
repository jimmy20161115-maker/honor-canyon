/* 荣耀峡谷 — 界面、输入、音效与主循环 */
(function () {
  'use strict';
  const M = window.MOBA;
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, html) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  };
  const setText = (node, v) => {
    if (node._v !== v) {
      node._v = v;
      node.textContent = v;
    }
  };
  const isTouch = window.matchMedia('(pointer: coarse)').matches;
  if (isTouch) document.body.classList.add('touch');

  const S = {
    game: null, // 当前对局
    demo: null, // 主菜单背景里的电脑对战
    me: null,
    renderer: null,
    paused: false,
    hero: 'warrior',
    difficulty: 1,
    keys: new Set(),
    mouse: { x: 0, y: 0, seen: false, left: false, right: false },
    joy: { id: null, cx: 0, cy: 0, dx: 0, dy: 0 },
    attackBtn: false,
    attackUntil: 0,
    endTimer: 0,
    hudT: 0,
    scoreT: 0,
    acts: [],
    announceQ: [],
    announceT: 0,
    toastT: 0,
  };

  /* ---------- 音效（WebAudio 合成，无音频文件） ---------- */

  const Sfx = {
    ctx: null,
    muted: false,
    last: {},
    init() {
      if (!this.ctx) {
        try {
          this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        } catch (e) {
          this.ctx = null;
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    },
    tone(freq, dur, type, vol, slideTo, delay) {
      const c = this.ctx;
      const t = c.currentTime + (delay || 0);
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      g.connect(c.destination);
      o.start(t);
      o.stop(t + dur + 0.03);
    },
    play(name) {
      if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
      const now = performance.now();
      if (now - (this.last[name] || 0) < 70) return;
      this.last[name] = now;
      const seq = (notes, type, vol, step, dur) => notes.forEach((f, i) => this.tone(f, dur, type, vol, 0, i * step));
      switch (name) {
        case 'hit': this.tone(190, 0.07, 'square', 0.025, 90); break;
        case 'cast': this.tone(420, 0.18, 'sawtooth', 0.035, 880); break;
        case 'ult': this.tone(150, 0.45, 'sawtooth', 0.05, 640); this.tone(300, 0.45, 'triangle', 0.05, 960, 0.05); break;
        case 'flash': this.tone(1200, 0.14, 'sine', 0.05, 300); break;
        case 'heal': seq([523, 784], 'sine', 0.05, 0.09, 0.22); break;
        case 'kill': seq([523, 659, 784], 'triangle', 0.07, 0.08, 0.18); break;
        case 'death': this.tone(300, 0.55, 'sawtooth', 0.05, 60); break;
        case 'tower': this.tone(95, 0.6, 'sawtooth', 0.08, 40); break;
        case 'level': seq([660, 880, 1100], 'triangle', 0.05, 0.07, 0.16); break;
        case 'buy': seq([988, 1319], 'square', 0.03, 0.07, 0.11); break;
        case 'deny': this.tone(140, 0.1, 'square', 0.03); break;
        case 'announce': this.tone(392, 0.25, 'triangle', 0.05); break;
        case 'win': seq([523, 659, 784, 1047], 'triangle', 0.08, 0.14, 0.4); break;
        case 'lose': seq([392, 330, 262, 196], 'triangle', 0.08, 0.16, 0.45); break;
      }
    },
  };

  /* ---------- 主菜单 ---------- */

  function buildMenu() {
    const cards = $('heroCards');
    cards.innerHTML = '';
    for (const id of M.HERO_IDS) {
      const d = M.HEROES[id];
      const c = el(
        'button',
        'hero-card',
        `<div class="avatar" style="--c:${d.color};--pf:var(--pf-${id})"></div>
         <div class="hn">${d.name}</div><div class="ht">${d.title}</div>
         <div class="tags"><span>${d.role}</span><span>${M.LANES[d.lane].name}</span><span>${d.difficulty}</span></div>`
      );
      c.dataset.id = id;
      c.addEventListener('click', () => selectHero(id));
      cards.appendChild(c);
    }
    selectHero(S.hero);
    for (const b of $('diffBtns').children) {
      b.addEventListener('click', () => {
        S.difficulty = Number(b.dataset.d);
        for (const o of $('diffBtns').children) o.classList.toggle('sel', o === b);
      });
    }
    $('btnStart').addEventListener('click', startGame);
    $('btnAgain').addEventListener('click', toMenu);
  }

  function selectHero(id) {
    S.hero = id;
    for (const c of $('heroCards').children) c.classList.toggle('sel', c.dataset.id === id);
    const d = M.HEROES[id];
    const pct = (v, max) => Math.round(Math.min(1, v / max) * 100) + '%';
    const keys = ['Q', 'E', 'R'];
    $('heroDetail').innerHTML = `
      <div>
        <div class="who"><b>${d.name}</b><span>${d.title} · ${d.role}</span></div>
        <p class="intro">${d.intro}<br>推荐分路：<b style="color:var(--gold)">${M.LANES[d.lane].name}</b></p>
        <div class="statbar">生命<i style="--v:${pct(d.hp, 4200)}"></i></div>
        <div class="statbar">攻击<i style="--v:${pct(d.atk, 200)}"></i></div>
        <div class="statbar">护甲<i style="--v:${pct(d.armor, 120)}"></i></div>
        <div class="statbar">射程<i style="--v:${pct(d.range, 520)}"></i></div>
        <div class="statbar">移速<i style="--v:${pct(d.speed - 240, 100)}"></i></div>
      </div>
      <div class="skill-list">
        ${d.skills
          .map(
            (s, i) => `<div class="skill-row">
              <div class="sic" style="--c:${d.color}">${keys[i]}</div>
              <div><div class="sn">${s.name}<small>冷却 ${s.cd} 秒${i === 2 ? ' · 4 级解锁' : ''}</small></div><div class="sd">${s.desc}</div></div>
            </div>`
          )
          .join('')}
      </div>`;
  }

  function startDemo() {
    S.demo = new M.Game({ playerHero: null });
    // 让背景对战先推进一段时间，这样一打开就有兵线和战斗
    for (let i = 0; i < 30 * 40; i++) S.demo.update(1 / 30);
    S.renderer.focus = S.demo.heroes[1];
    S.renderer.snap(S.renderer.focus.x, S.renderer.focus.y);
  }

  function toMenu() {
    S.game = null;
    S.me = null;
    S.paused = false;
    $('hud').classList.add('hidden');
    $('result').classList.add('hidden');
    $('menu').classList.remove('hidden');
    startDemo();
  }

  function startGame() {
    Sfx.init();
    S.demo = null;
    S.game = new M.Game({ playerHero: S.hero, playerTeam: 0, difficulty: S.difficulty });
    S.me = S.game.player;
    S.paused = false;
    S.endTimer = 0;
    S.attackBtn = false;
    S.attackUntil = 0;
    S.keys.clear();
    S.mouse.left = S.mouse.right = false;
    S.announceQ.length = 0;
    S.announceT = 0;
    $('announce').innerHTML = '';
    $('feed').innerHTML = '';
    S.renderer.focus = null;
    S.renderer.snap(S.me.x, S.me.y);
    buildHud();
    $('menu').classList.add('hidden');
    $('result').classList.add('hidden');
    for (const id of ['shop', 'scoreboard', 'pauseOverlay', 'deathOverlay']) $(id).classList.add('hidden');
    $('hud').classList.remove('hidden');
    S.renderer.resize();
    announce('欢迎来到荣耀峡谷', '');
    toast(`推荐前往${M.LANES[S.me.def.lane].name}，敌军即将到达战场`, 4);
  }

  /* ---------- HUD 构建 ---------- */

  function buildHud() {
    const me = S.me;
    const d = me.def;
    const av = $('hpAvatar');
    av.style.setProperty('--c', d.color);
    av.style.setProperty('--pf', `var(--pf-${d.id})`);
    av.innerHTML = '<i id="lvBadge">1</i>';

    const items = $('items');
    items.innerHTML = '';
    for (let i = 0; i < M.MAX_ITEMS; i++) items.appendChild(el('div', 'slot'));

    const wrap = (name) => (name.length === 4 ? name.slice(0, 2) + '<br>' + name.slice(2) : name);
    const defs = [
      { id: 'atk', cls: 'atk', label: '普攻', key: '空格', tip: ['普通攻击', '按住持续攻击最近的敌人，英雄优先。'] },
      ...d.skills.map((s, i) => ({
        id: 's' + i, cls: 'sk s' + i, label: wrap(s.name), key: 'QER'[i],
        tip: [s.name, s.desc + `<br><small>冷却 ${s.cd} 秒${i === 2 ? ' · 4 级解锁' : ''}</small>`],
      })),
      { id: 'heal', cls: 'sp heal', label: '恢复', key: 'C', tip: ['恢复', M.SPELLS.heal.desc] },
      { id: 'flash', cls: 'sp flash', label: '闪现', key: 'F', tip: ['闪现', M.SPELLS.flash.desc] },
      { id: 'recall', cls: 'sp recall', label: '回城', key: 'B', tip: ['回城', `引导 ${M.RECALL_TIME} 秒后回到泉水，移动或受到伤害会打断。`] },
    ];
    const box = $('actions');
    box.innerHTML = '';
    S.acts = defs.map((a) => {
      const node = el(
        'div',
        'act ' + a.cls,
        `<span class="lb">${a.label}</span><i class="cd"></i><b class="cdt"></b><kbd>${a.key}</kbd>
         <div class="tip"><h4>${a.tip[0]}</h4>${a.tip[1]}</div>`
      );
      if (a.id[0] === 's') node.style.setProperty('--c', d.color);
      node.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        Sfx.init();
        if (a.id === 'atk') {
          S.attackBtn = true;
          node.classList.add('down');
          try {
            node.setPointerCapture(e.pointerId);
          } catch (err) { /* 忽略 */ }
        } else doAction(a.id, true);
      });
      const up = () => {
        if (a.id === 'atk') {
          S.attackBtn = false;
          node.classList.remove('down');
        }
      };
      node.addEventListener('pointerup', up);
      node.addEventListener('pointercancel', up);
      node.addEventListener('contextmenu', (e) => e.preventDefault());
      box.appendChild(node);
      return { id: a.id, node, cd: node.querySelector('.cd'), cdt: node.querySelector('.cdt'), wasCooling: false };
    });
    buildShop();
  }

  function buildShop() {
    const grid = $('shopGrid');
    grid.innerHTML = '';
    for (const id of M.ITEM_IDS) {
      const it = M.ITEMS[id];
      const b = el(
        'button',
        'item',
        `<div class="ic">${it.icon}</div><div class="nm">${it.name}</div><div class="ds">${it.desc}</div>
         <div class="ct">${it.cost} 金币</div><div class="rec hidden">推荐</div>`
      );
      b.dataset.id = id;
      b.addEventListener('click', () => {
        if (S.game.buy(S.me, id)) refreshShop();
        else Sfx.play('deny');
      });
      grid.appendChild(b);
    }
  }

  function canBuy(id) {
    const me = S.me;
    const it = M.ITEMS[id];
    return me.items.length < M.MAX_ITEMS && me.gold >= it.cost && !(it.unique && me.items.includes(id));
  }

  function nextRecommended() {
    const me = S.me;
    return me.items.length < M.MAX_ITEMS ? me.def.build[me.items.length] : null;
  }

  function refreshShop() {
    const rec = nextRecommended();
    for (const b of $('shopGrid').children) {
      b.classList.toggle('cant', !canBuy(b.dataset.id));
      b.querySelector('.rec').classList.toggle('hidden', b.dataset.id !== rec);
    }
    setText($('shopGold'), String(Math.floor(S.me.gold)));
  }

  function toggle(id, show) {
    const node = $(id);
    const on = show == null ? node.classList.contains('hidden') : show;
    node.classList.toggle('hidden', !on);
    return on;
  }

  function scoreHtml(g) {
    let html = '<table class="score"><tr><th>英雄</th><th>等级</th><th>击杀 / 死亡 / 助攻</th><th>经济</th><th>装备</th></tr>';
    for (let team = 0; team < 2; team++) {
      const towers = g.structures.filter((s) => s.kind === 'tower' && s.team === team && s.alive).length;
      html += `<tr class="team t${team}"><td colspan="5">${M.TEAM_NAME[team]}　击杀 ${g.kills[team]}　防御塔 ${towers}</td></tr>`;
      for (const h of g.heroes) {
        if (h.team !== team) continue;
        const its = h.items.map((id) => `<span title="${M.ITEMS[id].name}">${M.ITEMS[id].icon}</span>`).join('');
        html += `<tr class="${h.isPlayer ? 'me' : ''} ${h.alive ? '' : 'dead'}">
          <td><span class="av" style="--c:${h.def.color};--pf:var(--pf-${h.defId})"></span>${h.def.name}${h.isPlayer ? '（我）' : ''}<small style="opacity:.55">　${h.def.role}</small></td>
          <td>${h.level}</td><td>${h.kills} / ${h.deaths} / ${h.assists}</td>
          <td>${Math.round(h.goldEarned)}</td><td class="its">${its}</td></tr>`;
      }
    }
    return html + '</table>';
  }

  /* ---------- 提示信息 ---------- */

  function announce(text, cls) {
    if (S.announceQ.length >= 3) S.announceQ.shift();
    S.announceQ.push({ text, cls });
  }

  function toast(text, dur) {
    const t = $('toast');
    t.textContent = text;
    t.classList.add('show');
    S.toastT = dur || 1.6;
  }

  function feed(html) {
    const f = $('feed');
    const row = el('div', 'row', html);
    f.appendChild(row);
    while (f.children.length > 4) f.removeChild(f.firstChild);
    setTimeout(() => row.remove(), 6000);
  }

  const heroTag = (h) => `<span class="t${h.team}">${h.def.name}</span>`;
  const MULTI = ['', '', '双杀', '三杀', '四杀', '五杀'];
  const STREAK = { 3: '大杀特杀', 4: '杀人如麻', 5: '无人能挡', 6: '横扫千军', 7: '天下无双' };

  function onKill(e) {
    const me = S.me;
    const v = e.victim;
    const k = e.killer;
    feed(k ? `${heroTag(k)}<span class="sw">击败</span>${heroTag(v)}` : `${heroTag(v)}<span class="sw">被防御塔与小兵击败</span>`);
    const cls = v.team === me.team ? 'enemy' : 'ally';
    if (v === me) {
      Sfx.play('death');
      S.renderer.shake = 14;
    }
    if (k === me) Sfx.play('kill');
    if (e.first) announce('第一滴血', cls);
    else if (k && e.multi >= 2) announce(`${k.def.name} ${MULTI[Math.min(e.multi, 5)]}`, cls);
    else if (k && e.streak >= 3) announce(`${k.def.name} ${STREAK[Math.min(e.streak, 7)]}`, cls);
    else if (k === me) announce(`击败 ${v.def.name}`, 'ally');
    else if (v === me) announce(k ? `你被 ${k.def.name} 击败` : '你已阵亡', 'enemy');
    if (e.ace) announce(v.team === me.team ? '我方团灭' : '敌方团灭', cls);
  }

  function handleEvents() {
    const g = S.game;
    const evs = g.events;
    if (!evs.length) return;
    const me = S.me;
    for (const e of evs) {
      switch (e.type) {
        case 'kill':
          onKill(e);
          break;
        case 'tower':
          Sfx.play('tower');
          announce(e.team === me.team ? '我方防御塔被摧毁' : '摧毁敌方防御塔', e.team === me.team ? 'enemy' : 'ally');
          break;
        case 'boss':
          announce(`${M.TEAM_NAME[e.team]}击败了深渊巨龙`, e.team === me.team ? 'ally' : 'enemy');
          break;
        case 'wave':
          if (e.n === 1) announce('全军出击', '');
          break;
        case 'levelup':
          Sfx.play('level');
          if (e.level === 4) toast('终极技能已解锁（R）', 2.5);
          break;
        case 'attack':
          Sfx.play('hit');
          break;
        case 'cast':
          Sfx.play(e.idx === 2 ? 'ult' : e.idx === 'flash' ? 'flash' : e.idx === 'heal' ? 'heal' : 'cast');
          break;
        case 'impact':
          S.renderer.shake = 10;
          break;
        case 'buy':
          Sfx.play('buy');
          break;
        case 'notarget':
          toast('附近没有可锁定的敌方英雄');
          Sfx.play('deny');
          break;
        case 'over': {
          const win = e.winner === me.team;
          S.renderer.focus = g.crystals[1 - e.winner];
          S.renderer.shake = 22;
          S.endTimer = 3;
          // 胜负播报优先于队列里尚未显示的其他播报
          S.announceQ.length = 0;
          S.announceT = 0;
          announce(win ? '胜利' : '失败', win ? 'ally' : 'enemy');
          Sfx.play(win ? 'win' : 'lose');
          break;
        }
      }
    }
    evs.length = 0;
  }

  function showResult() {
    const g = S.game;
    const me = S.me;
    const win = g.winner === me.team;
    const title = $('resultTitle');
    title.textContent = win ? '胜 利' : '失 败';
    title.classList.toggle('lose', !win);
    const mm = Math.floor(g.time / 60);
    const ss = Math.floor(g.time % 60);
    $('resultSub').textContent = `对局时长 ${mm} 分 ${ss} 秒　·　${me.def.name} ${me.kills} / ${me.deaths} / ${me.assists}`;
    $('resultTable').innerHTML = scoreHtml(g);
    $('result').classList.remove('hidden');
  }

  /* ---------- 输入 ---------- */

  function mouseWorld() {
    return S.renderer.screenToWorld(S.mouse.x, S.mouse.y);
  }

  function inputDir() {
    let mx = 0;
    let my = 0;
    const k = S.keys;
    if (k.has('KeyW') || k.has('ArrowUp')) my -= 1;
    if (k.has('KeyS') || k.has('ArrowDown')) my += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) mx += 1;
    if (S.joy.id != null) {
      mx = S.joy.dx;
      my = S.joy.dy;
    }
    return { mx, my };
  }

  // 按钮施法时自动瞄准：优先范围内最近的敌方英雄，其次小兵/野怪，否则朝移动或面朝方向
  function autoAim(range) {
    const me = S.me;
    const g = S.game;
    let best = null;
    let bd = Infinity;
    for (const h of g.heroes) {
      if (!h.alive || h.team === me.team) continue;
      const d = Math.hypot(h.x - me.x, h.y - me.y);
      if (d <= range + 120 && d < bd) {
        bd = d;
        best = h;
      }
    }
    if (!best) {
      for (const u of g.units) {
        if (!u.alive || u.team === me.team || u.kind === 'tower' || u.kind === 'crystal' || u.kind === 'hero') continue;
        const d = Math.hypot(u.x - me.x, u.y - me.y);
        if (d <= range && d < bd) {
          bd = d;
          best = u;
        }
      }
    }
    if (best) return { x: best.x, y: best.y };
    const { mx, my } = inputDir();
    const a = mx || my ? Math.atan2(my, mx) : me.facing;
    return { x: me.x + Math.cos(a) * range * 0.85, y: me.y + Math.sin(a) * range * 0.85 };
  }

  function doAction(id, fromButton) {
    const g = S.game;
    const me = S.me;
    if (!g || S.paused || g.over || !me.alive) return;
    const useMouse = !fromButton && S.mouse.seen;
    if (id === 'recall') {
      g.startRecall(me);
      return;
    }
    if (id === 'heal') {
      if (!g.useSpell(me, 'heal')) Sfx.play('deny');
      return;
    }
    if (id === 'flash') {
      let p;
      if (useMouse) p = mouseWorld();
      else {
        const { mx, my } = inputDir();
        const a = mx || my ? Math.atan2(my, mx) : me.facing;
        p = { x: me.x + Math.cos(a) * 400, y: me.y + Math.sin(a) * 400 };
      }
      if (!g.useSpell(me, 'flash', p.x, p.y)) Sfx.play('deny');
      return;
    }
    const idx = Number(id[1]);
    const sk = me.def.skills[idx];
    if (idx === 2 && me.level < 4) {
      toast('终极技能 4 级解锁');
      Sfx.play('deny');
      return;
    }
    const p = useMouse ? mouseWorld() : autoAim(sk.range);
    g.castSkill(me, idx, p.x, p.y);
  }

  function applyInput() {
    const me = S.me;
    const inp = me.input;
    const { mx, my } = inputDir();
    inp.mx = mx;
    inp.my = my;
    const attacking =
      S.keys.has('Space') || S.keys.has('KeyJ') || S.mouse.left || S.attackBtn || performance.now() < S.attackUntil;
    inp.attack = attacking;
    if (!attacking) inp.attackTarget = null;
    if (S.mouse.right && me.alive) inp.moveTo = clampWorld(mouseWorld());
  }

  function clampWorld(p) {
    return { x: Math.max(30, Math.min(M.WORLD - 30, p.x)), y: Math.max(30, Math.min(M.WORLD - 30, p.y)) };
  }

  function pickEnemyAt(p) {
    const g = S.game;
    const me = S.me;
    let best = null;
    let bd = Infinity;
    for (const u of g.units) {
      if (!g.canTarget(me, u)) continue;
      const d = Math.hypot(u.x - p.x, u.y - p.y) - u.r;
      if (d < 22 && d < bd) {
        bd = d;
        best = u;
      }
    }
    return best;
  }

  function bindInput() {
    const canvas = $('game');
    const stick = $('stick');
    const joyEl = $('joystick');

    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') {
        if (e.pointerId === S.joy.id) moveJoy(e);
        return;
      }
      S.mouse.x = e.clientX;
      S.mouse.y = e.clientY;
      S.mouse.seen = true;
    });
    canvas.addEventListener('pointerdown', (e) => {
      if (!S.game) return;
      Sfx.init();
      if (e.pointerType === 'touch') {
        // 屏幕左半边任意位置按下即出现摇杆
        if (S.joy.id == null && e.clientX < window.innerWidth * 0.5) {
          S.joy.id = e.pointerId;
          S.joy.cx = e.clientX;
          S.joy.cy = e.clientY;
          S.joy.dx = S.joy.dy = 0;
          joyEl.style.left = e.clientX - 65 + 'px';
          joyEl.style.top = e.clientY - 65 + 'px';
          joyEl.style.bottom = 'auto';
          try {
            canvas.setPointerCapture(e.pointerId);
          } catch (err) { /* 忽略 */ }
        }
        return;
      }
      S.mouse.x = e.clientX;
      S.mouse.y = e.clientY;
      S.mouse.seen = true;
      // 在按下的瞬间就响应，而不是等帧循环去读按键状态：
      // 否则一次很快的点击（按下和抬起落在同一帧内）会被漏掉
      if (e.button === 0) {
        S.mouse.left = true;
        S.attackUntil = performance.now() + 250;
        if (S.me && !S.paused) S.me.input.attackTarget = pickEnemyAt(mouseWorld());
      } else if (e.button === 2) {
        S.mouse.right = true;
        if (S.me && S.me.alive && !S.paused) S.me.input.moveTo = clampWorld(mouseWorld());
      }
    });
    const moveJoy = (e) => {
      let dx = e.clientX - S.joy.cx;
      let dy = e.clientY - S.joy.cy;
      const d = Math.hypot(dx, dy);
      const R = 52;
      if (d > R) {
        dx = (dx / d) * R;
        dy = (dy / d) * R;
      }
      stick.style.transform = `translate(${dx}px, ${dy}px)`;
      if (d < 8) S.joy.dx = S.joy.dy = 0;
      else {
        S.joy.dx = dx / R;
        S.joy.dy = dy / R;
      }
    };
    const endPointer = (e) => {
      if (e.pointerType === 'touch') {
        if (e.pointerId === S.joy.id) {
          S.joy.id = null;
          S.joy.dx = S.joy.dy = 0;
          stick.style.transform = '';
          joyEl.style.left = '';
          joyEl.style.top = '';
          joyEl.style.bottom = '';
        }
        return;
      }
      if (e.button === 0) S.mouse.left = false;
      if (e.button === 2) S.mouse.right = false;
    };
    window.addEventListener('pointerup', endPointer);
    window.addEventListener('pointercancel', endPointer);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    // 点击小地图移动
    const mini = $('minimap');
    const miniMove = (e) => {
      if (!S.game || !S.me || !S.me.alive) return;
      const r = mini.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * M.WORLD;
      const y = ((e.clientY - r.top) / r.height) * M.WORLD;
      S.me.input.moveTo = { x: Math.max(30, Math.min(M.WORLD - 30, x)), y: Math.max(30, Math.min(M.WORLD - 30, y)) };
    };
    mini.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      miniMove(e);
    });
    mini.addEventListener('contextmenu', (e) => e.preventDefault());

    const KEY_ACT = {
      KeyQ: 's0', Digit1: 's0', KeyE: 's1', Digit2: 's1', KeyR: 's2', Digit3: 's2',
      KeyF: 'flash', KeyC: 'heal', KeyB: 'recall',
    };
    window.addEventListener('keydown', (e) => {
      if (!S.game) return;
      const c = e.code;
      if (c === 'Space' || c === 'Tab' || c.startsWith('Arrow')) e.preventDefault();
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      Sfx.init();
      S.keys.add(c);
      if (c === 'Space' || c === 'KeyJ') S.attackUntil = performance.now() + 250;
      if (KEY_ACT[c]) doAction(KEY_ACT[c], false);
      else if (c === 'KeyP') toggleShop();
      else if (c === 'Tab') showScore(true);
      else if (c === 'KeyM') toggleMute();
      else if (c === 'Escape') {
        if (!$('shop').classList.contains('hidden')) toggleShop(false);
        else if (!$('scoreboard').classList.contains('hidden')) showScore(false);
        else togglePause();
      }
    });
    window.addEventListener('keyup', (e) => {
      S.keys.delete(e.code);
      if (e.code === 'Tab' && S.game) showScore(false);
    });
    window.addEventListener('blur', () => {
      S.keys.clear();
      S.mouse.left = S.mouse.right = false;
      S.attackBtn = false;
    });
    window.addEventListener('resize', () => S.renderer.resize());

    $('btnShop').addEventListener('click', () => toggleShop());
    $('shopClose').addEventListener('click', () => toggleShop(false));
    $('quickBuy').addEventListener('click', () => {
      const id = nextRecommended();
      if (id && !S.game.buy(S.me, id)) Sfx.play('deny');
    });
    $('btnScore').addEventListener('click', () => showScore());
    $('scoreClose').addEventListener('click', () => showScore(false));
    $('btnMute').addEventListener('click', toggleMute);
    $('btnPause').addEventListener('click', () => togglePause());
    $('btnResume').addEventListener('click', () => togglePause(false));
    $('btnQuit').addEventListener('click', toMenu);
    for (const id of ['shop', 'scoreboard']) {
      $(id).addEventListener('pointerdown', (e) => {
        if (e.target === $(id)) toggle(id, false);
      });
    }
  }

  function toggleShop(show) {
    if (!S.game || S.game.over) return;
    if (toggle('shop', show)) refreshShop();
  }

  function showScore(show) {
    if (!S.game) return;
    if (toggle('scoreboard', show)) {
      $('scoreTable').innerHTML = scoreHtml(S.game);
      S.scoreT = 0.5;
    }
  }

  function toggleMute() {
    Sfx.muted = !Sfx.muted;
    $('btnMute').classList.toggle('off', Sfx.muted);
  }

  function togglePause(force) {
    if (!S.game || S.game.over) return;
    S.paused = force == null ? !S.paused : force;
    toggle('pauseOverlay', S.paused);
    S.keys.clear();
  }

  /* ---------- HUD 刷新 ---------- */

  function updateActs() {
    const me = S.me;
    for (const a of S.acts) {
      let cd = 0;
      let total = 1;
      let locked = false;
      if (a.id[0] === 's') {
        const i = Number(a.id[1]);
        cd = me.cds[i];
        total = me.def.skills[i].cd * (1 - me.cdr);
        locked = i === 2 && me.level < 4;
      } else if (a.id === 'heal' || a.id === 'flash') {
        cd = me.spellCd[a.id];
        total = M.SPELLS[a.id].cd;
      } else if (a.id === 'recall') {
        a.node.classList.toggle('active', me.recallT > 0);
      }
      const cooling = cd > 0;
      const p = cooling ? Math.min(1, cd / total).toFixed(3) : '0';
      if (a._p !== p) {
        a._p = p;
        a.cd.style.setProperty('--p', p);
      }
      setText(a.cdt, locked ? '4级' : cooling ? (cd >= 9.95 ? String(Math.ceil(cd)) : cd.toFixed(1)) : '');
      if (a._cooling !== cooling) {
        a._cooling = cooling;
        a.node.classList.toggle('cooling', cooling);
        if (!cooling && a.wasCooling && me.alive) {
          a.node.classList.remove('ready-flash');
          void a.node.offsetWidth;
          a.node.classList.add('ready-flash');
        }
        a.wasCooling = cooling;
      }
      if (a._locked !== locked) {
        a._locked = locked;
        a.node.classList.toggle('locked', locked);
      }
    }
  }

  function updateHud(dt) {
    const g = S.game;
    const me = S.me;

    // 播报队列
    S.announceT -= dt;
    if (S.announceT <= 0 && S.announceQ.length) {
      const a = S.announceQ.shift();
      $('announce').innerHTML = `<div class="msg ${a.cls}">${a.text}</div>`;
      S.announceT = 1.7;
      Sfx.play('announce');
    }
    if (S.toastT > 0) {
      S.toastT -= dt;
      if (S.toastT <= 0) $('toast').classList.remove('show');
    }

    updateActs();

    S.hudT -= dt;
    if (S.hudT > 0) return;
    S.hudT = 0.1;

    const mm = Math.floor(g.time / 60);
    const ss = Math.floor(g.time % 60);
    setText($('clock'), String(mm).padStart(2, '0') + ':' + String(ss).padStart(2, '0'));
    for (let t = 0; t < 2; t++) {
      const side = t === me.team ? 0 : 1; // 左侧永远显示我方
      setText($('k' + side), String(g.kills[t]));
      const tw = g.structures.filter((s) => s.kind === 'tower' && s.team === t && s.alive).length;
      setText($('tw' + side), `${t === me.team ? '我方' : '敌方'} · 塔 ${tw}`);
    }
    setText($('kdaVal'), `${me.kills}/${me.deaths}/${me.assists}`);
    setText($('gold'), String(Math.floor(me.gold)));

    const hpR = me.alive ? me.hp / me.maxHp : 0;
    $('hpFill').style.width = (hpR * 100).toFixed(1) + '%';
    $('hpFill').parentNode.classList.toggle('low', hpR < 0.3);
    setText($('hpText'), `${Math.max(0, Math.ceil(me.hp))} / ${Math.round(me.maxHp)}`);
    $('xpFill').style.width = me.level >= M.MAX_LEVEL ? '100%' : ((me.xp / g.xpNeed(me.level)) * 100).toFixed(1) + '%';
    setText($('lvBadge'), String(me.level));
    const key = me.items.join(',');
    const itemsEl = $('items');
    if (itemsEl._v !== key) {
      itemsEl._v = key;
      [...itemsEl.children].forEach((slot, i) => {
        const it = M.ITEMS[me.items[i]];
        slot.textContent = it ? it.icon : '';
        slot.title = it ? `${it.name}：${it.desc}` : '';
        slot.classList.toggle('on', !!it);
      });
    }
    const stats = `攻击 <b>${Math.round(me.atk)}</b>　护甲 <b>${Math.round(me.armor)}</b><br>移速 <b>${Math.round(me.speed)}</b>　攻速 <b>${(1 / me.atkCd).toFixed(2)}</b>`;
    const statsEl = $('stats');
    if (statsEl._v !== stats) {
      statsEl._v = stats;
      statsEl.innerHTML = stats;
    }

    // 推荐装备快捷购买
    const rec = nextRecommended();
    const qb = $('quickBuy');
    const showQ = !!rec && canBuy(rec) && !g.over;
    qb.classList.toggle('hidden', !showQ);
    if (showQ && qb._v !== rec) {
      qb._v = rec;
      const it = M.ITEMS[rec];
      qb.innerHTML = `<span class="ic">${it.icon}</span><span>购买 ${it.name}<br><b>${it.cost}</b></span>`;
    }

    $('actions').classList.toggle('dead', !me.alive);
    $('deathOverlay').classList.toggle('hidden', me.alive || g.over);
    if (!me.alive) setText($('respawnT'), String(Math.max(0, Math.ceil(me.respawnT))));
    const recalling = me.alive && me.recallT > 0;
    $('recallBar').classList.toggle('hidden', !recalling);
    if (recalling) $('recallBar').firstElementChild.style.width = ((1 - me.recallT / M.RECALL_TIME) * 100).toFixed(1) + '%';
    $('vignette').style.opacity = me.alive && hpR < 0.3 ? String(0.35 + (0.3 - hpR) * 2) : '0';

    if (!$('shop').classList.contains('hidden')) refreshShop();
    if (!$('scoreboard').classList.contains('hidden')) {
      S.scoreT -= 0.1;
      if (S.scoreT <= 0) {
        S.scoreT = 0.5;
        $('scoreTable').innerHTML = scoreHtml(g);
      }
    }
  }

  /* ---------- 主循环 ---------- */

  let last = 0;
  function frame(ts) {
    requestAnimationFrame(frame);
    // 掉帧时用多个小步长补齐，保证低帧率下游戏速度不变；超过 0.1 秒的卡顿（如切换标签页）则直接丢弃
    const dt = Math.min(0.1, Math.max(0, (ts - last) / 1000));
    last = ts;
    const steps = Math.max(1, Math.ceil(dt * 30));
    if (S.game) {
      const g = S.game;
      if (!S.paused) {
        applyInput();
        for (let i = 0; i < steps; i++) g.update(dt / steps);
        handleEvents();
        if (g.over && S.endTimer > 0) {
          S.endTimer -= dt;
          if (S.endTimer <= 0) showResult();
        }
      }
      S.renderer.draw(g, S.me, S.paused ? 0 : dt);
      updateHud(S.paused ? 0 : dt);
    } else if (S.demo) {
      const d = S.demo;
      for (let i = 0; i < steps; i++) d.update(dt / steps);
      d.events.length = 0;
      const f = S.renderer.focus;
      if (d.over) startDemo();
      else if (!f || !f.alive) {
        S.renderer.focus = d.heroes.find((h) => h.alive) || d.crystals[0];
      }
      S.renderer.draw(d, null, dt);
    }
  }

  function boot() {
    S.renderer = new M.Renderer($('game'), $('minimap'));
    // 英雄头像只画一次，存成 CSS 变量供菜单、状态栏和战绩表复用
    for (const id of M.HERO_IDS) {
      document.documentElement.style.setProperty(`--pf-${id}`, `url(${M.Figure.portrait(id)})`);
    }
    buildMenu();
    bindInput();
    startDemo();
    requestAnimationFrame((ts) => {
      last = ts;
      frame(ts);
    });
    // 调试 / 自动化测试入口
    window.__moba = S;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
