/**
 * v6 拖放唯一决策：render 只发 DRAG，reducer 只调 resolveDrag / resolveHandDrop。
 * 英雄移动/交换、武器装备、投喂两入口全部汇合到这里，禁止渲染层自己判定。
 */
import type { BattleState, CellKey, DragDecision, DragSrc, HeroRuntime, LevelConfig, Pair } from '../config/types';
import type { GameContext } from '../config/index';
import { HAND_CAP, TEXT } from '../config/constants';
import { isCellOpen } from './seals';
import { isSoldierChar } from './soldier';
import { canPlaceTile } from './placement';
import { heroCells, heroUidAt, pairOf } from './heroCell';
import { parseKey } from './board';
import { canEquip } from './weapon';

function rejectCell(src: DragSrc, dst: CellKey, code: DragDecision['code'], message: string): DragDecision {
  return { kind: 'reject', code, message, src, dst: { zone: 'cell', cellKey: dst } };
}

function rejectHand(src: DragSrc, code: DragDecision['code'], message: string): DragDecision {
  return { kind: 'reject', code, message, src, dst: { zone: 'hand' } };
}

function equippedOwner(state: BattleState, weaponId: string): number | null {
  for (const h of Object.values(state.heroes)) if (h.weaponId === weaponId) return h.uid;
  return null;
}

/** 格对合法性：存在 ∧ 已开放 ∧ 未封印 ∧（空 或 属于本源自身） —— X-v6-06「先腾后放」 */
function pairCellOk(state: BattleState, level: LevelConfig, key: CellKey, selfCells: readonly CellKey[]): boolean {
  const cell = state.cells[key];
  if (!cell) return false;
  if (!isCellOpen(level, state, key)) return false;
  if (state.tick < cell.sealedUntilTick) return false;
  if (selfCells.includes(key)) return true;
  return cell.content.kind === 'empty';
}

/**
 * 英雄平移：按「角色承接优先」试 4 个候选对，首个合法即用。
 * 返回 Pair 或 null（两格都不合法 ⇒ 整体拒绝）。
 */
export function resolveHeroPair(
  state: BattleState,
  level: LevelConfig,
  hero: HeroRuntime,
  srcKey: CellKey,
  dstKey: CellKey,
): Pair | null {
  const cells = heroCells(hero);
  if (cells.length < 2) return null;
  const anchor = hero.anchor ?? cells[0]!;
  const orient = hero.orient ?? (parseKey(cells[0]!).row === parseKey(cells[1]!).row ? 'h' : 'v');
  const role: 'anchor' | 'tail' = srcKey === anchor ? 'anchor' : 'tail';
  const d1: [number, number] = orient === 'h' ? [1, 0] : [0, 1];
  const d2: [number, number] = orient === 'h' ? [0, 1] : [1, 0];
  const { col, row } = parseKey(dstKey);
  const at = (c: number, r: number): CellKey => `${c},${r}`;
  const candidates: [CellKey, CellKey][] = [
    [at(col, row), at(col + d1[0], row + d1[1])], // C1：目标承接主格
    [at(col - d1[0], row - d1[1]), at(col, row)], // C2：目标承接尾格
    [at(col, row), at(col + d2[0], row + d2[1])], // C3
    [at(col - d2[0], row - d2[1]), at(col, row)], // C4
  ];
  const order = role === 'anchor' ? [0, 2, 1, 3] : [1, 3, 0, 2];
  for (const i of order) {
    const pair = candidates[i]!;
    if (pair[0] === pair[1]) continue;
    if (pairCellOk(state, level, pair[0], cells) && pairCellOk(state, level, pair[1], cells)) {
      const { anchor: a, orient: o } = pairOf(pair[0], pair[1]);
      return { cells: [pair[0], pair[1]], anchor: a, orient: o };
    }
  }
  return null;
}

