/**
 * 《字镇山海》v4 配置与运行时类型（唯一来源）
 * 放置位置：src/config/types.ts（替换 v1 同名文件）
 * 与 docs/schema/*.v3.schema.json 一一对应；字段注释里的 DV/AC 编号指 PRD v3 第 11/12 章。
 */

/* ================= 基础枚举 ================= */

export type TypeId = 'melee' | 'ranged' | 'pierce' | 'caster' | 'guard' | 'support';
export type WeaponClass = 'sword' | 'axe' | 'bow' | 'spear' | 'talisman' | 'music' | 'heavy';
export type Rarity = 'common' | 'rare' | 'epic' | 'legend' | 'exclusive';
export type Rank = 'R' | 'SR' | 'SSR' | 'UR';
export type Element = '金' | '木' | '水' | '火' | '土';
export type Myth = '洪荒' | '山海' | '封神' | '西游' | '天庭幽冥';
export type DamageType = 'phys' | 'magic';
export type Tier = 'bing' | 'general' | 'boss';
export type BossTemplate = 'T1' | 'T2' | 'T3' | 'T4';
export type TargetKind = 'single' | 'multi' | 'splash' | 'aura';
export type CellKey = string; // "col,row"
export type LevelId = string; // "level-1" … "level-20"

export interface Vec2 {
  x: number;
  y: number;
}

/* ================= types.json ================= */

export interface TypeDef {
  id: TypeId;
  name: string; // 近战型 / 远程型 / …
  baseAtk: number; // DV-70
  baseRange: number; // DV-71（空手基数）
  baseAtkSpeed: number; // DV-72（空手基数）
  targetKind: TargetKind; // 空手目标模式
  antiAir: false; // DV-94：空手一律不可对空
  damageType: DamageType;
  innateArmorPen: number; // 术法型 0.30
  weaponClasses: WeaponClass[]; // 3.4 硬映射
  trait: string;
}

export interface TypesConfig {
  version: 3;
  types: TypeDef[];
  counter: Record<TypeId, Record<TypeId, number>>; // 6×6，取值 0.8/1.0/1.25
  combat: {
    counterClampMin: 0.64;
    counterClampMax: 1.56;
    elementBeats: 1.25;
    elementBeaten: 0.8;
    elementNeutral: 1.0;
  };
}

/* ================= heroes.json ================= */

export type EffectId =
  | 'stun' | 'knockback' | 'slow' | 'root' | 'silence'
  | 'multihit' | 'chain' | 'splash' | 'pierce'
  | 'spiritRegen' | 'hasteAura' | 'mark' | 'bounty'
  | 'burn' | 'defShred' | 'block' | 'groundAir';
export type EffectCategory = 'control' | 'output' | 'support';
export type EffectPool = 'skill' | 'weapon';
export type StackRule = 'takeStrongRefresh' | 'refreshOnly' | 'addDuration' | 'takeMax' | 'takeMaxRefresh';
export type SkillKind = Exclude<EffectId, 'burn' | 'defShred' | 'block' | 'groundAir'>;

export interface EffectDef {
  id: EffectId;
  name: string;
  category: EffectCategory;
  pools: EffectPool[];
  exclusiveGroup: string;
  stackRule: StackRule;
  immunePolicy: 'hardControlShared' | 'none';
  unit: 'sec' | 'cell' | 'pct' | 'layer' | 'point' | 'gold';
  range: { R: [number, number]; SR: [number, number]; SSR: [number, number]; UR: [number, number] };
  targets: [number, number];
  statusKey: string;
  note?: string;
}

export interface EffectsConfig {
  version: 5;
  effects: EffectDef[];
  groups: Record<string, EffectId[]>;
  mods: { token: string; effect: EffectId; scale: 0.5 | 1 }[];
}

export interface SkillParams {
  hits: number;
  jumps: number;
  amount: number;
  distance: number;
}

