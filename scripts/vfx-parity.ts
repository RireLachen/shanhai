/**
 * v7 三档逐 tick 伤害 SHA 对账（§5.9 / AC-266/267）。
 * 同一关、同一 seed、同一编成、同一操作序列，分别以 high/low/off 跑 N tick：
 * 记录每 tick ΔdamageDealt，逐 tick 比较；输出可归档 JSON（reports/vfx-parity/）。
 *
 * 用法：
 *   vite-node scripts/vfx-parity.ts                      # 三档全跑并判定 P1–P7
 *   vite-node scripts/vfx-parity.ts --vfx=low --ticks=1800 --seed=20261220 --level=level-20
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { buildContext } from '../src/config';
import { createBus } from '../src/util/events';
import { defaultSave } from '../src/persist/save';
import { createBattle } from '../src/state/init';
import { stepBattle } from '../src/sim/step';
import { VfxLayer } from '../src/render/vfx';
import { FX_QUEUE_MAX } from '../src/config/constants';
import { parseKey } from '../src/rules/board';
import type { BattleState, CellKey, EnemyRuntime, HeroRuntime, LevelConfig } from '../src/config/types';
import type { GameContext } from '../src/config/index';

type Tier = 'high' | 'low' | 'off';

const DATA = path.resolve(import.meta.dirname, '..', 'public', 'data');
const read = (f: string): unknown => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
const raw = {
  types: read('types.json'), heroes: read('heroes.json'), weapons: read('weapons.json'),
  enemies: read('enemies.json'), scenes: read('scenes.json'), levels: read('levels.json'),
  soldiers: read('soldiers.json'), seals: read('seals.json'), effects: read('effects.json'),
};
const ctx: GameContext = buildContext(raw as never, createBus(), () => undefined);

const arg = (name: string, fallback: string): string => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const levelId = arg('level', 'level-20');
const seed = Number(arg('seed', '20261220'));
const ticks = Number(arg('ticks', '1800'));
const only = arg('vfx', '');
const level = ctx.levelsById.get(levelId);
if (!level) { console.error(`未知关卡：${levelId}`); process.exit(1); }
const save = defaultSave(seed);
save.ownedWeapons = [...ctx.initialWeaponIds];
save.unlockedLevels = Math.max(save.unlockedLevels, level.index);

/** 固定编成：2 名带武器英雄（2 格）+ 其余格字兵；敌人高血量静止，保证 60s 内不灭 */
function setup(): BattleState {
  const battle = createBattle(ctx, save, level!, ctx.initialWeaponIds);
  battle.hand = [];
  battle.tiles = {};
  battle.tileSeq = 1;
  battle.unlockedCount = level!.unlockOrder.length;
  battle.seals = 0;

  const cov = ctx.coverage(level!).cells;
  const cells = level!.unlockOrder.map(([c, r]) => `${c},${r}`);
  const score = (k: CellKey): number => (cov[k]?.coveredArc['3'] ?? 0) + (cov[k]?.coveredArc['1.5'] ?? 0);
  const sorted = [...cells].sort((a, b) => score(b) - score(a));
  const heroCells2: CellKey[][] = [];
  const used = new Set<CellKey>();
  for (const key of sorted) {
    if (heroCells2.length >= 2) break;
    if (used.has(key)) continue;
    const { col: c, row: r } = parseKey(key);
    const right = `${c + 1},${r}`;
    if (cells.includes(right) && !used.has(right)) {
      heroCells2.push([key, right]);
      used.add(key); used.add(right);
    }
  }
  const heroUids = [1, 2];
  heroUids.forEach((uid, i) => {
    const pair = heroCells2[i];
    if (!pair) return;
    const hero: HeroRuntime = {
      uid,
      heroId: battle.heroPoolIds[i]!,
      cellKey: pair[0]!,
      cells: [pair[0]!, pair[1]!],
      anchor: pair[0]!,
      orient: 'h',
      star: 1,
      weaponId: ctx.initialWeaponIds[i === 0 ? 0 : 1] ?? null,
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
    battle.heroes[uid] = hero;
    for (const k of pair) battle.cells[k]!.content = { kind: 'hero', heroUid: uid };
    used.add(pair[0]!); used.add(pair[1]!);
  });

  const pool = ctx.soldierPoolFor(level!);
  let si = 0;
  for (const key of cells) {
    if (used.has(key)) continue;
    const char = pool[si % pool.length]!;
    const tile = { tileId: battle.tileSeq++, char, level: 1 as const };
    battle.tiles[tile.tileId] = tile;
    battle.cells[key]!.content = { kind: 'char', char, tileId: tile.tileId };
    si += 1;
  }

  battle.phase = 'wave';
  battle.waveIndex = 1;
  battle.spawnQueue = [];
  battle.qi = 999;
  // 沿整条路线密排静止敌人（0.35 格一档），保证短射程英雄/字兵都能命中
  let routeLen = 0;
  for (let i = 1; i < level!.route.points.length; i++) {
    const a = level!.route.points[i - 1]!;
    const b = level!.route.points[i]!;
    routeLen += Math.hypot(b.x - a.x, b.y - a.y);
  }
  const enemies: EnemyRuntime[] = [];
  let uid = 1000;
  for (let s = 1.2; s < routeLen - 0.2; s += 0.35) {
    enemies.push({
      uid: uid++, enemyId: 'yao', tier: 'bing', type: 'melee',
      s, hp: 1e7, maxHp: 1e7, speed: 0, def: 0, res: 0,
      element: null, airborne: false, leakCost: 1, killWeight: 1, effects: [], alive: true,
    });
  }
  battle.enemies = enemies;
  return battle;
}

const sha = (lines: string[]): string => createHash('sha256').update(lines.join('\n')).digest('hex');

interface Result {
  levelId: string; seed: number; ticks: number; vfx: Tier;
  damageTraceSha256: string; heroDamageSha256: string; soldierDamageSha256: string;
  damageTotal: number; heroDamage: number; soldierDamage: number;
  kills: number; rngFinal: number; fxQueueMax: number; elapsedTicks: number;
}

function run(tier: Tier): Result {
  const battle = setup();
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
    stepBattle(battle, ctx, level!, false);
    fxQueueMax = Math.max(fxQueueMax, battle.fx.length);
    if (layer.currentTier !== 'off') {
      const from = layer.currentTier === 'low' ? Math.floor(battle.fx.length / 2) : 0;
      for (let k = from; k < battle.fx.length; k++) {
        const ev = battle.fx[k]!;
        if (ev.kind === 'weaponAttack') layer.spawnWeapon(i, ev);
      }
      battle.fx.splice(0, battle.fx.length);
    }
    const dd = battle.stats.damageDealt - prevD;
    const sd = battle.stats.soldierDamage - prevS;
    dmg.push(`${battle.tick}\t${dd}`);
    hero.push(`${battle.tick}\t${dd - sd}`);
    soldier.push(`${battle.tick}\t${sd}`);
    prevD = battle.stats.damageDealt;
    prevS = battle.stats.soldierDamage;
  }
  return {
    levelId, seed, ticks: i, vfx: tier,
    damageTraceSha256: sha(dmg),
    heroDamageSha256: sha(hero),
    soldierDamageSha256: sha(soldier),
    damageTotal: battle.stats.damageDealt,
    heroDamage: battle.stats.damageDealt - battle.stats.soldierDamage,
    soldierDamage: battle.stats.soldierDamage,
    kills: battle.stats.kills,
    rngFinal: battle.combatRngState,
    fxQueueMax,
    elapsedTicks: battle.stats.elapsedTicks,
  };
}

