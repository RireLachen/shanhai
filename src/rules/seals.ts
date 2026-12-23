/**
 * 镇字与格子开放（v4 增量二）：三层格子模型 + 4-邻接解锁 + 掉落保底。
 * 纯函数：RNG 由调用方注入（rngValue），不读 Math.random / Date.now。
 */
import type {
  BattleState,
  CellKey,
  LevelConfig,
  RangeCoverage,
  RejectCode,
  SealsConfig,
  Tier,
} from '../config/types';
import { SEAL_CHARS_BY_CHAPTER, SEAL_MAX_PER_LEVEL, SEAL_PITY_WEIGHT, TEXT } from '../config/constants';
import { cellKey, parseKey } from './board';

export function cellOrderIndex(level: LevelConfig, key: CellKey): number {
  return level.unlockOrder.findIndex(([c, r]) => cellKey(c, r) === key);
}

/** 已开放 = unlockOrder 前缀 ∪ 镇字解锁格 */
export function isCellOpen(level: LevelConfig, state: BattleState, key: CellKey): boolean {
  const idx = cellOrderIndex(level, key);
  if (idx < 0) return false;
  if (idx < state.unlockedCount) return true;
  return state.sealUnlocked.includes(key);
}

/** 已开放格数：前缀格（含被镇字提前开掉的）与镇字格去重 */
export function openCellCount(level: LevelConfig, state: BattleState): number {
  const prefix = Math.max(0, Math.min(level.capacity, state.unlockedCount));
  let extra = 0;
  for (const key of state.sealUnlocked) {
    const idx = cellOrderIndex(level, key);
    if (idx >= prefix) extra += 1;
  }
  return Math.min(level.capacity, prefix + extra);
}

export function openCellSet(level: LevelConfig, state: BattleState): Set<CellKey> {
  const out = new Set<CellKey>();
  level.unlockOrder.forEach(([c, r], i) => {
    if (i < state.unlockedCount) out.add(cellKey(c, r));
  });
  for (const key of state.sealUnlocked) out.add(key);
  return out;
}

/** 候选格：未开放、在可布阵集内、且与任一已开放格 4-邻接 */
export function sealCandidateCells(level: LevelConfig, state: BattleState): CellKey[] {
  const open = openCellSet(level, state);
  const buildable = new Set(level.buildable.map(([c, r]) => cellKey(c, r)));
  const out: CellKey[] = [];
  for (const key of buildable) {
    if (open.has(key)) continue;
    const { col, row } = parseKey(key);
    const neighbors = [cellKey(col + 1, row), cellKey(col - 1, row), cellKey(col, row + 1), cellKey(col, row - 1)];
    if (neighbors.some((n) => open.has(n))) out.push(key);
  }
  out.sort((a, b) => cellOrderIndex(level, a) - cellOrderIndex(level, b));
  return out;
}

export interface UnlockCheck {
  ok: boolean;
  code?: RejectCode;
  message?: string;
}

/** 解锁合法性：持镇字 + 未满 6 + 目标未开 + 与已开放格 4-邻接（DV-163） */
export function canUnlockCell(level: LevelConfig, state: BattleState, key: CellKey, max = SEAL_MAX_PER_LEVEL): UnlockCheck {
  if (state.seals <= 0) return { ok: false, code: 'SEAL_NONE', message: TEXT.sealNone };
  if (state.sealUnlocked.length >= max) return { ok: false, code: 'SEAL_MAX', message: TEXT.sealMax };
  if (openCellCount(level, state) >= level.capacity) return { ok: false, code: 'SEAL_MAX', message: TEXT.sealMax };
  if (isCellOpen(level, state, key)) return { ok: false, code: 'OCCUPIED', message: '该格已开放' };
  if (sealCandidateCells(level, state).includes(key)) return { ok: true };
  return { ok: false, code: 'SEAL_NOT_ADJACENT', message: TEXT.sealNotAdjacent };
}

