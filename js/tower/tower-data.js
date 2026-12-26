/* ===== tower-data.js：词塔试炼 v3.0 静态配置，挂载到 window.TowerData =====
   内容：存档键、基础常量、资产台账、18 怪配置、招式、悬赏、商店、营地、13 遗物。
   约定：不使用 ES6 import/export，全部挂 window.TowerData。 */
(function () {
  window.TowerData = window.TowerData || {};

  /* ===== 存档与基础常量 ===== */
  var SAVE_KEY = 'tower.run.v3';
  var SAVE_VERSION = 3;
  var MAX_STRIKES = 3;
  var MAX_SOUL = 3;
  var EXECUTE_THRESHOLD = 0.2; // 20%
  var POTION_HEAL = 6;
  var POTION_MAX = 2;
  var START_HP = 20;
  var START_GOLD = 0;

  /* ===== 资产路径台账 ===== */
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
      relic_ring: 'assets/tower/icons/relic_ring.webp',
      relic_bracer: 'assets/tower/icons/relic_bracer.webp',
      relic_lens: 'assets/tower/icons/relic_lens.webp',
      relic_hourglass: 'assets/tower/icons/relic_hourglass.webp',
      relic_quill: 'assets/tower/icons/relic_quill.webp',
      relic_ink: 'assets/tower/icons/relic_ink.webp',
      relic_scroll: 'assets/tower/icons/relic_scroll.webp',
      relic_sword: 'assets/tower/icons/relic_sword.webp',
      relic_eye: 'assets/tower/icons/relic_eye.webp',
      relic_badge: 'assets/tower/icons/relic_badge.webp',
      relic_dice: 'assets/tower/icons/relic_dice.webp',
      relic_watch: 'assets/tower/icons/relic_watch.webp',
      relic_crown: 'assets/tower/icons/relic_crown.webp'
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

  /* ===== 四大招式 ===== */
  var SKILLS = {
    strike: {
      id: 'strike',
      key: '1',
      name: '稳健斩',
      type: 'spelling',
      desc: '基础 8 伤；完美暴击 11 伤 + 攒 1 格魂火。',
      baseDmg: 8,
      critDmg: 11,
      soulGain: 1
    },
    guard: {
      id: 'guard',
      key: '2',
      name: '格挡 / 弹反',
      type: 'quiz',
      desc: '获 6 护盾；若怪亮红字重击，弹反无伤反弹 8 伤 + 眩晕 1 回合。',
      shield: 6,
      parryDmg: 8,
      parryStun: 1
    },
    heavy: {
      id: 'heavy',
      key: '3',
      name: '破甲重斩',
      type: 'spelling',
      desc: '15 穿甲伤 + 攒 2 魂火 + 5 金币；对眩晕 ×1.5；破招吃 2 反击伤。',
      baseDmg: 15,
      soulGain: 2,
      goldBonus: 5,
      stunMult: 1.5,
      failDmg: 2
    },
    soul_burst: {
      id: 'soul_burst',
      key: '4',
      name: '魂火连斩',
      type: 'combo',
      desc: '耗 3 魂火，连劈 3 刀（每刀 7 伤），全中追加 8 终结伤。',
      soulCost: 3,
      hitDmg: 7,
      finishDmg: 8
    },
    potion: {
      id: 'potion',
      key: 'Shift',
      name: '暗黑圣水',
      type: 'free',
      desc: '免费行动，回 6 血，层间补满至 2 瓶。',
      heal: POTION_HEAL
    }
  };

  /* ===== 血眼悬赏 ===== */
  var BOUNTIES = {
    none: { id: 'none', name: '不接悬赏', desc: '正常数值开战。' },
    greed: { id: 'greed', name: '贪婪悬赏', desc: '怪血 +25%，金币 ×1.6。', hpMult: 1.25, goldMult: 1.6 },
    death: { id: 'death', name: '死斗悬赏', desc: '怪攻 +2，破招掉 2 血；金币 ×2.2，掉 1 圣水。', atkAdd: 2, failHp: 2, goldMult: 2.2, potionDrop: 1 }
  };

  /* ===== 黑市商店与营地 ===== */
  var SHOP_CONFIG = {
    relicPrices: [55, 75, 95],
    potionPrice: 25,
    forgePrice: 40,
    redeemPrice: 20,
    refreshPrice: 15
  };

  var CAMP_ACTIONS = {
    heal: { id: 'heal', name: '休整', desc: '回复 45% 血量。', pct: 0.45 },
    upgrade_potion: { id: 'upgrade_potion', name: '强化圣水', desc: '圣水回复 +3 且补 1 瓶。', healAdd: 3, potionAdd: 1 },
    purify: { id: 'purify', name: '净化错词', desc: '净化 2 个宿敌错词，开局获 2 魂火。', count: 2, soulGain: 2 }
  };

  var SUPPLY_REWARDS = [
    { id: 'gold', name: '+15 金币', gold: 15 },
    { id: 'heal', name: '回 5 血', hp: 5 },
    { id: 'atk', name: '攻击 +1', atk: 1 }
  ];

  /* ===== 13 件遗物 ===== */
  var RELICS = [
    { id: 'ring', name: '绯红魔戒', build: 'parry', icon: 'assets/tower/icons/relic_ring.webp', price: 55, desc: '弹反回 3 血。', heal: 3 },
    { id: 'bracer', name: '雷霆护腕', build: 'parry', icon: 'assets/tower/icons/relic_bracer.webp', price: 75, desc: '弹反降天雷 8 伤。', dmg: 8 },
    { id: 'lens', name: '洞察透镜', build: 'parry', icon: 'assets/tower/icons/relic_lens.webp', price: 55, desc: '四选一 +3秒，排 1 错项。', timeAdd: 3, exclude: 1 },
    { id: 'hourglass', name: '凝时沙漏', build: 'parry', icon: 'assets/tower/icons/relic_hourglass.webp', price: 95, desc: '眩晕延至 2 回合。', stunTurns: 2 },
    { id: 'quill', name: '暗影羽笔', build: 'spell', icon: 'assets/tower/icons/relic_quill.webp', price: 55, desc: '完美触发 4 伤暗影斩。', dmg: 4 },
    { id: 'ink', name: '炽焰墨水', build: 'spell', icon: 'assets/tower/icons/relic_ink.webp', price: 75, desc: '重斩挂 3 回合灼烧（每回合 3 血）。', burnTurns: 3, burnDmg: 3 },
    { id: 'scroll', name: '残缺古卷', build: 'spell', icon: 'assets/tower/icons/relic_scroll.webp', price: 95, desc: '自动填首尾，符文心 +1。', strikesAdd: 1 },
    { id: 'sword', name: '噬魂短剑', build: 'soul', icon: 'assets/tower/icons/relic_sword.webp', price: 75, desc: '开局 1 魂火，连斩每刀 +3。', soulStart: 1, dmgAdd: 3 },
    { id: 'eye', name: '血眼徽记', build: 'bounty', icon: 'assets/tower/icons/relic_eye.webp', price: 55, desc: '打赢悬赏战，永久伤害 +2。', dmgAdd: 2 },
    { id: 'badge', name: '荆棘铁徽', build: 'def', icon: 'assets/tower/icons/relic_badge.webp', price: 75, desc: '护盾留 50%，反弹 3 伤。', shieldPct: 0.5, reflect: 3 },
    { id: 'dice', name: '命运魔骰', build: 'luck', icon: 'assets/tower/icons/relic_dice.webp', price: 95, desc: '破招 40% 免罚，反 5 伤。', chance: 0.4, dmg: 5 },
    { id: 'watch', name: '裂隙怀表', build: 'sustain', icon: 'assets/tower/icons/relic_watch.webp', price: 75, desc: '击杀回 2 血，层间多 1 圣水。', heal: 2, potionAdd: 1 },
    { id: 'crown', name: '荆棘王冠', build: 'eco', icon: 'assets/tower/icons/relic_crown.webp', price: 95, desc: '商店 7 折，处决多掉 15 金币。', discount: 0.7, goldBonus: 15 }
  ];

  /* ===== 3 大章 × 18 怪配置 ===== */
  var CHAPTERS = [
    {
      id: 1,
      name: '迷雾荒野',
      bg: 'assets/tower/ch1_bg.webp',
      wordLenRange: [4, 6],
      nodes: [
        { type: 'normal', monster: 'ch1_n1' },
        { type: 'fog', monster: 'ch1_fog' },
        { type: 'branch', elite: 'ch1_nemesis', camp: true },
        { type: 'shop' },
        { type: 'boss', monster: 'ch1_boss' }
      ],
      monsters: {
        ch1_n1: { id: 'ch1_n1', name: '幽冥符文渡鸦', img: 'assets/tower/ch1_n1.webp', hp: 28, atk: 4, traits: ['flash'], intents: ['atk', 'atk'], gold: [24, 32] },
        ch1_n2: { id: 'ch1_n2', name: '枯骨残响', img: 'assets/tower/ch1_n2.webp', hp: 32, atk: 4, traits: ['decay'], intents: ['atk', 'atk'], gold: [24, 32] },
        ch1_n3: { id: 'ch1_n3', name: '紫晶魔涡', img: 'assets/tower/ch1_n3.webp', hp: 30, atk: 5, traits: ['scramble'], intents: ['atk', 'atk'], gold: [24, 32] },
        ch1_fog: { id: 'ch1_fog', name: '迷雾低语者', img: 'assets/tower/ch1_fog.webp', hp: 36, atk: 5, traits: ['fog'], intents: ['atk', 'atk'], gold: [30, 40] },
        ch1_nemesis: { id: 'ch1_nemesis', name: '猩红断刃骑士', img: 'assets/tower/ch1_nemesis.webp', hp: 46, atk: 6, traits: ['intent_heavy', 'nemesis'], intents: ['shield', 'heavy'], gold: [50, 65] },
        ch1_boss: { id: 'ch1_boss', name: '暗影城主·莫德雷德', img: 'assets/tower/ch1_boss.webp', hp: 75, atk: 7, traits: ['intent_heavy', 'flash', 'phase2'], intents: ['shield', 'heavy', 'atk'], gold: [0, 0] }
      }
    },
    {
      id: 2,
      name: '回音书库',
      bg: 'assets/tower/ch2_bg.webp',
      wordLenRange: [6, 8],
      nodes: [
        { type: 'normal', monster: 'ch2_n1' },
        { type: 'fog', monster: 'ch2_fog' },
        { type: 'branch', elite: 'ch2_nemesis', camp: true },
        { type: 'shop' },
        { type: 'boss', monster: 'ch2_boss' }
      ],
      monsters: {
        ch2_n1: { id: 'ch2_n1', name: '禁忌魔典', img: 'assets/tower/ch2_n1.webp', hp: 42, atk: 5, traits: ['scramble'], intents: ['atk', 'atk'], gold: [24, 32] },
        ch2_n2: { id: 'ch2_n2', name: '黑铁重甲卫', img: 'assets/tower/ch2_n2.webp', hp: 48, atk: 6, traits: ['intent_heavy'], intents: ['shield', 'heavy'], gold: [24, 32] },
        ch2_n3: { id: 'ch2_n3', name: '蚀时沙漏法师', img: 'assets/tower/ch2_n3.webp', hp: 44, atk: 6, traits: ['haste'], intents: ['atk', 'atk'], gold: [24, 32] },
        ch2_fog: { id: 'ch2_fog', name: '灰烬盲影', img: 'assets/tower/ch2_fog.webp', hp: 50, atk: 6, traits: ['fog', 'decay'], intents: ['atk', 'atk'], gold: [30, 40] },
        ch2_nemesis: { id: 'ch2_nemesis', name: '噬词镰刃使', img: 'assets/tower/ch2_nemesis.webp', hp: 62, atk: 7, traits: ['intent_heavy', 'nemesis'], intents: ['shield', 'heavy'], gold: [50, 65] },
        ch2_boss: { id: 'ch2_boss', name: '堕落翼魔·阿撒托', img: 'assets/tower/ch2_boss.webp', hp: 105, atk: 8, traits: ['intent_heavy', 'scramble', 'phase2'], intents: ['shield', 'heavy', 'atk'], gold: [0, 0] }
      }
    },
    {
      id: 3,
      name: '终焉尖塔',
      bg: 'assets/tower/ch3_bg.webp',
      wordLenRange: [7, 15],
      nodes: [
        { type: 'normal', monster: 'ch3_n1' },
        { type: 'fog', monster: 'ch3_fog' },
        { type: 'branch', elite: 'ch3_nemesis', camp: true },
        { type: 'shop' },
        { type: 'boss', monster: 'ch3_boss' }
      ],
      monsters: {
        ch3_n1: { id: 'ch3_n1', name: '深渊血眼', img: 'assets/tower/ch3_n1.webp', hp: 58, atk: 7, traits: ['gaze'], intents: ['atk', 'atk'], gold: [24, 32] },
        ch3_n2: { id: 'ch3_n2', name: '紫焰冥戟骑士', img: 'assets/tower/ch3_n2.webp', hp: 64, atk: 8, traits: ['intent_heavy'], intents: ['shield', 'heavy'], gold: [24, 32] },
        ch3_n3: { id: 'ch3_n3', name: '腐朽爬行者', img: 'assets/tower/ch3_n3.webp', hp: 60, atk: 7, traits: ['decay', 'gaze'], intents: ['atk', 'atk'], gold: [24, 32] },
        ch3_fog: { id: 'ch3_fog', name: '虚空无面者', img: 'assets/tower/ch3_fog.webp', hp: 68, atk: 8, traits: ['fog', 'haste'], intents: ['atk', 'atk'], gold: [30, 40] },
        ch3_nemesis: { id: 'ch3_nemesis', name: '终焉死神', img: 'assets/tower/ch3_nemesis.webp', hp: 82, atk: 9, traits: ['nemesis', 'gaze', 'intent_heavy'], intents: ['shield', 'heavy'], gold: [50, 65] },
        ch3_boss: { id: 'ch3_boss', name: '词塔之主·万言魔神', img: 'assets/tower/ch3_boss.webp', hp: 145, atk: 10, traits: ['intent_heavy', 'gaze', 'nemesis', 'phase2'], intents: ['shield', 'heavy', 'atk'], gold: [0, 0] }
      }
    }
  ];

  window.TowerData.SAVE_KEY = SAVE_KEY;
  window.TowerData.SAVE_VERSION = SAVE_VERSION;
  window.TowerData.MAX_STRIKES = MAX_STRIKES;
  window.TowerData.MAX_SOUL = MAX_SOUL;
  window.TowerData.EXECUTE_THRESHOLD = EXECUTE_THRESHOLD;
  window.TowerData.POTION_HEAL = POTION_HEAL;
  window.TowerData.POTION_MAX = POTION_MAX;
  window.TowerData.START_HP = START_HP;
  window.TowerData.START_GOLD = START_GOLD;
  window.TowerData.ASSETS = ASSETS;
  window.TowerData.SKILLS = SKILLS;
  window.TowerData.BOUNTIES = BOUNTIES;
  window.TowerData.SHOP_CONFIG = SHOP_CONFIG;
  window.TowerData.CAMP_ACTIONS = CAMP_ACTIONS;
  window.TowerData.SUPPLY_REWARDS = SUPPLY_REWARDS;
  window.TowerData.RELICS = RELICS;
  window.TowerData.CHAPTERS = CHAPTERS;
})();