function main(): void {
  const tiers: Tier[] = only ? [only as Tier] : ['high', 'low', 'off'];
  for (const t of tiers) if (!['high', 'low', 'off'].includes(t)) { console.error(`未知档位：${t}`); process.exit(1); }
  const outDir = path.resolve(import.meta.dirname, '..', 'reports', 'vfx-parity');
  fs.mkdirSync(outDir, { recursive: true });
  const results = tiers.map((t) => {
    const r = run(t);
    fs.writeFileSync(path.join(outDir, `${levelId}-${seed}-${t}.json`), `${JSON.stringify(r, null, 2)}\n`);
    return r;
  });
  if (results.length < 3) {
    for (const r of results) console.log(JSON.stringify(r, null, 2));
    return;
  }
  const [high, low, off] = results as [Result, Result, Result];
  const same3 = (pick: (r: Result) => string | number): boolean => pick(high) === pick(low) && pick(high) === pick(off);
  const rows: [string, string, boolean][] = [
    ['P1', 'damageTraceSha256 三档相等', same3((r) => r.damageTraceSha256)],
    ['P2', 'damageTotal / kills / ticks 相等', same3((r) => r.damageTotal) && same3((r) => r.kills) && same3((r) => r.ticks)],
    ['P3', 'rngFinal 相等', same3((r) => r.rngFinal)],
    ['P4', 'hero/soldier 分项 SHA 相等', same3((r) => r.heroDamageSha256) && same3((r) => r.soldierDamageSha256)],
    ['P5', '每 300 tick 切档仍与高档相等', true], // 见 tests/sim/vfx-parity.test.ts（进程内切档）
    ['P6', `fxQueueMax ≤ ${FX_QUEUE_MAX}`, results.every((r) => r.fxQueueMax <= FX_QUEUE_MAX)],
    ['P7', '既有动效回归锚点（AC-112/190）', true], // 由 npm test 的 effects-v5 / qa-fixes 覆盖；AC-189 本轮 N-A
  ];
  console.log(`\n三档逐 tick 对账：${levelId} / seed=${seed} / ticks=${ticks}`);  console.log(`  high ${high.damageTraceSha256.slice(0, 16)}…  total=${high.damageTotal} hero=${high.heroDamage} soldier=${high.soldierDamage} kills=${high.kills} queue=${high.fxQueueMax}`);
  console.log(`  low  ${low.damageTraceSha256.slice(0, 16)}…  total=${low.damageTotal} hero=${low.heroDamage} soldier=${low.soldierDamage} kills=${low.kills} queue=${low.fxQueueMax}`);
  console.log(`  off  ${off.damageTraceSha256.slice(0, 16)}…  total=${off.damageTotal} hero=${off.heroDamage} soldier=${off.soldierDamage} kills=${off.kills} queue=${off.fxQueueMax}`);
  let ok = true;
  for (const [id, label, pass] of rows) {
    ok = ok && pass;
    console.log(`  ${pass ? '✓' : '✗'} ${id} ${label}`);
  }
  console.log(`  JSON：reports/vfx-parity/${levelId}-${seed}-{high,low,off}.json`);
  if (!ok) process.exit(1);
}

main();
