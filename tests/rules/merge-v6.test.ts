import { describe, expect, it } from 'vitest';
import { createBattle } from '../../src/state/init';
import { createGameState, emptyUi, reduce } from '../../src/state/reducer';
import { recomputeCandidates } from '../../src/state/candidates';
import { buildBoardGraph } from '../../src/rules/board';
import { heroCells } from '../../src/rules/heroCell';
import type { BattleState, CellKey, GameState } from '../../src/config/types';
import { level1, makeContext, makeSave } from '../helpers';

function setup() {
  const ctx = makeContext();
  const level = level1(ctx);
  const battle = createBattle(ctx, makeSave(ctx), level, ctx.initialWeaponIds);
  battle.hand = [];
  battle.tiles = {};
  const cells = level.unlockOrder.slice(0, level.initialUnlocked ?? 12).map(([c, r]) => `${c},${r}` as CellKey);
  for (const k of cells) battle.cells[k]!.content = { kind: 'empty' };
  const game: GameState = { ...createGameState(ctx, makeSave(ctx)), screen: 'battle', battle, ui: emptyUi() };
  return { ctx, level, b: battle, game, cells };
}

function putTile(b: BattleState, cell: CellKey, char: string): void {
  const tileId = b.tileSeq++;
  b.tiles[tileId] = { tileId, char, level: 1, feedPoints: 0 };
  b.cells[cell]!.content = { kind: 'char', char, tileId };
}

/** 在开放格中暴力找一组与某英雄配方多重集相等的连通 3 格 */
function findTriple(b: BattleState, cells: CellKey[], chars: string[]): CellKey[] | null {
  for (let i = 0; i < cells.length; i++) {
    for (let j = i + 1; j < cells.length; j++) {
      for (let k = j + 1; k < cells.length; k++) {
        const set = [cells[i]!, cells[j]!, cells[k]!];
        const charsOf = set.map((key) => (b.cells[key]!.content as { char: string }).char).sort();
        if (charsOf.join('') !== [...chars].sort().join('')) continue;
        // 连通性：任意两点可达
        const adj = (a: CellKey, c: CellKey): boolean => {
          const [ac, ar] = a.split(',').map(Number);
          const [cc, cr] = c.split(',').map(Number);
          return Math.abs(ac! - cc!) + Math.abs(ar! - cr!) === 1;
        };
        if (adj(set[0]!, set[1]!) || adj(set[1]!, set[2]!) || adj(set[0]!, set[2]!)) return set;
      }
    }
  }
  return null;
}

describe('v6 合成落位：两格 + 阻断连通', () => {
  it('候选带两格落位，选中后英雄真占两格且两格都阻断连字', () => {
    const { ctx, level, b, cells, game } = setup();
    const heroId = b.heroPoolIds.find((id) => ctx.heroesById.get(id)!.chars.length === 3);
    if (!heroId) return;
    const chars = ctx.heroesById.get(heroId)!.chars;
    for (const key of cells) putTile(b, key, '碣');
    const triple = findTriple(b, cells, chars);
    if (!triple) return;
    triple.forEach((key, i) => putTile(b, key, chars[i]!));

    recomputeCandidates(b, ctx, level);
    const cand = b.candidates.find((c) => c.heroId === heroId);
    expect(cand).toBeTruthy();
    expect(cand!.spawnCells).toHaveLength(2);
    const [a, c] = cand!.spawnCells;
    const [ac, ar] = a.split(',').map(Number);
    const [cc, cr] = c.split(',').map(Number);
    expect(Math.abs(ac! - cc!) + Math.abs(ar! - cr!)).toBe(1);
    expect(triple).toContain(a);
    expect(triple).toContain(c);

    const next = reduce(game, { type: 'CHOOSE_CANDIDATE', heroId }, ctx);
    const st = next.battle!;
    const uid = Object.values(st.heroes).find((h) => h.heroId === heroId)!.uid;
    expect(heroCells(st.heroes[uid]!)).toEqual([a, c]);
    for (const key of [a, c]) expect(st.cells[key]!.content).toEqual({ kind: 'hero', heroUid: uid });
    for (const key of triple) {
      if (a === key || c === key) continue;
      expect(st.cells[key]!.content.kind).toBe('empty');
    }
    // 两格都不进入字牌图（因此被它们隔开的字牌天然不连通）
    const graph = buildBoardGraph(st.cells);
    expect(graph.charCells).not.toContain(a);
    expect(graph.charCells).not.toContain(c);
    // 同一候选不可重复成
    const again = reduce(next, { type: 'CHOOSE_CANDIDATE', heroId }, ctx);
    expect(again).toBe(next);
  });
});