export interface SkillConfig {
  id: string;
  name: string;
  category: EffectCategory;
  kind: SkillKind;
  trigger: 'spirit';
  targets: number;
  power: number;
  duration: number;
  params: SkillParams;
  mods: SkillKind[];
}

export interface HeroConfig {
  id: string;
  name: string;
  chars: string[]; // 2–5 字配方；顺序不计
  rank: Rank;
  myth: Myth;
  type: TypeId;
  element: Element | null;
  glyph: string | null; // 偏旁覆盖值；null = 拆字表推导
  exclusiveWeaponId: string;
  skill: SkillConfig;
  /** v7：英雄简介（≤60 字）；产品数据未到时可缺省，UI 自动降级 */
  bio?: string;
}

export interface HeroesConfig {
  version: 3;
  heroes: HeroConfig[];
}

/* ================= weapons.json ================= */

export interface WeaponTargets {
  kind: TargetKind;
  count: number; // multi 用
  radius: number; // splash / aura 用
}

export type WeaponTrigger = 'onHit' | 'proc' | 'onCrit' | 'onKill';

export interface WeaponEffectConfig {
  id: EffectId;
  trigger: WeaponTrigger;
  chance: number | null;
  params: { pct: number; sec: number; targets: number; amount: number };
}

export interface WeaponConfig {
  id: string;
  name: string;
  kind: 'generic' | 'exclusive';
  weaponClass: WeaponClass;
  rarity: Rarity;
  atkMul: number; // 1.00 / 1.20 / 1.45 / 1.75；专属 1.45
  range: number;
  atkSpeed: number;
  targets: WeaponTargets;
  antiAir: boolean;
  damageType: DamageType;
  armorPen: number;
  affix: string | null; // DSL：critRate:0.03;slowOnHit:0.2;block:1.5 …
  iconId: string;
  swingId: string;
  ownerHeroId?: string; // 仅专属
  unlockLevel?: number | null; // 首通产出关；null = 非首通产出
  /** v5：武器特效 0–2 条 */
  effects?: WeaponEffectConfig[];
}

export interface WeaponsConfig {
  version: 3;
  initialWeaponIds: string[];
  weapons: WeaponConfig[];
}

/* ================= enemies.json ================= */

export interface EnemyConfig {
  id: string;
  name: string;
  tier: Tier;
  type: TypeId;
  baseHp: number;
  speed: number;
  def: number;
  res: number;
  element: Element | null;
  leakCost: number; // 兵 1 / 将 3 / BOSS 10
  killWeight: 1 | 3 | 10;
  airborne: boolean;
  tags: string[];
  bossTemplates: BossTemplate[];
  special?: 'immuneSlow' | 'energyOnHit' | 'sealCell' | 'splitHeads' | 'reflectRanged' | null;
}

export interface EnemiesConfig {
  version: 3;
  enemies: EnemyConfig[];
}

/* ================= levels.json ================= */

export interface RouteConfig {
  points: Vec2[]; // 格缝折线，整数坐标
  length: number; // 弧长（格缝）
}

export interface SpawnGroup {
  enemyId: string;
  count: number;
  intervalSec: number;
  delaySec: number;
}

export interface WaveConfig {
  index: number;
  prepSec: number;
  groups: SpawnGroup[];
  rewardGold: number;
  isBossWave: boolean;
}

export interface ExpansionConfig {
  cost: number;
  add: number;
}

export interface LevelConfig {
  id: LevelId;
  index: number;
  chapter: 1 | 2 | 3 | 4 | 5;
  chartName: string;
  sceneId: string;
  variant: 'A' | 'B';
  grid: { cols: number; rows: number };
  capacity: number;
  initialUnlocked: number;
  unlockOrder: [number, number][];
  expansions: ExpansionConfig[];
  buildable: [number, number][];
  route: RouteConfig;
  initialQi: 30;
  speedFactor: number;
  /** 实现补充：本关敌人血量成长（CSV hpScale） */
  hpScale: number;
  /** v4.2：仅作用于关底 BOSS 的有效血量系数（普通怪不受影响） */
  bossHpMul: number;
  /** v5：波 1–5 移速折扣；波 ≥6 取 0.75 */
  speedByWave: [number, number, number, number, number];
  heroQuota: Record<Rank, number>;
  waveCount: number;
  waves: WaveConfig[];
  bossId: string;
  starThresholds: { twoStarQi: number };
  tutorialId: string | null;
  /** v4：镇字保底权重（默认 6；DV-168 越界时该关下调到 5） */
  sealPityWeight: number;
}

