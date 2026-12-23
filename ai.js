/* 荣耀峡谷 — 电脑英雄 AI */
(function (root) {
  'use strict';
  const M = root.MOBA;
  const hyp = Math.hypot;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const dist = (a, b) => hyp(a.x - b.x, a.y - b.y);
  const power = (o) => o.hp + o.atk * 5 + o.level * 60;

  const AI = {
    init(g, h, lane, level) {
      h.ai = {
        lane, level, retreat: false,
        thinkT: g.rng() * 0.3,
        thinkDt: [0.32, 0.22, 0.15][level],
        skillRate: [0.3, 0.55, 0.85][level],
        retreatAt: [0.2, 0.28, 0.32][level],
        ox: (g.rng() - 0.5) * 90,
        oy: (g.rng() - 0.5) * 90,
      };
    },

    buy(g, h) {
      const id = h.def.build[h.items.length];
      if (id && h.gold >= M.ITEMS[id].cost) g.buy(h, id);
    },

    // 敌方建筑身边是否有我方小兵在承受伤害
    towerTanked(g, s, h) {
      if (s.target === h) return false;
      for (const u of g.units) {
        if (u.kind === 'minion' && u.alive && u.team === h.team && hyp(u.x - s.x, u.y - s.y) < s.range + 20) return true;
      }
      return false;
    },

    // 站在 (x, y) 是否会被敌方建筑攻击
    pointThreat(g, h, x, y, margin) {
      for (const s of g.structures) {
        if (!s.alive || s.team === h.team) continue;
        if (hyp(x - s.x, y - s.y) > s.range + h.r + margin) continue;
        if (!this.towerTanked(g, s, h)) return s;
      }
      return null;
    },

    // 攻击目标是否需要越塔
    needsDive(g, h, t, drawsAggro) {
      const dx = h.x - t.x;
      const dy = h.y - t.y;
      const d = hyp(dx, dy) || 1;
      const stand = Math.min(d, h.range + t.r - 10);
      const px = t.x + (dx / d) * stand;
      const py = t.y + (dy / d) * stand;
      for (const s of g.structures) {
        if (!s.alive || s.team === h.team) continue;
        if (hyp(px - s.x, py - s.y) > s.range + h.r + 40) continue;
        if (drawsAggro || !this.towerTanked(g, s, h)) return true;
      }
      return false;
    },

    useSkills(g, h, t, d) {
      const ai = h.ai;
      for (let i = 2; i >= 0; i--) {
        if (!g.skillReady(h, i)) continue;
        const sk = h.def.skills[i];
        let ok = false;
        let tx = t.x;
        let ty = t.y;
        switch (sk.type) {
          case 'dash':
            ok = d <= sk.dist + 70 && d > 90;
            break;
          case 'leap':
            ok = d <= sk.range + sk.radius * 0.5;
            break;
          case 'targetDash':
            ok = d <= sk.range && t.hp / t.maxHp < 0.65;
            break;
          case 'proj': {
            ok = d <= sk.range * 0.85;
            const lead = d / sk.speed;
            tx += t.vx * lead * 0.8;
            ty += t.vy * lead * 0.8;
            break;
          }
          case 'aoePoint':
            ok = d <= sk.range + sk.radius * 0.4;
            tx += t.vx * sk.delay * 0.8;
            ty += t.vy * sk.delay * 0.8;
            break;
          case 'aoeSelf':
            ok = d <= sk.radius + t.r - 25;
            break;
          case 'buff':
            ok = d <= h.range + 160;
            break;
        }
        if (ok && g.rng() < ai.skillRate) {
          if (g.castSkill(h, i, tx, ty)) return true;
        }
      }
      return false;
    },

    farmSkills(g, h, mt) {
      if (g.rng() > 0.22) return;
      let n = 0;
      for (const u of g.units) {
        if (u.kind === 'minion' && u.alive && u.team !== h.team && hyp(u.x - mt.x, u.y - mt.y) < 260) n++;
      }
      if (n < 3) return;
      const d = dist(h, mt);
      for (let i = 0; i < 2; i++) {
        if (!g.skillReady(h, i)) continue;
        const sk = h.def.skills[i];
        const ok =
          (sk.type === 'aoeSelf' && d <= sk.radius) ||
          (sk.type === 'aoePoint' && d <= sk.range) ||
          (sk.type === 'proj' && d <= sk.range * 0.8) ||
          (sk.type === 'buff' && d <= h.range + 100);
        if (ok && g.castSkill(h, i, mt.x, mt.y)) return;
      }
    },

    gotoFront(g, h) {
      const ai = h.ai;
      const team = h.team;
      const lane = M.LANES[ai.lane];
      const me = M.laneProject(lane, h.x, h.y);
      const myP = team === 0 ? me.t : 1 - me.t;
      const back = (h.range > 200 ? 240 : 70) / lane.len;
      const want = clamp(g.front[team][ai.lane] - back, myP - 0.1, myP + 0.1);
      const pt = M.lanePos(lane, team === 0 ? want : 1 - want);
      const tx = pt.x + ai.ox;
      const ty = pt.y + ai.oy;
      if (hyp(tx - h.x, ty - h.y) < 60) return;
      if (this.pointThreat(g, h, tx, ty, 80) && !this.pointThreat(g, h, h.x, h.y, 80)) {
        // 前方是无兵线掩护的敌塔：原地等兵线
        const s = this.pointThreat(g, h, tx, ty, 80);
        if (hyp(h.x - s.x, h.y - s.y) < s.range + h.r + 260) return;
      }
      h.input.moveTo = { x: tx, y: ty };
    },

    think(g, h) {
      const ai = h.ai;
      const inp = h.input;
      const team = h.team;
      inp.mx = inp.my = 0;
      inp.attack = false;
      inp.attackTarget = null;
      inp.moveTo = null;
      if (h.dash || h.stunT > 0) return;
      this.buy(g, h);

      const hpR = h.hp / h.maxHp;
      const F = M.FOUNTAIN[team];
      const E = M.FOUNTAIN[1 - team];
      const dF = hyp(h.x - F.x, h.y - F.y);
      const quiet = g.time - h.lastHurt > 2.5;

      const foes = [];
      let nfd = Infinity;
      let myPow = power(h);
      let foePow = 0;
      for (const o of g.heroes) {
        if (!o.alive || o === h) continue;
        const d = dist(h, o);
        if (o.team === team) {
          if (d < 800) myPow += power(o);
        } else {
          if (d < 950) {
            foes.push(o);
            foePow += power(o);
          }
          if (d < nfd) nfd = d;
        }
      }
      for (const s of g.structures) {
        if (s.alive && s.team === team && dist(h, s) < 560) {
          myPow *= 1.5;
          break;
        }
      }

      if (hpR < 0.6 && h.healT <= 0 && h.spellCd.heal <= 0 && g.time - h.lastHurt > 1.2 && dF > M.FOUNTAIN_R) {
        g.useSpell(h, 'heal');
      }

      if (ai.retreat) {
        if (hpR > 0.9) ai.retreat = false;
      } else if (hpR < ai.retreatAt) ai.retreat = true;

      if (ai.retreat) {
        if (dF < M.FOUNTAIN_R - 80) return;
        if (nfd > 800 && quiet) {
          if (h.recallT <= 0) g.startRecall(h);
          return;
        }
        if (nfd < 420) {
          if (hpR < 0.2 && h.spellCd.flash <= 0) g.useSpell(h, 'flash', F.x, F.y);
          else {
            for (let i = 0; i < 3; i++) {
              const sk = h.def.skills[i];
              if ((sk.type === 'dash' || sk.type === 'leap') && g.skillReady(h, i)) {
                g.castSkill(h, i, F.x, F.y);
                break;
              }
            }
          }
        }
        inp.moveTo = { x: F.x, y: F.y };
        return;
      }

      // 水晶被攻击：回防
      const cry = g.crystals[team];
      let hold = false;
      if (g.time - cry.lastHurt < 6) {
        const dc = dist(h, cry);
        if (dc > 900) {
          if (dc > 2000 && nfd > 800 && quiet) {
            if (h.recallT <= 0) g.startRecall(h);
            return;
          }
          inp.moveTo = { x: cry.x, y: cry.y };
          return;
        }
        hold = true;
      }

      // 选择英雄目标
      let target = null;
      let bs = -Infinity;
      const engageR = Math.max(h.range + 260, 540);
      for (const o of foes) {
        const d = dist(h, o);
        if (d > engageR) continue;
        if (hyp(o.x - E.x, o.y - E.y) < M.FOUNTAIN_R + 150) continue;
        const oR = o.hp / o.maxHp;
        if (this.needsDive(g, h, o, true) && !(oR < 0.25 && hpR > 0.55)) continue;
        const s = -d - oR * 500;
        if (s > bs) {
          bs = s;
          target = o;
        }
      }
      const outmatched = foePow > myPow * 1.25;
      if (target && outmatched && target.hp / target.maxHp > 0.2) target = null;
      const finishing = target && target.hp / target.maxHp < 0.25 && hpR > 0.55;

      // 没有兵线掩护时离开敌方防御塔范围
      const threat = this.pointThreat(g, h, h.x, h.y, 50);
      if (threat && !finishing) {
        const dx = h.x - threat.x;
        const dy = h.y - threat.y;
        const d = hyp(dx, dy) || 1;
        inp.moveTo = { x: h.x + (dx / d) * 280, y: h.y + (dy / d) * 280 };
        return;
      }

      if (target) {
        const d = dist(h, target);
        inp.attack = true;
        inp.attackTarget = target;
        this.useSkills(g, h, target, d);
        if (h.range > 200 && target.range < 200 && d < h.range * 0.5 && h.atkTimer > 0.2) {
          inp.mx = h.x - target.x;
          inp.my = h.y - target.y;
        }
        return;
      }

      if (outmatched && nfd < 650 && !hold) {
        // 敌众我寡：沿兵线后撤
        const lane = M.LANES[ai.lane];
        const me = M.laneProject(lane, h.x, h.y);
        const myP = clamp((team === 0 ? me.t : 1 - me.t) - 0.08, 0, 1);
        const pt = M.lanePos(lane, team === 0 ? myP : 1 - myP);
        inp.moveTo = { x: pt.x, y: pt.y };
        return;
      }

      // 清理小兵
      let mt = null;
      let ms = Infinity;
      for (const u of g.units) {
        if (u.kind !== 'minion' || !u.alive || u.team === team) continue;
        const d = dist(h, u);
        if (d > 620) continue;
        if (this.needsDive(g, h, u, false)) continue;
        const s = d + (u.hp / u.maxHp) * 150;
        if (s < ms) {
          ms = s;
          mt = u;
        }
      }
      if (mt) {
        inp.attack = true;
        inp.attackTarget = mt;
        this.farmSkills(g, h, mt);
        return;
      }

      // 推塔
      let st = null;
      let sd = 800;
      for (const s of g.structures) {
        if (!s.alive || s.team === team || !g.vulnerable(s)) continue;
        const d = dist(h, s);
        if (d < sd && this.towerTanked(g, s, h)) {
          sd = d;
          st = s;
        }
      }
      if (st) {
        inp.attack = true;
        inp.attackTarget = st;
        const sk = h.def.skills[0];
        if (sk.type === 'buff' && g.skillReady(h, 0) && sd < h.range + 120) g.castSkill(h, 0, st.x, st.y);
        return;
      }

      if (hold) {
        if (dist(h, cry) > 320) inp.moveTo = { x: cry.x + ai.ox, y: cry.y + ai.oy };
        return;
      }
      this.gotoFront(g, h);
    },
  };

  M.AI = AI;
})(typeof window !== 'undefined' ? window : globalThis);
