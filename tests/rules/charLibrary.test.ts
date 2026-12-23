/** v7 字库：纯派生快照（§2.3）——去重、共享字归并、镇字 5 字面 / 6 格、只读与性能预算 */
import { describe, expect, it } from 'vitest';
import { createBattle } from '../../src/state/init';
import { buildCharLibrary, libSignatureOf, ownedCharMap, spotlightCells } from '../../src/rules/charLibrary';
import { LIBRARY_ENTRY_CAP } from '../../src/config/constants';
import type { BattleState, CharTile, LevelConfig } from '../../src/config/types';
import type { GameContext } from '../../src/config/index';
import { level1, makeContext, makeSave } from '../helpers';

function setup(): { ctx: GameContext; level: LevelConfig; battle: BattleState } {
  const ctx = makeContext();
  const level = level1(ctx);
  const battle = createBattle(ctx, makeSave(ctx), level, ctx.initialWeaponIds);
  battle.hand = [];
  battle.tiles = {};
  battle.tileSeq = 1;
  return { ctx, level, battle };
}

function putChar(battle: BattleState, key: string, char: string): CharTile {
  const tile: CharTile = { tileId: battle.tileSeq++, char, level: 1 };
  battle.tiles[tile.tileId] = tile;
  battle.cells[key]!.content = { kind: 'char', char, tileId: tile.tileId };
  return tile;
}

describe('v7 字库：结构与去重', () => {
  it('10 名英雄各一组，组序 = heroPoolIds，组内字保持配方原顺序', () => {
    const { ctx, level, battle } = setup();
    const snap = buildCharLibrary(battle, ctx, level);
    expect(snap.groups).toHaveLength(battle.heroPoolIds.length);
    expect(snap.groups.map((g) => g.heroId)).toEqual(battle.heroPoolIds);
    for (const g of snap.groups) {
      expect(g.chars).toEqual([...ctx.heroesById.get(g.heroId)!.chars]);
    }
  });

  it('共享字只出现 1 条，且 heroIds 列出全部可组英雄（不重复）', () => {
    const { ctx, level, battle } = setup();
    const snap = buildCharLibrary(battle, ctx, level);
    const all = [...snap.recipe, ...snap.soldiers];
    const chars = all.map((e) => e.char);
    expect(new Set(chars).size).toBe(chars.length); // 全表无重复字

    const expected = new Map<string, string[]>();
    for (const id of battle.heroPoolIds) {
      for (const ch of ctx.heroesById.get(id)!.chars) {
        const arr = expected.get(ch) ?? [];
        if (!arr.includes(id)) arr.push(id);
        expected.set(ch, arr);
      }
    }
    for (const e of all.filter((x) => x.heroIds.length > 1)) {
      expect(e.heroIds).toEqual(expected.get(e.char));
    }
    // 数据中确实存在共享字，否则本用例无意义
    expect(all.some((e) => e.heroIds.length > 1)).toBe(true);
    // 共享字归首见组：其余组的 claimed 不含该字
    const shared = all.find((e) => e.heroIds.length > 1)!;
    const owners = snap.groups.filter((g) => g.claimed.includes(shared.char));
    expect(owners).toHaveLength(1);
    expect(owners[0]!.heroId).toBe(shared.heroIds[0]);
  });

  it('兵字 12 条；与配方字重叠时合并 kinds 且只在兵字栏保留 1 条', () => {
    const { ctx, level, battle } = setup();
    const snap = buildCharLibrary(battle, ctx, level);
    expect(snap.soldiers).toHaveLength(12);
    expect(snap.soldiers.map((e) => e.char)).toEqual(ctx.soldierPoolFor(level));
    const merged = snap.soldiers.filter((e) => e.kinds.includes('recipe'));
    for (const e of merged) {
      expect(e.kinds).toEqual(['recipe', 'soldier']);
      expect(snap.recipe.some((r) => r.char === e.char)).toBe(false);
    }
  });

  it('镇字：5 个字面（镇开启辟拓）+ 每关容量 6 格，active 取本章字', () => {
    const { ctx, level, battle } = setup();
    battle.seals = 3;
    const snap = buildCharLibrary(battle, ctx, level);
    expect(snap.seals.map((e) => e.char)).toEqual([...ctx.seals.chars]);
    expect(snap.seals).toHaveLength(5);
    expect(snap.sealSlots).toEqual({ cap: 6, used: 3 });
    expect(snap.seals.find((e) => e.char === snap.seal.char)!.owned).toBe(3);
    expect(snap.seals.filter((e) => e.char !== snap.seal.char).every((e) => e.owned === 0)).toBe(true);
  });

  it('总量 = recipe + soldiers + seals，且不超过 67 条预算', () => {
    const { ctx, level, battle } = setup();
    const snap = buildCharLibrary(battle, ctx, level);
    expect(snap.totalEntries).toBe(snap.recipe.length + snap.soldiers.length + snap.seals.length);
    expect(snap.totalEntries).toBeLessThanOrEqual(LIBRARY_ENTRY_CAP);
    expect(LIBRARY_ENTRY_CAP).toBe(67);
  });

  it('持有数按 tileId 去重统计字匣 + 阵台；maxLevel/plus 口径正确', () => {
    const { ctx, level, battle } = setup();
    const pool = ctx.soldierPoolFor(level);
    const keys = level.unlockOrder.slice(0, 4).map(([c, r]) => `${c},${r}`);
    putChar(battle, keys[0]!, pool[0]!);
    putChar(battle, keys[1]!, pool[0]!); // 同字 2 张
    const hi: CharTile = { tileId: battle.tileSeq++, char: pool[1]!, level: 4 };
    battle.tiles[hi.tileId] = hi;
    battle.hand.push(hi);
    const snap = buildCharLibrary(battle, ctx, level);
    const a = snap.soldiers.find((e) => e.char === pool[0]!)!;
    expect(a.owned).toBe(2);
    expect(a.maxLevel).toBe(1);
    expect(a.plus).toBe(0);
    const b = snap.soldiers.find((e) => e.char === pool[1]!)!;
    expect(b.owned).toBe(1);
    expect(b.maxLevel).toBe(4);
    expect(b.plus).toBe(3);
    expect(ownedCharMap(battle).size).toBe(2);
  });
});

