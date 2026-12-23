/** 开局：抽样英雄、铺阵台、发初始 6 张字牌（AC-57 / §3.11） */
import type { BattleState, CellKey, CellState, CharTile, LevelConfig, SaveData } from '../config/types';
import type { GameContext } from '../config/index';
import { HAND_CAP, OPENING_HAND, QI_INIT } from '../config/constants';
import { hash32, sampleHeroes } from '../rules/sampling';
import { drawBatch, heroCharPool } from '../rules/draw';
import { buildRecipeIndex } from '../rules/recipe';

export function levelSeedOf(save: SaveData, levelId: string): number {
  return save.levelSeeds[levelId] ?? hash32(save.saveSeed, levelId);
}

export function createBattle(ctx: GameContext, save: SaveData, level: LevelConfig, carried: string[], preload: Record<string, string> = {}): BattleState {
  const seed = levelSeedOf(save, level.id);
  const heroes = sampleHeroes(level, ctx.heroes, seed);
  const recipes = heroes.map((h) => ({ heroId: h.id, chars: h.chars }));
  void buildRecipeIndex(heroes);

  const cells: Record<CellKey, CellState> = {};
  for (const [col, row] of level.buildable) {
    const key = `${col},${row}`;
    cells[key] = { key, col, row, content: { kind: 'empty' }, sealedUntilTick: 0 };
  }

  let tileSeq = 1;
  const tiles: Record<number, CharTile> = {};
  const hand: CharTile[] = [];
  let drawRngState = hash32(seed, 'draw');
  const normalPool = ctx.soldierPoolFor(level);
  const opening = drawBatch(drawRngState, heroCharPool(recipes), normalPool, {
    drawsUsed: 0,
    noProgressDraws: 0,
    boardChars: new Set(),
    recipes,
  });
  drawRngState = opening.rngState;
  for (const ch of opening.batch.slice(0, Math.min(OPENING_HAND, HAND_CAP))) {
    const tile: CharTile = { tileId: tileSeq++, char: ch, level: 1, feedPoints: 0 };
    hand.push(tile);
    tiles[tile.tileId] = tile;
  }
  // 开局保底：至少凑出两名短配方英雄，避免「无击杀 → 无祈字 → 死局」
  const short = recipes.filter((r) => r.chars.length === 2).slice(0, 2);
  const chosen = short.length >= 2 ? short : recipes.slice().sort((a, b) => a.chars.length - b.chars.length).slice(0, 1);
  const forced: string[] = [];
  for (const r of chosen) forced.push(...r.chars);
  if (forced.length > 0) {
    for (let i = 0; i < hand.length; i++) {
      const tile = hand[i];
      if (!tile) continue;
      const ch = forced[i];
      if (ch) { tile.char = ch; tiles[tile.tileId] = tile; }
    }
  }
  // v4 教学保底（DV-145）：关 1 开局 6 字中至少 2 张普通字，演示「普通字=字兵可攻击」
  if (level.index === 1 && normalPool.length > 0) {
    let normal = hand.filter((t) => normalPool.includes(t.char)).length;
    for (let i = hand.length - 1; i >= forced.length && normal < 2; i--) {
      const tile = hand[i];
      if (!tile || normalPool.includes(tile.char)) continue;
      const ch = normalPool[normal % normalPool.length]!;
      tile.char = ch;
      tiles[tile.tileId] = tile;
      normal += 1;
    }
  }

  return {
    levelId: level.id,
    phase: 'prep',
    tick: 0,
    qi: QI_INIT,
    gold: 0,
    waveIndex: 1,
    prepTicksLeft: (level.waves[0]?.prepSec ?? 3) * 30,
    killCount: 0,
    drawCharges: 0,
    drawsUsed: 0,
    noProgressDraws: 0,
    emergencyDrawUsed: 0,
    hand,
    cells,
    heroes: {},
    enemies: [],
    loadout: { locked: true, carried: carried.slice(0, 6) },
    preload: { ...preload },
    spawnQueue: [],
    drawRngState,
    combatRngState: hash32(seed, 'combat'),
    candidates: [],
    candidatesDirty: true,
    boardSignature: '',
    selectedTileId: null,
    selectedHeroUid: null,
    selectedWeaponId: null,
    pendingMerge: null,
    stats: { goldEarned: 0, damageDealt: 0, merges: 0, upgrades: 0, feeds: 0, kills: 0, leaks: 0, draws: 0, elapsedTicks: 0, soldierKills: 0, soldierDamage: 0, feedCount: 0, skillCasts: 0, effectThrottled: 0, knockbackApplied: 0, controlImmune: 0 },
    fx: [],
    lastReject: null,
    tileSeq,
    uidSeq: 1,
    tiles,
    unlockedCount: level.initialUnlocked,
    expandStage: 0,
    matchSelection: [],
    heroPoolIds: heroes.map((h) => h.id),
    sealUnlocked: [],
    seals: 0,
    sealsEarned: 0,
    sealPity: 0,
    soldierCooldowns: {},
    swapLockUntilTick: 0,
  };
}

export function levelHeroIds(level: LevelConfig, ctx: GameContext, save: SaveData): string[] {
  return sampleHeroes(level, ctx.heroes, levelSeedOf(save, level.id)).map((h) => h.id);
}
