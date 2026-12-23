# 字镇山海 · v8

> 工程当前版本 **v8**；仓库名 `shanhai`。下文 v3–v6 条目为历次迭代记录，命令、目录与验收口径以当前工程为准。

纯前端单页塔防 · 连字成神。TypeScript + Vite，无后端；阵台与字牌用 DOM/CSS，路径、敌人与偏旁动效用 Canvas，存档走 localStorage。

- 20 关（5 章 × 4 关）· 100 英雄库（每关按 seed 抽 10 名）· 6 类型与克制环 · 142 件武器（携带 ≤6）
- 六种兵将 + 20 个关底 BOSS（含 4 个章节 BOSS，双模板 ×1.6 血）
- 击杀驱动祈字（一次 6 字）· 字级 1–5 · 将星 1–5 · 满级金印头像 · 偏旁飞出攻击
- v3.1：路线改为**阵台中部穿行通道**，通道两侧均为可布阵格；敌人基础移速 ×0.75
- **v4 增量一：普通字落台即成「字兵」单字攻击**（近战 0.75 / 0.9 攻速 / ATK 12-18-27-40-60 / 上限 `min(6, 已开放格−8)`）；英雄字单摆不攻击，只有合成将才输出
- **v4 增量二：格子初始只开 `I=max(12, 2H_min+7, floor(0.35C))` 格**，墨扩建 60/110/180 三段 + 击杀掉落「镇字」自选 4-邻接格，每关共 `I+ΣM+6=C`
- 10 场景 × 12 普通字（字兵字池），与 100 英雄配方字、镇字池三池两两零交集
- **v4.2：BOSS 有效血量独立曲线**：关 1 降至 510（`npm run sim` 可稳定 victory），逐关递增，关 20 维持基线 491789；普通怪 `hpScale` 不变
- **v4.3 修复 D-v4-01（P0）**：阻挡停止距离被夹到实际攻击范围内（守护空手 0.59 / 持盾近战 0.74），不再出现“敌人被定住但无人能打”；`npm run sim -- 9` 可复跑关 9
- **v5：100 条技能 + 159 条武器特效**：6 类型注册表驱动（远程 multihit / 术法 chain·splash·mark），逐次投喂（字↔字、字→英雄、一键投入共用 `feedProgress`），4s 技能间隔，硬控免疫/击退/节流，`speedByWave` 0.65/0.70/0.75
- **v6：英雄真占 2 格（骨牌），两格都阻断连字**；合成落位 `placeHeroPair`（4-邻接对按 弧长→距路→行→列 择优）；移动/交换整对进行并自动转向；射程取两格中**覆盖弧长更长**的一格（`attackCellOf` 纯函数）；投喂拖到任一格命中同一英雄；**武器真实拖拽装备**（右下 270×48 悬浮兵器架，`DragSrc` 增 `zone:'weapon'`，`DRAG` 与 `EQUIP_WEAPON` 共用 `applyEquip`）；布局改离散档位 `p∈{64,56,52,48,44,40,36}`，通道 `g=round(0.22p)`、字框 `b=p−g`、路径留白 `M=round(0.6p−g/2)`；网格 20×12（240 格），`C = v5 容量 + 8`（关 20=56）
- 基准视口 1440×900，五档响应式，界面文案全中文

## 玩法概览

- **目标**：敌人沿冻结的通道由入口走向出口，漏过即扣命；清空全部波次即通关。20 关分 5 章（每章 4 关），关底为 BOSS。
- **阵台**：20×12 网格（240 格），每关初始只开放 `I = max(12, 2H_min+7, floor(0.35C))` 格；「墨」分 60/110/180 三段扩建，击杀掉落的「镇字」可自选一格 4-邻接格开格，最终开放数 `C`（关 20 = 56）。
- **字兵**：普通字落台即成字兵，单字近战（射程 0.75 / 攻速 0.9 / ATK 12-18-27-40-60），上限 `min(6, 已开放格−8)`；英雄字单摆不攻击。
- **连字成英雄**：阵台上同体系配方字按 4-邻接连通即可合成（多重集合匹配，与顺序无关）；英雄占 2 格骨牌，两格都阻断连字。
- **祈字**：击杀推进祈字进度，每次 6 字入字匣（手牌上限 12）。
- **养成**：字级 1–5（同字投喂点数，满级累计 120 点）、将星 1–5；英雄携带 ≤6 件武器，可拖拽装备；共 100 条技能 + 159 条武器特效。
- **存档**：`localStorage`（`zss.save.v3` / `zss.loadout.v3`），无后端。

