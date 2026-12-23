/** v4 增量一：字兵参数、单字攻击、英雄字零伤害、同屏上限、就地合并口径 */
import { describe, expect, it } from 'vitest';
import { createBattle } from '../../src/state/init';
import { createGameState, emptyUi, reduce } from '../../src/state/reducer';
import { stepBattle } from '../../src/sim/step';
import { boardOccupancy, isSoldierChar, meltSoldierOnBoard, soldierAtk } from '../../src/rules/soldier';
import { computeSoldierDamage } from '../../src/rules/damage';
import { TEXT } from '../../src/config/constants';
import type { BattleState, CharTile, GameState, LevelConfig } from '../../src/config/types';
import type { GameContext } from '../../src/config/index';
import { enemy, level1, makeContext, makeSave } from '../helpers';

function setup(): { ctx: GameContext; level: LevelConfig; battle: BattleState; game: GameState } {
  const ctx = makeContext();
  const level = level1(ctx);
  const battle = createBattle(ctx, makeSave(ctx), level, ctx.initialWeaponIds);
  battle.hand = [];
  battle.tiles = {};
  battle.tileSeq = 1;
  battle.seals = 0;
  const game: GameState = { ...createGameState(ctx, makeSave(ctx)), screen: 'battle', battle, ui: emptyUi() };
  return { ctx, level, battle, game };
}

function openCells(level: LevelConfig): string[] {
  return level.unlockOrder.slice(0, level.initialUnlocked).map(([c, r]) => `${c},${r}`);
}

function putChar(battle: BattleState, key: string, char: string): CharTile {
  const tile: CharTile = { tileId: battle.tileSeq++, char, level: 1 };
  battle.tiles[tile.tileId] = tile;
  battle.cells[key]!.content = { kind: 'char', char, tileId: tile.tileId };
  return tile;
}

describe('v4 字兵：参数与伤害入口', () => {
  it('兵级 ATK = 12 / 18 / 27 / 40 / 60', () => {
    const ctx = makeContext();
    expect([1, 2, 3, 4, 5].map((lv) => soldierAtk(ctx.soldiers, lv))).toEqual([12, 18, 27, 40, 60]);
  });

  it('伤害 = ATK × 类型克制 × (1 − DEF/(DEF+200))，无暴击/五行', () => {
    const ctx = makeContext();
    // 近战 → 术法 1.25；DEF 0 → 全额
    const vsCaster = computeSoldierDamage(12, { def: 0, type: 'caster' }, ctx.raw.types.counter);
    expect(vsCaster.amount).toBe(15);
    expect(vsCaster.crit).toBe(false);
    expect(vsCaster.elemMul).toBe(1);
    // 近战 → 守护 0.8；DEF 200 → 减免 50%
    const vsGuard = computeSoldierDamage(12, { def: 200, type: 'guard' }, ctx.raw.types.counter);
    expect(vsGuard.amount).toBe(Math.floor(12 * 0.8 * 0.5));
  });

  it('v7 去上限：字兵数只受已开放空格约束，不再有 4/5/6 分层', () => {
    const { ctx, level, battle } = setup();
    const pool = ctx.soldierPoolFor(level);
    const keys = openCells(level);
    let placed = 0;
    for (const key of keys) {
      putChar(battle, key, pool[placed % pool.length]!);
      placed += 1;
    }
    const occ = boardOccupancy(battle, ctx, level);
    expect(occ.soldiers).toBe(placed);
    expect(placed).toBeGreaterThan(6); // 旧口径最多 4~6，这里必须超过
    expect(occ.free).toBe(0);
    expect(occ.tone).toBe('full');
    expect(occ.text).toBe(`字兵 ${placed} · 空余 0`);
  });
});

