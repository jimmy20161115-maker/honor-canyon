/* 荣耀峡谷 — 静态数据：地图、英雄、装备 */
(function (root) {
  'use strict';
  const M = (root.MOBA = root.MOBA || {});

  M.WORLD = 4000;
  M.BLUE = 0;
  M.RED = 1;
  M.NEUTRAL = 2;
  M.TEAM_NAME = ['蓝方', '红方'];
  M.TEAM_COLOR = ['#4aa8ff', '#ff5b5b', '#c9a227'];
  M.FOUNTAIN = [{ x: 330, y: 3670 }, { x: 3670, y: 330 }];
  M.FOUNTAIN_R = 400;
  M.CRYSTAL = [{ x: 680, y: 3320 }, { x: 3320, y: 680 }];
  M.MAX_LEVEL = 15;
  M.MAX_ITEMS = 6;

  function makeLane(id, name, pts) {
    const segs = [];
    let total = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[i + 1];
      const len = Math.hypot(x2 - x1, y2 - y1);
      segs.push({ x1, y1, x2, y2, len, start: total });
      total += len;
    }
    return { id, name, pts, segs, len: total };
  }

  // 所有兵线都以蓝方水晶为 t=0、红方水晶为 t=1
  M.LANES = {
    top: makeLane('top', '上路', [[680, 3320], [440, 2960], [440, 700], [700, 440], [2960, 440], [3320, 680]]),
    mid: makeLane('mid', '中路', [[680, 3320], [3320, 680]]),
    bot: makeLane('bot', '下路', [[680, 3320], [1040, 3560], [3300, 3560], [3560, 3300], [3560, 1040], [3320, 680]]),
  };
  M.LANE_IDS = ['top', 'mid', 'bot'];
  // 蓝方防御塔在兵线上的位置 [高地塔, 外塔]；红方取 1 - t
  M.TOWER_T = { top: [0.2, 0.38], mid: [0.17, 0.33], bot: [0.2, 0.38] };

  M.lanePos = function (lane, t) {
    const d = Math.max(0, Math.min(1, t)) * lane.len;
    const segs = lane.segs;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (d <= s.start + s.len || i === segs.length - 1) {
        const u = s.len > 0 ? (d - s.start) / s.len : 0;
        return { x: s.x1 + (s.x2 - s.x1) * u, y: s.y1 + (s.y2 - s.y1) * u };
      }
    }
    return { x: segs[0].x1, y: segs[0].y1 };
  };

  // 把一个点投影到兵线上：返回 { t: 兵线进度, d: 到兵线的距离 }
  M.laneProject = function (lane, x, y) {
    let bestD = Infinity;
    let bestT = 0;
    for (const s of lane.segs) {
      const vx = s.x2 - s.x1;
      const vy = s.y2 - s.y1;
      let u = ((x - s.x1) * vx + (y - s.y1) * vy) / (s.len * s.len);
      u = u < 0 ? 0 : u > 1 ? 1 : u;
      const d = Math.hypot(x - (s.x1 + vx * u), y - (s.y1 + vy * u));
      if (d < bestD) {
        bestD = d;
        bestT = (s.start + u * s.len) / lane.len;
      }
    }
    return { t: bestT, d: bestD };
  };

  M.CAMPS = [
    { x: 1100, y: 2000, type: 'camp' },
    { x: 2000, y: 2900, type: 'camp' },
    { x: 2900, y: 2000, type: 'camp' },
    { x: 2000, y: 1100, type: 'camp' },
    { x: 1300, y: 1300, type: 'boss' },
    { x: 2700, y: 2700, type: 'boss' },
  ];

  /*
   * 技能伤害 dmg: [基础, 每级成长, 攻击力加成]
   * 技能类型:
   *   dash       向指定方向突进，对路径上的敌人造成伤害
   *   leap       跃向目标点，落地造成范围伤害
   *   targetDash 锁定一名敌方英雄突进斩杀
   *   proj       发射飞行道具
   *   aoeSelf    以自身为中心的范围伤害
   *   aoePoint   在目标点延迟生效的范围伤害（可多段）
   *   buff       强化自身
   */
  M.HEROES = {
    warrior: {
      id: 'warrior', name: '岳擎', title: '破阵之刃', role: '战士', glyph: '战', color: '#e8763a',
      lane: 'top', difficulty: '简单',
      hp: 3200, atk: 160, armor: 75, range: 125, atkCd: 0.9, speed: 305,
      intro: '攻守兼备的近战英雄，冲入敌阵后依靠护盾与控制站稳脚跟。',
      skills: [
        { name: '破阵冲锋', type: 'dash', cd: 7, range: 340, dist: 340, speed: 1150, width: 50, dmg: [220, 30, 0.6], effect: { slow: 0.6, dur: 1.5 }, desc: '向前冲锋，对路径上的敌人造成伤害并减速。' },
        { name: '回旋斩', type: 'aoeSelf', cd: 8, range: 210, radius: 210, dmg: [200, 28, 0.7], shield: [260, 40], desc: '挥舞巨刃伤害周围敌人，并获得一层护盾。' },
        { name: '天崩地裂', type: 'leap', cd: 36, range: 480, dur: 0.42, radius: 240, dmg: [420, 60, 1.0], effect: { stun: 1.0 }, desc: '跃向目标区域，落地造成大量伤害并眩晕敌人。' },
      ],
      build: ['boots', 'sword', 'armor', 'blade', 'heart', 'vamp'],
    },
    mage: {
      id: 'mage', name: '洛璃', title: '星辰咏者', role: '法师', glyph: '法', color: '#b06cff',
      lane: 'mid', difficulty: '中等',
      hp: 2400, atk: 130, armor: 45, range: 450, atkCd: 1.05, speed: 290,
      intro: '远程爆发型英雄，用范围技能清线、控制并轰炸敌人。',
      skills: [
        { name: '星火弹', type: 'proj', cd: 5, range: 720, speed: 950, radius: 26, aoe: 110, dmg: [300, 38, 1.2], desc: '发射一枚星火，命中后爆炸造成范围伤害。' },
        { name: '寒冰禁域', type: 'aoePoint', cd: 10, range: 600, radius: 180, delay: 0.55, dmg: [240, 30, 0.9], effect: { stun: 1.0 }, desc: '在目标区域召唤寒冰，短暂延迟后冻结范围内敌人。' },
        { name: '流星陨落', type: 'aoePoint', cd: 38, range: 650, radius: 260, delay: 0.5, ticks: 5, interval: 0.5, dmg: [150, 22, 0.55], effect: { slow: 0.65, dur: 0.8 }, desc: '召唤流星雨持续轰炸一片区域，造成多段伤害。' },
      ],
      build: ['boots', 'tome', 'blade', 'heart', 'blade', 'tome'],
    },
    marksman: {
      id: 'marksman', name: '羿风', title: '逐日神射', role: '射手', glyph: '射', color: '#f2c94c',
      lane: 'bot', difficulty: '中等',
      hp: 2350, atk: 175, armor: 45, range: 480, atkCd: 0.8, speed: 295,
      intro: '后期核心输出，射程远、攻速快，但身板脆弱需要走位。',
      skills: [
        { name: '疾风连射', type: 'buff', cd: 9, range: 480, dur: 4.5, atkSpd: 1.7, moveSpd: 1.2, desc: '短时间内大幅提升攻击速度与移动速度。' },
        { name: '落羽箭阵', type: 'aoePoint', cd: 9, range: 620, radius: 190, delay: 0.35, dmg: [230, 30, 0.8], effect: { slow: 0.55, dur: 2 }, desc: '向目标区域射出箭雨，造成伤害并减速。' },
        { name: '贯日长虹', type: 'proj', cd: 40, range: 2200, speed: 1500, radius: 45, aoe: 150, heroOnly: true, dmg: [450, 65, 1.3], effect: { stun: 1.5 }, desc: '射出一支超远距离的巨箭，命中的第一个英雄将被眩晕。' },
      ],
      build: ['boots', 'glove', 'blade', 'vamp', 'blade', 'glove'],
    },
    assassin: {
      id: 'assassin', name: '夜阑', title: '无影之刃', role: '刺客', glyph: '刺', color: '#3ed6b5',
      lane: 'mid', difficulty: '困难',
      hp: 2700, atk: 180, armor: 55, range: 125, atkCd: 0.8, speed: 325,
      intro: '高机动的收割者，擅长切入后排并终结残血目标。',
      skills: [
        { name: '影袭', type: 'dash', cd: 6, range: 360, dist: 360, speed: 1400, width: 55, dmg: [230, 32, 0.8], desc: '瞬间突进一段距离，对穿过的敌人造成伤害。' },
        { name: '追魂镖', type: 'proj', cd: 7, range: 560, speed: 1100, radius: 20, count: 3, spread: 0.2, dmg: [170, 24, 0.6], effect: { slow: 0.6, dur: 1.5 }, desc: '扇形掷出三枚飞镖，造成伤害并减速。' },
        { name: '瞬狱杀', type: 'targetDash', cd: 30, range: 560, speed: 1800, dmg: [380, 60, 1.2], execute: 0.7, desc: '锁定附近一名敌方英雄瞬身斩击，目标生命越低伤害越高。' },
      ],
      build: ['boots', 'sword', 'blade', 'vamp', 'blade', 'tome'],
    },
    tank: {
      id: 'tank', name: '磐岳', title: '不动壁垒', role: '坦克', glyph: '坦', color: '#7fa7c9',
      lane: 'bot', difficulty: '简单',
      hp: 4000, atk: 130, armor: 110, range: 125, atkCd: 1.0, speed: 295,
      intro: '团队的铁壁，生命与护甲极高，用控制技能保护队友、开启团战。',
      skills: [
        { name: '盾击', type: 'dash', cd: 8, range: 280, dist: 280, speed: 1000, width: 55, dmg: [160, 22, 0.5], effect: { stun: 0.8 }, desc: '举盾冲撞，眩晕路径上的敌人。' },
        { name: '磐石壁垒', type: 'aoeSelf', cd: 10, range: 230, radius: 230, dmg: [150, 20, 0.5], shield: [420, 60], effect: { slow: 0.6, dur: 1.5 }, desc: '震击地面减速周围敌人，并获得厚重护盾。' },
        { name: '山崩', type: 'proj', cd: 38, range: 720, speed: 1000, radius: 95, pierce: true, dmg: [350, 50, 0.8], effect: { stun: 1.2 }, desc: '向前释放一道冲击波，眩晕沿途所有敌人。' },
      ],
      build: ['boots', 'armor', 'heart', 'armor', 'heart', 'tome'],
    },
  };
  M.HERO_IDS = ['warrior', 'mage', 'marksman', 'assassin', 'tank'];

  M.ITEMS = {
    sword: { id: 'sword', name: '铁剑', icon: '剑', cost: 300, atk: 35, desc: '+35 攻击' },
    blade: { id: 'blade', name: '破军', icon: '军', cost: 900, atk: 110, desc: '+110 攻击' },
    vamp: { id: 'vamp', name: '饮血镰', icon: '血', cost: 750, atk: 55, lifesteal: 0.18, desc: '+55 攻击　+18% 普攻吸血' },
    glove: { id: 'glove', name: '疾风手套', icon: '速', cost: 600, as: 0.3, desc: '+30% 攻击速度' },
    boots: { id: 'boots', name: '疾行之靴', icon: '靴', cost: 350, speed: 45, unique: true, desc: '+45 移动速度（唯一）' },
    armor: { id: 'armor', name: '守护铠甲', icon: '甲', cost: 650, armor: 70, hp: 350, desc: '+70 护甲　+350 生命' },
    heart: { id: 'heart', name: '巨人之心', icon: '心', cost: 800, hp: 1100, desc: '+1100 生命' },
    tome: { id: 'tome', name: '贤者之书', icon: '书', cost: 700, cdr: 0.2, hp: 300, desc: '+20% 冷却缩减　+300 生命' },
  };
  M.ITEM_IDS = ['sword', 'blade', 'vamp', 'glove', 'boots', 'armor', 'heart', 'tome'];

  M.SPELLS = {
    heal: { name: '恢复', cd: 50, desc: '4 秒内恢复 36% 最大生命，受到伤害会打断。' },
    flash: { name: '闪现', cd: 75, desc: '向指定方向瞬移一段距离。' },
  };
})(typeof window !== 'undefined' ? window : globalThis);
