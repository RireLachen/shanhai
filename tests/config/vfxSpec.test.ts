/** v7 七类攻击表现配置 + 三档状态机（§5.3 / §5.6 / §5.7） */
import { describe, expect, it } from 'vitest';
import {
  initialVfxState,
  nextVfxState,
  poolCapOf,
  vfxScaleOf,
  VFX_BUDGET,
  VFX_VISUAL_SCALE,
  WEAPON_VFX,
  type VfxState,
} from '../../src/config/vfx';
import { VfxLayer } from '../../src/render/vfx';
import {
  VFX_FLYING_POOL,
  VFX_HERO_RADICAL_POOL,
  VFX_HIT_POOL,
  VFX_LOW_CAP_SCALE,
  VFX_LOW_DURATION_SCALE,
  VFX_MELEE_POOL,
  VFX_SOLDIER_RADICAL_POOL,
} from '../../src/config/constants';
import type { WeaponClass } from '../../src/config/types';

const ALL: WeaponClass[] = ['bow', 'spear', 'sword', 'axe', 'talisman', 'music', 'heavy'];

describe('v7 七类表现：数值表（PRD 4.2 / DV-282~284）', () => {
  it('七类齐全，无多无缺', () => {
    expect(Object.keys(WEAPON_VFX).sort()).toEqual([...ALL].sort());
  });

  it.each([
    ['bow', 200, 0, 12, 'flying', 'arrow', 16],
    ['spear', 160, 60, 12, 'melee', null, 0],
    ['sword', 180, 60, 12, 'melee', null, 0],
    ['axe', 320, 160, 6, 'melee', null, 0],
    ['talisman', 260, 180, 8, 'flying', 'orb', 10],
    ['music', 300, 100, 6, 'flying', 'wave', 0],
    ['heavy', 360, 200, 4, 'melee', null, 0],
  ] as const)('%s：时长 %ims / 命中 %ims / 并发 %i / %s', (cls, dur, impact, cap, pool, projectile, speed) => {
    const spec = WEAPON_VFX[cls];
    expect(spec.durationMs).toBe(dur);
    expect(spec.impactMs).toBe(impact);
    expect(spec.cap).toBe(cap);
    expect(spec.pool).toBe(pool);
    expect(spec.projectile).toBe(projectile);
    expect(spec.speedCellsPerSec).toBe(speed);
    expect(spec.impactMs).toBeLessThanOrEqual(spec.durationMs);
  });

  it('飞行体仅弓/法器/音律；震屏仅斧/重器', () => {
    expect(ALL.filter((c) => WEAPON_VFX[c].projectile !== null)).toEqual(['bow', 'talisman', 'music']);
    expect(ALL.filter((c) => WEAPON_VFX[c].shake)).toEqual(['axe', 'heavy']);
  });

  it('分池常量：飞行 24 / 近战 16 / 英雄偏旁 12 / 字兵偏旁 12 / 命中 48 / 队列 1024', () => {
    expect([VFX_FLYING_POOL, VFX_MELEE_POOL, VFX_HERO_RADICAL_POOL, VFX_SOLDIER_RADICAL_POOL, VFX_HIT_POOL, VFX_BUDGET.queue])
      .toEqual([24, 16, 12, 12, 48, 1024]);
    expect(VFX_BUDGET).toMatchObject({ flying: 24, melee: 16, heroRadical: 12, soldierRadical: 12, hit: 48 });
  });

  it('视觉尺寸 ×1.5：只放大画面，时长/弹速/并发/命中帧不变', () => {
    expect(VFX_VISUAL_SCALE).toBe(1.5);
    const layer = new VfxLayer();
    expect(layer.currentVisualScale).toBe(1.5);
    layer.setVisualScale(1);
    expect(layer.currentVisualScale).toBe(1);
    expect(WEAPON_VFX.bow.durationMs).toBe(200);
    expect(WEAPON_VFX.bow.speedCellsPerSec).toBe(16);
    expect(WEAPON_VFX.bow.cap).toBe(12);
    expect(WEAPON_VFX.heavy.impactMs).toBe(200);
  });

  it('低档时长 ×0.6、并发 ×0.5（向下取整）；关档不产视觉', () => {
    expect(vfxScaleOf('high')).toEqual({ durationScale: 1, capScale: 1, outlineOnly: false });
    expect(vfxScaleOf('low')).toEqual({ durationScale: VFX_LOW_DURATION_SCALE, capScale: VFX_LOW_CAP_SCALE, outlineOnly: false });
    expect(VFX_LOW_DURATION_SCALE).toBe(0.6);
    expect(vfxScaleOf('off').outlineOnly).toBe(true);
    expect([poolCapOf('high', 'flying'), poolCapOf('high', 'melee'), poolCapOf('low', 'flying'), poolCapOf('low', 'melee'), poolCapOf('off', 'flying')])
      .toEqual([24, 16, 12, 8, 0]);
  });
});

