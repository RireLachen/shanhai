/**
 * v7 P1–P6：高/低/关三档逐 tick 伤害 SHA 对账（AC-266/267）。
 * 表现层只消费 state.fx，不得影响任何战斗字段；off 让事件堆到 1024 上限也必须一致。
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createBattle } from '../../src/state/init';
import { stepBattle } from '../../src/sim/step';
import { VfxLayer } from '../../src/render/vfx';
import { FX_QUEUE_MAX, TICKS_PER_SEC } from '../../src/config/constants';
import type { BattleState, LevelConfig } from '../../src/config/types';
import type { GameContext } from '../../src/config/index';
import { level1, makeContext, makeSave } from '../helpers';

type Tier = 'high' | 'low' | 'off';

interface Trace {
  damage: string;
  hero: string;
  soldier: string;
  total: number;
  heroTotal: number;
  soldierTotal: number;
  kills: number;
  rngFinal: number;
  fxQueueMax: number;
  ticks: number;
}

function setup(): { ctx: GameContext; level: LevelConfig; battle: BattleState } {
  const ctx = makeContext();
  const level = level1(ctx);
  const battle = createBattle(ctx, makeSave(ctx), level, ctx.initialWeaponIds);
  battle.hand = [];
  battle.tiles = {};
  battle.tileSeq = 1;
  battle.seals = 3;

  const cov = ctx.coverage(level).cells;
  let bestKey = '';
  let bestS = Number.POSITIVE_INFINITY;
  for (const [c, r] of level.unlockOrder.slice(0, level.initialUnlocked)) {
    const key = `${c},${r}`;
    const s0 = cov[key]?.byRange['0.75']?.[0]?.s0 ?? Number.POSITIVE_INFINITY;
    if (s0 < bestS) { bestS = s0; bestKey = key; }
  }
  // 带武器英雄（七类之一：初始剑）→ weaponAttack 路径
  battle.cells[bestKey]!.content = { kind: 'hero', heroUid: 1 };
  battle.heroes[1] = {
    uid: 1,
    heroId: battle.heroPoolIds[0]!,
    cellKey: bestKey,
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

  // 字兵：取 6 个可覆盖路线的已开放格（soldierRadical / 伤害路径）
  const pool = ctx.soldierPoolFor(level);
  const used = new Set([bestKey]);
  let placed = 0;
  for (const [c, r] of level.unlockOrder.slice(0, level.initialUnlocked)) {
    const key = `${c},${r}`;
    if (used.has(key)) continue;
    const iv = cov[key]?.byRange['0.75']?.[0];
    if (!iv) continue;
    const tile = { tileId: battle.tileSeq++, char: pool[placed % pool.length]!, level: 1 as const };
    battle.tiles[tile.tileId] = tile;
    battle.cells[key]!.content = { kind: 'char', char: tile.char, tileId: tile.tileId };
    used.add(key);
    placed += 1;
    if (placed >= 6) break;
  }
  return { ctx, level, battle };
}

const sha = (lines: string[]): string => createHash('sha256').update(lines.join('\n')).digest('hex');

function run(tier: Tier, ticks = 900, switchEvery = 0): Trace {
  const { ctx, level, battle } = setup();
  const layer = new VfxLayer();
  layer.setTier(tier);
  const dmg: string[] = [];
  const hero: string[] = [];
  const soldier: string[] = [];
  let prevD = 0;
  let prevS = 0;
  let fxQueueMax = 0;
  let i = 0;
  for (; i < ticks; i++) {
    if (battle.phase === 'victory' || battle.phase === 'defeat') break;
    if (switchEvery > 0 && i % switchEvery === 0) {
      const seq: Tier[] = ['high', 'low', 'off', 'high'];
      layer.setTier(seq[(i / switchEvery) % seq.length]!);
    }
    stepBattle(battle, ctx, level, false);
    const events = battle.fx;
    fxQueueMax = Math.max(fxQueueMax, events.length);

    // FakeVfxView：high 全消费 / low 半消费 / off 不消费（交由 step 的 1024 上限截断）
    if (layer.currentTier === 'off') {
      // 不消费
    } else {
      const from = layer.currentTier === 'low' ? Math.floor(events.length / 2) : 0;
      for (let k = from; k < events.length; k++) {
        const ev = events[k]!;
        if (ev.kind === 'weaponAttack') layer.spawnWeapon(i, ev);
      }
      events.splice(0, events.length);
    }

    const dmgDelta = battle.stats.damageDealt - prevD;
    const soldierDelta = battle.stats.soldierDamage - prevS;
    dmg.push(`${battle.tick}\t${dmgDelta}`);
    hero.push(`${battle.tick}\t${dmgDelta - soldierDelta}`);
    soldier.push(`${battle.tick}\t${soldierDelta}`);
    prevD = battle.stats.damageDealt;
    prevS = battle.stats.soldierDamage;
  }
  return {
    damage: sha(dmg),
    hero: sha(hero),
    soldier: sha(soldier),
    total: battle.stats.damageDealt,
    heroTotal: battle.stats.damageDealt - battle.stats.soldierDamage,
    soldierTotal: battle.stats.soldierDamage,
    kills: battle.stats.kills,
    rngFinal: battle.combatRngState,
    fxQueueMax,
    ticks: i,
  };
}

describe('v7 P1–P6：三档逐 tick 伤害一致', () => {
  const high = run('high');
  const low = run('low');
  const off = run('off');

  it('P1 damage trace SHA 三档完全相等', () => {
    expect(high.damage).toBe(low.damage);
    expect(high.damage).toBe(off.damage);
    expect(high.total).toBeGreaterThan(0);
  });

  it('P2 damageTotal / kills / ticks 完全相等', () => {
    expect([low.total, low.kills, low.ticks]).toEqual([high.total, high.kills, high.ticks]);
    expect([off.total, off.kills, off.ticks]).toEqual([high.total, high.kills, high.ticks]);
  });

  it('P3 战斗 RNG 终态相等（表现层没吃随机数）', () => {
    expect(low.rngFinal).toBe(high.rngFinal);
    expect(off.rngFinal).toBe(high.rngFinal);
  });

  it('P4 英雄 / 字兵分项 SHA 分别相等', () => {
    expect(low.hero).toBe(high.hero);
    expect(off.hero).toBe(high.hero);
    expect(low.soldier).toBe(high.soldier);
    expect(off.soldier).toBe(high.soldier);
    console.log('[vfx-parity]', { high: { total: high.total, soldier: high.soldierTotal, ticks: high.ticks, queue: high.fxQueueMax }, off: { total: off.total, ticks: off.ticks, queue: off.fxQueueMax } });
    expect(high.total).toBeGreaterThan(0);
    expect(high.soldierTotal).toBeGreaterThan(0);
  });

  it('P5 每 300 tick 切档，trace 仍与高档相等', () => {
    const mixed = run('high', 900, 300);
    expect(mixed.damage).toBe(high.damage);
    expect(mixed.hero).toBe(high.hero);
    expect(mixed.soldier).toBe(high.soldier);
  });

  it('P6 fx 队列 1024 硬顶：超限丢最旧视觉', () => {
    expect(off.fxQueueMax).toBeLessThanOrEqual(FX_QUEUE_MAX);
    expect(FX_QUEUE_MAX).toBe(1024);
    expect(TICKS_PER_SEC).toBe(30);
    const { ctx, level, battle } = setup();
    for (let i = 0; i < 2000; i++) battle.fx.push({ kind: 'swing', tick: 0, heroUid: 1, weaponClass: 'empty', durationMs: 180 });
    stepBattle(battle, ctx, level, false);
    expect(battle.fx.length).toBe(FX_QUEUE_MAX);
  });
});
