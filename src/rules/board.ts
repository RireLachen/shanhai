/** 阵台图结构：邻接、连通分量（规则层纯函数，禁用 DOM/随机/时间） */
import type { CellKey, CellState } from '../config/types';

export interface BoardGraph {
  charCells: CellKey[];
  adj: Record<CellKey, CellKey[]>;
  components: CellKey[][];
}

export function cellKey(col: number, row: number): CellKey {
  return `${col},${row}`;
}

export function parseKey(key: CellKey): { col: number; row: number } {
  const [c, r] = key.split(',');
  return { col: Number(c), row: Number(r) };
}

export function areAdjacent(a: CellKey, b: CellKey): boolean {
  const pa = parseKey(a);
  const pb = parseKey(b);
  return Math.abs(pa.col - pb.col) + Math.abs(pa.row - pb.row) === 1;
}

/** 四邻（仅返回阵台上实际存在的格） */
export function neighborKeys(cells: Record<CellKey, CellState>, key: CellKey): CellKey[] {
  const { col, row } = parseKey(key);
  const out: CellKey[] = [];
  const cand: [number, number][] = [
    [col + 1, row],
    [col - 1, row],
    [col, row + 1],
    [col, row - 1],
  ];
  for (const [c, r] of cand) {
    const k = cellKey(c, r);
    if (cells[k]) out.push(k);
  }
  return out;
}

/**
 * 构建仅含「字牌格」的图：英雄格、空格、封印格均不进入图，
 * 因此被英雄隔开的字牌天然不连通（AC-07）。
 */
export function buildBoardGraph(cells: Record<CellKey, CellState>): BoardGraph {
  const charCells: CellKey[] = [];
  for (const key of Object.keys(cells)) {
    const cell = cells[key];
    if (cell && cell.sealedUntilTick <= 0 && cell.content.kind === 'char') charCells.push(key);
  }
  charCells.sort();

  const adj: Record<CellKey, CellKey[]> = {};
  const charSet = new Set(charCells);
  for (const key of charCells) {
    adj[key] = neighborKeys(cells, key).filter((k) => charSet.has(k));
  }

  const seen = new Set<CellKey>();
  const components: CellKey[][] = [];
  for (const start of charCells) {
    if (seen.has(start)) continue;
    const stack = [start];
    const comp: CellKey[] = [];
    seen.add(start);
    while (stack.length > 0) {
      const cur = stack.pop() as CellKey;
      comp.push(cur);
      for (const n of adj[cur] ?? []) {
        if (!seen.has(n)) {
          seen.add(n);
          stack.push(n);
        }
      }
    }
    comp.sort();
    components.push(comp);
  }
  return { charCells, adj, components };
}
