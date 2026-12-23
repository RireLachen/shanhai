/**
 * 《字镇山海》v3 配置与运行时类型（唯一来源）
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

export interface SkillConfig {
  id: string;
  name: string;
  template: 'damage' | 'control' | 'buff' | 'heal'; // heal 在 v3 降级为 buff
  power: number;
  params: { radius: number; durationSec: number; targets: number };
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
  heroQuota: Record<Rank, number>;
  waveCount: number;
  waves: WaveConfig[];
  bossId: string;
  starThresholds: { twoStarQi: number };
  tutorialId: string | null;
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
}

export type BuffKind = 'atkSpeed' | 'atkUp' | 'slow' | 'stun' | 'root' | 'block' | 'defShred' | 'burn';

export interface Buff {
  kind: BuffKind;
  value: number;
  remainTicks: number;
  sourceUid?: number;
}

export interface HeroRuntime {
  uid: number;
  heroId: string;
  cellKey: CellKey;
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
}

export interface LoadoutState {
  locked: boolean; // 进入战斗后 true（DV-87）
  carried: string[]; // ≤6，顺序即槽位
}

export type BattlePhase = 'prep' | 'wave' | 'victory' | 'defeat';

export interface BattleStats {
  merges: number;
  upgrades: number;
  feeds: number;
  kills: number;
  leaks: number;
  draws: number;
  elapsedTicks: number;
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
}

export interface Candidate {
  heroId: string;
  cells: CellKey[];
  spawnCell: CellKey;
  spawnDist: number;
  previewStar: number;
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
  | { kind: 'tileUp'; tick: number; cellKey: CellKey };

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
  | 'DRAW_NO_CHARGE';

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
  | { type: 'PLACE_TILE'; tileId: number; targetCell: CellKey }
  | { type: 'MOVE_TILE'; from: CellKey; to: CellKey }
  | { type: 'MOVE_HERO'; heroUid: number; targetCell: CellKey }
  | { type: 'SELECT_TILE'; tileId: number | null }
  | { type: 'SELECT_HERO'; heroUid: number | null }
  | { type: 'MERGE_TILES'; a: number; b: number }
  | { type: 'FEED_HERO'; targetUid: number; materialUid: number }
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
  | { type: 'TOAST'; text: string; ticks: number };
