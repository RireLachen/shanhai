/** 应用状态机：页面路由 + 战斗动作（唯一可变入口） */
import type {
  Action,
  BattleResult,
  BattleState,
  CellKey,
  CharTile,
  GameState,
  LevelConfig,
  RejectCode,
  SaveData,
  UiState,
  WeaponConfig,
} from '../config/types';
import type { GameContext } from '../config/index';
import { EMERGENCY_DRAW_COST, EMERGENCY_DRAW_MAX, HAND_CAP, MELT_GOLD, SHUFFLE_COST, TEXT } from '../config/constants';
import { createBattle, levelSeedOf } from './init';
import { resetSave, loadCarried, saveCarried } from '../persist/save';
import { recomputeCandidates } from './candidates';
import { stepBattle } from '../sim/step';
import { castHeroSkill } from '../sim/combat';
import { canEquip } from '../rules/weapon';
import { applyPreloadAtMerge, preloadFailToast, validatePreload } from '../rules/preload';
import { sampleOfLevel } from '../rules/sample';import { toggleCarry, recommendLoadout, LOADOUT_MAX } from '../rules/loadout';
import { drawBatch, heroCharPool, reshuffleChars } from '../rules/draw';
import { drawCharges, expandCost, expandGain, starsForQi } from '../rules/economy';
import { starOf } from '../rules/merge';
import { isSoldierChar, meltSoldierOnBoard } from '../rules/soldier';
import { canPlaceTile } from '../rules/placement';
import { canUnlockCell, isCellOpen, nearestSealCandidate, openCellCount } from '../rules/seals';
import { resolveDrag, resolveHeroPair } from '../rules/drag';
import { heroCells, heroUidAt, setHeroCells } from '../rules/heroCell';
import { feedHero, feedTile } from '../rules/feed';

export function emptyUi(): UiState {
  return { modal: 'none', detailHeroUid: null, tutorialStep: 0, toast: null };
}

export function createGameState(ctx: GameContext, save: SaveData): GameState {
  const draft = loadCarried(save.ownedWeapons);
  void ctx;
  return {
    screen: 'menu',
    battle: null,
    save,
    loadoutLevelId: null,
    loadoutDraft: draft,
    loadoutPreload: {},
    speed: 1,
    result: null,
    ui: emptyUi(),
    unlockNotice: null,
  };
}

function clone(state: GameState): GameState {
  return { ...state, save: structuredClone(state.save), ui: { ...state.ui } };
}

function levelOf(ctx: GameContext, id: string): LevelConfig | null {
  return ctx.levelsById.get(id) ?? null;
}

function tileOf(s: BattleState, tileId: number): CharTile | null {
  return s.tiles[tileId] ?? null;
}

function cellHasTile(s: BattleState, tileId: number): CellKey | null {
  for (const [key, cell] of Object.entries(s.cells)) {
    if (cell.content.kind === 'char' && cell.content.tileId === tileId) return key;
  }
  return null;
}

function heroAtCell(s: BattleState, cellKey: CellKey): number | null {
  return heroUidAt(s, cellKey);
}

function isUnlocked(level: LevelConfig, s: BattleState, cellKey: CellKey): boolean {
  return isCellOpen(level, s, cellKey);
}

function reject(s: BattleState, code: RejectCode, message: string): void {
  s.lastReject = { code, message };
}

function addTile(s: BattleState, char: string, level: 1 | 2 | 3 | 4 | 5 = 1): CharTile {
  const tile: CharTile = { tileId: s.tileSeq++, char, level, feedPoints: 0 };
  s.tiles[tile.tileId] = tile;
  s.hand.push(tile);
  return tile;
}

function removeTileEverywhere(s: BattleState, tileId: number): void {
  s.hand = s.hand.filter((t) => t.tileId !== tileId);
  for (const cell of Object.values(s.cells)) {
    if (cell.content.kind === 'char' && cell.content.tileId === tileId) cell.content = { kind: 'empty' };
  }
  delete s.tiles[tileId];
}

function equippedOwner(s: BattleState, weaponId: string): number | null {
  for (const h of Object.values(s.heroes)) if (h.weaponId === weaponId) return h.uid;
  return null;
}

function equipOwnerNames(s: BattleState, ctx: GameContext, weaponId: string): { holderName?: string; ownerName?: string } {
  const owner = equippedOwner(s, weaponId);
  const holder = owner !== null ? s.heroes[owner] : undefined;
  const weapon = ctx.weaponsById.get(weaponId);
  return {
    holderName: holder ? ctx.heroesById.get(holder.heroId)?.name : undefined,
    ownerName: weapon?.ownerHeroId ? ctx.heroesById.get(weapon.ownerHeroId)?.name : undefined,
  };
}

/** 唯一装备变更函数：DRAG(zone:'weapon') 与 EQUIP_WEAPON 共用（AC-229） */
function applyEquip(
  s: BattleState,
  ctx: GameContext,
  heroUid: number,
  weaponId: string,
): { code: RejectCode; message: string } | null {
  const hero = s.heroes[heroUid];
  const cfg = hero ? ctx.heroesById.get(hero.heroId) : undefined;
  const typeDef = cfg ? ctx.typesById.get(cfg.type) : undefined;
  const weapon = ctx.weaponsById.get(weaponId);
  if (!hero || !cfg || !typeDef || !weapon) return { code: 'TILE_NOT_FOUND', message: TEXT.invalidTile };
  const names = equipOwnerNames(s, ctx, weapon.id);
  const res = canEquip({
    hero: cfg,
    typeDef,
    weapon,
    carried: s.loadout.carried,
    equippedBy: equippedOwner(s, weapon.id),
    heroUid,
    holderName: names.holderName,
    ownerName: names.ownerName,
  });
  if (!res.ok) return { code: res.code, message: res.message };
  hero.weaponId = weapon.id;
  s.selectedWeaponId = weapon.id;
  return null;
}

/** 阵台字牌取回字匣：RECALL_TILE 与 DRAG→字匣 共用同一段代码 */
function recallTileToHand(s: BattleState, cellKey: CellKey): { code: RejectCode; message: string } | null {
  const cell = s.cells[cellKey];
  if (!cell || cell.content.kind !== 'char') return { code: 'NO_TARGET', message: TEXT.noTarget };
  if (s.hand.length >= HAND_CAP) return { code: 'HAND_FULL', message: TEXT.handFull };
  s.hand.push(s.tiles[cell.content.tileId]!);
  cell.content = { kind: 'empty' };
  return null;
}

