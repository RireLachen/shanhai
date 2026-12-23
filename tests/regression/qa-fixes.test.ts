/** QA 缺陷回归（D-01 字级升级两条路径 / D-02 紧急祈字 / D-03 山海共享字 / D-04 BOSS 漏过不判通关） */
import { describe, expect, it } from 'vitest';
import { createBattle } from '../../src/state/init';
import { createGameState, emptyUi, reduce } from '../../src/state/reducer';
import { stepBattle } from '../../src/sim/step';
import { sampleHeroes } from '../../src/rules/sampling';
import { recomputeCandidates } from '../../src/state/candidates';
import type { Action, BattleState, CellKey, CharTile, GameState, LevelConfig } from '../../src/config/types';
import type { GameContext } from '../../src/config/index';
import { level1, makeContext, makeSave } from '../helpers';

function startBattle(): { ctx: GameContext; level: LevelConfig; battle: BattleState; game: GameState } {
  const ctx = makeContext();
  const level = level1(ctx);
  const save = makeSave(ctx);
  const battle = createBattle(ctx, save, level, ctx.initialWeaponIds);
  battle.hand = [];
  battle.tiles = {};
  battle.tileSeq = 1;
  const game: GameState = { ...createGameState(ctx, save), screen: 'battle', battle, ui: emptyUi() };
  return { ctx, level, battle, game };
}

function pushTile(battle: BattleState, level: 1 | 2 | 3 | 4 | 5, char = '渡'): CharTile {
  const tile: CharTile = { tileId: battle.tileSeq++, char, level };
  battle.tiles[tile.tileId] = tile;
  battle.hand.push(tile);
  return tile;
}

function unlockedCell(level: LevelConfig): string {
  return level.unlockOrder.slice(0, level.initialUnlocked).map(([c, r]) => `${c},${r}`)[0]!;
}

