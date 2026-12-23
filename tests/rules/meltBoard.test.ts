/** v7 就地熔兵：唯一语义入口 + 「熔最低 2 兵」批量只做选取（§3.5） */
import { describe, expect, it } from 'vitest';
import { createBattle } from '../../src/state/init';
import { createGameState, emptyUi, reduce } from '../../src/state/reducer';
import { boardOccupancy, meltSoldierOnBoard } from '../../src/rules/soldier';
import { MELT_BOARD_GOLD } from '../../src/config/constants';
import type { BattleState, CharTile, GameState, LevelConfig } from '../../src/config/types';
import type { GameContext } from '../../src/config/index';
import { level1, makeContext, makeSave } from '../helpers';

function setup(): { ctx: GameContext; level: LevelConfig; battle: BattleState; game: GameState } {
  const ctx = makeContext();
  const level = level1(ctx);
  const battle = createBattle(ctx, makeSave(ctx), level, ctx.initialWeaponIds);
  battle.hand = [];
  battle.tiles = {};
  battle.tileSeq = 1;
  battle.seals = 0;
  const game: GameState = { ...createGameState(ctx, makeSave(ctx)), screen: 'battle', battle, ui: emptyUi() };
  return { ctx, level, battle, game };
}

function keys(level: LevelConfig, n: number): string[] {
  return level.unlockOrder.slice(0, n).map(([c, r]) => `${c},${r}`);
}

function put(battle: BattleState, key: string, char: string, lvl = 1): CharTile {
  const tile: CharTile = { tileId: battle.tileSeq++, char, level: lvl as CharTile['level'] };
  battle.tiles[tile.tileId] = tile;
  battle.cells[key]!.content = { kind: 'char', char, tileId: tile.tileId };
  return tile;
}

describe('v7 就地熔兵：单一语义入口', () => {
  it('+3 墨、清冷却、从阵台与 tiles 移除、push 1 条 meltBoard', () => {
    const { ctx, level, battle } = setup();
    const pool = ctx.soldierPoolFor(level);
    const t = put(battle, keys(level, 1)[0]!, pool[0]!);
    battle.soldierCooldowns[t.tileId] = battle.tick + 30;
    const gold = battle.gold;
    const res = meltSoldierOnBoard(battle, ctx, level, t.tileId);
    expect(res).toMatchObject({ ok: true, tileId: t.tileId, char: pool[0], goldGain: MELT_BOARD_GOLD });
    expect(battle.gold).toBe(gold + 3);
    expect(battle.tiles[t.tileId]).toBeUndefined();
    expect(battle.soldierCooldowns[t.tileId]).toBeUndefined();
    expect(battle.fx.filter((f) => f.kind === 'meltBoard')).toHaveLength(1);
  });

  it('拒绝：素材字 MELT_NOT_SOLDIER；字匣 MELT_NOT_ON_BOARD；不存在 TILE_NOT_FOUND', () => {
    const { ctx, level, battle } = setup();
    const heroChar = ctx.heroesById.get(battle.heroPoolIds[0]!)!.chars[0]!;
    const ing = put(battle, keys(level, 1)[0]!, heroChar);
    expect(meltSoldierOnBoard(battle, ctx, level, ing.tileId).code).toBe('MELT_NOT_SOLDIER');
    const handTile: CharTile = { tileId: battle.tileSeq++, char: ctx.soldierPoolFor(level)[0]!, level: 1 };
    battle.tiles[handTile.tileId] = handTile;
    battle.hand.push(handTile);
    expect(meltSoldierOnBoard(battle, ctx, level, handTile.tileId).code).toBe('MELT_NOT_ON_BOARD');
    expect(meltSoldierOnBoard(battle, ctx, level, 99999).code).toBe('TILE_NOT_FOUND');
  });
});

describe('v7 「熔最低 2 兵」批量动作', () => {
  it('按 level → tileId 升序取前 2，逐个走 meltSoldierOnBoard（+3 各一次）', () => {
    const { ctx, level, battle, game } = setup();
    const pool = ctx.soldierPoolFor(level);
    const k = keys(level, 4);
    const lv3 = put(battle, k[0]!, pool[0]!, 3);
    const lv1a = put(battle, k[1]!, pool[1]!, 1);
    const lv2 = put(battle, k[2]!, pool[2]!, 2);
    const lv1b = put(battle, k[3]!, pool[3]!, 1);
    const gold = battle.gold;
    const next = reduce(game, { type: 'MELT_LOWEST_SOLDIERS', count: 2 }, ctx);
    const b = next.battle!;
    expect(b.lastReject).toBeFalsy();
    expect(b.tiles[lv1a.tileId]).toBeUndefined();
    expect(b.tiles[lv1b.tileId]).toBeUndefined();
    expect(b.tiles[lv2.tileId]).toBeTruthy();
    expect(b.tiles[lv3.tileId]).toBeTruthy();
    expect(b.gold).toBe(gold + 2 * MELT_BOARD_GOLD);
    expect(b.fx.filter((f) => f.kind === 'meltBoard')).toHaveLength(2);
    expect(b.fx.filter((f) => f.kind === 'meltBoard').map((f) => (f as { level: number }).level)).toEqual([1, 1]);
  });

  it('同 level 用 tileId 升序，结果与遍历顺序无关（确定性）', () => {
    const { ctx, level, battle, game } = setup();
    const pool = ctx.soldierPoolFor(level);
    const k = keys(level, 3);
    const a = put(battle, k[0]!, pool[0]!, 2);
    const b2 = put(battle, k[1]!, pool[1]!, 2);
    const c = put(battle, k[2]!, pool[2]!, 2);
    const next = reduce(game, { type: 'MELT_LOWEST_SOLDIERS', count: 2 }, ctx);
    expect(next.battle!.tiles[a.tileId]).toBeUndefined();
    expect(next.battle!.tiles[b2.tileId]).toBeUndefined();
    expect(next.battle!.tiles[c.tileId]).toBeTruthy();
  });

  it('兵不足 2 时能熔几个熔几个；无兵报 NO_TARGET 且不扣墨', () => {
    const { ctx, level, battle, game } = setup();
    const pool = ctx.soldierPoolFor(level);
    const only = put(battle, keys(level, 1)[0]!, pool[0]!);
    const gold = battle.gold;
    const g1 = reduce(game, { type: 'MELT_LOWEST_SOLDIERS', count: 2 }, ctx);
    expect(g1.battle!.tiles[only.tileId]).toBeUndefined();
    expect(g1.battle!.gold).toBe(gold + 3);
    expect(g1.battle!.lastReject).toBeFalsy();
    const g2 = reduce(g1, { type: 'MELT_LOWEST_SOLDIERS', count: 2 }, ctx);
    expect(g2.battle!.lastReject?.code).toBe('NO_TARGET');
    expect(g2.battle!.gold).toBe(gold + 3);
    void battle;
  });

  it('熔后占用角标同步：字兵 −2、空余 +2', () => {
    const { ctx, level, battle } = setup();
    const pool = ctx.soldierPoolFor(level);
    const k = keys(level, 2);
    put(battle, k[0]!, pool[0]!);
    put(battle, k[1]!, pool[1]!);
    const before = boardOccupancy(battle, ctx, level);
    expect(before.soldiers).toBe(2);
    const freeBefore = before.free;
    for (const key of k) {
      const content = battle.cells[key]!.content;
      if (content.kind === 'char') meltSoldierOnBoard(battle, ctx, level, content.tileId);
    }
    const after = boardOccupancy(battle, ctx, level);
    expect(after.soldiers).toBe(0);
    expect(after.free).toBe(freeBefore + 2);
  });
});