function recipeOf(ctx: GameContext, s: BattleState): { heroId: string; chars: string[] }[] {
  return s.heroPoolIds.map((id) => ctx.heroesById.get(id)).filter(Boolean).map((h) => ({ heroId: h!.id, chars: h!.chars }));
}

function refresh(s: BattleState, ctx: GameContext, level: LevelConfig): void {
  recomputeCandidates(s, ctx, level);
  s.candidatesDirty = false;
}

function markDirty(s: BattleState): void {
  s.candidatesDirty = true;
}

function consumeTile(s: BattleState, tileId: number): void {
  removeTileEverywhere(s, tileId);
}

/** 单次字级投喂：三条入口共用 feedProgress 语义 */
function applyTileFeed(s: BattleState, targetTileId: number, sourceTileId: number): boolean {
  const target = s.tiles[targetTileId];
  const source = s.tiles[sourceTileId];
  if (!target || !source || target.tileId === source.tileId) return false;
  const res = feedTile(target, source);
  if (!res.ok) return false;
  target.level = res.levelAfter;
  target.feedPoints = res.feedPoints;
  consumeTile(s, source.tileId);
  s.stats.feeds += 1;
  s.stats.feedCount = (s.stats.feedCount ?? 0) + 1;
  s.fx.push({ kind: 'tileUp', tick: s.tick, cellKey: cellHasTile(s, target.tileId) ?? '0,0' });
  return true;
}

function applyHeroFeed(s: BattleState, uid: number, sourceTileId: number, ctx: GameContext): boolean {
  const hero = s.heroes[uid];
  const source = s.tiles[sourceTileId];
  const cfg = hero ? ctx.heroesById.get(hero.heroId) : undefined;
  if (!hero || !source || !cfg) return false;
  const res = feedHero(hero, cfg.skill, cfg.chars, source);
  if (!res.ok) return false;
  const from = hero.star;
  hero.bornStar = (hero.bornStar ?? hero.star) as 1 | 2 | 3 | 4 | 5;
  hero.starPoints = res.starPoints;
  hero.star = res.star;
  hero.prevStar = from;
  consumeTile(s, source.tileId);
  s.stats.feeds += 1;
  s.stats.feedCount = (s.stats.feedCount ?? 0) + 1;
  if (from !== hero.star) s.fx.push({ kind: 'starUp', tick: s.tick, heroUid: uid, from, to: hero.star });
  return true;
}

