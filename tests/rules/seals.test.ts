/** v4 增量二：三层格子恒等式、镇字掉落、解锁相邻性/封顶、字池零交集 */
import { describe, expect, it } from 'vitest';
import { createBattle } from '../../src/state/init';
import { createGameState, emptyUi, reduce } from '../../src/state/reducer';
import { drawBatch } from '../../src/rules/draw';
import {
  canUnlockCell,
  openCellCount,
  rollSealDrop,
  sealCandidateCells,
  sealGoalWave,
  sixthSealWave,
} from '../../src/rules/seals';
import type { BattleState, GameState, LevelConfig } from '../../src/config/types';
import type { GameContext } from '../../src/config/index';
import { level1, makeContext, makeSave } from '../helpers';

function setup(): { ctx: GameContext; level: LevelConfig; battle: BattleState; game: GameState } {
  const ctx = makeContext();
  const level = level1(ctx);
  const battle = createBattle(ctx, makeSave(ctx), level, ctx.initialWeaponIds);
  const game: GameState = { ...createGameState(ctx, makeSave(ctx)), screen: 'battle', battle, ui: emptyUi() };
  return { ctx, level, battle, game };
}

describe('v6 格子：三层模型恒等式', () => {
  it('20 关均满足 I + ΣM + S = C，且 I = max(12, 2H+7, floor(0.35C))、S = 6', () => {
    const ctx = makeContext();
    const hMin = [2, 3, 4, 5, 6];
    for (const level of ctx.levels) {
      const h = hMin[Math.min(4, Math.max(0, level.chapter - 1))]!;
      const i = Math.max(12, 2 * h + 7, Math.floor(0.35 * level.capacity));
      const m = level.expansions.reduce((s, e) => s + e.add, 0);
      expect(level.initialUnlocked).toBe(i);
      expect(i + m + 6).toBe(level.capacity);
      expect(level.capacity).toBeLessThanOrEqual(56);
      const battle = createBattle(ctx, makeSave(ctx), level, ctx.initialWeaponIds);
      expect(openCellCount(level, battle)).toBe(i);
    }
  });

  it('关 1 = 12/10/6，关 10 = 15/23/6，关 20 = 19/31/6', () => {
    const ctx = makeContext();
    const row = (idx: number): string => {
      const l = ctx.levels.find((x) => x.index === idx)!;
      return `${l.initialUnlocked}/${l.expansions.reduce((s, e) => s + e.add, 0)}/6`;
    };
    expect(row(1)).toBe('12/10/6');
    expect(row(10)).toBe('15/23/6');
    expect(row(20)).toBe('19/31/6');
  });
});

describe('v4 镇字：掉落与保底', () => {
  it('兵 3% / 将 25% / BOSS 100%，满 6 后停止掉落', () => {
    const ctx = makeContext();
    const cfg = ctx.seals;
    const base = { killWeight: 1, seals: 0, sealsEarned: 0, sealPity: 0, cfg, pityWeight: 6 };
    expect(rollSealDrop({ ...base, tier: 'bing', rngValue: 0.5 }).drop).toBe(false);
    expect(rollSealDrop({ ...base, tier: 'bing', rngValue: 0.01 }).drop).toBe(true);
    expect(rollSealDrop({ ...base, tier: 'general', rngValue: 0.2 }).drop).toBe(true);
    expect(rollSealDrop({ ...base, tier: 'general', rngValue: 0.5 }).drop).toBe(false);
    expect(rollSealDrop({ ...base, tier: 'boss', rngValue: 0.999 }).drop).toBe(true);
    expect(rollSealDrop({ ...base, tier: 'boss', rngValue: 0, sealsEarned: 6 }).drop).toBe(false);
  });

  it('击杀权重每满 6 必掉 1 个，命中后清零', () => {
    const ctx = makeContext();
    const cfg = ctx.seals;
    let pity = 0;
    let seals = 0;
    let earned = 0;
    for (let i = 0; i < 5; i++) {
      const r = rollSealDrop({ tier: 'bing', killWeight: 1, seals, sealsEarned: earned, sealPity: pity, rngValue: 0.99, cfg, pityWeight: 6 });
      pity = r.sealPity;
      seals = r.seals;
      earned = r.sealsEarned;
      expect(r.drop).toBe(false);
    }
    const sixth = rollSealDrop({ tier: 'bing', killWeight: 1, seals, sealsEarned: earned, sealPity: pity, rngValue: 0.99, cfg, pityWeight: 6 });
    expect(sixth.drop).toBe(true);
    expect(sixth.sealPity).toBe(0);
  });

  it('镇字不是字牌：不入字匣、不可熔、不可当字兵', () => {
    const { ctx, level, battle, game } = setup();
    const sealChar = ctx.seals.chars[0]!;
    expect(Object.values(battle.tiles).some((t) => t.char === sealChar)).toBe(false);
    expect(ctx.soldierPoolFor(level).includes(sealChar)).toBe(false);
    const next = reduce(game, { type: 'MELT_TILE', tileId: 999999 }, ctx);
    expect(next.battle!.lastReject?.code).toBe('TILE_NOT_FOUND');
    expect(next.battle!.gold).toBe(battle.gold);
  });

  it('掉落只进镇字栏，不进字匣', () => {
    const { ctx, level, battle } = setup();
    battle.sealPity = 5;
    const handBefore = battle.hand.length;
    // 直接按保底判定（第 6 点权重必掉）
    const r = rollSealDrop({ tier: 'bing', killWeight: 1, seals: battle.seals, sealsEarned: battle.sealsEarned, sealPity: battle.sealPity, rngValue: 0.99, cfg: ctx.seals, pityWeight: level.sealPityWeight });
    expect(r.drop).toBe(true);
    battle.seals = r.seals;
    battle.sealsEarned = r.sealsEarned;
    expect(battle.hand.length).toBe(handBefore);
    expect(battle.seals).toBe(1);
  });
});

