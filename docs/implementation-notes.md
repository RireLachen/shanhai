# 《字镇山海》实现说明（v5）

> 依据：`docs/product-plan-v3.md`（PRD v3，130 条 AC）与 `docs/design-v3.md`（详细设计 v3，1742 行）；v4 见 `product-plan-v4-delta.md`，v5 见 `docs/design-v5-delta.md`（v5.1，61,369 字节）与 `product-plan-v5-delta.md`。
> 数据权威：`docs/data/*.csv` → `npm run gen:data` → `public/data/*.json`。
> 本文件记录：改动范围、关键实现决策、AC 对照、未完成项、资产清单、口径冲突裁决与待确认项。

## 0. 交付与验证摘要

| 项 | 命令 | 结果 |
|----|------|------|
| 开发服务器 | `npm run dev` | http://localhost:5173 |
| 单测 | `npm test` | 20 个文件 / **146 用例全绿**（v3 基线 88 + v4 字兵 9 + 镇字 11 + BOSS 曲线 2 + 阻挡死区 4 + v5 投喂 7 / 拖放 4 / 技能伤害 3 / 效果 11 / 集成 4 / 投喂三入口回归 2 / 渲染签名 1（旧 upgrade 9 例随 D-03 删除）） |
| 数据校验 | `npm run validate` | **V-01 ～ V-20 全绿 + V5-01 ～ V5-14 全绿** |
| 生产构建 | `npm run build` | 成功（JS 121.4 kB / CSS 37.1 kB，gzip 41.6 kB / 10.4 kB） |
| 类型检查 | `npm run typecheck` | 无错误 |
| 平衡模拟 | `npm run sim` | 第 1 关 **victory**（tick 8540，68 杀 / 6 漏，气运 20，3 英雄 / 2 星，技能 10 次，字兵占比 8.7%）——v5 口径，详见文末 §v5 |

浏览器实测（桌面 Chrome 1440×900 与 1366×768，CDP 驱动）：

- 菜单 → 选关（5 章页签 / 20 卡）→ 备战 → 战斗 → 布阵 → 合成「共工」→ 结算弹窗，全链路无控制台错误。
- 第 20 关 1366×768：网格 18×12 = 216 格、可布阵 48 格、单格 **45px**、`scrollHeight == innerHeight`（无页面滚动）。
- 祈字在击杀权重不足时被拒绝并给出中文提示；字牌点选/放置/熔解/洗牌/扩建按钮状态随资源变化。

## 0.5 v4 增量（2026-12-20，DV-125~168 / AC-131~168）

> 依据：`/trae/shared/.../zss-04-product-v2/product-plan-v4-delta.md`（v4.1）。本轮实现增量一（字兵）与增量二（镇字开格）；BOSS 数值另按用户 v4.2 指令处理，见文末。

### 0.5.1 交付与验证

| 项 | 命令 | 结果 |
|----|------|------|
| 单测 | `npm test` | **16 个文件 / 123 用例全绿**（基线 97 + 字兵 9 + 镇字 11 + BOSS 曲线 2 + 阻挡死区 4） |
| 数据校验 | `npm run validate` | **V-01 ～ V-20 全绿**（新增 V-16 字兵/镇字配置、V-17 初始格连通、V-18 场景字池、V-19 镇字波次、V-20 BOSS 血量曲线） |
| 类型检查 | `npm run typecheck` | 无错误 |
| 生产构建 | `npm run build` | 成功（JS 105.7 kB / CSS 36.4 kB） |
| 离线模拟 | `npm run sim` | 第 1 关 **victory**（v4.2 下调 BOSS 后；详见文末 §v4.2） |

### 0.5.2 改动文件与模块

| 层 | 文件 | 改动 |
|----|------|------|
| 配置 | `src/config/types.ts` | 新增 `SoldiersConfig/SealsConfig`；`SceneConfig.soldierChars/soldierTheme`；`LevelConfig.sealPityWeight`；`BattleState.sealUnlocked/seals/sealsEarned/sealPity/soldierCooldowns`；`BattleStats/BattleResult.soldierKills/soldierDamage`；Action `UNLOCK_CELL/UNLOCK_NEAREST`；4 个拒绝码；3 个 Fx 事件 |
| 配置 | `src/config/constants.ts` | 字兵参数、镇字掉率/保底/上限、`I=max(8,floor(0.3C))`、120 场景字偏旁表；删除全局 24 字池 |
| 配置 | `src/config/loader.ts`、`src/config/index.ts` | 载入 `soldiers.json/seals.json`；`ctx.soldierPoolFor(level)`（按 sceneId 派生） |
| 规则 | `src/rules/soldier.ts`（新增） | `resolveTileRole` / `soldierAtk` / `soldierCap` / `soldierCount` / `soldierParams` |
| 规则 | `src/rules/seals.ts`（新增） | 开放格集合、4-邻接候选、`canUnlockCell`、就近择位、掉落/保底、`sixthSealWave` |
| 规则 | `src/rules/damage.ts` | 抽出公式内核 `damageFromParts`；`computeSoldierDamage` 复用同一入口（无暴击/五行/破甲） |
| 模拟 | `src/sim/combat.ts` | 字兵攻击帧；`killEnemy` 记字兵击杀并独立结算镇字掉落 |
| 模拟 | `src/sim/step.ts` | 英雄循环后追加字兵攻击循环（1/30s 固定步长） |
| 状态 | `src/state/init.ts` | 镇字/字兵局内字段；按场景字池发牌；关 1 开局 ≥2 张普通字（DV-145） |
| 状态 | `src/state/reducer.ts` | 字兵上限、英雄字禁止就地合并、熔字仅字匣、镇字解锁动作、墨扩建跳过镇字格、结算字兵字段 |
| 渲染 | `src/render/battle.ts` | 四态格、字兵底牌/下横线/兵角标、`字兵 N/cap` 与 `镇字 N/6` 角标、就近开格、金色弧箭头、结算行 |
| 样式 | `src/styles/app.css` | 未开放/已开放/候选/已放字四态；候选 1.2s 呼吸；角标绝对定位（窄窗不依赖侧栏） |
| 数据 | `scripts/gen-data.ts` | 场景 12 字池；`soldiers.json/seals.json`；三层格子模型；中央锚点 + BFS 连通初始格；按 waves 实算镇字波次 |
| 数据 | `scripts/validate-data.ts` | V-08 恒等式、V-13 三池零交集、V-16~V-19 |
| 测试 | `tests/rules/soldier.test.ts`、`tests/rules/seals.test.ts`（新增） | 字兵 9 例 + 镇字 11 例 |

### 0.5.3 20 关开格表（实际落地值）

`I = max(8, floor(0.3C))`、`S = 6`、`M = C − I − 6`，墨三段 60/110/180；生成器按 `a=floor(M/3)`、`b=floor((M−a)/2)`、`c` 取余分配。

| 关 | C | I | 墨三段 | ΣM | S | I+ΣM+S |
|----|---|---|--------|----|---|-------|
| 1 | 20 | 8 | 2/2/2 | 6 | 6 | 20 |
| 2 | 22 | 8 | 2/3/3 | 8 | 6 | 22 |
| 3 | 24 | 8 | 3/3/4 | 10 | 6 | 24 |
| 4 | 26 | 8 | 4/4/4 | 12 | 6 | 26 |
| 5 | 28 | 8 | 4/5/5 | 14 | 6 | 28 |
| 6 | 30 | 9 | 5/5/5 | 15 | 6 | 30 |
| 7 | 32 | 9 | 5/6/6 | 17 | 6 | 32 |
| 8 | 33 | 9 | 6/6/6 | 18 | 6 | 33 |
| 9 | 34 | 10 | 6/6/6 | 18 | 6 | 34 |
| 10 | 36 | 10 | 6/7/7 | 20 | 6 | 36 |
| 11 | 38 | 11 | 7/7/7 | 21 | 6 | 38 |
| 12 | 39 | 11 | 7/7/8 | 22 | 6 | 39 |
| 13 | 40 | 12 | 7/7/8 | 22 | 6 | 40 |
| 14 | 42 | 12 | 8/8/8 | 24 | 6 | 42 |
| 15 | 43 | 12 | 8/8/9 | 25 | 6 | 43 |
| 16 | 44 | 13 | 8/8/9 | 25 | 6 | 44 |
| 17 | 44 | 13 | 8/8/9 | 25 | 6 | 44 |
| 18 | 46 | 13 | 9/9/9 | 27 | 6 | 46 |
| 19 | 47 | 14 | 9/9/9 | 27 | 6 | 47 |
| 20 | 48 | 14 | 9/9/10 | 28 | 6 | 48 |

### 0.5.4 第 6 个镇字到手波次（按 waves.json 实算，仅计保底）

关 1 = **波 5**（目标 ≤7）；关 2–4 = 波 6；关 5–12 = 波 5；关 13–20 = 波 4。关 10/15/20 分别为 **5 / 4 / 4**，均满足 AC-168 的 ≤6；因此 20 关保底权重全部保持 6（无需下调到 5）。完整 20 行由 `npm run validate` 的 V-19 打印。

### 0.5.5 关键实现口径

1. **落子身份**：`resolveTileRole(char, level)` 只按「是否属于本关 sceneId 的 12 字池」判定；英雄字与普通字零交集，因此英雄字单摆永远不会进入字兵循环（AC-132）。
2. **字兵攻击**：复用 `selectTargets` 与射程预计算；伤害走 `damageFromParts`（唯一公式内核），参数固定 0.75 / 0.9 / 单体 / 物理 / 不可对空 / 破甲 0 / 无暴击 / 五行 1.0。击杀同样推进祈字并独立结算镇字。
3. **上限**：`min(6, 已开放格 − 4)`。关 1 初始 8 格 → 4；开放 ≥10 格后为 6。超限落子拒绝且字牌留在字匣。
4. **合并/熔字**：阵台就地合并只允许普通字（字兵）；英雄字提示回字匣。熔字只能从字匣发起，阵台字兵须先取回。
5. **格子开放**：已开放 = `unlockOrder` 前缀 ∪ `sealUnlocked`；墨扩建按 `unlockOrder` 批量推进，遇到已被镇字提前开掉的格只推进前缀、不重复计数，因此 `openCellCount ≤ C`（AC-163）。
6. **镇字**：独立计数，不入字匣、不生成字牌、不可熔/当兵/入配方/无兵级；掉落与祈字计数互不读取；满 6 个后停止掉落且不折墨。解锁必须与已开放格 4-邻接，玩家点选；「就近」按 `distToPath` 再按 `unlockOrder` 择位。
7. **生成器连通初始格**：通道两侧 run 以阵台中央列为锚点（相邻通道的贴路行纵向重叠），再按「交叉火力优先、贴路优先」BFS 生长前 I 格；validate 断言 4-邻接连通、≥70% 可攻击、≥1 交叉火力格。
8. **存档不变**：`schemaVersion` 仍为 3；镇字、已开格、字兵冷却均为局内状态，重开清零（AC-164）。

### 0.5.6 AC-131~168 可验证性

| AC 组 | 状态 | 证据 |
|-------|------|------|
| AC-131/132/133/134/136/141/142/144 | **可自动验证（已覆盖）** | `tests/rules/soldier.test.ts`、`tests/rules/damage.test.ts` |
| AC-135（无武器入口） | 代码级可验证 | 字兵不进入 `heroes`，无装备入口/不占携带 |
| AC-137（字兵上限） | **可自动验证（已覆盖）** | 关 1 第 5 张被拒 + `soldierCap` 用例 |
| AC-138/139/140（场景池/零交集/不阻断连通） | 数据与单测可验证 | `seals.test.ts` 字池用例、V-13、既有 recipe 用例 |
| AC-143/148/167（视觉/结算） | 需人工或截图比对 | 四态与字兵视觉已实现；结算页已加字兵行 |
| AC-145（动效开关伤害一致） | 公式与既有集成用例可验证 | 字兵走同一 tick 结算，fx 只写不读 |
| AC-146/147（伤害占比/纯兵流） | 需实机平衡回归 | BOSS 曲线已在 v4.2 单独处理；字兵占比仍需真人/E2E 采样 |
| AC-149（关 1 ≥2 普通字） | 代码可验证 | `init.ts` 教学保底 |
| AC-150/151/155/156/157/158/159/160/163/164/166 | **可自动验证或代码级验证** | `seals.test.ts` 解锁/上限/字匣/扩建用例；UI 窄窗不依赖侧栏 |
| AC-152/153/154（掉率统计） | 单测覆盖判定逻辑；统计采样需脚本 | `rollSealDrop` 用例 |
| AC-161/162 | **validate 全绿** | V-08 / V-17 |
| AC-165 | 需 50 次标准脚本回归 | 本轮不跑（平衡项） |
| AC-168 | **validate 打印 20 关真实值** | V-19：关 1 波 5、关 10/15/20 波 5/4/4 |

## 1. 改动范围（v1 基座 → v3）

按设计 §2 复用/重写清单演进，未从零重写。

**复用（小改）**：`rules/board.ts`（封印判定改为 tick 制）、`rules/targeting.ts`、`rules/range.ts`（弧长区间二分，沿用 v1 思路）、`sim/step.ts` 十二阶段骨架、`render/dom.ts`、`state/reducer.ts` 的 Action 分发骨架、`persist/save.ts` 的 localStorage 封装。

**重写/新增**：

