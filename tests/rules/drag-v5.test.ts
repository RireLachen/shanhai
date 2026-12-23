import { describe, expect, it } from 'vitest';
import { createBattle } from '../../src/state/init';
import { resolveDrag } from '../../src/rules/drag';
import type { BattleState, CellKey, HeroRuntime } from '../../src/config/types';
import { level1, makeContext, makeSave } from '../helpers';

function setup() {
  const ctx = makeContext();
  const level = level1(ctx);
  const b = createBattle(ctx, makeSave(ctx), level, ctx.initialWeaponIds);
  b.hand = [];
  b.tiles = {};
  const cells = level.unlockOrder.slice(0, 6).map(([c, r]) => `${c},${r}` as CellKey);
  for (const k of cells) b.cells[k]!.content = { kind: 'empty' };
  return { ctx, level, b, cells };
}

function putTile(b: BattleState, cell: CellKey, char: string, level: 1 | 2 | 3 | 4 | 5 = 1): number {
  const tileId = b.tileSeq++;
  b.tiles[tileId] = { tileId, char, level, feedPoints: 0 };
  b.cells[cell]!.content = { kind: 'char', char, tileId };
  return tileId;
}

function putHero(b: BattleState, cell: CellKey, heroId: string): number {
  const uid = b.uidSeq++;
  const hero: HeroRuntime = {
    uid, heroId, cellKey: cell, star: 1, weaponId: null, energy: 0, cooldownTicks: 0,
    buffs: [], passiveStacks: 0, attackCount: 0, blockCooldownTicks: 0, regenTicks: 0,
    prevStar: 1, stopUntilTick: 0, bornStar: 1, starPoints: 0, lastSkillTick: -120,
  };
  b.heroes[uid] = hero;
  b.cells[cell]!.content = { kind: 'hero', heroUid: uid };
  return uid;
}

describe('v5 拖放唯一决策（9 组合）', () => {
  it('字匣→空格 / →同字 / →英雄配方字', () => {
    const { ctx, level, b, cells } = setup();
    const heroId = b.heroPoolIds[0]!;
    const char = ctx.heroesById.get(heroId)!.chars[0]!;
    const tileId = b.tileSeq++;
    b.tiles[tileId] = { tileId, char, level: 1, feedPoints: 0 };
    b.hand.push(b.tiles[tileId]!);
    expect(resolveDrag(b, level, ctx, { zone: 'hand', tileId }, cells[0]!).kind).toBe('place');

    putTile(b, cells[1]!, char);
    expect(resolveDrag(b, level, ctx, { zone: 'hand', tileId }, cells[1]!).kind).toBe('feed-tile');

    putHero(b, cells[2]!, heroId);
    expect(resolveDrag(b, level, ctx, { zone: 'hand', tileId }, cells[2]!).kind).toBe('feed-hero');
  });

  it('阵台字→同字投喂 / →异字交换 / →空格移动', () => {
    const { ctx, level, b, cells } = setup();
    putTile(b, cells[0]!, '村');
    putTile(b, cells[1]!, '村');
    expect(resolveDrag(b, level, ctx, { zone: 'cell', cellKey: cells[0]! }, cells[1]!).kind).toBe('feed-tile');
    putTile(b, cells[2]!, '渡');
    expect(resolveDrag(b, level, ctx, { zone: 'cell', cellKey: cells[0]! }, cells[2]!).kind).toBe('swap');
    expect(resolveDrag(b, level, ctx, { zone: 'cell', cellKey: cells[0]! }, cells[3]!).kind).toBe('move');
  });

  it('英雄→英雄交换 / 英雄→字拒绝 / 不同类型拒绝', () => {
    const { ctx, level, b, cells } = setup();
    putHero(b, cells[0]!, b.heroPoolIds[0]!);
    putHero(b, cells[1]!, b.heroPoolIds[1]!);
    expect(resolveDrag(b, level, ctx, { zone: 'cell', cellKey: cells[0]! }, cells[1]!).kind).toBe('hero-swap');
    putTile(b, cells[2]!, '渡');
    expect(resolveDrag(b, level, ctx, { zone: 'cell', cellKey: cells[0]! }, cells[2]!).code).toBe('HERO_TO_CHAR');
    putTile(b, cells[3]!, '渡');
    const nonRecipe = b.heroPoolIds.find((id) => !ctx.heroesById.get(id)!.chars.includes('渡')) ?? b.heroPoolIds[1]!;
    putHero(b, cells[4]!, nonRecipe);
    expect(resolveDrag(b, level, ctx, { zone: 'cell', cellKey: cells[3]! }, cells[4]!).code).toBe('NOT_RECIPE_CHAR');
  });

  it('封印格、未开放格与交换锁不可操作（AC-173）', () => {
    const { ctx, level, b, cells } = setup();
    putTile(b, cells[0]!, '渡');
    putTile(b, cells[1]!, '渡');
    b.cells[cells[1]!]!.sealedUntilTick = b.tick + 50;
    expect(resolveDrag(b, level, ctx, { zone: 'cell', cellKey: cells[0]! }, cells[1]!).code).toBe('CELL_SEALED');
    b.cells[cells[1]!]!.sealedUntilTick = 0;
    const lockedCell = level.unlockOrder.slice(level.initialUnlocked).map(([c, r]) => `${c},${r}` as CellKey)[0]!;
    expect(resolveDrag(b, level, ctx, { zone: 'cell', cellKey: cells[0]! }, lockedCell).code).toBe('CELL_LOCKED');
    b.swapLockUntilTick = b.tick + 5;
    putHero(b, cells[2]!, b.heroPoolIds[0]!);
    putHero(b, cells[3]!, b.heroPoolIds[1]!);
    expect(resolveDrag(b, level, ctx, { zone: 'cell', cellKey: cells[2]! }, cells[3]!).code).toBe('SWAP_LOCKED');
  });
});