export interface LevelsConfig {
  version: 3;
  levels: LevelConfig[];
}

/* ================= scenes.json ================= */

export interface SceneVariant {
  key: 'A' | 'B';
  label: string;
  bgImage: string;
  bgImage1280: string;
}

export interface SceneConfig {
  id: string;
  name: string;
  myth: Myth;
  tone: string;
  routeStyle: string;
  difficulty: '低' | '低-中' | '中' | '中-高' | '高' | '最高';
  palette: string[];
  variants: SceneVariant[];
  prompt?: { zh: string; en: string; negative: string };
  /** v4：本场景普通字（字兵）字池，12 字；与英雄配方字、镇字池零交集 */
  soldierChars: string[];
  soldierTheme?: string;
  readability?: {
    dimOverlay: 'rgba(28,42,46,0.35)';
    brightnessRange: [number, number];
    contrastMax: number;
    saturationMax: number;
  };
}

export interface ScenesConfig {
  version: 3;
  scenes: SceneConfig[];
}

/* ================= soldiers.json（v4 DV-126~139） ================= */

export interface SoldiersConfig {
  version: 3;
  class: 'melee';
  range: number;
  atkSpeed: number;
  targets: number;
  antiAir: false;
  damageType: DamageType;
  armorPen: number;
  crit: number;
  element: null;
  atkByLevel: number[]; // 12 / 18 / 27 / 40 / 60
  // v7：capPerLevel 已删除（字兵只受已开放格约束，R7-4）
}

/* ================= seals.json（v4 DV-155~162） ================= */

export interface SealsConfig {
  version: 3;
  chars: string[]; // 按章节：镇 / 开 / 启 / 辟 / 拓
  dropRate: { minion: number; general: number; boss: number };
  pityWeight: number; // 每满 6 击杀权重必掉 1
  maxPerLevel: number; // 6
  spares: string[]; // 备选替换字（不参与掉落）
}

/* ================= 存档（schemaVersion 3） ================= */

export interface SaveData {
  schemaVersion: 3;
  saveSeed: number;
  unlockedLevels: number;
  levelStars: Partial<Record<LevelId, 0 | 1 | 2>>;
  levelSeeds: Partial<Record<LevelId, number>>;
  clearedLevels: number[];
  ownedWeapons: string[];
  obtainedHeroes: string[];
  chapterCleared: number[];
  totals: { clears: number; kills: number; draws: number };
  settings: {
    autoSkill: boolean;
    sound: boolean;
    effect: 'on' | 'off' | 'keyOnly';
    emergencyDraw: boolean;
  };
}

/* ================= 规则层核心结构 ================= */

export interface Interval {
  s0: number;
  s1: number;
}

/** 一格对一条路线的覆盖；byRange 的键为射程桶（0.05 量化，字符串化数字） */
export interface RangeCoverage {
  cellKey: CellKey;
  distToPath: number;
  byRange: Record<string, Interval[]>; // key = rangeBucket(range)
  coveredArc: Record<string, number>;
  crossfire: Record<string, number>; // 合并后间隔 ≥0.5 的区间数
}

export interface CoverageTable {
  buckets: number[]; // 升序
  cells: Record<CellKey, RangeCoverage>;
}

/* ================= 局内运行时 ================= */

export type CellContent =
  | { kind: 'empty' }
  | { kind: 'char'; char: string; tileId: number }
  | { kind: 'hero'; heroUid: number };

export interface CellState {
  key: CellKey;
  col: number;
  row: number;
  content: CellContent;
  sealedUntilTick: number; // 封印（赤面鬼将）
}

