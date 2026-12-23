/**
 * v8 首通武器掉落（AC-98 扩展）：
 * 每关首通必得 1 件未持有通用武器；重复通关不掉；掉落写入存档并可重开读回。
 * 走真实入口 reduce(SIM_STEP) → finalizeBattle，不直接调用内部函数。
 */
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import type { Action, GameState, SaveData } from '../../src/config/types';
import { createGameState, reduce } from '../../src/state/reducer';
import { loadSave, writeSave, SAVE_KEY } from '../../src/persist/save';
import { makeContext, makeSave } from '../helpers';

/** Node 侧 localStorage 桩：只实现存档用到的三件套 */
function stubStorage(): void {
  const store = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() { return store.size; },
  } as Storage;
}

function harness() {
  const writes: SaveData[] = [];
  const ctx = makeContext((s) => writes.push(JSON.parse(JSON.stringify(s)) as SaveData));
  let game: GameState = createGameState(ctx, makeSave(ctx));
  const dispatch = (a: Action): void => { game = reduce(game, a, ctx); };
  /** 把战斗直接置为胜利相位再走一步：finalizeBattle 与真实结算同一入口 */
  const winLevel = (index: number, prepare?: (s: SaveData) => void): void => {
    const level = ctx.levels.find((l) => l.index === index)!;
    if (prepare) {
      const save = JSON.parse(JSON.stringify(game.save)) as SaveData;
      prepare(save);
      game = { ...game, save };
    }
    game = { ...game, save: { ...game.save, unlockedLevels: Math.max(game.save.unlockedLevels, index) } };
    dispatch({ type: 'OPEN_LOADOUT', levelId: level.id });
    dispatch({ type: 'CONFIRM_LOADOUT', levelId: level.id });
    game.battle!.phase = 'victory';
    dispatch({ type: 'SIM_STEP' });
  };
  return { ctx, dispatch, winLevel, writes, get game() { return game; } };
}

describe('首通武器掉落', () => {
  beforeEach(() => stubStorage());
  afterEach(() => { delete (globalThis as { localStorage?: Storage }).localStorage; });

  it('关 1 首通必得 1 件未持有武器（默认取值：宣花斧），并写存档', () => {
    const t = harness();
    expect(t.game.save.ownedWeapons).toHaveLength(6);
    expect(t.game.save.ownedWeapons).not.toContain('w_axe_common_xuanhua');
    t.winLevel(1);
    expect(t.game.result?.firstClear).toBe(true);
    expect(t.game.result?.firstClearWeaponId).toBe('w_axe_common_xuanhua');
    expect(t.game.save.ownedWeapons).toContain('w_axe_common_xuanhua');
    expect(t.game.save.ownedWeapons).toHaveLength(7);
    expect(t.game.save.clearedLevels).toEqual([1]);
    // 结算同时落盘：最后一次 onSave 就带新武器
    expect(t.writes.at(-1)!.ownedWeapons).toContain('w_axe_common_xuanhua');
  });

  it('重复通关不掉（关 1 已首通后再胜，奖励清零、持有不变）', () => {
    const t = harness();
    t.winLevel(1);
    const owned = [...t.game.save.ownedWeapons];
    t.winLevel(1);
    expect(t.game.result?.firstClear).toBe(false);
    expect(t.game.result?.firstClearWeaponId).toBeNull();
    expect(t.game.save.ownedWeapons).toEqual(owned);
    expect(t.game.save.clearedLevels).toEqual([1]);
  });

  it('关 1–20 每关首通各得 1 件、20 件互不重复（数据表 = 关 1–20 各 1）', () => {
    const t = harness();
    const drops: string[] = [];
    for (let i = 1; i <= 20; i++) {
      t.winLevel(i);
      expect(t.game.result?.firstClear).toBe(true);
      expect(t.game.result?.firstClearWeaponId).toBeTruthy();
      drops.push(t.game.result!.firstClearWeaponId!);
    }
    expect(drops).toHaveLength(20);
    expect(new Set(drops).size).toBe(20);
    expect(t.game.save.ownedWeapons).toHaveLength(26); // 初始 6 + 首通 20
    for (const id of drops) {
      const w = t.ctx.weaponsById.get(id)!;
      expect(w.kind).toBe('generic');
      expect(t.game.save.ownedWeapons).toContain(id);
    }
    expect(t.game.save.clearedLevels).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it('掉落表该关已被持有 → 按解锁顺序补发最早未持有件（首通必得不为空）', () => {
    const t = harness();
    t.winLevel(1, (save) => { save.ownedWeapons.push('w_axe_common_xuanhua'); });
    expect(t.game.result?.firstClearWeaponId).toBe('w_heavy_common_mudun');
    expect(t.game.save.ownedWeapons).toContain('w_heavy_common_mudun');
  });

  it('写入 localStorage 后重开（loadSave）仍持有该武器', () => {
    const t = harness();
    t.winLevel(1);
    writeSave(t.game.save);
    const reloaded = loadSave();
    expect(localStorage.getItem(SAVE_KEY)).toBeTruthy();
    expect(reloaded.ownedWeapons).toContain('w_axe_common_xuanhua');
    expect(reloaded.clearedLevels).toEqual([1]);
  });
});