describe('v4 镇字：解锁相邻性与封顶', () => {
  it('非邻接格被拒且不消耗镇字；邻接候选可开放', () => {
    const { ctx, level, battle, game } = setup();
    battle.seals = 1;
    const candidates = sealCandidateCells(level, battle);
    const all = level.unlockOrder.slice(level.initialUnlocked).map(([c, r]) => `${c},${r}`);
    const far = all.find((k) => !candidates.includes(k))!;
    expect(canUnlockCell(level, battle, far, 6).ok).toBe(false);
    const denied = reduce(game, { type: 'UNLOCK_CELL', cellKey: far }, ctx);
    expect(denied.battle!.lastReject?.code).toBe('SEAL_NOT_ADJACENT');
    expect(denied.battle!.seals).toBe(1);

    const near = candidates[0]!;
    const ok = reduce(game, { type: 'UNLOCK_CELL', cellKey: near }, ctx);
    expect(ok.battle!.seals).toBe(0);
    expect(ok.battle!.sealUnlocked).toContain(near);
    expect(openCellCount(level, ok.battle!)).toBe(level.initialUnlocked + 1);
  });

  it('每关最多 6 格，第 7 个被拒；已开放格数不会超过 C', () => {
    const { ctx, level, battle, game } = setup();
    battle.seals = 6;
    let g = game;
    for (let i = 0; i < 6; i++) {
      const cand = sealCandidateCells(level, g.battle!);
      expect(cand.length).toBeGreaterThan(0);
      g = reduce(g, { type: 'UNLOCK_CELL', cellKey: cand[0]! }, ctx);
      expect(g.battle!.lastReject).toBeNull();
    }
    expect(g.battle!.sealUnlocked).toHaveLength(6);
    const extra = sealCandidateCells(level, g.battle!);
    expect(extra.length).toBeGreaterThan(0);
    g.battle!.seals = 1;
    const denied = reduce(g, { type: 'UNLOCK_CELL', cellKey: extra[0]! }, ctx);
    expect(denied.battle!.lastReject?.code).toBe('SEAL_MAX');
    expect(openCellCount(level, denied.battle!)).toBeLessThanOrEqual(level.capacity);
  });
});

describe('v4 字池与镇字节奏', () => {
  it('每关普通字池 = 所属场景 12 字，与英雄配方字零交集', () => {
    const ctx = makeContext();
    const heroChars = new Set(ctx.heroes.flatMap((h) => h.chars));
    const sealChars = new Set(ctx.seals.chars);
    for (const level of ctx.levels) {
      const pool = ctx.soldierPoolFor(level);
      expect(pool).toHaveLength(12);
      expect(new Set(pool).size).toBe(12);
      for (const ch of pool) {
        expect(heroChars.has(ch)).toBe(false);
        expect(sealChars.has(ch)).toBe(false);
      }
      // 同场景两变体共用一套
      const scene = ctx.scenesById.get(level.sceneId)!;
      expect(pool).toEqual(scene.soldierChars);
    }
  });

  it('祈字只从本关场景字池抽取普通字', () => {
    const ctx = makeContext();
    const level = level1(ctx);
    const pool = ctx.soldierPoolFor(level);
    for (let i = 0; i < 50; i++) {
      const res = drawBatch((0x9e3779b9 ^ (i * 2654435761)) >>> 0, [], pool, {
        drawsUsed: i,
        noProgressDraws: 0,
        boardChars: new Set(),
        recipes: [],
      });
      for (const ch of res.batch) expect(pool).toContain(ch);
    }
  });

  it('第 6 个镇字波次满足 AC-168 目标', () => {
    const ctx = makeContext();
    const weight = new Map(ctx.enemies.map((e) => [e.id, e.killWeight]));
    for (const level of ctx.levels) {
      const w6 = sixthSealWave(level, level.sealPityWeight, (id) => weight.get(id) ?? 1);
      expect(w6).not.toBeNull();
      expect(w6!).toBeLessThanOrEqual(sealGoalWave(level));
    }
    const l1 = level1(ctx);
    expect(sixthSealWave(l1, 6, (id) => weight.get(id) ?? 1)).toBeLessThanOrEqual(7);
  });
});