| 层 | 文件 | 说明 |
|----|------|------|
| 配置 | `src/config/types.ts` | 由 `docs/types/game.v3.d.ts` 扩展：BattleState 增 `tiles/unlockedCount/expandStage/matchSelection/heroPoolIds`，HeroRuntime 增 `stopUntilTick`，BattleStats 增 `goldEarned/damageDealt`，Action 增 10 个 |
| 配置 | `src/config/constants.ts` | DV-69～124 + D-01～D-40 全部默认值、24 字普通池、偏旁表 |
| 配置 | `src/config/index.ts` | GameContext：索引、覆盖率缓存、按关配方索引缓存、按关抽样 |
| 数据 | `scripts/gen-data.ts` | CSV → 6 份 JSON：100 英雄 / 142 武器 / 27 敌人 / 10 场景（A/B）/ 20 关通道地图（中部蛇形等距 2 + 两侧夹道可布阵格） |
| 数据 | `scripts/validate-data.ts` | 极简 JSON Schema 子集校验器 + V-01～V-15 |
| 规则 | `rules/recipe.ts` | 多重集 key（含长度）、2–5 字连通子集枚举、剂量剪枝、每英雄一个代表子集、≤3 候选 |
| 规则 | `rules/damage.ts` | 伤害唯一入口：`类型基础ATK × 品阶 × 星级 × 武器`，克制/五行先乘后裁 [0.64,1.56]，护甲 `armor/(armor+200)`，破甲连乘 ≤0.8 |
| 规则 | `rules/draw.ts` | 一次 6 字、双向保底（每 5 次至少 1 缺口字 / 连续 3 次无进展第 4 次强制）、单批同字 ≤2 |
| 规则 | `rules/loadout.ts`、`rules/weapon.ts` | 携带 ≤6、类型硬映射、专属不可转移、占用互斥、战斗中锁定；词条 DSL 解析 |
| 规则 | `rules/sampling.ts` | 体系池 + 品阶配额 5/3/2/0，硬约束去重/本章/配额，软约束共享字 |
| 规则 | `rules/boss.ts`、`rules/skills.ts`、`rules/tileUpgrade.ts`、`rules/merge.ts`、`rules/economy.ts` | T1–T4 模板、4 技能模板、字级 1–5 材料 1/2/3/4、将星 1–5、经济 |
| 状态 | `state/init.ts`、`state/candidates.ts` | 开局铺格 + 初始 6 字（保底含 2 组两字配方，避免无击杀死局）；候选签名与重算 |
| 模拟 | `sim/combat.ts`、`sim/step.ts` | 攻击帧即时结算、T3 反震（远程 ×0.7 + 停火 0.4s）、光环辅助（攻速/减速/回灵）、击杀权重 → 祈字充能 |
| 渲染 | `render/screens.ts`、`render/battle.ts`、`render/svg.ts`、`render/labels.ts` | 5 屏 + 阵台/Canvas/弹窗/教程/FX；程序化头像；图标 CSS 背景定位 |
| 存档 | `persist/save.ts` | `zss.save.v3` + `zss.loadout.v3`；旧档 `schemaVersion ≠ 3` 重置并 toast 提示 |
| 入口 | `src/app/main.ts` | boot、dispatch、RAF（1/30s、单帧 ≤5 步、dt ≤0.25s）、键盘快捷键 |
| 样式 | `src/styles/tokens.css`、`app.css` | UX design tokens + 全量界面样式，五档响应式 |

## 2. 关键实现决策

1. **伤害唯一入口**：`rules/damage.ts#computeDamage`。`atkFinal = 类型基础ATK × 品阶系数 × (1+0.25×(star−1)) × 武器倍率`，星级只出现一次；克制/五行在入口内先乘后裁剪；暴击 5%/1.5× 由注入的 RNG 决定。
2. **射程**：`rules/range.ts` 按「格 × 路径段 × 射程桶（0.05 量化）」预计算弧长区间，运行时对桶区间二分；同一格支持多段不连续区间（交叉火力），交叉点 = 合并后间隔 ≥0.5 的区间数。
3. **配方**：key = `长度|排序字`，多重集相等；DFS 枚举连通子集 + 剂量剪枝（超配方的字不再深入），每英雄仅保留一个代表子集，最多 3 候选；索引**按关**构建，未抽中英雄不可合成。
4. **固定步长**：`sim/step.ts` 十二阶段；渲染只读快照；`advance` 单帧最多 5 步、dt 截断 0.25s。
5. **动效不参与判定**：攻击在 `sim/combat.ts` 内完成伤害与状态结算后才写 `state.fx`；渲染层按 `settings.effect` 决定是否绘制。开/关动效对伤害总量无影响（集成用例 + 同一 tick 快照验证）。
6. **偏旁优先级**（PRD §7.3）：`hero.glyph` → 武器类默认偏旁（刂/斤/弓/矛/玉/音/皿）→ 空手「手」；AOE=溅射碎片、穿透=笔画条、暴击=朱砂 +1.3×。
7. **地图生成（v3.1）**：等距 2 的蛇形折线整条居中到阵台中部（通道线 y∈[1,rows−1]），末段裁剪到 CSV 的 `routeLen`（容差 ±5%）；可布阵格只取水平通道段上/下两行、格心落在段内，按通道段分配容量并两侧各铺连续段，保证贴路率 100%、双侧夹道、无死格。
8. **BOSS**：末波仅 1 个 BOSS 组；章节 BOSS（4/8/12/16/20 关）双模板 + 血量 ×1.6（基础 14400 vs 9000）。
9. **存档**：`saveSeed` 固定 + 每关 `levelSeeds` 首次进入写入 → 同关重开阵容不变（AC-79/130）；携带栏单独 key，跨关/跨会话持久。

## 3. AC 对照（按模块归并）

### 3.1 v3 修改的 v2 条目（14 条）

| AC | 结论 | 说明 |
|----|------|------|
| AC-02 | PASS | 选关为 5 章页签 + 20 卡；卡含缩略图、波数、已获星；未解锁置灰不可点 |
| AC-03 | PASS | 关 1 HUD：气运 30 / 墨 0 / 波次 1/8 / 祈字 0/8；网格 14×9；初始解锁 20 格（实测一致） |
| AC-11 | PASS | 合成即空手（"空手"标记，ATK ×0.5） |
| AC-12 | PASS | 英雄浮层：类型、将星、装备态、武器名/类、射程/攻速/目标数/对空/破甲 |
| AC-19 | PASS | 结算页：星级、气运、击杀、祈字、合成/升级、用时、本关新武器 |
| AC-27 | PASS | 刷新后星数/武器/章节/seed 全部保留 |
| AC-42 | PASS | 20 关网格/可布阵/路线两两不同（V-10 校验） |
| AC-43 | PASS | 20 张背景两两不同（V-12 比对文件哈希） |
| AC-75 | PASS | 7 类武器射程/目标数/对空/破甲/伤害类型两两可区分 |
| AC-76 | PASS | 悬停武器显示名称/类/品阶/可装类型；专属显示所属英雄 |
| AC-78 | PASS | 备战页 10 名英雄，含类型标签与可装武器类 |
| AC-79 | PASS | 同关 seed 固定，重载阵容一致（`levelSeeds` 写入存档） |
| AC-80 | PASS | 配额 5/3/2/0 → 4/3/2/1 → 3/3/2/2（V-14/V-15） |
| AC-88 | PASS | 767px 以下仍可完成「合成 → 装备 → 攻击」（单元格 40px、面板折叠） |

### 3.2 v3 新增条目（AC-89 ～ AC-130）

| AC | 结论 | 说明 |
|----|------|------|
| 89 类型标签 | PASS | 英雄卡/详情/图鉴显示六类型，与 3.4 映射一致 |
| 90 类型克制 | PASS | 克制 ×1.25 / 被克 ×0.8（单测覆盖 6×6） |
| 91 敌方类型覆盖 | PASS | 兵将覆盖 melee/pierce/guard/caster，BOSS 追加 guard；辅助型敌方未出（PRD 允许仅 BOSS 可有，本版无辅助 BOSS） |
| 92 类型硬映射拒绝 | PASS | 术法 + 刀剑被拒，按钮灰显 + 中文提示 |
| 93 初始 6 件 | PASS | 桃木剑/铁斧/猎弓/木枪/玉如意/竹笛，无重器（V-06） |
| 94 第 7 件拒绝 | PASS | 携带栏锁定 6 且提示「最多携带 6 件」 |
| 95 携带不耗墨 | PASS | 选择/更换只改草稿，不动 gold |
| 96 战斗中不可选未携带 | PASS | 武器选择器只读 `loadout.carried` |
| 97 空手 ×0.5 / 不可对空 | PASS | `emptyHandParams`：atkMul 0.5、antiAir false |
| 98 首通关 2 得木盾 | PASS | 关 2 首通产出 `木盾（重器·凡品）`，6 → 7（V-07） |
| 99 跨关持久 | PASS | `zss.loadout.v3` 持久化携带；已拥有武器在关 3 可携带 |
| 100 不重复发 | PASS | 首通判定 `!clearedLevels.includes(level)`，不重复追加 |
| 101 装备成功 | PASS | 英雄格显示武器图标，数值按 5.3 公式 |
| 102 占用互斥 | PASS | 同武器不可给第二名英雄 |
| 103 卸下再装 | PASS | 卸下 → 甲空手、乙获武器 |
| 104 专属不可转移 | PASS | 校验 `ownerHeroId`，拒绝并提示 |
| 105 孙悟空数值 | PASS | 实算 **127.24**（52×1.35×1.25×1.45），±0.5 内 |
| 106 挥动动作 | PASS | 每次攻击写 `swing` FX，按武器类绘制位移/旋转 |
| 107 金印 + 头像常驻 | PASS（头像为程序化） | 4→5 星播 0.6s 金印；5★ 头像常驻英雄格右上角 |
| 108 24px 头像可辨识 | 部分 | 程序化 SVG 按体系/品阶配色 + 朱砂点，抽查可辨但精细度低于位图（待补 100 张头像） |
| 109 L5 偏旁徽记 | 部分 | 字牌 L5 右上角朱砂徽记：普通字池 24 字有偏旁表，英雄字回退「满」印（完整偏旁表待补） |
| 110 偏旁飞出/收回 | PASS | 270ms 飞出→命中→收回；偏旁按 glyph → 武器类 → 手 |
| 111 ≤300ms | PASS | 270ms；命中数字在同一 tick 入队 |
| 112 动效开关伤害一致 | PASS | 集成用例：同 seed 同阵容开/关动效，伤害总量逐 tick 相等 |
| 113 同屏 ≤60 | PASS | 渲染层 `radicalCount >= 60` 直接跳过飞行体，不影响伤害 |
| 114 暴击表现 | PASS | 朱砂 `#C2452F` + 1.3× 放大 |
| 115 逐关/逐章解锁 | PASS | 通关写入 `unlockedLevels` 与 `chapterCleared` |
| 116 末波仅 BOSS | PASS | V-09 校验每关末波 groups 仅 1 个 BOSS |
| 117 BOSS 名号 | PASS | 20 个名号互不相同、主体 2–4 字，Canvas 以组合字绘制 |
| 118 章节 BOSS | PASS | 4/8/12/16/20 关双模板 + 血量 ×1.6（V-09） |
| 119 背景两两不同 | PASS | 40 个 webp（20 关 × 2 尺寸）文件哈希互异（V-12） |
| 120 scenes 配置 | PASS | 10 场景，含 bgImage、palette、中英提示词与 negative |
| 121 网格/容量 | PASS | 全部 ≤18×12、容量 ≤48、容量 = 初始 + Σ扩建（V-08） |
| 122 波数序列 | PASS | 8,8,9,9,10,10,11,11,12,12,13,13,13,14,14,14,15,15,15,15（V-09） |
| 123 抽样配额 | 部分 | 实测 **200 seed × 20 关**（V-15 要求 200）；未跑满 AC 字面 1000 次 |
| 124 关 20 规格 | PASS | 18×12、可布阵 48、路线长 112、无越界/重叠（V-10） |
| 125 1366×768 适配 | PASS | 实测单格 45px、无滚动条、战场完整可见 |
| 126 体系来源 | PASS | 关 1–4 仅洪荒 20 名、第五章仅天庭幽冥（V-15） |
| 127 刷新保留星数 | PASS | `levelStars` 持久化，未通关仍锁定 |
| 128 武器库持久 | PASS | `ownedWeapons` 顺序稳定、无重复 |
| 129 旧档重置提示 | PASS | `schemaVersion ≠ 3` → 重置并 toast「检测到旧版本存档，已重置为 v3 存档」 |
| 130 levelSeeds | PASS | 首次进关写入；同关重开阵容不变、跨关不同 |

### 3.3 v2 基线 AC-01 ～ AC-88（未在 v3 修改的部分）

由 v1 可运行基座迁移并保留（阵台布阵、相邻连字、字匣 12、祈字门槛、字级/将星、扩建、洗牌、漏怪扣气运、结算、教程等）。QA 复测已逐条执行 74 条基线（详见 §3.4），其中 AC-64 / AC-81 / AC-83 三条缺陷已修复并补回归用例。

### 3.4 QA 复测 11 条 FAIL 的修复（D-01 ～ D-13）