describe('v7 三档状态机：滞回与锁定', () => {
  const sample = (fps: number, n = 1, dtMs = 50): VfxState[] => {
    let s = initialVfxState('on');
    const out: VfxState[] = [];
    for (let i = 0; i < n; i++) {
      s = nextVfxState(s, { fps, dtMs }, 'on', false);
      out.push(s);
    }
    return out;
  };

  it('默认高档；FPS<50 持续 3s → 低', () => {
    expect(initialVfxState('on').tier).toBe('high');
    const justBefore = sample(45, 59).at(-1)!;
    expect(justBefore.tier).toBe('high');
    expect(sample(45, 60).at(-1)!.tier).toBe('low');
  });

  it('低档 FPS<40 持续 3s → 关；关档 ≥55 持续 10s → 高', () => {
    let s: VfxState = initialVfxState('on');
    for (let i = 0; i < 60; i++) s = nextVfxState(s, { fps: 45, dtMs: 50 }, 'on', false);
    expect(s.tier).toBe('low');
    for (let i = 0; i < 59; i++) s = nextVfxState(s, { fps: 30, dtMs: 50 }, 'on', false);
    expect(s.tier).toBe('low');
    s = nextVfxState(s, { fps: 30, dtMs: 50 }, 'on', false);
    expect(s.tier).toBe('off');
    for (let i = 0; i < 199; i++) s = nextVfxState(s, { fps: 60, dtMs: 50 }, 'on', false);
    expect(s.tier).toBe('off');
    for (let i = 0; i < 1; i++) s = nextVfxState(s, { fps: 60, dtMs: 50 }, 'on', false);
    expect(s.tier).toBe('high');
  });

  it('阈值回落后累计清零（不允许断续累积）', () => {
    let s: VfxState = initialVfxState('on');
    for (let i = 0; i < 59; i++) s = nextVfxState(s, { fps: 45, dtMs: 50 }, 'on', false);
    expect(s.lowAccumMs).toBeGreaterThan(0);
    s = nextVfxState(s, { fps: 52, dtMs: 50 }, 'on', false);
    expect(s.lowAccumMs).toBe(0);
    expect(s.tier).toBe('high');
  });

  it('手动 off 锁定：自动恢复不得打开', () => {
    let s: VfxState = initialVfxState('off');
    expect(s.tier).toBe('off');
    for (let i = 0; i < 600; i++) s = nextVfxState(s, { fps: 120, dtMs: 16 }, 'off', false);
    expect(s).toMatchObject({ tier: 'off', reason: 'manual' });
  });

  it('reduced-motion 锁定为关，手动 on 也不打开', () => {
    const s0 = initialVfxState('on', true);
    expect(s0).toMatchObject({ tier: 'off', reason: 'reduced' });
    let s = s0;
    for (let i = 0; i < 600; i++) s = nextVfxState(s, { fps: 120, dtMs: 16 }, 'on', true);
    expect(s.tier).toBe('off');
  });

  it('手动 keyOnly：上限为低；<40 仍可降关；≥55 10s 只回低', () => {
    let s: VfxState = initialVfxState('keyOnly');
    expect(s.tier).toBe('low');
    for (let i = 0; i < 600; i++) s = nextVfxState(s, { fps: 120, dtMs: 16 }, 'keyOnly', false);
    expect(s.tier).toBe('low');
    for (let i = 0; i < 60; i++) s = nextVfxState(s, { fps: 30, dtMs: 50 }, 'keyOnly', false);
    expect(s.tier).toBe('off');
    for (let i = 0; i < 200; i++) s = nextVfxState(s, { fps: 60, dtMs: 50 }, 'keyOnly', false);
    expect(s.tier).toBe('low');
  });

  it('dt clamp：单帧 dt 不超过 50ms，长时间卡顿不会一次跳档', () => {
    const s = nextVfxState(initialVfxState('on'), { fps: 10, dtMs: 5000 }, 'on', false);
    expect(s.lowAccumMs).toBe(50);
    expect(s.tier).toBe('high');
  });
});

