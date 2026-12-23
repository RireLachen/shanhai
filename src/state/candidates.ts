/** 候选重算：阵台签名 + 框选变化时触发（§3.3.3） */
import type { BattleState, CellKey, HeroConfig, LevelConfig } from '../config/types';
import type { GameContext } from '../config/index';
import { boardSignature, enumerateCandidates } from '../rules/recipe';
import { coveredArcOf } from '../rules/range';
import { emptyHandParams } from '../rules/weapon';
export { boardSignature } from '../rules/recipe';

export function battleHeroes(state: BattleState, ctx: GameContext): HeroConfig[] {
  return state.heroPoolIds.map((id) => ctx.heroesById.get(id)).filter((h): h is HeroConfig => Boolean(h));
}

export function selectionSignature(state: BattleState): string {
  return state.matchSelection.slice().sort().join('|');
}

export function recomputeCandidates(state: BattleState, ctx: GameContext, level: LevelConfig): void {
  const coverage = ctx.coverage(level).cells;
  const distToPath: Record<CellKey, number> = {};
  for (const key of Object.keys(state.cells)) distToPath[key] = coverage[key]?.distToPath ?? 99;
  const heroes = battleHeroes(state, ctx);
  const index = ctx.recipeIndexFor(heroes);
  const selection = state.matchSelection.length > 0 ? new Set(state.matchSelection) : null;
  // 落位评分射程桶的唯一构造点：合成瞬间必空手（DV-89 / D-v6-05）
  const rangeOf = (heroId: string): number => {
    const cfg = ctx.heroesById.get(heroId);
    const typeDef = cfg ? ctx.typesById.get(cfg.type) : undefined;
    return typeDef ? emptyHandParams(typeDef).range : 0.6;
  };
  const result = enumerateCandidates(state.cells, index, distToPath, (id) => ctx.heroesById.get(id)?.rank ?? 'R', {
    selection,
    arcOf: (cellKey, heroId) => coveredArcOf(coverage[cellKey], rangeOf(heroId)),
    tileLevel: (cellKey) => {
      const c = state.cells[cellKey];
      if (!c || c.content.kind !== 'char') return 1;
      return state.tiles[c.content.tileId]?.level ?? 1;
    },
  });
  state.candidates = result.candidates;
  state.candidatesDirty = false;
  state.boardSignature = boardSignature(state.cells) + '#' + selectionSignature(state);
}

/** 是否需要弹窗（3–5 字候选） */
export function hasLongCandidate(state: BattleState): boolean {
  return state.candidates.some((c) => c.cells.length >= 3);
}