| 缺陷 / AC | 根因 | 修法 | 验证 |
|---|---|---|---|
| D-01 / AC-64 字级材料曲线 | `MERGE_TILES` 只传 1 张材料；`PLACE_TILE` 同字叠放直接 +1 级且只耗 1 张 | 新增 `upgradeMaterials()` 汇总同字同级牌（字匣 + 阵台），两条路径统一调用 `upgradeTile()`，材料数 = 当前兵级（1/2/3/4）；不足时 toast 提示「升级到 L(n+1) 需 N 张 L(n)「字」作材料，当前 M 张」 | `tests/regression/qa-fixes.test.ts`：3 张 L2 → 1 张 L3 消耗 2 张；2 张不足被拒；阵台拖拽同语义；两条路径产出等价；L5 累计 120 张 L1 |
| D-02 / AC-83 紧急祈字 | `EMERGENCY_DRAW` 循环抽 2 批 ×6 | 改为单批 `drawBatch`，+6 张；字匣容量判定同步改为 `+6` | 回归用例：墨 200→140、字匣 +6、第 3 次 `EMERGENCY_CAP` |
| D-03 / AC-81 山海零共享字 | 山海 20 名配方字两两不重复，软约束恒不可满足 | 调整 CSV：青鸟 → **青狐**（`青+狐`），与九尾狐共享「狐」；重跑 `gen:data` + `validate` | 关 5–8 × 200 seed 无共享字 = 0；全套 1000 seed 复核失败率 0/1000 |
| D-04 / AC-49 BOSS 漏过通关 | 末波结束条件只看「队列空 + 无存活」 | `BattleState.bossLeaked` 标记：BOSS 本体漏过时置位；末波结算改为 `bossLeaked ? defeat : victory`，失败弹窗文案区分「关底 BOSS 冲破山门」 | 回归用例：BOSS 漏过 → 气运 −10 且 phase=defeat；BOSS 被击杀 → victory 且气运不减 |
| D-05 / AC-06 「成」按钮 | 仅候选行可点 | 每个候选增加「成」按钮 + 「预计将星 N」文案；候选格加 `.cand-hl` 金线高亮 | E2E：按钮文本「成」、文案「预计将星 1 · 近战」、高亮格 2 |
| D-06 / AC-76 武器详情 | 无 title/浮层 | 新增 `weaponTooltip()`：名称 / 品阶 / 武器类 / 可装备类型 / 专属主人；备战页与战斗内武器选择均挂 `title`，并显式显示「可装：近战型」 | E2E：title「桃木剑\n凡品 · 刀剑\n可装备：近战型」 |
| D-07 / AC-19 结算字段 | 缺气运与合成/升级 | `BattleResult` 增加 `merges/upgrades`；结算弹窗增加「气运」「合成 / 升级」两行 | 代码路径 + `resultOf` 字段 |
| D-08 / AC-12 破甲 | 浮层未渲染 | 英雄浮层增加「破甲 N%」（`effectiveArmorPen`，含术法型 30% 与本命武器） | E2E：英雄详情含「破甲 0%」（空手） |
| D-09 / AC-40 悬停射程 | 无 hover 逻辑 | 阵台新增 `.hover` 画布：悬停可布阵格时按覆盖率表取最接近 2.0 的射程桶，绘制全部可攻击弧段（支持多段不连续） | E2E：悬停后 hover 画布非透明像素 6003 |
| D-10 / AC-36 敌人呈现 | 实心圆盘 + 无描边 | 改为纯文字名号：`700` 字重 + 1px `strokeText` 墨描边 + 文字填充（BOSS 朱、将泥金、兵纸白）；状态改用文字下方短线；贴边时名号与血条夹在阵台内 | 截图复核：无圆点/色块 |
| D-11 / AC-78 可装武器类 | 英雄卡缺字段 | `heroChip` 增加「可装 刀剑 / 斧锤」文本与 `title` | E2E：「共工 凡 近战 · 可装 刀剑 / 斧锤」 |
| D-12 / AC-91 类型不可见 | canvas 无 DOM | 新增 `.enemy-tip` 浮层：悬停敌人显示「名号 · 类型 · 兵/将/BOSS · 气血 · 护甲/法抗」 | E2E：「妖 · 近战 · 兵 · 气血 140/140 · 护甲 0 · 法抗 0」 |
| D-13 术语 | 与 PRD 词表分叉 | `CLASS_LABEL` 改为 刀剑/斧锤/弓弩/枪矛/法器/音律/重器；`RARITY_LABEL` 改为 凡品/灵品/仙品/神品/专属 | 界面/图鉴/详情统一 |
| D-14 / AC-88 窄窗无法成字 | `@media (max-width:1279px)` 隐藏 `.side`，候选与「成」只在侧栏；阵台操作面板无连字入口 | 新增窄窗候选浮层 `.narrow-cands`（阵台底部，仅 ≤1279px 显示）：与侧栏共用同一 `paintCandidates()` 与 `CHOOSE_CANDIDATE` 动作，紧凑行含「名号 ★ 将星 N · 类型 + 成」；候选为空自动收起；宽屏 `display:none` 保持原行为 | E2E：768×1024 与 1024×768 各「放 6 字 → 浮层出现 2 条候选 → 点成 → 生成 1 名英雄」；`scrollWidth/Height == innerWidth/Height`；1440×900 侧栏可见、浮层 `display:none`；单测覆盖同动作建英雄 |

## 4. 未完成项与降级（如实）

| 项 | 状态 | 说明 |
|----|------|------|
| 音效 | 未实现 | 存档保留 `settings.sound` 字段，无音频资源与播放逻辑 |
| 100 张英雄头像 | 降级 | 程序化 SVG（体系色 + 轮廓 + 朱砂点），非 UX 位图 |
| 142 件武器图标 | 降级 | 共用 UX 的 7 类矢量图标（按武器类定位），非每件独立 |
| 20 张背景 | 部分降级 | A 变体为 AI 生成原图；B 变体由 A 调色生成（非独立出图） |
| L5 偏旁徽记 | 部分 | 仅普通字池 24 字有偏旁表，英雄字回退「满」印 |
| 24px 头像辨识度 | 偏弱 | 见 AC-108 |
| 抽样压测次数 | 200 次 | AC-123 字面为 1000 次；V-15 要求 200 次 |
| 框选匹配 | 简化 | 以 Shift + 点击多选格实现选区（AC-72/73 行为可用，交互形式不同） |
| 熔解入口 | 简化 | 允许阵上字牌直接熔解（设计建议先取回字匣） |
| 音效/移动端手势 | 未实现 | 响应式布局具备五档断点，无专门触屏手势（点击/拖拽均可） |
| 音频与音效开关 | 未实现 | 同上 |

## 5. 口径冲突与裁决记录

| 编号 | 冲突 | 处理 |
|------|------|------|
| C-1 | 设计 §2.0 称 enemies「30（兵将 10 + BOSS 20）」；PRD 3.3 与 §2.4.1 为 10 种敌人（4 兵 + 3 将 + 3 BOSS）+ 20 个关底 BOSS = 27 | **按 PRD 实现 27 条**，并把 schema `minItems/maxItems` 修正为 27、`name.maxLength` 放宽到 8（BOSS 名含「·」） |
| C-2 | AC-117「BOSS 名号 2–4 字」与数据中「阎罗王·判笔」等含「·」的名号 | 以「·」前主体计 2–4 字校验，Canvas 组合字整体绘制 |
| C-3 | AC-22「关 1 扩建 20→24」与 §8.2「关 1 容量 = 初始 20」 | 关 1 不设扩建段（容量 20），AC-22 改在关 2 验证 20→22（成本 60），编号保留 |
| C-4 | 设计 §7.1 曾把动效不变量写成 AC-108 | 以 **AC-112** 为动效不变量用例，AC-108 仍按头像辨识执行 |
| C-5 | 英雄五行属性 CSV 未给 | 按索引循环赋予（金木水火土），并在本节登记为实现默认 |
| C-6 | weapons.affix DSL 多词条用 `;` 分隔、参数为字母（如 `critRate`） | schema pattern 放宽；解析器支持多词条 |
| C-7 | 通用武器 CSV 带 `obtainNote`、`unlockLevel` 含字符串 `initial` | 生成器丢弃 `obtainNote`、`initial` 视为 `null` |
| C-8 | BOSS id 含 `-` 不符合 `^[a-z][a-z0-9_]*$` | 统一改为 `boss_1` … `boss_20` |
| C-9 | scene.myth 出现枚举外「天庭」 | 映射为「天庭幽冥」 |
| C-10 | levels 需要 CSV 的血量成长系数 | schema 增加实现字段 `hpScale`（关 1 = 1，逐关 ×1.15，即 1/1.15/1.32/…/14.23） |

## 6. 待用户确认

已在实现中执行的 4 项默认（设计 §0.2 裁决，非阻塞）：

1. T3 反弹 = 远程伤害 ×0.7 + 该英雄停火 0.4s。
2. 辅助治疗 = 光环（攻速 +15% / 范围内敌人减速 / 每 2s 回灵 +1）。
3. 空中单位启用（魑 `airborne`），空手与近战默认不可对空。
4. 英雄字可熔解，+6 墨。

仍需用户拍板（不阻塞当前版本）：

- **Q1 敌人库口径**：27（PRD，已实现）vs 30（设计 §2.0）。建议维持 PRD 27，或由设计方补 3 条敌人数据后重跑 `npm run gen:data` + `npm run validate`。
- **Q2 英雄五行属性**：当前按索引循环（C-5）。若需剧情化分配，请在 CSV 增列 `element` 后重新生成。
- **Q3 B 变体背景**：现为 A 变体调色。若要求独立构图，需要二次出图（20 张额度相关，未重试）。
- **Q4 头像/武器图标位图化**：是否需要按 UX 提示词出 100 张头像与 142 件武器图标（当前程序化兜底）。

## 7. 资产清单

| 资产 | 路径 | 数量 | 来源 |
|------|------|------|------|
| 关卡背景（2560） | `public/assets/bg/scXX_[AB].webp` | 20 | AI 生成 A + 调色 B，裁剪水印、压暗 |
| 关卡背景（1280） | `public/assets/bg/scXX_[AB]_1280.webp` | 20 | 由 2560 缩放 |
| 背景源图 | `art/base/sc01..sc10.jpg` | 10 | AI 生成原图（2560×1440） |
| 类型图标 | `public/assets/icons/type-icons.svg` | 6 枚（12px 栅格） | UX 矢量精灵图 |
| 武器类图标 | `public/assets/icons/weapon-icons.svg` | 7 枚（64px 栅格） | UX 矢量精灵图 |
| 克制环 | `public/assets/icons/type-ring.svg` | 1 | UX 矢量 |
| 英雄头像 | 运行时生成 | 100 | 程序化 SVG（**待补位图**） |
| 武器图标 | 复用 7 类 | 142 | **待补逐件图标** |
| 音效 | — | 0 | **未实现** |
| 场景提示词 | `public/data/scenes.json` | 10×（中/英/negative） | 设计 §8.4 + UX 提示词 JSON |

背景生成异常处理：本轮生成顺利完成，未触发额度/计费异常；按要求未做任何重试。

## 8. 自测覆盖

- **规则/回归单测（119 条）**：range、recipe、damage、draw、upgrade、weapon、loadout、economy、targeting、boss、sampling、QA 回归、soldier（字兵攻击/上限/合并）、seals（镇字掉落/解锁/字池）、boss-curve（关 1 上限、20 关单调与只降不升）、block-deadzone（守护/持盾/关 9 波 1）。
- **集成（4 条）**：固定种子逐 tick 复现、动效开关伤害总量一致、波次推进、攻击帧即时结算。
- **数据校验**：V-01～V-20，含 200 seed × 20 关抽样、20 关通道双侧审计、三层格子恒等式、镇字波次与 BOSS 血量曲线。
- **浏览器自测**：菜单/选关/备战/战斗/布阵/合成/结算；1440×900 与 1366×768 两档；第 20 关 216 格 / 48 可布阵 / 45px；控制台无错误。

复现：

```bash
npm ci
npm test
npm run validate
npm run build
npm run dev     # http://localhost:5173
```

## v3.1 变更（通道地图 + 攻击者降速）

### v3.1.1 路线几何：从「贴边折返」改为「中部穿行通道」

- `scripts/gen-data.ts::genRoute`：仍按关卡目标路线长求折返段数 k（`k×cols + 2×(k−1) − trim`），但折返线不再从 `y=0` 起算，而是整条折返带**垂直居中**到阵台中部：`shift = clamp(floor((rows − span)/2), 1, rows−1−span)`。结果所有水平通道线 `y ∈ [1, rows−1]`，上、下两侧各至少一行字格（关 1–4：y=1/3/5/7；关 20：y=1/3/5/7/9/11）。
- 折返带统一等距 2，相邻通道线之间正好夹一行字格；长度差额由末段裁剪吸收。关 14/17 因 `rows−2` 约束，路线实际长比 CSV 目标短 1 格 / 2 格（98 vs 100），仍在 V-10 的 ±5% 容差内（关 17 偏差 2%）。
- 左右折返段仍在阵台边缘（`x=0` / `x=cols`），作为通道端头；水平通道段的两侧全部是字格行。
- 影响关卡：**20/20 全部重生成**（`public/data/levels.json`），其余 5 份 JSON 未变。

### v3.1.2 可布阵格：两侧夹道

`pickBuildable` 改为通道口径：

