import { describe, expect, it } from 'vitest';
import { atkForSkill, baseMulOfWave, computeSkillDamage, enemySpeed } from '../../src/rules/damage';
import { makeContext } from '../helpers';

describe('v5 伤害/速度入口', () => {
  const ctx = makeContext();
  const hero = ctx.heroes.find((h) => h.rank === 'R' && h.type === 'melee')!;
  const typeDef = ctx.typesById.get(hero.type)!;

  it('技能 ATK 不含武器倍率与空手 0.5 惩罚', () => {
    const atk = atkForSkill(hero, typeDef, 1);
    expect(atk).toBeCloseTo(typeDef.baseAtk, 8); // R 品阶系数 1.0
    expect(atkForSkill(hero, typeDef, 5)).toBeCloseTo(typeDef.baseAtk * 2, 8);
  });

  it('技能伤害不吃暴击，易伤乘区单独生效', () => {
    const base = {
      hero, typeDef, star: 1,
      target: { def: 0, res: 0, type: 'melee' as const, element: null, markPct: 0 },
      counter: ctx.raw.types.counter,
      skillMul: 1,
    };
    const a = computeSkillDamage(base, 0.99);
    const b = computeSkillDamage({ ...base, target: { ...base.target, markPct: 0.2 } }, 0.99);
    expect(a.crit).toBe(false);
    expect(b.amount / a.amount).toBeCloseTo(1.2, 1);
  });

  it('波次基准是绝对值：0.65 / 0.70 / 缺失或波≥6 回落 0.75', () => {
    expect(enemySpeed(1, 1, 1, 0.65)).toBeCloseTo(0.65, 8);
    expect(enemySpeed(1, 1, 1, 0.7)).toBeCloseTo(0.7, 8);
    expect(baseMulOfWave(undefined, 1)).toBe(0.75);
    expect(baseMulOfWave([0.65, 0.65, 0.65, 0.7, 0.7], 1)).toBe(0.65);
    expect(baseMulOfWave([0.65, 0.65, 0.65, 0.7, 0.7], 6)).toBe(0.75);
    // 绝对基准：不是 0.75 × 0.65，而是直接取 0.65
    expect(enemySpeed(1, 1, 1, baseMulOfWave([0.65, 0.65, 0.65, 0.7, 0.7], 1))).toBeCloseTo(0.65, 8);
    // AC-187：波 1–3 同敌人通过耗时 = 基准 × 1.154（0.75 / 0.65）
    expect(baseMulOfWave(undefined, 1) / baseMulOfWave([0.65, 0.65, 0.65, 0.7, 0.7], 1)).toBeCloseTo(1.154, 3);
  });
});