export function reduce(state: GameState, action: Action, ctx: GameContext): GameState {
  switch (action.type) {
    case 'GO_MENU':
      return { ...clone(state), screen: 'menu', battle: null, result: null, ui: emptyUi() };
    case 'GO_SELECT':
      return { ...clone(state), screen: 'select', battle: null, result: null, ui: emptyUi() };
    case 'GO_CODEX':
      return { ...clone(state), screen: 'codex', ui: emptyUi() };
    case 'OPEN_LOADOUT': {
      const level = levelOf(ctx, action.levelId);
      if (!level || level.index > state.save.unlockedLevels) return state;
      const next = clone(state);
      const owned = state.save.ownedWeapons;
      next.loadoutLevelId = action.levelId;
      next.loadoutDraft = next.loadoutDraft.filter((id) => owned.includes(id)).slice(0, LOADOUT_MAX);
      if (next.loadoutDraft.length === 0) next.loadoutDraft = owned.slice(0, LOADOUT_MAX);
      next.loadoutPreload = {};
      next.screen = 'loadout';
      next.ui = emptyUi();
      return next;
    }
    case 'TOGGLE_LOADOUT_WEAPON': {
      const next = clone(state);
      const res = toggleCarry(next.save.ownedWeapons, next.loadoutDraft, action.weaponId, false);
      if (!res.ok) {
        next.ui.toast = { text: res.code === 'W_SLOT_FULL' ? TEXT.weaponSlotFull : res.code === 'W_DUPLICATE' ? TEXT.weaponDuplicate : '未拥有该武器', untilTick: Date.now() + 2200 };
        return next;
      }
      next.loadoutDraft = res.carried;
      next.loadoutPreload = Object.fromEntries(Object.entries(next.loadoutPreload).filter(([, wid]) => next.loadoutDraft.includes(wid)));
      saveCarried(next.loadoutDraft);
      return next;
    }
    case 'SET_PRELOAD_WEAPON': {
      const next = clone(state);
      const level = levelOf(ctx, next.loadoutLevelId ?? '');
      if (!level) return state;
      const pool = sampleOfLevel(ctx, next.save, level).map((h) => h.id);
      if (!pool.includes(action.heroId)) return state;
      const preload = { ...next.loadoutPreload };
      if (!action.weaponId) {
        delete preload[action.heroId];
        next.loadoutPreload = preload;
        return next;
      }
      const carried = next.loadoutDraft.slice(0, LOADOUT_MAX);
      const res = validatePreload(ctx, carried, preload, action.heroId, action.weaponId);
      if (!res.ok) {
        next.ui.toast = { text: res.message ?? '预装失败', untilTick: Date.now() + 2200 };
        return next;
      }
      preload[action.heroId] = action.weaponId;
      next.loadoutPreload = preload;
      return next;
    }
    case 'CLEAR_PRELOAD': {
      const next = clone(state);
      next.loadoutPreload = {};
      return next;
    }
    case 'CONFIRM_LOADOUT':
    case 'START_LEVEL': {
      const levelId = action.type === 'CONFIRM_LOADOUT' ? action.levelId : action.levelId;
      const level = levelOf(ctx, levelId);
      if (!level) return state;
      if (level.index > state.save.unlockedLevels) return state;
      const next = clone(state);
      const carried = next.loadoutDraft.length > 0 ? next.loadoutDraft.slice(0, LOADOUT_MAX) : next.save.ownedWeapons.slice(0, LOADOUT_MAX);
      next.battle = createBattle(ctx, next.save, level, carried, next.loadoutPreload);
      next.loadoutPreload = {};
      if (!next.save.levelSeeds[level.id]) next.save.levelSeeds[level.id] = levelSeedOf(next.save, level.id);
      next.screen = 'battle';
      next.result = null;
      next.ui = emptyUi();
      refresh(next.battle, ctx, level);
      ctx.onSave(next.save);
      return next;
    }
    case 'RESTART_LEVEL': {
      const b = state.battle;
      if (!b) return state;
      const level = levelOf(ctx, b.levelId);
      if (!level) return state;
      const next = clone(state);
      next.battle = createBattle(ctx, next.save, level, b.loadout.carried, b.preload ?? {});
      next.result = null;
      next.ui = emptyUi();
      refresh(next.battle, ctx, level);
      return next;
    }
    case 'NEXT_LEVEL': {
      const b = state.battle;
      if (!b) return state;
      const level = levelOf(ctx, b.levelId);
      if (!level) return state;
      const nextLevel = ctx.levels.find((l) => l.index === level.index + 1);
      if (!nextLevel || nextLevel.index > state.save.unlockedLevels) return { ...clone(state), screen: 'select', battle: null, result: null, ui: emptyUi() };
      const next = clone(state);
      next.battle = createBattle(ctx, next.save, nextLevel, b.loadout.carried, {});
      next.screen = 'battle';
      next.result = null;
      next.ui = emptyUi();
      refresh(next.battle, ctx, nextLevel);
      return next;
    }
    case 'SIM_STEP': {
      if (!state.battle || state.ui.modal === 'result' || state.ui.modal === 'defeat') return state;
      const level = levelOf(ctx, state.battle.levelId);
      if (!level) return state;
      const next = clone(state);
      const b = next.battle!;
      stepBattle(b, ctx, level, next.save.settings.autoSkill);
      if (b.phase === 'victory') return finalizeBattle(next, ctx, level);
      if (b.pendingMerge && next.ui.modal === 'none') next.ui.modal = 'candidates';
      if (b.phase === 'defeat') {
        next.ui.modal = 'defeat';
        next.result = resultOf(next, level, false);
        return next;
      }
      return next;
    }
    case 'DRAG': {
      const b = state.battle;
      if (!b) return state;
      const level = levelOf(ctx, b.levelId);
      if (!level) return state;
      const s = structuredClone(b);
      const decision = resolveDrag(s, level, ctx, action.src, action.dst);
      if (decision.kind === 'reject') {
        reject(s, decision.code ?? 'NO_TARGET', decision.message ?? TEXT.noTarget);
        return { ...state, battle: s };
      }
      if (decision.kind === 'noop') return state;

      const src = action.src;
      const dstCell = typeof action.dst === 'string' ? action.dst : null;
      if (decision.kind === 'place') {
        if (src.zone !== 'hand' || !dstCell) return state;
        const tile = s.hand.find((t) => t.tileId === src.tileId);
        const cell = s.cells[dstCell];
        if (!tile || !cell) return state;
        s.hand = s.hand.filter((t) => t.tileId !== tile.tileId);
        cell.content = { kind: 'char', char: tile.char, tileId: tile.tileId };
      } else if (decision.kind === 'move' || decision.kind === 'swap') {
        if (src.zone !== 'cell' || !dstCell) return state;
        const a = s.cells[src.cellKey];
        const d = s.cells[dstCell];
        if (!a || !d) return state;
        const ac = a.content;
        a.content = d.content;
        d.content = ac;
        if (d.content.kind === 'hero') {
          const hero = s.heroes[d.content.heroUid];
          if (hero) hero.cellKey = dstCell;
        }
        if (a.content.kind === 'hero') {
          const hero = s.heroes[a.content.heroUid];
          if (hero) hero.cellKey = src.cellKey;
        }
        s.swapLockUntilTick = s.tick + 6;
        s.fx.push({ kind: 'swap', tick: s.tick, a: src.cellKey, b: dstCell, durationMs: 180 });
      } else if (decision.kind === 'hero-move') {
        const pair = decision.pair;
        const hero = decision.heroUid != null ? s.heroes[decision.heroUid] : undefined;
        if (!pair || !hero) return state;
        for (const key of heroCells(hero)) s.cells[key]!.content = { kind: 'empty' };
        setHeroCells(hero, pair.cells, pair.orient);
        for (const key of pair.cells) s.cells[key]!.content = { kind: 'hero', heroUid: hero.uid };
        s.swapLockUntilTick = s.tick + 6;
        s.fx.push({ kind: 'swap', tick: s.tick, a: src.zone === 'cell' ? src.cellKey : pair.anchor, b: pair.anchor, durationMs: 180 });
      } else if (decision.kind === 'hero-swap') {
        const a = decision.heroUid != null ? s.heroes[decision.heroUid] : undefined;
        const other = decision.otherUid != null ? s.heroes[decision.otherUid] : undefined;
        if (!a || !other) return state;
        const aCells = [...heroCells(a)] as CellKey[];
        const bCells = [...heroCells(other)] as CellKey[];
        const aOrient = a.orient ?? 'h';
        const bOrient = other.orient ?? 'h';
        if (aCells.length === 2 && bCells.length === 2) {
          for (const key of [...aCells, ...bCells]) s.cells[key]!.content = { kind: 'empty' };
          setHeroCells(a, bCells as [CellKey, CellKey], bOrient);
          setHeroCells(other, aCells as [CellKey, CellKey], aOrient);
          for (const key of heroCells(a)) s.cells[key]!.content = { kind: 'hero', heroUid: a.uid };
          for (const key of heroCells(other)) s.cells[key]!.content = { kind: 'hero', heroUid: other.uid };
        } else {
          // 退化态（旧夹具的单格英雄）：逐格互换
          const ac = s.cells[aCells[0]!]!.content;
          s.cells[aCells[0]!]!.content = s.cells[bCells[0]!]!.content;
          s.cells[bCells[0]!]!.content = ac;
          a.cellKey = bCells[0]!;
          other.cellKey = aCells[0]!;
        }
        s.swapLockUntilTick = s.tick + 6;
        s.fx.push({ kind: 'swap', tick: s.tick, a: heroCells(a)[0]!, b: heroCells(other)[0]!, durationMs: 180 });
      } else if (decision.kind === 'equip-weapon') {
        const weaponId = src.zone === 'weapon' ? src.weaponId : null;
        if (!weaponId || decision.heroUid == null) return state;
        const fail = applyEquip(s, ctx, decision.heroUid, weaponId);
        if (fail) {
          reject(s, fail.code, fail.message);
          return { ...state, battle: s };
        }
      } else if (decision.kind === 'recall') {
        if (src.zone !== 'cell') return state;
        const fail = recallTileToHand(s, src.cellKey);
        if (fail) {
          reject(s, fail.code, fail.message);
          return { ...state, battle: s };
        }
      } else if (decision.kind === 'feed-tile') {
        if (!dstCell) return state;
        const dstContent = s.cells[dstCell]?.content;
        if (dstContent?.kind !== 'char') return state;
        const sourceTileId = src.zone === 'hand' ? src.tileId : (src.zone === 'cell' && s.cells[src.cellKey]?.content.kind === 'char' ? (s.cells[src.cellKey]!.content as { tileId: number }).tileId : -1);
        if (!applyTileFeed(s, dstContent.tileId, sourceTileId)) {
          reject(s, 'NO_MATERIAL', TEXT.noMaterial);
          return { ...state, battle: s };
        }
      } else if (decision.kind === 'feed-hero') {
        if (!dstCell) return state;
        const dstContent = s.cells[dstCell]?.content;
        if (dstContent?.kind !== 'hero') return state;
        const sourceTileId = src.zone === 'hand' ? src.tileId : (src.zone === 'cell' && s.cells[src.cellKey]?.content.kind === 'char' ? (s.cells[src.cellKey]!.content as { tileId: number }).tileId : -1);
        if (!applyHeroFeed(s, dstContent.heroUid, sourceTileId, ctx)) {
          reject(s, 'NO_MATERIAL', TEXT.noMaterial);
          return { ...state, battle: s };
        }
      }
      markDirty(s);
      refresh(s, ctx, level);
      return { ...state, battle: s };
    }
    case 'FEED_ALL': {
      const b = state.battle;
      if (!b) return state;
      const level = levelOf(ctx, b.levelId);
      if (!level) return state;
      const s = structuredClone(b);
      let targetTileId = -1;
      let targetUid = -1;
      let chars: string[] = [];
      if (action.target.kind === 'hero') {
        targetUid = action.target.uid;
        const hero = s.heroes[targetUid];
        const cfg = hero ? ctx.heroesById.get(hero.heroId) : undefined;
        if (!hero || !cfg) return state;
        if (hero.star >= 5) { reject(s, 'STAR_CAP', TEXT.starCap); return { ...state, battle: s }; }
        chars = cfg.chars;
      } else {
        targetTileId = action.target.tileId;
        const tile = s.tiles[targetTileId];
        if (!tile) return state;
        if (tile.level >= 5) { reject(s, 'TILE_LEVEL_CAP', TEXT.tileLevelCap); return { ...state, battle: s }; }
        chars = [tile.char];
      }
      const candidates = [...s.hand, ...Object.values(s.cells).filter((c) => c.content.kind === 'char').map((c) => s.tiles[(c.content as { tileId: number }).tileId]!)]
        .filter((t) => t && chars.includes(t.char) && t.tileId !== targetTileId)
        .sort((a, b) => a.level - b.level || a.tileId - b.tileId);
      let n = 0;
      for (const src of candidates) {
        const ok = action.target.kind === 'hero' ? applyHeroFeed(s, targetUid, src.tileId, ctx) : applyTileFeed(s, targetTileId, src.tileId);
        if (ok) n += 1;
        const cap = action.target.kind === 'hero' ? (s.heroes[targetUid]?.star ?? 0) >= 5 : (s.tiles[targetTileId]?.level ?? 0) >= 5;
        if (cap) break;
      }
      if (n === 0) {
        reject(s, 'NO_MATERIAL', TEXT.noMaterial);
        return { ...state, battle: s };
      }
      s.fx.push({ kind: 'feedBulk', tick: s.tick, count: n });
      markDirty(s);
      refresh(s, ctx, level);
      return { ...state, battle: s };
    }
    case 'PLACE_TILE': {
      const b = state.battle;
      if (!b) return state;
      const level = levelOf(ctx, b.levelId);
      if (!level) return state;
      const s = structuredClone(b);
      const tile = s.hand.find((t) => t.tileId === action.tileId);
      if (!tile) { reject(s, 'TILE_NOT_FOUND', TEXT.invalidTile); return { ...state, battle: s }; }
      // v7：放置合法性唯一入口（无字兵上限；满格异字 → BOARD_FULL）
      const check = canPlaceTile(s, level, ctx, tile, action.targetCell);
      if (!check.ok) { reject(s, check.code, check.message); return { ...state, battle: s }; }
      const cell = s.cells[action.targetCell]!;
      if (check.effect === 'place') {
        s.hand = s.hand.filter((t) => t.tileId !== tile.tileId);
        cell.content = { kind: 'char', char: tile.char, tileId: tile.tileId };
        markDirty(s);
        refresh(s, ctx, level);
        return { ...state, battle: s };
      }
      {
        const dstContent = cell.content;
        if (dstContent.kind !== 'char') { reject(s, 'OCCUPIED', TEXT.occupied); return { ...state, battle: s }; }
        const resident = s.tiles[dstContent.tileId];
        if (!resident) { reject(s, 'TILE_NOT_FOUND', TEXT.invalidTile); return { ...state, battle: s }; }
        // v5：字匣落阵台同字 = 投喂（按点数），与拖放/一键投入共用 applyTileFeed
        if (!applyTileFeed(s, resident.tileId, tile.tileId)) {
          reject(s, resident.level >= 5 ? 'TILE_LEVEL_CAP' : 'NO_MATERIAL', resident.level >= 5 ? TEXT.tileLevelCap : TEXT.noMaterial);
          return { ...state, battle: s };
        }
        markDirty(s);
        refresh(s, ctx, level);
        return { ...state, battle: s };
      }
    }
    case 'MOVE_TILE': {
      const b = state.battle;
      if (!b) return state;
      const level = levelOf(ctx, b.levelId);
      if (!level) return state;
      const s = structuredClone(b);
      const from = s.cells[action.from];
      const to = s.cells[action.to];
      if (!from || !to) return { ...state, battle: s };
      if (!isUnlocked(level, s, action.to)) { reject(s, 'CELL_LOCKED', TEXT.cellLocked); return { ...state, battle: s }; }
      if (s.tick < to.sealedUntilTick) { reject(s, 'OCCUPIED', '该格被封印'); return { ...state, battle: s }; }
      if (from.content.kind !== 'char') return state;
      if (to.content.kind === 'hero') { reject(s, 'OCCUPIED', TEXT.targetHero); return { ...state, battle: s }; }
      if (to.content.kind === 'empty') {
        to.content = from.content;
        from.content = { kind: 'empty' };
        markDirty(s);
        refresh(s, ctx, level);
        return { ...state, battle: s };
      }
      if (to.content.kind === 'char') {
        const a = s.tiles[from.content.tileId];
        const bb = s.tiles[to.content.tileId];
        if (!a || !bb) return state;
        if (a.char !== bb.char) { reject(s, 'OCCUPIED', TEXT.occupied); return { ...state, battle: s }; }
        // v5：阵台同字拖放 = 投喂（按点数），不再要求同级
        if (!applyTileFeed(s, bb.tileId, a.tileId)) {
          reject(s, bb.level >= 5 ? 'TILE_LEVEL_CAP' : 'NO_MATERIAL', bb.level >= 5 ? TEXT.tileLevelCap : TEXT.noMaterial);
          return { ...state, battle: s };
        }
        from.content = { kind: 'empty' };
        markDirty(s);
        refresh(s, ctx, level);
        return { ...state, battle: s };
      }
      return state;
    }
    case 'RECALL_TILE': {
      const b = state.battle;
      if (!b) return state;
      const level = levelOf(ctx, b.levelId);
      if (!level) return state;
      const s = structuredClone(b);
      const fail = recallTileToHand(s, action.cellKey);
      if (fail) {
        reject(s, fail.code, fail.message);
        return { ...state, battle: s };
      }
      markDirty(s);
      refresh(s, ctx, level);
      return { ...state, battle: s };
    }
    case 'UNLOCK_CELL': {
      const b = state.battle;
      if (!b) return state;
      const level = levelOf(ctx, b.levelId);
      if (!level) return state;
      const s = structuredClone(b);
      const check = canUnlockCell(level, s, action.cellKey, ctx.seals.maxPerLevel);
      if (!check.ok) {
        reject(s, check.code ?? 'SEAL_NOT_ADJACENT', check.message ?? TEXT.sealNotAdjacent);
        return { ...state, battle: s };
      }
      s.sealUnlocked.push(action.cellKey);
      s.seals = Math.max(0, s.seals - 1);
      s.fx.push({ kind: 'sealUnlock', tick: s.tick, cellKey: action.cellKey });
      markDirty(s);
      refresh(s, ctx, level);
      return { ...state, battle: s };
    }
    case 'UNLOCK_NEAREST': {
      const b = state.battle;
      if (!b) return state;
      const level = levelOf(ctx, b.levelId);
      if (!level) return state;
      const s = structuredClone(b);
      if (s.seals <= 0) { reject(s, 'SEAL_NONE', TEXT.sealNone); return { ...state, battle: s }; }
      const key = nearestSealCandidate(level, s, ctx.coverage(level).cells);
      if (!key) { reject(s, 'SEAL_NOT_ADJACENT', TEXT.sealNoCandidate); return { ...state, battle: s }; }
      const check = canUnlockCell(level, s, key, ctx.seals.maxPerLevel);
      if (!check.ok) { reject(s, check.code ?? 'SEAL_NOT_ADJACENT', check.message ?? TEXT.sealNotAdjacent); return { ...state, battle: s }; }
      s.sealUnlocked.push(key);
      s.seals = Math.max(0, s.seals - 1);
      s.fx.push({ kind: 'sealUnlock', tick: s.tick, cellKey: key });
      markDirty(s);
      refresh(s, ctx, level);
      return { ...state, battle: s };
    }
    case 'MOVE_HERO': {
      const b = state.battle;
      if (!b) return state;
      const level = levelOf(ctx, b.levelId);
      if (!level) return state;
      const s = structuredClone(b);
      const hero = s.heroes[action.heroUid];
      const to = s.cells[action.targetCell];
      if (!hero || !to) return state;
      if (!isUnlocked(level, s, action.targetCell)) { reject(s, 'CELL_LOCKED', TEXT.cellLocked); return { ...state, battle: s }; }
      const cells = heroCells(hero);
      if (cells.length < 2) {
        // 退化态：单格英雄沿用 v5 行为
        if (to.content.kind !== 'empty') { reject(s, 'OCCUPIED', TEXT.occupied); return { ...state, battle: s }; }
        s.cells[hero.cellKey]!.content = { kind: 'empty' };
        to.content = { kind: 'hero', heroUid: hero.uid };
        hero.cellKey = action.targetCell;
        return { ...state, battle: s };
      }
      const pair = resolveHeroPair(s, level, hero, hero.anchor ?? cells[0]!, action.targetCell);
      if (!pair) { reject(s, 'HERO_PAIR_BLOCKED', TEXT.heroPairBlocked); return { ...state, battle: s }; }
      for (const key of cells) s.cells[key]!.content = { kind: 'empty' };
      setHeroCells(hero, pair.cells, pair.orient);
      for (const key of pair.cells) s.cells[key]!.content = { kind: 'hero', heroUid: hero.uid };
      return { ...state, battle: s };
    }
    case 'FEED_TILE': {
      const b = state.battle;
      if (!b) return state;
      const level = levelOf(ctx, b.levelId);
      if (!level) return state;
      const s = structuredClone(b);
      const target = s.tiles[action.targetTileId];
      const source = s.tiles[action.sourceTileId];
      if (!target || !source || target.tileId === source.tileId) return state;
      if (!applyTileFeed(s, target.tileId, source.tileId)) {
        const code = target.char !== source.char ? 'TILE_LEVEL_MISMATCH' : target.level >= 5 ? 'TILE_LEVEL_CAP' : 'NO_MATERIAL';
        reject(s, code, code === 'TILE_LEVEL_MISMATCH' ? '需同字才能投喂' : code === 'TILE_LEVEL_CAP' ? TEXT.tileLevelCap : TEXT.noMaterial);
        return { ...state, battle: s };
      }
      markDirty(s);
      refresh(s, ctx, level);
      return { ...state, battle: s };
    }
    case 'CHOOSE_CANDIDATE': {
      const b = state.battle;
      if (!b) return state;
      const level = levelOf(ctx, b.levelId);
      if (!level) return state;
      const s = structuredClone(b);
      const cand = s.candidates.find((c) => c.heroId === action.heroId);
      if (!cand) { reject(s, 'MERGE_STALE', TEXT.mergeStale); return { ...state, battle: s }; }
      // v6：只要求落位两格「已开放、未封印、不是别的英雄」——两格上仍躺着配方字，落位前才释放
      const stale = cand.spawnCells.some((k) => {
        const cell = s.cells[k];
        return !isUnlocked(level, s, k) || s.tick < (cell?.sealedUntilTick ?? 0) || cell?.content.kind === 'hero';
      });
      if (stale) {
        reject(s, 'MERGE_STALE', TEXT.mergeStale);
        return { ...state, battle: s };
      }
      const heroCfg = ctx.heroesById.get(action.heroId);
      if (!heroCfg) return state;
      const levels: number[] = [];
      for (const key of cand.cells) {
        const cell = s.cells[key];
        if (cell?.content.kind === 'char') {
          levels.push(s.tiles[cell.content.tileId]?.level ?? 1);
          delete s.tiles[cell.content.tileId];
          cell.content = { kind: 'empty' };
        }
      }
      const star = starOf(levels.map((lv) => ({ level: lv as 1 | 2 | 3 | 4 | 5 })));
      const uid = s.uidSeq++;
      const pair = cand.spawnCells;
      s.heroes[uid] = {
        uid,
        heroId: action.heroId,
        cellKey: cand.spawnAnchor,
        cells: [pair[0], pair[1]],
        anchor: cand.spawnAnchor,
        orient: cand.orient,
        star,
        weaponId: null,
        energy: 0,
        cooldownTicks: 0,
        buffs: [],
        passiveStacks: 0,
        attackCount: 0,
        blockCooldownTicks: 0,
        regenTicks: 0,
        prevStar: star,
        stopUntilTick: 0,
        bornStar: star,
        starPoints: 0,
        lastSkillTick: -120,
      };
      for (const key of pair) s.cells[key]!.content = { kind: 'hero', heroUid: uid };
      // v7 武预装：合成瞬间自动装备；条件失效则空手 + toast，不阻塞合成
      const pre = applyPreloadAtMerge(s, s.heroes[uid]!, ctx);
      const preMsg = preloadFailToast(pre);
      s.stats.merges += 1;
      s.noProgressDraws = 0;
      s.fx.push({ kind: 'merge', tick: s.tick, cells: cand.cells, heroUid: uid });
      s.candidates = [];
      s.pendingMerge = null;
      if (!state.save.obtainedHeroes.includes(heroCfg.id)) {
        const next = clone(state);
        next.save.obtainedHeroes.push(heroCfg.id);
        next.battle = s;
        markDirty(s);
        refresh(s, ctx, level);
        next.ui.modal = next.ui.modal === 'candidates' ? 'none' : next.ui.modal;
        if (preMsg) next.ui.toast = { text: preMsg, untilTick: Date.now() + 2600 };
        ctx.onSave(next.save);
        return next;
      }
      markDirty(s);
      refresh(s, ctx, level);
      const next = { ...state, battle: s, ui: { ...state.ui } };
      if (next.ui.modal === 'candidates') next.ui.modal = 'none';
      if (preMsg) next.ui.toast = { text: preMsg, untilTick: Date.now() + 2600 };
      return next;
    }
    case 'DRAW': {
      const b = state.battle;
      if (!b) return state;
      const level = levelOf(ctx, b.levelId);
      if (!level) return state;
      const s = structuredClone(b);
      const charges = drawCharges(s.killCount, s.drawsUsed);
      if (charges <= 0) { reject(s, 'DRAW_NO_CHARGE', TEXT.drawNoCharge); return { ...state, battle: s }; }
      if (s.hand.length + 6 > HAND_CAP) { reject(s, 'HAND_FULL', TEXT.handFull); return { ...state, battle: s }; }
      const recipes = recipeOf(ctx, s);
      const res = drawBatch(s.drawRngState, heroCharPool(recipes), ctx.soldierPoolFor(level), {
        drawsUsed: s.drawsUsed,
        noProgressDraws: s.noProgressDraws,
        boardChars: new Set([...s.hand.map((t) => t.char), ...Object.values(s.cells).filter((c) => c.content.kind === 'char').map((c) => (c.content as { char: string }).char)]),
        recipes,
      });
      s.drawRngState = res.rngState;
      for (const ch of res.batch) if (s.hand.length < HAND_CAP) addTile(s, ch);
      s.drawsUsed += 1;
      s.stats.draws += 1;
      s.drawCharges = drawCharges(s.killCount, s.drawsUsed);
      s.noProgressDraws += 1;
      markDirty(s);
      refresh(s, ctx, level);
      return { ...state, battle: s };
    }
    case 'EMERGENCY_DRAW': {
      const b = state.battle;
      if (!b) return state;
      const level = levelOf(ctx, b.levelId);
      if (!level) return state;
      const s = structuredClone(b);
      if (s.emergencyDrawUsed >= EMERGENCY_DRAW_MAX) { reject(s, 'EMERGENCY_CAP', TEXT.emergencyCap); return { ...state, battle: s }; }
      if (s.gold < EMERGENCY_DRAW_COST) { reject(s, 'NO_GOLD', TEXT.noGold); return { ...state, battle: s }; }
      if (s.hand.length + 6 > HAND_CAP) { reject(s, 'HAND_FULL', TEXT.handFull); return { ...state, battle: s }; }
      s.gold -= EMERGENCY_DRAW_COST;
      s.emergencyDrawUsed += 1;
      const recipes = recipeOf(ctx, s);
      // AC-83：紧急祈字一次 +6 张（与普通祈字同批次，不翻倍）
      const res = drawBatch(s.drawRngState, heroCharPool(recipes), ctx.soldierPoolFor(level), {
        drawsUsed: s.drawsUsed,
        noProgressDraws: s.noProgressDraws,
        boardChars: new Set(s.hand.map((t) => t.char)),
        recipes,
      });
      s.drawRngState = res.rngState;
      for (const ch of res.batch) if (s.hand.length < HAND_CAP) addTile(s, ch);
      s.drawsUsed += 1;
      s.stats.draws += 1;
      s.drawCharges = drawCharges(s.killCount, s.drawsUsed);
      markDirty(s);
      refresh(s, ctx, level);
      return { ...state, battle: s };
    }
    case 'SHUFFLE_HAND': {
      const b = state.battle;
      if (!b) return state;
      const level = levelOf(ctx, b.levelId);
      if (!level) return state;
      const s = structuredClone(b);
      if (s.hand.length === 0) { reject(s, 'NO_TARGET', TEXT.noCandidate); return { ...state, battle: s }; }
      if (s.gold < SHUFFLE_COST) { reject(s, 'NO_GOLD', TEXT.noGold); return { ...state, battle: s }; }
      s.gold -= SHUFFLE_COST;
      const recipes = recipeOf(ctx, s);
      const res = reshuffleChars(s.drawRngState, s.hand.map((t) => t.char), heroCharPool(recipes), ctx.soldierPoolFor(level));
      s.drawRngState = res.rngState;
      s.hand.forEach((t, i) => {
        const ch = res.batch[i] ?? t.char;
        t.char = ch;
        s.tiles[t.tileId] = t;
      });
      markDirty(s);
      refresh(s, ctx, level);
      return { ...state, battle: s };
    }
    case 'EXPAND_BOARD': {
      const b = state.battle;
      if (!b) return state;
      const level = levelOf(ctx, b.levelId);
      if (!level) return state;
      const s = structuredClone(b);
      if (s.expandStage >= level.expansions.length) { reject(s, 'MAX_EXPAND', TEXT.maxExpand); return { ...state, battle: s }; }
      const cost = expandCost(level, s.expandStage) ?? 0;
      if (s.gold < cost) { reject(s, 'NO_GOLD', TEXT.noGold); return { ...state, battle: s }; }
      s.gold -= cost;
      // v4 AC-163：按 unlockOrder 批量开，跳过已被镇字提前开掉的格，两条路径互不覆盖
      let gained = 0;
      const add = expandGain(level, s.expandStage);
      while (gained < add && s.unlockedCount < level.capacity) {
        const cell = level.unlockOrder[s.unlockedCount];
        s.unlockedCount += 1;
        if (cell && !s.sealUnlocked.includes(`${cell[0]},${cell[1]}`)) gained += 1;
      }
      s.expandStage += 1;
      markDirty(s);
      refresh(s, ctx, level);
      return { ...state, battle: s };
    }
    case 'MELT_TILE': {
      const b = state.battle;
      if (!b) return state;
      const level = levelOf(ctx, b.levelId);
      if (!level) return state;
      const s = structuredClone(b);
      const tile = tileOf(s, action.tileId);
      if (!tile) { reject(s, 'TILE_NOT_FOUND', TEXT.invalidTile); return { ...state, battle: s }; }
      // v4 DV-140：熔字只能从字匣发起；阵台字兵须先拖回字匣
      if (!s.hand.some((t) => t.tileId === action.tileId)) {
        reject(s, 'MELT_BOARD_ONLY', TEXT.meltBoardOnly);
        return { ...state, battle: s };
      }
      removeTileEverywhere(s, action.tileId);
      s.gold += MELT_GOLD;
      s.stats.goldEarned += MELT_GOLD;
      markDirty(s);
      refresh(s, ctx, level);
      return { ...state, battle: s };
    }
    case 'MELT_SOLDIER': {
      const b = state.battle;
      if (!b) return state;
      const level = levelOf(ctx, b.levelId);
      if (!level) return state;
      const s = structuredClone(b);
      const res = meltSoldierOnBoard(s, ctx, level, action.tileId);
      if (!res.ok) { reject(s, res.code ?? 'TILE_NOT_FOUND', res.message ?? TEXT.invalidTile); return { ...state, battle: s }; }
      markDirty(s);
      refresh(s, ctx, level);
      return { ...state, battle: s };
    }
    case 'MELT_LOWEST_SOLDIERS': {
      const b = state.battle;
      if (!b) return state;
      const level = levelOf(ctx, b.levelId);
      if (!level) return state;
      const s = structuredClone(b);
      // 选择集：阵台字兵，等级升序 → tileId 升序（确定性，可复现）
      const picks: { tileId: number; level: number }[] = [];
      for (const cell of Object.values(s.cells)) {
        if (cell.content.kind !== 'char') continue;
        const tile = s.tiles[cell.content.tileId];
        if (!tile || !isSoldierChar(ctx, level, tile.char)) continue;
        picks.push({ tileId: tile.tileId, level: tile.level });
      }
      picks.sort((a, c) => a.level - c.level || a.tileId - c.tileId);
      const take = picks.slice(0, Math.max(0, action.count ?? 2));
      if (take.length === 0) { reject(s, 'NO_TARGET', TEXT.noTarget); return { ...state, battle: s }; }
      for (const p of take) {
        const res = meltSoldierOnBoard(s, ctx, level, p.tileId);
        if (!res.ok) { reject(s, res.code ?? 'TILE_NOT_FOUND', res.message ?? TEXT.invalidTile); return { ...state, battle: s }; }
      }
      markDirty(s);
      refresh(s, ctx, level);
      return { ...state, battle: s };
    }
    case 'EQUIP_WEAPON': {
      const b = state.battle;
      if (!b) return state;
      const level = levelOf(ctx, b.levelId);
      if (!level) return state;
      const s = structuredClone(b);
      if (!s.heroes[action.heroUid]) return state;
      const fail = applyEquip(s, ctx, action.heroUid, action.weaponId);
      if (fail) { reject(s, fail.code, fail.message); return { ...state, battle: s }; }
      return { ...state, battle: s };
    }
    case 'UNEQUIP_WEAPON': {
      const b = state.battle;
      if (!b) return state;
      const s = structuredClone(b);
      const hero = s.heroes[action.heroUid];
      if (!hero) return state;
      hero.weaponId = null;
      return { ...state, battle: s };
    }
    case 'CAST_SKILL': {
      const b = state.battle;
      if (!b) return state;
      const level = levelOf(ctx, b.levelId);
      if (!level) return state;
      const s = structuredClone(b);
      const hero = s.heroes[action.heroUid];
      if (!hero) return state;
      const ok = castHeroSkill(s, hero, { ctx, level });
      if (!ok) reject(s, 'NO_TARGET', TEXT.noTarget);
      return { ...state, battle: s };
    }
    case 'SELECT_TILE':
      return { ...state, battle: state.battle ? { ...state.battle, selectedTileId: action.tileId } : null };
    case 'SELECT_HERO':
      return { ...state, battle: state.battle ? { ...state.battle, selectedHeroUid: action.heroUid } : null };
    case 'OPEN_HERO_DETAIL': {
      const next = clone(state);
      next.ui.modal = 'heroDetail';
      next.ui.detailHeroUid = action.heroUid;
      return next;
    }
    case 'OPEN_WEAPON_PICKER': {
      const next = clone(state);
      next.ui.modal = 'weaponPicker';
      next.ui.detailHeroUid = action.heroUid;
      return next;
    }
    case 'CLOSE_MODAL': {
      const next = clone(state);
      next.ui.modal = 'none';
      next.ui.detailHeroUid = null;
      next.battle = state.battle ? { ...state.battle, pendingMerge: null } : null;
      return next;
    }
    case 'COMMIT_MERGE': {
      const next = clone(state);
      next.ui.modal = 'none';
      if (next.battle) next.battle = { ...next.battle, pendingMerge: null };
      return next;
    }
    case 'SET_EFFECT': {
      const next = clone(state);
      next.save.settings.effect = action.value;
      ctx.onSave(next.save);
      return next;
    }
    case 'TOAST': {
      const next = clone(state);
      next.ui.toast = { text: action.text, untilTick: Date.now() + action.ticks * 16 };
      return next;
    }
    case 'SET_EMERGENCY_DRAW': {
      const next = clone(state);
      next.save.settings.emergencyDraw = action.value;
      ctx.onSave(next.save);
      return next;
    }
    case 'SET_MATCH_SELECTION': {
      if (!state.battle) return state;
      const level = levelOf(ctx, state.battle.levelId);
      if (!level) return state;
      const s = structuredClone(state.battle);
      s.matchSelection = action.cells.slice();
      markDirty(s);
      refresh(s, ctx, level);
      return { ...state, battle: s };
    }
    case 'SET_AUTO_SKILL': {
      const next = clone(state);
      next.save.settings.autoSkill = action.value;
      ctx.onSave(next.save);
      return next;
    }
    case 'SET_SPEED':
      return { ...state, speed: action.value };
    case 'RECOMMEND_LOADOUT': {
      const next = clone(state);
      const level = next.loadoutLevelId ? levelOf(ctx, next.loadoutLevelId) : null;
      const heroes = level ? ctx.heroesForLevel(level, next.save.levelSeeds[level.id] ?? levelSeedOf(next.save, level.id)) : [];
      next.loadoutDraft = recommendLoadout({
        levelHeroes: heroes.map((x) => ({ type: x.type })),
        weapons: ctx.weapons,
        owned: next.save.ownedWeapons,
        classOfType: Object.fromEntries(ctx.types.map((t) => [t.id, t.weaponClasses])),
      });
      saveCarried(next.loadoutDraft);
      return next;
    }
    case 'RESET_SAVE': {
      const fresh = resetSave();
      fresh.ownedWeapons = [...ctx.initialWeaponIds];
      ctx.onSave(fresh);
      return { ...createGameState(ctx, fresh), unlockNotice: '存档已重置' };
    }
    default:
      return state;
  }
}