1. 只取**水平通道段的上/下两行**（`y−1` / `y`），且格心必须落在该段 x 区间内 → 每个可布阵格到路线距离恒为 0.5，0.75 近战射程必然有覆盖（关 1 无死格、贴路率 100%）。
2. 容量先按通道段均分（每段至少上、下各 1 格），余量轮流补足；同段上/下两侧各取一段连续格（可连字），两侧起点沿列向错开，相邻段起点沿走廊方向错开。
3. `unlockOrder` 按通道段轮转（每段先上后下），初始解锁的 20 格即覆盖所有通道的两侧。

### v3.1.3 射程/覆盖率口径（V-10 重校准）

`src/rules/range.ts` 新增纯函数 `channelLanes / flankAudit / channelStats`：逐条水平通道段统计上（`y−1`）、下（`y`）两侧的可布阵格数、0.75 射程对该段弧长的覆盖（区间求交+合并）。V-10 与单测改为以下口径（依据：通道图里所有可布阵格都贴路，旧「70% 格覆盖 ≥2 弧长」恒为 100%，不再有区分度）：

| 指标 | 新口径 | 20 关实测 |
|------|--------|-----------|
| 死格 | = 0 | 0 |
| 贴路率 | 可布阵格中 `distToPath ≤ 0.75` 占比 = 100% | 100% |
| 双侧通道率 | 每条水平通道段上、下两侧都有可攻击格 | 100%（4–6 条/关） |
| 单侧最少格数 | ≥ 2 | 2–5 |
| 单侧弧长占比 | 上/下侧覆盖弧长 ÷ 通道总长 ≥ 12% | 16.3%–27.2% |
| 覆盖率 | 格对 2.0 射程覆盖弧长 ≥ 2 的占比 ≥ 95%（原 70%） | 100% |
| 交叉火力点 | ≥ 容量 × 50%（原固定 ≥2） | 60%–80% 容量 |

单侧弧长占比受容量限制：关 1 只有 20 格覆盖 4 条通道 × 2 侧（总长 144），近战每格仅覆盖约 1.1 弧长，理论上限约 15%；实测 16%–27%（远程格与折返端头重叠会略高）。门槛取 12% 留出余量。

### v3.1.4 攻击者降速

- `src/config/constants.ts` 新增 `ENEMY_SPEED_BASE_MUL = 0.75`；`rules/damage.ts::enemySpeed` 唯一入口改为 `基础移速 × 0.75 × 关卡 speedFactor × 波次成长(≤1.6×)`。波次加成 `+3%/波` 与上限 1.6× 保留。
- 典型值（关卡 speedFactor=1）：妖 2.2 → 1.65；焰 3.6 → 2.7；甲 1.6 → 1.2；将 1.8 → 1.35；关底 BOSS 1.0 → 0.75。
- 关 1（speedFactor 1.014，BOSS 波 1.21×）：BOSS 1.227 → 0.921 格/秒，穿行 58 格由 47.3s 延长到 63.1s（+33% 输出窗口）；首波小妖走完第一条通道（14 格）由 11.4s → 15.3s，开局布阵时间明显变宽，未出现长时间空场。

### v3.1.5 可通关性复核（重要：基线遗留问题）

`npm run sim` 在同一机器人下对比：

| 版本 | 移速 | 结果 | tick | 杀 / 漏 | 气运 |
|------|------|------|------|---------|------|
| v3 原地图（基线） | ×1.00 | **defeat**（BOSS 漏过） | 7361 | 67 / 9 | 8 |
| v3.1 通道地图 | ×1.00 | defeat（BOSS 漏过） | 7512 | 61 / 15 | 2 |
| v3.1 通道地图 | **×0.75** | defeat（BOSS 漏过） | 8995 | 64 / 14 | 3 |

结论与根因：

- **基线 v3 的 `sim` 本身就是 defeat**，文档里「victory / 67 杀 9 漏」是 D-04（BOSS 漏过不得判通关）修复前的旧口径残留；修复后同一 tick 的结算从 victory 变为 defeat。因此「第 1 关可通关」在 v3 交付时已不成立，不是本次改动引入。
- 失败原因是 **BOSS 血量与可用输出不匹配**，不是移速：关 1 BOSS 在第 8 波的有效血量为 `9000 × (1+0.10×7) = 15300`，而机器人在击杀驱动下整局只祈字 8 次、最终仅 4–7 名一星英雄，BOSS 波总伤害约 2–3k（×0.75 时为 2896），差距约 5 倍；即使把移速再降 50%，输出窗口翻倍仍不足以击杀。
- 地形侧已核对：通道两侧 0.75 射程均可用、无死格；降速后开局节奏不拖沓（见 v3.1.4）。剩余问题属于关 1 数值/机器人策略，不在本次两项改动范围内，未擅自改动关卡平衡。

可选后续（需产品/设计裁定）：

1. 下调关 1 BOSS 基础血量或首关 `hpScale`（最直接，影响 20 关 BOSS 统一基线）；
2. 提高首关开局资源（初始祈字次数/初始墨）或放宽击杀→祈字权重，让机器人级操作也能滚起雪球；
3. 升级 `scripts/sim-bot.ts` 策略（优先成守护型并贴路阻挡、集火、紧急祈字），把 sim 变成「有经验玩家」的代理；
4. 维持现状，把 sim 的关 1 结果标记为已知差异（不计入验收）。

## v4.2 变更（2026-12-20，BOSS 有效血量曲线）

> 用户拍板：下调关 1 BOSS 血量，首关降到机器人可打穿的水平，后续逐关递增，关 20 回到现基线量级；不改开局资源、不改 `sim-bot` 策略、不改普通怪。

### v4.2.1 公式：独立 BOSS 折扣曲线

- 只对 BOSS 生效：`maxHp = enemyMaxHp(baseHp, wave, hpScale) × bossHpMul`；普通怪不乘 `bossHpMul`。
- 目标曲线（关 1 = 510，关 20 = 现基线）：

```
G(L) = round(510 × (491788.8 / 510) ^ ((L − 1) / 19))
B(L) = bossBase(L) × (1 + 0.1 × (waveCount(L) − 1)) × hpScale(L)   // 原有效血量
T(L) = min(G(L), B(L))                                            // 封顶：只降不升
bossHpMul(L) = T(L) / B(L)                                        // 保留 8 位小数
```

- 关 20：`14400 × 2.4 × 14.23 = 491788.8`，与旧基线完全一致（`bossHpMul = 1`）。
- 关 18/19 的等比目标高于旧基线，用 `min` 封顶后保持旧值不变；因此 20 关**没有一关的 BOSS 比改动前更硬**。
- `hpScale` 仍只作为普通怪的成长系数；BOSS 的“折扣”独立成字段，后续调普通怪不会意外改 BOSS。

### v4.2.2 完整 20 关 BOSS 有效血量表

| 关 | 旧有效血量 | 新有效血量 | 变化 |
|---:|---:|---:|---:|
| 1 | 15300 | **510** | −96.7% |
| 2 | 17595 | **732** | −95.8% |
| 3 | 21384 | **1051** | −95.1% |
| 4 | 39398 | **1509** | −96.2% |
| 5 | 29925 | **2167** | −92.8% |
| 6 | 34371 | **3111** | −90.9% |
| 7 | 41580 | **4466** | −89.3% |
| 8 | 76608 | **6412** | −91.6% |
| 9 | 57834 | **9206** | −84.1% |
| 10 | 66528 | **13217** | −80.1% |
| 11 | 80190 | **18976** | −76.3% |
| 12 | 147312 | **27244** | −81.5% |
| 13 | 105930 | **39114** | −63.1% |
| 14 | 127305 | **56156** | −55.9% |
| 15 | 146556 | **80623** | −45.0% |
| 16 | 269597 | **115751** | −57.1% |
| 17 | 202176 | **166183** | −17.8% |
| 18 | 232416 | **232416** | 0% |
| 19 | 267408 | **267408** | 0% |
| 20 | 491789 | **491789** | 0% |

### v4.2.3 sim 实测（seed 20261220）

`npm run sim` 第 1 关改前/改后对比：

| 版本 | 结果 | tick | 波 | 杀/漏 | 气运 | 英雄数 | 星级 | 总伤害 | 祈字次数 |
|------|------|-----:|----:|------:|-----:|-------:|-----:|-------:|---------:|
| 改前（BOSS 15300） | defeat（BOSS 漏过） | 8922 | 8 | 68 / 10 | 7 | 3 | 1 | 17057 | 156 |
| 改后（BOSS 510） | **victory** | **8348** | 8 | **69 / 5** | **21** | **3** | **2** | 16427 | 137 |

- 改前机器人对 BOSS 本体只打出 **732** 伤害（BOSS 剩 14568 后漏过），远低于 15300。
- 阈值扫描（同一 seed）：有效 595 → victory 但 BOSS 仅剩 23 HP；544 → 仅剩 3 HP；**510 → 剩 93 HP**。因此取 510 并保留约 18% 余量。
- 中后期佐证：关 5 在 **波 6**（BOSS 波 10）就因气运归零 defeat（9 杀 / 28 漏，2 英雄 / 1 星）；关 10 在 **波 4**（BOSS 波 12）defeat（0 杀 / 30 漏，2 英雄 / 1 星）。两者都**没走到 BOSS**，失败来自普通波，与 BOSS 血量无关。

机器人全 20 关结果（仅代表“机器人策略下界”，不等价真人）：

- victory：关 1、关 4。
- defeat：关 2、3、5、6、7、8、10、11、12、13、14、15、16、17、18、19、20；其中关 2/3 在 BOSS 波，其余多数在 BOSS 波前。
- 关 9：v4.3 已修复阻挡死区；复跑推进到波 3（16 杀 / 1 漏），不再停在波 1。

### v4.2.4 对其他关卡可通关性的影响

- **BOSS 阶段只会更易**：20 关新值全部 ≤ 旧值，关 18–20 与旧值完全相同，因此不存在“因本次调参新增 BOSS 打不过”的关。
- **普通波未改**：`hpScale`、敌人基血、移速、波次表、抽字/合成/字兵均未动。
- 结论：本改动不会让任何原本可通关的关卡变得不可通关；中后期 sim defeat 是机器人策略下界，不能据此判定真人不可通关，也不能据此判定 BOSS 曲线“已验证”中后期。
- 仍待真人/E2E 验证的：关 5–20 的完整通关体验与新曲线下的中后期节奏（关 9 波 1 停滞已修复）。

### v4.2.5 回归保护

- 新增 `tests/rules/boss-curve.test.ts`（2 例）：
  1. 关 1 BOSS 有效血量 ≤ **600**（sim 实测可打穿上限；595 仅剩 23 HP），防止后续调参再次变成不可通关；
  2. 20 关有效血量严格递增、每关不超过旧基线、关 20 在旧基线 ±5%。
- `npm run validate` 新增 V-20：打印 20 关明细，校验关 1 ≤600、严格递增、只降不升、关 20 ±5%。

## v4.3 修复 D-v4-01（P0）：阻挡射程死区

### v4.3.1 根因

`sim/step.ts` 的阻挡半径与攻击射程不是同一口径：

- 守护型 `blockRadius = 0.8`；带 `block` 词条的盾 `blockRadius = 1.0`。
- 空手射程会被 `EMPTY_HAND_RANGE_MUL = 0.8` 打折：守护 0.75 × 0.8 = **0.6**；近战持盾按武器射程，常见 **0.75**。
- 旧逻辑只要 `dist ≤ blockRadius` 就 `speed = 0`，于是敌人可能停在 `0.6 < d ≤ 0.8`（空手守护）或 `0.75 < d ≤ 1.0`（持盾）的死区；移速 ×0.75 后每 tick 位移约 0.025–0.064，必然落进死区，形成“定住但无人能打”的永久冻结。

### v4.3.2 修法（保留阻挡设计意图）

1. 数值夹制：停止半径 = `min(blockRadius, 实际攻击可达半径 − 0.01)`。
   - 守护空手：`min(0.8, 0.6 − 0.01)` = **0.59**
   - 守护/近战持木盾（重/近战 0.75）：`min(1.0, 0.75 − 0.01)` = **0.74**
   - 远程持盾（若武器射程 ≥1.0）：`min(1.0, 射程 − 0.01)`
2. 位置兜底：新增 `canAttackEnemy(params, coverage, enemy, path, cellKey)`，用与攻击完全相同的 `isAttackable`（多段弧长区间）或光环半径复核；**只有确实打得到才允许把速度置 0**。
3. 因此敌人会继续前进到“守护打得到”的位置才停下，仍可被定在原地集火；只是不能再停在射程外。

### v4.3.3 覆盖组合

- 守护型空手（0.6 射程）、守护型持盾（0.75/1.25 重武器）、近战持盾（0.75）、远程/术法持盾（≥1.0）。
- 折返通道的多段不连续弧长：`canAttackEnemy` 直接查该格预计算的 `byRange` 弧长区间，不按单点距离近似。
- 对空：`antiAir=false` 的单位不会阻挡空中敌人（原有逻辑保留）。

受影响单位：全部守护型英雄（后土、帝江、饕餮、陆吾、金吒、沙悟净、土地公、托塔李天王、玉皇大帝），以及任何带 `block` 词条的盾；受影响关卡：所有英雄池可能出守护型或携带盾的关卡，QA 复现为关 1（后土/帝江）与关 9（金吒）。

### v4.3.4 复跑结果