/** 武器落点：四类拒绝（字兵 / 非英雄 / 未携带 / 类型 / 专属 / 占用）与列表入口共用 canEquip */
function resolveWeaponDrop(
  state: BattleState,
  level: LevelConfig,
  ctx: GameContext,
  weaponId: string,
  dstCell: CellKey,
): DragDecision {
  const src: DragSrc = { zone: 'weapon', weaponId };
  const dst = state.cells[dstCell];
  if (!dst) return rejectCell(src, dstCell, 'OUT_OF_BOARD', TEXT.outOfBoard);
  if (!isCellOpen(level, state, dstCell)) return rejectCell(src, dstCell, 'CELL_LOCKED', TEXT.cellLocked);
  if (dst.sealedUntilTick > state.tick) return rejectCell(src, dstCell, 'CELL_SEALED', TEXT.cellSealed);
  if (dst.content.kind === 'char' && isSoldierChar(ctx, level, dst.content.char)) {
    return rejectCell(src, dstCell, 'W_TARGET_SOLDIER', TEXT.weaponTargetSoldier);
  }
  if (dst.content.kind !== 'hero') return rejectCell(src, dstCell, 'W_TARGET_NOT_HERO', TEXT.weaponTargetNotHero);
  const weapon = ctx.weaponsById.get(weaponId);
  const hero = state.heroes[dst.content.heroUid];
  const cfg = hero ? ctx.heroesById.get(hero.heroId) : undefined;
  const typeDef = cfg ? ctx.typesById.get(cfg.type) : undefined;
  if (!weapon || !hero || !cfg || !typeDef) return rejectCell(src, dstCell, 'TILE_NOT_FOUND', TEXT.invalidTile);
  const owner = equippedOwner(state, weapon.id);
  const holder = owner !== null ? state.heroes[owner] : undefined;
  const holderCfg = holder ? ctx.heroesById.get(holder.heroId) : undefined;
  const ownerName = weapon.ownerHeroId ? ctx.heroesById.get(weapon.ownerHeroId)?.name : undefined;
  const res = canEquip({
    hero: cfg,
    typeDef,
    weapon,
    carried: state.loadout.carried,
    equippedBy: owner,
    heroUid: hero.uid,
    holderName: holderCfg?.name,
    ownerName,
  });
  if (!res.ok) return rejectCell(src, dstCell, res.code, res.message);
  if (hero.weaponId === weapon.id) return { kind: 'noop', src, dst: { zone: 'cell', cellKey: dstCell } };
  return { kind: 'equip-weapon', src, dst: { zone: 'cell', cellKey: dstCell }, heroUid: hero.uid };
}

/** 阵台 → 字匣（AC-192）；与 RECALL_TILE 共用 reducer 的 recallTileToHand */
export function resolveHandDrop(state: BattleState, src: DragSrc): DragDecision {
  if (src.zone === 'weapon') return rejectHand(src, 'W_TARGET_NOT_HERO', TEXT.weaponTargetNotHero);
  if (src.zone === 'hand') return { kind: 'noop', src, dst: { zone: 'hand' } };
  const cell = state.cells[src.cellKey];
  if (!cell || cell.content.kind === 'empty') return rejectHand(src, 'NO_TARGET', TEXT.noTarget);
  if (cell.content.kind === 'hero') return rejectHand(src, 'HERO_TO_CHAR', TEXT.heroToChar);
  if (state.hand.length >= HAND_CAP) return rejectHand(src, 'HAND_FULL', TEXT.handFull);
  return { kind: 'recall', src, dst: { zone: 'hand' } };
}

