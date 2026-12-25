/* ===== tower-data.js：词塔试炼 静态配置，挂载到 window.TowerData =====
   内容：怪物模板、第 1 期 8 个遗物、局外存储键名。
   约定：不使用 ES6 import/export，全部挂 window.TowerData。 */
(function () {
  window.TowerData = window.TowerData || {};

  /* ===== 怪物模板 =====
     type: normal 声形同显 | fog 盲听(遮挡拼写) | nemesis 宿敌复仇 | boss 守关
     hp: 基础血量（引擎会按层数缩放）
     blindCritMult: 迷雾未驱散盲听答对的暴击倍率
     rounds: boss 专属，回合序列（normal/fog 交替） */
  var MONSTERS = {
    normal: {
      type: 'normal',
      name: '声形怪',
      icon: '👾',
      desc: '同时显示英文拼写与发音，听音选义。',
      hp: 3,
      blind: false,
      blindCritMult: 1
    },
    fog: {
      type: 'fog',
      name: '迷雾怪',
      icon: '🌫️',
      desc: '只播发音、遮挡拼写；盲听答对触发暴击，可花费动作驱散迷雾。',
      hp: 4,
      blind: true,
      blindCritMult: 1.8,
      canDisperse: true /* 驱散后显露拼写、失去暴击 */
    },
    nemesis: {
      type: 'nemesis',
      name: '宿敌怪',
      icon: '😾',
      desc: '之前答错逃跑的单词杀回马枪，答错会再次逃回宿敌池。',
      hp: 3,
      blind: false,
      blindCritMult: 1,
      nemesis: true /* 伤害 +1，答错不再入池（已在池中） */
    },
    boss: {
      type: 'boss',
      name: '巴别蛇 · 第10层守关',
      icon: '🐍',
      desc: '多血量 Boss，普通回合与盲听回合交替。',
      hp: 12,
      blind: false,
      blindCritMult: 1,
      rounds: ['normal', 'fog', 'normal', 'fog', 'normal', 'fog'] /* 循环使用 */
    }
  };

  /* ===== 第 1 期遗物（8 个，后续可扩展至 24）=====
     effectType 枚举：
       blindCrit   盲听暴击流：提升迷雾盲听暴击倍率
       comboHeal   连击回血：每 N 连击回 X 血
       comboDmg    连击增伤：连击每层 +X 伤害
       shield      护盾：战斗开始获得 X 护盾
       shieldOnKill 击杀护盾：每击杀一层获得 X 护盾
       eliminate   排除错项：每场战斗可排除 X 个错误选项
       goldOnHit   金币：答对额外获得金币
       healOnFloor 过关回血：每过一层回 X 血 */
  var RELICS = [
    { id: 'r_eagle_eye',  name: '鹰眼符',     icon: '🦅', desc: '盲听暴击倍率 +0.4（1.8 → 2.2）。', effectType: 'blindCrit',    value: 0.4 },
    { id: 'r_mist_bane',  name: '破雾铃',     icon: '🔔', desc: '驱散迷雾不再损失暴击（保留半额暴击 0.9x）。', effectType: 'blindCrit', value: -0.9 },
    { id: 'r_rhythm_heart', name: '节奏之心', icon: '💗', desc: '每 3 连击回复 1 点 HP。',            effectType: 'comboHeal',   value: 1 },
    { id: 'r_flame_chain', name: '连焰刃',    icon: '🔥', desc: '连击每层使伤害 +1。',                effectType: 'comboDmg',    value: 1 },
    { id: 'r_ward_stone', name: '守心石',     icon: '🪨', desc: '每场战斗开始获得 2 点护盾。',        effectType: 'shield',      value: 2 },
    { id: 'r_kill_ward',  name: '猎者徽记',   icon: '🏹', desc: '每击杀一层怪物获得 1 点护盾。',      effectType: 'shieldOnKill', value: 1 },
    { id: 'r_scissor',    name: '断想剪',     icon: '✂️', desc: '每场战斗可排除 1 个错误释义。',      effectType: 'eliminate',    value: 1 },
    { id: 'r_gold_tongue', name: '金币舌',    icon: '🪙', desc: '每答对一词额外获得 2 金币。',        effectType: 'goldOnHit',    value: 2 }
  ];

  /* ===== 局外存储键名 ===== */
  var STORAGE_KEYS = {
    stats: 'tower.stats.v1',       /* 局外统计：{ runs, wins, bestFloor, totalKills, totalGold } */
    bestFloor: 'tower.bestFloor.v1', /* 历史最高层数（数字） */
    savedRun: 'tower.run.v1'       /* 局内断点续玩快照 */
  };

  /* ===== 战斗数值 ===== */
  var BALANCE = {
    baseDamage: 1,          /* 基础伤害 */
    comboBonusPer: 0.5,     /* 每连击加成伤害 */
    nemesisBonus: 1,        /* 宿敌怪额外受伤 */
    startHp: 10,
    startGold: 0,
    nemesisReturnMin: 2,    /* 宿敌回归最小层距 */
    nemesisReturnMax: 3,    /* 宿敌回归最大层距 */
    relicFloors: [3, 6, 9], /* 三选一遗物奖励层 */
    maxFloor: 10
  };

  window.TowerData.MONSTERS = MONSTERS;
  window.TowerData.RELICS = RELICS;
  window.TowerData.STORAGE_KEYS = STORAGE_KEYS;
  window.TowerData.BALANCE = BALANCE;
})();