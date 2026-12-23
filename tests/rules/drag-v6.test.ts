import { describe, expect, it } from 'vitest';
import { createBattle } from '../../src/state/init';
import { createGameState, emptyUi, reduce } from '../../src/state/reducer';
import { resolveDrag } from '../../src/rules/drag';
import { heroCells, pairOf } from '../../src/rules/heroCell';
import { parseKey } from '../../src/rules/board';
import type { BattleState, CellKey, GameState, HeroRuntime } from '../../src/config/types';
import { level1, makeContext, makeSave } from '../helpers';

function setup() {
  const ctx = makeContext();
  const level = level1(ctx);
  const battle = createBattle(ctx, makeSave(ctx), level, ctx.initialWeaponIds);
  battle.hand = [];
  battle.tiles = {};
  const cells = level.unlockOrder.slice(0, 12).map(([c, r]) => `${c},${r}` as CellKey);
  for (const k of cells) battle.cells[k]!.content = { kind: 'empty' };
  const game: GameState = { ...createGameState(ctx, makeSave(ctx)), screen: 'battle', battle, ui: emptyUi() };
  return { ctx, level, b: battle, game, cells };
}

function putTile(b: BattleState, cell: CellKey, char: string): number {
  const tileId = b.tileSeq++;
  b.tiles[tileId] = { tileId, char, level: 1, feedPoints: 0 };
  b.cells[cell]!.content = { kind: 'char', char, tileId };
  return tileId;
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

describe('v6 拖放：两格英雄 / 投喂 / 武器', () => {
  it('拖任一格到空格：整对平移，两格同时搬迁', () => {
    const { ctx, level, b, cells, game } = setup();
    const uid = putPair(b, cells[0]!, cells[1]!, b.heroPoolIds[0]!);
    const d = resolveDrag(b, level, ctx, { zone: 'cell', cellKey: cells[0]! }, cells[6]!);
    expect(d.kind).toBe('hero-move');
    expect(d.pair?.cells).toHaveLength(2);
    expect(d.pair!.cells).toContain(cells[6]!);
    const next = reduce(game, { type: 'DRAG', src: { zone: 'cell', cellKey: cells[0]! }, dst: cells[6]! }, ctx);
    const hero = next.battle!.heroes[uid]!;
    expect(heroCells(hero)).toEqual(d.pair!.cells);
    for (const key of d.pair!.cells) expect(next.battle!.cells[key]!.content).toEqual({ kind: 'hero', heroUid: uid });
    expect(next.battle!.cells[cells[1]!]!.content.kind).toBe('empty');
  });

  it('目标格四邻全被占：整对无处落 → HERO_PAIR_BLOCKED', () => {
    const { ctx, level, b, cells } = setup();
    putPair(b, cells[0]!, cells[1]!, b.heroPoolIds[0]!);
    const target = cells[8]!;
    const t = parseKey(target);
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nk = `${t.col + dc},${t.row + dr}` as CellKey;
      if (b.cells[nk]) putTile(b, nk, '碣');
    }
    const d = resolveDrag(b, level, ctx, { zone: 'cell', cellKey: cells[0]! }, target);
    expect(d.kind).toBe('reject');
    expect(d.code).toBe('HERO_PAIR_BLOCKED');
  });

  it('投喂落到两格中任一格都命中同一英雄', () => {
    const { ctx, level, b, cells } = setup();
    const heroId = b.heroPoolIds[0]!;
    const char = ctx.heroesById.get(heroId)!.chars[0]!;
    putPair(b, cells[0]!, cells[1]!, heroId);
    const tileId = b.tileSeq++;
    b.tiles[tileId] = { tileId, char, level: 1, feedPoints: 0 };
    b.hand.push(b.tiles[tileId]!);
    for (const key of [cells[0]!, cells[1]!]) {
      const d = resolveDrag(b, level, ctx, { zone: 'hand', tileId }, key);
      expect(d.kind).toBe('feed-hero');
      expect(d.dst).toEqual({ zone: 'cell', cellKey: key });
    }
  });

  it('英雄↔英雄：整对互换并自动转向', () => {
    const { ctx, level, b, cells, game } = setup();
    const a = putPair(b, cells[0]!, cells[1]!, b.heroPoolIds[0]!);
    const c = putPair(b, cells[4]!, cells[5]!, b.heroPoolIds[1]!);
    const d = resolveDrag(b, level, ctx, { zone: 'cell', cellKey: cells[0]! }, cells[4]!);
    expect(d.kind).toBe('hero-swap');
    const next = reduce(game, { type: 'DRAG', src: { zone: 'cell', cellKey: cells[0]! }, dst: cells[4]! }, ctx);
    expect(heroCells(next.battle!.heroes[a]!)).toEqual([cells[4]!, cells[5]!]);
    expect(heroCells(next.battle!.heroes[c]!)).toEqual([cells[0]!, cells[1]!]);
    expect(next.battle!.cells[cells[5]!]!.content).toEqual({ kind: 'hero', heroUid: a });
  });

  it('武器四类拒绝 + 成功装备 + 占用改名', () => {
    const { ctx, level, b, cells } = setup();
    const heroId = b.heroPoolIds[0]!;
    const cfg = ctx.heroesById.get(heroId)!;
    putPair(b, cells[0]!, cells[1]!, heroId);
    const soldierChar = ctx.soldierPoolFor(level)[0]!;
    putTile(b, cells[2]!, soldierChar);

    const typeDef = ctx.typesById.get(cfg.type)!;
    const allowed = new Set(typeDef.weaponClasses);
    const good = ctx.weapons.find((w) => w.kind === 'generic' && allowed.has(w.weaponClass))!;
    const bad = ctx.weapons.find((w) => w.kind === 'generic' && !allowed.has(w.weaponClass))!;
    b.loadout.carried = [good.id, bad.id];

    // 类型不符
    expect(resolveDrag(b, level, ctx, { zone: 'weapon', weaponId: bad.id }, cells[0]!).code).toBe('W_TYPE_MISMATCH');
    // 字兵不可装备
    expect(resolveDrag(b, level, ctx, { zone: 'weapon', weaponId: good.id }, cells[2]!).code).toBe('W_TARGET_SOLDIER');
    // 空格不是英雄
    expect(resolveDrag(b, level, ctx, { zone: 'weapon', weaponId: good.id }, cells[3]!).code).toBe('W_TARGET_NOT_HERO');
    // 未携带
    b.loadout.carried = [];
    expect(resolveDrag(b, level, ctx, { zone: 'weapon', weaponId: good.id }, cells[0]!).code).toBe('W_NOT_CARRIED');

    // 成功装备（拖到两格中的第二格）
    b.loadout.carried = [good.id];
    const ok = resolveDrag(b, level, ctx, { zone: 'weapon', weaponId: good.id }, cells[1]!);
    expect(ok.kind).toBe('equip-weapon');
    const g2 = createGameState(ctx, makeSave(ctx));
    g2.screen = 'battle';
    g2.battle = b;
    const next = reduce(g2, { type: 'DRAG', src: { zone: 'weapon', weaponId: good.id }, dst: cells[1]! }, ctx);
    const equippedUid = (next.battle!.cells[cells[1]!]!.content as { heroUid: number }).heroUid;
    expect(next.battle!.heroes[equippedUid]!.weaponId).toBe(good.id);
    // 已在他人手中 → W_IN_USE，文案含占用者名
    putPair(next.battle!, cells[4]!, cells[5]!, b.heroPoolIds[1]!);
    const inUse = resolveDrag(next.battle!, level, ctx, { zone: 'weapon', weaponId: good.id }, cells[4]!);
    expect(inUse.code).toBe('W_IN_USE');
    expect(inUse.message).toContain(ctx.heroesById.get(next.battle!.heroes[equippedUid]!.heroId)!.name);
  });

  it('专属他人：提示含武器主人名', () => {
    const { ctx, level, b, cells } = setup();
    const heroId = b.heroPoolIds[0]!;
    putPair(b, cells[0]!, cells[1]!, heroId);
    const ex = ctx.weapons.find((w) => w.kind === 'exclusive' && w.ownerHeroId && w.ownerHeroId !== heroId);
    if (!ex) return;
    b.loadout.carried = [ex.id];
    const d = resolveDrag(b, level, ctx, { zone: 'weapon', weaponId: ex.id }, cells[0]!);
    expect(d.code).toBe('W_EXCLUSIVE_OTHER');
    expect(d.message).toContain(ctx.heroesById.get(ex.ownerHeroId!)!.name);
  });

  it('投到自己的另一格 = 无操作；拖回字匣 = 取回', () => {
    const { ctx, level, b, cells } = setup();
    putPair(b, cells[0]!, cells[1]!, b.heroPoolIds[0]!);
    expect(resolveDrag(b, level, ctx, { zone: 'cell', cellKey: cells[0]! }, cells[1]!).kind).toBe('noop');
    expect(resolveDrag(b, level, ctx, { zone: 'cell', cellKey: cells[0]! }, { zone: 'hand' }).code).toBe('HERO_TO_CHAR');
    putTile(b, cells[3]!, '碣');
    expect(resolveDrag(b, level, ctx, { zone: 'cell', cellKey: cells[3]! }, { zone: 'hand' }).kind).toBe('recall');
  });
});