export function resolveDrag(
  state: BattleState,
  level: LevelConfig,
  ctx: GameContext,
  src: DragSrc,
  dst: CellKey | { zone: 'hand' },
): DragDecision {
  if (typeof dst === 'object') return resolveHandDrop(state, src);
  const dstCell = dst as CellKey;
  const target = state.cells[dstCell];
  if (!target) return rejectCell(src, dstCell, 'OUT_OF_BOARD', TEXT.outOfBoard);
  if (!isCellOpen(level, state, dstCell)) return rejectCell(src, dstCell, 'CELL_LOCKED', TEXT.cellLocked);
  if (target.sealedUntilTick > state.tick) return rejectCell(src, dstCell, 'CELL_SEALED', TEXT.cellSealed);

  const dstHeroUid = heroUidAt(state, dstCell);
  const srcHeroUid = src.zone === 'cell' ? heroUidAt(state, src.cellKey) : null;
  const srcHero = srcHeroUid !== null ? state.heroes[srcHeroUid] ?? null : null;

  // ④ 同一英雄的两格互拖无意义（必须在英雄交换分支之前）
  if (src.zone === 'cell' && srcHero && dstHeroUid !== null && srcHero.uid === dstHeroUid) {
    return { kind: 'noop', src, dst: { zone: 'cell', cellKey: dstCell } };
  }
  if (src.zone === 'cell' && src.cellKey === dstCell) {
    return { kind: 'noop', src, dst: { zone: 'cell', cellKey: dstCell } };
  }
  // ⑤ 交换锁：源/目标任一英雄锁内即拒
  if (src.zone === 'cell' && (state.swapLockUntilTick ?? 0) > state.tick && (srcHero || dstHeroUid !== null)) {
    return rejectCell(src, dstCell, 'SWAP_LOCKED', TEXT.swapLocked);
  }

  // ⑥ 武器源只能落英雄
  if (src.zone === 'weapon') {
    return resolveWeaponDrop(state, level, ctx, src.weaponId, dstCell);
  }

  // ⑦ 字匣源：落格合法性统一走 canPlaceTile（无字兵上限）
  if (src.zone === 'hand') {
    const tile = state.tiles[src.tileId] ?? state.hand.find((t) => t.tileId === src.tileId);
    if (!tile) return rejectCell(src, dstCell, 'TILE_NOT_FOUND', TEXT.invalidTile);
    if (target.content.kind === 'empty') {
      const chk = canPlaceTile(state, level, ctx, tile, dstCell);
      if (!chk.ok) return rejectCell(src, dstCell, chk.code, chk.message);
      return { kind: 'place', src, dst: { zone: 'cell', cellKey: dstCell } };
    }
    if (target.content.kind === 'char') {
      const resident = state.tiles[target.content.tileId];
      if (!resident) return rejectCell(src, dstCell, 'TILE_NOT_FOUND', TEXT.invalidTile);
      if (resident.char !== tile.char) {
        const chk = canPlaceTile(state, level, ctx, tile, dstCell);
        // 异字 = 交互上的 noop；只有阵台满（F=0）才升级为「阵台已满」
        if (!chk.ok && chk.code === 'BOARD_FULL') return rejectCell(src, dstCell, chk.code, chk.message);
        return { kind: 'noop', src, dst: { zone: 'cell', cellKey: dstCell } };
      }
      if (resident.level >= 5) return rejectCell(src, dstCell, 'TILE_LEVEL_CAP', TEXT.tileLevelCap);
      return { kind: 'feed-tile', src, dst: { zone: 'cell', cellKey: dstCell } };
    }
    const hero = state.heroes[target.content.heroUid];
    if (!hero) return rejectCell(src, dstCell, 'TILE_NOT_FOUND', TEXT.invalidTile);
    const cfg = ctx.heroesById.get(hero.heroId);
    if (!cfg) return rejectCell(src, dstCell, 'TILE_NOT_FOUND', TEXT.invalidTile);
    if (!cfg.chars.includes(tile.char)) return rejectCell(src, dstCell, 'NOT_RECIPE_CHAR', TEXT.notRecipeChar);
    if (hero.star >= 5) return rejectCell(src, dstCell, 'STAR_CAP', TEXT.starCap);
    return { kind: 'feed-hero', src, dst: { zone: 'cell', cellKey: dstCell } };
  }

  // ⑧ 阵台源
  const source = state.cells[src.cellKey];
  if (!source || source.content.kind === 'empty') return rejectCell(src, dstCell, 'NO_TARGET', TEXT.noTarget);

  if (source.content.kind === 'hero') {
    const hero = state.heroes[source.content.heroUid];
    if (!hero) return rejectCell(src, dstCell, 'TILE_NOT_FOUND', TEXT.invalidTile);
    if (dstHeroUid !== null) {
      const other = state.heroes[dstHeroUid];
      if (!other) return rejectCell(src, dstCell, 'TILE_NOT_FOUND', TEXT.invalidTile);
      return { kind: 'hero-swap', src, dst: { zone: 'cell', cellKey: dstCell }, heroUid: hero.uid, otherUid: other.uid };
    }
    if (target.content.kind === 'char') return rejectCell(src, dstCell, 'HERO_TO_CHAR', TEXT.heroToChar);
    const pair = resolveHeroPair(state, level, hero, src.cellKey, dstCell);
    if (!pair) return rejectCell(src, dstCell, 'HERO_PAIR_BLOCKED', TEXT.heroPairBlocked);
    return { kind: 'hero-move', src, dst: { zone: 'cell', cellKey: dstCell }, pair, heroUid: hero.uid };
  }

  const sourceTile = state.tiles[source.content.tileId];
  if (!sourceTile) return rejectCell(src, dstCell, 'TILE_NOT_FOUND', TEXT.invalidTile);
  if (target.content.kind === 'empty') return { kind: 'move', src, dst: { zone: 'cell', cellKey: dstCell } };
  if (target.content.kind === 'char') {
    const resident = state.tiles[target.content.tileId];
    if (!resident) return rejectCell(src, dstCell, 'TILE_NOT_FOUND', TEXT.invalidTile);
    if (resident.char === sourceTile.char) {
      if (resident.level >= 5) return rejectCell(src, dstCell, 'TILE_LEVEL_CAP', TEXT.tileLevelCap);
      return { kind: 'feed-tile', src, dst: { zone: 'cell', cellKey: dstCell } };
    }
    return { kind: 'swap', src, dst: { zone: 'cell', cellKey: dstCell } };
  }

  const hero = state.heroes[target.content.heroUid];
  if (!hero) return rejectCell(src, dstCell, 'TILE_NOT_FOUND', TEXT.invalidTile);
  const cfg = ctx.heroesById.get(hero.heroId);
  if (!cfg) return rejectCell(src, dstCell, 'TILE_NOT_FOUND', TEXT.invalidTile);
  if (!cfg.chars.includes(sourceTile.char)) return rejectCell(src, dstCell, 'NOT_RECIPE_CHAR', TEXT.notRecipeChar);
  if (hero.star >= 5) return rejectCell(src, dstCell, 'STAR_CAP', TEXT.starCap);
  return { kind: 'feed-hero', src, dst: { zone: 'cell', cellKey: dstCell } };
}