export interface CharTile {
  tileId: number;
  char: string;
  level: 1 | 2 | 3 | 4 | 5; // 兵级
  /** v5：逐次投喂累计点数（局内，不入存档） */
  feedPoints?: number;
}

export type BuffKind = 'atkSpeed' | 'atkUp' | 'slow' | 'stun' | 'root' | 'block' | 'defShred' | 'burn' | 'silence' | 'mark' | 'groundAir';

export interface Buff {
  kind: BuffKind;
  value: number;
  remainTicks: number;
  sourceUid?: number;
}

export interface HeroRuntime {
  uid: number;
  heroId: string;
  /** @deprecated v6 兼容镜像 = anchor；唯一写入口 setHeroCells()；v6.1 删除 */
  cellKey: CellKey;
  /** v6：真正占用的两格（4-邻接）；长度 1 仅用于迁移期/旧夹具的退化态 */
  cells?: [CellKey, CellKey] | [CellKey];
  /** v6：主格 = 横向左格 / 竖向上格 */
  anchor?: CellKey;
  /** v6：骨牌朝向，由两格几何决定 */
  orient?: Orient;
  star: 1 | 2 | 3 | 4 | 5;
  weaponId: string | null; // null = 空手（DV-89）
  energy: number;
  cooldownTicks: number;
  buffs: Buff[];
  passiveStacks: number;
  attackCount: number;
  blockCooldownTicks: number;
  regenTicks: number;
  prevStar: number; // 用于 4→5 金印动画
  /** 实现补充：T3 反震停火截止 tick */
  stopUntilTick: number;
  /** v5：出生星（投喂不变） */
  bornStar?: 1 | 2 | 3 | 4 | 5;
  /** v5：投喂累计点数 */
  starPoints?: number;
  /** v5：上次技能释放 tick（4s 间隔） */
  lastSkillTick?: number;
}

export interface EnemyRuntime {
  uid: number;
  enemyId: string;
  tier: Tier;
  type: TypeId;
  s: number; // 沿路线弧长
  hp: number;
  maxHp: number;
  speed: number;
  def: number;
  res: number;
  element: Element | null;
  airborne: boolean;
  leakCost: number;
  killWeight: 1 | 3 | 10;
  effects: Buff[];
  boss?: {
    templates: BossTemplate[];
    rotateUntilTick: number;
    rotateIndex: number;
    nextSummonTick: number;
    nextRotateTick: number;
    splitDone: number[]; // 已触发的血量阈值（0.7/0.4）
    reflectActive: boolean;
  };
  alive: boolean;
  /** v5 局内状态 */
  controlLog?: number[];
  controlImmuneUntilTick?: number;
  knockbackLog?: number[];
  silencedUntilTick?: number;
  weaponEffectTicks?: number[];
  markPct?: number;
  markUntilTick?: number;
}

export interface LoadoutState {
  locked: boolean; // 进入战斗后 true（DV-87）
  carried: string[]; // ≤6，顺序即槽位
}

export type BattlePhase = 'prep' | 'wave' | 'victory' | 'defeat';

export interface BattleStats {
  /** 实现补充：本局获得墨（击杀 +1，不含波次奖励） */
  goldEarned: number;
  /** 实现补充：累计造成伤害（用于动效开关一致性校验） */
  damageDealt: number;
  merges: number;
  upgrades: number;
  feeds: number;
  kills: number;
  leaks: number;
  draws: number;
  elapsedTicks: number;
  /** v4：字兵击杀数与字兵伤害（AC-148） */
  soldierKills: number;
  soldierDamage: number;
  /** v5 调优统计 */
  feedCount?: number;
  skillCasts?: number;
  effectThrottled?: number;
  knockbackApplied?: number;
  controlImmune?: number;
}

