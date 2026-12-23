/**
 * v6 两格单位的唯一读写入口。
 * 所有「按格找英雄 / 按英雄找格 / 用哪一格结算」必须走本文件，
 * 其它模块禁止自己遍历 s.cells 反查 hero，也禁止直接写 hero.cellKey（CI 断言 I6）。
 */
import type { BattleState, CellKey, HeroRuntime, LevelConfig, Orient, Pair } from '../config/types';
import type { GameContext } from '../config/index';
import { parseKey } from './board';
import { attackParamsOf } from './weapon';
import { coveredArcOf } from './range';

/** 两格读取：长度 1 代表迁移期退化态 */
export function heroCells(h: Pick<HeroRuntime, 'cells' | 'cellKey'>): readonly CellKey[] {
  return h.cells && h.cells.length > 0 ? h.cells : [h.cellKey];
}

/** 主格：v6 优先 anchor，迁移期回落 cellKey */
export function heroAnchor(h: Pick<HeroRuntime, 'anchor' | 'cellKey' | 'cells'>): CellKey {
  return h.anchor ?? (h.cells && h.cells.length > 0 ? h.cells[0]! : h.cellKey);
}

/** 两格是否同属一个英雄（含退化态） */
export function isHeroCell(h: Pick<HeroRuntime, 'cells' | 'cellKey'>, key: CellKey): boolean {
  return heroCells(h).includes(key);
}

/** 任意格 → heroUid（阵台上唯一反查入口） */
export function heroUidAt(s: Pick<BattleState, 'cells'>, key: CellKey): number | null {
  const cell = s.cells[key];
  if (!cell || cell.content.kind !== 'hero') return null;
  return cell.content.heroUid;
}

/** 由两格推导 anchor 与 orient（纯函数） */
export function pairOf(a: CellKey, b: CellKey): { anchor: CellKey; orient: Orient } {
  const pa = parseKey(a);
  const pb = parseKey(b);
  const orient: Orient = pa.row === pb.row ? 'h' : 'v';
  const anchor = orient === 'h' ? (pa.col <= pb.col ? a : b) : (pa.row <= pb.row ? a : b);
  return { anchor, orient };
}

/** 唯一写入口：同时维护 cells / anchor / orient / cellKey 镜像 */
export function setHeroCells(h: HeroRuntime, cells: [CellKey, CellKey], orient: Orient): void {
  const { anchor } = pairOf(cells[0], cells[1]);
  h.cells = [cells[0], cells[1]];
  h.anchor = anchor;
  h.orient = orient;
  h.cellKey = anchor;
}

/** 该单位此刻「用哪一格结算」：两格各查覆盖表取更优，不取并集（R3） */
export function attackCellOf(s: BattleState, ctx: GameContext, level: LevelConfig, h: HeroRuntime): CellKey {
  const cells = heroCells(h);
  if (cells.length <= 1) return cells[0]!;
  const cov = ctx.coverage(level).cells;
  const cfg = ctx.heroesById.get(h.heroId);
  const typeDef = cfg ? ctx.typesById.get(cfg.type) : undefined;
  const weapon = h.weaponId ? ctx.weaponsById.get(h.weaponId) ?? null : null;
  const range = typeDef ? attackParamsOf(weapon, typeDef).range : 0.75;
  let best = cells[0]!;
  let bestArc = -1;
  let bestDist = Number.POSITIVE_INFINITY;
  let bestPos = { row: Number.POSITIVE_INFINITY, col: Number.POSITIVE_INFINITY };
  for (const key of cells) {
    const c = cov[key];
    const arc = coveredArcOf(c, range);
    const dist = c?.distToPath ?? 99;
    const pos = parseKey(key);
    const better =
      arc > bestArc + 1e-9 ||
      (Math.abs(arc - bestArc) <= 1e-9 && dist < bestDist - 1e-9) ||
      (Math.abs(arc - bestArc) <= 1e-9 &&
        Math.abs(dist - bestDist) <= 1e-9 &&
        (pos.row < bestPos.row || (pos.row === bestPos.row && pos.col < bestPos.col)));
    if (better) {
      best = key;
      bestArc = arc;
      bestDist = dist;
      bestPos = { row: pos.row, col: pos.col };
    }
  }
  void s;
  return best;
}