| 场景 | 改前（QA） | 改后 |
|------|-----------|------|
| 关 1 注入守护空手 @贴路格 | 5 只冻结在 s=5.912，6000 tick 0 杀 0 漏 | 6000 tick 到 **波 4**，22 杀 / 1 漏，伤害 4013 |
| 关 1 守护 + 木盾 | 同类冻结 | 6000 tick 到 **波 5**，37 杀 / 2 漏，伤害 8909 |
| 关 9 波 1 | 15000 tick 停波 1，7 只冻结在 s=25.89，0 杀 0 漏 | 15000 tick 到 **波 3**，16 杀 / 1 漏（`npm run sim -- 9`） |
| 关 9 注入金吒空手 | — | 15000 tick 到 **波 3**，17 杀 / 1 漏，伤害 8250 |
| 关 9 注入金吒 + 木盾 | — | 15000 tick 到 **波 4**，29 杀 / 2 漏，伤害 17869 |

### v4.3.5 其他“速度置零”逻辑审计

| 来源 | 是否永久置零 | 风险评估 |
|------|--------------|----------|
| 阻挡（守护 0.8 / 盾 1.0） | **是**（本次缺陷） | 已修：只能停在可攻击位置 |
| `root`（守护技能「镇岳」） | 否，固定 1.5s | 有持续时间与能量/冷却限制；不会单独造成永久波次冻结 |
| `stun`（武器/技能） | 否，短时 | 只在中招后短时停步，且通常由已命中目标触发 |
| 英雄 `stopUntilTick`（T3 反震） | 否，短时 | 只停英雄攻击，不停敌人 |
| 辅助减速 / 减速词条 | 否 | 下限为原速 15%，不会到 0 |
| 击退 | 否 | 位移后继续前进，不会永久定身 |

结论：除已修复的阻挡外，未发现第二条“永久 0 速度且无出口”的逻辑；`root/stun` 属于有限时控制，即使短暂停在射程外也会到期恢复。

### v4.3.6 测试与命令

- 新增 `tests/sim/block-deadzone.test.ts`（4 例）：关 1 守护空手、守护持盾、近战持盾、关 9 波 1 推进。
- 单测总数 **16 文件 / 123 用例**；`validate` V-01～V-20、typecheck、build 全绿。
- `npm run sim -- 9` 支持复跑关 9（只切关卡，机器人策略不变）；不带参数仍为关 1，基线 victory tick 8348。

## v5 增量（2026-12-20，DV-169~202 / AC-169~190）

> 依据：`/trae/shared/.../zss-04-product-v2/product-plan-v5-delta.md`（29,645 字节）与 `/trae/shared/.../zss-09-design-v5/design-v5-delta.md`（56,922 字节）。数据源：`data-src/skills-v5.csv`（100 行）、`data-src/effects-v5.json`（17 效果 + 13 修饰 token）。

### v5.1 七条冲突裁决的落实

| 裁决 | 落地位置 | 证据 |
|------|----------|------|
| 将星系沿用 v4 **线性 +0.25/星（5★=2.0）**，不改成 ×1.15 | `rules/damage.ts` `STAR_COEF_STEP=0.25`；`atkFinal` 与 `atkForSkill` 共用同一线性式 | V5-12；`damage-v5.test.ts`「5★ = baseAtk×2」 |
| 灵力 **+2/命中、+10/击杀**，**删除被动回灵**；回灵只由 `spiritRegen` 提供 | `constants.ENERGY_ON_HIT=2 / ENERGY_ON_KILL=10`；`combat.performHeroAttack` 命中 +2、`killEnemy` 击杀 +10；`energyRegen()` 置为空实现；`step.ts` 删除被动/辅助回灵 | 技能释放靠打击充能；`v5-integration.test.ts` 技能间隔用例 |
| 类型映射以 **6 类型**为准：远程→`multihit`；术法→`chain/splash/mark` | `rules/skills.ts` `TYPE_MAINS / TYPE_MODS` 注册表 | V5-02（100 条主效果全部符合映射） |
| 沉默 = **暂停 BOSS 的 T1/T2/T4 计时** | `sim/step.ts` `bossTick`：沉默期间把 `nextRotateTick / nextSummonTick` 逐 tick 后移，解除后不补触发；T2 分裂同样跳过 | `effects-v5.test.ts`「沉默暂停 T4 计时」 |
| 技能组合上限改为 **同组合 ≤5、全局组合 ≥12** | `scripts/validate-v5.ts` V5-06 | 实测 42 种组合，单组合最大 5 |
| 技能 ATK **不含武器倍率、不含空手 0.5 惩罚** | `rules/damage.ts` `atkForSkill`（类型基础 × 品阶 × 将星） | `damage-v5.test.ts` 首例 |
| 分波速度由 `levels.json.speedByWave` 注入；`ENEMY_SPEED_BASE_MUL` 不动 | `gen-data.ts` 写 `[0.65,0.65,0.65,0.70,0.70]`；`damage.baseMulOfWave` 取绝对基准、`enemySpeed(base,wave,factor,baseMul)` 不再二次折扣 | V5-11 / V5-13；`damage-v5.test.ts` 速度用例 |

### v5.2 新增与改动文件

| 层 | 文件 | 改动 |
|----|------|------|
| 规则（新增） | `src/rules/drag.ts` | `resolveDrag(state, level, ctx, src, dstCell)` 唯一决策：place / move / swap / feed-tile / feed-hero / noop / reject，覆盖设计 9 种组合；未开放格、封印格、交换锁、字兵上限、配方字校验统一在此拒绝 |
| 规则（新增） | `src/rules/feed.ts` | `ptsOf / levelFromTotal / feedProgress / feedTile / starFromFeed / feedHero`；唯一货币 = L1 等价点数 |
| 规则（新增） | `src/rules/effects.ts` | `effectDef / canApplyHardControl / applyStatus / applyKnockback / throttleWeaponEffect / tickEnemyV5` |
| 规则（新增） | `src/rules/weaponEffects.ts` | `rollWeaponEffects`（一次攻击只掷一次 proc 骰）、`applyWeaponEffect(s)`、`applyKillEffects` |
| 规则（重写） | `src/rules/skills.ts` | v3 的 4 模板 → 注册表驱动：`TYPE_MAINS/TYPE_MODS`、`selectSkillTargets`、`statusPlans`、`skillMultiplier`（3★×1.2 / 5★×1.4 / 专属 ×1.1） |
| 规则 | `src/rules/damage.ts` | 新增 `atkForSkill` / `computeSkillDamage`（critRate=0、`takenMul=1+markPct`）；`enemySpeed` 增加 `baseMul` 参数；`waveSpeedDiscount` |
| 模拟 | `src/sim/combat.ts` | 武器特效判定提到目标循环外（AC-184）；技能重写为 1 主 + 0–2 修饰；`killEnemy` 返回布尔并回灵；`makeEnemyRuntime` 注入 `speedByWave` 与 v5 敌人字段；`energyRegen` 置空 |
| 模拟 | `src/sim/step.ts` | 技能 4s 间隔；交换当 tick 不攻击但冷却照常递减；`tickEnemyV5` 清理免疫/节流/mark；BOSS 沉默暂停计时；燃烧按 `maxHp×pct/秒` 逐 tick 结算 |
| 状态 | `src/state/reducer.ts` | `DRAG` / `FEED_ALL` 两个新 Action（旧 `PLACE_TILE/MOVE_TILE/MOVE_HERO/MERGE_TILES/FEED_HERO` 保留兼容基线测试）；`applyTileFeed/applyHeroFeed` 共用 feed 模块；交换写 `swapLockUntilTick`；成字补 `bornStar/starPoints/lastSkillTick` |
| 状态 | `src/state/init.ts` | 手牌 `feedPoints:0`；v5 统计字段与 `swapLockUntilTick:0` |
| 配置 | `src/config/types.ts` | `EffectDef/EffectsConfig/SkillParams/SkillConfig`、`WeaponEffectConfig`、`DragSrc/DragDecision`；`CharTile.feedPoints`、`HeroRuntime.bornStar/starPoints/lastSkillTick`、`EnemyRuntime.controlLog/controlImmuneUntilTick/knockbackLog/silencedUntilTick/weaponEffectTicks/markPct`、`BattleState.swapLockUntilTick`、`LevelConfig.speedByWave`；`Action` 新增 `DRAG/FEED_ALL`；`FxEvent` 新增 `swap/feedBulk/immune`；4 个新拒绝码 |
| 配置 | `src/config/constants.ts` | `ENERGY_ON_HIT/KILL`、`SKILL_MIN_INTERVAL_TICKS=120`、`FEED_POINTS=[1,2,6,24,120]`、`STAR_STEP_BASE=12`、硬控 3/10s + 4s 免疫、击退 0.8/75%/6s2次、武器特效 3/1s、`SWAP_LOCK_TICKS=6`、`SPEED_BY_WAVE_DEFAULT=0.75` |
| 渲染 | `src/render/battle.ts` | 字/英雄投喂进度环；英雄详情与字牌操作各一个「一键投入」；窄窗 `.narrow-tileops` 抽屉（进度环与一键投入都在抽屉内，K-06）；拖放/点选统一派发 `DRAG`；技能展示改 `skill.category` |
| 样式 | `src/styles/app.css` | `.feed-ring`、`.narrow-tileops` |
| 渲染 | `src/render/screens.ts` | 页脚 `v5 · 纯前端 · 字牌塔防 · 无音频` |
| 数据 | `scripts/gen-data.ts` | 输出 `effects.json`；`heroes.json.skill`（100 条）；`levels.json.speedByWave`；159 条武器特效 |
| 数据 | `data-src/skills-v5.csv`、`data-src/effects-v5.json`、`scripts/gen-skills-v5.py` | 设计与 CSV/生成器原样入仓，`npm run gen:data` 可重复生成 |
| 校验 | `scripts/validate-v5.ts`（新增） | V5-01～V5-14（详见 v5.8） |
| 文档 | `docs/design-v5-delta.md`、`docs/types/game.v5.d.ts`、`docs/schema/*.v5*.json` | 设计与 schema 入仓，供后续维护对照 |

### v5.3 100 条技能的落地方式

- **数据流**：`data-src/skills-v5.csv`（100 行，列含 `skillId/category/kind/targets/power/duration/hits/jumps/amount/distance/mods`）→ `npm run gen:data` → `public/data/heroes.json` 每名英雄的 `skill` 字段。运行时只读配置，不在代码里写死任何一条技能。
- **结构**：`category ∈ {control, output, support}`；`kind` 为 17 种效果之一；`mods` 0–2 个修饰。1 个主效果 + 修饰：**伤害型修饰按 50% 强度补一段**，**状态型修饰按原值施加**（`skills.ts statusPlans` + `combat.castHeroSkill`）。
- **释放规则**：灵力满 100 且距上次释放 ≥`SKILL_MIN_INTERVAL_TICKS=120`（4s）；星级/专属倍率只乘在 `skillMultiplier`，技能 ATK 走 `atkForSkill`（无武器倍率、无空手惩罚）。
- **类型映射**：`melee` stun/knockback、`ranged` multihit、`pierce` pierce、`caster` chain/splash/mark、`support` hasteAura/spiritRegen、`guard` slow/root；修饰池同样按类型注册。
- **v5.1 数据修订（设计裁决）**：`skills-v5.csv` 中 `fengbo`（荡开，无修饰）与 `taibaijinxing`（荡开+默，修饰 `silence`）两行按设计给出的最终内容替换；`public/data/heroes.json` 同步改这两条 `name/mods`，其余 98 条未动（未重跑 `gen:data`，避免重排已验收组合）。组合数由 44 → **42**。

### v5.4 159 条武器特效的落地方式

| 来源 | 条数 | 特效 |
|------|-----:|------|
| 稀有（rare）前 8 件 | 8 | `defShred` onHit 8% / 3s |
| 史诗（epic）通用 | 12 | `slow` proc 12% / 20% / 3s |
| 传说（legend）通用 | 8 | `spiritRegen` onKill +1 |
| 100 件专属 | 100 | 剑/斧/重器 `knockback` proc 25%；弓/矛 `mark` proc 25%；法器 `burn` proc 25%（5%/s × 3s）；乐器 `spiritRegen` onKill |
| SSR/UR 专属第二特效 | 31 | 追加 `slow` proc 20% / 15% / 3s |
| **合计** | **159** | 由 V5-07 逐条统计 |

- 触发语义：`onHit` 每次命中、`onCrit` 暴击、`onKill` 击杀结算、`proc` **每次攻击动作只掷一次骰**（与命中段数无关）；同敌 1s 内最多 3 个武器特效，超限计入 `stats.effectThrottled`。
- 技能不经过武器特效节流（设计允许），因此 `step`/`combat` 两条路径各自独立。

### v5.5 投喂：三条入口共用一个 `feedProgress`（历史缺陷 K-03）

