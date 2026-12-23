import { describe, expect, it } from 'vitest';
import { createBattle } from '../../src/state/init';
import { attackCellOf, heroCells, pairOf, setHeroCells } from '../../src/rules/heroCell';
import { coveredArcOf } from '../../src/rules/range';
import { emptyHandParams } from '../../src/rules/weapon';
import type { BattleState, CellKey, HeroRuntime } from '../../src/config/types';
import { level1, makeContext, makeSave } from '../helpers';

function setup() {
  const ctx = makeContext();
  const level = level1(ctx);
  const b = createBattle(ctx, makeSave(ctx), level, ctx.initialWeaponIds);
  b.hand = [];
  b.tiles = {};
  const cells = level.unlockOrder.slice(0, 12).map(([c, r]) => `${c},${r}` as CellKey);
  for (const k of cells) b.cells[k]!.content = { kind: 'empty' };
  return { ctx, level, b, cells };
}

function putPair(b: BattleState, a: CellKey, c: CellKey, heroId: string): number {
  const uid = b.uidSeq++;
  const { anchor, orient } = pairOf(a, c);
  const h: HeroRuntime = {
    uid, heroId, cellKey: anchor, cells: [a, c], anchor, orient, star: 1, weaponId: null,
    energy: 0, cooldownTicks: 0, buffs: [], passiveStacks: 0, attackCount: 0, blockCooldownTicks: 0,
    regenTicks: 0, prevStar: 1, stopUntilTick: 0, bornStar: 1, starPoints: 0, lastSkillTick: -120,
  };
  b.heroes[uid] = h;
  b.cells[a]!.content = { kind: 'hero', heroUid: uid };
  b.cells[c]!.content = { kind: 'hero', heroUid: uid };
  return uid;
}

describe('v6 heroCell：两格单位唯一入口', () => {
  it('heroCells / setHeroCells 维护 cells、anchor、orient 与 cellKey 镜像', () => {
    const { b, cells } = setup();
    const uid = putPair(b, cells[0]!, cells[1]!, b.heroPoolIds[0]!);
    const hero = b.heroes[uid]!;
    expect(heroCells(hero)).toEqual([cells[0]!, cells[1]!]);
    expect(hero.cellKey).toBe(hero.anchor);
    setHeroCells(hero, [cells[5]!, cells[6]!], 'v');
    expect(hero.cells).toEqual([cells[5]!, cells[6]!]);
    expect(hero.anchor).toBe(pairOf(cells[5]!, cells[6]!).anchor);
    expect(hero.cellKey).toBe(hero.anchor);
  });

  it('pairOf 按行/列推导 anchor 与朝向（横：左格；竖：上格）', () => {
    expect(pairOf('4,4', '3,4')).toEqual({ anchor: '3,4', orient: 'h' });
    expect(pairOf('5,6', '5,5')).toEqual({ anchor: '5,5', orient: 'v' });
  });

  it('attackCellOf 取覆盖弧长更长的一格，且不写任何字段', () => {
    const { ctx, level, b, cells } = setup();
    const uid = putPair(b, cells[0]!, cells[1]!, b.heroPoolIds[0]!);
    const hero = b.heroes[uid]!;
    const before = JSON.stringify(hero);
    const cfg = ctx.heroesById.get(hero.heroId)!;
    const typeDef = ctx.typesById.get(cfg.type)!;
    const range = emptyHandParams(typeDef).range;
    const cov = ctx.coverage(level).cells;
    const arcA = coveredArcOf(cov[cells[0]!], range);
    const arcB = coveredArcOf(cov[cells[1]!], range);
    const expectKey = arcA > arcB + 1e-9 ? cells[0]! : arcB > arcA + 1e-9 ? cells[1]! : hero.anchor!;
    expect(attackCellOf(b, ctx, level, hero)).toBe(expectKey);
    expect(attackCellOf(b, ctx, level, hero)).toBe(expectKey);
    expect(JSON.stringify(hero)).toBe(before);
  });
});
