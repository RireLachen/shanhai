/**
 * 字兵规则（v4 增量一，v7 去上限）：普通字落台即兵，单字即可攻击。
 * 纯函数：不读 DOM、不用 Math.random / Date.now；参数一律从配置注入。
 * v7 删除 soldierCap / SOLDIER_CAP_HARD / SOLDIER_RESERVED_CELLS / capPerLevel：
 * 字兵只受「已开放且为空」的格约束（R7-4），不再有 4/6/8 分层上限。
 */
import type { BattleState, BoardOccupancy, LevelConfig, MeltBoardResult, SoldiersConfig } from '../config/types';
import type { GameContext } from '../config/index';
import { MELT_BOARD_GOLD, SOLDIER_ATK_BY_LEVEL, TEXT } from '../config/constants';
import { openCellSet } from './seals';
import type { AttackParams } from './weapon';

export type TileRole = 'soldier' | 'ingredient';

/** 本关场景的 12 个普通字（字兵字池） */
export function soldierPoolOf(ctx: GameContext, level: LevelConfig): string[] {
  return ctx.soldierPoolFor(level);
}

/** v7：兵字集合缓存（每关一次），避免 56 兵 × 12 字 includes 退化 */
const poolCache = new Map<string, Set<string>>();

export function soldierCharSet(ctx: GameContext, level: LevelConfig): Set<string> {
  const pool = soldierPoolOf(ctx, level);
  const key = pool.join('');
  const hit = poolCache.get(key);
  if (hit) return hit;
  const set = new Set(pool);
  poolCache.set(key, set);
  return set;
}

/** 落子身份判定：只看字面归属，不看玩家意图（DV-125 / 9 章） */
export function resolveTileRole(ctx: GameContext, level: LevelConfig, char: string): TileRole {
  return soldierCharSet(ctx, level).has(char) ? 'soldier' : 'ingredient';
}

export function isSoldierChar(ctx: GameContext, level: LevelConfig, char: string): boolean {
  return resolveTileRole(ctx, level, char) === 'soldier';
}

/** 兵级成长：只成长 ATK（DV-130） */
export function soldierAtk(cfg: SoldiersConfig, level: number): number {
  const table = cfg.atkByLevel.length > 0 ? cfg.atkByLevel : [...SOLDIER_ATK_BY_LEVEL];
  const idx = Math.min(table.length - 1, Math.max(0, Math.floor(level) - 1));
  return table[idx] ?? 12;
}

/** 阵台上的字兵数量（字兵格不阻断连通，但占 1 格） */
export function soldierCount(state: BattleState, ctx: GameContext, level: LevelConfig): number {
  const pool = soldierCharSet(ctx, level);
  let n = 0;
  for (const cell of Object.values(state.cells)) {
    if (cell.content.kind !== 'char') continue;
    const tile = state.tiles[cell.content.tileId];
    if (tile && pool.has(tile.char)) n += 1;
  }
  return n;
}

/**
 * v7 角标口径（§3.3）：`字兵 N · 空余 F`。
 * 一次 openCellSet 扫描，禁止逐格 isCellOpen（cellOrderIndex 为 O(n)）。
 * 英雄占 2 格（两格都非空），兵/素材各 1 格。
 */
export function boardOccupancy(state: BattleState, ctx: GameContext, level: LevelConfig): BoardOccupancy {
  const pool = soldierCharSet(ctx, level);
  const openSet = openCellSet(level, state);
  let soldiers = 0;
  let occupied = 0;
  for (const cell of Object.values(state.cells)) {
    if (!openSet.has(cell.key)) continue;
    if (cell.content.kind === 'empty') continue;
    occupied += 1;
    if (cell.content.kind === 'char') {
      const tile = state.tiles[cell.content.tileId];
      if (tile && pool.has(tile.char)) soldiers += 1;
    }
  }
  const open = openSet.size;
  const free = Math.max(0, open - occupied);
  const tone: BoardOccupancy['tone'] = free === 0 ? 'full' : free <= 3 ? 'warn' : 'ok';
  return {
    soldiers,
    occupied,
    open,
    free,
    capacity: level.capacity,
    tone,
    text: `字兵 ${soldiers} · 空余 ${free}`,
  };
}

function cellOfTile(state: BattleState, tileId: number): string | null {
  for (const [key, cell] of Object.entries(state.cells)) {
    if (cell.content.kind === 'char' && cell.content.tileId === tileId) return key;
  }
  return null;
}

/**
 * 就地熔兵（唯一语义入口，§3.5）：阵台字兵 → 移除、+3 墨、清冷却、push 视觉事件。
 * 「熔最低 2 兵」批量动作内部逐个调用本函数，不出现第二套结算。
 * markDirty / refresh / 校验候选由 reducer 在调用后统一执行（与 applyTileFeed 同路径）。
 */
export function meltSoldierOnBoard(
  state: BattleState,
  ctx: GameContext,
  level: LevelConfig,
  tileId: number,
): MeltBoardResult {
  const tile = state.tiles[tileId];
  if (!tile) return { ok: false, code: 'TILE_NOT_FOUND', message: TEXT.invalidTile };
  const key = cellOfTile(state, tileId);
  if (!key) return { ok: false, code: 'MELT_NOT_ON_BOARD', message: TEXT.meltNotOnBoard };
  if (!isSoldierChar(ctx, level, tile.char)) {
    return { ok: false, code: 'MELT_NOT_SOLDIER', message: TEXT.meltNotSoldier };
  }
  state.cells[key]!.content = { kind: 'empty' };
  delete state.tiles[tileId];
  delete state.soldierCooldowns[tileId];
  state.gold += MELT_BOARD_GOLD;
  state.stats.goldEarned += MELT_BOARD_GOLD;
  state.fx.push({ kind: 'meltBoard', tick: state.tick, cellKey: key, char: tile.char, level: tile.level });
  return { ok: true, tileId, char: tile.char, level: tile.level, goldGain: 3 };
}

/** 字兵攻击参数：近战 / 0.75 / 0.9 / 单体 / 物理 / 不可对空 / 破甲 0（DV-126~133） */
export function soldierParams(cfg: SoldiersConfig): AttackParams {
  return {
    range: cfg.range,
    atkSpeed: cfg.atkSpeed,
    targets: { kind: 'single', count: cfg.targets, radius: 0 },
    antiAir: cfg.antiAir,
    damageType: cfg.damageType,
    armorPen: cfg.armorPen,
    atkMul: 1,
  };
}
