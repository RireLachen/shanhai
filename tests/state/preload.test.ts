/** v7 武器预装：唯一占用 / 类型与专属拒绝 / 合成自动装备 / 冲突降级 / 合魂不改 / 跨局不残留 */
import { describe, expect, it } from 'vitest';
import { createGameState, emptyUi, reduce } from '../../src/state/reducer';
import { sampleOfLevel } from '../../src/rules/sample';
import type { Candidate, CellKey, GameState, HeroRuntime } from '../../src/config/types';
import type { GameContext } from '../../src/config/index';
import { level1, makeContext, makeSave } from '../helpers';

function setup(): { ctx: GameContext; level: ReturnType<typeof level1>; state: GameState; heroId: string; weaponId: string } {
  const ctx = makeContext();
  const level = level1(ctx);
  const save = makeSave(ctx);
  save.ownedWeapons = [...ctx.initialWeaponIds];
  save.unlockedLevels = 20;
  const state: GameState = {
    ...createGameState(ctx, save),
    screen: 'loadout',
    loadoutLevelId: level.id,
    loadoutDraft: [...ctx.initialWeaponIds].slice(0, 6),
    loadoutPreload: {},
    ui: emptyUi(),
  };
  return { ctx, level, state, heroId: '', weaponId: '' };
}

function pairFor(ctx: GameContext, state: GameState, levelId: string, heroPick = 0): { heroId: string; weaponId: string } {
  const level = ctx.levelsById.get(levelId)!;
  const heroPool = sampleOfLevel(ctx, state.save, level);
  const hero = heroPool[heroPick]!;
  const type = ctx.typesById.get(hero.type)!;
  const weaponId = state.loadoutDraft.find((id) => {
    const w = ctx.weaponsById.get(id);
    return w && type.weaponClasses.includes(w.weaponClass) && (w.kind !== 'exclusive' || w.ownerHeroId === hero.id);
  });
  if (!weaponId) throw new Error('测试数据缺少可装武器');
  return { heroId: hero.id, weaponId };
}

function setPreload(state: GameState, ctx: GameContext, heroId: string, weaponId: string | null): GameState {
  return reduce(state, { type: 'SET_PRELOAD_WEAPON', heroId, weaponId }, ctx);
}

function candidateOf(levelId: string, heroId: string, cells: [CellKey, CellKey]): Candidate {
  return { heroId, cells: [...cells], spawnCells: cells, spawnAnchor: cells[0], orient: 'h', spawnDist: 0, previewStar: 1 };
}

function startBattle(state: GameState, ctx: GameContext, levelId: string): GameState {
  const next = reduce(state, { type: 'CONFIRM_LOADOUT', levelId }, ctx);
  expect(next.battle).toBeTruthy();
  return next;
}

