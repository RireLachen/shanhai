import { describe, expect, it } from 'vitest';
import {
  atkFinal,
  baseMulOfWave,
  computeDamage,
  effectiveArmorPen,
  enemyDef,
  enemyMaxHp,
  enemySpeed,
} from '../../src/rules/damage';
import { counterCombo, elementCounterMul, typeCounterMul } from '../../src/rules/typeCounter';
import { applyReflect } from '../../src/rules/boss';
import { hero, typeDef, weapon } from '../helpers';

const COUNTER = {
  melee: { melee: 1, ranged: 0.8, pierce: 1, caster: 1.25, guard: 0.8, support: 1.25 },
  ranged: { melee: 1.25, ranged: 1, pierce: 0.8, caster: 1, guard: 1, support: 1 },
  pierce: { melee: 1, ranged: 1.25, pierce: 1, caster: 0.8, guard: 0.8, support: 1 },
  caster: { melee: 0.8, ranged: 1, pierce: 1, caster: 1, guard: 1.25, support: 1 },
  guard: { melee: 0.8, ranged: 1, pierce: 1.25, caster: 0.8, guard: 1, support: 1 },
  support: { melee: 1, ranged: 1, pierce: 1, caster: 1, guard: 1, support: 1 },
} as const;

const target = (over: Record<string, unknown> = {}) => ({ def: 0, res: 0, element: null, type: 'melee' as const, airborne: false, ...over });
const dmg = (over: Partial<Parameters<typeof computeDamage>[0]> = {}, rng = 0.9) =>
  computeDamage(
    {
      hero: hero(),
      typeDef: typeDef(),
      star: 1,
      weapon: weapon(),
      target: target(),
      counter: COUNTER as never,
      ...over,
    },
    rng,
  );

describe('伤害唯一入口', () => {
  it('ATK_final = 基础 × 品阶 × 将星 × 武器（各乘一次）', () => {
    expect(atkFinal(hero({ rank: 'R' }), typeDef(), 1, weapon())).toBeCloseTo(52);
  });

  it('将星 5 = 2.0 倍攻击（1 + 0.25×4）', () => {
    expect(atkFinal(hero(), typeDef(), 5, weapon())).toBeCloseTo(104);
  });

  it('空手 ATK ×0.5', () => {
    expect(atkFinal(hero(), typeDef(), 1, null)).toBeCloseTo(26);
  });

  it('品阶系数只乘一次：SSR 1.9 倍', () => {
    expect(atkFinal(hero({ rank: 'SSR' }), typeDef(), 1, weapon())).toBeCloseTo(98.8);
  });

  it('类型克制 1.25', () => {
    expect(dmg({ target: target({ type: 'caster' }) }).amount).toBe(65);
  });

  it('五行克制 1.25', () => {
    expect(dmg({ target: target({ element: '木' }) }).amount).toBe(65);
  });

  it('类型 × 五行 = 1.56（裁切上限）', () => {
    const res = dmg({ target: target({ type: 'caster', element: '木' }) });
    expect(res.combo).toBe(1.56);
    expect(res.amount).toBe(81);
  });

  it('双重被克 = 0.64（裁切下限）', () => {
    const res = dmg({ hero: hero({ element: '火' }), target: target({ type: 'ranged', element: '水' }) });
    expect(res.combo).toBeCloseTo(0.64);
    expect(res.amount).toBe(33);
  });

  it('护甲 200 → 50% 减伤', () => {
    const res = dmg({ target: target({ def: 200 }) });
    expect(res.mitigation).toBeCloseTo(0.5);
    expect(res.amount).toBe(26);
  });

  it('破甲按连乘且上限 0.8', () => {
    expect(effectiveArmorPen(typeDef({ innateArmorPen: 0.3 }), weapon({ armorPen: 0.5 }))).toBeCloseTo(0.65);
    expect(effectiveArmorPen(typeDef({ innateArmorPen: 0.8 }), weapon({ armorPen: 0.8 }))).toBe(0.8);
  });

  it('暴击由注入随机数决定（阈值 0.05）', () => {
    expect(dmg({}, 0.0).crit).toBe(true);
    expect(dmg({}, 0.9).crit).toBe(false);
  });

  it('技能乘区独立相乘', () => {
    expect(dmg({ skillMul: 2.2 }).amount).toBe(114);
  });

  it('克制系数单独计算再裁切，不是每项各裁', () => {
    expect(typeCounterMul(COUNTER as never, 'melee', 'caster')).toBe(1.25);
    expect(elementCounterMul('金', '木')).toBe(1.25);
    expect(counterCombo(1.25, 1.25)).toBe(1.56);
  });

  it('反震：远程 ×0.7 + 0.4s 停火；近战不变', () => {
    expect(applyReflect(100, true)).toEqual({ amount: 70, stopTicks: 12 });
    expect(applyReflect(100, false)).toEqual({ amount: 100, stopTicks: 0 });
  });

  it('敌人成长：血量 1.1/波、防御 1.15/波、移速基准 ×0.75 且波次上限 1.6×', () => {
    expect(enemyMaxHp(1000, 3, 1)).toBeCloseTo(1200);
    expect(enemyDef(100, 3)).toBeCloseTo(130);
    // v3.1 降速：无 speedByWave 数据时回落默认基准 0.75，再乘关卡 speedFactor 与波次成长
    expect(enemySpeed(2, 1, 1, baseMulOfWave(undefined, 1))).toBeCloseTo(1.5);
    expect(enemySpeed(2, 3, 1, baseMulOfWave(undefined, 3))).toBeCloseTo(1.59);
    expect(enemySpeed(2, 100, 1, baseMulOfWave(undefined, 100))).toBeCloseTo(2.4);
    expect(enemySpeed(2.2, 1, 1.014, baseMulOfWave(undefined, 1))).toBeCloseTo(2.2 * 0.75 * 1.014);
  });
});