function resultOf(state: GameState, level: LevelConfig, win: boolean): BattleResult {
  const b = state.battle!;
  return {
    levelId: level.id,
    win,
    stars: win ? starsForQi(b.qi, level.starThresholds.twoStarQi) : 1,
    goldEarned: b.stats.goldEarned,
    kills: b.stats.kills,
    leaks: b.stats.leaks,
    draws: b.stats.draws,
    merges: b.stats.merges,
    upgrades: b.stats.upgrades,
    soldierKills: b.stats.soldierKills,
    soldierDamage: b.stats.soldierDamage,
    durationTicks: b.stats.elapsedTicks,
    firstClear: win && !state.save.clearedLevels.includes(level.index),
    firstClearWeaponId: null,
    unlockedLevel: state.save.unlockedLevels,
  };
}

/**
 * 首通掉落：每关首通必得 1 件未持有通用武器（重复通关不掉）。
 * 优先取掉落表里 `unlockLevel === 本关` 的那件；表里缺该关时按解锁顺序补发最早未持有件，
 * 保证「首通必得 1 件」不会因数据缺行而静默为空。
 */
function firstClearDrop(ctx: GameContext, level: LevelConfig, owned: readonly string[]): string | null {
  const pool = ctx.weapons
    .filter((w) => w.kind === 'generic' && w.unlockLevel != null && !owned.includes(w.id))
    .sort((a, c) => (a.unlockLevel as number) - (c.unlockLevel as number) || a.id.localeCompare(c.id));
  const exact = pool.find((w) => w.unlockLevel === level.index);
  return exact?.id ?? pool[0]?.id ?? null;
}

