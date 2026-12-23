/**
 * v8 英雄一览数据（纯函数）：姓名 / 类型 / 品阶 / 将星 / 武器 / 简介。
 * 只验证派生数据；面板渲染走浏览器实测台。
 */
import { describe, expect, it } from 'vitest';
import { createBattle } from '../../src/state/init';
import { heroRosterRows, rosterSignatureOf } from '../../src/rules/heroRoster';
import { level1, makeContext, makeSave } from '../helpers';
import type { HeroRuntime } from '../../src/config/types';

function heroOf(battle: ReturnType<typeof createBattle>, uid: number, heroId: string, weaponId: string | null, star: 1 | 2 | 3 | 4 | 5): HeroRuntime {
  return {
    uid,
    heroId,
    cellKey: Object.keys(battle.cells)[0]!,
    cells: [Object.keys(battle.cells)[0]!],
    star,
    weaponId,
    energy: 0,
    cooldownTicks: 0,
    buffs: [],
    passiveStacks: 0,
    attackCount: 0,
    blockCooldownTicks: 0,
    regenTicks: 0,
    prevStar: star,
    stopUntilTick: 0,
  } as HeroRuntime;
}

describe('英雄一览数据', () => {
  const ctx = makeContext();
  const battle = createBattle(ctx, makeSave(ctx), level1(ctx), ctx.initialWeaponIds);
  const [a, b] = battle.heroPoolIds;
  battle.heroes[3] = heroOf(battle, 3, a!, ctx.initialWeaponIds[0]!, 3);
  battle.heroes[1] = heroOf(battle, 1, b!, null, 1);

  it('按合成顺序列出本局英雄，字段齐全', () => {
    const rows = heroRosterRows(battle, ctx);
    expect(rows.map((r) => r.uid)).toEqual([1, 3]);
    const r1 = rows[0]!;
    const cfg1 = ctx.heroesById.get(b!)!;
    expect(r1.name).toBe(cfg1.name);
    expect(r1.type).toBe(cfg1.type);
    expect(r1.rank).toBe(cfg1.rank);
    expect(r1.star).toBe(1);
    expect(r1.weaponId).toBeNull();
    expect(r1.weaponName).toBe('空手');
    expect(r1.chars).toEqual(cfg1.chars);
    expect(r1.bio).toBe(cfg1.bio);
    expect(r1.bio.length).toBeGreaterThan(0);
  });

  it('已装备英雄带武器 id 与名称，将星取当前星级', () => {
    const r3 = heroRosterRows(battle, ctx).find((r) => r.uid === 3)!;
    expect(r3.weaponId).toBe(ctx.initialWeaponIds[0]);
    expect(r3.weaponName).toBe(ctx.weaponsById.get(ctx.initialWeaponIds[0]!)!.name);
    expect(r3.star).toBe(3);
  });

  it('签名随将星 / 武器变化，英雄集合不变时稳定', () => {
    const sig = rosterSignatureOf(battle);
    expect(rosterSignatureOf(battle)).toBe(sig);
    battle.heroes[3]!.star = 4;
    expect(rosterSignatureOf(battle)).not.toBe(sig);
  });
});