- **货币**：`FEED_POINTS = [1, 2, 6, 24, 120]`（L1/L2/L3/L4/L5 的 L1 等价点数）；字级阈值 `levelFromTotal`：≥1→L1、≥2→L2、≥6→L3、≥24→L4、≥120→L5。**升满累计 120 点**，跨波次累计、不要求同级同时集齐。
- **将星**：`starFromFeed(bornStar, points)`，第 S→S+1 需 `12×S` 点（12/24/36/48，合计 120）；`bornStar` 保留，投喂是唯一升星入口；满 5★ 后拒绝且不溢出。
- **三入口**：① 字↔字（阵台/字匣拖到阵台同字）② 字→英雄（配方字）③ 一键投入（`FEED_ALL`，按等级升序依次投喂至满）。三者全部经 `feedTile/feedHero → feedProgress`，reducer 里没有第二套点数换算。
- **回归证据**：`tests/regression/qa-fixes.test.ts` 新增 K-03 两条用例——字目标三条路径得到同一张 L3；英雄目标三条路径同为 5★/120 点，另证 12 张 L1 恰好 2★。`tests/rules/feed-v5.test.ts` 另覆盖 120 点封顶、异字拒绝、非配方字拒绝、4★→5★ 封顶。
- **9 种拖放组合**由 `resolveDrag` 单点决策，reducer 不再各自判断（旧坑：三条路径各写一套导致「升满只要 5 张牌」）。

### v5.6 分波速度：绝对基准（设计 v5.1 已裁决）

设计 §速度给出 `enemySpeed × 0.75 × waveDiscount(0.65)`，若照抄，波 1 实际为 **0.4875**，AC-187 的「基准 ×1.154」与 AC-189「时长增幅 ≤12%」都无法成立。**设计 v5.1 裁决：采用绝对基准**：

- `levels.json.speedByWave = [0.65,0.65,0.65,0.70,0.70]`；`baseMulOfWave()` 直接返回该值，波 ≥6 或数据缺失时回落 `ENEMY_SPEED_BASE_MUL=0.75`（仅作默认/兜底，**不在乘法链里**）。
- `enemySpeed(base, wave, speedFactor, baseMul)` 的 `baseMul` 为必填，杜绝“默认值与数据相乘”。
- 结果：波 1–3 耗时 = 基准 × 0.75/0.65 = **×1.154**（AC-187）；波 6 起恢复 0.75（AC-188）；关 1 总时长 +2.3%（AC-189）。
- V5-13 静态检查把该口径固化：常量只能出现在 `constants.ts` 与 `baseMulOfWave` 默认值，且 `speedByWave` 不得与 0.75/常量相乘。

### v5.7 交换、硬控、击退与节流

| 机制 | 实现 |
|------|------|
| 交换冷却 | `cooldownTicks` 挂在 `HeroRuntime` 对象上（字兵为 `soldierCooldowns[tileId]`），交换只换格位不重建对象；`swapLockUntilTick = tick + 6` 仅保证**交换当 tick 不攻击**，其余 tick 冷却照常递减 → 剩余间隔既不重置也不顺延（AC-170） |
| 硬控免疫 | 同敌 10s 内第 4 次硬控无效，并进入 4s 免疫；`stun/root/block` 共享组（`canApplyHardControl`） |
| 状态取强 | 同 ID 取强并刷新；更强来源给 +50% 时长补偿（AC-185） |
| 击退 | 单次 ≤0.8 格，BOSS 75% 抗性（实际 ≤0.2 格），6s 内 ≤2 次，`s` 不越 0 |
| 武器特效节流 | 同敌 1s ≤3 个，超出丢弃并计数 |
| 燃烧 | 每 tick `maxHp × pct / 30`，到期由 `tickEnemyEffects` 清理 |
| 破防 / 疾行 | `defShred` 进 `effectiveDefense`（上限 80%）；`hasteAura` 写 `atkSpeed` buff，`cooldownFor` 读取 |

### v5.8 构建期 fail-fast（`scripts/validate-v5.ts`）

| 编号 | 校验内容 |
|------|----------|
| V5-01 | `effects.json` 17 条效果结构、品阶区间、目标数、互斥组 |
| V5-02 | 100 名英雄技能 ID 唯一、主效果符合 6 类型映射 |
| V5-03 | 100 条技能 `targets/power/duration/hits/jumps/distance` 落在品阶区间 |
| V5-04 | 修饰 ≤2、无重复、均在注册表内；参数落品阶分段 |
| V5-05 | 与 V5-04 同块执行（修饰参数品阶分段），失败时同报 `[V5-05]` |
| V5-06 | 组合：同组合 ≤5、全局组合 ≥12（v5.1 后实测 **42 种**，单组合最大 5） |
| V5-07 | 159 条武器特效统计与结构 |
| V5-08 | proc 概率区间与特效 DPS 预算（专属 ≤25% / 通用 ≤15%） |
| V5-09 | `effectDps` 预算 ≤15% |
| V5-10 | 硬控 3/10s+4s、击退 0.8/75%/6s2次、武器特效 3/1s 常量一致 |
| V5-11 | 20 关 `speedByWave` 全为 0.65/0.65/0.65/0.70/0.70，波 6+ 取 0.75 |
| V5-12 | 将星线性 +0.25/星、技能将星强化单调 |
| V5-13 | 静态扫描 `src/`：`ENEMY_SPEED_BASE_MUL` 只允许出现在 `constants.ts` 与 `baseMulOfWave` 默认值；禁止其进入乘法链；禁止 `speedByWave` 与 0.75/常量相乘；并断言 0.65/0.70/0.75 回落行为（v5.1 裁决） |
| V5-14 | 禁止「修饰 = 主效果」同 ID（v5.1 裁决） |

`npm run validate` = `validate-data.ts`（V-01～V-20）+ `validate-v5.ts`（V5-01～V5-14），任一失败即非零退出。

**v5.1 两条裁决的落地与拦截自测**

1. 速度口径确认为**绝对基准**：`baseMulOfWave(speedByWave, wave, fallback = ENEMY_SPEED_BASE_MUL)` 直接取值，`enemySpeed` 的 `baseMul` 改为必填、不再有默认值，确保常量不可能进入乘法链。V5-13 自测：临时在 `src/` 放入 `x[0] * ENEMY_SPEED_BASE_MUL` 探针 → 报 2 项（非允许位置 + 进入乘法链），删除后恢复全绿。
2. 两个技能改数据不放宽：`skills-v5.csv` 整份替换为设计修正版（10,849 B，仅第 80/82 行不同），`heroes.json` 只改 `fengbo`（`荡开`，`mods: []`）与 `taibaijinxing`（`荡开+默`，`mods: ["silence"]`）；V5-14 自测：换回旧数据 → 报 `taibaijinxing`、`fengbo` 两条同 ID；还原后全绿。V5-04 已不再保留“主/修饰同 ID”的放宽分支。

### v5.9 验证结果、AC 映射与已知限制

**三项锚点（`npm run sim`，seed 20261220）**

| 指标 | 实测 | 阈值 | 结论 |
|------|------|------|------|
| 关 1 通关时长 | tick **8540** / 284.7s（v4 基线 8348） | 增幅 ≤12% | **+2.3%** ✅ AC-189 |
| 关 1–4 字兵伤害占比 | 8.7% / 9.8% / 1.9% / 3.9% | ≤25% | ✅ AC-190 |
| 关 1 技能释放次数 | **10 次**（关 2/3/4 为 8/8/10） | 风险 R-v5-01（<2 次需回报） | ✅ 无需调参 |

关 1 其余：68 杀 / 6 漏、气运 20、3 英雄 / 2 星、总伤害 15424。

**浏览器实测（CDP 驱动桌面 Chrome，960×800 窄窗）**：主菜单页脚为 `v5 · 纯前端 · 字牌塔防 · 无音频`；进入关 1 后侧栏 `.side` 为 `display:none`；从字匣点选并落一张字牌后出现 `.feed-ring` 投喂进度环；点选该字牌，抽屉显示「投喂进度 0%（1 点）」与「一键投入 / 取回」；点击「一键投入」后字匣 6 → 5。全程无控制台异常（K-06 关闭）。

**AC-169~190 可验证性**

| AC | 证据 | 类型 |
|----|------|------|
| 169 / 171 / 173 | `drag-v5.test.ts`（交换、非配方字、未开放格/封印/交换锁） | 单测 |
| 170 | `v5-integration.test.ts`（交换当 tick 不攻击、冷却 10→9） | 集成 |
| 172 | 交换只改 `cellKey`，英雄对象（将星/武器/`starPoints`）不重建 | 代码级 |
| 174 / 175 / 176 | `feed-v5.test.ts`（1+1→L2、跨次累计、2/4 进度） | 单测 |
| 177 / 178 | `feed-v5.test.ts`（12/120 点、4★→5★ 后 STAR_CAP） | 单测 |
| 179 | 投喂与将星均为局内字段，`schemaVersion` 仍为 3，不写存档 | 代码级 |
| 180 / 181 | V5-03 / V5-05 / V5-09 | 脚本 |
| 182 / 183 / 185 | `effects-v5.test.ts`（硬控免疫、击退、取强 +50%） | 单测 |
| 184 | `effects-v5.test.ts`（两条 proc 共用一次随机） | 单测 |
| 186 | V5-07 / V5-08 | 脚本 |
| 187 / 188 | `damage-v5.test.ts`（0.65/0.70/0.75 与 ×1.154） | 单测 |
| 189 / 190 | `npm run sim`（关 1–4） | 脚本 |

**14 条改口径既有 AC**：AC-04/05 由 `resolveDrag` 覆盖；AC-063/064/065 与 AC-141 改为逐次投喂（`feed.ts` + K-03 回归）；AC-066/084/142 语义保持；AC-112/113 动效事件新增 `swap/feedBulk/immune`（只写不读，伤害与开关无关）；AC-131/132 字兵交换语义不变；AC-026 首波 +4s 窗口（速度 0.65）。

**已知限制与待确认**

1. **速度口径已裁决（v5.1）**：绝对基准；`ENEMY_SPEED_BASE_MUL` 只作默认/兜底，V5-13 静态检查防止回归。
2. **主/修饰同 ID 已按设计改数据（v5.1）**：`fengbo`、`taibaijinxing` 两行替换，V5-14 硬校验，无放宽分支。
3. **`block` / `groundAir`**：注册表已登记，生成器未分配武器。`block` 已接入移速停止（与 stun/root 同组），`groundAir` 仅登记未生效（没有可实施的「空中→地面」状态字段）。
4. **视觉**：`swap/feedBulk/immune` 只有事件与数据，未新增专属动画；投喂进度环与窄窗抽屉为 DOM/CSS 实现，窄窗可用性已按 K-06 在浏览器实机确认。
5. **旧 Action 兼容**：`PLACE_TILE/MOVE_TILE/MOVE_HERO/MERGE_TILES/FEED_HERO` 仍保留（基线测试与旧存档回放用），新交互全部走 `DRAG/FEED_ALL`；两条路径共用同一套 feed/drag 语义函数。
6. **中后期关卡**：机器人策略仍在 BOSS 波前漏怪（关 2/3 defeat），不代表真人不可通关；AC-189/190 只要求关 1–4 的统计口径。

## v5.1 缺陷修复（BD-01 / D-02～D-08，QA 8 FAIL / 41 PASS）

| 编号 | 根因 | 修法 | 验证 |
|------|------|------|------|
| BD-01（阻断） | `.cells`(z2) 与 `.tokens`(z3) 为兄弟层，token 覆盖整格，`dragover/drop` 只绑在 `.cells`，落点命中 token 时不冒泡且无处理 | 拖放监听提升到 `.board`，用 `closest('.cell,.tile-token,.hero-token')` + `dataset.cell` 反查格位，统一派发 `DRAG`；token 补 `data-cell` | Chrome 实机（1440×900，合成 DataTransfer drop）：字↔字交换（村/渡 互换）、字↔空移动（渡 6,3→7,1）、字→英雄拒绝并出 toast（非配方字）、英雄↔英雄交换（共工↔嫦娥 格位互换） |
| D-03 | 字匣点击仍走 `MERGE_TILES` + `upgradeCost`，L2 余 3 点 + 1 张 L2 被拒、+2 张升 L3 却清零进度 | 新增 `FEED_TILE`（K-03 第四入口），点击与 `PLACE_TILE/MOVE_TILE` 同字分支全部改走 `applyTileFeed → feedProgress`；删除 `MERGE_TILES` / `upgradeCost` / `tileUpgrade.ts`（含 9 例旧语义测试） | `qa-fixes.test.ts`：L2 余 3 点 + 1 张 L2 → **L3 余 1 点**；字匣与阵台两条路径等级/进度/`stats.feeds` 全等 |
| D-02 | 首通率 32%，疑似灵力削弱导致技能频率下降 | 按 D-v5-06 旋钮实测三条曲线（50/50/20 seed）：默认 2/10+4s **36%**、3/15+4s **36%**、3/15+2.5s **35%**；旋钮内无法达到 55–70%，**未突破设计预算**，回落默认 2/10 + 4s 并回报协调侧 | 下文 §D-02 |
| D-04 | `applyStatus` 只在“更强”时 ×1.5，同 ID 同值双来源无补偿；且更新时未写回 `sourceUid` | 改为“更强或异源”均 ×1.5，并回写 `sourceUid`（同源刷新不再追加） | `effects-v5.test.ts`：stun 36 → **54** tick，同源再刷仍 54 |
| D-05 | 修饰 `bounty` 只进 `statusPlans`，落地函数未处理 | `castHeroSkill` 末尾统一处理修饰：`bounty` 加墨（取整 ≥1）、`spiritRegen` 回灵 | `v5-integration.test.ts`：含 bounty 修饰的英雄施放后 `gold` 整数递增 |
| D-06 | onCrit 数据 0 条 | 传说 8 件按设计拆为 **4 件 onCrit 灼烧（4%/2s）+ 4 件 onKill 回灵**（总量仍 159）；V5-07 断言 `onCrit ≥1` 并打印四类触发分布 | `validate`：onHit 8 / proc 133 / **onCrit 4** / onKill 14；`effects-v5.test.ts`：onCrit 组不掷骰、独立成组 |
| D-07 | `FEED_HERO` 死代码可直调升星 | 从 `Action` 联合、reducer、`feed()` 辅助函数一并删除（grep 无残留） | `typecheck` + 全量单测 |
| D-08 | 字匣内字↔字无落点 | `handEl` 增加 `dragover/drop`：`hand:<id>` 落到另一张手牌 → `FEED_TILE`，与点击/阵台拖放/一键投入同一语义 | 浏览器：异字拖入手牌出「需同字」toast、手牌数不变；同字成功路径由 `FEED_TILE` reducer 用例（D-03）覆盖 |

