import { describe, expect, it } from 'vitest';
import { createBattle } from '../../src/state/init';
import { createGameState, emptyUi, reduce } from '../../src/state/reducer';
import { performHeroAttack } from '../../src/sim/combat';
import { attackCellOf, pairOf } from '../../src/rules/heroCell';
import { coveredArcOf } from '../../src/rules/range';
import { emptyHandParams } from '../../src/rules/weapon';
import type { BattleState, CellKey, GameState, HeroRuntime } from '../../src/config/types';
import { level1, makeContext, makeSave } from '../helpers';

function setup() {
  const ctx = makeContext();
  const level = level1(ctx);
  const battle = createBattle(ctx, makeSave(ctx), level, ctx.initialWeaponIds);
  battle.hand = [];
  battle.tiles = {};
  const cells = level.unlockOrder.slice(0, level.initialUnlocked ?? 12).map(([c, r]) => `${c},${r}` as CellKey);
  for (const k of cells) battle.cells[k]!.content = { kind: 'empty' };
  const game: GameState = { ...createGameState(ctx, makeSave(ctx)), screen: 'battle', battle, ui: emptyUi() };
  return { ctx, level, b: battle, game, cells };
}

function putPair(b: BattleState, a: CellKey, c: CellKey, heroId: string): number {
  const uid = b.uidSeq++;
  const { anchor, orient } = pairOf(a, c);
  const h: HeroRuntime = {
    uid, heroId, cellKey: anchor, cells: [a, c], anchor, orient, star: 1, weaponId: null,
    energy: 0, cooldownTicks: 0, buffs: [], passiveStacks: 0, attackCount: 0, blockCooldownTicks: 0,
    regenTicks: 0, prevStar: 1, stopUntilTick: 0, bornStar: 1, starPoints: 0, lastSkillTick: -120,
  };
  b.heroes[uid] = h;
  b.cells[a]!.content = { kind: 'hero', heroUid: uid };
  b.cells[c]!.content = { kind: 'hero', heroUid: uid };
  return uid;
}

describe('v6 两格英雄：结算格与冷却', () => {
  it('只从择优格攻击（另一格无目标时也能打到择优格覆盖的敌人）', () => {
    const { ctx, level, b, cells } = setup();
    const heroId = b.heroPoolIds[0]!;
    const cfg = ctx.heroesById.get(heroId)!;
    const typeDef = ctx.typesById.get(cfg.type)!;
    const range = emptyHandParams(typeDef).range;
    const cov = ctx.coverage(level).cells;
    // 找一对：一格有覆盖、另一格覆盖显著更短
    let picked: { a: CellKey; c: CellKey; best: CellKey; iv: { s0: number; s1: number } } | null = null;
    for (let i = 0; i < cells.length && !picked; i++) {
      for (let j = i + 1; j < cells.length && !picked; j++) {
        const a = cells[i]!;
        const c = cells[j]!;
        const [ac, ar] = a.split(',').map(Number);
        const [cc, cr] = c.split(',').map(Number);
        if (Math.abs(ac! - cc!) + Math.abs(ar! - cr!) !== 1) continue;
        const arcA = coveredArcOf(cov[a], range);
        const arcC = coveredArcOf(cov[c], range);
        const best = arcA >= arcC ? a : c;
        const other = best === a ? c : a;
        const iv = cov[best]?.byRange[String(range)]?.[0];
        const otherArc = coveredArcOf(cov[other], range);
        if (iv && arcA > 0 && arcC > 0 && Math.abs(arcA - arcC) > 0.2 && otherArc >= 0) {
          picked = { a, c, best, iv };
        }
      }
    }
    if (!picked) return;
    const uid = putPair(b, picked.a, picked.c, heroId);
    const hero = b.heroes[uid]!;
    expect(attackCellOf(b, ctx, level, hero)).toBe(picked.best);
    const s = (picked.iv.s0 + picked.iv.s1) / 2;
    b.enemies = [{
      uid: 1, enemyId: 'yao', tier: 'bing', type: 'melee', s, hp: 500, maxHp: 500, speed: 0,
      def: 0, res: 0, element: null, airborne: false, leakCost: 1, killWeight: 1, effects: [], alive: true,
    }];
    const before = b.stats.damageDealt;
    const hit = performHeroAttack(b, hero, { ctx, level });
    expect(hit).toBe(true);
    expect(b.stats.damageDealt).toBeGreaterThan(before);
    expect(b.fx.some((f) => f.kind === 'radical' && f.fromCell === picked!.best)).toBe(true);
  });

  it('整对平移后不重置攻击间隔（AC：重算但冷却保留）', () => {
    const { ctx, level, b, cells, game } = setup();
    const uid = putPair(b, cells[0]!, cells[1]!, b.heroPoolIds[0]!);
    b.heroes[uid]!.cooldownTicks = 17;
    const d = reduce(game, { type: 'DRAG', src: { zone: 'cell', cellKey: cells[0]! }, dst: cells[6]! }, ctx);
    expect(d.battle!.heroes[uid]!.cooldownTicks).toBe(17);
  });
});
