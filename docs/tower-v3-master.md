# 词塔试炼 v3.0 核心策划案与架构总账（Single Source of Truth）

> 本文档为「词塔试炼 v3.0（回合制构筑版）」的唯一真相源与跨会话记忆总账。涵盖资产台账、核心回合制规则、18 怪配置、经济与遗物体系，以及前后端模块接口契约。

---

## 1. 架构转型与技术铁律

1. **核心转型**：彻底放弃实时帧循环（删除/停用 `js/tower/tower-combat.js`），全面转为**回合制策略构筑**。逻辑更干净、手机与 PC 体验完全拉平、彻底消除帧同步与 UI 脱节问题。
2. **技术约束**：
   - 纯原生 JS/CSS，**严禁使用 ES6 `import/export`**，全部采用 IIFE 挂载到 `window.TowerData`、`window.TowerAudio`、`window.TowerEngine`、`window.TowerUI`。
   - 保持与主站 `js/app.bundle.js` 的入口兼容（保留外层 `.tw-app` 容器与 `TowerUI.render(main)` 入口）。
   - 局内存档采用独立版本标记 `version: 3`，自动忽略或清理旧版 v1/v2 残留存档。
   - 词库支持 `bookKey === 'all'`（全部词库合并去重）及单本词书按需加载。

---

## 2. 现有资产台账（全量盘点）

所有美术与音频资源已就绪，v3.0 零新增素材需求：

- **场景与 NPC (`assets/tower/`)**：
  - 大厅：`lobby_bg.webp` | 营地：`camp_bg.webp` | 章节背景：`ch1_bg.webp`、`ch2_bg.webp`、`ch3_bg.webp`
  - 功能图：宝箱 `chest.webp` | 黑市商人 `merchant.webp`
- **HUD 图标 (`assets/tower/icons/`)**：
  - `icon_coin.webp`（金币）、`icon_potion.webp`（暗黑圣水）、`icon_shield.webp`（护盾）
- **13 件遗物图标 (`assets/tower/icons/`)**：
  - `relic_ring.webp`、`relic_bracer.webp`、`relic_lens.webp`、`relic_hourglass.webp`、`relic_quill.webp`、`relic_ink.webp`、`relic_scroll.webp`、`relic_sword.webp`、`relic_eye.webp`、`relic_badge.webp`、`relic_dice.webp`、`relic_watch.webp`、`relic_crown.webp`（荆棘王冠，v3.0 正式启用）
- **黑底滤色 VFX (`assets/tower/vfx/`，CSS 统一 `mix-blend-mode: screen`)**：
  - `vfx_slash.webp`（斩击）、`vfx_parry.webp`（弹反星芒）、`vfx_thunder.webp`（天雷）、`vfx_claw.webp`（怪物爪击）
- **音频 (`assets/tower/audio/`，由 `tower-audio.js` 管理)**：
  - 9 短音效：`parry`、`slash`、`type`、`stun`、`hurt`、`heal`、`coin`、`victory`、`defeat`
  - 2 首 BGM：`bgm_battle`、`bgm_boss`（播单词时自动压低 BGM）

---

## 3. 核心回合制战斗规则

### 3.1 防卡死答题机制（核心体验保障）
彻底废除“必须拼对才能过”的折磨，采用 **3 颗符文心 + 随时跳过 + 表现分级**：
- **3 错破招**：拼写类招式配备 3 颗符文心，敲错 1 字母碎 1 颗，碎满 3 颗立刻结束本题并判为「破招」。
- **随时跳过**：支持点击「放弃」或按 `Esc` 键直接放弃本题（判为「破招」），绝不卡死。
- **错题反馈与学习闭环**：无论破招还是跳过，原地高亮展示**完整正确拼写 + 中文 + 自动播音**（停留约 1.4 秒，点击可提前跳过），并将该词记入本局 `wrongWords` / `nemesisWords`。
- **答题表现分级**：
  - **完美（0 错）**：100% 招式效果 + 暴击/额外特效 + 攒魂火。
  - **普通（1~2 错）**：招式命中但数值打 75 折（向下取整），不攒魂火。
  - **破招（3 错或跳过）**：招式落空（若使用 `[3] 破甲重斩` 会额外吃 2 点反击伤害），直接切入怪物回合。

