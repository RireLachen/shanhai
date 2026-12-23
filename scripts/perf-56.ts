/**
 * v7 56 兵逻辑压测（§3.9 / §5.10）：关 20 全开 56 格、56 兵、20 个高血量静止敌人。
 * 输出逻辑单 tick p50/p95/max 与 60s 伤害总量；渲染 p95 由浏览器实测（reports/）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildContext } from '../src/config';
import { createBus } from '../src/util/events';
import { defaultSave } from '../src/persist/save';
import { createBattle } from '../src/state/init';
import { stepBattle } from '../src/sim/step';
import { boardOccupancy } from '../src/rules/soldier';
import type { BattleState, EnemyRuntime } from '../src/config/types';

const DATA = path.resolve(import.meta.dirname, '..', 'public', 'data');
const read = (f: string): unknown => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
const raw = {
  types: read('types.json'), heroes: read('heroes.json'), weapons: read('weapons.json'),
  enemies: read('enemies.json'), scenes: read('scenes.json'), levels: read('levels.json'),
  soldiers: read('soldiers.json'), seals: read('seals.json'), effects: read('effects.json'),
};
const ctx = buildContext(raw as never, createBus(), () => undefined);

function setup(): BattleState {
  const level = ctx.levelsById.get('level-20')!;
  const battle = createBattle(ctx, defaultSave(20261220), level, ctx.initialWeaponIds);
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
  battle.phase = 'wave';
  battle.waveIndex = 1;
  battle.spawnQueue = [];
  battle.qi = 999;
  const enemies: EnemyRuntime[] = [];
  for (let k = 0; k < 20; k++) {
    enemies.push({
      uid: 1000 + k, enemyId: 'yao', tier: 'bing', type: 'melee',
      s: 2 + k * 1.5, hp: 1e7, maxHp: 1e7, speed: 0, def: 0, res: 0,
      element: null, airborne: false, leakCost: 1, killWeight: 1, effects: [], alive: true,
    });
  }
  battle.enemies = enemies;
  return battle;
}

function quantile(sorted: number[], q: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]!;
}

const level = ctx.levelsById.get('level-20')!;
const battle = setup();
const occ = boardOccupancy(battle, ctx, level);
console.log(`编成：字兵 ${occ.soldiers} / 开放 ${occ.open} / 空余 ${occ.free} / 敌人 ${battle.enemies.length} / 持续 60s`);

for (let i = 0; i < 120; i++) { stepBattle(battle, ctx, level, false); battle.fx = []; }
const samples: number[] = [];
let events = 0;
const TICKS = 1800;
for (let i = 0; i < TICKS; i++) {
  const t0 = performance.now();
  stepBattle(battle, ctx, level, false);
  samples.push(performance.now() - t0);
  events += battle.fx.length;
  battle.fx = []; // 高档全消费，防止队列堆积影响测量
}
const sorted = [...samples].sort((a, b) => a - b);
const p50 = quantile(sorted, 0.5);
const p95 = quantile(sorted, 0.95);
const max = sorted[sorted.length - 1]!;
const total = samples.reduce((a, b) => a + b, 0);
const report = {
  levelId: 'level-20', tickSeconds: 1 / 30, ticks: TICKS,
  soldiers: occ.soldiers, openCells: occ.open, enemies: battle.enemies.length,
  logicP50Ms: +p50.toFixed(4), logicP95Ms: +p95.toFixed(4), logicMaxMs: +max.toFixed(4),
  logicAvgMs: +(total / samples.length).toFixed(4),
  fxEventsPerTick: +(events / TICKS).toFixed(2),
  soldierDamage: battle.stats.soldierDamage, damageDealt: battle.stats.damageDealt,
};
const outDir = path.resolve(import.meta.dirname, '..', 'reports');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'perf-56-logic.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(`逻辑 p50=${report.logicP50Ms}ms  p95=${report.logicP95Ms}ms  max=${report.logicMaxMs}ms  avg=${report.logicAvgMs}ms`);
console.log(`事件 ${report.fxEventsPerTick}/tick，字兵伤害 ${report.soldierDamage}，总伤害 ${report.damageDealt}`);
console.log(`预算 p95 ≤4ms：${p95 <= 4 ? '✓ PASS' : '✗ FAIL'}`);
if (p95 > 4) process.exit(1);
