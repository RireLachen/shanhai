/**
 * 全局常量：只放 PRD v3 第 12 章（DV-69~124）与设计 §8（D-01~40）的数值。
 * 禁止在规则层散落魔法数字。
 */
import type { WeaponClass } from './types';

export const STEP = 1 / 30;
export const TICKS_PER_SEC = 30;
export const MAX_STEPS_PER_FRAME = 5;
export const DT_CLAMP_SEC = 0.25;

/* ---------------- 经济（B9） ---------------- */
export const QI_INIT = 30;
export const HAND_CAP = 12; // D-04
export const EXPAND_COSTS = [60, 110, 180] as const;
export const SHUFFLE_COST = 40;
export const EMERGENCY_DRAW_COST = 60;
export const EMERGENCY_DRAW_MAX = 2;
export const MELT_GOLD = 6; // D-05
export const WAVE_GOLD_BASE = 15;
export const WAVE_GOLD_PER = 5; // 15 + 5×波序
export const KILL_GOLD = 1;

/* ---------------- 祈字（B3/B4） ---------------- */
export const KILL_PER_DRAW = 8;
export const DRAW_BATCH = 6;
export const DRAW_CHARGE_MAX = 2;
export const HERO_CHAR_P = 0.62;
export const MAX_SAME_IN_BATCH = 2;
export const DRAW_REROLL = 3;
export const OPENING_HAND = 6; // AC-57
export const PITY_GAP_EVERY = 5; // 保底 A
export const PITY_NO_PROGRESS = 3; // 保底 B

/* ---------------- 字级 / 将星（B6/B7） ---------------- */
export const TILE_LEVEL_CAP = 5;
export const STAR_CAP = 5;
export const STAR_COEF_STEP = 0.25;
// 字级投喂点数为唯一货币（FEED_POINTS），旧 UPGRADE_COST 已随 D-03 删除

/* ---------------- 伤害（5.3 / 3.7） ---------------- */
export const CRIT_RATE = 0.05;
export const CRIT_MUL = 1.5;
export const ARMOR_K = 200;
export const RANK_COEF: Record<string, number> = { R: 1.0, SR: 1.35, SSR: 1.9, UR: 2.6 };
export const COUNTER_MIN = 0.64;
export const COUNTER_MAX = 1.56;
export const EMPTY_HAND_ATK_MUL = 0.5;
export const EMPTY_HAND_DERIVE = 0.8;
export const ARMOR_PEN_CAP = 0.8;
export const EXCLUSIVE_SKILL_MUL = 1.1;
export const REFLECT_MUL = 0.7; // T3 反震
export const REFLECT_STOP_TICKS = 12; // 0.4s

/* ---------------- 敌人成长（DV-113） ---------------- */
export const ENEMY_HP_PER_WAVE = 0.1;
export const ENEMY_SPEED_PER_WAVE = 0.03;
export const ENEMY_DEF_PER_WAVE = 0.15;
export const ENEMY_SPEED_CAP = 1.6;
/** v3.1：敌人基础移速整体 ×0.75（−25%），波次成长与关卡 speedFactor 不变 */
export const ENEMY_SPEED_BASE_MUL = 0.75;
export const BOSS_BASE_HP = 9000;
export const CHAPTER_BOSS_MUL = 1.6;

/* ---------------- 灵力（v5：命中 +2 / 击杀 +10，删除被动回灵） ---------------- */
export const ENERGY_MAX = 100;
export const ENERGY_ON_HIT = 2;
export const ENERGY_ON_KILL = 10;
export const SKILL_MIN_INTERVAL_TICKS = 4 * TICKS_PER_SEC;

/* ---------------- v5 投喂 / 控制 / 击退 / 特效 ---------------- */
export const FEED_POINTS = [1, 2, 6, 24, 120] as const;
export const STAR_STEP_BASE = 12;
export const HARD_CONTROL_WINDOW_TICKS = 10 * TICKS_PER_SEC;
export const HARD_CONTROL_MAX = 3;
export const CONTROL_IMMUNE_TICKS = 4 * TICKS_PER_SEC;
export const KNOCKBACK_CAP = 0.8;
export const KNOCKBACK_BOSS_RESIST = 0.75;
export const KNOCKBACK_WINDOW_TICKS = 6 * TICKS_PER_SEC;
export const KNOCKBACK_MAX_PER_WINDOW = 2;
export const WEAPON_EFFECT_WINDOW_TICKS = TICKS_PER_SEC;
export const WEAPON_EFFECT_MAX = 3;
export const SWAP_LOCK_TICKS = 6;
export const SPEED_BY_WAVE_DEFAULT = 0.75;
export const SKILL_VFX_MAX = 8;