describe('v7 表现层分池：互不挤占、超限丢最旧', () => {
  const atk = (cls: WeaponClass, i: number) => ({
    weaponClass: cls,
    variant: 'single' as const,
    cellKey: `${i % 5},${i % 4}`,
    targets: [{ s: i, crit: false }],
  });

  it('飞行池硬顶 24：超限丢最旧；近战池不受影响', () => {
    const layer = new VfxLayer();
    // 弓 12 + 法器 8 + 音律 6 = 26 > 24 全局硬顶（X-v7-06）
    for (let i = 0; i < 12; i++) layer.spawnWeapon(1000, atk('bow', i));
    for (let i = 0; i < 8; i++) layer.spawnWeapon(1000, atk('talisman', i));
    for (let i = 0; i < 6; i++) layer.spawnWeapon(1000, atk('music', i));
    expect(layer.counts.flying).toBe(24);
    // 枪 12 + 刀 12 = 24 → 近战全局 16 硬顶（同类 12 上限不挤占另一类）
    for (let i = 0; i < 12; i++) layer.spawnWeapon(1000, atk('spear', i));
    for (let i = 0; i < 12; i++) layer.spawnWeapon(1000, atk('sword', i));
    expect(layer.counts.melee).toBe(16);
    expect(layer.counts.flying).toBe(24);
  });

  it('分类上限：斧 6 / 重器 4，同类满后不再新增（仍保留命中反馈）', () => {
    const layer = new VfxLayer();
    for (let i = 0; i < 20; i++) layer.spawnWeapon(1000, atk('axe', i));
    expect(layer.counts.melee).toBe(6);
    for (let i = 0; i < 20; i++) layer.spawnWeapon(1000, atk('heavy', i));
    expect(layer.counts.melee).toBe(10); // 6 斧 + 4 重器，未触发 16 硬顶
  });

  it('低档并发折半；关档零实例；降档清空未完成动作但保留命中', () => {
    const layer = new VfxLayer();
    layer.setTier('low');
    for (let i = 0; i < 20; i++) layer.spawnWeapon(1000, atk('bow', i));
    expect(layer.counts.flying).toBe(6); // 弓 12 × 0.5
    for (let i = 0; i < 20; i++) layer.spawnWeapon(1000, atk('talisman', i));
    expect(layer.counts.flying).toBe(10); // 6 + 法器 8 × 0.5
    layer.spawnHit(1000, 1, 10, false, { x: 0, y: 0 });
    layer.setTier('off');
    expect(layer.counts).toMatchObject({ flying: 0, melee: 0, hits: 1 });
    for (let i = 0; i < 5; i++) layer.spawnWeapon(1000, atk('bow', i));
    expect(layer.counts.flying).toBe(0);
  });

  it('命中池 48 + 同敌 120ms 合并', () => {
    const layer = new VfxLayer();
    layer.spawnHit(1000, 1, 10, false, { x: 0, y: 0 });
    layer.spawnHit(1050, 1, 5, true, { x: 0, y: 0 });
    expect(layer.counts.hits).toBe(1);
    layer.spawnHit(1200, 2, 7, false, { x: 0, y: 0 });
    expect(layer.counts.hits).toBe(2);
    for (let i = 0; i < 60; i++) layer.spawnHit(2000 + i * 200, 100 + i, 1, false, { x: 0, y: 0 });
    expect(layer.counts.hits).toBe(48);
  });
});
