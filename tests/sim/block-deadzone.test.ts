/** 回归 D-v4-01：阻挡停下位置必须在攻击范围内，禁止「冻结但无人能打」 */
import { describe, expect, it } from 'vitest';
import { createBattle } from '../../src/state/init';
import { stepBattle } from '../../src/sim/step';
import type { BattleState, HeroRuntime, LevelConfig } from '../../src/config/types';
import type { GameContext } from '../../src/config/index';
import { level1, makeContext, makeSave } from '../helpers';

function setup(ctx: GameContext, level: LevelConfig): BattleState {
  const battle = createBattle(ctx, makeSave(ctx), level, ctx.initialWeaponIds);
  battle.hand = [];
  battle.tiles = {};
  return battle;
}

function injectHero(battle: BattleState, level: LevelConfig, heroId: string, weaponId: string | null): string {
  const [c, r] = level.unlockOrder[0]!;
  const first = `${c},${r}`;
  battle.cells[first]!.content = { kind: 'hero', heroUid: 1 };
  const hero: HeroRuntime = {
    uid: 1,
    heroId,
    cellKey: first,
    star: 1,
    weaponId,
    energy: 0,
    cooldownTicks: 0,
    buffs: [],
    passiveStacks: 0,
    attackCount: 0,
    blockCooldownTicks: 0,
    regenTicks: 0,
    prevStar: 1,
    stopUntilTick: 0,
  };
  battle.heroes[1] = hero;
  return first;
}

function run(battle: BattleState, ctx: GameContext, level: LevelConfig, ticks: number): void {
  for (let i = 0; i < ticks; i++) {
    stepBattle(battle, ctx, level, false);
    if (battle.phase === 'victory' || battle.phase === 'defeat') break;
  }
}

function wave1Count(level: LevelConfig): number {
  return level.waves[0]!.groups.reduce((s, g) => s + g.count, 0);
}

function assertWave1Resolved(battle: BattleState, level: LevelConfig): void {
  const resolved = battle.stats.kills + battle.stats.leaks;
  expect(resolved).toBeGreaterThanOrEqual(wave1Count(level));
  expect(battle.waveIndex).toBeGreaterThan(1);
}

describe('D-v4-01 阻挡射程死区', () => {
  const ctx = makeContext();

  it('关 1 注入守护型（空手）：波 1 正常推进，不冻结', () => {
    const level = level1(ctx);
    const battle = setup(ctx, level);
    injectHero(battle, level, 'houtu', null);
    run(battle, ctx, level, 6000);
    assertWave1Resolved(battle, level);
  });

  it('关 1 守护型持木盾：阻挡仍生效但能打死/漏过', () => {
    const level = level1(ctx);
    const battle = setup(ctx, level);
    const shield = ctx.raw.weapons.weapons.find((w) => w.affix?.includes('block'))!;
    expect(shield).toBeTruthy();
    injectHero(battle, level, 'houtu', shield.id);
    run(battle, ctx, level, 6000);
    assertWave1Resolved(battle, level);
  });

  it('关 1 近战持木盾：同一断言（阻挡半径被夹到射程内）', () => {
    const level = level1(ctx);
    const battle = setup(ctx, level);
    const shield = ctx.raw.weapons.weapons.find((w) => w.affix?.includes('block'))!;
    injectHero(battle, level, 'shebi', shield.id);
    run(battle, ctx, level, 6000);
    assertWave1Resolved(battle, level);
  });

  it('关 9 注入守护型（空手）：波 1 必须推进，15k tick 不得停在波 1', () => {
    const level = ctx.levelsById.get('level-9')!;
    const battle = setup(ctx, level);
    injectHero(battle, level, 'jinzha', null);
    run(battle, ctx, level, 15000);
    expect(battle.stats.kills + battle.stats.leaks).toBeGreaterThanOrEqual(wave1Count(level));
    expect(battle.waveIndex).toBeGreaterThan(1);
  });
});
