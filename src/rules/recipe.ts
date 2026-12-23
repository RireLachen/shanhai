/**
 * 配方匹配：多重集 key（长度参与）+ 连通子集枚举（2–5 字）+ 四层剪枝
 * 设计 §3.3；历史坑 K-03/K-04/K-07（按关索引、枚举子集、key 含长度）。
 */
import type { Candidate, CellKey, CellState, HeroConfig, PairProbe, RecipeIndex } from '../config/types';
import { MAX_CANDIDATES, MAX_SUBSET_NODES } from '../config/constants';
import { buildBoardGraph, parseKey } from './board';
import { pairScore, placeHeroPair } from './placement';

const RANK_ORDER: Record<string, number> = { R: 1, SR: 2, SSR: 3, UR: 4 };

export function encodeCounts(chars: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const ch of chars) m.set(ch, (m.get(ch) ?? 0) + 1);
  return m;
}

/** key = "长度|排序字符"：顺序无关，长度参与，杜绝三字串命中两字配方 */
export function multisetKey(counts: Map<string, number>): string {
  const chars: string[] = [];
  let total = 0;
  for (const [ch, n] of counts) {
    total += n;
    for (let i = 0; i < n; i++) chars.push(ch);
  }
  chars.sort();
  return `${total}|${chars.join('')}`;
}

/** 按关构建：只含本关抽中的 10 名（AC-71） */
export function buildRecipeIndex(heroes: HeroConfig[]): RecipeIndex {
  const exact = new Map<string, string[]>();
  const maxCountByChar = new Map<string, number>();
  const recipeCharSet = new Set<string>();
  let minLen = Number.POSITIVE_INFINITY;
  let maxLen = 0;
  for (const hero of heroes) {
    const counts = encodeCounts(hero.chars);
    const key = multisetKey(counts);
    const list = exact.get(key) ?? [];
    list.push(hero.id);
    exact.set(key, list);
    for (const [ch, n] of counts) {
      recipeCharSet.add(ch);
      maxCountByChar.set(ch, Math.max(maxCountByChar.get(ch) ?? 0, n));
    }
    minLen = Math.min(minLen, hero.chars.length);
    maxLen = Math.max(maxLen, hero.chars.length);
  }
  return { exact, maxCountByChar, minLen: Number.isFinite(minLen) ? minLen : 0, maxLen, recipeCharSet };
}

/** 剂量剪枝：当前计数表必须是「某一配方」的子多重集 */
export function containsSubMultiset(counts: Map<string, number>, index: RecipeIndex): boolean {
  let total = 0;
  for (const [ch, n] of counts) {
    total += n;
    const max = index.maxCountByChar.get(ch);
    if (max === undefined || n > max) return false;
  }
  return total <= index.maxLen;
}

function canonical(cells: CellKey[]): string {
  return [...cells].sort().join('|');
}

function charOf(cells: Record<CellKey, CellState>, key: CellKey): string {
  const cell = cells[key];
  return cell && cell.content.kind === 'char' ? cell.content.char : '';
}

export interface EnumerateOptions {
  /** 框选指定格；存在时只在选区内匹配（AC-72/73） */
  selection?: Set<CellKey> | null;
  /** 取字牌兵级（用于 previewStar） */
  tileLevel?: (cell: CellKey) => number;
  /** v6：落位评分用的可攻击弧长（缺省 0 ⇒ 退化为仅按距路评分） */
  arcOf?: (cell: CellKey, heroId: string) => number;
}

export interface EnumerateResult {
  candidates: Candidate[];
  truncated: boolean;
}

