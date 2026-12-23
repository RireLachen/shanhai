/**
 * 《字镇山海》v5 增量类型（合并进 src/config/types.ts；v3 类型保持不动）
 * 对应 schema：effects.v5 / heroes.v5.delta / weapons.v5.delta / levels.v5.delta
 */

/* ================= 效果注册表 effects.json ================= */

export type EffectId =
  | 'stun' | 'knockback' | 'slow' | 'root' | 'silence'
  | 'multihit' | 'chain' | 'splash' | 'pierce'
  | 'spiritRegen' | 'hasteAura' | 'mark' | 'bounty'
  // 武器专用（沿用 v3 词条语义）
  | 'burn' | 'defShred' | 'block' | 'groundAir';

export type EffectCategory = 'control' | 'output' | 'support';
export type EffectPool = 'skill' | 'weapon';
export type ExclusiveGroup =
  | 'hardControl' | 'slowGroup' | 'damageMode' | 'aura' | 'vulnerable' | 'silence' | 'resource' | 'none';
export type StackRule = 'takeStrongRefresh' | 'refreshOnly' | 'addDuration' | 'takeMax' | 'takeMaxRefresh';
export type ImmunePolicy = 'hardControlShared' | 'none';

export interface EffectRange { R: [number, number]; SR: [number, number]; SSR: [number, number]; UR: [number, number]; }

export interface EffectDef {
  id: EffectId;
  name: string;
  category: EffectCategory;
  pools: EffectPool[];
  exclusiveGroup: ExclusiveGroup;
  stackRule: StackRule;
  immunePolicy: ImmunePolicy;
  unit: 'sec' | 'cell' | 'pct' | 'layer' | 'point' | 'gold';
  range: EffectRange;
  targets: [number, number];
  statusKey: string;
  note?: string;
}

export interface EffectsConfig {
  version: 5;
  effects: EffectDef[];
  groups: Record<Exclude<ExclusiveGroup, 'none'>, EffectId[]>;
  mods: { token: string; effect: EffectId; scale: 0.5 | 1 }[];
}

/* ================= 英雄技能（v5 结构） ================= */

export type SkillKind = Exclude<EffectId, 'burn' | 'defShred' | 'block' | 'groundAir'>;

export interface SkillParams {
  hits: number;      // multihit 段数，其余 0
  jumps: number;     // chain 跳数，其余 0
  amount: number;    // spiritRegen 点数 / bounty 墨量，其余 0
  distance: number;  // knockback 距离（格），其余 0
}

export interface SkillConfigV5 {
  id: string;
  name: string;
  category: EffectCategory;
  kind: SkillKind;
  trigger: 'spirit';
  targets: number;   // 1–3
  power: number;     // 伤害系数（每段/每跳）；状态型 0
  duration: number;  // 状态时长；纯伤害 0
  params: SkillParams;
  mods: SkillKind[]; // 0–2
}

/* ================= 武器特效 ================= */

export type WeaponTrigger = 'onHit' | 'proc' | 'onCrit' | 'onKill';

export interface WeaponEffectParams {
  pct: number;
  sec: number;
  targets: number;
  amount: number;
}

export interface WeaponEffectConfig {
  id: EffectId;
  trigger: WeaponTrigger;
  chance: number | null; // proc 必填，其余 null
  params: WeaponEffectParams;
}

/* ================= 关卡增量 ================= */

export interface LevelConfigV5Delta {
  /** 波 1–3 = 0.65；波 4–5 = 0.70；波 ≥6 取默认 0.75 */
  speedByWave: [number, number, number, number, number];
}

/* ================= 拖放语义 ================= */

export type DragKind = 'place' | 'move' | 'swap' | 'feed-tile' | 'feed-hero' | 'noop' | 'reject';

export type DragSrc =
  | { zone: 'hand'; tileId: number }
  | { zone: 'cell'; cellKey: string };

export interface DragDecision {
  kind: DragKind;
  code?: RejectCodeV5;
  message?: string;
  src: DragSrc;
  dst: { zone: 'cell'; cellKey: string };
}

export type RejectCodeV5 =
  | 'NOT_RECIPE_CHAR'
  | 'HERO_TO_CHAR'
  | 'CELL_SEALED'
  | 'SWAP_LOCKED'
  | 'TILE_LEVEL_CAP'
  | 'STAR_CAP'
  | 'NO_MATERIAL';

/* ================= 投喂 ================= */

export interface FeedProgress {
  /** 总点数 = ptsOf(level) + feedPoints（兵级） */
  total: number;
  levelAfter: 1 | 2 | 3 | 4 | 5;
  /** 0–1，L5 恒 1 */
  progress: number;
}

export interface FeedStarProgress {
  star: 1 | 2 | 3 | 4 | 5;
  progress: number;     // 向下一星的进度 0–1
  nextNeed: number;     // 下一星还需点数；5★ 为 0
}

/* ================= 运行时增量（手工合并到既有接口） ================= */

export interface CharTileV5Delta { feedPoints: number; }

export interface HeroRuntimeV5Delta {
  bornStar: 1 | 2 | 3 | 4 | 5;
  starPoints: number;
  lastSkillTick: number;
}

export interface EnemyRuntimeV5Delta {
  controlLog: number[];              // 最近 10s 硬控施加 tick，≤3
  controlImmuneUntilTick: number;
  knockbackLog: number[];            // 最近 6s 击退 tick，≤2
  silencedUntilTick: number;
  weaponEffectTicks: number[];       // 1s 内武器特效，≤3
  markPct: number;
  markUntilTick: number;
}

export interface BattleStateV5Delta {
  swapLockUntilTick: number;
  stats: {
    feedCount: number;
    skillCasts: number;
    effectThrottled: number;
    knockbackApplied: number;
    controlImmune: number;
  };
}

/* ================= 伤害入口增量 ================= */

export interface SkillDamageInput {
  hero: { id: string; rank: 'R' | 'SR' | 'SSR' | 'UR'; element: '金' | '木' | '水' | '火' | '土' | null };
  typeDef: { id: string; baseAtk: number; damageType: 'phys' | 'magic'; innateArmorPen: number };
  star: number;
  target: { type: string; def: number; res: number; element: '金' | '木' | '水' | '火' | '土' | null; markPct: number };
  /** 6×6 克制矩阵（与 DamageParts.counter 同源，不要传单值） */
  counter: Record<string, Record<string, number>>;
  skillMul: number; // 技能倍率 × 将星强化 × 专属 1.1
}

/* ================= v5 常量 ================= */

export interface ConstantsV5 {
  FEED_POINTS: [1, 2, 6, 24, 120];
  STAR_STEP_BASE: 12;          // 第 S 星需 12×S 点
  SKILL_MIN_INTERVAL_TICKS: 120; // 4s
  ENERGY_ON_HIT: 2;
  ENERGY_ON_KILL: 10;
  HARD_CONTROL_WINDOW_TICKS: 300;   // 10s
  HARD_CONTROL_MAX: 3;
  CONTROL_IMMUNE_TICKS: 120;        // 4s
  KNOCKBACK_CAP: 0.8;
  KNOCKBACK_BOSS_RESIST: 0.75;
  KNOCKBACK_WINDOW_TICKS: 180;      // 6s
  KNOCKBACK_MAX_PER_WINDOW: 2;
  WEAPON_EFFECT_WINDOW_TICKS: 30;   // 1s
  WEAPON_EFFECT_MAX: 3;
  SWAP_LOCK_TICKS: 6;               // 180ms
  SPEED_BY_WAVE_DEFAULT: 0.75;
  SKILL_VFX_MAX: 8;
}