describe('D-01 字级升级：v5 逐次投喂（旧 upgradeCost/MERGE_TILES 语义已移除）', () => {
  it('L1 投 1 张 L1 立即 L2；再投 1 张 = L3 进度 1/4', () => {
    const { ctx, game } = startBattle();
    const a = pushTile(game.battle!, 1);
    const b = pushTile(game.battle!, 1);
    const next = reduce(game, { type: 'FEED_TILE', targetTileId: a.tileId, sourceTileId: b.tileId }, ctx);
    expect(next.battle!.tiles[a.tileId]!.level).toBe(2);
    expect(next.battle!.tiles[a.tileId]!.feedPoints).toBe(0);
    expect(next.battle!.tiles[b.tileId]).toBeUndefined();
    expect(next.battle!.stats.feeds).toBe(1);
  });

  it('D-03：L2 余 3 点 + 1 张 L2 → 升 L3 且余 1 点（进度不丢）', () => {
    const { ctx, game } = startBattle();
    const a = pushTile(game.battle!, 2);
    a.feedPoints = 3;
    const b = pushTile(game.battle!, 2);
    const next = reduce(game, { type: 'FEED_TILE', targetTileId: a.tileId, sourceTileId: b.tileId }, ctx);
    const t = next.battle!.tiles[a.tileId]!;
    expect(t.level).toBe(3);
    // 2(本体) + 3(已投) + 2(材料) = 7 点，L3 阈值 6 → 余 1 点
    expect(t.feedPoints).toBe(1);
    expect(next.battle!.tiles[b.tileId]).toBeUndefined();
  });

  it('异字投喂被拒，双方都不消耗', () => {
    const { ctx, game } = startBattle();
    const a = pushTile(game.battle!, 1, '渡');
    const b = pushTile(game.battle!, 1, '村');
    const next = reduce(game, { type: 'FEED_TILE', targetTileId: a.tileId, sourceTileId: b.tileId }, ctx);
    expect(next.battle!.lastReject?.code).toBe('TILE_LEVEL_MISMATCH');
    expect(next.battle!.tiles[a.tileId]!.level).toBe(1);
    expect(next.battle!.tiles[b.tileId]!.level).toBe(1);
  });

  it('阵台落子（PLACE_TILE）同字 = 投喂：点数制不再要求同级', () => {
    const { ctx, level, game } = startBattle();
    const key = unlockedCell(level);
    const resident = pushTile(game.battle!, 1);
    game.battle!.hand = game.battle!.hand.filter((t) => t.tileId !== resident.tileId);
    game.battle!.cells[key]!.content = { kind: 'char', char: resident.char, tileId: resident.tileId };
    // 已有 1 点进度 + 一张 L2（2 点）→ 总 4 点，仍是 L2，进度 2/4
    resident.feedPoints = 1;
    const mat = pushTile(game.battle!, 2);
    const next = reduce(game, { type: 'PLACE_TILE', tileId: mat.tileId, targetCell: key }, ctx);
    const t = next.battle!.tiles[resident.tileId]!;
    expect(t.level).toBe(2);
    expect(t.feedPoints).toBe(2);
    expect(next.battle!.hand).toHaveLength(0);
    expect(next.battle!.stats.feeds).toBe(1);
  });

  it('两条路径等价：字匣投喂与阵台落子得到完全相同的等级与进度', () => {
    const a = startBattle();
    const t1 = pushTile(a.game.battle!, 1);
    const t2 = pushTile(a.game.battle!, 1);
    t1.feedPoints = 2;
    const viaHand = reduce(a.game, { type: 'FEED_TILE', targetTileId: t1.tileId, sourceTileId: t2.tileId }, a.ctx).battle!;

    const b = startBattle();
    const key = unlockedCell(b.level);
    const resident = pushTile(b.game.battle!, 1);
    resident.feedPoints = 2;
    b.game.battle!.hand = b.game.battle!.hand.filter((t) => t.tileId !== resident.tileId);
    b.game.battle!.cells[key]!.content = { kind: 'char', char: resident.char, tileId: resident.tileId };
    const drop = pushTile(b.game.battle!, 1);
    const viaBoard = reduce(b.game, { type: 'PLACE_TILE', tileId: drop.tileId, targetCell: key }, b.ctx).battle!;

    const ha = viaHand.tiles[t1.tileId]!;
    const hb = viaBoard.tiles[resident.tileId]!;
    expect(hb.level).toBe(ha.level);
    expect(hb.feedPoints).toBe(ha.feedPoints);
    expect(viaHand.stats.feeds).toBe(viaBoard.stats.feeds);
    expect(viaHand.hand).toHaveLength(1);
    expect(viaBoard.hand).toHaveLength(0);
  });
});

describe('D-02 紧急祈字一次 +6 张', () => {
  it('墨 −60、字匣 +6、次数 +1', () => {
    const { ctx, game } = startBattle();
    game.battle!.gold = 200;
    const next = reduce(game, { type: 'EMERGENCY_DRAW' }, ctx);
    expect(next.battle!.gold).toBe(140);
    expect(next.battle!.hand).toHaveLength(6);
    expect(next.battle!.emergencyDrawUsed).toBe(1);
  });

  it('第 3 次被拒绝且不再扣墨', () => {
    const { ctx, game } = startBattle();
    game.battle!.gold = 500;
    let g = reduce(game, { type: 'EMERGENCY_DRAW' }, ctx);
    g.battle!.hand = [];
    g = reduce(g, { type: 'EMERGENCY_DRAW' }, ctx);
    g.battle!.hand = [];
    const before = g.battle!.gold;
    const blocked = reduce(g, { type: 'EMERGENCY_DRAW' }, ctx);
    expect(blocked.battle!.lastReject?.code).toBe('EMERGENCY_CAP');
    expect(blocked.battle!.gold).toBe(before);
  });
});

describe('D-03 关 5–8（山海）抽样至少 1 组共享字', () => {
  it('200 seed × 关 5–8：无共享字 0 次', () => {
    const ctx = makeContext();
    for (const idx of [5, 6, 7, 8]) {
      const level = ctx.levels.find((l) => l.index === idx)!;
      for (let seed = 1; seed <= 200; seed++) {
        const picked = sampleHeroes(level, ctx.heroes, seed);
        const shared = picked.some((a, i) => picked.some((b, j) => i !== j && a.chars.some((c) => b.chars.includes(c))));
        expect(shared, `关 ${idx} seed ${seed} 无共享字`).toBe(true);
      }
    }
  });
});