### 3.2 每回合流程
1. **回合开始**：结算灼烧等持续状态；怪物头顶亮出本回合**明确意图**（如 `⚔️ 攻击 5`、`💀 蓄力重击 10（可弹反）`、`🛡️ 举盾 +10`、`👁️ 血眼凝视`）。
2. **玩家选招与答题**：玩家从**四大招式**中选择 1 项并完成对应单词题（随时可免费按 `Shift` 喝圣水，不消耗回合）。
3. **结算与怪物行动**：先结算玩家招式（含击杀/处决判定）；若怪物存活且未眩晕，怪物执行其意图（先扣玩家护盾再扣血）；进入下一回合（玩家未用完的护盾默认清空，除非有遗物保留）。

### 3.3 四大核心招式 + 免费喝药

| 快捷键 | 招式名称 | 考查题型 | 战术效果与收益 |
| :---: | :--- | :--- | :--- |
| **`[1]`** | **⚔️ 稳健斩** | **挖空拼写**（按词长隐藏 30%～50% 字母，给中文+读音） | 基础 **8 伤**；完美（0 错）暴击 **11 伤** + 攒 **1 格魂火**；破招仅落空不自伤 |
| **`[2]`** | **🛡️ 格挡 / 弹反** | **限时四选一识义**（给英文+读音，6 秒选中文） | 答对获 **6 护盾**；**若怪物本回合亮出红字「重击/杀招」**：答对直接触发**极限弹反**（无伤反弹 **8 伤** + 打断大招 + 怪物**眩晕 1 回合** + 播放 `vfx_parry` 与金属音效） |
| **`[3]`** | **⚡ 破甲重斩** | **全词拼写**（完整输入，受怪物特性影响可能瞬闪/乱序） | 造成 **15 点穿甲伤害**（无视怪物护盾）+ 攒 **2 格魂火** + 额外爆 **5 金币**；对眩晕怪物伤害 **×1.5**；破招会吃 **2 点反击伤害** |
| **`[4]`** | **🔥 魂火连斩** | **极速短词 3 连击**（满 3 格魂火解锁，连续给 3 个 3~5 字母短词） | 消耗 3 格魂火；每拼对 1 词劈下一道斩击/天雷（每刀 **7 伤**），3 连全中额外追加 **8 点终结伤**；无错字反伤，错满 3 次仅提前结束连斩 |
| **`[Shift]`** | **🧪 暗黑圣水** | 无需答题（免费行动，不占回合） | 消耗 1 瓶，立即回复 `potionHeal`（默认 **6 血**），每大层自动补满至 2 瓶 |

### 3.4 魂系处决机制
- 任意怪物血量降至 **≤ 20%** 时，血条与立绘边缘亮起猩红处决标记。
- 此时只要玩家以**完美（0 错）**完成任意攻击招式，直接触发**处决斩杀**（瞬间清空剩余血量 + `vfx_parry` 闪光 + 额外掉落 **10 金币**）。

---

## 4. 18 只怪物配置与 6 大机制词条

通过 **6 个可复用词条** 赋予 18 只怪物截然不同的战术体验（代码低耦合、零冗余）：