### D-02 首通率实测曲线（`npm run sim -- 1`，seed 1–50）

| 灵力（命中/击杀） | 技能间隔 | 样本 | 首通 |
|---|---|---|---|
| 2 / 10（设计默认） | 4.0s | 50 | **36%（18/50）** |
| 3 / 15（D-v5-06） | 4.0s | 50 | 36%（18/50） |
| 3 / 15（D-v5-06） | 2.5s | 20 | 35%（7/20） |

结论：灵力/间隔两个旋钮对首通率几乎无影响（技能次数本就在 8–10 次/关，远高于 R-v5-01 的 2 次阈值），瓶颈更可能在 BOSS 曲线/机器人布阵而非技能频率。**未突破设计预算**，已回落设计默认值，需协调侧决定是否调整 BOSS 曲线或机器人策略后再定。QA 侧 32% 与本机 36% 的差异来自脚本策略不同（同一数据与同一 `sim-bot` 可复现本表）。

## v5.2 模拟机器人升级（有经验玩家代理）

### 升级内容（只改 `scripts/sim-bot.ts`，不动游戏数值与规则）

| 能力 | 旧机器人 | 新机器人 |
|------|----------|----------|
| 成字 | 只处理 2 字配方，按「离入口最近的相邻格」 | 支持 2–4 字配方，按职业优先级（守护 > 远程 > 术法 > 穿刺 > 近战 > 辅助）选连通格 |
| 布置 | 余牌按 `s0` 排序铺满 | 余牌优先贴到「同一配方」的邻格以继续成字，否则铺到该格可打击弧长最高的贴路格 |
| 阻挡 | 无（守护与普通单位同分） | 守护/带 `block` 词条单位按 `distToPath ≤ 0.72` + 最早 `s0` 选点，优先贴路封锁 |
| 投喂 | 无 | 每轮最多 2 张「不再需要成字」的配方字 → 主力英雄升星（走 `DRAG` → `feedProgress`） |
| 消费 | 有墨只扩建 | 镇字开格 → 按需扩建 → 无候选且无有效字时紧急祈字/洗牌 → 手牌将满熔字 |
| 技能 | 依赖自动释放 | 自动释放 + 每轮兜底 `CAST_SKILL`（灵力满而未被放出时补放） |
| 复现 | 固定 seed | 相同：只用 `ZSS_SEED` 注入存档种子，全程走公开 `Action`，无 `Math.random`/`Date.now` |

### 关 1 / 5 / 10 / 20 实测（`ZSS_SEED=1..50` / `1..20`，升级后最终版）

| 关卡 | 样本 | 首通 | 失败波次分布 | 平均漏怪 | 平均气运 | 平均英雄/星级 | 平均技能次数 |
|------|------|------|--------------|----------|----------|----------------|--------------|
| 关 1 | 50 | **64%（32/50）** | 波 8 胜利 39；波 4 ×3，波 5 ×8 | 17.1 | 10.4 | 2.6 / 2.6 | 7.4 |
| 关 5 | 20 | 0% | 波 5 ×10、6 ×1、7 ×5、8 ×2、9 ×1、10 ×1 | 28.5 | 0.0 | 2.5 / 2.5 | 3.4 |
| 关 10 | 20 | 0% | 波 4 ×16、波 5 ×4 | 12.0 | 18.0 | 2.2 / 2.2 | 10.8 |
| 关 20 | 20 | 0% | 波 4 ×20（漏满 30 判负） | 30.0 | 0.0 | 1.9 / 1.9 | 0.8 |

单种子锚点（默认 seed 20261220，关 1）：victory / tick 8463 / 漏 6 / 4 英雄 / 2★ / 技能 9 次 / 字兵占比 10.5%。

### 结论与判断

- **36% 是旧机器人能力不足，不是首关数值过难**：同一份数据、同一套规则，只升级机器人策略，关 1 首通率 36% → **64%**（55–70% 锚点内）。旧机器人只组 2 字配方、不做阻挡/投喂、余牌乱铺，导致中后期波次 DPS 与阻挡双缺。
- 决定性行为（对局内观察）：优先成守护/远程使前排能拦停主通道、投喂升星（平均 4.1 次/局）提高单体输出、余牌贴配方继续成字使英雄数从 2.6 提升到 3–4。
- 关 5/10/20 的 0% 不是本次判断对象：模拟从「零局外养成」存档开局（仅初始武器、无已获英雄/星级），关 10/20 首波就有 7×493 血敌人，2–3 名 1★ 英雄无法在首波内形成击杀 → 无击杀则无祈字次数 → 经济螺旋，属关卡与局外养成门槛，已按实测回报，未改任何数值。

## v5.3 收尾：D-10 / D-11 与首通率度量口径

### D-10 投喂后进度环不即时刷新（已修）

- 根因：`render/battle.ts` 的 token 重建签名（`boardSig`）只含格位/字/兵级/将星/武器，**未含 `tile.feedPoints` 与 `hero.starPoints`**。投喂后状态正确但签名不变 → 不重建 token，进度环停留旧值，直到下一张牌等其它状态变化才刷新。
- 修法：签名逻辑抽出为纯函数 `src/render/sig.ts::boardSignature`，并把两处投喂点数纳入签名；`battle.ts` 改为调用该函数。任何投喂（字→字、字→英雄、一键投入、字匣互投）都会立刻触发 `rebuildTokens`。
- 验证：`tests/render/sig.test.ts`（新增 1 例）断言「字牌 feedPoints +1」与「英雄 starPoints +1」都会改变签名且幂等；真实浏览器（seed 34 开局双「村」）投喂后**不做任何其它操作**立即读取目标 token，等级从 L1 变 L2、`.feed-ring` 节点被替换（旧节点标记丢失），证明重绘即时发生。

### D-11 `rules/merge.ts` 残留 `feed()`（已删）

- 删除 `feed()` 函数、`FeedResult` 接口与 `HeroRuntime` 导入；`reducer.ts` 的 `import { feed, starOf }` 同步收敛为 `{ starOf }`。全仓 grep `feed(` 仅剩 `feedTile/feedHero/feedProgress/applyTileFeed/applyHeroFeed` 等 v5 正式入口。

### 首通率度量口径（唯一入口）

- **口径：`scripts/sim-bot.ts` 第 N 关 × 50 seed 的 victory 比例**；脚本即度量工具，任何第三方（QA/产品）复跑同一脚本、同一 seed 集即得同一数字。
- 脚本支持 `ZSS_SEED`（存档/抽牌随机种子，默认 20261220）与关卡参数（`npm run sim -- 5` 或 `-- level-5`）。
- 输出为**单行 JSON**（便于 `jq`/脚本解析），字段：`phase, tick, wave, qi, gold, kills, leaks, damage, heroes, heroTypes, draws, merges, upgrades, feeds, stars, starTotal, elapsedSec, soldierDamage, soldierShare, skillCasts, effectThrottled, controlImmune`。
- 调用示例：

```bash
# 单次
npm run sim                      # 关 1，默认 seed
ZSS_SEED=7 npm run sim -- 5      # 关 5，seed 7
# 50 seed 首通率
for s in $(seq 1 50); do ZSS_SEED=$s npm run sim -- 1; done | jq -r '.phase' | sort | uniq -c
```

- 历史数字对照（同口径下不可混用旧机器人）：旧机器人（不投喂/不手动放技能）关 1 为 36%，升级版为 **64%（32/50）**；两者差异来自机器人能力，不能与 QA 自行编写的旧脚本 32% 直接比较。

### v5.3 补充：机器人第二轮能力补全（QA 450 局发现）

| 发现 | 补法 | 结果 |
|------|------|------|
| `upgrades` 全程 0（字级投喂从未执行） | 新增 `upgradeTiles()`：按「贴路 + 可打击弧长」选最佳字兵为目标，把同字余牌（手牌或阵上）喂进去；保留待成英雄所需配方字 | `upgrades` 均值 **6.08 次/局**（最高 13），`tileFeeds` 12.34 次/局 |
| 失败局平均剩 93 墨 | `economy()` 改为：扩建（可连开）> 无候选时洗牌（12s 冷却）> 手牌见底紧急祈字（10s 冷却）> 手牌将满熔字；所有付费动作统一记 `spentGold` | `spentGold` 均值 **243.5**（最高 340），失败局平均剩墨降到 47.7 |
| 全程无换位重排 | 新增 `assembleRecipes()`：配方字都在阵上但不连通时，把其中一个搬到另一个的邻格（先空格、再与非配方字交换），90 tick 节流、上限 60 次 | `swaps` 均值 **13.6 次/局**（最高 60） |

### 首通率度量口径（唯一入口，v5.3 定稿）

- **工具**：仓库内 `scripts/sim-bot.ts`（升级版），不认任何外部脚本的数字。
- **固定 seed 段**：`3001–3300`（300 局；QA 建议的 3001–3500 实为 500 个 seed，按「300 局」取前 300 个，段内无重复）。
- **判定**：victory 比例 + **Wilson 95% 置信区间**，CI 下界 ≥55% 即判通过（对 p=0.55 的单侧检验等价于下界 ≥55%）。
- **输出**：单行 JSON，字段含 `phase/tick/wave/qi/gold/kills/leaks/damage/heroes/heroTypes/draws/merges/upgrades/tileFeeds/statsUpgrades/feeds/spentGold/swaps/stars/starTotal/elapsedSec/soldierDamage/soldierShare/skillCasts/effectThrottled/controlImmune`。
- **调用示例**：

```bash
npm run sim                       # 关 1，默认 seed
ZSS_SEED=3007 npm run sim -- 5    # 关 5，指定 seed
for s in $(seq 3001 3300); do ZSS_SEED=$s npm run sim -- 1; done > runs.jsonl
```

- **实测（关 1，seeds 3001–3300，n=300）**：首通 **71.0%（213/300）**，Wilson 95%CI **[65.6%, 75.8%]**，下界 ≥55% → **通过**；分 50 局批次为 35/39/35/32/39/33。
- 均值：`upgrades 6.08`、`heroes 3.43`、`starTotal 3.44`、`spentGold 243.5`、`swaps 13.6`、`skillCasts 7.37`、`leaks 12.15`、终局余墨 64.9（失败局 47.7）。
- 与 QA 450 局 54.4% 的差异全部来自机器人能力（本轮新增升字/消费/换位），不是数值或规则变化；同一脚本 + 同一 seed 段可复现本表。

## v6 增量（两格英雄 / 武器拖拽 / 20×12 阵台）

### 采用的口径版本

- 详细设计：`design-v6-delta.md` 96,597 B / sha256 `efa8d53d…fe7b`（含 R1–R7 裁定）
- 产品：`product-plan-v6-delta.md` 73,291 B / sha256 `6d0467d7…74e4`（AC-234 / DV-241：敌人 0.58p、下限 18px）
- UX 渲染契约：`05-render-contract.md` md5 `cbfdc1df07c4b72ea1e3bc811523dea2`、`01-layout-v6.md` md5 `8eea865b013e4bdc1378940950f57351`、`02-hero-token.md` md5 `b25c242e174c33f61f2febbcd514897e`、`03-weapon-drag.md` md5 `f73db6c19970f426be417c34590c85ad`
- 协调侧补充裁定（覆盖 UX/设计原文）：满级头像 = **底栏左端**；敌人字号 = `max(18, 0.58p)` 且允许外扩出通道、不得遮挡名字；`vw≥1024` 固定 `p≥44`，高度不足仅纵向滚动。

### 规则层（唯一入口）

| 需求 | 实现 | 位置 |
|------|------|------|
| 两格读写 | `heroCells / heroAnchor / pairOf / setHeroCells / heroUidAt / attackCellOf` | `src/rules/heroCell.ts` |
| 合成落位 | `dominoCandidates / pairScore / placeHeroPair / maxMatching` | `src/rules/placement.ts` |
| 候选 | `Candidate` 改 `spawnCells/spawnAnchor/orient`；探针 `arcOf(cell,heroId)` 注入，射程桶在 `candidates.ts` 唯一构造 | `src/rules/recipe.ts`、`src/state/candidates.ts` |
| 拖放 | `resolveDrag(state, level, ctx, src, dst | {zone:'hand'})`：武器落点、英雄整对移动/交换、投喂、取回全在此；`resolveHeroPair` 4 个候选对按角色承接排序 | `src/rules/drag.ts` |
| 装备 | `applyEquip` 唯一变更；`canEquip` 顺序 = 携带→类型→专属→占用；拒绝文案含主人/占用者名 | `src/state/reducer.ts`、`src/rules/weapon.ts` |
| 结算格 | `attackCellOf` 每 tick 纯函数选「覆盖弧长更长、再距路更近」的一格，不落字段、不重置冷却 | `src/rules/heroCell.ts`，`sim/step.ts`、`sim/combat.ts` 共 9 处调用 |
| 存档 | 不升版本：`zss.save.v3` / `schemaVersion 3`，不含格位与英雄实例 | `src/persist/save.ts`（未改） |

