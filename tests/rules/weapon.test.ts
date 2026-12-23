import { describe, expect, it } from 'vitest';
import { attackParamsOf, canEquip, emptyHandParams, isRangedSource, parseAffix } from '../../src/rules/weapon';
import { hero, typeDef, weapon } from '../helpers';

describe('武器与装备状态机', () => {
  it('空手：ATK ×0.5，射程/攻速 ×0.8，单目标', () => {
    const p = emptyHandParams(typeDef({ baseRange: 2, baseAtkSpeed: 1 }));
    expect(p.atkMul).toBe(0.5);
    expect(p.range).toBeCloseTo(1.6);
    expect(p.atkSpeed).toBeCloseTo(0.8);
    expect(p.targets.kind).toBe('single');
  });

  it('装备后采用武器参数', () => {
    const p = attackParamsOf(weapon({ range: 3, atkSpeed: 0.85, antiAir: true, targets: { kind: 'multi', count: 3, radius: 0 } }), typeDef());
    expect(p.range).toBe(3);
    expect(p.antiAir).toBe(true);
    expect(p.targets.count).toBe(3);
  });

  it('未携带不可装备', () => {
    const res = canEquip({ hero: hero(), typeDef: typeDef(), weapon: weapon({ id: 'w_x' }), carried: [], equippedBy: null, heroUid: 1 });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('W_NOT_CARRIED');
  });

  it('类型不匹配不可装备', () => {
    const res = canEquip({ hero: hero(), typeDef: typeDef(), weapon: weapon({ id: 'w_bow', weaponClass: 'bow' }), carried: ['w_bow'], equippedBy: null, heroUid: 1 });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('W_TYPE_MISMATCH');
  });

  it('专属武器不可给别人', () => {
    const res = canEquip({
      hero: hero({ id: 'h_a' }),
      typeDef: typeDef(),
      weapon: weapon({ id: 'w_ex', kind: 'exclusive', ownerHeroId: 'h_b', rarity: 'exclusive' }),
      carried: ['w_ex'],
      equippedBy: null,
      heroUid: 1,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('W_EXCLUSIVE_OTHER');
  });

  it('已被他人装备不可抢', () => {
    const res = canEquip({ hero: hero(), typeDef: typeDef(), weapon: weapon({ id: 'w_x' }), carried: ['w_x'], equippedBy: 2, heroUid: 1 });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('W_IN_USE');
  });

  it('词条 DSL 支持分号多词条', () => {
    const a = parseAffix('critRate:0.1;dmgVsTag:guard:0.2;slowOnHit:0.3');
    expect(a.critRate).toBeCloseTo(0.1);
    expect(a.dmgVsTag[0]).toEqual({ tag: 'guard', value: 0.2 });
    expect(a.slowOnHit).toBeCloseTo(0.3);
  });

  it('弓/枪为远程来源（反震判定）', () => {
    expect(isRangedSource(weapon({ weaponClass: 'bow' }))).toBe(true);
    expect(isRangedSource(weapon({ weaponClass: 'spear' }))).toBe(true);
    expect(isRangedSource(weapon({ weaponClass: 'sword' }))).toBe(false);
    expect(isRangedSource(null)).toBe(false);
  });
});