1. **`intent_heavy`（重击与举盾）**：循环使用「举盾加护甲」与「红字蓄力重击（可弹反）」，引导玩家切换 `[2] 弹反` 与 `[3] 破甲`。
2. **`scramble`（乱序魔咒）**：拼写题的提示字母或符文盘打乱顺序，无法按语序盲抄。
3. **`flash` / `decay`（瞬闪 / 腐朽挖空）**：`flash` 使英文原词亮 1.2 秒后隐去；`decay` 将拼写题中所有元音字母（`a e i o u`）强制挖空。
4. **`fog`（迷雾盲听）**：四选一与拼写题隐藏英文原词，仅提供发音（可点重听）与中文释义。
5. **`gaze` / `haste`（血眼凝视 / 时间压缩）**：`gaze` 凝视回合中每敲错 1 字母立刻受 1 点激光伤害；`haste` 将四选一限时从 6 秒压至 4 秒。
6. **`nemesis` / `phase2`（宿敌索命 / Boss 二阶段）**：`nemesis` 高概率抽取玩家本局 `wrongWords`（答对直接净化该词并造成双倍伤害）；`phase2` 在 Boss 血量 ≤ 50% 时触发转阶段（清自身负面、加护盾并切换高频重击循环）。

### 3 大层 × 18 怪完整配置表

| 章节 | ID | 名称 | 图片 (`assets/tower/`) | 类型 | 血量 | 基础攻 | 绑定词条 |
| :---: | :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| **第1章**<br>4~6字母 | `ch1_n1` | 幽冥符文渡鸦 | `ch1_n1.webp` | 普通 | 28 | 4 | `flash` |
| | `ch1_n2` | 枯骨残响 | `ch1_n2.webp` | 普通 | 32 | 4 | `decay` |
| | `ch1_n3` | 紫晶魔涡 | `ch1_n3.webp` | 普通 | 30 | 5 | `scramble` |
| | `ch1_fog` | 迷雾低语者 | `ch1_fog.webp` | 迷雾 | 36 | 5 | `fog` |
| | `ch1_nemesis` | 猩红断刃骑士 | `ch1_nemesis.webp` | 宿敌精英 | 46 | 6 | `intent_heavy`, `nemesis` |
| | `ch1_boss` | 暗影城主·莫德雷德 | `ch1_boss.webp` | Boss | 75 | 7 | `intent_heavy`, `flash`, `phase2` |
| **第2章**<br>6~8字母 | `ch2_n1` | 禁忌魔典 | `ch2_n1.webp` | 普通 | 42 | 5 | `scramble` |
| | `ch2_n2` | 黑铁重甲卫 | `ch2_n2.webp` | 普通 | 48 | 6 | `intent_heavy` |
| | `ch2_n3` | 蚀时沙漏法师 | `ch2_n3.webp` | 普通 | 44 | 6 | `haste` |
| | `ch2_fog` | 灰烬盲影 | `ch2_fog.webp` | 迷雾 | 50 | 6 | `fog`, `decay` |
| | `ch2_nemesis` | 噬词镰刃使 | `ch2_nemesis.webp` | 宿敌精英 | 62 | 7 | `intent_heavy`, `nemesis` |
| | `ch2_boss` | 堕落翼魔·阿撒托 | `ch2_boss.webp` | Boss | 105 | 8 | `intent_heavy`, `scramble`, `phase2` |
| **第3章**<br>长难词+错词 | `ch3_n1` | 深渊血眼 | `ch3_n1.webp` | 普通 | 58 | 7 | `gaze` |
| | `ch3_n2` | 紫焰冥戟骑士 | `ch3_n2.webp` | 普通 | 64 | 8 | `intent_heavy` |
| | `ch3_n3` | 腐朽爬行者 | `ch3_n3.webp` | 普通 | 60 | 7 | `decay`, `gaze` |
| | `ch3_fog` | 虚空无面者 | `ch3_fog.webp` | 迷雾 | 68 | 8 | `fog`, `haste` |
| | `ch3_nemesis` | 终焉死神 | `ch3_nemesis.webp` | 宿敌精英 | 82 | 9 | `nemesis`, `gaze`, `intent_heavy` |
| | `ch3_boss` | 词塔之主·万言魔神 | `ch3_boss.webp` | 终极Boss | 145 | 10 | `intent_heavy`, `gaze`, `nemesis`, `phase2` |

---

## 5. 关卡路线、血眼悬赏与黑市经济