/* ---------------- 兼容旧导入（v5 已不再被动回灵） ---------------- */
export const ENERGY_REGEN_TICKS = 60;
export const ENERGY_REGEN_PER_2S = 2;
export const SKILL_STAR_3_MUL = 1.2;
export const SKILL_STAR_5_MUL = 1.4;

/* ---------------- BOSS 模板（§3.9） ---------------- */
export const BOSS_ROTATE_TICKS = 20 * TICKS_PER_SEC;
export const BOSS_SUMMON_TICKS = 15 * TICKS_PER_SEC;
export const BOSS_SPLIT_THRESHOLDS = [0.7, 0.4];

/* ---------------- 表现（§4） ---------------- */
export const RADICAL_DURATION_MS = 270;
export const RADICAL_FLY_MS = 120;
/** v7：全局飞行体 60 的旧口径已删除，改由 VFX_*_POOL 分池（§5.6） */
export const AURA_MAX_TARGETS = 6;
export const MAX_CANDIDATES = 3;
export const MAX_SUBSET_NODES = 50000;
export const MAX_AURA_RADIUS = 3;

/* ---------------- 字兵（v4 增量一，DV-126~139） ---------------- */
// v4 起普通字池按场景配置（scenes.json 的 soldierChars），不再有全局 24 字池。
export const SOLDIER_RANGE = 0.75;
export const SOLDIER_ATK_SPEED = 0.9;
export const SOLDIER_TARGETS = 1;
export const SOLDIER_ATK_BY_LEVEL = [12, 18, 27, 40, 60] as const;

/* ---------------- v7：字库 / 就地熔兵 / 攻击表现 ---------------- */
/** 就地熔兵 +3 墨（字匣熔解仍 MELT_GOLD=6） */
export const MELT_BOARD_GOLD = 3;
/** 视觉事件队列上限：超出丢最旧视觉，不影响伤害 */
export const FX_QUEUE_MAX = 1024;
/** 字库条目上限：12 兵 + ≤50 配方 + 5 镇字面（协调侧裁定 5 字面 × 6 格容量） */
export const LIBRARY_ENTRY_CAP = 67;
/** 字库开→可交互预算（p95） */
export const LIBRARY_OPEN_BUDGET_MS = 50;
/** 五类视觉池（互不挤占） */
export const VFX_FLYING_POOL = 24;
export const VFX_MELEE_POOL = 16;
export const VFX_HERO_RADICAL_POOL = 12;
export const VFX_SOLDIER_RADICAL_POOL = 12;
export const VFX_HIT_POOL = 48;
export const VFX_OUTLINE_MS = 80;
export const VFX_LOW_DURATION_SCALE = 0.6;
export const VFX_LOW_CAP_SCALE = 0.5;
/** 降档滞回（§5.7） */
export const VFX_LOW_FPS = 50;
export const VFX_OFF_FPS = 40;
export const VFX_HIGH_FPS = 55;
export const VFX_LOW_HOLD_MS = 3000;
export const VFX_OFF_HOLD_MS = 3000;
export const VFX_HIGH_HOLD_MS = 10000;

/* ---------------- 镇字 / 格子开放（v4 增量二，DV-151~168） ---------------- */
export const SEAL_MAX_PER_LEVEL = 6;
export const SEAL_PITY_WEIGHT = 6;
export const SEAL_DROP_RATE = { minion: 0.03, general: 0.25, boss: 1 } as const;
export const SEAL_CHARS_BY_CHAPTER = ['镇', '开', '启', '辟', '拓'] as const;
/** 初始开放 I = max(12, 2×H_min+7, floor(0.35C))；C 为可布阵格上限（v6） */
export const INITIAL_OPEN_MIN = 12;
export const INITIAL_OPEN_RATIO = 0.35;
/** 按章的最低可玩英雄数：一 2 / 二 3 / 三 4 / 四 5 / 五 6 */
export const H_MIN_BY_CHAPTER: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 2, 2: 3, 3: 4, 4: 5, 5: 6 };
/** v6 阵台上限 */
export const GRID_MAX = { cols: 20, rows: 12 } as const;
export const CAPACITY_MAX = 56;
export const SEAL_MAX = 6;