describe('D-14 / AC-88 窄窗连字入口：候选与「成」共用同一动作', () => {
  /** 在已解锁格中找一条长度为 n 的相邻折线 */
  function pathOf(level: LevelConfig, n: number): string[] {
    const unlocked = level.unlockOrder.slice(0, level.initialUnlocked).map(([c, r]) => `${c},${r}`);
    const set = new Set(unlocked);
    const start = unlocked[0]!;
    const out: string[] = [start];
    const seen = new Set(out);
    let cur = start;
    while (out.length < n) {
      const [c, r] = cur.split(',').map(Number);
      const next = [`${c! + 1},${r}`, `${c!},${r! + 1}`, `${c! - 1},${r}`, `${c!},${r! - 1}`].find((k) => set.has(k) && !seen.has(k));
      if (!next) break;
      out.push(next);
      seen.add(next);
      cur = next;
    }
    return out;
  }

  it('两字配方相邻 → 候选出现 → 点「成」生成英雄（不依赖侧栏）', () => {
    const ctx = makeContext();
    const level = level1(ctx);
    const battle = createBattle(ctx, makeSave(ctx), level, ctx.initialWeaponIds);
    const pool = battle.heroPoolIds.map((id) => ctx.heroesById.get(id)!);
    const cfg = pool.find((x) => x.chars.length === 2) ?? pool[0]!;
    const cells = pathOf(level, cfg.chars.length);
    expect(cells.length).toBe(cfg.chars.length);

    battle.hand = [];
    battle.tiles = {};
    battle.tileSeq = 1;
    cells.forEach((key, i) => {
      const tile: CharTile = { tileId: battle.tileSeq++, char: cfg.chars[i]!, level: 1 };
      battle.tiles[tile.tileId] = tile;
      battle.cells[key]!.content = { kind: 'char', char: tile.char, tileId: tile.tileId };
    });
    battle.candidatesDirty = true;
    recomputeCandidates(battle, ctx, level);

    const cand = battle.candidates.find((c) => c.heroId === cfg.id);
    expect(cand, '相邻配方应产生候选').toBeTruthy();
    expect(cand!.previewStar).toBe(1);

    const game: GameState = { ...createGameState(ctx, makeSave(ctx)), screen: 'battle', battle, ui: emptyUi() };
    const next = reduce(game, { type: 'CHOOSE_CANDIDATE', heroId: cand!.heroId }, ctx);
    const heroes = Object.values(next.battle!.heroes);
    expect(heroes).toHaveLength(1);
    expect(heroes[0]!.heroId).toBe(cfg.id);
    expect(heroes[0]!.star).toBe(1);
    expect(Object.values(next.battle!.cells).some((c) => c.content.kind === 'hero')).toBe(true);
    expect(next.battle!.hand).toHaveLength(0);
  });
});

