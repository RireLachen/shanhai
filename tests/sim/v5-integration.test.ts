import { describe, expect, it } from 'vitest';
import { createBattle } from '../../src/state/init';
import { castHeroSkill, makeEnemyRuntime } from '../../src/sim/combat';
import { stepBattle } from '../../src/sim/step';
import { isAttackable } from '../../src/rules/range';
import type { BattleState, CellKey, HeroRuntime, LevelConfig } from '../../src/config/types';
import type { GameContext } from '../../src/config/index';
import { level1, makeContext, makeSave } from '../helpers';

function setup() {
  const ctx: GameContext = makeContext();
  const level: LevelConfig = level1(ctx);
  const b = createBattle(ctx, makeSave(ctx), level, ctx.initialWeaponIds);
  b.hand = [];
  b.tiles = {};
  const cellKey = `${level.unlockOrder[0]![0]},${level.unlockOrder[0]![1]}` as CellKey;
  b.cells[cellKey]!.content = { kind: 'empty' };
  return { ctx, level, b, env: { ctx, level }, cellKey };
}

function putHero(b: BattleState, cellKey: CellKey, heroId: string): HeroRuntime {
  const uid = b.uidSeq++;
  const hero: HeroRuntime = {
    uid, heroId, cellKey, star: 1, weaponId: null, energy: 100, cooldownTicks: 0,
    buffs: [], passiveStacks: 0, attackCount: 0, blockCooldownTicks: 0, regenTicks: 0,
    prevStar: 1, stopUntilTick: 0, bornStar: 1, starPoints: 0, lastSkillTick: -9999,
  };
  b.heroes[uid] = hero;
  b.cells[cellKey]!.content = { kind: 'hero', heroUid: uid };
  return hero;
}

function putEnemyInRange(b: BattleState, ctx: GameContext, level: LevelConfig, cellKey: CellKey, range = 0.75) {
  const cov = ctx.coverage(level).cells[cellKey];
  let s = 0;
  for (let x = 0; x < level.route.length; x += 0.1) if (isAttackable(cov, range, x)) { s = x; break; }
  return makeEnemyRuntime(b, { ctx, level }, 'yao', s, 1)!;
}

describe('v5 集成：技能间隔 / 交换锁 / 状态落地', () => {
  it('技能同 tick 与 4s 内不可重复释放，4s 后可再次释放', () => {
    const { ctx, level, b, env, cellKey } = setup();
    const hero = putHero(b, cellKey, b.heroPoolIds[0]!);
    b.enemies.push(putEnemyInRange(b, ctx, level, cellKey));
    expect(castHeroSkill(b, hero, env)).toBe(true);
    expect(castHeroSkill(b, hero, env)).toBe(false);
    b.tick += 119;
    hero.energy = 100;
    expect(castHeroSkill(b, hero, env)).toBe(false);
    b.tick += 1;
    expect(castHeroSkill(b, hero, env)).toBe(true);
    expect(b.stats.skillCasts).toBe(2);
  });

  it('交换当 tick 不攻击，但剩余攻击间隔照常递减（AC-170）', () => {
    const { level, b, cellKey } = setup();
    const hero = putHero(b, cellKey, b.heroPoolIds[0]!);
    hero.cooldownTicks = 10;
    b.swapLockUntilTick = b.tick + 6;
    const before = hero.attackCount;
    stepBattle(b, makeContext(), level, false);
    expect(hero.attackCount).toBe(before);
    // 冷却挂在英雄对象上：交换既不重置也不顺延
    expect(hero.cooldownTicks).toBe(9);
  });

  it('技能命中后状态进入敌人 effects，且技能计数递增', () => {
    const { ctx, level, b, env, cellKey } = setup();
    const controlId = ctx.heroes.find((h) => ['stun', 'root', 'slow', 'mark', 'silence'].includes(h.skill.kind))?.id ?? b.heroPoolIds[0]!;
    const hero = putHero(b, cellKey, controlId);
    b.enemies.push(putEnemyInRange(b, ctx, level, cellKey, 0.6));
    expect(castHeroSkill(b, hero, env)).toBe(true);
    const enemy = b.enemies[0]!;
    expect(enemy.effects.length + (enemy.markPct ?? 0)).toBeGreaterThan(0);
    expect(b.stats.skillCasts).toBe(1);
  });

  it('修饰 bounty 落地：施放后墨 +1（D-05）', () => {
    const { ctx, level, b, env, cellKey } = setup();
    const heroId = ctx.heroes.find((h) => h.skill.mods.includes('bounty'))?.id;
    expect(heroId).toBeTruthy();
    const hero = putHero(b, cellKey, heroId!);
    b.enemies.push(putEnemyInRange(b, ctx, level, cellKey, 0.6));
    const gold = b.gold;
    expect(castHeroSkill(b, hero, env)).toBe(true);
    expect(b.gold).toBeGreaterThan(gold);
    expect(Number.isInteger(b.gold)).toBe(true);
  });
});
