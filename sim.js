/* 荣耀峡谷 — 对局模拟（不依赖 DOM，可在 Node 中直接运行） */
(function (root) {
  'use strict';
  const M = root.MOBA;
  const W = M.WORLD;
  const hyp = Math.hypot;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  function rngFactory(seed) {
    let a = seed | 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const MINION = {
    melee: { maxHp: 850, atk: 50, armor: 20, range: 60, atkCd: 1.1, speed: 185, r: 16, gold: 34, xp: 42 },
    ranged: { maxHp: 520, atk: 68, armor: 10, range: 300, atkCd: 1.3, speed: 185, r: 14, gold: 28, xp: 36 },
    siege: { maxHp: 1500, atk: 115, armor: 35, range: 360, atkCd: 1.6, speed: 175, r: 20, gold: 66, xp: 70 },
    super: { maxHp: 3400, atk: 170, armor: 55, range: 70, atkCd: 1.0, speed: 185, r: 24, gold: 90, xp: 90 },
  };
  const MONSTER = {
    camp: { name: '石甲兽', r: 30, maxHp: 2400, atk: 95, armor: 30, range: 70, atkCd: 1.2, speed: 230, gold: 110, xp: 150, respawnTime: 70 },
    boss: { name: '深渊巨龙', r: 48, maxHp: 9000, atk: 230, armor: 60, range: 100, atkCd: 1.4, speed: 210, gold: 130, xp: 220, respawnTime: 150 },
  };
  const WAVE_INTERVAL = 28;
  const RECALL_TIME = 5;
  const isStructure = (u) => u.kind === 'tower' || u.kind === 'crystal';

  class Game {
    constructor(opts) {
      const o = Object.assign({ playerHero: 'warrior', playerTeam: 0, difficulty: 1, seed: Date.now() & 0x7fffffff }, opts);
      this.opts = o;
      this.rng = rngFactory(o.seed);
      this.nextId = 1;
      this.time = 0;
      this.frame = 0;
      this.over = false;
      this.winner = -1;
      this.units = [];
      this.heroes = [];
      this.heroById = new Map();
      this.structures = [];
      this.crystals = [];
      this.towerMap = [{}, {}];
      this.monsters = [];
      this.projectiles = [];
      this.zones = [];
      this.fx = [];
      this.texts = [];
      this.events = [];
      this.spawnQueue = [];
      this.kills = [0, 0];
      this.firstBlood = false;
      this.waveTimer = 5;
      this.waveCount = 0;
      this.frontTimer = 0;
      this.dirty = false;
      this.front = [{ top: 0.3, mid: 0.3, bot: 0.3 }, { top: 0.3, mid: 0.3, bot: 0.3 }];
      this.player = null;
      this.setup();
    }

    /* ---------- 初始化 ---------- */

    unit(kind, team, x, y, props) {
      const u = {
        id: this.nextId++, kind, team, x, y, r: 16, hp: 1, maxHp: 1, atk: 0, armor: 0, range: 0,
        atkCd: 1, atkTimer: 0, speed: 0, alive: true, target: null, stunT: 0, slowT: 0, slowF: 1,
        shield: 0, shieldT: 0, buffT: 0, buffAS: 1, buffSpd: 1, facing: 0, flash: 0, lastHurt: -99,
        thinkT: this.rng() * 0.3,
      };
      Object.assign(u, props);
      u.hp = u.maxHp;
      this.units.push(u);
      return u;
    }

    setup() {
      const o = this.opts;
      for (let team = 0; team < 2; team++) {
        const c = M.CRYSTAL[team];
        const crystal = this.unit('crystal', team, c.x, c.y, {
          r: 70, maxHp: 12000, atk: 340, armor: 70, range: 500, atkCd: 1.0, stacks: 0, name: '水晶',
        });
        this.crystals[team] = crystal;
        this.structures.push(crystal);
        for (const id of M.LANE_IDS) {
          const lane = M.LANES[id];
          const pair = [];
          for (let tier = 0; tier < 2; tier++) {
            const tt = M.TOWER_T[id][tier];
            const t = team === 0 ? tt : 1 - tt;
            const p = M.lanePos(lane, t);
            const tower = this.unit('tower', team, p.x, p.y, {
              r: 46, maxHp: tier === 1 ? 6000 : 7200, atk: 310, armor: 60, range: 480, atkCd: 1.0,
              stacks: 0, lane: id, tier, lt: t, name: tier === 1 ? '外塔' : '高地塔',
            });
            pair.push(tower);
            this.structures.push(tower);
          }
          this.towerMap[team][id] = pair;
        }
      }
      for (let team = 0; team < 2; team++) {
        M.HERO_IDS.forEach((id, i) => {
          const isPlayer = o.playerHero != null && team === o.playerTeam && id === o.playerHero;
          this.addHero(team, id, isPlayer, i);
        });
      }
      for (const c of M.CAMPS) {
        const def = MONSTER[c.type];
        const m = this.unit('monster', M.NEUTRAL, c.x, c.y, Object.assign({}, def, {
          mtype: c.type, home: { x: c.x, y: c.y }, respawnT: 0,
        }));
        this.monsters.push(m);
      }
      this.computeFronts();
    }

    addHero(team, defId, isPlayer, slot) {
      const o = this.opts;
      const def = M.HEROES[defId];
      const F = M.FOUNTAIN[team];
      const ang = (slot / 5) * Math.PI * 2;
      const hasPlayer = o.playerHero != null;
      const enemyOfPlayer = hasPlayer && team !== o.playerTeam;
      const h = this.unit('hero', team, F.x + Math.cos(ang) * 90, F.y + Math.sin(ang) * 90, {
        r: 26, def, defId, name: def.name, isPlayer, slot,
        level: 1, xp: 0, gold: 300, goldEarned: 300, items: [],
        cds: [0, 0, 0], spellCd: { heal: 0, flash: 0 },
        kills: 0, deaths: 0, assists: 0, respawnT: 0,
        dash: null, recallT: 0, healT: 0, healRate: 0, aggroT: 0, atkLock: 0, atkAnim: 0,
        damagers: new Map(), multiKill: 0, lastKillT: -99, streak: 0,
        vx: 0, vy: 0, cdr: 0, lifesteal: 0,
        statMul: enemyOfPlayer ? [0.88, 1, 1.12][o.difficulty] : 1,
        input: { mx: 0, my: 0, attack: false, attackTarget: null, moveTo: null },
        ai: null,
      });
      h.facing = team === 0 ? -Math.PI / 4 : (Math.PI * 3) / 4;
      if (!isPlayer) M.AI.init(this, h, def.lane, enemyOfPlayer ? o.difficulty : 1);
      else this.player = h;
      this.recalc(h);
      h.hp = h.maxHp;
      this.heroes.push(h);
      this.heroById.set(h.id, h);
      return h;
    }

    emit(type, data) {
      this.events.push(Object.assign({ type, time: this.time }, data));
      if (this.events.length > 200) this.events.splice(0, 100);
    }

    /* ---------- 主循环 ---------- */

    update(dt) {
      if (this.over) {
        this.ageFx(dt);
        return;
      }
      this.time += dt;

      this.waveTimer -= dt;
      if (this.waveTimer <= 0) {
        this.waveTimer += WAVE_INTERVAL;
        this.spawnWave();
      }
      if (this.spawnQueue.length) {
        const q = this.spawnQueue;
        let i = 0;
        while (i < q.length) {
          if (q[i].time <= this.time) {
            this.spawnMinion(q[i]);
            q.splice(i, 1);
          } else i++;
        }
      }
      this.frontTimer -= dt;
      if (this.frontTimer <= 0) {
        this.frontTimer = 0.3;
        this.computeFronts();
      }

      // 每帧交替遍历方向：否则先创建的一方（蓝方）在对称的对拼中永远先出手
      const units = this.units;
      const count = units.length;
      const reverse = (this.frame++ & 1) === 1;
      for (let k = 0; k < count; k++) {
        const u = units[reverse ? count - 1 - k : k];
        if (u.kind === 'hero') this.updateHero(u, dt);
        else if (u.kind === 'minion') {
          if (u.alive) this.updateMinion(u, dt);
        } else if (u.kind === 'monster') this.updateMonster(u, dt);
        else if (u.alive) this.updateStructure(u, dt);
        if (this.over) break;
      }
      this.updateProjectiles(dt);
      this.updateZones(dt);
      this.separate();
      this.ageFx(dt);
      if (this.dirty) {
        this.units = this.units.filter((u) => !u.remove);
        this.dirty = false;
      }
    }

    ageFx(dt) {
      const fx = this.fx;
      let n = 0;
      for (let i = 0; i < fx.length; i++) {
        const f = fx[i];
        f.t += dt;
        if (f.t < f.life) fx[n++] = f;
      }
      fx.length = n;
      if (fx.length > 400) fx.splice(0, fx.length - 400);
      const tx = this.texts;
      n = 0;
      for (let i = 0; i < tx.length; i++) {
        const f = tx[i];
        f.t += dt;
        if (f.t < 0.9) tx[n++] = f;
      }
      tx.length = n;
    }

    computeFronts() {
      for (let team = 0; team < 2; team++) {
        for (const id of M.LANE_IDS) {
          const tw = this.towerMap[team][id];
          const prog = (t) => (team === 0 ? t : 1 - t);
          this.front[team][id] = tw[1].alive ? prog(tw[1].lt) + 0.03 : tw[0].alive ? prog(tw[0].lt) + 0.03 : 0.05;
        }
      }
      for (const u of this.units) {
        if (u.kind !== 'minion' || !u.alive) continue;
        const p = u.team === 0 ? u.lt : 1 - u.lt;
        if (p > this.front[u.team][u.lane]) this.front[u.team][u.lane] = Math.min(p, 0.97);
      }
    }

    /* ---------- 目标与伤害 ---------- */

    vulnerable(s) {
      if (s.kind === 'tower') return s.tier === 1 || !this.towerMap[s.team][s.lane][1].alive;
      const tm = this.towerMap[s.team];
      return M.LANE_IDS.some((l) => !tm[l][0].alive);
    }

    // 建筑附近是否有进攻方小兵（没有小兵时建筑大幅减伤，防止偷塔）
    hasSiege(s) {
      for (const u of this.units) {
        if (u.kind === 'minion' && u.alive && u.team !== s.team && hyp(u.x - s.x, u.y - s.y) < 650) return true;
      }
      return false;
    }

    canTarget(src, t) {
      if (!t || !t.alive || t.team === src.team) return false;
      if (t.team === M.NEUTRAL && src.kind !== 'hero') return false;
      if (isStructure(t) && !this.vulnerable(t)) return false;
      return true;
    }

    // 小兵用：寻找范围内最近的敌方单位
    findTarget(src, range) {
      let best = null;
      let bd = Infinity;
      for (const u of this.units) {
        if (!this.canTarget(src, u)) continue;
        const d = hyp(u.x - src.x, u.y - src.y) - u.r;
        if (d <= range && d < bd) {
          bd = d;
          best = u;
        }
      }
      return best;
    }

    // 英雄按住普攻时的自动选敌：就近，英雄优先
    autoTarget(h) {
      const acquire = h.range + (h.range < 200 ? 240 : 130);
      let best = null;
      let bs = Infinity;
      for (const u of this.units) {
        if (!this.canTarget(h, u)) continue;
        const d = hyp(u.x - h.x, u.y - h.y) - u.r;
        if (u.team === M.NEUTRAL) {
          if (d > h.range + 60) continue;
        } else if (d > acquire) continue;
        let s = d;
        if (u.kind === 'hero') s -= 160;
        else if (u.team === M.NEUTRAL) s += 200;
        if (s < bs) {
          bs = s;
          best = u;
        }
      }
      return best;
    }

    heal(u, amt) {
      if (u.alive) u.hp = Math.min(u.maxHp, u.hp + amt);
    }

    damage(src, t, amount, o) {
      if (!t.alive || this.over) return 0;
      o = o || {};
      if (isStructure(t)) {
        if (!this.vulnerable(t)) return 0;
        if (!this.hasSiege(t)) amount *= 0.4;
      }
      let dmg = o.true ? amount : (amount * 100) / (100 + t.armor);
      if (t.shield > 0) {
        const a = Math.min(t.shield, dmg);
        t.shield -= a;
        dmg -= a;
      }
      t.hp -= dmg;
      t.flash = 0.12;
      t.lastHurt = this.time;
      if (t.kind === 'hero') {
        t.recallT = 0;
        t.healT = 0;
        if (src && src.kind === 'hero') {
          t.damagers.set(src.id, this.time);
          src.aggroT = 2.5;
        }
      } else if (t.kind === 'monster' && src && src.alive && !t.target) {
        t.target = src;
      }
      if (src && src.kind === 'hero' && o.basic && src.lifesteal > 0) this.heal(src, dmg * src.lifesteal);
      if (!o.silent && dmg >= 1 && ((src && src.isPlayer) || t.isPlayer) && this.texts.length < 60) {
        this.texts.push({
          x: t.x + (this.rng() - 0.5) * 30, y: t.y - t.r - 10, txt: String(Math.round(dmg)),
          color: t.isPlayer ? '#ff6b6b' : o.basic ? '#ffffff' : '#ffd866', big: !o.basic && !t.isPlayer, t: 0,
        });
      }
      if (t.hp <= 0) this.kill(t, src);
      return dmg;
    }

    applyEffect(t, e) {
      if (!e || !t.alive || isStructure(t)) return;
      if (e.stun && t.mtype !== 'boss') t.stunT = Math.max(t.stunT, e.stun);
      if (e.slow) {
        t.slowF = e.slow;
        t.slowT = Math.max(t.slowT, e.dur || 1);
      }
    }

    aoe(src, x, y, radius, dmg, effect) {
      const units = this.units;
      for (let i = 0; i < units.length; i++) {
        const u = units[i];
        if (!u.alive || u.team === src.team || isStructure(u)) continue;
        if (hyp(u.x - x, u.y - y) > radius + u.r) continue;
        this.damage(src, u, dmg);
        this.applyEffect(u, effect);
      }
    }

    addGold(h, amt) {
      h.gold += amt;
      h.goldEarned += amt;
      if (h.isPlayer && amt >= 10) {
        this.texts.push({ x: h.x, y: h.y - h.r - 34, txt: '+' + Math.round(amt), color: '#ffd24a', gold: true, t: 0 });
      }
    }

    xpNeed(level) {
      return 90 + 55 * level;
    }

    addXp(h, amt) {
      if (h.level >= M.MAX_LEVEL) return;
      h.xp += amt;
      while (h.level < M.MAX_LEVEL && h.xp >= this.xpNeed(h.level)) {
        h.xp -= this.xpNeed(h.level);
        h.level++;
        const old = h.maxHp;
        this.recalc(h);
        if (h.alive) h.hp += h.maxHp - old;
        this.fx.push({ type: 'levelup', x: h.x, y: h.y, unit: h, t: 0, life: 0.9 });
        if (h.isPlayer) this.emit('levelup', { level: h.level });
      }
      if (h.level >= M.MAX_LEVEL) h.xp = 0;
    }

    shareXp(team, x, y, amount, radius) {
      const list = [];
      for (const h of this.heroes) {
        if (h.alive && h.team === team && hyp(h.x - x, h.y - y) <= radius) list.push(h);
      }
      if (!list.length) return;
      const each = (amount * (1 + 0.25 * (list.length - 1))) / list.length;
      for (const h of list) this.addXp(h, each);
    }

    kill(t, src) {
      t.alive = false;
      t.hp = 0;
      t.target = null;
      if (t.kind === 'minion') {
        t.remove = true;
        this.dirty = true;
        this.fx.push({ type: 'pop', x: t.x, y: t.y, r: t.r, team: t.team, t: 0, life: 0.35 });
        const foe = 1 - t.team;
        this.shareXp(foe, t.x, t.y, t.xp, 900);
        if (src && src.kind === 'hero') this.addGold(src, t.gold);
        else {
          let best = null;
          let bd = 700;
          for (const h of this.heroes) {
            if (!h.alive || h.team !== foe) continue;
            const d = hyp(h.x - t.x, h.y - t.y);
            if (d < bd) {
              bd = d;
              best = h;
            }
          }
          if (best) this.addGold(best, Math.round(t.gold * 0.5));
        }
      } else if (t.kind === 'hero') {
        this.killHero(t, src);
      } else if (t.kind === 'monster') {
        t.respawnT = t.respawnTime;
        this.fx.push({ type: 'pop', x: t.x, y: t.y, r: t.r, team: 2, t: 0, life: 0.5 });
        const killer = src && src.kind === 'hero' ? src : null;
        if (killer) {
          if (t.mtype === 'boss') {
            for (const h of this.heroes) {
              if (h.team !== killer.team) continue;
              this.addGold(h, t.gold);
              this.addXp(h, t.xp);
            }
            this.emit('boss', { team: killer.team, killer });
          } else {
            this.addGold(killer, t.gold);
            this.shareXp(killer.team, t.x, t.y, t.xp, 700);
            this.heal(killer, killer.maxHp * 0.12);
          }
        }
      } else if (t.kind === 'tower') {
        this.fx.push({ type: 'boom', x: t.x, y: t.y, r: 160, t: 0, life: 0.7 });
        for (const h of this.heroes) {
          if (h.team === t.team) continue;
          this.addGold(h, 120);
          this.addXp(h, 100);
        }
        this.emit('tower', { team: t.team, lane: t.lane, tier: t.tier });
      } else if (t.kind === 'crystal') {
        this.fx.push({ type: 'boom', x: t.x, y: t.y, r: 320, t: 0, life: 1.4 });
        this.over = true;
        this.winner = 1 - t.team;
        this.emit('over', { winner: this.winner });
      }
    }

    killHero(t, src) {
      const prevStreak = t.streak;
      t.deaths++;
      t.streak = 0;
      t.multiKill = 0;
      t.respawnT = Math.min(8 + t.level * 2, 40);
      t.dash = null;
      t.recallT = 0;
      t.healT = 0;
      t.stunT = 0;
      t.slowT = 0;
      t.shield = 0;
      t.buffT = 0;
      t.input.moveTo = null;
      this.fx.push({ type: 'death', x: t.x, y: t.y, r: t.r, team: t.team, t: 0, life: 0.8 });

      let killer = src && src.kind === 'hero' ? src : null;
      const assists = [];
      let latest = null;
      let latestT = -1;
      for (const [id, tm] of t.damagers) {
        if (this.time - tm > 10) continue;
        const h = this.heroById.get(id);
        if (!h || h === killer) continue;
        assists.push(h);
        if (tm > latestT) {
          latestT = tm;
          latest = h;
        }
      }
      if (!killer && latest) {
        killer = latest;
        assists.splice(assists.indexOf(latest), 1);
      }
      t.damagers.clear();

      const first = !this.firstBlood && !!killer;
      this.kills[1 - t.team]++;
      if (killer) {
        this.firstBlood = true;
        killer.kills++;
        killer.streak++;
        killer.multiKill = this.time - killer.lastKillT < 10 ? killer.multiKill + 1 : 1;
        killer.lastKillT = this.time;
        this.addGold(killer, 200 + (first ? 100 : 0) + Math.min(prevStreak, 5) * 40);
      }
      for (const a of assists) {
        a.assists++;
        this.addGold(a, 80);
      }
      this.shareXp(1 - t.team, t.x, t.y, 120 + 25 * t.level, 1000);
      const ace = this.heroes.every((h) => h.team !== t.team || !h.alive);
      this.emit('kill', { killer, victim: t, assists, first, multi: killer ? killer.multiKill : 0, streak: killer ? killer.streak : 0, ace });
    }

    /* ---------- 英雄 ---------- */

    recalc(h) {
      const d = h.def;
      const L = h.level - 1;
      let hp = 0, atk = 0, armor = 0, speed = 0, as = 0, cdr = 0, ls = 0;
      for (const id of h.items) {
        const it = M.ITEMS[id];
        hp += it.hp || 0;
        atk += it.atk || 0;
        armor += it.armor || 0;
        speed += it.speed || 0;
        as += it.as || 0;
        cdr += it.cdr || 0;
        ls += it.lifesteal || 0;
      }
      h.maxHp = (d.hp * (1 + 0.085 * L) + hp) * h.statMul;
      h.atk = (d.atk * (1 + 0.075 * L) + atk) * h.statMul;
      h.armor = d.armor + 4 * L + armor;
      h.speed = d.speed + speed;
      h.atkCd = d.atkCd / (1 + as + 0.015 * L);
      h.cdr = Math.min(0.4, cdr);
      h.lifesteal = ls;
      h.range = d.range;
    }

    buy(h, id) {
      const it = M.ITEMS[id];
      if (!it || h.items.length >= M.MAX_ITEMS || h.gold < it.cost) return false;
      if (it.unique && h.items.includes(id)) return false;
      h.gold -= it.cost;
      h.items.push(id);
      const old = h.maxHp;
      this.recalc(h);
      if (h.alive) h.hp += h.maxHp - old;
      if (h.isPlayer) this.emit('buy', { id });
      return true;
    }

    respawn(h) {
      const F = M.FOUNTAIN[h.team];
      const ang = (h.slot / 5) * Math.PI * 2;
      h.alive = true;
      h.x = F.x + Math.cos(ang) * 90;
      h.y = F.y + Math.sin(ang) * 90;
      h.hp = h.maxHp;
      h.atkTimer = 0;
      h.aggroT = 0;
      h.input.moveTo = null;
      if (h.ai) h.ai.retreat = false;
      if (h.isPlayer) this.emit('respawn', {});
    }

    startRecall(h) {
      if (!h.alive || h.stunT > 0 || h.dash || h.recallT > 0) return false;
      h.recallT = RECALL_TIME;
      h.input.moveTo = null;
      return true;
    }

    useSpell(h, id, tx, ty) {
      if (!h.alive || h.stunT > 0 || h.dash || this.over) return false;
      if (h.spellCd[id] > 0) return false;
      if (id === 'heal') {
        h.healT = 4;
        h.healRate = h.maxHp * 0.09;
        this.fx.push({ type: 'ring', x: h.x, y: h.y, r0: 20, r1: 90, color: '#7dff9b', t: 0, life: 0.5 });
      } else if (id === 'flash') {
        let dx = tx - h.x;
        let dy = ty - h.y;
        let d = hyp(dx, dy);
        if (d < 1) {
          dx = Math.cos(h.facing);
          dy = Math.sin(h.facing);
          d = 1;
        }
        const dd = Math.min(d, 380);
        const nx = clamp(h.x + (dx / d) * dd, 30, W - 30);
        const ny = clamp(h.y + (dy / d) * dd, 30, W - 30);
        this.fx.push({ type: 'line', x: h.x, y: h.y, x2: nx, y2: ny, color: '#fff3a8', t: 0, life: 0.3 });
        this.fx.push({ type: 'ring', x: h.x, y: h.y, r0: 10, r1: 60, color: '#fff3a8', t: 0, life: 0.3 });
        h.x = nx;
        h.y = ny;
        this.fx.push({ type: 'ring', x: nx, y: ny, r0: 60, r1: 10, color: '#fff3a8', t: 0, life: 0.3 });
        h.recallT = 0;
        h.input.moveTo = null;
      } else return false;
      h.spellCd[id] = M.SPELLS[id].cd;
      if (h.isPlayer) this.emit('cast', { idx: id });
      return true;
    }

    skillReady(h, idx) {
      return h.alive && h.cds[idx] <= 0 && !(idx === 2 && h.level < 4);
    }

    castSkill(h, idx, tx, ty) {
      if (!h.alive || h.stunT > 0 || h.dash || this.over) return false;
      if (!this.skillReady(h, idx)) return false;
      const sk = h.def.skills[idx];
      let dx = tx - h.x;
      let dy = ty - h.y;
      let d0 = hyp(dx, dy);
      if (!(d0 >= 1)) {
        dx = Math.cos(h.facing);
        dy = Math.sin(h.facing);
        d0 = 1;
      } else {
        dx /= d0;
        dy /= d0;
      }
      const dmg = sk.dmg ? sk.dmg[0] + sk.dmg[1] * (h.level - 1) + sk.dmg[2] * h.atk : 0;
      const color = h.def.color;

      switch (sk.type) {
        case 'dash':
          h.dash = { dx, dy, remaining: sk.dist, speed: sk.speed, width: sk.width, dmg, effect: sk.effect, hit: new Set(), color };
          break;
        case 'leap': {
          const dd = Math.min(d0, sk.range);
          h.dash = { dx, dy, remaining: dd, speed: Math.max(dd / sk.dur, 300), leap: true, endAoe: { radius: sk.radius, dmg, effect: sk.effect }, color };
          this.fx.push({ type: 'telegraph', x: h.x + dx * dd, y: h.y + dy * dd, r: sk.radius, color, t: 0, life: sk.dur });
          break;
        }
        case 'targetDash': {
          let best = null;
          let bd = Infinity;
          for (const o of this.heroes) {
            if (!o.alive || o.team === h.team) continue;
            if (hyp(o.x - h.x, o.y - h.y) > sk.range + o.r) continue;
            const da = hyp(o.x - tx, o.y - ty);
            if (da < bd) {
              bd = da;
              best = o;
            }
          }
          if (!best) {
            if (h.isPlayer) this.emit('notarget', {});
            return false;
          }
          h.dash = { dx, dy, target: best, remaining: sk.range + 400, speed: sk.speed, dmg, execute: sk.execute, color };
          break;
        }
        case 'proj': {
          const n = sk.count || 1;
          const base = Math.atan2(dy, dx);
          for (let i = 0; i < n; i++) {
            const a = base + (i - (n - 1) / 2) * (sk.spread || 0);
            this.projectiles.push({
              kind: 'shot', src: h, team: h.team, x: h.x, y: h.y, vx: Math.cos(a) * sk.speed, vy: Math.sin(a) * sk.speed,
              speed: sk.speed, remaining: sk.range, radius: sk.radius, dmg, pierce: !!sk.pierce, heroOnly: !!sk.heroOnly,
              aoe: sk.aoe || 0, effect: sk.effect, hit: new Set(), color, t: 0,
            });
          }
          break;
        }
        case 'aoeSelf':
          this.aoe(h, h.x, h.y, sk.radius, dmg, sk.effect);
          this.fx.push({ type: 'spin', x: h.x, y: h.y, r: sk.radius, color, t: 0, life: 0.35 });
          break;
        case 'aoePoint': {
          const dd = Math.min(d0, sk.range);
          this.zones.push({
            x: h.x + dx * dd, y: h.y + dy * dd, radius: sk.radius, t: 0, delay: sk.delay, next: sk.delay,
            ticks: sk.ticks || 1, interval: sk.interval || 0, dmg, effect: sk.effect, src: h, team: h.team, color,
          });
          break;
        }
        case 'buff':
          h.buffT = sk.dur;
          h.buffAS = sk.atkSpd || 1;
          h.buffSpd = sk.moveSpd || 1;
          this.fx.push({ type: 'ring', x: h.x, y: h.y, r0: 20, r1: 110, color, t: 0, life: 0.4 });
          break;
        default:
          return false;
      }
      if (sk.shield) {
        h.shield = sk.shield[0] + sk.shield[1] * (h.level - 1);
        h.shieldT = 3.5;
      }
      h.cds[idx] = sk.cd * (1 - h.cdr);
      h.recallT = 0;
      h.facing = Math.atan2(dy, dx);
      h.atkAnim = 0.2;
      if (h.isPlayer) this.emit('cast', { idx });
      return true;
    }

    updateHero(h, dt) {
      if (!h.alive) {
        h.respawnT -= dt;
        if (h.respawnT <= 0) this.respawn(h);
        return;
      }
      const x0 = h.x;
      const y0 = h.y;
      h.gold += 3 * dt;
      h.goldEarned += 3 * dt;
      this.addXp(h, 2.2 * dt);

      for (let i = 0; i < 3; i++) if (h.cds[i] > 0) h.cds[i] -= dt;
      if (h.spellCd.heal > 0) h.spellCd.heal -= dt;
      if (h.spellCd.flash > 0) h.spellCd.flash -= dt;
      h.atkTimer -= dt;
      if (h.flash > 0) h.flash -= dt;
      if (h.atkAnim > 0) h.atkAnim -= dt;
      if (h.aggroT > 0) h.aggroT -= dt;
      if (h.buffT > 0) h.buffT -= dt;
      if (h.slowT > 0) h.slowT -= dt;
      if (h.shieldT > 0) {
        h.shieldT -= dt;
        if (h.shieldT <= 0) h.shield = 0;
      }
      if (h.healT > 0) {
        h.healT -= dt;
        this.heal(h, h.healRate * dt);
      }

      const F = M.FOUNTAIN[h.team];
      if (hyp(h.x - F.x, h.y - F.y) < M.FOUNTAIN_R) this.heal(h, h.maxHp * 0.2 * dt);
      else this.heal(h, h.maxHp * 0.004 * dt);
      const E = M.FOUNTAIN[1 - h.team];
      if (hyp(h.x - E.x, h.y - E.y) < M.FOUNTAIN_R) {
        this.damage(null, h, h.maxHp * 0.35 * dt, { true: true, silent: true });
        if (!h.alive) return;
      }

      if (h.ai) {
        h.ai.thinkT -= dt;
        if (h.ai.thinkT <= 0) {
          h.ai.thinkT = h.ai.thinkDt;
          M.AI.think(this, h);
          if (!h.alive) return;
        }
      }

      if (h.stunT > 0) {
        h.stunT -= dt;
        h.dash = null;
        h.recallT = 0;
        h.vx = h.vy = 0;
        return;
      }
      if (h.dash) {
        this.updateDash(h, dt);
        h.vx = (h.x - x0) / dt;
        h.vy = (h.y - y0) / dt;
        return;
      }
      if (h.recallT > 0) {
        h.recallT -= dt;
        if (h.recallT <= 0) {
          this.fx.push({ type: 'ring', x: h.x, y: h.y, r0: 70, r1: 10, color: '#8fd0ff', t: 0, life: 0.4 });
          const ang = (h.slot / 5) * Math.PI * 2;
          h.x = F.x + Math.cos(ang) * 90;
          h.y = F.y + Math.sin(ang) * 90;
          h.recallT = 0;
          h.vx = h.vy = 0;
          if (h.isPlayer) this.emit('recalled', {});
          return;
        }
      }
      if (h.atkLock > 0) h.atkLock -= dt;

      const inp = h.input;
      let mx = inp.mx;
      let my = inp.my;
      if (mx || my) {
        if (h.isPlayer) inp.moveTo = null;
      } else if (inp.moveTo) {
        const dx = inp.moveTo.x - h.x;
        const dy = inp.moveTo.y - h.y;
        if (dx * dx + dy * dy < 100) inp.moveTo = null;
        else {
          mx = dx;
          my = dy;
        }
      }

      if (inp.attack) {
        let t = inp.attackTarget;
        if (!this.canTarget(h, t)) t = this.autoTarget(h);
        if (t) {
          const d = hyp(t.x - h.x, t.y - h.y);
          if (d <= h.range + t.r) {
            if (h.atkTimer <= 0) this.attack(h, t);
          } else if (!(mx || my)) {
            mx = t.x - h.x;
            my = t.y - h.y;
          }
        }
      }

      if ((mx || my) && h.atkLock <= 0) {
        this.move(h, mx, my, dt);
        h.recallT = 0;
      }
      h.vx = (h.x - x0) / dt;
      h.vy = (h.y - y0) / dt;
    }

    move(u, dx, dy, dt) {
      const d = hyp(dx, dy);
      if (d < 0.001) return;
      let sp = u.speed;
      if (u.slowT > 0) sp *= u.slowF;
      if (u.buffT > 0) sp *= u.buffSpd;
      const step = sp * dt;
      u.x = clamp(u.x + (dx / d) * step, 30, W - 30);
      u.y = clamp(u.y + (dy / d) * step, 30, W - 30);
      u.facing = Math.atan2(dy, dx);
    }

    updateDash(h, dt) {
      const D = h.dash;
      if (D.target) {
        const t = D.target;
        if (!t.alive) {
          h.dash = null;
          return;
        }
        const dx = t.x - h.x;
        const dy = t.y - h.y;
        const d = hyp(dx, dy) || 1;
        D.dx = dx / d;
        D.dy = dy / d;
        if (d <= h.r + t.r + D.speed * dt) {
          h.x = clamp(t.x - D.dx * (h.r + t.r), 30, W - 30);
          h.y = clamp(t.y - D.dy * (h.r + t.r), 30, W - 30);
          h.facing = Math.atan2(D.dy, D.dx);
          const missing = 1 - t.hp / t.maxHp;
          this.fx.push({ type: 'slash', x: h.x, y: h.y, a: h.facing, r: 150, color: D.color, t: 0, life: 0.25, wide: true });
          this.fx.push({ type: 'burst', x: t.x, y: t.y, r: 90, color: D.color, t: 0, life: 0.3 });
          this.damage(h, t, D.dmg * (1 + (D.execute || 0) * missing));
          h.dash = null;
          h.atkTimer = 0;
          return;
        }
      }
      let step = D.speed * dt;
      if (step > D.remaining) step = D.remaining;
      h.x = clamp(h.x + D.dx * step, 30, W - 30);
      h.y = clamp(h.y + D.dy * step, 30, W - 30);
      D.remaining -= step;
      h.facing = Math.atan2(D.dy, D.dx);
      this.fx.push({ type: 'trail', x: h.x, y: h.y, r: h.r, color: D.color, t: 0, life: 0.22 });
      if (D.width) {
        const units = this.units;
        for (let i = 0; i < units.length; i++) {
          const u = units[i];
          if (!u.alive || u.team === h.team || isStructure(u) || D.hit.has(u.id)) continue;
          if (hyp(u.x - h.x, u.y - h.y) > D.width + u.r) continue;
          D.hit.add(u.id);
          this.damage(h, u, D.dmg);
          this.applyEffect(u, D.effect);
          this.fx.push({ type: 'burst', x: u.x, y: u.y, r: 50, color: D.color, t: 0, life: 0.2 });
        }
      }
      if (D.remaining <= 0) {
        if (D.endAoe) {
          this.aoe(h, h.x, h.y, D.endAoe.radius, D.endAoe.dmg, D.endAoe.effect);
          this.fx.push({ type: 'burst', x: h.x, y: h.y, r: D.endAoe.radius, color: D.color, t: 0, life: 0.4 });
          this.fx.push({ type: 'ring', x: h.x, y: h.y, r0: 40, r1: D.endAoe.radius, color: D.color, t: 0, life: 0.4 });
          if (h.isPlayer) this.emit('impact', {});
        }
        h.dash = null;
      }
    }

    attack(u, t) {
      u.atkTimer = u.atkCd / (u.buffT > 0 ? u.buffAS : 1);
      u.facing = Math.atan2(t.y - u.y, t.x - u.x);
      let dmg = u.atk;
      const structure = isStructure(u);
      if (structure) {
        if (t.kind === 'hero') {
          dmg *= 1 + 0.4 * u.stacks;
          u.stacks = Math.min(u.stacks + 1, 6);
        }
      } else if (u.kind === 'minion') {
        if (t.kind === 'hero') dmg *= 0.7;
        else if (isStructure(t) && (u.mtype === 'siege' || u.mtype === 'super')) dmg *= 2;
      }
      if (structure || u.range > 200) {
        this.projectiles.push({
          kind: 'homing', src: u, tgt: t, team: u.team, x: u.x, y: u.y, speed: structure ? 1000 : 1150, dmg,
          big: structure, color: u.kind === 'hero' ? u.def.color : M.TEAM_COLOR[u.team], t: 0,
        });
      } else {
        this.damage(u, t, dmg, { basic: true });
        if (u.kind === 'hero') {
          this.fx.push({ type: 'slash', x: u.x, y: u.y, a: u.facing, r: u.range + 14, color: u.def.color, t: 0, life: 0.18 });
        }
      }
      if (u.kind === 'hero') {
        u.atkLock = 0.16;
        u.atkAnim = 0.2;
        u.recallT = 0;
        if (u.isPlayer) this.emit('attack', {});
      }
    }

    /* ---------- 小兵 ---------- */

    spawnWave() {
      this.waveCount++;
      const now = this.time;
      for (let team = 0; team < 2; team++) {
        for (const lane of M.LANE_IDS) {
          const q = (type, delay) => this.spawnQueue.push({ time: now + delay, team, lane, type });
          q('melee', 0);
          q('melee', 0.5);
          q('melee', 1.0);
          q('ranged', 1.7);
          if (this.waveCount % 3 === 0) q('siege', 2.4);
          const et = this.towerMap[1 - team][lane];
          if (!et[0].alive && !et[1].alive) q('super', 3.0);
        }
      }
      this.emit('wave', { n: this.waveCount });
    }

    spawnMinion(s) {
      const lane = M.LANES[s.lane];
      const off = 130 / lane.len;
      const t = s.team === 0 ? off : 1 - off;
      const p = M.lanePos(lane, t);
      const def = MINION[s.type];
      const scale = 1 + (this.time / 60) * 0.07;
      const m = this.unit('minion', s.team, p.x + (this.rng() - 0.5) * 20, p.y + (this.rng() - 0.5) * 20, Object.assign({}, def, {
        maxHp: def.maxHp * scale, atk: def.atk * scale, mtype: s.type, lane: s.lane, lt: t, wx: p.x, wy: p.y,
      }));
      m.facing = s.team === 0 ? -Math.PI / 4 : (Math.PI * 3) / 4;
      return m;
    }

    updateMinion(m, dt) {
      m.atkTimer -= dt;
      if (m.flash > 0) m.flash -= dt;
      if (m.slowT > 0) m.slowT -= dt;
      if (m.stunT > 0) {
        m.stunT -= dt;
        return;
      }
      m.thinkT -= dt;
      if (m.thinkT <= 0) {
        m.thinkT = 0.25 + this.rng() * 0.1;
        const lane = M.LANES[m.lane];
        const proj = M.laneProject(lane, m.x, m.y);
        m.lt = proj.t;
        let t = m.target;
        if (t && (!this.canTarget(m, t) || hyp(t.x - m.x, t.y - m.y) - t.r > 430)) t = m.target = null;
        if (!t) t = m.target = this.findTarget(m, 320);
        if (!t) {
          const dir = m.team === 0 ? 1 : -1;
          const wp = M.lanePos(lane, clamp(proj.t + (dir * 170) / lane.len, 0, 1));
          m.wx = wp.x;
          m.wy = wp.y;
        }
      }
      const t = m.target;
      if (t && t.alive) {
        const d = hyp(t.x - m.x, t.y - m.y);
        if (d <= m.range + t.r + m.r * 0.5) {
          if (m.atkTimer <= 0) this.attack(m, t);
        } else this.move(m, t.x - m.x, t.y - m.y, dt);
      } else {
        const dx = m.wx - m.x;
        const dy = m.wy - m.y;
        if (dx * dx + dy * dy > 16) this.move(m, dx, dy, dt);
      }
    }

    /* ---------- 防御塔 / 水晶 ---------- */

    updateStructure(s, dt) {
      s.atkTimer -= dt;
      if (s.flash > 0) s.flash -= dt;
      let t = s.target;
      if (t && (!t.alive || hyp(t.x - s.x, t.y - s.y) > s.range + t.r)) {
        t = s.target = null;
        s.stacks = 0;
      }
      s.thinkT -= dt;
      if (s.thinkT <= 0) {
        s.thinkT = 0.2;
        // 敌方英雄在塔下攻击我方英雄时，优先攻击该英雄
        if (!t || t.kind !== 'hero') {
          let best = null;
          let bd = Infinity;
          for (const h of this.heroes) {
            if (!h.alive || h.team === s.team || h.aggroT <= 0) continue;
            const d = hyp(h.x - s.x, h.y - s.y);
            if (d <= s.range + h.r && d < bd) {
              bd = d;
              best = h;
            }
          }
          if (best) {
            t = s.target = best;
            s.stacks = 0;
          }
        }
        if (!t) {
          let bm = null, bmd = Infinity, bh = null, bhd = Infinity;
          for (const u of this.units) {
            if (!u.alive || u.team === s.team || u.team === M.NEUTRAL) continue;
            if (u.kind !== 'minion' && u.kind !== 'hero') continue;
            const d = hyp(u.x - s.x, u.y - s.y);
            if (d > s.range + u.r) continue;
            if (u.kind === 'minion') {
              if (d < bmd) {
                bmd = d;
                bm = u;
              }
            } else if (d < bhd) {
              bhd = d;
              bh = u;
            }
          }
          t = s.target = bm || bh;
          s.stacks = 0;
        }
      }
      if (t && s.atkTimer <= 0) this.attack(s, t);
      if (s.kind === 'crystal' && s.hp < s.maxHp && this.time - s.lastHurt > 8) {
        s.hp = Math.min(s.maxHp, s.hp + 30 * dt);
      }
    }

    /* ---------- 野怪 ---------- */

    updateMonster(m, dt) {
      if (!m.alive) {
        m.respawnT -= dt;
        if (m.respawnT <= 0) {
          m.alive = true;
          m.x = m.home.x;
          m.y = m.home.y;
          const scale = 1 + (this.time / 60) * 0.05;
          m.maxHp = MONSTER[m.mtype].maxHp * scale;
          m.atk = MONSTER[m.mtype].atk * scale;
          m.hp = m.maxHp;
          m.target = null;
          m.stunT = 0;
          m.slowT = 0;
        }
        return;
      }
      m.atkTimer -= dt;
      if (m.flash > 0) m.flash -= dt;
      if (m.slowT > 0) m.slowT -= dt;
      if (m.stunT > 0) {
        m.stunT -= dt;
        return;
      }
      let t = m.target;
      if (t && (!t.alive || hyp(t.x - m.home.x, t.y - m.home.y) > 560)) t = m.target = null;
      if (t) {
        const d = hyp(t.x - m.x, t.y - m.y);
        if (d <= m.range + t.r) {
          if (m.atkTimer <= 0) this.attack(m, t);
        } else this.move(m, t.x - m.x, t.y - m.y, dt);
      } else {
        const dx = m.home.x - m.x;
        const dy = m.home.y - m.y;
        if (dx * dx + dy * dy > 25) this.move(m, dx, dy, dt);
        if (m.hp < m.maxHp) m.hp = Math.min(m.maxHp, m.hp + m.maxHp * 0.15 * dt);
      }
    }

    /* ---------- 飞行道具与法术区域 ---------- */

    updateProjectiles(dt) {
      const ps = this.projectiles;
      let n = 0;
      for (let i = 0; i < ps.length; i++) {
        const p = ps[i];
        p.t += dt;
        let keep = true;
        if (p.kind === 'homing') {
          const t = p.tgt;
          if (!t.alive) keep = false;
          else {
            const dx = t.x - p.x;
            const dy = t.y - p.y;
            const d = hyp(dx, dy);
            const step = p.speed * dt;
            if (d <= step + t.r * 0.6) {
              this.damage(p.src, t, p.dmg, { basic: true });
              if (p.big) this.fx.push({ type: 'burst', x: t.x, y: t.y, r: 40, color: p.color, t: 0, life: 0.2 });
              keep = false;
            } else {
              p.x += (dx / d) * step;
              p.y += (dy / d) * step;
              p.a = Math.atan2(dy, dx);
            }
          }
        } else {
          const step = p.speed * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.remaining -= step;
          if (p.remaining <= 0 || p.x < 0 || p.y < 0 || p.x > W || p.y > W) keep = false;
          const units = this.units;
          for (let j = 0; j < units.length && keep; j++) {
            const u = units[j];
            if (!u.alive || u.team === p.team || isStructure(u) || p.hit.has(u.id)) continue;
            if (p.heroOnly && u.kind !== 'hero') continue;
            if (hyp(u.x - p.x, u.y - p.y) > p.radius + u.r) continue;
            p.hit.add(u.id);
            if (p.aoe) {
              this.aoe(p.src, p.x, p.y, p.aoe, p.dmg, p.effect);
              this.fx.push({ type: 'burst', x: p.x, y: p.y, r: p.aoe, color: p.color, t: 0, life: 0.3 });
            } else {
              this.damage(p.src, u, p.dmg);
              this.applyEffect(u, p.effect);
              this.fx.push({ type: 'burst', x: u.x, y: u.y, r: 40, color: p.color, t: 0, life: 0.2 });
            }
            if (!p.pierce) keep = false;
          }
        }
        if (keep) ps[n++] = p;
      }
      ps.length = n;
    }

    updateZones(dt) {
      const zs = this.zones;
      let n = 0;
      for (let i = 0; i < zs.length; i++) {
        const z = zs[i];
        z.t += dt;
        let keep = true;
        if (z.t >= z.next) {
          this.aoe(z.src, z.x, z.y, z.radius, z.dmg, z.effect);
          this.fx.push({ type: 'burst', x: z.x, y: z.y, r: z.radius, color: z.color, t: 0, life: 0.3 });
          z.ticks--;
          z.next += z.interval;
          if (z.ticks <= 0) keep = false;
        }
        if (keep) zs[n++] = z;
      }
      zs.length = n;
    }

    /* ---------- 碰撞分离 ---------- */

    separate() {
      const mob = [];
      const units = this.units;
      for (let i = 0; i < units.length; i++) {
        const u = units[i];
        if (u.alive && !isStructure(u) && !u.dash) mob.push(u);
      }
      const weight = (u) => (u.kind === 'hero' ? 3 : u.kind === 'monster' ? 6 : u.mtype === 'super' ? 2 : 1);
      for (let i = 0; i < mob.length; i++) {
        const a = mob[i];
        for (let j = i + 1; j < mob.length; j++) {
          const b = mob[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const min = a.r + b.r;
          if (dx > min || dx < -min || dy > min || dy < -min) continue;
          const d2 = dx * dx + dy * dy;
          if (d2 >= min * min) continue;
          const d = Math.sqrt(d2);
          let nx, ny;
          if (d < 0.01) {
            const ang = (a.id * 2.4) % 6.28;
            nx = Math.cos(ang);
            ny = Math.sin(ang);
          } else {
            nx = dx / d;
            ny = dy / d;
          }
          const push = (min - d) * 0.6;
          const wa = weight(a);
          const wb = weight(b);
          const fa = wb / (wa + wb);
          a.x -= nx * push * fa;
          a.y -= ny * push * fa;
          b.x += nx * push * (1 - fa);
          b.y += ny * push * (1 - fa);
        }
      }
      for (const s of this.structures) {
        if (!s.alive) continue;
        for (let i = 0; i < mob.length; i++) {
          const u = mob[i];
          const dx = u.x - s.x;
          const dy = u.y - s.y;
          const min = u.r + s.r;
          if (dx > min || dx < -min || dy > min || dy < -min) continue;
          const d = hyp(dx, dy);
          if (d >= min) continue;
          if (d < 0.01) {
            u.x += min;
            continue;
          }
          u.x = s.x + (dx / d) * min;
          u.y = s.y + (dy / d) * min;
        }
      }
      // 被挤压的单位（尤其是站着不动的）也不能离开地图
      for (let i = 0; i < mob.length; i++) {
        const u = mob[i];
        u.x = clamp(u.x, 30, W - 30);
        u.y = clamp(u.y, 30, W - 30);
      }
    }
  }

  M.Game = Game;
  M.RECALL_TIME = RECALL_TIME;
})(typeof window !== 'undefined' ? window : globalThis);
