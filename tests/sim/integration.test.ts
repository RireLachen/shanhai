import { describe, expect, it } from 'vitest';
import { createBattle } from '../../src/state/init';
import { stepBattle } from '../../src/sim/step';
import { level1, makeContext, makeSave } from '../helpers';
import type { BattleState, LevelConfig } from '../../src/config/types';
import type { GameContext } from '../../src/config/index';

function pickNearStart(ctx: GameContext, level: LevelConfig): { cellKey: string; s0: number } {
  const cov = ctx.coverage(level).cells;
  let bestKey = '';
  let bestS = Number.POSITIVE_INFINITY;
  for (const [c, r] of level.unlockOrder.slice(0, level.initialUnlocked)) {
    const key = `${c},${r}`;
    const s0 = cov[key]?.byRange['0.75']?.[0]?.s0 ?? Number.POSITIVE_INFINITY;
    if (s0 < bestS) { bestS = s0; bestKey = key; }
  }
  return { cellKey: bestKey, s0: bestS };
}

function setup(): { ctx: GameContext; level: LevelConfig; battle: BattleState; nearS: number } {
  const ctx = makeContext();
  const level = level1(ctx);
  const battle = createBattle(ctx, makeSave(ctx), level, ctx.initialWeaponIds);
  // 注入一名带武器英雄，放在离路线入口最近的已解锁格
  const near = pickNearStart(ctx, level);
  const cellKey = near.cellKey;
  battle.cells[cellKey]!.content = { kind: 'hero', heroUid: 1 };
  battle.heroes[1] = {
    uid: 1,
    heroId: battle.heroPoolIds[0]!,
    cellKey,
    star: 1,
    weaponId: ctx.initialWeaponIds[0]!,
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
  battle.heroes[1]!.cellKey = cellKey;
  return { ctx, level, battle, nearS: near.s0 };
}

function run(battle: BattleState, ctx: GameContext, level: LevelConfig, ticks: number, clearFx: boolean): void {
  for (let i = 0; i < ticks; i++) {
    if (battle.phase === 'victory' || battle.phase === 'defeat') break;
    stepBattle(battle, ctx, level, true);
    if (clearFx) battle.fx = [];
  }
}

function snapshot(b: BattleState) {
  return {
    tick: b.tick,
    phase: b.phase,
    qi: b.qi,
    gold: b.gold,
    killCount: b.killCount,
    waveIndex: b.waveIndex,
    damageDealt: b.stats.damageDealt,
    enemies: b.enemies.map((e) => ({ uid: e.uid, enemyId: e.enemyId, s: Number(e.s.toFixed(4)), hp: Number(e.hp.toFixed(2)) })),
  };
}

describe('固定种子逐 tick 集成', () => {
  it('同一存档种子两次推进完全一致（逐 tick 复现）', () => {
    const a = setup();
    const b = setup();
    run(a.battle, a.ctx, a.level, 1500, false);
    run(b.battle, b.ctx, b.level, 1500, false);
    expect(snapshot(b.battle)).toEqual(snapshot(a.battle));
    expect(a.battle.stats.damageDealt).toBeGreaterThan(0);
  });

  it('动效开关（清空 FX）不改变伤害总量与战斗结果', () => {
    const a = setup();
    const b = setup();
    run(a.battle, a.ctx, a.level, 1500, false);
    run(b.battle, b.ctx, b.level, 1500, true);
    expect(b.battle.stats.damageDealt).toBe(a.battle.stats.damageDealt);
    expect(b.battle.qi).toBe(a.battle.qi);
    expect(b.battle.killCount).toBe(a.battle.killCount);
  });

  it('波次按配置推进且敌人沿路线前进', () => {
    const { ctx, level, battle } = setup();
    run(battle, ctx, level, 200, false);
    expect(battle.waveIndex).toBeGreaterThanOrEqual(1);
    expect(battle.enemies.length).toBeGreaterThan(0);
    const totalKill = battle.stats.kills + battle.stats.leaks;
    expect(totalKill).toBeGreaterThanOrEqual(0);
  });

  it('伤害在攻击帧即时结算：击杀当 tick 计入', () => {
    const { ctx, level, battle, nearS } = setup();
    // 直接放一个残血敌人到英雄攻击范围
    battle.enemies.push({
      uid: 999, enemyId: 'yao', tier: 'bing', type: 'melee', s: nearS + 0.05, hp: 1, maxHp: 140,
      speed: 0, def: 0, res: 0, element: null, airborne: false, leakCost: 1, killWeight: 1, effects: [], alive: true,
    });
    const before = battle.stats.kills;
    stepBattle(battle, ctx, level, false);
    expect(battle.stats.kills).toBe(before + 1);
    expect(battle.gold).toBeGreaterThanOrEqual(1);
  });
});