/** 唯一入口：I = max(12, 2×H_min+7, floor(0.35C)) */
export function initialOpenOfV6(capacity: number, chapter: number): number {
  const h = H_MIN_BY_CHAPTER[(chapter as 1 | 2 | 3 | 4 | 5)] ?? 2;
  return Math.max(INITIAL_OPEN_MIN, 2 * h + 7, Math.floor(INITIAL_OPEN_RATIO * capacity));
}

/* ---------------- v6 渲染几何（与 UX 05 渲染契约一致） ---------------- */
/** 格距档位：从大到小试装；36 档仅 vw < 1024 生效 */
export const PITCH_TIERS = [64, 56, 52, 48, 44, 40, 36] as const;
/** vw ≥ 1024 的硬下限 */
export const MIN_TIER_WIDE = 44;
export const NARROW_VW = 1024;
/** 棋盘外距（含阴影溢出） */
export const OUTER_MARGIN = 8;
/** 通道宽 g = round(0.22p) */
export const GAP_RATIO = 0.22;
/** 路径留白 M = round(0.6p − g/2)：使最外路径中心到棋盘边恰为 0.6p */
export const PATH_MARGIN_RATIO = 0.6;
/** 名字排版：5 字起两行 3+2；13px 硬下限，禁止省略号 */
export const NAME_FS_MIN = 13;
export const NAME_RATIO: Record<number, number> = { 2: 0.6, 3: 0.44, 4: 0.4 };
export const NAME_RATIO_DEFAULT = 0.34;
export const NAME_BAND_TOP = 3;
export const NAME_CHANNEL_WINDOW = 4;
export const NAME_SIDE_RESERVE = 8;
/** 满级头像（底栏左端）尺寸：≥56 档 20px，其余 16px */
export const DOCK_AVATAR_SIZE = 16;
export const DOCK_AVATAR_SIZE_WIDE = 20;
/** 兵器架槽位数 */
export const RACK_SLOTS = 6;


/**
 * 字级 L5 徽记 / 字兵偏旁飞出用表（v4：10 场景 × 12 普通字）。
 * 未收录的字回退为「满」印记（AC-109）/ 字兵回退「手」（DV-147）。
 */
export const RADICAL_OF: Record<string, string> = {
  // 荒村野渡
  渡: '氵', 村: '木', 墟: '土', 垣: '土', 篱: '竹', 炊: '火', 桥: '木', 舟: '舟', 滩: '氵', 苇: '艹', 陌: '阝', 畦: '田',
  // 混沌初开
  鸿: '氵', 蒙: '艹', 溟: '氵', 氤: '气', 氲: '气', 浮: '氵', 沉: '氵', 垠: '土', 寥: '宀', 廓: '广', 穹: '穴', 元: '二',
  // 九幽毒泽
  沼: '氵', 瘴: '疒', 苔: '艹', 菌: '艹', 蛭: '虫', 蚓: '虫', 潭: '氵', 渚: '氵', 湫: '氵', 腐: '肉', 腥: '月', 淤: '氵',
  // 不周山墟
  柱: '木', 砾: '石', 崖: '山', 嶂: '山', 壑: '土', 巅: '山', 岫: '山', 矶: '石', 垩: '土', 罅: '缶', 崩: '山', 堑: '土',
  // 封神劫火
  烬: '火', 燧: '火', 燎: '火', 炽: '火', 炬: '火', 烽: '火', 燹: '火', 焦: '灬', 炭: '火', 灰: '火', 煤: '火', 焚: '火',
  // 万仙阵
  幡: '巾', 箓: '竹', 坛: '土', 罡: '罒', 卦: '卜', 爻: '爻', 篆: '竹', 醮: '酉', 斋: '文', 磬: '石', 铎: '钅', 旌: '方',
  // 火焰山
  岩: '山', 熔: '火', 炙: '火', 燥: '火', 灼: '火', 烘: '火', 窑: '穴', 炉: '火', 硫: '石', 硝: '石', 烁: '火', 焱: '火',
  // 东海龙宫
  潮: '氵', 汐: '氵', 涌: '氵', 涛: '氵', 澜: '氵', 贝: '贝', 珊: '王', 瑚: '王', 鲸: '鱼', 蜃: '虫', 涎: '氵', 渊: '氵',
  // 幽冥地府
  幽: '幺', 泉: '水', 魂: '鬼', 柩: '木', 棺: '木', 隧: '阝', 磷: '石', 狱: '犭', 龛: '龙', 盂: '皿', 香: '香', 纸: '纟',
  // 天庭云阙
  阙: '门', 阶: '阝', 霞: '雨', 霓: '雨', 虹: '虫', 曦: '日', 皎: '白', 苍: '艹', 岚: '山', 露: '雨', 霜: '雨', 雾: '雨',
};