export interface BattleState {
  levelId: LevelId;
  phase: BattlePhase;
  tick: number;
  qi: number;
  gold: number;
  waveIndex: number;
  prepTicksLeft: number;
  killCount: number; // 击杀权重累计
  drawCharges: number; // 0..2
  drawsUsed: number;
  noProgressDraws: number; // 连续无进展次数（保底用）
  emergencyDrawUsed: number; // 0..2
  hand: CharTile[];
  cells: Record<CellKey, CellState>;
  heroes: Record<number, HeroRuntime>;
  enemies: EnemyRuntime[];
  loadout: LoadoutState;
  spawnQueue: { enemyId: string; atTick: number }[];
  drawRngState: number;
  combatRngState: number;
  /** v7 武预装：heroId → weaponId；合成时自动装备，仅本次战斗有效 */
  preload?: Record<string, string>;
  candidates: Candidate[];
  candidatesDirty: boolean;
  boardSignature: string;
  selectedTileId: number | null;
  selectedHeroUid: number | null;
  selectedWeaponId: string | null;
  pendingMerge: { candidates: Candidate[]; openedAtTick: number } | null;
  stats: BattleStats;
  fx: FxEvent[]; // 只写不读的动效事件队列（渲染层消费）
  lastReject: { code: RejectCode; message: string } | null;
  tileSeq: number;
  uidSeq: number;
  /** 实现补充：字牌登记表（阵台字牌离开字匣后仍需保留兵级） */
  tiles: Record<number, CharTile>;
  /** 实现补充：已解锁格数（unlockOrder 前缀长度） */
  unlockedCount: number;
  /** 实现补充：已购买扩建次数 */
  expandStage: number;
  /** 实现补充：框选匹配（空数组 = 全阵台） */
  matchSelection: CellKey[];
  /** 实现补充：本关抽中的 10 名英雄 id */
  heroPoolIds: string[];
  /** 实现补充：关底 BOSS 漏过山门（漏过不得判定通关，AC-49 / PRD 9.2） */
  bossLeaked?: boolean;
  /** v4：镇字解锁的格（追加在 unlockOrder 前缀之外，每关 ≤6） */
  sealUnlocked: CellKey[];
  /** v4：镇字栏可用数量（进字匣之外，上限 6） */
  seals: number;
  /** v4：本关累计获得镇字（含已用），达到 6 后停止掉落 */
  sealsEarned: number;
  /** v4：镇字保底权重累计（兵 1 / 将 3 / BOSS 10） */
  sealPity: number;
  /** v4：字兵攻击冷却，按字牌 id 记录（阵台就地合并后重置） */
  soldierCooldowns: Record<number, number>;
  /** v5：交换锁截止 tick */
  swapLockUntilTick?: number;
}

export interface Candidate {
  heroId: string;
  cells: CellKey[];
  /** v6：实际落位两格（替代 v5 的 spawnCell） */
  spawnCells: [CellKey, CellKey];
  spawnAnchor: CellKey;
  orient: Orient;
  /** v6 口径：min(distToPath(a), distToPath(b)) */
  spawnDist: number;
  previewStar: number;
}

/* ================= v6 两格单位 ================= */

export type Orient = 'h' | 'v';

export interface Pair {
  /** 两格，4-邻接；anchor 必在其中 */
  cells: [CellKey, CellKey];
  anchor: CellKey;
  orient: Orient;
}

/** 落位打分探针（禁止在评分里现算点到折线距离） */
export interface PairProbe {
  arcOf(cellKey: CellKey): number;
  distOf(cellKey: CellKey): number;
}

/** 兵器架槽位（派生视图，零新状态） */
export interface RackSlot {
  weaponId: string;
  holderUid: number | null;
  holderName?: string;
}

/** 名字排版决策结果 */
export interface NameType {
  fs: number;
  lines: 1 | 2;
}

/* ================= 配方索引（实现补充） ================= */

export interface RecipeIndex {
  exact: Map<string, string[]>;
  maxCountByChar: Map<string, number>;
  minLen: number;
  maxLen: number;
  recipeCharSet: Set<string>;
}

/* ================= 动效事件（表现层唯一输入） ================= */