describe('v7 字库：只读与联动', () => {
  it('buildCharLibrary 零写入：快照前后 BattleState 深比较一致', () => {
    const { ctx, level, battle } = setup();
    putChar(battle, level.unlockOrder[0]!.join(','), ctx.soldierPoolFor(level)[0]!);
    const before = JSON.stringify(battle);
    buildCharLibrary(battle, ctx, level);
    expect(JSON.stringify(battle)).toBe(before);
  });

  it('spotlight 只返回同字所在格，不改变状态', () => {
    const { ctx, level, battle } = setup();
    const pool = ctx.soldierPoolFor(level);
    const k0 = level.unlockOrder[0]!.join(',');
    const k1 = level.unlockOrder[1]!.join(',');
    putChar(battle, k0, pool[0]!);
    putChar(battle, k1, pool[1]!);
    expect(spotlightCells(battle, pool[0]!)).toEqual([k0]);
    expect(spotlightCells(battle, null)).toEqual([]);
  });

  it('签名对字匣变化敏感：字库需要在换牌后重建', () => {
    const { ctx, level, battle } = setup();
    const s0 = libSignatureOf(battle);
    const t: CharTile = { tileId: battle.tileSeq++, char: ctx.soldierPoolFor(level)[0]!, level: 1 };
    battle.tiles[t.tileId] = t;
    battle.hand.push(t);
    expect(libSignatureOf(battle)).not.toBe(s0);
  });

  it('性能预算：单次快照 ≤0.5ms（1000 次平均）', () => {
    const { ctx, level, battle } = setup();
    for (let i = 0; i < 20; i++) buildCharLibrary(battle, ctx, level); // 预热
    const t0 = performance.now();
    const N = 1000;
    for (let i = 0; i < N; i++) buildCharLibrary(battle, ctx, level);
    const avg = (performance.now() - t0) / N;
    expect(avg).toBeLessThan(0.5);
  });
});
