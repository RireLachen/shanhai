import { describe, expect, it } from 'vitest';
import { createBattle } from '../../src/state/init';
import { cooldownFor, effectiveDefense, makeEnemyRuntime } from '../../src/sim/combat';
import { applyKnockback, applyStatus, canApplyHardControl, throttleWeaponEffect } from '../../src/rules/effects';
import { rollWeaponEffects } from '../../src/rules/weaponEffects';
import { nextRandom } from '../../src/util/rng';
import { stepBattle } from '../../src/sim/step';
import type { HeroRuntime } from '../../src/config/types';
import { level1, makeContext, makeSave, weapon } from '../helpers';

function setup() {
  const ctx = makeContext();
  const level = level1(ctx);
  const battle = createBattle(ctx, makeSave(ctx), level, ctx.initialWeaponIds);
  return { ctx, level, battle, env: { ctx, level } };
}

describe('v5 效果内核', () => {
  it('硬控 10s 内第 4 次无效并进入 4s 免疫', () => {
    const { battle, env } = setup();
    const enemy = makeEnemyRuntime(battle, env, 'yao', 10, 1)!;
    expect(canApplyHardControl(battle, enemy, 0)).toBe(true);
    expect(canApplyHardControl(battle, enemy, 30)).toBe(true);
    expect(canApplyHardControl(battle, enemy, 60)).toBe(true);
    expect(canApplyHardControl(battle, enemy, 90)).toBe(false);
    expect(enemy.controlImmuneUntilTick).toBe(90 + 120);
    expect(canApplyHardControl(battle, enemy, 100)).toBe(false);
  });

  it('同状态取强并给 50% 时长补偿', () => {
    const { ctx, battle, env } = setup();
    const enemy = makeEnemyRuntime(battle, env, 'yao', 10, 1)!;
    applyStatus(battle, enemy, { id: 'slow', value: 0.2, durationSec: 2, sourceUid: 1 }, ctx.effects, 0);
    applyStatus(battle, enemy, { id: 'slow', value: 0.3, durationSec: 2, sourceUid: 2 }, ctx.effects, 1);
    const slow = enemy.effects.find((b) => b.kind === 'slow')!;
    expect(slow.value).toBeCloseTo(0.3, 8);
    expect(slow.remainTicks).toBe(90);
  });

  it('击退 ≤0.8，BOSS 75% 抗性，同敌 6s ≤2 次', () => {
    const { battle, env } = setup();
    const boss = makeEnemyRuntime(battle, env, 'boss_1', 10, 8)!;
    expect(applyKnockback(boss, 1, 0)).toBeCloseTo(0.2, 8);
    expect(applyKnockback(boss, 0.8, 1)).toBeCloseTo(0.2, 8);
    expect(applyKnockback(boss, 0.8, 2)).toBe(0);
    expect(boss.s).toBeCloseTo(9.6, 8);
  });

  it('武器特效同敌 1s ≤3 次', () => {
    const { battle, env } = setup();
    const enemy = makeEnemyRuntime(battle, env, 'yao', 10, 1)!;
    expect(throttleWeaponEffect(battle, enemy, 0)).toBe(true);
    expect(throttleWeaponEffect(battle, enemy, 1)).toBe(true);
    expect(throttleWeaponEffect(battle, enemy, 2)).toBe(true);
    expect(throttleWeaponEffect(battle, enemy, 3)).toBe(false);
    expect(battle.stats.effectThrottled).toBe(1);
  });

  /* ---- 已注册效果的实际结算闭环（防「只施加不生效」） ---- */

  it('燃烧按 maxHp × pct / 秒 逐 tick 结算伤害', () => {
    const { ctx, level, battle, env } = setup();
    const enemy = makeEnemyRuntime(battle, env, 'yao', 5, 1)!;
    enemy.effects.push({ kind: 'burn', value: 0.06, remainTicks: 90, sourceUid: 1 });
    battle.enemies.push(enemy);
    battle.phase = 'wave';
    battle.waveIndex = 1;
    battle.spawnQueue = [];
    const before = enemy.hp;
    stepBattle(battle, ctx, level);
    expect(before - enemy.hp).toBeCloseTo((enemy.maxHp * 0.06) / 30, 5);
  });

  it('破防按比例削减有效防御/抗性，上限 80%', () => {
    const { ctx, battle, env } = setup();
    const enemy = makeEnemyRuntime(battle, env, 'yao', 5, 3)!;
    enemy.def = 100;
    enemy.res = 80;
    expect(effectiveDefense(enemy, 'phys')).toBeCloseTo(100, 6);
    applyStatus(battle, enemy, { id: 'defShred', value: 0.25, durationSec: 3, sourceUid: 1 }, ctx.effects, 0);
    expect(effectiveDefense(enemy, 'phys')).toBeCloseTo(75, 6);
    expect(effectiveDefense(enemy, 'magic')).toBeCloseTo(60, 6);
    // 同状态取强：0.95 被上限夹到 80%
    applyStatus(battle, enemy, { id: 'defShred', value: 0.95, durationSec: 3, sourceUid: 2 }, ctx.effects, 1);
    expect(effectiveDefense(enemy, 'phys')).toBeCloseTo(20, 6);
  });

  it('疾行（atkSpeed buff）实际缩短攻击冷却', () => {
    const { ctx, level, battle } = setup();
    const cfg = [...ctx.heroesById.values()].find((x) => x.type !== 'support');
    expect(cfg).toBeTruthy();
    const heroRuntime: HeroRuntime = {
      uid: 1,
      heroId: cfg!.id,
      cellKey: '0,0',
      star: 1,
      weaponId: null,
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
    const state = { ...battle, heroes: {} };
    const base = cooldownFor(heroRuntime, state, { ctx, level });
    heroRuntime.buffs.push({ kind: 'atkSpeed', value: 0.15, remainTicks: 120, sourceUid: 2 });
    const hasted = cooldownFor(heroRuntime, state, { ctx, level });
    expect(hasted).toBeLessThan(base);
  });

  it('一次攻击动作只掷一次 proc 骰（AC-184）', () => {
    const { battle } = setup();
    const w = weapon({
      effects: [
        { id: 'slow', trigger: 'proc', chance: 0.5, params: { pct: 0.2, sec: 3, targets: 1, amount: 0 } },
        { id: 'mark', trigger: 'proc', chance: 0.5, params: { pct: 0.1, sec: 4, targets: 1, amount: 0 } },
      ],
    });
    const predicted = nextRandom(battle.combatRngState).value < 0.5;
    const rolled = rollWeaponEffects(battle, null as unknown as HeroRuntime, w, null);
    // 两条 proc 共用同一次随机数：要么同时命中，要么同时不中
    expect(rolled.proc.length).toBe(predicted ? 2 : 0);
  });

  it('沉默暂停 BOSS 的 T4 召唤计时，解除后不补触发', () => {
    const { ctx, level, battle, env } = setup();
    const boss = makeEnemyRuntime(battle, env, 'boss_1', 5, 8)!;
    battle.enemies.push(boss);
    battle.phase = 'wave';
    battle.waveIndex = 1;
    battle.spawnQueue = [];
    battle.tick = 100;
    boss.boss!.nextSummonTick = 130;
    boss.silencedUntilTick = 160;
    for (let i = 0; i < 40; i++) stepBattle(battle, ctx, level);
    expect(battle.enemies.some((e) => e.enemyId === 'yao')).toBe(false);
    expect(boss.boss!.nextSummonTick).toBe(170);
  });

  it('同 ID 双来源（stun）给 +50% 时长补偿，同源刷新不再追加（AC-185 / D-04）', () => {
    const { ctx, battle, env } = setup();
    const enemy = makeEnemyRuntime(battle, env, 'yao', 10, 1)!;
    applyStatus(battle, enemy, { id: 'stun', value: 0, durationSec: 1.2, sourceUid: 1 }, ctx.effects, 0);
    expect(enemy.effects.find((b) => b.kind === 'stun')!.remainTicks).toBe(36);
    applyStatus(battle, enemy, { id: 'stun', value: 0, durationSec: 1.2, sourceUid: 2 }, ctx.effects, 1);
    expect(enemy.effects.find((b) => b.kind === 'stun')!.remainTicks).toBe(54);
    applyStatus(battle, enemy, { id: 'stun', value: 0, durationSec: 1.2, sourceUid: 2 }, ctx.effects, 2);
    expect(enemy.effects.find((b) => b.kind === 'stun')!.remainTicks).toBe(54);
  });

  it('onCrit 触发组不掷骰且独立成组（D-06）', () => {
    const { battle } = setup();
    const w = weapon({
      effects: [{ id: 'burn', trigger: 'onCrit', chance: null, params: { pct: 0.04, sec: 2, targets: 1, amount: 0 } }],
    });
    const before = battle.combatRngState;
    const rolled = rollWeaponEffects(battle, null as unknown as HeroRuntime, w, null);
    expect(rolled.onCrit).toHaveLength(1);
    expect(rolled.proc).toHaveLength(0);
    expect(battle.combatRngState).toBe(before);
  });
});