export type FxEvent =
  | {
      kind: 'radical';
      tick: number;
      heroUid: number;
      fromCell: CellKey;
      toEnemyUid: number;
      crit: boolean;
      weaponClass: WeaponClass | 'empty';
      glyph: string;
      durationMs: 270;
      variant: 'single' | 'splash' | 'pierce';
    }
  | { kind: 'swing'; tick: number; heroUid: number; weaponClass: WeaponClass | 'empty'; durationMs: number }
  | { kind: 'hit'; tick: number; enemyUid: number; amount: number; crit: boolean }
  | { kind: 'skill'; tick: number; heroUid: number; durationMs: number }
  | { kind: 'starUp'; tick: number; heroUid: number; from: number; to: number }
  | { kind: 'merge'; tick: number; cells: CellKey[]; heroUid: number }
  | { kind: 'tileUp'; tick: number; cellKey: CellKey }
  | {
      kind: 'soldierRadical';
      tick: number;
      cellKey: CellKey;
      toEnemyUid: number;
      glyph: string;
      durationMs: 270;
    }
  | { kind: 'sealUnlock'; tick: number; cellKey: CellKey }
  | { kind: 'sealGain'; tick: number }
  | { kind: 'swap'; tick: number; a: CellKey; b: CellKey; durationMs: 180 }
  | { kind: 'feedBulk'; tick: number; count: number }
  | { kind: 'immune'; tick: number; enemyUid: number }
  /** v7：每次武器攻击 1 条；只含 class + 目标快照，不含伤害与时序（D-v7-14） */
  | {
      kind: 'weaponAttack';
      tick: number;
      heroUid: number;
      cellKey: CellKey;
      weaponClass: WeaponClass;
      variant: 'single' | 'splash' | 'pierce';
      targets: { uid: number; s: number; crit: boolean }[];
    }
  /** v7：就地熔兵的纯视觉事件（不参与结算） */
  | { kind: 'meltBoard'; tick: number; cellKey: CellKey; char: string; level: number };

/* ================= 拒绝码（UI 文案唯一来源） ================= */

export type RejectCode =
  | 'OUT_OF_BOARD'
  | 'CELL_LOCKED'
  | 'OCCUPIED'
  | 'HAND_FULL'
  | 'NO_GOLD'
  | 'MAX_EXPAND'
  | 'TILE_NOT_FOUND'
  | 'TILE_LEVEL_CAP'
  | 'TILE_LEVEL_MISMATCH'
  | 'NO_MATERIAL'
  | 'NO_CANDIDATE'
  | 'MERGE_STALE'
  | 'W_NOT_OWNED'
  | 'W_NOT_CARRIED'
  | 'W_SLOT_FULL'
  | 'W_DUPLICATE'
  | 'W_TYPE_MISMATCH'
  | 'W_EXCLUSIVE_OTHER'
  | 'W_IN_USE'
  | 'W_LOADOUT_LOCKED'
  | 'NO_TARGET'
  | 'STAR_CAP'
  | 'EMERGENCY_CAP'
  | 'DRAW_NO_CHARGE'
  /** v7：F=0 且本次操作需要一个空格（X-v7-13） */
  | 'BOARD_FULL'
  | 'MELT_NOT_SOLDIER'
  | 'MELT_NOT_ON_BOARD'
  | 'SEAL_NONE'
  | 'SEAL_MAX'
  | 'SEAL_NOT_ADJACENT'
  | 'MELT_BOARD_ONLY'
  | 'NOT_RECIPE_CHAR'
  | 'HERO_TO_CHAR'
  /** v6：武器落点类别错误 / 字兵 / 英雄平移两格都不合法 */
  | 'W_TARGET_NOT_HERO'
  | 'W_TARGET_SOLDIER'
  | 'HERO_PAIR_BLOCKED'
  | 'CELL_SEALED'
  | 'SWAP_LOCKED';

/* ================= 拖放（v6：唯一决策链） ================= */