## 一条命令启动

```bash
npm install
npm run dev          # http://localhost:5173
```

生产构建与本地预览：

```bash
npm run build        # 产物在 dist/
npm run preview      # http://localhost:4173
```

> 数据放在 `public/data/*.json`，由 `scripts/gen-data.ts` 从 `data-src/*.csv` 生成；仓库内已提交生成结果，直接启动即可。

## 命令一览

| 命令 | 作用 | 通过标准 |
|------|------|----------|
| `npm run dev` | 开发服务器（0.0.0.0:5173） | 浏览器可进菜单 |
| `npm test` | Vitest 单测（27 个文件 / 168 用例） | 全绿 |
| `npm run validate` | 数据校验 V-01～V-20 + V5-01～V5-14 + **V6-01～V6-14**（20×12 网格 / 容量 56 / 初始骨牌对与 maxMatching / distToPath=0.5 / 字兵上限 / 路线轴向 / 档位与名字排版 / 敌人字号） | 输出「validate 全绿」「V5 校验全绿」「V6-01~14」 |
| `npm run build` | 生产构建 | 无 TS 报错，产出 `dist/` |
| `npm run typecheck` | `tsc --noEmit` | 无错误 |
| `npm run gen:data` | 由 CSV 重新生成 8 份配置 JSON（含 soldiers/seals 与 20 关通道地图） | 生成后需重跑 validate |
| `npm run sim` | 离线平衡模拟：**「有经验玩家」机器人**（职业优先级成字、贴路阻挡、投喂升星、扩建/洗牌/紧急祈字、灵力满放技能）打第 1 关 | 打印结算 JSON（输出单行 JSON；v5 基线 **victory**；关 1 50 seed 首通 **64%**，见实现说明 §v5.2） |
| `ZSS_SEED=7 npm run sim -- 5` | 固定种子复跑指定关卡（只切关卡，不改策略） | 关 5/10/20 抽样结果见实现说明 §v5.2 |

> **首通率度量口径（唯一）**：仓库内 `scripts/sim-bot.ts` 第 N 关 × 固定 seed 段 `3001–3300`（300 局）的 victory 比例，按 Wilson 95%CI 判定，下界 ≥55% 即通过。输出为单行 JSON（含 `phase/wave/leaks/qi/heroes/upgrades/spentGold/swaps/skillCasts` 等字段），支持 `ZSS_SEED` 与关卡参数。实测关 1 首通 **71.0%（213/300）**，CI **[65.6%, 75.8%]**；详见实现说明 §v5.3。

## 数据生成脚本

运行期配置全部由 `data-src/` 生成，生成结果已提交到 `public/data/`，直接启动即可；改动 CSV 后必须「重新生成 → 重新校验」两步都过。

| 步骤 | 命令 | 输入 → 输出 |
|------|------|-------------|
| 生成配置 | `npm run gen:data` | `data-src/*.csv` + 脚本内设计数值 → `public/data/` 下 9 份 JSON：`types / heroes / weapons / enemies / scenes / levels / soldiers / seals / effects` |
| 校验 | `npm run validate` | `validate-data.ts`（V-01～V-20 + 极简 JSON Schema）+ `validate-v5.ts`（V5-01～V5-14），任一失败即非零退出 |
| 生成图标 | `npm run gen:icons` | 按设计 §4.6 外轮廓规范生成 `public/assets/weapons/{general,exclusive,placeholder}/*.png` 与清单 `weapon-icons.list.tsv`；`npm run validate:icons` 校验 |
| 平衡回归 | `npm run sim`、`ZSS_SEED=7 npm run sim -- 5` | 离线机器人跑指定关卡，输出单行结算 JSON |

- `data-src/` 现有来源：`heroes-v3.csv`（100 英雄配方字）、`heroes-bio-v7.csv`（英雄简介）、`weapons-generic-v3.csv`（武器）、`skills-v5.csv`（技能）、`effects-v5.json`（武器特效）、`levels-v3.csv`（20 关）。
- 路线与可布阵格由 `scripts/gen-data.ts` 内的固定算法一次生成后**冻结**写入 `levels.json`，运行时不生成，也不随随机种子变化。
- 生成器要求确定性：同一份输入重复 `npm run gen:data` 应无 diff；若出现 diff，说明脚本里混入了未固定的随机或时间来源。