describe('D-04 关底 BOSS 漏过山门不判通关', () => {
  function lastWaveBattle(): { ctx: GameContext; level: LevelConfig; battle: BattleState } {
    const ctx = makeContext();
    const level = level1(ctx);
    const battle = createBattle(ctx, makeSave(ctx), level, ctx.initialWeaponIds);
    battle.phase = 'wave';
    battle.waveIndex = level.waveCount;
    battle.spawnQueue = [];
    battle.heroes = {};
    return { ctx, level, battle };
  }

  it('BOSS 漏过：气运 −10 且 phase = defeat', () => {
    const { ctx, level, battle } = lastWaveBattle();
    battle.enemies = [{
      uid: 900, enemyId: level.bossId, tier: 'boss', type: 'melee', s: level.route.length - 0.01,
      hp: 40000, maxHp: 40000, speed: 40, def: 0, res: 0, element: null, airborne: false,
      leakCost: 10, killWeight: 10, effects: [], alive: true,
    }];
    stepBattle(battle, ctx, level, false);
    expect(battle.qi).toBe(20);
    expect(battle.bossLeaked).toBe(true);
    expect(battle.phase).toBe('defeat');
  });

  it('BOSS 被击杀：phase = victory 且气运不减', () => {
    const ctx = makeContext();
    const level = level1(ctx);
    const battle = createBattle(ctx, makeSave(ctx), level, ctx.initialWeaponIds);
    battle.phase = 'wave';
    battle.waveIndex = level.waveCount;
    battle.spawnQueue = [];
    // 找离入口最近的已解锁格放一名带武器英雄
    const cov = ctx.coverage(level).cells;
    const key = level.unlockOrder.slice(0, level.initialUnlocked)
      .map(([c, r]) => `${c},${r}`)
      .sort((a, b) => (cov[a]?.byRange['0.75']?.[0]?.s0 ?? 1e9) - (cov[b]?.byRange['0.75']?.[0]?.s0 ?? 1e9))[0]!;
    battle.cells[key]!.content = { kind: 'hero', heroUid: 1 };
    battle.heroes[1] = {
      uid: 1, heroId: battle.heroPoolIds[0]!, cellKey: key, star: 1, weaponId: ctx.initialWeaponIds[0]!,
      energy: 0, cooldownTicks: 0, buffs: [], passiveStacks: 0, attackCount: 0,
      blockCooldownTicks: 0, regenTicks: 0, prevStar: 1, stopUntilTick: 0,
    };
    const s0 = cov[key]?.byRange['0.75']?.[0]?.s0 ?? 0.5;
    battle.enemies = [{
      uid: 901, enemyId: level.bossId, tier: 'boss', type: 'melee', s: s0 + 0.02,
      hp: 1, maxHp: 40000, speed: 0, def: 0, res: 0, element: null, airborne: false,
      leakCost: 10, killWeight: 10, effects: [], alive: true,
    }];
    for (let i = 0; i < 30; i++) {
      if ((battle.phase as string) === 'victory') break;
      stepBattle(battle, ctx, level, false);
    }
    expect(battle.phase).toBe('victory');
    expect(battle.qi).toBe(30);
  });
});

