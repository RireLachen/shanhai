/**
 * v6 合成落位：在配方连通子集内挑一对 4-邻接格（骨牌）。
 * 纯函数：不读 DOM、不用 Math.random / Date.now。
 * 评分口径（D-v6-04）：可攻击弧长(max) → 距路(min) → 行升 → 列升。
 * v7：新增 canPlaceTile()（字牌落格唯一语义，PLACE_TILE 与 resolveDrag 共用）。
 */
import type { BattleState, CellKey, CharTile, LevelConfig, Pair, PairProbe, RejectCode } from '../config/types';
import type { GameContext } from '../config/index';
import { TILE_LEVEL_CAP, TEXT } from '../config/constants';
import { isCellOpen } from './seals';
import { boardOccupancy } from './soldier';
import { parseKey } from './board';

const keyOf = (c: number, r: number): CellKey => `${c},${r}`;

/** 子集内所有 4-邻接 2 格对（行优先枚举，天然去重且稳定） */
export function dominoCandidates(subset: readonly CellKey[]): [CellKey, CellKey][] {
  const set = new Set(subset);
  const out: [CellKey, CellKey][] = [];
  const ordered = [...subset].sort((a, b) => {
    const pa = parseKey(a);
    const pb = parseKey(b);
    return pa.row - pb.row || pa.col - pb.col;
  });
  for (const key of ordered) {
    const { col, row } = parseKey(key);
    const right = keyOf(col + 1, row);
    const down = keyOf(col, row + 1);
    if (set.has(right)) out.push([key, right]);
    if (set.has(down)) out.push([key, down]);
  }
  return out;
}

export function pairScore(pair: Pair, probe: PairProbe): { cov: number; dist: number; row: number; col: number } {  const [a, b] = pair.cells;
  const cov = Math.max(probe.arcOf(a), probe.arcOf(b));
  const dist = Math.min(probe.distOf(a), probe.distOf(b));
  const pa = parseKey(a);
  const pb = parseKey(b);
  return { cov, dist, row: Math.min(pa.row, pb.row), col: Math.min(pa.col, pb.col) };
}

function betterScore(
  a: { cov: number; dist: number; row: number; col: number },
  b: { cov: number; dist: number; row: number; col: number },
): boolean {
  if (a.cov > b.cov + 1e-9) return true;
  if (a.cov < b.cov - 1e-9) return false;
  if (a.dist < b.dist - 1e-9) return true;
  if (a.dist > b.dist + 1e-9) return false;
  if (a.row !== b.row) return a.row < b.row;
  return a.col < b.col;
}

/** 落位择优；|subset|≥2 且连通时必有解（设计 §3.3） */
export function placeHeroPair(subset: readonly CellKey[], probe: PairProbe): Pair {
  const pairs = dominoCandidates(subset);
  if (pairs.length === 0) throw new Error('落位失败：子集内没有 4-邻接 2 格对');
  let best: Pair | null = null;
  let bestScore: { cov: number; dist: number; row: number; col: number } | null = null;
  for (const [a, b] of pairs) {
    const pa = parseKey(a);
    const pb = parseKey(b);
    const orient = pa.row === pb.row ? 'h' : 'v';
    const anchor = orient === 'h' ? (pa.col <= pb.col ? a : b) : (pa.row <= pb.row ? a : b);
    const pair: Pair = { cells: [a, b], anchor, orient };
    const sc = pairScore(pair, probe);
    if (!bestScore || betterScore(sc, bestScore)) {
      best = pair;
      bestScore = sc;
    }
  }
  return best!;
}

/**
 * 二分图最大匹配（Kuhn）：初始区 ≤19 点，代价可忽略。
 * 匹配不能由连通性推出（§7.5 反例：蜘蛛图 n=9 最大匹配仅 4），故必须实算。
 */
export function maxMatching(cells: readonly CellKey[]): number {  const set = new Set(cells);
  const adj = new Map<CellKey, CellKey[]>();
  for (const key of cells) {
    const { col, row } = parseKey(key);
    const nb: CellKey[] = [];
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const k = keyOf(col + dc, row + dr);
      if (set.has(k)) nb.push(k);
    }
    adj.set(key, nb);
  }
  const isBlack = (k: CellKey): boolean => {
    const { col, row } = parseKey(k);
    return (col + row) % 2 === 0;
  };
  const blacks = cells.filter(isBlack);
  const matchOf = new Map<CellKey, CellKey>();
  const tryAugment = (u: CellKey, seen: Set<CellKey>): boolean => {
    for (const v of adj.get(u) ?? []) {
      if (seen.has(v)) continue;
      seen.add(v);
      const cur = matchOf.get(v);
      if (!cur || tryAugment(cur, seen)) {
        matchOf.set(v, u);
        return true;
      }
    }
    return false;
  };
  let matched = 0;
  for (const u of blacks) if (tryAugment(u, new Set())) matched += 1;
  return matched;
}

/* ================= v7：字牌落格唯一语义 ================= */

export type PlaceCheck =
  | { ok: true; effect: 'place' | 'feed' }
  | { ok: false; code: RejectCode; message: string };

/**
 * 字牌落到某格的唯一判定（§3.2）：只判「这格能不能接」，不判「现在有几个兵」。
 * 判定顺序固定（两入口必须一致）：越界 → 未开放 → 封印 → 英雄 → 空 → 同字 → 异字 → 缺牌。
 */
export function canPlaceTile(
  state: BattleState,
  level: LevelConfig,
  ctx: GameContext,
  tile: CharTile,
  target: CellKey,
): PlaceCheck {
  const cell = state.cells[target];
  if (!cell) return { ok: false, code: 'OUT_OF_BOARD', message: TEXT.outOfBoard };
  if (!isCellOpen(level, state, target)) return { ok: false, code: 'CELL_LOCKED', message: TEXT.cellLocked };
  if (state.tick < cell.sealedUntilTick) return { ok: false, code: 'CELL_SEALED', message: TEXT.cellSealed };
  if (cell.content.kind === 'hero') return { ok: false, code: 'OCCUPIED', message: TEXT.targetHero };
  if (cell.content.kind === 'empty') return { ok: true, effect: 'place' };
  const resident = state.tiles[cell.content.tileId];
  if (!resident) return { ok: false, code: 'TILE_NOT_FOUND', message: TEXT.invalidTile };
  if (resident.char === tile.char) {
    if (resident.level >= TILE_LEVEL_CAP) return { ok: false, code: 'TILE_LEVEL_CAP', message: TEXT.tileLevelCap };
    return { ok: true, effect: 'feed' };
  }
  // 异字：同字投喂优先于满格；只有「需要一个空格」才报阵台已满
  const occ = boardOccupancy(state, ctx, level);
  if (occ.free === 0) return { ok: false, code: 'BOARD_FULL', message: TEXT.boardFull };
  return { ok: false, code: 'OCCUPIED', message: TEXT.occupied };
}