## 目录

```
zss-v3/
├─ index.html                 # 唯一 HTML 入口（中文标题 + 样式 + boot 遮罩）
├─ public/
│  ├─ data/                   # 8 份运行期配置：types/heroes/weapons/enemies/scenes/levels/soldiers/seals
│  └─ assets/
│     ├─ bg/                  # 20 张关卡背景（A/B 变体，各含 2560 与 1280 两版）
│     └─ icons/               # UX 矢量图标（类型 6 枚 / 武器 7 类 / 克制环）
├─ src/
│  ├─ config/                 # types.ts（类型唯一来源）、constants.ts（DV 默认值）、loader.ts、index.ts（索引/缓存）
│  ├─ rules/                  # 纯函数内核：range/recipe/damage/typeCounter/weapon/loadout/upgrade/merge/draw/sampling/boss/economy/targeting/skills/board/soldier/seals
│  ├─ state/                  # init.ts（开局）、candidates.ts（候选刷新）、reducer.ts（全部 Action）
│  ├─ sim/                    # 固定步长 1/30s 的十二阶段推进（step.ts）与攻击/技能/击杀（combat.ts）
│  ├─ render/                 # screens.ts（菜单/选关/备战/图鉴）、battle.ts（阵台/Canvas/弹窗/动效）、dom.ts、svg.ts、labels.ts
│  ├─ persist/save.ts         # 存档 v3（zss.save.v3 / zss.loadout.v3）
│  ├─ app/main.ts             # bootstrap + RAF 循环（单帧 ≤5 步、dt ≤0.25s）
│  ├─ util/                   # rng（xorshift32，种子注入）、geom、events
│  └─ styles/                 # tokens.css（UX design tokens）、app.css
├─ scripts/
│  ├─ gen-data.ts             # CSV → JSON（100 英雄 / 142 武器 / 27 敌人 / 10 场景 / 20 关通道地图）
│  ├─ validate-data.ts        # V-01～V-20 + 极简 JSON Schema 校验器
│  ├─ validate-v5.ts          # V5-01～V5-14（技能/特效/预算/速度/静态检查）
│  └─ sim-bot.ts              # 平衡自测机器人（npm run sim）
├─ tests/                     # 168 条单测（rules + sim 集成 + QA 回归 + 字兵/镇字/BOSS 曲线/阻挡死区/v5 投喂·拖放·技能·特效）
├─ docs/                      # PRD v3、设计 v3、实现说明、schema、types、CSV
└─ art/base/                  # 10 张 AI 原图（背景 A 变体源图）
```

## 文档

- [实现说明](docs/implementation-notes.md)：改动范围、AC 对照、口径冲突裁决、未完成项与资产清单
- [产品方案 v3](docs/product-plan-v3.md)、[详细设计 v3](docs/design-v3.md)
- `docs/schema/*.json` 为 9 份数据 Schema（levels 增加实现字段 `hpScale/bossHpMul/sealPityWeight`，enemies 数量按 PRD 修正为 27，新增 soldiers/seals）

## v6 已知偏差（如实登记，不计缺陷）

1. **768 宽窄窗**：`vw < 1024` 允许 36 档（实测 768×1024：`p=36` / `g=8` / 字框 28 / 棋盘 764×476，左右各余 2px，无滚动）。该档位下 5–7 字名字为 12px + 轻微 overhang（仍完整显示、不省略号）；触摸目标 <44px。
2. **`vw ≥ 1024` 但高度不足**（如 1024×600、浏览器缩放）：固定 `p=44`，`.stage` 允许纵向滚动、禁止横向滚动（`overflow-y:auto; overflow-x:hidden`）。1366×768 / 1440×900 / 1280×800 / 1024×768 实测均无滚动。
3. **满级头像 = 底栏左端**（按协调侧 R2 裁定，v6.1 已落地）：16px（≥56 档 20px），不占名字带；名字区恒为 `2p−8`，`nameType()` 仍是唯一排版入口（2 字 26/29、5 字两行 14/16、13px 下限、5 字以下单行）。
4. **敌人字号 = `0.58p` 且 ≥18px（1366 下≈25.5px）**，允许字形外扩出通道；敌人画在 `z=3`、英雄牌 `z=4`，因此不会遮挡完整名字（裁定 R2）。
5. 合成落位的弧长排序用**当前阵容里最高的空手射程桶**做统一探针（`candidates.ts` 唯一构造点）；同一连通块内不同英雄若射程差极大，排序会偏向远射英雄的位置偏好。
6. 竖向牌形按「整块旋转 90°」复用同一排版函数（名字随牌旋转），未做逐字竖排。
7. 兵器架点击装备依赖 `selectedHeroUid`（点阵上英雄即选中）；未选中时点武器只提示。
8. 旧夹具中的单格英雄（`cells.length===1`）走退化分支，仅服务单测与迁移期；`cellKey` 镜像字段保留到 v6.1 再删。