/** L5.5 偏旁飞出：武器类 → 默认偏旁（PRD §7.3） */
export const WEAPON_CLASS_RADICAL: Record<WeaponClass, string> = {
  sword: '刂',
  axe: '斤',
  bow: '弓',
  spear: '矛',
  talisman: '玉',
  music: '音',
  heavy: '皿',
};
export const EMPTY_HAND_RADICAL = '手';

/* ---------------- 文案（中文，禁止英文占位 AC-85） ---------------- */
export const TEXT = {
  handFull: '字匣已满，请先熔字或布阵',
  noGold: '墨不足',
  mergeStale: '字组已变化，请重新选择',
  targetHero: '该格已被英雄占用',
  occupied: '该格已被占用',
  outOfBoard: '只能放在阵台格内',
  invalidTile: '字牌不存在',
  maxExpand: '阵台已达最大',
  noTarget: '当前无可作用目标',
  levelLocked: '尚未解锁',
  cellLocked: '该格尚未解锁',
  noCandidate: '当前没有可成的字组',
  threeStarNote: '★★★ 将于后续版本开放',
  noAudio: '本版本无音频',
  drawNoCharge: '祈字次数不足：击杀累计 8 权重可祈字',
  emergencyCap: '紧急祈字本关已达 2 次',
  starCap: '将星已满',
  weaponNotOwned: '尚未获得该武器',
  weaponNotCarried: '该武器未携带',
  weaponSlotFull: '最多携带 6 件',
  weaponDuplicate: '同一武器只能携带 1 份',
  weaponTypeMismatch: '该武器仅限对应类型',
  weaponExclusiveOther: '专属武器不可转移',
  weaponInUse: '该武器已被装备',
  weaponLocked: '战斗中不可增删携带武器',
  loadoutEmpty: '允许空手出战（全英雄 ATK ×0.5）',
  noUpgradeMaterial: '没有同字同级的材料',
  tileLevelCap: '已到字级上限 L5',
  normalOnlyMelt: '该字牌不可熔解',
  meltBoardOnly: '字匣熔解 +6 墨；阵台字兵请用「就地熔兵」+3 墨',
  /** v7：满格提示（禁止「字兵已满」/「/6」角标） */
  boardFull: '阵台已满，可熔兵腾格',
  boardFullHint: '可「熔最低 2 兵」或把字兵取回字匣',
  meltNotSoldier: '就地熔兵只针对字兵',
  meltNotOnBoard: '请走字匣熔解 +6 墨',
  meltBoardGain: '+3 墨',
  sealNone: '没有可用镇字，击杀攻击者可获得',
  sealMax: '本关镇字已开满 6 格',
  sealNotAdjacent: '只能开放与已开放格相邻的格子',
  sealNoCandidate: '当前没有可开放的相邻格',
  sealGain: '获得 1 个镇字',
  notRecipeChar: '不是该英雄的配方字',
  heroToChar: '英雄不能与字牌换位',
  heroPairBlocked: '需要相邻 2 格',
  weaponTargetNotHero: '武器只能装到英雄身上',
  weaponTargetSoldier: '字兵不可装备武器',
  cellSealed: '该格被封印，暂时无法放置',
  swapLocked: '正在交换，请稍候',
  noMaterial: '没有可投入的材料',
  feedAll: '一键投入',
} as const;