export type DragKind =
  | 'place' | 'move' | 'swap' | 'feed-tile' | 'feed-hero'
  | 'hero-move' | 'hero-swap' | 'equip-weapon'
  | 'recall'
  | 'noop' | 'reject';

export type DragSrc =
  | { zone: 'hand'; tileId: number }
  | { zone: 'cell'; cellKey: CellKey }
  | { zone: 'weapon'; weaponId: string };

/** 投放区：格 或 字匣整条 */
export type DragDst = { zone: 'cell'; cellKey: CellKey } | { zone: 'hand' };

export interface DragDecision {
  kind: DragKind;
  code?: RejectCode;
  message?: string;
  src: DragSrc;
  dst: DragDst;
  /** 两格落位：预览与执行共用同一对象（AC-200） */
  pair?: Pair;
  heroUid?: number;
  otherUid?: number;
}

/* ================= Action ================= */

export type Action =
  | { type: 'GO_MENU' }
  | { type: 'GO_SELECT' }
  | { type: 'GO_CODEX' }
  | { type: 'OPEN_LOADOUT'; levelId: LevelId }
  | { type: 'TOGGLE_LOADOUT_WEAPON'; weaponId: string }
  | { type: 'CONFIRM_LOADOUT'; levelId: LevelId }
  | { type: 'START_LEVEL'; levelId: LevelId }
  | { type: 'RESTART_LEVEL' }
  | { type: 'NEXT_LEVEL' }
  | { type: 'DRAG'; src: DragSrc; dst: CellKey | { zone: 'hand' } }
  | { type: 'FEED_ALL'; target: { kind: 'hero'; uid: number } | { kind: 'tile'; tileId: number } }
  | { type: 'PLACE_TILE'; tileId: number; targetCell: CellKey }
  | { type: 'MOVE_TILE'; from: CellKey; to: CellKey }
  | { type: 'MOVE_HERO'; heroUid: number; targetCell: CellKey }
  | { type: 'SELECT_TILE'; tileId: number | null }
  | { type: 'SELECT_HERO'; heroUid: number | null }
  /** v5.1：字匣内字↔字投喂（与阵台拖放、一键投入共用 feedProgress，K-03 第四入口） */
  | { type: 'FEED_TILE'; targetTileId: number; sourceTileId: number }
  | { type: 'COMMIT_MERGE' }
  | { type: 'CHOOSE_CANDIDATE'; heroId: string }
  | { type: 'CLOSE_MODAL' }
  | { type: 'EQUIP_WEAPON'; heroUid: number; weaponId: string }
  | { type: 'UNEQUIP_WEAPON'; heroUid: number }
  | { type: 'DRAW' }
  | { type: 'EMERGENCY_DRAW' }
  | { type: 'EXPAND_BOARD' }
  | { type: 'SHUFFLE_HAND' }
  | { type: 'MELT_TILE'; tileId: number }
  | { type: 'CAST_SKILL'; heroUid: number }
  | { type: 'SET_EFFECT'; value: 'on' | 'off' | 'keyOnly' }
  | { type: 'SIM_STEP' }
  | { type: 'TOAST'; text: string; ticks: number }
  /* 实现补充 */
  | { type: 'OPEN_HERO_DETAIL'; heroUid: number }
  | { type: 'SET_PRELOAD_WEAPON'; heroId: string; weaponId: string | null }
  | { type: 'CLEAR_PRELOAD' }
  | { type: 'OPEN_WEAPON_PICKER'; heroUid: number }
  | { type: 'RECALL_TILE'; cellKey: CellKey }
  | { type: 'UNLOCK_CELL'; cellKey: CellKey }
  | { type: 'UNLOCK_NEAREST' }
  | { type: 'SET_EMERGENCY_DRAW'; value: boolean }
  | { type: 'SET_MATCH_SELECTION'; cells: CellKey[] }
  | { type: 'SET_AUTO_SKILL'; value: boolean }
  | { type: 'SET_SPEED'; value: 1 | 2 }
  | { type: 'RECOMMEND_LOADOUT' }
  | { type: 'RESET_SAVE' }
  /* v7：就地熔兵（两个 UI 触发点共用同一语义函数） */
  | { type: 'MELT_SOLDIER'; tileId: number }
  | { type: 'MELT_LOWEST_SOLDIERS'; count: 2 };