### 5.1 3 大层 × 每层 5 关（全流程 15 节点）
- **第 1 关（普通怪）**：胜利掉 **24~32 金币**（不掉遗物），展示轻量战利品条直接进下一关。
- **第 2 关（特性怪 / 迷雾怪）**：胜利掉 **30~40 金币** + 三选一轻量补给（`+15 金币` / `回 5 血` / `本局攻击 +1`）。
- **第 3 关（路线分叉 `branch`）**：
  - **⚔️ 宿敌精英战**：挑战本章 `nemesis`，胜利必开 `chest.webp` 拿 **遗物三选一** + **50~65 金币**。
  - **🔥 残火营地（`camp_bg.webp`）**：三选一休整（回复 **45% 血量** / 圣水回复量 **+3** 且补 1 瓶 / 净化 **2 个宿敌错词** 并下一战开局获 **2 格魂火**）。
- **第 4 关（🛒 黑市商人 `merchant.webp`，每层必经）**：
  - **随机未拥有遗物 × 3**：定价 **55 / 75 / 95 金币**。
  - **暗黑圣水**：**25 金币**（+1 瓶）。
  - **灵魂锻造**：**40 金币**（永久全伤害 +2，或最大生命 +5 并回复 5 血）。
  - **错词赎罪**：**20 金币**（移除 2 个宿敌错词）。
  - **刷新货架**：**15 金币**（重随 3 件遗物）。
- **第 5 关（👑 章节 Boss）**：胜利必开 `chest.webp` 拿 **遗物三选一** + 回复 **50% 血量** + 补满 **2 瓶圣水**，进入下一大层；击杀第 3 章 Boss 触发 **通关结算 (`victory`)**。

### 5.2 战前「血眼悬赏」（一键开关，替代繁琐的战前答题）
进入每场战斗前（`bounty_select`），一键选择本场悬赏难度后直接开战：
- **不接悬赏**：正常数值开战。
- **贪婪悬赏**：怪物血量 **+25%** → 胜利后 **金币 ×1.6**。
- **死斗悬赏**：怪物攻击 **+2** 且破招额外掉 **2 血** → 胜利后 **金币 ×2.2** 且额外掉落 **1 瓶暗黑圣水**（若血瓶已满则转为 +20 金币）。

---

## 6. 13 件遗物回合制重做表

| ID | 名称 | 图标 (`assets/tower/icons/`) | 流派 | 回合制效果 |
| :--- | :--- | :--- | :---: | :--- |
| `ring` | 绯红魔戒 | `relic_ring.webp` | 弹反 | 每次触发「极限弹反」回复 **3 点生命** |
| `bracer` | 雷霆护腕 | `relic_bracer.webp` | 弹反 | 触发「极限弹反」时降下天雷（`vfx_thunder`），额外造成 **8 点伤害** |
| `lens` | 洞察透镜 | `relic_lens.webp` | 弹反 | `[2]` 四选一限时 **+3 秒**，且自动排除 **1 个错误选项** |
| `hourglass` | 凝时沙漏 | `relic_hourglass.webp` | 弹反 | 弹反导致的怪物眩晕延长至 **2 回合**（或眩晕期玩家伤害额外 +30%） |
| `quill` | 暗影羽笔 | `relic_quill.webp` | 拼写 | 任意招式达成「完美（0 错）」时，额外触发一次 **4 点暗影斩击** |
| `ink` | 炽焰墨水 | `relic_ink.webp` | 拼写 | `[3] 破甲重斩` 命中后给怪物挂 **3 回合灼烧**（每回合初扣 3 血） |
| `scroll` | 残缺古卷 | `relic_scroll.webp` | 拼写 | 所有拼写题自动填好**首尾两个字母**，且每题符文心上限 **+1（变为 4 错破招）** |
| `sword` | 噬魂短剑 | `relic_sword.webp` | 魂火 | 每次战斗开局自带 **1 格魂火**，且 `[4] 魂火连斩` 每刀伤害 **+3** |
| `eye` | 血眼徽记 | `relic_eye.webp` | 悬赏 | 每打赢一场接取了「血眼悬赏」的战斗，永久全伤害 **+2** |
| `badge` | 荆棘铁徽 | `relic_badge.webp` | 防御 | 回合结束时未用完的护盾可保留 **50%** 到下回合，且受到伤害时反弹 **3 伤** |
| `dice` | 命运魔骰 | `relic_dice.webp` | 绝境 | 每次「破招」时有 **40% 概率** 豁免惩罚并改为造成 **5 点随机反击伤** |
| `watch` | 裂隙怀表 | `relic_watch.webp` | 续航 | 击杀任意怪物后回复 **2 点生命**，且每大层开局额外多给 **1 瓶圣水** |
| `crown` | 荆棘王冠 | `relic_crown.webp` | 经济 | 黑市商人全场 **7 折**，且触发「处决斩杀」额外多掉 **15 金币** |