### 数据与校验

- `data-src/levels-v3.csv` 20 行改为 v6 网格/容量/初始（关 1 = 16×10 / C28 / I12 / ΣM10；关 20 = 20×12 / C56 / I19 / ΣM31），`gen:data` 重生成。
- `genRoute` 新增「末段 <4 格时 trim 均分到末两段」：关 9 = 8/8→末段 10，关 20 = 9/9→末段 11（V6-02/07 实测段宽 ≥10）。
- 生长序改为 交叉火力(双向) → 交叉火力 → 4-邻接配对数 → 距路，生成期即断言 `maxMatching ≥ H_min`。
- 新增 V6-01～V6-14；测试新增 7 个文件（heroCell / placement / drag-v6 / merge-v6 / sim·hero-pair / render·metrics）。

### 实测（headless Chrome，`scripts/_probe*` 临时脚本已删）

| 视口 | p | g | 字框 | 棋盘 | stage | 滚动 |
|------|---|---|------|------|-------|------|
| 1440×900（关 20） | 48 | 11 | 37 | 1017×633 | 1120×728 | 无 |
| 1366×768（关 20） | 44 | 10 | 34 | 932×580 | 1046×596 | 无（上下各余 8） |
| 1280×800（关 20） | 44 | 10 | 34 | 932×580 | 960×644 | 无 |
| 1024×768（关 20） | 44 | 10 | 34 | 932×580 | 1024×612 | 无 |
| 768×1024（关 20） | 36 | 8 | 28 | 764×476 | 768×820 | 无（左右各余 2，已登记偏差） |

全路径可见：扫描 `canvas.path` 非透明像素包围盒，均落在画布内（1366 关 20 为 `[16,62]–[910,518]`，画布 932×580）。

实机交互（1366×768）：合成后两格牌 96×37→移动后自动转竖 41×104；整对平移后单英雄牌仍只 1 块；目标格四邻被占 → toast「需要相邻 2 格」且英雄不动；投喂拖到两格中任一格均命中同一英雄（两格均返回「不是该英雄的配方字」证明落入同一 feed 分支；成功投喂受初始手牌无余量限制未在 UI 复现，规则层双入口单测覆盖）；武器拖拽成功装备（架位显示「桃木剑/共工」+ 牌面武器图标）、类型不符「该武器仅限近战型」、空格「武器只能装到英雄身上」、字兵「字兵不可装备武器」。

### 与设计 §8 的差异（已按协调侧后续裁定执行，非自行选择）

| 项 | 设计 §8 原文 | 实际实现 | 依据 |
|----|--------------|----------|------|
| 棋盘宽高 | `cols*p+g`（890×538@44） | `cols*p+g+2M`（932×580@44，M=0.6p−g/2） | UX 05 §1 + 协调侧「棋盘 932×580」 |
| 2 格牌宽 | `2p−g` | `2p`（88@44 / 96@48） | UX 05 §3.1 |
| 字号 | nameType 上限 22px、5 字单行、下限 12px | 比例式 26/19/18/14/14/14（44 档），5 字两行 3+2，下限 13（36 档允许 12） | UX 05 §3.4 + `02-hero-token.md` |
| 敌人字号 | 0.36p | `max(18, 0.58p)` | PRD v6.1 / AC-234 + 协调侧裁定 R2 |
| 底栏高度 | 108px | 96px（1366 下才落得到 44 档） | UX 01 + 协调侧「1366 必须 20×12」 |

### 未做 / 风险

- 兵器的「换装保留冷却」已满足（`applyEquip` 不触碰 `cooldownTicks`），但**卸下回架**只做了状态变更，无回架飞行动画。
- 兵器架未做 6 格之外的滚动；携带 ≤6 与架位 6 一致，超出时多余武器不显示（当前数据不会发生）。
- 5 字英雄全库仅 2 名，双行排版的极端组合（6/7 字）无数据样本，仅有单测与校验覆盖。
- 敌人 25.5px 字形在 10px 通道内会压住相邻字框边线（裁定允许），视觉上靠 z 序保证不遮名字。

## v6.1 验收修复（AC-200/201/196/04/191/219/12/236/107/108 + D-07）

### 改动

| 项 | 改动文件 | 实现 |
|----|----------|------|
| 两格拖拽预览 | `render/battle.ts` | 拖动时对每个落点跑一次纯函数 `resolveDrag`：合法 → `decision.pair.cells`（英雄落位对）/ 目标英雄两格 → `.drop-hover`；`reject` → 朱砂 `.drop-invalid`，英雄源无合法对时以「角色承接 C1」两格做朱砂预览；残影 `ghost-hero` 尺寸 `2p×b`，`decision.pair.orient==='v'` 时 rotate(90°)，与落位朝向一致 |
| 触屏拖拽 | `render/battle.ts` + `styles/app.css` | 删除全部 HTML5 DnD（`draggable`/`dragstart`/`drop`/`dataTransfer`），改为 `root` 上的 `pointerdown/move/up/cancel`；7px 阈值激活、`setPointerCapture` 跟手、`elementFromPoint` 命中；触屏拖完以 `suppressClickUntil` 260ms 抑制合成 click；拖拽源 `touch-action:none` + `user-select:none`（防止 Chrome 因文本选区启动原生 drag 触发 `pointercancel`） |
| 吸附 | 同上 | `snapCells/snapAt` 在 dispatch 前写入，`rebuildTokens` 命中即加 `.snap-in`（`@keyframes snapIn` 120ms，只动 `scale`，不动 `transform` 以免破坏竖牌旋转），140ms 移除 |
| 字兵文案 | `rules/soldier.ts`、`rules/drag.ts`、`state/reducer.ts` | 新增 `soldierCapText(cap)` → 「字兵已满（4 个）」；拖放与点选两条入口共用 |
| 英雄详情 | `render/battle.ts` | 新增 `占格 2 格（横/竖）`、`朝向 横排/竖排`、`攻击格 x,y` 三个 stat-box；token title 同步 |
| 悬停射程 | `render/battle.ts` | `drawHoverRange` 改两遍描边：8px `rgba(231,194,92,.16)` 柔光 + **2px `rgba(231,194,92,.95)`**（同 `--gold-400`） |
| 满级头像 | `render/battle.ts`、`render/metrics.ts`、`config/constants.ts`、`styles/app.css` | 底栏最左新增 `.dock-avatar`（`data-k="dock-avatar"`），`star>=5` 英雄头像 16px（`metrics.p>=56` 20px）；token 内 `.ht-avatar` 删除；`nameType()` 去掉 `hasAvatar` 预留，名字区恒 `2p−8`（`NAME_AVATAR_RESERVE` 常量一并删除） |
| validate 摘要 | `scripts/validate-data.ts` | V-02 摘要改为 `distOf()` 实算打印，配方字数与名字字数分开标注 |

### 实测证据（headless Chrome 1366×768，脚本随本轮交付删除）

- 两格预览（合法）：拖起共工（7,2/8,2）到 7,4 → `.drop-hover = ['7,4','8,4']`，残影 `drag-ghost ghost-hero` 104×41（横）；拖到只能竖落的 9,3 → 残影 41×104（自动转向）。
- 两格朱砂（非法）：目标 9,3 四邻被占 → `.drop-invalid = ['9,3','10,3']`、`.drop-hover=[]`；松手 toast「需要相邻 2 格」，英雄仍为 7,2/8,2。
- 吸附：鼠标落位后 10ms 采到 `.hero-token.domino.snap-in`；触屏落字后 10ms 采到 `.tile-token.soldier.snap-in`。
- 触屏三类：字→格（手牌 渡 → 7,2，字匣清空）；英雄整对（7,4/8,4 → 7,5/8,5）；武器（桃木剑 → 共工，架位显示「桃木剑/共工」且牌面出现 `.ht-weapon`）。
- 详情：`占格:2 格（横） / 朝向:横排 / 攻击格:7,2`。
- 悬停射程：同一格 hover 后 `canvas.hover` 非透明像素 3190 个（改前 13.2px 同段约 2 万），最强列连续不透明段 1–2px（2px 线 + 抗锯齿）。
- validate：`配方字数 2:56-3:28-4:14-5:2 / 名字字数 2:55-3:28-4:15-5:2` 均为实算。

### 未复现 / 风险

- **5★ 底栏头像**：需 120 张材料升级，实机 60s 内无法打到；代码路径为 `star>=5` 过滤 + `dock-avatar` 渲染，已有 DOM 槽位与空态验证，建议 QA 用带 5★ 的存档或调试入口复核视觉效果。
- 触屏拖拽依赖 Pointer Events；极老 WebView（< Chrome 55 / iOS < 13）不支持，会退化为点选路径（点选仍可用）。
- 拖拽残影跟随指针为居中定位，手指遮挡属于移动端常见取舍，未做「手指上方偏移」。

## v8 试用问题修复（英雄简介入口 / 关 1 首通武器）

### 复现结论

| 问题 | 复现 | 根因 |
|------|------|------|
| 关 1 首通没有任何武器奖励 | `npm run sim -- 1`（seed 20261220）关 1 胜利后 `ownedWeapons` 6→6、结算无奖励区 | 掉落表首件为关 2（`unlockLevel` 从 2 开始），关 1 无匹配件；结算界面只有一行「首通武器」文本，无图标、无奖励区，因此玩家看不到任何反馈 |
| 英雄简介找不到 | 1440/1366 正常游玩只能「点英雄牌 → 详情弹窗」看到简介；结算与侧栏均无入口 | 简介只挂在 `paintHeroDetail`，无独立入口 |

### 改动

| 项 | 改动文件 | 实现 |
|----|----------|------|
| 关 1 首通掉落 | `data-src/weapons-generic-v3.csv`、`docs/schema/weapon-icons.v7.manifest.json`、`scripts/gen-weapon-icons.ts`、`scripts/validate-icons.ts`、`scripts/validate-data.ts` | **默认取值（用户授权）**：每关首通必得 1 件未持有武器。原表 19 件只够关 2–20，故把凡品「宣花斧」由 P1 占位提升为关 1 首通 → 首通件 20/20、可获取 26 件（初始 6 + 首通 20）、P0 位图 126 张（+16 占位 + 7 剪影 = 133 路径） |
| 掉落兜底 | `src/state/reducer.ts` | 新增 `firstClearDrop()`：优先取 `unlockLevel === 本关`，缺失/已持有时按解锁顺序补发最早未持有件；`result.firstClear` 标记首通 |
| 结算反馈 | `src/render/battle.ts`、`src/styles/app.css` | 结算新增金色奖励区：「首通奖励 · 获得武器」+ 64px 位图 + 名称 + 品阶/类别/攻击倍率 + 「已入库」+「已存入兵装库 · 下一关备战可直接携带」；重复通关显示「首通奖励（已领取）· 重复通关不掉落」 |
| 英雄一览入口 | `src/render/battle.ts`、`src/render/heroRoster.ts`、`src/rules/heroRoster.ts`、`src/styles/app.css` | 兵器架左侧新增 44px「英雄」按钮（竖排字，所有宽度可见）+ H 键；面板复用字库宿主：≥1280 侧栏、1024–1279 右侧抽屉、<1024 底部抽屉（贴 `--dock-h` 之上） |
| 简介分区 | `src/render/battle.ts` | 详情弹窗简介加「简介」小标题（`.bio-title`），一览内每条也带「简介」标签 |

### 实测证据（沙箱 headless Chrome，`scripts/harness/v8-harness.html`）

- 关 1 首通：结算奖励区文本 `首通奖励 · 获得武器 / 宣花斧 / 凡品 · 斧锤 · 攻击×1 / 已入库`，图标 `./assets/weapons/general/weapon_w_axe_common_xuanhua.png`。
- 连打关 1–20（`ZSS_FORCE=1 npm run sim -- 1-20`，只验接线）：每关 1 件、共 20 件互不重复，持有 6→26，存档读回 26 件；`ZSS_SEED=7 npm run sim -- 1-5` 实战关 1–4 各掉 1 件（宣花斧/木盾/镔铁棍/连弩），关 5 机器人战败（不影响掉落接线）。
- 英雄一览：1440 侧栏 291×756（x=1135，与字匣/阵台不重叠）；1024 右侧抽屉；768 底部抽屉 bottom=876 = dockTop，字牌顶 923（相距 47px）；面板打开时 `tick` 仍推进（800ms +24 tick），未暂停。
- 入口：真实鼠标点击「英雄」→ `open=true / rows=3 / aria-expanded=true`；H 键开合正常。

### 风险 / 说明

- 「每关首通必得 1 件」需 20 件，与 PRD「首通 19 件（关 2–20）」冲突；本轮按用户授权的默认口径补位，PRD 其余 19 件映射与 AC-98（关 2 得木盾）不变。
- 兵器架仍只显示本关携带的 6 件；新武器入库后在「下一关备战」选择携带才上架（结算已明确提示）。
- 未拥有英雄不进一览（仅本局已合成），未新增全局图鉴，代价最小。
