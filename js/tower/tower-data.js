/* ===== tower-data.js：词塔试炼 v2.0 静态配置，挂载到 window.TowerData =====
   内容：资源路径、怪物模板、章节配置（3层15关）、押注档位、遗物（12件）、战斗数值、局外存储键名。
   约定：不使用 ES6 import/export，全部挂 window.TowerData。 */
(function () {
  window.TowerData = window.TowerData || {};

  /* ===== 资源路径表 ===== */
  var ASSETS = {
    bg: {
      lobby: 'assets/tower/lobby_bg.webp',
      camp: 'assets/tower/camp_bg.webp',
      ch1: 'assets/tower/ch1_bg.webp',
      ch2: 'assets/tower/ch2_bg.webp',
      ch3: 'assets/tower/ch3_bg.webp'
    },
    npc: {
      chest: 'assets/tower/chest.webp',
      merchant: 'assets/tower/merchant.webp'
    },
    icons: {
      coin: 'assets/tower/icons/icon_coin.webp',
      potion: 'assets/tower/icons/icon_potion.webp',
      shield: 'assets/tower/icons/icon_shield.webp',
      crown: 'assets/tower/icons/relic_crown.webp'
    },
    vfx: {
      slash: 'assets/tower/vfx/vfx_slash.webp',
      parry: 'assets/tower/vfx/vfx_parry.webp',
      thunder: 'assets/tower/vfx/vfx_thunder.webp',
      claw: 'assets/tower/vfx/vfx_claw.webp'
    },
    audio: {
      sfx: {
        parry: 'assets/tower/audio/parry.mp3',
        slash: 'assets/tower/audio/slash.mp3',
        type: 'assets/tower/audio/type.mp3',
        stun: 'assets/tower/audio/stun.mp3',
        hurt: 'assets/tower/audio/hurt.mp3',
        heal: 'assets/tower/audio/heal.mp3',
        coin: 'assets/tower/audio/coin.mp3',
        victory: 'assets/tower/audio/victory.mp3',
        defeat: 'assets/tower/audio/defeat.mp3'
      },
      bgm: {
        battle: 'assets/tower/audio/bgm_battle.mp3',
        boss: 'assets/tower/audio/bgm_boss.mp3'
      }
    }
  };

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

  /* ===== 章节配置（3 章 18 怪 + 3 背景） =====
     wordLenRange: 词长范围 [min, max]
     attackIntervalMs: 基础攻速区间（毫秒）
     flashMs: 闪记基础时长（毫秒）
     图片路径统一以 assets/tower/ 开头，由 sw.js 的 TOWER_ASSETS_CACHE 按需缓存。 */
  var CHAPTERS = [
    {
      id: 1,
      name: '迷雾荒野',
      range: [1, 10],
      bg: 'assets/tower/ch1_bg.webp',
      wordLenRange: [4, 6],
      attackIntervalMs: 7500,
      flashMs: 2400,
      normal: [
        { name: '幽冥符文渡鸦', img: 'assets/tower/ch1_n1.webp' },
        { name: '幽冥荆棘树灵', img: 'assets/tower/ch1_n2.webp' },
        { name: '紫焰魔音邪典卷轴', img: 'assets/tower/ch1_n3.webp' }
      ],
      fog: { name: '紫雾锁链幽魂法师', img: 'assets/tower/ch1_fog.webp' },
      nemesis: { name: '血影深渊铠骑士', img: 'assets/tower/ch1_nemesis.webp' },
      boss: { name: '紫焰藏书堡垒魔像', img: 'assets/tower/ch1_boss.webp' }
    },
    {
      id: 2,
      name: '回音书库',
      range: [11, 20],
      bg: 'assets/tower/ch2_bg.webp',
      wordLenRange: [6, 9],
      attackIntervalMs: 6500,
      flashMs: 2100,
      normal: [
        { name: '浮空魔典', img: 'assets/tower/ch2_n1.webp' },
        { name: '幽魂骷髅', img: 'assets/tower/ch2_n2.webp' },
        { name: '书库守墓人', img: 'assets/tower/ch2_n3.webp' }
      ],
      fog: { name: '回音无面伶人', img: 'assets/tower/ch2_fog.webp' },
      nemesis: { name: '死亡骑士', img: 'assets/tower/ch2_nemesis.webp' },
      boss: { name: '残破石像鬼', img: 'assets/tower/ch2_boss.webp' }
    },
    {
      id: 3,
      name: '终焉尖塔',
      range: [21, 9999],
      bg: 'assets/tower/ch3_bg.webp',
      wordLenRange: [7, 15],
      attackIntervalMs: 5600,
      flashMs: 1850,
      normal: [
        { name: '虚空魔眼', img: 'assets/tower/ch3_n1.webp' },
        { name: '暗影圣堂卫士', img: 'assets/tower/ch3_n2.webp' },
        { name: '腐蚀骨兵', img: 'assets/tower/ch3_n3.webp' }
      ],
      fog: { name: '虚空耳语者', img: 'assets/tower/ch3_fog.webp' },
      nemesis: { name: '堕落侍女', img: 'assets/tower/ch3_nemesis.webp' },
      boss: { name: '词塔巨龙', img: 'assets/tower/ch3_boss.webp' }
    }
  ];

  /* ===== 战前「魔眼押注」3 档配置 + 跳过 ===== */
  var BET_TIERS = {
    skip: {
      id: 'skip',
      name: '跳过直打',
      timeLimitMs: 0,
      success: null,
      fail: null
    },
    tier1: {
      id: 'tier1',
      name: '一档·试探',
      timeLimitMs: 8000,
      success: { shield: 2, flashMsBonus: 500 },
      fail: { attackSpeedPct: 0.10 }
    },
    tier2: {
      id: 'tier2',
      name: '二档·贪婪',
      timeLimitMs: 6000,
      success: { damagePct: 0.40, goldPct: 0.50 },
      fail: { flashMsHalf: true }
    },
    tier3: {
      id: 'tier3',
      name: '三档·死斗',
      timeLimitMs: 4000,
      success: { damageDouble: true, stunStartPct: 0.50, goldDouble: true },
      fail: { attackPlus: 1, typoHpLoss: 1 }
    }
  };

  /* ===== 遗物（12 件，分 3 流派 parry / combo / gambler）===== */
  var RELICS = [
    /* 弹反流 */
    { id: 'ring', name: '振刀血戒', build: 'parry', icon: 'assets/tower/icons/relic_ring.webp', desc: '极限弹反成功回复 1 点生命' },
    { id: 'bracer', name: '雷霆护腕', build: 'parry', icon: 'assets/tower/icons/relic_bracer.webp', desc: '极限弹反额外降下天雷造成 6 点伤害' },
    { id: 'lens', name: '时光透镜', build: 'parry', icon: 'assets/tower/icons/relic_lens.webp', desc: '极限弹反红金窗口加宽 40%' },
    { id: 'hourglass', name: '滞时沙漏', build: 'parry', icon: 'assets/tower/icons/relic_hourglass.webp', desc: '怪物眩晕持续时间 +1.5 秒' },
    /* 连击狂暴流 */
    { id: 'quill', name: '音律羽笔', build: 'combo', icon: 'assets/tower/icons/relic_quill.webp', desc: '连续敲对 8 个字母零失误触发暗影斩（额外 5 伤害）' },
    { id: 'ink', name: '余烬墨水', build: 'combo', icon: 'assets/tower/icons/relic_ink.webp', desc: '2.5 秒内打完单词给怪物附加灼烧（每秒扣 1 血，持续 4 秒）' },
    { id: 'scroll', name: '残缺羊皮卷', build: 'combo', icon: 'assets/tower/icons/relic_scroll.webp', desc: '自动填好每词首尾字母，但怪物攻速 +20%' },
    { id: 'sword', name: '处决断剑', build: 'combo', icon: 'assets/tower/icons/relic_sword.webp', desc: '眩晕爆发期每敲对 1 个字母伤害 +1' },
    /* 赌徒绝境流 */
    { id: 'eye', name: '贪婪魔眼', build: 'gambler', icon: 'assets/tower/icons/relic_eye.webp', desc: '每次战前押注成功，本局永久基础伤害 +2' },
    { id: 'badge', name: '荆棘徽章', build: 'gambler', icon: 'assets/tower/icons/relic_badge.webp', desc: '身上每背负 1 个 Debuff，造成的所有伤害 +50%' },
    { id: 'dice', name: '命运骰子', build: 'gambler', icon: 'assets/tower/icons/relic_dice.webp', desc: '押注失败吃 Debuff 时，50% 概率反向转化为随机增益 Buff' },
    { id: 'watch', name: '幽蓝怀表', build: 'gambler', icon: 'assets/tower/icons/relic_watch.webp', desc: '闪回（Tab）读条前蹿代价减半，且闪记时间 +0.4 秒' }
  ];

  /* ===== 战斗数值（v2.0 实时战斗平衡常量） ===== */
  var BALANCE = {
    stagesPerChapter: 5,
    totalChapters: 3,
    campStageIndex: 3, /* 每章第 3 关后/第 4 关提供营地分叉 */
    maxHp: 20,
    potionsPerChapter: 2,
    potionHeal: 4,
    parryWindowMs: 1200,
    stunDurationMs: 4800,
    typoPenaltyPct: 0.10,
    flashbackPenaltyPct: 0.20,
    stunWordFinishBonus: 2
  };

  /* ===== 局外存储键名 ===== */
  var STORAGE_KEYS = {
    stats: 'tower.stats.v1',       /* 局外统计：{ runs, wins, bestFloor, totalKills, totalGold } */
    bestFloor: 'tower.bestFloor.v1', /* 历史最高层数（数字） */
    savedRun: 'tower.run.v1'       /* 局内断点续玩快照 */
  };

  window.TowerData.ASSETS = ASSETS;
  window.TowerData.MONSTERS = MONSTERS;
  window.TowerData.CHAPTERS = CHAPTERS;
  window.TowerData.BET_TIERS = BET_TIERS;
  window.TowerData.RELICS = RELICS;
  window.TowerData.BALANCE = BALANCE;
  window.TowerData.STORAGE_KEYS = STORAGE_KEYS;
})();