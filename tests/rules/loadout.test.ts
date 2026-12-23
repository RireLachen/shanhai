import { describe, expect, it } from 'vitest';
import { LOADOUT_MAX, recommendLoadout, toggleCarry } from '../../src/rules/loadout';
import { makeContext } from '../helpers';

const owned = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

describe('携带规则', () => {
  it('最多 6 件，第 7 件拒绝', () => {
    let carried: string[] = [];
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) {
      const res = toggleCarry(owned, carried, id);
      expect(res.ok).toBe(true);
      carried = res.carried;
    }
    expect(carried).toHaveLength(LOADOUT_MAX);
    const seventh = toggleCarry(owned, carried, 'g');
    expect(seventh.ok).toBe(false);
    expect(seventh.code).toBe('W_SLOT_FULL');
  });

  it('同一武器不会出现两份（再次点击即取消）', () => {
    const res = toggleCarry(owned, ['a'], 'a');
    expect(res.ok).toBe(true);
    expect(res.carried).not.toContain('a');
    expect(new Set(res.carried).size).toBe(res.carried.length);
  });

  it('未拥有武器不可携带', () => {
    const res = toggleCarry(['a'], [], 'z');
    expect(res.ok).toBe(false);
    expect(res.code).toBe('W_NOT_OWNED');
  });

  it('取消携带', () => {
    expect(toggleCarry(owned, ['a', 'b'], 'a').carried).toEqual(['b']);
  });

  it('战斗中锁定', () => {
    const res = toggleCarry(owned, ['a'], 'b', true);
    expect(res.ok).toBe(false);
    expect(res.code).toBe('W_LOADOUT_LOCKED');
  });

  it('一键推荐不超过 6 件且只选已拥有', () => {
    const ctx = makeContext();
    const ids = recommendLoadout({
      levelHeroes: ctx.levels[0]!.heroQuota ? [{ type: 'melee' }, { type: 'ranged' }] : [],
      weapons: ctx.weapons,
      owned: ctx.initialWeaponIds,
      classOfType: { melee: ['sword', 'axe'], ranged: ['bow'], pierce: ['spear'], caster: ['talisman'], guard: ['heavy'], support: ['music'] },
    });
    expect(ids.length).toBeLessThanOrEqual(6);
    for (const id of ids) expect(ctx.initialWeaponIds).toContain(id);
  });
});
