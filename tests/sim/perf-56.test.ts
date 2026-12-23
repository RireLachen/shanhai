/**
 * v7 56 兵性能：关 20 全开 56 格、56 兵、20 个高血量静止敌人。
 * 逻辑预算：单 tick p95 ≤4ms（§3.9 / §5.10）；渲染预算由 E2E 压测脚本给出。
 */
import { describe, expect, it } from 'vitest';
import { createBattle } from '../../src/state/init';
import { stepBattle } from '../../src/sim/step';
import { boardOccupancy } from '../../src/rules/soldier';
import type { BattleState, EnemyRuntime, LevelConfig } from '../../src/config/types';
import type { GameContext } from '../../src/config/index';
import { makeContext, makeSave } from '../helpers';

function setup(): { ctx: GameContext; level: LevelConfig; battle: BattleState } {
  const ctx = makeContext();
  const level = ctx.levelsById.get('level-20')!;
  const battle = createBattle(ctx, makeSave(ctx), level, ctx.initialWeaponIds);
  battle.hand = [];
  battle.tiles = {};
  battle.tileSeq = 1;
  battle.unlockedCount = level.unlockOrder.length;
  battle.seals = 0;

  const pool = ctx.soldierPoolFor(level);
  let i = 0;
  for (const [c, r] of level.unlockOrder) {
    const key = `${c},${r}`;
    const char = pool[i % pool.length]!;
    const tile = { tileId: battle.tileSeq++, char, level: 1 as const };
    battle.tiles[tile.tileId] = tile;
    battle.cells[key]!.content = { kind: 'char', char, tileId: tile.tileId };
    i += 1;
  }
  expect(i).toBe(56);

  battle.phase = 'wave';
  battle.waveIndex = 1;
  battle.spawnQueue = [];
  const enemies: EnemyRuntime[] = [];
  for (let k = 0; k < 20; k++) {
    enemies.push({
      uid: 1000 + k,
      enemyId: 'yao',
      tier: 'bing',
      type: 'melee',
      s: 2 + k * 1.5,
      hp: 1e7,
      maxHp: 1e7,
      speed: 0,
      def: 0,
      res: 0,
      element: null,
      airborne: false,
      leakCost: 1,
      killWeight: 1,
      effects: [],
      alive: true,
    });
  }
  battle.enemies = enemies;
  return { ctx, level, battle };
}

function p95(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))]!;
}

describe('v7 56 兵逻辑压测（关 20）', () => {
  it('56 兵全开：占用角标 56/0；逻辑单 tick p95 ≤4ms', () => {
    const { ctx, level, battle } = setup();
    const occ = boardOccupancy(battle, ctx, level);
    expect(occ.soldiers).toBe(56);
    expect(occ.free).toBe(0);
    expect(occ.tone).toBe('full');

    // 预热
    for (let t = 0; t < 60; t++) { stepBattle(battle, ctx, level, false); battle.fx = []; }
    const samples: number[] = [];
    for (let t = 0; t < 600; t++) {
      const t0 = performance.now();
      stepBattle(battle, ctx, level, false);
      samples.push(performance.now() - t0);
      battle.fx = [];
    }
    expect(battle.stats.soldierDamage).toBeGreaterThan(0);
    const p = p95(samples);
    const sorted = [...samples].sort((a, b) => a - b);
    const p50 = sorted[Math.floor(sorted.length * 0.5)]!;
    console.log(`[perf-56] n=${samples.length} p50=${p50.toFixed(3)}ms p95=${p.toFixed(3)}ms max=${Math.max(...samples).toFixed(3)}ms dmg=${battle.stats.soldierDamage}`);
    expect(p).toBeLessThanOrEqual(4);
  });
});