describe('v7 武器预装', () => {
  it('唯一占用：同一件武器不能预装给第二名英雄', () => {
    const { ctx, state } = setup();
    const a = pairFor(ctx, state, state.loadoutLevelId!, 0);
    const b = pairFor(ctx, state, state.loadoutLevelId!, 1);
    let s = setPreload(state, ctx, a.heroId, a.weaponId);
    expect(s.loadoutPreload[a.heroId]).toBe(a.weaponId);
    s = setPreload(s, ctx, b.heroId, a.weaponId);
    expect(s.loadoutPreload[b.heroId]).toBeUndefined();
    expect(s.ui.toast?.text).toContain('已预装给');
  });

  it('类型不符 / 专属他人：预装阶段拒绝', () => {
    const { ctx, state } = setup();
    const level = ctx.levelsById.get(state.loadoutLevelId!)!;
    const pool = ctx.heroesForLevel(level, 1);
    const hero = pool[0]!;
    const type = ctx.typesById.get(hero.type)!;
    const badClass = state.loadoutDraft.find((id) => {
      const w = ctx.weaponsById.get(id);
      return w && !type.weaponClasses.includes(w.weaponClass);
    });
    if (badClass) {
      const next = setPreload(state, ctx, hero.id, badClass);
      expect(next.loadoutPreload[hero.id]).toBeUndefined();
      expect(next.ui.toast?.text).toContain('仅限');
    }
    const otherExclusive = ctx.weapons.find((w) => w.kind === 'exclusive' && w.ownerHeroId !== hero.id)!;
    const withEx = { ...state, loadoutDraft: [...state.loadoutDraft.slice(0, 5), otherExclusive.id] };
    const next2 = setPreload(withEx, ctx, hero.id, otherExclusive.id);
    expect(next2.loadoutPreload[hero.id]).toBeUndefined();
    expect(next2.ui.toast?.text).toContain('专属');
  });

  it('合成自动装备：预装武器在英雄落地瞬间生效', () => {
    const { ctx, state } = setup();
    const { heroId, weaponId } = pairFor(ctx, state, state.loadoutLevelId!, 0);
    let s = setPreload(state, ctx, heroId, weaponId);
    s = startBattle(s, ctx, state.loadoutLevelId!);
    expect(s.battle!.preload?.[heroId]).toBe(weaponId);
    const keys = Object.keys(s.battle!.cells).slice(0, 2) as CellKey[];
    s.battle!.candidates = [candidateOf(s.battle!.levelId, heroId, keys as [CellKey, CellKey])];
    const next = reduce(s, { type: 'CHOOSE_CANDIDATE', heroId }, ctx);
    const hero = Object.values(next.battle!.heroes)[0]!;
    expect(hero.weaponId).toBe(weaponId);
    expect(next.ui.toast).toBeFalsy();
  });

  it('冲突降级：武器已被其他英雄实际占用 → 空手 + toast，不阻塞合成', () => {
    const { ctx, state } = setup();
    const { heroId, weaponId } = pairFor(ctx, state, state.loadoutLevelId!, 0);
    let s = startBattle(setPreload(state, ctx, heroId, weaponId), ctx, state.loadoutLevelId!);
    s.battle!.heroes[777] = { uid: 777, heroId: s.battle!.heroPoolIds[1]!, cellKey: '0,0', star: 1, weaponId, energy: 0, cooldownTicks: 0, buffs: [], passiveStacks: 0, attackCount: 0, blockCooldownTicks: 0, regenTicks: 0, prevStar: 1, stopUntilTick: 0 } as HeroRuntime;
    const keys = Object.keys(s.battle!.cells).slice(2, 4) as CellKey[];
    s.battle!.candidates = [candidateOf(s.battle!.levelId, heroId, keys as [CellKey, CellKey])];
    const next = reduce(s, { type: 'CHOOSE_CANDIDATE', heroId }, ctx);
    const hero = Object.values(next.battle!.heroes).find((x) => x.uid !== 777)!;
    expect(hero.weaponId).toBeNull();
    expect(next.ui.toast?.text).toContain('预装武器未生效');
    expect(next.battle!.heroes[777]!.weaponId).toBe(weaponId);
  });

  it('合魂升星不改变装备；手动拖装可覆盖预装结果', () => {
    const { ctx, state } = setup();
    const { heroId, weaponId } = pairFor(ctx, state, state.loadoutLevelId!, 0);
    let s = startBattle(setPreload(state, ctx, heroId, weaponId), ctx, state.loadoutLevelId!);
    const keys = Object.keys(s.battle!.cells).slice(0, 2) as CellKey[];
    s.battle!.candidates = [candidateOf(s.battle!.levelId, heroId, keys as [CellKey, CellKey])];
    s = reduce(s, { type: 'CHOOSE_CANDIDATE', heroId }, ctx);
    const hero = Object.values(s.battle!.heroes)[0]!;
    const id = hero.uid;
    const cfg = ctx.heroesById.get(heroId)!;
    const tile = { tileId: 999, char: cfg.chars[0]!, level: 1 as const };
    s.battle!.tiles[999] = tile;
    s.battle!.hand.push(tile);
    const fed = reduce(s, { type: 'FEED_ALL', target: { kind: 'hero', uid: id } }, ctx);
    expect(fed.battle!.heroes[id]!.weaponId).toBe(weaponId);
    // 手动换装：装上另一件可用武器
    const type = ctx.typesById.get(cfg.type)!;
    const other = ctx.initialWeaponIds.find((wid) => {
      const w = ctx.weaponsById.get(wid);
      return w && wid !== weaponId && type.weaponClasses.includes(w.weaponClass);
    });
    if (other) {
      const eq = reduce(fed, { type: 'EQUIP_WEAPON', heroUid: id, weaponId: other }, ctx);
      expect(eq.battle!.heroes[id]!.weaponId).toBe(other);
    }
  });

  it('跨局不残留：OPEN_LOADOUT 清空；确认后清空且不写存档；重开关卡无占用关系', () => {
    const { ctx, state } = setup();
    const { heroId, weaponId } = pairFor(ctx, state, state.loadoutLevelId!, 0);
    let s = setPreload(state, ctx, heroId, weaponId);
    s = reduce(s, { type: 'OPEN_LOADOUT', levelId: state.loadoutLevelId! }, ctx);
    expect(s.loadoutPreload).toEqual({});
    s = setPreload(s, ctx, heroId, weaponId);
    s = startBattle(s, ctx, state.loadoutLevelId!);
    expect(s.loadoutPreload).toEqual({});
    expect('preload' in s.save).toBe(false);
    const b = s.battle!;
    b.heroes[1] = { uid: 1, heroId, cellKey: '0,0', star: 1, weaponId, energy: 0, cooldownTicks: 0, buffs: [], passiveStacks: 0, attackCount: 0, blockCooldownTicks: 0, regenTicks: 0, prevStar: 1, stopUntilTick: 0 } as HeroRuntime;
    const rs = reduce(s, { type: 'RESTART_LEVEL' }, ctx);
    expect(rs.battle!.heroes[1]).toBeUndefined();
    expect(rs.battle!.preload?.[heroId]).toBe(weaponId);
    const nl = reduce(s, { type: 'NEXT_LEVEL' }, ctx);
    expect(nl.battle?.preload ?? {}).toEqual({});
  });
});