/** 「就近」自动择位：距路线最近，同距按 unlockOrder 先后（DV-164） */
export function nearestSealCandidate(
  level: LevelConfig,
  state: BattleState,
  coverage: Record<CellKey, RangeCoverage>,
): CellKey | null {
  const candidates = sealCandidateCells(level, state);
  if (candidates.length === 0) return null;
  let best: CellKey | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const key of candidates) {
    const d = coverage[key]?.distToPath ?? 99;
    if (d < bestDist - 1e-9) {
      best = key;
      bestDist = d;
    }
  }
  return best;
}

/** 按章节替换字面：第一章「镇」…第五章「拓」，功能完全等价（DV-155） */
export function sealCharOfChapter(chapter: number, cfg?: SealsConfig): string {
  const chars = cfg?.chars.length ? cfg.chars : [...SEAL_CHARS_BY_CHAPTER];
  return chars[Math.min(chars.length - 1, Math.max(0, chapter - 1))] ?? '镇';
}

export function sealDropRate(cfg: SealsConfig, tier: Tier): number {
  if (tier === 'boss') return cfg.dropRate.boss;
  if (tier === 'general') return cfg.dropRate.general;
  return cfg.dropRate.minion;
}

export interface SealDropInput {
  tier: Tier;
  killWeight: number;
  seals: number;
  sealsEarned: number;
  sealPity: number;
  rngValue: number;
  cfg: SealsConfig;
  /** 本关保底权重（默认 6，DV-168 可下调到 5） */
  pityWeight?: number;
}

export interface SealDropResult {
  drop: boolean;
  seals: number;
  sealsEarned: number;
  sealPity: number;
}

/**
 * 掉落判定：单次掉率 兵 3% / 将 25% / BOSS 100%；独立权重保底每满 P 必掉 1。
 * 满 6 个后停止掉落，不折墨（DV-159~161）。
 */
export function rollSealDrop(input: SealDropInput): SealDropResult {
  const max = input.cfg.maxPerLevel > 0 ? input.cfg.maxPerLevel : SEAL_MAX_PER_LEVEL;
  if (input.sealsEarned >= max) {
    return { drop: false, seals: input.seals, sealsEarned: input.sealsEarned, sealPity: input.sealPity };
  }
  const pityWeight = input.pityWeight && input.pityWeight > 0 ? input.pityWeight : SEAL_PITY_WEIGHT;
  let pity = input.sealPity + input.killWeight;
  let drop = false;
  if (pity >= pityWeight) {
    drop = true;
    pity = 0;
  } else {
    const rate = sealDropRate(input.cfg, input.tier);
    if (input.rngValue < rate) {
      drop = true;
      pity = 0;
    }
  }
  if (!drop) return { drop: false, seals: input.seals, sealsEarned: input.sealsEarned, sealPity: pity };
  return { drop: true, seals: input.seals + 1, sealsEarned: input.sealsEarned + 1, sealPity: pity };
}

/**
 * 按 waves.json 实算「第 6 个镇字到手波次」（AC-168）。
 * 只计保底（不放大利好随机 3%/25%），得到可复现的最保守值。
 */
export function sixthSealWave(level: LevelConfig, pityWeight: number, weightOf: (enemyId: string) => number): number | null {
  const p = pityWeight > 0 ? pityWeight : SEAL_PITY_WEIGHT;
  let cumulative = 0;
  for (const wave of level.waves) {
    for (const group of wave.groups) cumulative += Math.max(1, weightOf(group.enemyId)) * group.count;
    if (Math.floor(cumulative / p) >= SEAL_MAX_PER_LEVEL) return wave.index;
  }
  return null;
}

export function sealGoalWave(level: LevelConfig): number {
  // DV-168：关 1 ≤ 波 7；其余关 ≤ 波数 × 0.75（向上取整）
  return level.index === 1 ? 7 : Math.ceil(level.waveCount * 0.75);
}