describe('v4 字兵：阵台行为', () => {
  it('普通字单字落台即可攻击，伤害计入 soldierDamage', () => {
    const { ctx, level, battle } = setup();
    const pool = ctx.soldierPoolFor(level);
    const key = openCells(level)[0]!;
    putChar(battle, key, pool[0]!);
    const cov = ctx.coverage(level).cells[key]!;
    const iv = cov.byRange['0.75']![0]!;
    const s = (iv.s0 + iv.s1) / 2;
    battle.phase = 'wave';
    battle.waveIndex = 1;
    battle.spawnQueue = [];
    battle.enemies = [enemy({ uid: 1, s, hp: 500, maxHp: 500, speed: 0 })];
    stepBattle(battle, ctx, level, false);
    expect(battle.stats.soldierDamage).toBeGreaterThan(0);
    expect(battle.enemies[0]!.hp).toBeLessThan(500);
  });

  it('英雄字单独摆放 0 伤害，且不进入攻击循环', () => {
    const { ctx, level, battle } = setup();
    const heroCfg = ctx.heroesById.get(battle.heroPoolIds[0]!)!;
    const key = openCells(level)[0]!;
    putChar(battle, key, heroCfg.chars[0]!);
    expect(isSoldierChar(ctx, level, heroCfg.chars[0]!)).toBe(false);
    const cov = ctx.coverage(level).cells[key]!;
    const iv = cov.byRange['0.75']![0]!;
    battle.phase = 'wave';
    battle.waveIndex = 1;
    battle.spawnQueue = [];
    battle.enemies = [enemy({ uid: 2, s: (iv.s0 + iv.s1) / 2, hp: 500, maxHp: 500, speed: 0 })];
    for (let i = 0; i < 120; i++) stepBattle(battle, ctx, level, false);
    expect(battle.stats.damageDealt).toBe(0);
    expect(battle.stats.soldierDamage).toBe(0);
    expect(battle.enemies[0]!.hp).toBe(500);
  });

  it('v7：字兵落格无 4/6 上限；只有满格（F=0）放异字才报 BOARD_FULL', () => {
    const { ctx, level, battle, game } = setup();
    const pool = ctx.soldierPoolFor(level);
    const keys = openCells(level);
    for (let i = 0; i < keys.length; i++) putChar(battle, keys[i]!, pool[0]!);
    const tile: CharTile = { tileId: battle.tileSeq++, char: pool[1]!, level: 1 };
    battle.tiles[tile.tileId] = tile;
    battle.hand.push(tile);
    // 满格：任意目标都非空，异字 → BOARD_FULL，字牌留在字匣
    const next = reduce(game, { type: 'PLACE_TILE', tileId: tile.tileId, targetCell: keys[0]! }, ctx);
    expect(next.battle!.lastReject?.code).toBe('BOARD_FULL');
    expect(next.battle!.lastReject?.message).toContain('阵台已满');
    expect(next.battle!.hand.some((t) => t.tileId === tile.tileId)).toBe(true);

    // 熔掉 1 兵后腾出空格：同一次落子立刻成功
    const firstContent = battle.cells[keys[0]!]!.content;
    const firstTileId = firstContent.kind === 'char' ? firstContent.tileId : -1;
    const g2 = reduce(game, { type: 'MELT_SOLDIER', tileId: firstTileId }, ctx);
    expect(g2.battle!.lastReject).toBeFalsy();
    const g3 = reduce(g2, { type: 'PLACE_TILE', tileId: tile.tileId, targetCell: keys[0]! }, ctx);
    expect(g3.battle!.cells[keys[0]!]!.content.kind).toBe('char');
  });

  it('就地熔兵：+3 墨、清冷却、消失；与字匣熔解 +6 区分', () => {
    const { ctx, level, battle } = setup();
    const pool = ctx.soldierPoolFor(level);
    const key = openCells(level)[0]!;
    const tile = putChar(battle, key, pool[0]!);
    battle.soldierCooldowns[tile.tileId] = battle.tick + 30;
    const gold = battle.gold;
    const res = meltSoldierOnBoard(battle, ctx, level, tile.tileId);
    expect(res.ok).toBe(true);
    expect(res.goldGain).toBe(3);
    expect(battle.gold).toBe(gold + 3);
    expect(battle.cells[key]!.content.kind).toBe('empty');
    expect(battle.tiles[tile.tileId]).toBeUndefined();
    expect(battle.soldierCooldowns[tile.tileId]).toBeUndefined();
    expect(battle.fx.some((f) => f.kind === 'meltBoard')).toBe(true);
  });

  it('就地熔兵拒绝：素材字 / 不在阵台', () => {
    const { ctx, level, battle } = setup();
    const heroCfg = ctx.heroesById.get(battle.heroPoolIds[0]!)!;
    const ing = putChar(battle, openCells(level)[0]!, heroCfg.chars[0]!);
    expect(meltSoldierOnBoard(battle, ctx, level, ing.tileId).code).toBe('MELT_NOT_SOLDIER');
    const inHand: CharTile = { tileId: battle.tileSeq++, char: ctx.soldierPoolFor(level)[0]!, level: 1 };
    battle.tiles[inHand.tileId] = inHand;
    battle.hand.push(inHand);
    expect(meltSoldierOnBoard(battle, ctx, level, inHand.tileId).code).toBe('MELT_NOT_ON_BOARD');
  });

  it('阵台上同名同级字兵可就地合并（L1 + L1 → L2）', () => {
    const { ctx, level, battle, game } = setup();
    const pool = ctx.soldierPoolFor(level);
    const keys = openCells(level);
    const a = putChar(battle, keys[0]!, pool[0]!);
    const b = putChar(battle, keys[1]!, pool[0]!);
    const next = reduce(game, { type: 'MOVE_TILE', from: keys[1]!, to: keys[0]! }, ctx);
    expect(next.battle!.tiles[a.tileId]!.level).toBe(2);
    expect(next.battle!.tiles[b.tileId]).toBeUndefined();
    expect(next.battle!.cells[keys[1]!]!.content.kind).toBe('empty');
  });

  it('英雄字不能就地合并；v5 起改为逐次投喂（按点数升 L2）', () => {
    const { ctx, level, battle, game } = setup();
    const heroCfg = ctx.heroesById.get(battle.heroPoolIds[0]!)!;
    const keys = openCells(level);
    const resident = putChar(battle, keys[0]!, heroCfg.chars[0]!);
    const drop = putChar(battle, keys[1]!, heroCfg.chars[0]!);
    battle.hand.push(drop);
    battle.cells[keys[1]!]!.content = { kind: 'empty' };
    const next = reduce(game, { type: 'PLACE_TILE', tileId: drop.tileId, targetCell: keys[0]! }, ctx);
    expect(next.battle!.tiles[resident.tileId]!.level).toBe(2);
    expect(next.battle!.hand.some((t) => t.tileId === drop.tileId)).toBe(false);
    expect(next.battle!.stats.feeds).toBe(1);
  });

  it('v7：满格文案为「阵台已满，可熔兵腾格」，不含「字兵已满」', () => {
    expect(TEXT.boardFull).toBe('阵台已满，可熔兵腾格');
    expect(TEXT.boardFull).not.toContain('字兵已满');
  });

  it('阵台上的字兵不可直接熔解（须先取回字匣）', () => {
    const { ctx, level, battle, game } = setup();
    const pool = ctx.soldierPoolFor(level);
    const key = openCells(level)[0]!;
    const tile = putChar(battle, key, pool[0]!);
    const before = battle.gold;
    const next = reduce(game, { type: 'MELT_TILE', tileId: tile.tileId }, ctx);
    expect(next.battle!.lastReject?.code).toBe('MELT_BOARD_ONLY');
    expect(next.battle!.gold).toBe(before);
    expect(next.battle!.tiles[tile.tileId]).toBeTruthy();
  });
});