/** 枚举连通子集，命中配方即记录；同一英雄只保留一个代表子集 */
export function enumerateCandidates(
  cells: Record<CellKey, CellState>,
  index: RecipeIndex,
  distToPath: Record<CellKey, number>,
  rankOf: (heroId: string) => string,
  opts: EnumerateOptions = {},
): EnumerateResult {
  const graph = buildBoardGraph(cells);
  const byHero = new Map<string, Candidate>();
  const scoreByHero = new Map<string, { cov: number; dist: number; row: number; col: number }>();
  const selection = opts.selection ?? null;
  const tileLevel = opts.tileLevel ?? (() => 1);
  const arcOf = opts.arcOf ?? (() => 0);
  let nodes = 0;
  let truncated = false;

  const consider = (heroId: string, subset: CellKey[]): void => {
    const probe: PairProbe = { arcOf: (k) => arcOf(k, heroId), distOf: (k) => distToPath[k] ?? 99 };
    const pair = placeHeroPair(subset, probe);
    const levels = subset.map((k) => tileLevel(k));
    const previewStar = Math.min(5, Math.max(1, Math.min(...levels)));
    const sc = pairScore(pair, probe);
    const cand: Candidate = {
      heroId,
      cells: [...subset].sort(),
      spawnCells: pair.cells,
      spawnAnchor: pair.anchor,
      orient: pair.orient,
      spawnDist: sc.dist,
      previewStar,
    };
    const prev = byHero.get(heroId);
    const prevScore = scoreByHero.get(heroId);
    if (!prev || !prevScore) {
      byHero.set(heroId, cand);
      scoreByHero.set(heroId, sc);
      return;
    }
    const better =
      sc.cov > prevScore.cov + 1e-9 ||
      (Math.abs(sc.cov - prevScore.cov) <= 1e-9 &&
        (sc.dist < prevScore.dist - 1e-9 ||
          (Math.abs(sc.dist - prevScore.dist) <= 1e-9 &&
            (sc.row < prevScore.row ||
              (sc.row === prevScore.row &&
                (sc.col < prevScore.col ||
                  (sc.col === prevScore.col &&
                    (cand.cells.length < prev.cells.length ||
                      (cand.cells.length === prev.cells.length && canonical(cand.cells) < canonical(prev.cells))))))))));
    if (better) {
      byHero.set(heroId, cand);
      scoreByHero.set(heroId, sc);
    }
  };

  for (const comp of graph.components) {
    const scope = selection ? comp.filter((k) => selection.has(k)) : comp;
    if (scope.length < index.minLen) continue;
    let overlap = false;
    for (const k of scope) if (index.recipeCharSet.has(charOf(cells, k))) { overlap = true; break; }
    if (!overlap) continue;

    const visited = new Set<string>();
    const scopeSet = new Set(scope);
    const dfs = (subset: CellKey[], counts: Map<string, number>): void => {
      if (++nodes > MAX_SUBSET_NODES) { truncated = true; return; }
      const ck = canonical(subset);
      if (visited.has(ck)) return;
      visited.add(ck);
      const hits = index.exact.get(multisetKey(counts));
      if (hits) for (const heroId of hits) consider(heroId, subset);
      if (subset.length >= index.maxLen) return;

      const inSet = new Set(subset);
      const frontier = new Set<CellKey>();
      for (const cell of subset) for (const n of graph.adj[cell] ?? []) if (!inSet.has(n) && scopeSet.has(n)) frontier.add(n);
      for (const next of [...frontier].sort()) {
        const ch = charOf(cells, next);
        const counts2 = new Map(counts);
        counts2.set(ch, (counts2.get(ch) ?? 0) + 1);
        if (!containsSubMultiset(counts2, index)) continue;
        dfs([...subset, next], counts2);
      }
    };

    for (const start of scope) {
      if (!index.recipeCharSet.has(charOf(cells, start))) continue;
      dfs([start], encodeCounts([charOf(cells, start)]));
    }
  }

  const result = [...byHero.values()];
  result.sort((a, b) => {
    if (Math.abs(a.spawnDist - b.spawnDist) > 1e-9) return a.spawnDist - b.spawnDist;
    const ra = RANK_ORDER[rankOf(a.heroId)] ?? 0;
    const rb = RANK_ORDER[rankOf(b.heroId)] ?? 0;
    if (ra !== rb) return rb - ra;
    return a.heroId < b.heroId ? -1 : a.heroId > b.heroId ? 1 : 0;
  });
  return { candidates: result.slice(0, MAX_CANDIDATES), truncated };
}

/** 阵台签名：内容变化才重算候选 */
export function boardSignature(cells: Record<CellKey, CellState>): string {
  const keys = Object.keys(cells).sort();
  const parts: string[] = [];
  for (const k of keys) {
    const cell = cells[k];
    if (!cell) continue;
    const c = cell.content;
    const tag = c.kind === 'empty' ? '_' : c.kind === 'char' ? `c${c.char}#${c.tileId}` : `h${c.heroUid}`;
    parts.push(`${k}:${tag}`);
  }
  return parts.join(';');
}