/* v5 历史缺陷 K-03：投喂三入口必须共用 feedProgress，禁止各写一套货币换算 */
describe('K-03 投喂三入口：字↔字 / 字→英雄 / 一键投入', () => {
  function openCells(level: LevelConfig): string[] {
    return level.unlockOrder.slice(0, level.initialUnlocked).map(([c, r]) => `${c},${r}`);
  }
  function putChar(b: BattleState, cell: string, char: string, level: 1 | 2 | 3 | 4 | 5 = 1): CharTile {
    const t: CharTile = { tileId: b.tileSeq++, char, level, feedPoints: 0 };
    b.tiles[t.tileId] = t;
    b.cells[cell]!.content = { kind: 'char', char, tileId: t.tileId };
    return t;
  }
  function putHandTile(b: BattleState, char: string, level: 1 | 2 | 3 | 4 | 5 = 1): CharTile {
    const t: CharTile = { tileId: b.tileSeq++, char, level, feedPoints: 0 };
    b.tiles[t.tileId] = t;
    b.hand.push(t);
    return t;
  }
  function cellOfTile(b: BattleState, tileId: number): string {
    return Object.keys(b.cells).find((k) => {
      const c = b.cells[k]!.content;
      return c.kind === 'char' && c.tileId === tileId;
    })!;
  }
  function putHero(b: BattleState, cell: string, heroId: string): number {
    const uid = b.uidSeq++;
    b.heroes[uid] = {
      uid, heroId, cellKey: cell, star: 1, weaponId: null, energy: 0, cooldownTicks: 0,
      buffs: [], passiveStacks: 0, attackCount: 0, blockCooldownTicks: 0, regenTicks: 0,
      prevStar: 1, stopUntilTick: 0, bornStar: 1, starPoints: 0,
    };
    b.cells[cell]!.content = { kind: 'hero', heroUid: uid };
    return uid;
  }

  it('字↔字：阵台拖 / 字匣拖 / 一键投入 得到同一张 L3', () => {
    const run = (mode: 'cell' | 'hand' | 'bulk'): { level: number; feedPoints: number; hand: number } => {
      const { ctx, level, game } = startBattle();
      const b = game.battle!;
      b.heroPoolIds = []; // 关掉成字判定，避免 5 张同字相邻被自动合成
      const cells = openCells(level);
      const target = putChar(b, cells[0]!, '渡');
      let g = game;
      if (mode === 'bulk') {
        for (let i = 0; i < 5; i++) putHandTile(b, '渡');
        g = reduce(g, { type: 'FEED_ALL', target: { kind: 'tile', tileId: target.tileId } }, ctx);
      } else {
        const mats: CharTile[] = [];
        for (let i = 0; i < 5; i++) {
          mats.push(mode === 'hand' ? putHandTile(b, '渡') : putChar(b, cells[i + 1]!, '渡'));
        }
        for (const m of mats) {
          const act: Action = mode === 'hand'
            ? { type: 'DRAG', src: { zone: 'hand', tileId: m.tileId }, dst: cells[0]! as CellKey }
            : { type: 'DRAG', src: { zone: 'cell', cellKey: cellOfTile(g.battle!, m.tileId) as CellKey }, dst: cells[0]! as CellKey };
          g = reduce(g, act, ctx);
        }
      }
      const t = g.battle!.tiles[target.tileId]!;
      return { level: t.level, feedPoints: t.feedPoints ?? 0, hand: g.battle!.hand.length };
    };
    const viaCell = run('cell');
    const viaHand = run('hand');
    const viaBulk = run('bulk');
    // L1 自身 1 点 + 5 张 L1 = 6 点，恰好 L3
    expect(viaCell).toEqual({ level: 3, feedPoints: 0, hand: 0 });
    expect(viaHand).toEqual(viaCell);
    expect(viaBulk).toEqual(viaCell);
  });

  it('字→英雄：拖入 / 一键投入等价；累计 120 点升满 5★', () => {
    const run = (mode: 'hand' | 'cell' | 'bulk'): { star: number; starPoints: number } => {
      const { ctx, level, game } = startBattle();
      const b = game.battle!;
      const cells = openCells(level);
      const heroId = b.heroPoolIds[0]!;
      const char = ctx.heroesById.get(heroId)!.chars[0]!;
      const uid = putHero(b, cells[0]!, heroId);
      let g = game;
      if (mode === 'bulk') {
        for (let i = 0; i < 120; i++) putHandTile(b, char);
        g = reduce(g, { type: 'FEED_ALL', target: { kind: 'hero', uid } }, ctx);
      } else if (mode === 'hand') {
        const mat = putHandTile(b, char, 5);
        g = reduce(g, { type: 'DRAG', src: { zone: 'hand', tileId: mat.tileId }, dst: cells[0]! as CellKey }, ctx);
      } else {
        const mat = putChar(b, cells[1]!, char, 5);
        g = reduce(g, { type: 'DRAG', src: { zone: 'cell', cellKey: cellOfTile(g.battle!, mat.tileId) as CellKey }, dst: cells[0]! as CellKey }, ctx);
      }
      const hero = g.battle!.heroes[uid]!;
      return { star: hero.star, starPoints: hero.starPoints ?? 0 };
    };
    const bulk = run('bulk');
    expect(bulk).toEqual({ star: 5, starPoints: 120 });
    expect(run('hand')).toEqual(bulk);
    expect(run('cell')).toEqual(bulk);

    // 逐步累计：12 张 L1 恰好 2★
    const { ctx, level, game } = startBattle();
    const b = game.battle!;
    const cells = openCells(level);
    const heroId = b.heroPoolIds[0]!;
    const char = ctx.heroesById.get(heroId)!.chars[0]!;
    const uid = putHero(b, cells[0]!, heroId);
    let g = game;
    for (let i = 0; i < 12; i++) {
      const mat = putHandTile(g.battle!, char);
      g = reduce(g, { type: 'DRAG', src: { zone: 'hand', tileId: mat.tileId }, dst: cells[0]! as CellKey }, ctx);
    }
    expect(g.battle!.heroes[uid]!.star).toBe(2);
    expect(g.battle!.heroes[uid]!.starPoints).toBe(12);
  });
});
