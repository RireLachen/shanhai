# 《字镇山海》v5 增量详细设计（拖放交换 / 逐次投喂 / 技能与武器特效 / 开局减速）

> 版本：**v5.0-delta-design**｜日期：2026-12-20｜作者：系统设计师
> 需求唯一权威：`product-plan-v5-delta.md`（377 行，DV-169~202 / AC-169~190 / 14 条改口径）
> 基线设计：[design-v3.md](file:///workspace/docs/design-v3.md)（v3 全文不重写，本文件只写增量）
> 基线实现：v4 源码包 `zss-07-impl/zss-v3-src.tar.gz`（sha256 `362e45bc…`，含通道地图、字兵、镇字开格、BOSS 曲线）
> 定位：**只做增量**。凡本文未提及的规则，一律以 v3 设计与 v4 实现为准。

**目录**

0. [冲突裁决与口径](#0-冲突裁决与口径)
1. [影响面总览：复用 / 改造 / 新增](#1-影响面总览复用--改造--新增)
2. [拖放语义 resolveDrag](#2-拖放语义-resolvedrag)
3. [逐次投喂 feedProgress](#3-逐次投喂-feedprogress)
4. [效果系统 EffectRegistry](#4-效果系统-effectregistry)
5. [武器特效](#5-武器特效)
6. [唯一伤害入口的扩展](#6-唯一伤害入口的扩展)
7. [击退](#7-击退)
8. [分波速度曲线](#8-分波速度曲线)
9. [数据与 Schema](#9-数据与-schema)
10. [运行时状态与存档](#10-运行时状态与存档)
11. [AC 映射（新增 22 + 改口径 14）](#11-ac-映射新增-22--改口径-14)
12. [测试与风险](#12-测试与风险)
13. [设计期新增默认值](#13-设计期新增默认值)
14. [交付物](#14-交付物)

---

## 0. 冲突裁决与口径

> 7 条冲突全部有明确裁决，开发按"裁决"列实现；**没有需要停下来等用户的问题**（用户已拍板 C-v5-01/02/03）。

| 编号 | 冲突 | 原文 | 裁决（实现口径） | 影响面 |
|------|------|------|------------------|--------|
| **X-v5-01** | 将星系数：PRD v5 写"每星 ×1.15（5★=1.75×）"，但 v3/v4 实现是**线性 +0.25/星（5★=2.0×）** | 5.2.4 vs `damage.ts` `STAR_COEF_STEP=0.25` | **沿用 v4 的 +0.25/星**。v5 原文同时说"公式入口不变"，1.15 是拿 1.75 倒推的笔误（1.15⁴≈1.749）。改 1.75 会让 AC-105 的 127 与全部 DPS 预算失效 | 0（不改代码） |
| **X-v5-02** | 灵力来源：v5 定"命中 +2 / 击杀 +10"，v4 实现是"命中 +6 / 每 2s +2 / 无击杀" | 5.3.1 / DV-186 vs `constants.ts` | **按 v5**：命中 +2、击杀 +10、最小释放间隔 4s；**删除无条件被动回灵**，改由 `spiritRegen` 效果（+1~+3 / 2s）提供。附风险 R-v5-03 与旋钮 D-v5-06 | 技能释放频率显著下降（约 50 次命中/次） |
| **X-v5-03** | 类型→主效果表里"远程"与"弓弩"、"法器"与"术法"两组重复，但系统只有 **6 类型**（弓弩/法器是**武器类**） | 5.3.3 | **以"类型"为准**：`ranged`→`multihit`（`pierce` 转为可修饰）；`caster`→`chain / splash / mark` 三选一（法器=连锁、术法=溅射/易伤 都保留为主效果候选） | 100 条 skill 配置 |
| **X-v5-04** | `silence` 没有作用对象：v4 的敌人**没有技能** | 5.3.2 | 语义落地为：**沉默期间暂停 BOSS 的 T1 轮转 / T2 分裂 / T4 召唤计时与触发**；普通兵将无技能，UI 不显示"空沉默" | BOSS 战 |
| **X-v5-05** | "同主效果+修饰组合 ≤3 名"与既定类型分布冲突：近战 **36 名** ÷ 8 组合 = 4.5 | 5.3.4 | 改为 **"同组合 ≤5 名"且"全局组合数 ≥12"**；修订后生成结果 = **42 组合 / 单组合最大 5**（X-v5-08 修正 2 条非法组合后） | 构建期校验 V5-06 |
| **X-v5-06** | **AC-175 算术不自洽**：按 AC-174 的差值口径（L1→L2 花 1、L2→L3 花 4），从 L1 起投 4 张 = 总点数 5 < 6，仍是 L2；升 L3 需 **5 张** | AC-174 vs AC-175 | 以 **AC-174** 为准（差值 1/4/18/96、升级后进度=已投入超出部分）；**AC-175 改为"投 5 张 L1 → 升 L3"**，其余表述不变 | 测试口径 |
| **X-v5-07** | "技能不吃武器倍率"与"空手 ATK ×0.5"叠加会产生"空手英雄技能更弱" | 5.3.4 / DV-193 | 技能 ATK = `类型基础 × 品阶 × 将星`，**既不含武器倍率、也不含空手 0.5 惩罚**；`skillMul` 仍含将星强化与专属 +10% | 技能伤害 |
| **X-v5-08** | 生成器把"主效果"同时放进了"可修饰池"，产出 2 条 `splash + splash` 非法数据（太白金星、风伯） | 5.3.4 / 本文 §4.3 | **收紧校验 + 改数据**：可修饰池生成期先剔除主效果；两名英雄改为主效果 `splash` + 修饰 `silence`（太白金星）/ 无修饰（风伯）。**不放宽校验**（同 ID 会让"同 ID 取强"退化为"同 ID 叠加"，强度直接翻倍） | `skills-v5.csv` 2 行 |

### 0.5 修订记录

| 版本 | 日期 | 变更 | 触发 |
|------|------|------|------|
| v5.0-delta | 2026-12-20 | 初版 | 需求交付 |
| **v5.1-delta** | 2026-12-20 | ① §8 速度口径改为**绝对基准**（原文 `×0.75×0.65` 作废），`ENEMY_SPEED_BASE_MUL` 降级为默认值；新增 V5-13 静态检查。② X-v5-08：`skills-v5.csv` 修正 2 行非法组合，组合数 44 → **42**；生成器加"可修饰池剔除主效果"守卫；新增 V5-14。③ 确认开发实现（绝对基准 + 未擅改数据）符合裁定 | 开发实施反馈（问题 1/2） |

> 另：v5 说"存档 `schemaVersion` 仍为 3、零新增字段"——本设计遵守，且**投喂进度、出生星、控制免疫、特效节流全部是局内状态**（§10）。

---

## 1. 影响面总览：复用 / 改造 / 新增

| 模块（v4 路径） | 判定 | v5 具体动作 |
|------------------|------|-------------|
| `rules/board.ts` | **复用** | 不涉及 |
| `rules/range.ts` / `targeting.ts` | **复用** | 交换后只换 `cellKey`，覆盖表按格查，无需重算；击退只改 `s`，弧长区间直接复用 |
| `rules/recipe.ts` / `state/candidates.ts` | **复用** | 交换后 `markDirty` 触发候选重算即可 |
| `rules/damage.ts` | **改造** | 新增 `atkForSkill()`、`computeSkillDamage()`；`damageFromParts` 增加 `forceCritRate / ignoreWeaponMul / takenMul`；`enemySpeed` 的基准系数改为"按波取绝对基准"（§8，`ENEMY_SPEED_BASE_MUL` 降级为默认值） |
| `rules/weapon.ts` | **改造** | `Affix` 保留；新增 `effects` 读取与 `weaponEffectDps()` 估值 |
| `rules/skills.ts` | **重写** | 4 模板 → `EffectRegistry` 驱动（1 主 + 0–2 修饰） |
| `rules/tileUpgrade.ts` | **改造** | `upgradeTile` 保留（字匣内"同级批量"仍作为兼容入口），新增 `feedTile()` 点数模型；**唯一升级语义收敛到 `feedProgress`** |
| `rules/merge.ts` | **改造** | `starOf` 保留（出生星）；删除 `feed()`；新增 `starFromFeed()` |
| `rules/effects.ts` | **新增** | 效果结算内核：注册表查询、免疫判定、取强、节流、击退应用 |
| `rules/drag.ts` | **新增** | `resolveDrag()` 唯一决策函数 + `DragDecision` 类型 |
| `rules/feed.ts` | **新增** | 点数换算、阈值、进度、批量投入（`feedProgress`） |
| `rules/weaponEffects.ts` | **新增** | 一次攻击的 `rollWeaponEffects()`（含 proc 掷骰、onCrit/onKill 派发） |
| `sim/combat.ts` | **改造** | `performHeroAttack` 把"特效判定"提到目标循环外（一次攻击一次）；技能改走 `castSkillV5` |
| `sim/step.ts` | **改造** | 技能最小间隔 4s；控制免疫与节流 tick 清理；移动仍走 `enemySpeed`（含折扣） |
| `state/reducer.ts` | **改造** | `PLACE_TILE/MOVE_TILE/MERGE_TILES/FEED_HERO` 合并为 `DRAG(src,dst)` 一个 Action；新增 `FEED_ALL` |
| `state/init.ts` | **改造** | 初始化 `bornStar/feedPoints/lastSkillTick`，`controls` 表 |
| `config/constants.ts` | **改造** | 新增 v5 常量（点数表、阈值、免疫窗口、节流、速度折扣默认值） |
| `config/types.ts` | **改造** | 按 `docs/types/game.v5.d.ts` 合并增量类型 |
| `config/validate/*` + `scripts/validate-data.ts` | **改造** | 新增 V5-01~V5-12（§9.5） |
| `render/battle.ts` | **改造** | 交换 180ms 双弧、投喂 200ms 飞入 + 进度环、控制图标、技能/特效 VFX（≤8） |
| `render/labels.ts` | **改造** | 新拒绝码文案、"已满星""不是该英雄的配方字" |
| `public/data/heroes.json` | **改造** | 100 条 `skill` 换 v5 结构（种子：`docs/data/skills-v5.csv`） |
| `public/data/weapons.json` | **改造** | 新增 `effects[]`（通用 28 件、专属 100 件；§5.6） |
| `public/data/effects.json` | **新增** | 17 条效果注册表（13 技能可用 + 4 武器专用） |
| `public/data/levels.json` | **改造** | 每关新增 `speedByWave`（§8） |
| `persist/*` | **复用** | 零改动（v5 不新增字段） |
| `scripts/sim-bot.ts` | **改造** | 输出 `elapsed`、`soldierDamage/damageDealt` 比值，供 AC-189/190 |

---

## 2. 拖放语义 `resolveDrag`

### 2.1 唯一优先级链（状态机）

```mermaid
stateDiagram-v2
  [*] --> 取源: pointerdown
  取源 --> 拒绝: 源=未开放格 / 源=空
  取源 --> 判定目标
  判定目标 --> 拒绝: 目标=未开放格
  判定目标 --> 无操作: 目标=自身
  判定目标 --> 投喂: 目标=英雄 且 源字 ∈ 该英雄配方字
  判定目标 --> 拒绝: 目标=英雄 且 非配方字
  判定目标 --> 投喂: 目标=字牌/字兵 且 同名同字
  判定目标 --> 交换: 目标=字牌/字兵 且 异字
  判定目标 --> 交换: 目标=英雄 且 源=英雄
  判定目标 --> 拒绝: 目标=英雄 且 源=字牌（英雄不被换位）
  判定目标 --> 移动: 目标=空格
  投喂 --> [*]: 源消失 / 进度增加
  交换 --> [*]: 两格内容互换
  移动 --> [*]
  拒绝 --> [*]: 提示 + 回弹
```

**这条链是全工程唯一判定**：`render` 只管把 (src, dst) 交给 Action `DRAG`，不得自行预判；`reducer` 只调 `resolveDrag` 并 `applyDrag`。

### 2.2 全部组合行为表（落地为 `DragDecision`）

| 源 ＼ 目标 | 空格（已开放） | 字牌 / 字兵 | 英雄 | 未开放格 |
|------------|----------------|-------------|------|-----------|
| **阵台字牌 / 字兵** | `move` | 同字 → `feed-tile`；异字 → `swap` | 配方字 → `feed-hero`；否则 `reject(NOT_RECIPE_CHAR)` | `reject(CELL_LOCKED)` |
| **英雄** | `move` | `reject(HERO_TO_CHAR)` | `swap` | `reject(CELL_LOCKED)` |
| **字匣字牌** | `place` | 同字 → `feed-tile`（目标可在匣内/台面）；异字 → `noop`（匣内排序无意义） | 配方字 → `feed-hero`；否则 `reject(NOT_RECIPE_CHAR)` | `reject(CELL_LOCKED)` |
| **未开放格** | — | — | — | 源不可取（`reject(CELL_LOCKED)`） |

补充判定（进入链前先跑，避免把非法源带进链）：
1. `src` 为字匣字牌时，不校验"格未开放"（它不在格上）。
2. 目标格 `sealedUntilTick > tick`（封印）→ `reject(CELL_SEALED)`，优先于一切类型判定。
3. 交换双方任一处于 180ms 交换锁（`swapLockUntilTick`）→ `reject(SWAP_LOCKED)`。
4. 投喂目标为字牌时，若目标已 L5 → `reject(TILE_LEVEL_CAP)`；目标为英雄且已 5★ → `reject(STAR_CAP)`（提示"已满星"，AC-178）。

### 2.3 决策类型与执行

```ts
export type DragKind = 'place' | 'move' | 'swap' | 'feed-tile' | 'feed-hero' | 'noop' | 'reject';

export interface DragDecision {
  kind: DragKind;
  code?: RejectCode;            // kind==='reject'
  message?: string;             // 中文文案（labels.ts 提供）
  src: { zone: 'hand' | 'cell'; tileId?: number; cellKey?: CellKey; heroUid?: number };
  dst: { zone: 'cell'; cellKey: CellKey };
}

export function resolveDrag(state: BattleState, level: LevelConfig, ctx: GameContext,
                            src: DragSrc, dstCell: CellKey): DragDecision;
```

`applyDrag` 在 reducer 中**只做 6 件事**（每种 kind 一个分支），且都走 `refresh()`：

| kind | 状态变更 |
|------|----------|
| `place` | 字匣删除该牌 → 目标格 `content.char`；字兵上限校验（沿用 v4） |
| `move` | 两格 `content` 互换（源必为 `char` 或 `hero`，目标空） |
| `swap` | 两格 `content` 互换（字↔字 / 英雄↔英雄）；**英雄对象不重建，只改 `cellKey`** |
| `feed-tile` | `feedTile(目标牌, 源牌)` → 源牌移除、目标 `feedPoints += pts`、等级重算；若源在阵台则格位释放 |
| `feed-hero` | `feedHero(英雄, 源牌)` → 源牌移除、`feedPoints += pts`、`star` 重算 |
| `noop / reject` | 仅 `lastReject` + Toast |

### 2.4 "交换不重置攻击间隔与灵力"如何保证（结构性保证，不靠小心）

| 对象 | 计时数据挂在哪 | 交换做了什么 | 结论 |
|------|----------------|--------------|------|
| 英雄 | `HeroRuntime.cooldownTicks / energy / stopUntilTick / buffs` | 只改 `hero.cellKey` 与两格 `content` | 计时器**根本不经过交换代码**，不可能被重置 |
| 字兵（阵台普通字） | `state.soldierCooldowns[tileId]`（v4 已按 **tileId** 索引） | 交换后 `cell.content.tileId` 跟着牌走 | 冷却随牌走；换到新格后**首次攻击的剩余间隔不变**（AC-170） |
| 字牌（非字兵） | 无冷却 | — | — |

**禁止事项**（写进 Code Review 清单）：
- 交换分支内不得调用 `createHero()` / `resetHeroCooldown()` / `energy = 0`；
- 不得用"删除旧英雄 + 新建英雄"实现交换（会重置 `uid`，导致目标锁定、特效来源、满级头像全部错位）。

### 2.5 交换动画与锁

```
swapLockUntilTick = tick + 6（180ms = 5.4 tick，取 6）
fx.push({ kind:'swap', a: cellA, b: cellB, durationMs: 180 })
```
- 两格同时起步的双向弧线；期间两格**不可作为源**（可作目标但会被 `SWAP_LOCKED` 拒绝，实现更简单且一致）。
- 渲染层只读 `fx`，不改状态；`prefers-reduced-motion` 时改为 120ms 交叉淡出。

### 2.6 拒绝码增量

| 码 | 触发 | 文案 |
|----|------|------|
| `NOT_RECIPE_CHAR` | 字→英雄 且非配方字 | "不是该英雄的配方字" |
| `HERO_TO_CHAR` | 英雄→字牌 | "英雄不能与字牌换位" |
| `CELL_SEALED` | 目标格被封印 | "该格被封印，暂时无法放置" |
| `SWAP_LOCKED` | 180ms 交换锁内 | "正在交换，请稍候" |
| `TILE_LEVEL_CAP`（复用） | 投喂目标已 L5 | "已到字级上限 L5" |
| `STAR_CAP`（复用） | 英雄已 5★ | "已满星" |

---

## 3. 逐次投喂 `feedProgress`

### 3.1 唯一货币：L1 等价点数

| 兵级 | L1 | L2 | L3 | L4 | L5 |
|------|----|----|----|----|----|
| 点数 | **1** | **2** | **6** | **24** | **120** |

```ts
const POINTS = [1, 2, 6, 24, 120];            // 索引 = 兵级−1
const ptsOf  = (level: 1|2|3|4|5) => POINTS[level - 1];
```
这张表就是 v3 "累计 1/2/6/24/120 张 L1"的同一数列，**总成本零变化**，只把"同级同时凑齐"换成"零散累加"。

### 3.2 兵级进度模型（`CharTile.feedPoints`）

**状态**：`tile.feedPoints: number`（初始 0，局内字段，不入存档）。
**总点数**：`total = ptsOf(tile.level) + feedPoints`（即"这张牌身上凝结了多少张 L1"）。
**等级**：`level = max{ L : POINTS[L−1] ≤ total }`。
**进度环**：`progress = (total − POINTS[level−1]) / (POINTS[level] − POINTS[level−1])`（L5 时恒 1）。

```ts
export function levelFromTotal(total: number): 1|2|3|4|5 {
  let lv = 1;
  for (let i = 0; i < 5; i++) if (total >= POINTS[i]) lv = (i + 1) as 1|2|3|4|5;
  return lv;
}

export interface FeedTileResult { ok: boolean; code?: 'TILE_LEVEL_CAP'; levelAfter: number; progress: number; total: number; }

export function feedTile(target: CharTile, source: CharTile): FeedTileResult {
  if (target.level >= 5) return { ok: false, code: 'TILE_LEVEL_CAP', levelAfter: 5, progress: 1, total: 120 };
  if (target.char !== source.char) throw new Error('feedTile: 非同名同字');
  const total = ptsOf(target.level) + target.feedPoints + ptsOf(source.level);
  const levelAfter = levelFromTotal(total);
  const nextThreshold = POINTS[levelAfter - 1] ?? 120;
  const progress = levelAfter >= 5 ? 1 : (total - nextThreshold) / (POINTS[levelAfter] - nextThreshold);
  return { ok: true, levelAfter, progress, total };
}
```

对照验收（这是关键，实现必须逐条自测）：

| 场景 | total 演算 | 结果 | 对应 |
|------|-----------|------|------|
| L1 + 1 张 L1 | 1+0+1 = 2 | **L2**，进度 0 | AC-174 前半 |
| 再 + 2 张 L1 | 2+0+2 = 4 | 仍 L2，进度 2/4 | AC-174 后半 |
| 从 L1 起共 5 张 L1 | 1+0+5 = 6 | **L3** | AC-175（**改口径**，见 X-v5-06） |
| L1 + 1 张 L2 | 1+0+2 = 3 | **L2**，进度 (3−2)/4 = 1/4 | AC-176 |
| L1 起共 119 张 | 120 | **L5**（第 119 张后升满） | DV-176 |

> **跨级溢出是"免费的"**：因为 total 是累计量，不需要手写"余数结转"分支；这也是选择"累计阈值"而非"每级差值"表示的原因（差值表示在 L2→L3 时会出现 1 点余数丢失的经典 bug）。

### 3.3 将星：出生星 + 投喂星

| 概念 | 规则 |
|------|------|
| 出生星 `bornStar` | 不变：合成瞬间 `min(配方字兵级)`（v3 §3.6） |
| 投喂点数 `starPoints` | 拖**本英雄配方任意字**到英雄上，累加该字 `ptsOf(level)` |
| 升星阈值 | 第 S 星 → S+1 星需 `12 × S` 点：12 / 24 / 36 / 48（累计 120） |
| 当前星 | `star = min(5, bornStar + k)`，`k` = 满足 `Σ_{S=born}^{born+k−1} 12S ≤ starPoints` 的最大值 |
| 上限 | 5★；已 5★ 投喂 → `reject(STAR_CAP)`，**不存点数、不溢出**（AC-178） |
| 进度环 | `(starPoints − cum(star)) / (12 × star)`（5★ 恒 1） |
| 存续 | 仅本关；重开关卡回到出生星 |

```ts
export function starFromFeed(bornStar: number, points: number): { star: 1|2|3|4|5; progress: number; nextNeed: number } {
  let star = Math.min(5, Math.max(1, bornStar));
  let used = 0;
  while (star < 5) {
    const need = 12 * star;
    if (points - used < need) return { star: star as 1|2|3|4|5, progress: (points - used) / need, nextNeed: need };
    used += need;
    star += 1;
  }
  return { star: 5, progress: 1, nextNeed: 0 };
}
```
对照 AC-177（1★ 起）：12 → 2★；再 24（累计 36）→ 3★；再 36（72）→ 4★；再 48（120）→ 5★。
对照 AC-178（4★ 起）：48 点 → 5★，之后投喂被拒。

**将星系仍只进 `ATK_final` 一次**（`STAR_COEF_STEP=0.25`，X-v5-01），投喂只改 `star` 的取值来源，不改公式。

### 3.4 状态字段（全部局内，不入存档）

```ts
interface CharTile { /* v4 字段 */ feedPoints: number; }
interface HeroRuntime {
  bornStar: 1|2|3|4|5;      // 出生星快照（交换/喂养均不变）
  starPoints: number;        // 投喂累计点数
  lastSkillTick: number;     // 4s 最小间隔
  /* v4: star, prevStar, cooldownTicks, energy, stopUntilTick … */
}
```
- `star` 仍是"当前星"，渲染与伤害只读它；`bornStar/starPoints` 仅用于重算与展示。
- **不写存档**（PRD 5.2.4 / 5.9）：重开关卡由 `createBattleState` 重新生成，天然回到本关初始。

### 3.5 批量判定与"投入全部同名"

```
一键投入（FEED_ALL(target)）：
  1) 候选源 = 字匣内同字（若有） + 阵台同字（按 level 升序、再按 row/col 序列化排序）
  2) 逐个 feedProgress，直到：目标 L5 / 英雄 5★ / 候选耗尽
  3) 单次 reducer 事务，只产生 1 个聚合 fx（kind:'feedBulk', count）
  4) 若一个都没投进去 → reject(NO_MATERIAL) / STAR_CAP
```
- **拖 1 张 = 1 个 Action**；批量仅影响操作次数，不影响点数换算（AC-174~176 用拖拽路径测，一键按钮单独测）。
- 批量顺序固定（低级优先），保证"同 seed 同盘面投入结果一致"。

### 3.6 与既有系统的交互（一次说清）

| 交互 | 规则 |
|------|------|
| 字匣 12/12 | **仍可投喂**（投喂消耗牌 = 泄压口），不需要空位 |
| 投喂源在阵台 | 源牌移除、格位立即释放（AC-066） |
| 与熔字 | 互斥出口：熔字 +6 墨（仅字匣内）；投喂 +点数（不产墨）。UI 两个按钮并列，不合并 |
| 与交换 | 同字 → 投喂优先，永不交换；异字 → 交换 |
| 与合成 | 合成只走「成」按钮/候选（v3 §3.3 不变）；投喂不再触发合成 |
| 与"同名英雄喂养" | **删除**（DV-181）；`FEED_HERO` 的旧语义作废，改为配方字投喂 |

### 3.7 为什么废止"同名英雄喂养 +1 星"

1. 它会**绕过 120 点成本锚**：抽到 4 个同名英雄即可 5★，而投喂需要 120 张字；
2. 它是**第二套升星入口**，与"只有一套系统"直接冲突（PRD 5.2.1 的裁决）；
3. 重复英雄仍有去处：可作为**投喂素材**（英雄当牌不可投喂，但可熔？——不可）→ 实际去处是"不合成"。
   **本设计补一条默认**（D-v5-08）：重复英雄不可投喂英雄，只能"不选该候选/体积占用由玩家自行权衡"，UI 在候选列表标注"已有该英雄"，不做自动处理。

> 影响提示：AC-69/AC-70 两条历史 AC 作废（v5 §5.8 未列出，但语义已被 DV-181 取代）；测试用例改为"配方字投喂升星"。

---

## 4. 效果系统 `EffectRegistry`

### 4.1 注册表结构（唯一事实源：`public/data/effects.json`）

```json
{
  "version": 5,
  "effects": [
    {
      "id": "stun", "name": "眩晕", "category": "control", "pools": ["skill", "weapon"],
      "exclusiveGroup": "hardControl", "stackRule": "takeStrongRefresh",
      "immunePolicy": "hardControlShared", "unit": "sec",
      "range": { "R": [0.4, 0.67], "SR": [0.67, 0.93], "SSR": [0.93, 1.2], "UR": [0.93, 1.2] },
      "targets": [1, 3], "statusKey": "stun"
    }
  ],
  "groups": { "hardControl": ["stun", "root"], "slowGroup": ["slow", "root"] },
  "mods": [ { "token": "+慢", "effect": "slow", "scale": 0.5 }, { "token": "+退", "effect": "knockback", "scale": 0.5 } ]
}
```

字段语义：

| 字段 | 取值 | 作用 |
|------|------|------|
| `pools` | `skill` / `weapon` / 两者 | 决定能否出现在英雄技能或武器特效上 |
| `exclusiveGroup` | `hardControl` / `slowGroup` / `damageMode` / `aura` / `vulnerable` / `silence` / `resource` | 同组互斥，避免"一帧爆炸" |
| `stackRule` | `takeStrongRefresh`（取强并刷新时长）/ `refreshOnly`（只刷新）/`addDuration`（+50% 补偿）/`takeMax`（光环类取最高） | 决定重复施加 |
| `immunePolicy` | `hardControlShared` / `none` | 是否吃"10s 内第 4 次无效 + 4s 免疫" |
| `statusKey` | `EnemyRuntime.effects[].kind` 的落点 | 结算层只认它 |
| `range` | 按品阶的分段（下/中/上 1/3） | AC-180 的直接依据 |

### 4.2 17 条注册表（13 技能效果 + 4 武器专用）

| id | 类 | 组 | 叠加 | 免疫 | 单位 | R | SR | SSR/UR | 目标数 |
|----|----|----|------|------|------|-----|-----|---------|--------|
| `stun` | 控制 | hardControl | takeStrongRefresh | ✔ | s | 0.40–0.67 | 0.67–0.93 | 0.93–1.20 | 1–3 |
| `knockback` | 控制 | — | 次数限制 | ✘ | 格 | 0.30–0.47 | 0.47–0.63 | 0.63–0.80 | 1–2 |
| `slow` | 控制 | slowGroup | takeStrongRefresh | ✘ | % / s | 20–27% / 3.0–3.7s | 27–33% / 3.7–4.3s | 33–40% / 4.3–5.0s | 1–3 |
| `root` | 控制 | hardControl+slowGroup | takeStrongRefresh | ✔ | s | 0.6–0.9 | 0.9–1.2 | 1.2–1.5 | 1 |
| `silence` | 控制 | silence | refreshOnly | ✘ | s | 1.5–2.0 | 2.0–2.5 | 2.5–3.0 | 1（将/BOSS） |
| `multihit` | 输出 | damageMode | 主效果唯一 | — | 段×% | 2 段×35–43% | 3 段×43–52% | 4 段×52–60% | 同目标 |
| `chain` | 输出 | damageMode | 主效果唯一 | — | 跳×% | 2 跳×70–77% | 3 跳×77–83% | 4 跳×83–90%（每跳 −30%） | 传递 1.5 格 |
| `splash` | 输出 | damageMode | 主效果唯一 | — | % | 60–70% | 70–80% | 80–90% | ≤3，半径 1 |
| `pierce` | 输出 | damageMode | 主效果唯一 | — | 目标×% | 2 目标×70% | 2 目标×70% | 3 目标×70% | 直线 3 格 |
| `spiritRegen` | 辅助 | resource | takeMax | — | 点/2s | +1 | +2 | +3 | 自身 |
| `hasteAura` | 辅助 | aura | takeMax | — | % | +10–13% | +13–17% | +17–20% | 半径 1.5 |
| `mark` | 辅助 | vulnerable | takeMax | — | % / s | 10–15% / 4s | 15–20% / 4s | 20–25% / 4s | 1–3 |
| `bounty` | 辅助 | resource | addDuration（可叠，波上限 +9） | — | 墨/杀 | +1 | +2 | +3 | 自身击杀 |
| `burn` | 输出 | damageMode | takeStrongRefresh | — | %ATK/s | 3–4% / 3s | 4–6% / 3s | 6–8% / 3s | 1（武器专用） |
| `defShred` | 辅助 | vulnerable | takeMax | — | % / s | 8–12% / 3s | 12–18% / 3s | 18–25% / 3s | 1（武器专用） |
| `block` | 控制 | hardControl | takeStrongRefresh | ✘ | s | 1.2 | 1.5 | 2.0 | 1（重器专用） |
| `groundAir` | 控制 | — | refreshOnly | ✘ | s | 2.0 | 2.5 | 3.0 | 1（对空专用） |

> `burn/defShred/block/groundAir` 是 v3 词条 DSL 的既有语义，并入注册表**只为统一"同 ID 取强"**，不新造第二套词汇（D-v5-05）。

### 4.3 类型 → 主效果与 100 名英雄的配置（防失控）

| 类型 | 主效果候选（按顺序轮转） | 可修饰 |
|------|--------------------------|--------|
| 近战 | `stun` / `knockback` | `slow`、`mark` |
| 远程 | `multihit` | `pierce`、`hasteAura` |
| 穿刺 | `pierce` | `slow`、`chain` |
| 术法 | `chain` / `splash` / `mark` | `splash`、`silence` |
| 辅助 | `hasteAura` / `spiritRegen` | `bounty`、`mark` |
| 守护 | `slow` / `root` | `bounty`、`knockback` |

生成算法（已跑通并产出 `docs/data/skills-v5.csv`）：

```
同类型内按 (品阶 R<SR<SSR<UR, id) 排序
可修饰池 = TYPE_MODS[type] − {主效果}        ← 生成期硬过滤（X-v5-08）
组合 = 主效果 × {无修饰, +A, +B, +A+B}，按 i mod len(组合) 轮转
参数 = 区间内按品阶分段（R 下 1/3、SR 中段、SSR/UR 上 1/3），组内第 2 轮起取分段上沿
```
结果（修订后实测）：**100 名 / 42 种组合 / 单组合最多 5 名**（近战 8 组合×5、术法 10 组合、远程 4 组合×3），满足 X-v5-05 的修订口径；全部参数落在 §4.2 区间内。
> **術法（caster）为何是 10 组而不是 12 组**：主效果 `splash` 的可修饰池剔除 `splash` 自身后只剩 `silence`，因此 `splash|splash`、`splash|splash/silence` 两种组合被删除——这正是 X-v5-08 要拦的东西。

### 4.4 "1 主 + 0–2 修饰"的组合校验（构建期）

| 规则 | 生成期（`gen-skills-v5.py`） | 校验期（`validate`） |
|------|------------------------------|-----------------------|
| 主效果必选且 ∈ 该类型候选 | 按 `TYPE_MAINS` 轮转 | V5-02 |
| 可修饰池先剔除主效果 | **硬过滤**（X-v5-08） | V5-14 |
| 修饰 ≤2 且 ∈ 该类型可修饰池 | 组合模板固定 0/1/2 | V5-04 |
| 修饰不得与主效果同 ID | 由上一行保证（剔除后无法产生） | V5-04 |
| 修饰强度 = 自身参数的 **50%**（伤害型）或原值（状态型，但受免疫/节流） | 由 `scale` 决定 | V5-04 |
| 同组合 ≤5 名、全局组合 ≥12 | 轮转天然均衡 | V5-05 |
| 参数落在该品阶分段内 | 按品阶取段 | V5-03 |

> X-v5-08 的教训：**校验只做事后拦截是不够的**——生成器必须自己先满足约束，否则"生成 → 报错 → 手改"会成为常态。本表因此把每条规则在"生成期"都落了一遍。

### 4.5 三条硬约束的落点

| 约束 | 落点（代码位置） | 实现 |
|------|------------------|------|
| **眩晕/定身免疫递增**（10s 内第 4 次无效，免疫 4s） | `rules/effects.ts: canApplyHardControl(enemy, tick)` | `enemy.controlLog: number[]`（只存最近 10s 的施加 tick）；`enemy.controlImmuneUntilTick`。`stun`/`root`/`block` 都走同一判定（共享组 `hardControl`）。第 4 次：返回 false 并设置免疫 4s，`fx.push({kind:'immune'})` |
| **击退 ≤0.8 格、同敌 6s ≤2 次、BOSS 抗性 75%** | `rules/effects.ts: applyKnockback(enemy, distance, tick)` | `dist = min(0.8, distance) × (tier==='boss' ? 0.25 : 1)`；`enemy.knockbackLog` 保留 6s；`enemy.s = max(0, enemy.s − dist)`；**不触碰 `enemy.speed`/`effects`**（§7） |
| **技能不吃武器倍率与暴击** | `rules/damage.ts: computeSkillDamage()` | `atkForSkill = baseAtk × rank × star`（无武器/无空手惩罚）；`critRate = 0`；`skillMul` 只含 `技能倍率 × 将星强化 × 专属1.1` |

### 4.6 技能结算管线（唯一顺序）

```
step: hero.energy ≥ 100 且 tick − lastSkillTick ≥ 120（4s）
  → castSkillV5(state, hero, env)
      1) 选目标：attackable（弧段可打 + 对空过滤）按 s 降序，取 skill.targets
      2) 主效果分派（按 registry.category）
         control → applyStatus(每个目标)
         output  → 逐段/逐跳/逐范围调 computeSkillDamage（唯一入口）
         support → 自身 buff / 范围内友军 / 范围内敌人
      3) 修饰效果：按 scale 折算后再 applyStatus（走同一取强逻辑）
      4) hero.energy = 0；lastSkillTick = tick
      5) fx：skill（≤8 并发）+ 命中环；控制状态图标
```

---

## 5. 武器特效

### 5.1 数据结构（`weapons.json` 新增 `effects[]`）

```json
"effects": [
  { "id": "stun", "trigger": "onCrit", "chance": null, "params": { "sec": 0.5, "targets": 1 } },
  { "id": "burn", "trigger": "proc",  "chance": 0.3,  "params": { "pct": 0.05, "sec": 3 } }
]
```
- `trigger ∈ {onHit, proc, onCrit, onKill}`；`proc` 必须给 `chance`（通用 0.10–0.15 / 专属 0.20–0.35），其余**必须为 null**。
- 通用武器**只允许**数值型（`burn/defShred/mark`）或单目标小特效（`slow`/小击退）；专属可用多目标/复合（`chain/splash/stun/root/knockback/bounty/spiritRegen`）。

### 5.2 四类触发的判定时机与"一次攻击只结算一次"

| 触发 | 时机 | 目标范围 | 掷骰 |
|------|------|----------|------|
| `onHit` | 每次**攻击动作**命中后（不按段） | 本次所有命中目标 | 不掷骰，必触发 |
| `proc` | 攻击动作开始时**掷一次** | 主目标（`targets[0]`） | 掷 1 次，多段共用结果 |
| `onCrit` | 主目标暴击后 | 主目标 | 不掷骰（暴击率来自武器/词条） |
| `onKill` | 本次攻击动作产生的击杀结算时 | 击杀者自身 | 每个**击杀事件** 1 次（多段击杀同一目标算 1 次） |

**实现位置（`sim/combat.ts: performHeroAttack`）**：把原来的"逐目标 `applyOnHit`"改造为**两段式**：

```ts
export function performHeroAttack(state, hero, env): boolean {
  const targets = selectTargets(...);           // 不变
  if (!targets.length) return false;
  const roll = rollWeaponEffects(state, hero, weapon, targets[0]);  // ★ 攻击动作级：只掷 1 次
  let kills = 0;
  for (const enemy of targets) {
    const res = computeDamage(...);              // 唯一入口，不变
    ...
    applyOnHitAffix(...);                        // v3 词条，保留
    if (res.crit) applyEffectList(state, enemy, roll.onCrit, hero.uid, 'weapon');
    applyEffectList(state, enemy, roll.onHit, hero.uid, 'weapon');   // 每个命中目标都吃
    if (enemy.hp <= 0 && killEnemy(state, enemy, env)) kills += 1;   // killEnemy 返回是否首次
  }
  if (kills > 0) applyKillEffects(state, hero, roll.onKill, kills);  // 击杀者自身
  ...
}
```
`rollWeaponEffects()` 是**纯函数**（输入 `rngValue`），返回 `{ onHit, proc, onCrit, onKill }` 四组已过滤的效果实例。
AC-184 的验收点即"3 段攻击只有 1 次 `nextRandom` 消耗"——测试用 RNG 状态对比（调用前后 `combatRngState` 只前进一步）。

### 5.3 同 ID 取强（技能 × 武器）

```
applyStatus(enemy, incoming):
  existing = enemy.effects.find(e => e.kind === incoming.statusKey && sameGroup)
  if (!existing) → push(incoming)
  else switch (registry.stackRule):
    takeStrongRefresh → 保留 value 大者；duration = max(旧剩余, 新时长)；弱者来源记 'compensated'
    addDuration       → duration = max(旧, 新) × 1.5（PRD +50% 补偿），value = max
    takeMax           → value = max（光环/易伤）
    refreshOnly       → duration = max
```
- "另一个转参数补偿"按 PRD 落实为：**强者时长 ×1.5**（不是两条都生效）。
- 覆盖判定用 `(statusKey, sourceType)`：技能来源 1 个、武器来源 1 个，共 2 个可比较。

### 5.4 同敌 1s 内 ≤3 个武器特效

```ts
function throttleWeaponEffect(enemy, tick): boolean {
  enemy.weaponEffectTicks = enemy.weaponEffectTicks.filter(t => tick - t < 30);
  if (enemy.weaponEffectTicks.length >= 3) { state.stats.effectThrottled += 1; return false; }
  enemy.weaponEffectTicks.push(tick);
  return true;
}
```
- 只对**武器特效**计数（技能不受此限，技能受 4s 间隔与免疫限制）。
- 被节流时不产生 `fx`，但计数进 `stats.effectThrottled`（调优依据）。

### 5.5 强度预算与构建期校验（AC-186）

**基数**（无量纲 DPS 指数）：`weaponDps = atkMul × atkSpeed × targetFactor`，其中
`targetFactor = 1`（single）/ `count`（multi）/ `1 + 0.6×radius`（splash）/ `1`（aura）。

**特效 DPS 折算**：

| 特效形态 | 折算公式 |
|----------|----------|
| `onHit` 追加伤害 x | `x × atkSpeed × targetFactor` |
| `proc` 燃烧 p%/s × t 秒，概率 c | `c × p × t × atkSpeed × targetFactor` |
| `onCrit` 追加伤害 x | `(0.05 + critRate词条) × x × atkSpeed` |
| `proc` 控制（stun/root/slow/knockback） | **不计 DPS**，仅校验参数区间 + 免疫/节流（控制价值由 AC-182/183 覆盖） |
| `onKill` 资源（墨/灵力） | 不计 DPS，校验"每波上限 ≤9 墨"（bounty） |

**阈值**：通用 `effectDps / weaponDps ≤ 0.15`；专属 `≤ 0.25`；第二特效按 **50%** 折算后合并计算。
**示例**：专属 1.45×0.85（single，weaponDps=1.2325），`proc` 30% × 5%/s × 3s = 0.045×0.85=0.038 → 3.1%，远低于 25% ✓。

**脚本**：`scripts/validate-weapon-effects.ts`（并入 `npm run validate`）逐件输出 `id / trigger / effectDps / weaponDps / ratio`，超阈值即 fail。

### 5.6 通用 / 专属的分配（159 条特效）

| 类别 | 件数 | 特效数 | 规则 |
|------|------|--------|------|
| 通用·凡品 | 8 | **0** | 教学期不给特效，保持"数值武器"定位 |
| 通用·灵品 | 14 | 8 件 ×1 | 仅 `onHit` 数值（`defShred` 小层）或 `proc` 燃烧（10–15%） |
| 通用·仙品 | 12 | 12 件 ×1 | `proc` 小击退 / 小减速（单目标） |
| 通用·神品 | 8 | 8 件 ×1 | `onCrit` 追加伤害 / `onKill` 回灵（数值上限最低档） |
| 专属 | 100 | 100 件 ×1 | 命名特效，允许 `chain/splash/stun/root` |
| 专属·SSR/UR | 31 | +31 件 ×2（第二效果 50%） | 复合特效，proc 20–35% |
| **合计** | 142 | **159** | 校验：通用无多目标控制；专属第二效果必为 50% 折算档 |

> 空手（`weaponId === null`）**没有任何特效**——空手只有 ATK ×0.5 与不可对空（v3 不变）。

---

## 6. 唯一伤害入口的扩展

### 6.1 现有实现（v4）与扩展点

`rules/damage.ts` 已经是"两段式"：`computeDamage()` 组装 → `damageFromParts()` 内核。v5 **只在组装层加开关，内核不动**。

```ts
interface DamageParts {
  /* v4 字段 */ atk, attackerType, target, counter, damageType, armorPen, critRate, critMul, elemMul, skillMul?, extraMul?
  /* v5 新增 */ takenMul?: number;        // 易伤（mark / 承伤乘区），乘在 extraMul 之后
}
```
`damageFromParts` 里唯一改动：`raw = atk × crit × combo × (1−mitigation) × skillMul × extraMul × (takenMul ?? 1)`。
→ 仍是**一条公式、一个出口**；`takenMul` 与破甲不同乘区（破甲改 `armor`，易伤改最终伤害），与 PRD 5.3.2 的"易伤是承伤、破甲是减防"一致。

### 6.2 技能伤害：`computeSkillDamage()`（新增，同文件内）

```ts
/** 技能 ATK：类型基础 × 品阶 × 将星；不含武器倍率、不含空手 0.5 惩罚（X-v5-07） */
export function atkForSkill(hero: HeroConfig, typeDef: TypeDef, star: number): number {
  const rankCoef = RANK_COEF[hero.rank] ?? 1;
  const starCoef = 1 + STAR_COEF_STEP * (Math.min(5, Math.max(1, star)) - 1);
  return typeDef.baseAtk * rankCoef * starCoef;
}

export function computeSkillDamage(input: SkillDamageInput, rngValue: number): DamageResult {
  // 与 computeDamage 共用 damageFromParts：critRate=0、critMul=1、armorPen 只取类型自带
  return damageFromParts({
    atk: atkForSkill(input.hero, input.typeDef, input.star),
    attackerType: input.typeDef.id,
    target: input.target,
    counter: input.counter,
    damageType: input.typeDef.damageType,
    armorPen: Math.min(ARMOR_PEN_CAP, input.typeDef.innateArmorPen),   // 不叠武器破甲
    critRate: 0, critMul: 1,
    elemMul: elementCounterMul(input.hero.element, input.target.element),
    skillMul: input.skillMul,                                          // 技能倍率 × 将星强化 × 专属1.1
    takenMul: 1 + input.target.markPct,                                // 易伤仍生效
  }, rngValue);
}
```
- `computeDamage()` 的普攻路径**完全不变**（含武器倍率、暴击、破甲、词条）。
- 因此 AC-112（开关动效伤害一致）与 AC-105（127）不受影响。

### 6.3 不变式与 CI 校验

| 不变式 | 校验方式 |
|--------|----------|
| 只有 `damage.ts` 产出伤害数字 | `grep -rn "Math.floor(raw)" src` 仅 1 处 |
| 品阶/将星/武器倍率各乘一次 | `grep -rn "atkMul" src` 仅 `damage.ts / weapon.ts / 展示层`；`STAR_COEF_STEP` 仅 `damage.ts` |
| 技能不得出现第二套公式 | `grep -rn "computeSkillDamage" src` 仅 `damage.ts` 定义 + `sim/combat.ts` 调用 |
| 特效不得自算伤害 | 特效模块只允许调用 `computeDamage/computeSkillDamage`，禁止 `enemy.hp -=` 之外的新算式（`grep -rn "hp -=" src` 应只在 combat/step） |

---

## 7. 击退

### 7.1 只沿弧长参数回退（不重算几何）

```ts
export function applyKnockback(enemy: EnemyRuntime, distance: number, tick: number): number {
  const cap = enemy.tier === 'boss' ? 0.8 * 0.25 : 0.8;       // BOSS 抗性 75% → 0.2 格
  const recent = enemy.knockbackLog.filter(t => tick - t < 6 * 30);
  if (recent.length >= 2) return 0;                            // 同敌 6s ≤2 次
  const d = Math.min(cap, Math.max(0, distance));
  if (d <= 0) return 0;
  enemy.s = Math.max(0, enemy.s - d);                          // ★ 唯一改动：s 减小
  enemy.knockbackLog = [...recent, tick];
  return d;
}
```
- **不重新计算** `coverage`（覆盖表按格预计算，与敌人位置无关）；
- **不重新计算** `route`、不重采样路径点；
- `pointAtS()` 天然给出新位置 → 渲染、溅射距离、光环判定全部自动正确；
- 回退到 `s=0` 即停（不可推出起点、不可离开路径，DV-192）。

### 7.2 与阻挡 / 定身 / 减速 / 眩晕的交互矩阵

| 组合 | 行为 | 理由 |
|------|------|------|
| 击退 + `root` | **照常后退**，但后退后仍处于定身（不前进） | 击退是位移，定身禁止"自行移动" |
| 击退 + `stun` | 照常后退，眩晕时长不变 | 同上 |
| 击退 + `slow` | 后退距离不受减速影响（减速只影响 `s +=`） | 语义分离 |
| 击退 + 阻挡（守护/重器冻结） | 后退后若脱离阻挡半径，敌人**重新开始前进**；阻挡判定每 tick 重算，无需特殊处理 | v4 的阻挡是"每 tick 判距离"，天然正确 |
| 击退 + T2 分裂/漏过 | 不影响；漏过只看 `s ≥ route.length` | — |
| 击退到其它英雄射程内 | 立刻可被该英雄攻击（`s` 变了，二分查询自然命中） | 这是"击退把敌人推回火力网"的正反馈，符合预期 |

### 7.3 与射程预计算的关系（团队坑 K-01 的再确认）

击退**只改 `s`**，而射程判定是 `isAttackable(cell, range, s)` 的二分查询，因此：
- 不需要为击退重建覆盖表；
- 不会出现"格心到路径单点距离"式的抖动；
- 击退距离上限 0.8 格 < 最小格缝 1，天然不会跨格导致区间失效。

---

## 8. 分波速度曲线

> **口径裁定（2026-12-20，回应开发问题 1）：`speedByWave` 是「绝对基准」，不是「与 0.75 相乘的折扣」。**
> 原文 §8.1 写成 `× ENEMY_SPEED_BASE_MUL × waveDiscount` 是**错的**（会让波 1 = 0.75×0.65 = 0.4875），已在下文修订；开发实现（绝对基准）**正确，予以确认**。

### 8.1 注入点（唯一）

`enemySpeed()` 是 v4 的**唯一敌人速度入口**，v5 只把"基准常数"换成"按波取基准"：

```ts
/** speedByWave 是绝对基准：它直接替换 0.75，而不是与 0.75 相乘 */
export function baseMulOfWave(level: LevelConfigV5Delta, waveIndex: number): number {
  const w = Math.max(1, waveIndex);
  return level.speedByWave[w - 1] ?? ENEMY_SPEED_BASE_MUL;   // 波 ≥6 取默认 0.75
}

export function enemySpeed(baseSpeed: number, waveIndex: number, speedFactor: number, level: LevelConfigV5Delta): number {
  const waveMul = Math.min(ENEMY_SPEED_CAP, 1 + ENEMY_SPEED_PER_WAVE * (Math.max(1, waveIndex) - 1));
  return baseSpeed * baseMulOfWave(level, waveIndex) * speedFactor * waveMul;
  //                              ↑ 绝对基准（0.65/0.70/0.75），全式只有这一个"基准系数"
}
```

| 项 | 结论 |
|----|------|
| `ENEMY_SPEED_BASE_MUL = 0.75` | **常量保留**，但**只作为默认值与兜底**（波 ≥6 / 数据缺失时取它），**不再进入乘法链** |
| 波 1 实际系数 | **0.65**（不是 0.4875） |
| 波 6+ 实际系数 | **0.75**（与改动前完全一致，AC-188 因此天然成立） |
| 乘法链中的"基准系数"个数 | 恒 **1 个**（由 `speedByWave` 或默认值提供） |

**禁止事项（写进 Code Review 清单）**：任何位置不得出现 `ENEMY_SPEED_BASE_MUL * ... speedByWave[...]` 的组合；CI 增加一条 grep 检查（`grep -rn "ENEMY_SPEED_BASE_MUL" src` 仅允许出现在 `constants.ts` 与 `baseMulOfWave` 的默认值处）。

### 8.2 数据

```json
"speedByWave": [0.65, 0.65, 0.65, 0.70, 0.70]
```
- 长度恒 5；波 ≥6 取默认 `0.75`（不写进数组，避免"改基准忘改数据"）。
- **全 20 关一致**（用户已拍板 C-v5-03）；结构保留"逐关可覆写"能力，便于 DV-202 兜底。

### 8.3 为什么必须是绝对基准（而不是乘积）

| 口径 | 波 1 实际系数 | 相对改前（0.75）的耗时倍率 | AC-187（1.1538±2%） | AC-189（关 1 ≤12%） |
|------|----------------|------------------------------|----------------------|----------------------|
| **绝对基准（采用）** | 0.65 | 0.75 / 0.65 = **1.1538** | ✅ 成立 | ✅ 成立（实测 +2.3%） |
| 乘积（错误写法） | 0.4875 | 0.75 / 0.4875 = **1.5385** | ❌ 差 33% | ❌ 必然远超 12% |

也就是说：**AC-187 的 1.1538 本身就是"绝对基准"的算术结果**，两者不是两个独立设定，而是同一件事。若将来产品确实要"乘积口径"，则 AC-187 必须改为 1.5385（±3%）、AC-189 需重定为 ≤40%，且 8 波关卡时长会从约 4 分钟涨到 6 分钟以上——**不推荐**，本设计不采用。

### 8.4 无副作用的论证

| 维度 | 是否受影响 | 原因 |
|------|-----------|------|
| 射程判定 | 否 | 覆盖表与速度无关 |
| 移动积分 | 否（只换系数） | `s += speed/30`，仍是同一条积分 |
| 波次结算 | 否 | 只看 `spawnQueue` 空 + 无存活 |
| BOSS 计时（T1/T4/T2） | 否 | 用 tick 计时，不随速度变 |
| 敌人数值成长 | 否 | `waveMul` 仍按 `waveIndex` 单调上升 |
| 通关时长 | **是（预期）** | 前 3 波 ×1.1538 耗时；AC-189 卡 ≤12% |
| 字兵伤害占比 | **是（风险）** | 敌人停留更久 → 兵输出上升；AC-190 卡 ≤25%（实测 9.8%） |

**AC-187 的算术**：0.75 / 0.65 = 1.1538，即"通过同一路线耗时 ×1.1538"，误差 ≤2% 即 1.131–1.177。

---

## 9. 数据与 Schema

### 9.1 `heroes.json` · `skill`（替换 v4 结构）

```jsonc
"skill": {
  "id": "sk_sunwukong",
  "name": "镇魂+慢",
  "category": "control",          // control | output | support
  "kind": "stun",                 // 必须 ∈ effects.json（pools 含 skill）
  "trigger": "spirit",            // v5 只有 spirit（灵力满自动）
  "targets": 2,
  "power": 0,                     // 伤害型为系数；状态型为 0
  "duration": 1.05,               // 状态时长（秒）；纯伤害型为 0
  "params": { "hits": 0, "jumps": 0, "amount": 0, "distance": 0 },
  "mods": ["slow"]                // 0–2 个，必须 ∈ 该类型可修饰池
}
```
必填：`id/name/category/kind/trigger/targets/power/duration/params/mods`。
约束：`category` 必须与 `effects.json[kind].category` 一致；`kind ∈ TYPE_MAINS[hero.type]`；`mods ⊆ TYPE_MODS[hero.type]` 且不含 `kind`。
补充（D-v5-15）：PRD 示例里的修饰写作 `"+slow20"` 是**显示串**，数据层统一用 `effect id`（`"slow"`）+ 50% 折算，显示时由 `NAME + 参数` 拼出，避免"字符串里塞数值"导致校验不可做。
`params` 是 PRD 7 字段之外的**必要补充**：多段段数（2–4）、连锁跳数（2–4）、回灵/犒赏点数、击退距离都无法用单一 `power` 表达（D-v5-16）。

### 9.2 `weapons.json` · `effects[]`

```jsonc
"effects": [
  { "id": "burn", "trigger": "proc", "chance": 0.3, "params": { "pct": 0.05, "sec": 3 } }
]
```
| 字段 | 约束 |
|------|------|
| `id` | ∈ effects.json 且 `pools` 含 `weapon` |
| `trigger` | `onHit / proc / onCrit / onKill` |
| `chance` | `proc` 必填：通用 0.10–0.15、专属 0.20–0.35；其它触发必须 `null` |
| `params` | 按 `id` 的区间校验（§4.2 的武器专用档） |
| 数量 | 通用 ≤1；专属 1–2（第二件折算 50%） |
| 通用限制 | 禁用 `chain/splash/stun/root`；`mark` 仅 1 目标 |

### 9.3 `effects.json`（新增）

§4.1 的结构；校验：
- 13 条 `pools` 含 skill；4 条仅 weapon（`burn/defShred/block/groundAir`）；
- `groups` 引用完整；`mods` 引用的 effect 必须存在；
- 每条 `range` 四个品阶键齐全且单调非降。

### 9.4 `levels.json` · `speedByWave`

`speedByWave: number[]`，长度 5，取值 ∈ {0.65, 0.70, 0.75}；前 3 项 = 0.65、4–5 项 = 0.70（C-v5-03）。
**语义：绝对基准**（直接替换 `ENEMY_SPEED_BASE_MUL`，不与它相乘；见 §8.1）。

### 9.5 `validate` 新增检查（V5-01 ~ V5-14）

| 编号 | 断言 | 对应 AC |
|------|------|---------|
| V5-01 | `effects.json` 通过 Schema；17 条、分组引用完整、区间单调 | AC-180 |
| V5-02 | 100 条 skill 的 `kind` 在类型候选内、`category` 与注册表一致 | AC-180 |
| V5-03 | 100 条 skill 参数落在品阶分段内（复用生成器同款函数） | AC-180 |
| V5-04 | 修饰 ≤2、∈ 类型池、≠ 主效果 | AC-180 |
| V5-05 | 同组合 ≤5、全局组合 ≥12（X-v5-05 修订口径） | AC-180 |
| V5-06 | 每名英雄技能等效 DPS ≤ 本体 25%/30%/35%（按品阶，误差 ≤2pp） | AC-181 |
| V5-07 | 142 件武器 `effects` 结构合法、触发与 chance 匹配 | AC-186 |
| V5-08 | 通用特效 DPS ≤15%、专属 ≤25%（第二件 50% 折算） | AC-186 |
| V5-09 | proc 概率区间：通用 0.10–0.15、专属 0.20–0.35 | AC-186 |
| V5-10 | 通用武器不含 `chain/splash/stun/root`；`mark` 单目标 | AC-186 |
| V5-11 | 20 关 `speedByWave` 长度 5、取值与 C-v5-03 一致，且为**绝对基准** | AC-187/188 |
| V5-12 | 存档 Schema 未变（`schemaVersion === 3`，无新增必填字段） | AC-179 |
| V5-13 | **静态检查**：`ENEMY_SPEED_BASE_MUL` 只出现在 `constants.ts` 与 `baseMulOfWave` 默认值；不存在与 `speedByWave` 相乘的表达式 | AC-187 |
| V5-14 | 技能数据无"修饰 = 主效果"（生成期与校验期双重拦截） | AC-180 |

**技能等效 DPS 的估算法**（脚本与单测共用，避免"两套算法"）：
```
basicDps   = ATK_final × atkSpeed × targetFactor(武器)
energyRate = 2 × atkSpeed + 10 × killsPerSec(默认 0.1)         // 灵力/秒
castPeriod = max(4, 100 / energyRate)                          // 秒
castDamage = Σ(段数 × 每段系数) × ATK_skill × combo均值(1.0) × (1−减免均值 0.3)
skillDps   = castDamage / castPeriod
ratio      = skillDps / basicDps  ≤ 0.25 / 0.30 / 0.35
```
控制类技能按"减少漏过等效 15–20%"折算（PRD 5.3.4），脚本用 `controlEquiv = 0.15~0.20` 常量判定。

---

## 10. 运行时状态与存档

### 10.1 新增/修改的运行时字段（全部局内）

| 结构 | 字段 | 说明 |
|------|------|------|
| `CharTile` | `feedPoints: number` | 兵级投喂累计（含跨级余量） |
| `HeroRuntime` | `bornStar: 1..5` | 出生星快照 |
| `HeroRuntime` | `starPoints: number` | 将星投喂累计 |
| `HeroRuntime` | `lastSkillTick: number` | 4s 最小间隔 |
| `EnemyRuntime` | `controlLog: number[]` | 最近 10s 的硬控施加 tick（≤3 条） |
| `EnemyRuntime` | `controlImmuneUntilTick: number` | 免疫窗口 |
| `EnemyRuntime` | `knockbackLog: number[]` | 最近 6s 的击退 tick（≤2 条） |
| `EnemyRuntime` | `silencedUntilTick: number` | 沉默（暂停 BOSS 计时） |
| `EnemyRuntime` | `weaponEffectTicks: number[]` | 1s 节流（≤3 条） |
| `EnemyRuntime` | `markPct: number`, `markUntilTick: number` | 易伤（承伤乘区） |
| `BattleState` | `swapLockUntilTick: number` | 180ms 交换锁 |
| `BattleState` | `stats.effectThrottled / feedCount / skillCasts` | 调优统计 |
| `BattleState` | `soldierCooldowns` | **不变**（已按 tileId 索引，K-03 修复成果） |

### 10.2 存档：零改动

| 项 | 结论 |
|----|------|
| `schemaVersion` | 仍 **3**（v5 全部局内） |
| 新增字段 | **无** |
| 投喂进度 / 出生星 / 灵力 / 控制免疫 | **不入存档**；重开关卡回到本关初始（AC-179） |
| `ownedWeapons/obtainedHeroes` | 不因特效/技能变化；`weapons.json` 新增 `effects` 不影响存档结构 |
| 迁移 | 不需要；v4 档直接可读 |

> 实现红线：**禁止**为"投喂进度"新增存档字段。一旦入档，"重开后牌回到初始"与"进度保留"会互相矛盾，需要重定义整关重开语义——PRD 已明确不要。

---

## 11. AC 映射（新增 22 + 改口径 14）

### 11.1 新增 AC-169 ~ AC-190

| AC | 判定摘要 | 实现模块 | 测试层 |
|----|----------|----------|--------|
| AC-169 | 两张不构成配方的字互拖 → 位置互换、无提示/无墨/无冷却 | `rules/drag.ts` + `reducer.applyDrag` | E2E |
| AC-170 | 交换两个正在攻击的字兵 → 按新格算射程，**剩余攻击间隔不变** | `reducer`（tileId 冷却）+ `sim/combat` | 集成 |
| AC-171 | 非配方字拖英雄 → 拒绝且不消耗字牌 | `rules/drag.ts` | 单测 |
| AC-172 | 交换两个英雄 → 将星/专属武器/投喂进度跟随本体 | `reducer.applyDrag` | 集成 |
| AC-173 | 拖到未开放格 / 从未开放格拖出 → 均拒绝 | `rules/drag.ts` + `rules/seals.ts` | 单测 |
| AC-174 | L1 + 1 张 L1 → L2；再 2 张仍 L2（需 4 点） | `rules/feed.ts` | 单测 |
| AC-175 | 跨 3 波共投 **5 张** L1 → L3（**改口径**，X-v5-06） | `rules/feed.ts` | 单测 |
| AC-176 | L1 + 1 张 L2 → L2 且 L3 进度 1/4 | `rules/feed.ts` | 单测 |
| AC-177 | 1★ 累计 12 → 2★；再 24 → 3★；升满共 120 | `rules/feed.ts` | 单测 |
| AC-178 | 出生 4★ 升到 5★后拒绝投喂、不溢出 | `rules/feed.ts` | 单测 |
| AC-179 | 投喂后重开：进度不跨关、不入存档 | `persist` + `state/init` | 集成 |
| AC-180 | 抽样 20 名：参数全在区间、品阶分段正确 | `config/validate`（V5-01~05） | 脚本 |
| AC-181 | 逐个英雄技能等效 DPS ≤25/30/35%（±2pp） | `scripts/validate-data`（V5-06） | 脚本 |
| AC-182 | 同敌 10s 内第 4 次眩晕无效，之后 4s 免疫 | `rules/effects.ts` | 单测 |
| AC-183 | 对 BOSS 击退实际 ≤0.2 格；6s ≤2 次；不越起点 | `rules/effects.ts` | 单测 |
| AC-184 | 3 段多段攻击 + 30% proc → 只掷 1 次骰 | `sim/combat.rollWeaponEffects` | 单测（RNG 状态） |
| AC-185 | 技能 stun + 武器 stun → 取强者 + 50% 时长补偿 | `rules/effects.ts` | 单测 |
| AC-186 | 142 件武器预算：专属 ≤25%、通用 ≤15%；proc 区间正确 | `scripts/validate-weapon-effects` | 脚本 |
| AC-187 | 波 1–3 通过耗时 = 基准 ×1.1538（±2%）；**仅"绝对基准"口径成立** | `rules/damage.enemySpeed` + `sim` | 单测 + E2E |
| AC-188 | 进入波 6 恢复 0.75，无折扣 | `sim` | 单测 |
| AC-189 | 关 1 标准脚本通关时长增幅 ≤12% | `scripts/sim-bot` | 脚本 |
| AC-190 | 关 1–4 字兵伤害占比 ≤25% | `scripts/sim-bot`（`soldierDamage/damageDealt`） | 脚本 |

### 11.2 改口径的 14 条既有 AC

| AC | 原口径 | v5 改法 | 实现模块 | 测试层 |
|----|--------|---------|----------|--------|
| AC-04 | 拖字到空格 → 落格 | 走完整 `resolveDrag` 优先级链；"不成配方即拒绝"作废 | `rules/drag` | E2E |
| AC-05 | 拖到未解锁格 → 拒绝 | 不变；补"未开放格不能作拖出源" | `rules/drag` + `seals` | 单测 |
| AC-063 | 字匣内 2 张同名同级 → 合并 | 改为逐次投喂（点数制） | `rules/feed` | 单测 |
| AC-064 | 升级消耗 2 张材料 | 改为"再投 4 点"（L2→L3） | `rules/feed` | 单测 |
| AC-065 | L5 封顶 | 不变；投喂到 L5 后拒绝 | `rules/feed` | 单测 |
| AC-066 | 阵台满仍可升级（不占格） | 保留；补"投喂后源牌消失、格位释放" | `rules/feed` + `reducer` | 集成 |
| AC-084 | 熔字 +6 墨 | 保留；补"投喂不产墨，与熔字互斥" | `rules/economy` | 单测 |
| AC-112 | 开关动效伤害一致 | 统计范围加入技能/武器特效 VFX；数值不变 | `sim` + `render` | 单测 |
| AC-113 | 同屏飞行体 ≤60 | ≤60 不变；另加"同屏技能 VFX ≤8" | `render` | 单测 + E2E |
| AC-131 | 普通字成字兵 | 不变；补"字兵被交换后语义不变" | `rules/soldier` | 单测 |
| AC-132 | 英雄字单独不攻击 | 不变 | `rules/soldier` | 单测 |
| AC-141 | 阵台同名同级就地合并 | 改为就地投喂（任意兵级，按点数） | `rules/feed` + `reducer` | 集成 |
| AC-142 | 熔字仅字匣 | 不变 | `rules/economy` | 单测 |
| AC-026 | ≤60s 首次合成 | 目标不变；慢速后首波多 ≈4s 窗口，更易达标 | `sim` | E2E |

> 另有 4 条**结构性替代**（非编号 AC）：v3 §5.10 将星/喂养 → §3.3 投喂；v3 §5.3 技能模板 → §4；v3 武器表 → §5；`ENEMY_SPEED_BASE_MUL` 语义 → §8。

### 11.3 覆盖统计

| 层（按主层计） | 新增 22 条 | 改口径 14 条 |
|----|-----------|--------------|
| 单测 | 13 | 10 |
| 集成 | 3 | 2 |
| E2E | 1 | 2 |
| 脚本（构建期/离线模拟） | 5 | 0 |

单测重心：`feed.ts`（点数/阈值/溢出/上限）、`effects.ts`（免疫/击退/取强/节流）、`drag.ts`（优先级链）、`combat`（一次派发）。
脚本重心：技能参数与 DPS 预算、武器特效预算、速度曲线回归、字兵占比。

---

## 12. 测试与风险

### 12.1 必须回归的历史坑（K-xx）

| 编号 | 坑 | v5 的触发风险 | 回归用例 |
|------|----|----------------|----------|
| **K-01** | 射程按"单点距离"算 | 击退改了 `s`，若有人"为了击退重算几何"就退化成单点判定 | AC-183 + `range.test.ts` 全量 |
| **K-02** | 星级系数二次相乘 | 技能新增 `computeSkillDamage`，极易顺手把 `starCoef` 再乘一次 | AC-105/181 + `damage.test.ts` |
| **K-03** | 同一能力多入口各写一套（升级曾只要 5 张牌） | v5 投喂有 **3 个入口**（字↔字拖、字→英雄拖、一键投入） | AC-174~177 必须**三条路径**各跑一遍，结果一致 |
| **K-04** | 多重集 key 不含长度 | 投喂不涉及配方，但交换后候选重算需保留 key 语义 | `recipe.test.ts` |
| **K-05** | 末波只看"队列空+无存活" | 击退/减速拉长战斗，BOSS 漏过仍可能误判通关 | `boss.test.ts` + AC-188 |
| **K-06** | 窄窗隐藏侧栏导致关键操作消失 | 投喂进度环、一键投入按钮在 XS 档必须在抽屉内可见 | AC-088 复跑 + 新增窄窗投喂链路 |
| **K-07** | 验收标准自相矛盾 | **AC-175 与 AC-174 算术冲突**（已按 X-v5-06 修口径） | 设计评审记录 |
| **K-08** | 数据约束生成期不校验 | 100 条 skill 组合/区间/DPS 预算必须构建期 fail-fast | V5-01~06 |
| **K-10** | 规则层不纯（Math.random/Date.now） | proc 掷骰必须走 `state.combatRngState`，不得 `Math.random()` | AC-184 的 RNG 状态断言 |
| **K-11** | 定步长/补帧 | 技能 4s 间隔用 tick（120），不得用秒浮点比较 | AC-188 |

### 12.2 新增风险

| 编号 | 风险 | 触发信号 | 对策 / 旋钮 |
|------|------|----------|-------------|
| R-v5-01 | **技能释放过稀**：灵力改 +2/命中后，单英雄约 50 次命中才放一次 | 单关技能 <2 次 | D-v5-06：改 命中 +3 / 击杀 +15（结构不变，只调常量） |
| R-v5-02 | 前 3 波过慢显拖沓 | AC-189 超 12% 或主观"慢" | DV-202：只保留波 1–2 为 0.65（改 `speedByWave` 数据，不动代码） |
| R-v5-03 | 字兵伤害占比被慢速推高（>25%） | AC-190 超限 | 先降 `SOLDIER_ATK_BY_LEVEL` 10%，再考虑降低字兵攻速；不动主角伤害 |
| R-v5-04 | 控制类特效"预算外"过强 | 玩家全程被自己控场"无脑"通关 | 免疫递增 + 同敌节流 + BOSS 抗性三重限制已经是硬约束；若仍过强，收紧 `proc` 上限到 0.25 |
| R-v5-05 | 交换被用于"刷射程"（同一英雄反复换格立即多吃目标） | 攻速异常提升 | 冷却记在英雄对象上（结构上不可能重置）；加一条"交换后本 tick 不触发攻击"（可选，D-v5-10） |
| R-v5-06 | 投喂不可撤销导致误操作（尤其 L4→L5 的 96 点） | 玩家投诉 | 一键投入与 ≥L4 投喂加二次确认；拖单张不加确认（可预期） |
| R-v5-07 | 100 条技能同质化（同类型主效果只有 1–2 种） | 体验重复 | 已有 42 组合；若不足，可在 `TYPE_MAINS` 扩充候选而不改结构 |
| R-v5-08 | 击退把敌人推出阻挡区导致漏怪 | 关 1–4 漏怪上升 | 属预期博弈（击退≠稳控）；若漏怪率 >10%，把 BOSS 击退抗性下放到"将"级（数据字段已支持按 tier 配置） |

---

## 13. 设计期新增默认值

> 编号 D-v5-xx，仅填补 PRD 空白；与 PRD 冲突时 PRD 优先。

| 编号 | 议题 | 默认值 |
|------|------|--------|
| D-v5-01 | 技能触发 | 恒 `trigger='spirit'`（灵力满自动），手动释放按钮保留但共享 4s 间隔 |
| D-v5-02 | 控制类预算 | 控制/资源类特效不计 DPS，改用"免疫递增 + 节流 + 参数区间"约束 |
| D-v5-03 | 易伤叠加 | `mark` 取最高不叠加（避免多英雄乘区爆炸） |
| D-v5-04 | 定身语义 | `root` = 100% 减速，且与 `stun` 共享硬控免疫计时 |
| D-v5-05 | 词条并入注册表 | `burn/defShred/block/groundAir` 进 effects.json（仅 weapon 池），统一"同 ID 取强" |
| D-v5-06 | 技能频率兜底 | 单关技能 <2 次 → 灵力改 命中 +3 / 击杀 +15 |
| D-v5-07 | 一键投入顺序 | 字匣优先、兵级升序、row/col 字典序；保证可复现 |
| D-v5-08 | 重复英雄 | 不做自动处理；候选列表标注"已有该英雄"，由玩家决定是否占格 |
| D-v5-09 | 投喂确认 | 拖单张不确认；一键投入与 L4→L5 加二次确认 |
| D-v5-10 | 交换锁 | 6 tick（180ms）；锁内两格不可作源；交换当 tick 不触发攻击（防刷射程） |
| D-v5-11 | 特效节流范围 | 只对武器特效计数；技能受 4s 间隔与免疫限制，不受 1s 节流 |
| D-v5-12 | 第二特效强度 | 专属第二效果按 50% 折算（概率与参数各半） |
| D-v5-13 | 速度基准口径 | `speedByWave` 是**绝对基准**（直接替换 0.75，不与之相乘）；波 ≥6 取 0.75；保留逐关覆写 |
| D-v5-14 | 技能 VFX | 同屏 ≤8，超出只保留命中环；不遮挡字形、不全屏闪白 |
| D-v5-15 | 修饰的数据表示 | 数据用 `effect id`（`"slow"`），显示串由 `名称+参数` 拼（PRD 示例 `"+slow20"` 只是显示） |
| D-v5-16 | 技能参数的补充字段 | 在 PRD 7 字段之外增加 `params{hits,jumps,amount,distance}`，因为段数/跳数/点数/击退距离无法由单一 `power` 表达 |

---

## 14. 交付物

| 文件 | 说明 |
|------|------|
| `docs/design-v5-delta.md` | 本文档（增量设计） |
| `docs/schema/effects.v5.schema.json` | 效果注册表 |
| `docs/schema/heroes.v5.delta.schema.json` | `skill` 字段增量 |
| `docs/schema/weapons.v5.delta.schema.json` | `effects[]` 字段增量 |
| `docs/schema/levels.v5.delta.schema.json` | `speedByWave` 字段增量 |
| `docs/types/game.v5.d.ts` | 增量 TypeScript 类型（合并进 `src/config/types.ts`） |
| `docs/data/skills-v5.csv` | 100 名英雄的技能配置种子（42 组合 / 单组合 ≤5 / 无"修饰=主效果"） |
| `docs/data/gen-skills-v5.py` | 生成器（可复跑，用于数据变更后回归） |