## v6.1 验收修复（10 条 AC）

| AC | 修复 |
|----|------|
| AC-200 / AC-196 / AC-04 | 拖两格英雄时按 `resolveDrag` 的落位结果**同时高亮两格**（含自动转向后的朝向，残影随朝向旋转）；目标非法时两格转**朱砂**（`.drop-invalid`），四邻被占仍整体拒绝并提示「需要相邻 2 格」 |
| AC-201 / AC-04 | 三类拖拽全部改 **Pointer Events**（`pointerdown/move/up`，鼠标与触屏同一路径），移除 HTML5 DnD 与 `draggable`；触屏可完成落字、整对平移、英雄互换、武器拖装，落点仍交同一 `resolveDrag` |
| AC-191 | 补 **120ms** 落格吸附动画（`@keyframes snapIn`，仅 `scale`，不参与判定/冷却） |
| AC-219 | 字兵上限文案含数量：「字兵已满（4 个）」（`soldierCapText(cap)`，拖放与点选共用） |
| AC-12 | 英雄详情新增 **占格（2 格）/ 朝向（横排·竖排）/ 攻击格（坐标）** |
| AC-236 | 悬停射程由 13.2px 粗线改为 **2px 泥金描边**（`rgba(231,194,92,.95)`，与令牌同色）+ 8px 柔光 |
| AC-107 / AC-108 | 满级头像从 token 左下移到**底栏左端**（`[data-k="dock-avatar"]`），16px / ≥56 档 20px，不占名字带 |
| D-07 | validate 摘要不再硬编码：**配方字数与名字字数均由 `heroes.json` 实算后打印**（实测 配方 2:56-3:28-4:14-5:2 / 名字 2:55-3:28-4:15-5:2） |

## 已知简化（详见实现说明）

音效未接入；100 张英雄头像为程序化 SVG 兜底；142 件武器共用 7 类 UX 图标；B 变体背景由 A 变体调色生成；字兵/镇字使用程序化 DOM/Canvas 视觉，未新增位图素材。第 1 关 BOSS 已按 v4.2 曲线下调至 510，`npm run sim` 稳定 victory；关 5/10/20 在「零局外养成」存档下 20 seed 均未通关（多在波 4–5 漏满 30），机器人升级后首关首通率已从 36% 升至 **64%**，说明此前差距主要来自机器人能力而非首关数值，详见实现说明 §v5.2。D-v4-01 阻挡死区已在 v4.3 修复，关 9 波 1 不再停滞。

v5 限制（详见实现说明 §v5.9 与 §v5.1 缺陷修复）：`swap/feedBulk/immune` 三类事件已产生但暂无专属动画；`block`（格挡）与 `groundAir`（坠空）已在效果注册表登记但生成器未分配武器，其中 block 已接入移速停止结算；`fengbo`、`taibaijinxing` 两条技能已按设计 v5.1 改为「荡开」「荡开+默」，V5-14 禁止「修饰 = 主效果」；速度口径为绝对基准，V5-13 静态检查锁死 `ENEMY_SPEED_BASE_MUL` 不进入乘法链。**遗留**：50 seed 首通率实测 36%（设计锚点 55–70%），灵力/技能间隔旋钮内无法提升（36% / 35%），未突破设计预算，待协调侧决定是否调整 BOSS 曲线或机器人策略；字级升级已全部改走点数投喂，`MERGE_TILES`/`FEED_HERO`/`upgradeCost` 旧语义已删除。