---

## 7. 代码架构与模块接口契约（Bionic 开发指南）

### 7.1 模块清单与加载顺序（`js/app.bundle.js` 中 `ensureGamesLoaded`）
1. `css/tower.css`
2. `js/tower/tower-data.js`（静态配置：资产、18 怪、13 遗物、招式与悬赏数值）
3. `js/tower/tower-audio.js`（保持现有真实 MP3 + BGM 引擎不变）
4. `js/tower/tower-engine.js`（完整回合制状态机、出题器、经济、商店与存档，**不再依赖 `tower-combat.js`**）
5. `js/tower/tower-ui.js`（全阶段 DOM 渲染、动效/VFX/音效联动、双端键鼠与符文盘控制）

### 7.2 状态机 `state.phase` 枚举
`'idle'` | `'bounty_select'` | `'combat'` | `'supply_reward'` | `'chest_reward'` | `'branch'` | `'camp'` | `'shop'` | `'victory'` | `'defeat'`

### 7.3 `window.TowerEngine` 对外统一接口
- **事件订阅**：`on(fn)` / `off(fn)`，回调统一为 `{ type, payload, state }`。
- **核心事件 `type`**：
  - 阶段与流程：`phase_change`、`turn_start`、`monster_defeated`、`player_defeated`
  - 答题与招式：`question_ready`、`letter_hit`、`letter_miss`、`question_failed`（携带 `{ word, meaning }` 供 UI 展示正解）、`player_attack`、`parry_success`、`execute_kill`、`soul_burst_hit`
  - 怪物与续航：`monster_attack`、`monster_shield`、`burn_tick`、`player_hurt`、`potion_used`、`shop_updated`
- **操作方法**：
  - `startNewRun(bookKey)` / `resumeRun()` / `hasSavedRun()` / `getState()` / `abortRun()`
  - `chooseBounty(bountyId)`（`'none' | 'greed' | 'death'`）
  - `selectAction(actionId)`（`'strike' | 'guard' | 'heavy' | 'soul_burst'`）
  - `inputLetter(ch)` / `submitQuizOption(idx)` / `skipQuestion()` / `getRunePadLetters()`
  - `usePotion()`
  - `chooseSupply(supplyId)` / `chooseRelic(relicId)` / `skipReward()`
  - `chooseBranch('elite' | 'camp')` / `chooseCampAction('heal' | 'upgrade_potion' | 'purify')`
  - `buyShopItem(itemId)` / `refreshShop()` / `leaveShop()`

---

## 8. 推荐落地顺序（防上下文膨胀）

1. **第 1 步**：更新 `js/tower/tower-data.js`（写入 v3.0 的 18 怪配置、13 件遗物与商店/悬赏数值）。
2. **第 2 步**：重写 `js/tower/tower-engine.js`（实现纯回合制状态机与全部接口），并从 `js/app.bundle.js` 移除 `tower-combat.js` 引用。
3. **第 3 步**：微调 `css/tower.css`（新增意图气泡、3 颗符文心、4 招式底栏、黑市商人货架与血眼悬赏卡片样式）。
4. **第 4 步**：重写 `js/tower/tower-ui.js`（精准对接 `TowerEngine` 全部阶段与事件，接入 4 张 VFX 与真实音效）。