/* ================= 页面 / UI（实现补充） ================= */

export type Screen = 'boot' | 'menu' | 'select' | 'loadout' | 'battle' | 'result' | 'defeat' | 'codex';

export interface UiState {
  modal: 'none' | 'candidates' | 'heroDetail' | 'weaponPicker' | 'result' | 'defeat';
  detailHeroUid: number | null;
  tutorialStep: number;
  toast: { text: string; untilTick: number } | null;
}

export interface BattleResult {
  levelId: LevelId;
  win: boolean;
  stars: 1 | 2;
  goldEarned: number;
  kills: number;
  leaks: number;
  draws: number;
  /** 实现补充：合成次数（AC-19） */
  merges: number;
  /** 实现补充：字级升级次数（AC-19） */
  upgrades: number;
  /** v4：字兵击杀 / 伤害（AC-148） */
  soldierKills: number;
  soldierDamage: number;
  durationTicks: number;
  /** v8：本局是否为首通（首通才发武器，重复通关不掉） */
  firstClear: boolean;
  firstClearWeaponId: string | null;
  unlockedLevel: number;
}

export interface GameState {
  screen: Screen;
  battle: BattleState | null;
  save: SaveData;
  loadoutLevelId: string | null;
  loadoutDraft: string[];
  /** v7 武预装：heroId → weaponId，仅本次备战有效，不写存档 */
  loadoutPreload: Record<string, string>;
  speed: 1 | 2;
  result: BattleResult | null;
  ui: UiState;
  unlockNotice: string | null;
}

/* ================= v7：字库只读派生快照 ================= */

export type CharLibraryKind = 'recipe' | 'soldier' | 'seal';

export interface CharLibraryEntry {
  char: string;
  kinds: CharLibraryKind[];
  /** 字匣 + 阵台同字总数；镇字 = battle.seals */
  owned: number;
  maxLevel: 0 | 1 | 2 | 3 | 4 | 5;
  /** L2=+1 … L5=+4；maxLevel<2 时 0 */
  plus: 0 | 1 | 2 | 3 | 4;
  /** 本关 10 名英雄中含该字的全部 heroId */
  heroIds: string[];
  source: 'board' | 'drop';
}

export interface CharLibraryHeroGroup {
  heroId: string;
  name: string;
  type: TypeId;
  rank: Rank;
  /** 该英雄全部配方字（原顺序） */
  chars: string[];
  /** A 栏实际展示的字（共享字只归首见组） */
  claimed: string[];
  allShared: boolean;
}

export interface CharLibrarySnapshot {
  levelId: string;
  groups: CharLibraryHeroGroup[];
  recipe: CharLibraryEntry[];
  soldiers: CharLibraryEntry[];
  /** C 栏：5 个镇字面（镇/开/启/辟/拓），本章字为 active */
  seals: CharLibraryEntry[];
  /** 本章对应的镇字（active 标记用） */
  seal: CharLibraryEntry;
  sealSlots: { cap: 6; used: number };
  /** recipe + soldiers + seals，≤67 */
  totalEntries: number;
  signature: string;
}

/* ================= v7：字兵占用与就地熔兵 ================= */

export interface BoardOccupancy {
  soldiers: number;
  occupied: number;
  open: number;
  free: number;
  capacity: number;
  tone: 'ok' | 'warn' | 'full';
  text: string;
}

export interface MeltBoardResult {
  ok: boolean;
  tileId?: number;
  char?: string;
  level?: number;
  goldGain?: 3;
  code?: Extract<RejectCode, 'TILE_NOT_FOUND' | 'MELT_NOT_SOLDIER' | 'MELT_NOT_ON_BOARD'>;
  message?: string;
}