function finalizeBattle(state: GameState, ctx: GameContext, level: LevelConfig): GameState {
  const next = clone(state);
  const b = next.battle!;
  const firstClear = !next.save.clearedLevels.includes(level.index);
  const result = resultOf(next, level, true);
  if (firstClear) {
    const dropId = firstClearDrop(ctx, level, next.save.ownedWeapons);
    if (dropId) {
      next.save.ownedWeapons.push(dropId);
      result.firstClearWeaponId = dropId;
    }
    next.save.clearedLevels.push(level.index);
    next.save.totals.clears += 1;
    if (level.index % 4 === 0 && !next.save.chapterCleared.includes(level.chapter)) next.save.chapterCleared.push(level.chapter);
    for (const id of b.heroPoolIds) if (!next.save.obtainedHeroes.includes(id)) next.save.obtainedHeroes.push(id);
    next.save.unlockedLevels = Math.max(next.save.unlockedLevels, Math.min(20, level.index + 1));
    result.unlockedLevel = next.save.unlockedLevels;
    next.unlockNotice = level.index < 20 ? `第 ${level.index + 1} 关已解锁` : '全部关卡已通关';
  }
  next.save.levelStars[level.id] = Math.max(next.save.levelStars[level.id] ?? 0, result.stars) as 0 | 1 | 2;
  next.save.totals.kills += b.stats.kills;
  next.save.totals.draws += b.stats.draws;
  next.result = result;
  next.ui.modal = 'result';
  ctx.onSave(next.save);
  return next;
}

