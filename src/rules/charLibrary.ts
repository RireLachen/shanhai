/**
 * v7 字库：只读派生快照（§2.3）。
 * 纯函数：只读 BattleState，不 dispatch、不写 state、不读 DOM、不用随机数。
 * 渲染层只消费 snapshot，不得在面板里另算一套统计（团队坑 #3）。
 */
import type {
  BattleState,
  CellKey,
  CharLibraryEntry,
  CharLibraryHeroGroup,
  CharLibrarySnapshot,
  LevelConfig,
} from '../config/types';
import type { GameContext } from '../config/index';
import { sealCharOfChapter } from './seals';

interface OwnedInfo {
  count: number;
  maxLevel: number;
}

/** 统计口径：字匣 + 阵台按 tileId 去重；镇字单独算（DV-258） */
export function ownedCharMap(state: BattleState): Map<string, OwnedInfo> {
  const seen = new Set<number>();
  const map = new Map<string, OwnedInfo>();
  const add = (tileId: number): void => {
    if (seen.has(tileId)) return;
    const tile = state.tiles[tileId];
    if (!tile) return;
    seen.add(tileId);
    const cur = map.get(tile.char) ?? { count: 0, maxLevel: 0 };
    cur.count += 1;
    cur.maxLevel = Math.max(cur.maxLevel, tile.level);
    map.set(tile.char, cur);
  };
  for (const t of state.hand) add(t.tileId);
  for (const cell of Object.values(state.cells)) {
    if (cell.content.kind === 'char') add(cell.content.tileId);
  }
  return map;
}

export function libSignatureOf(state: BattleState): string {
  const handSig = state.hand
    .map((t) => `${t.tileId}:${t.char}:${t.level}`)
    .sort()
    .join('|');
  return [
    state.boardSignature,
    handSig,
    state.seals,
    state.sealsEarned,
    state.unlockedCount,
    state.sealUnlocked.length,
    state.heroPoolIds.join(','),
  ].join('#');
}

function entryOf(char: string, kinds: CharLibraryEntry['kinds'], owned: OwnedInfo | undefined, heroIds: string[], source: 'board' | 'drop'): CharLibraryEntry {
  const maxLevel = Math.min(5, Math.max(0, owned?.maxLevel ?? 0)) as CharLibraryEntry['maxLevel'];
  return {
    char,
    kinds,
    owned: owned?.count ?? 0,
    maxLevel,
    plus: (maxLevel >= 2 ? maxLevel - 1 : 0) as CharLibraryEntry['plus'],
    heroIds,
    source,
  };
}

export function buildCharLibrary(state: BattleState, ctx: GameContext, level: LevelConfig): CharLibrarySnapshot {
  const owned = ownedCharMap(state);

  // 1) 英雄组（顺序 = heroPoolIds，组内字保持原顺序）
  const groups: CharLibraryHeroGroup[] = [];
  const heroesByChar = new Map<string, string[]>();
  for (const heroId of state.heroPoolIds) {
    const cfg = ctx.heroesById.get(heroId);
    if (!cfg) continue;
    groups.push({ heroId, name: cfg.name, type: cfg.type, rank: cfg.rank, chars: [...cfg.chars], claimed: [], allShared: false });
    for (const ch of cfg.chars) {
      const list = heroesByChar.get(ch) ?? [];
      if (!list.includes(heroId)) list.push(heroId);
      heroesByChar.set(ch, list);
    }
  }

  // 2) claimed：共享字只归首见组（全局只出现 1 条）
  const claimedSet = new Set<string>();
  for (const g of groups) {
    for (const ch of g.chars) {
      if (claimedSet.has(ch)) continue;
      claimedSet.add(ch);
      g.claimed.push(ch);
    }
    g.allShared = g.claimed.length === 0;
  }

  // 3) A 栏：按首见顺序 + 组内原顺序
  const recipe: CharLibraryEntry[] = [];
  for (const g of groups) {
    for (const ch of g.claimed) {
      recipe.push(entryOf(ch, ['recipe'], owned.get(ch), heroesByChar.get(ch) ?? [], 'board'));
    }
  }

  // 4) B 栏：场景 12 兵字；若与配方字重叠，合并 kinds 并只保留 B 栏 1 条
  const soldierChars = ctx.soldierPoolFor(level);
  const recipeIndex = new Map<string, number>();
  recipe.forEach((e, i) => recipeIndex.set(e.char, i));
  const soldiers: CharLibraryEntry[] = [];
  for (const ch of soldierChars) {
    const hit = recipeIndex.get(ch);
    if (hit !== undefined) {
      const e = recipe.splice(hit, 1)[0]!;
      recipeIndex.clear();
      recipe.forEach((x, i) => recipeIndex.set(x.char, i));
      soldiers.push({ ...e, kinds: ['recipe', 'soldier'] });
      continue;
    }
    soldiers.push(entryOf(ch, ['soldier'], owned.get(ch), heroesByChar.get(ch) ?? [], 'board'));
  }

  // 5) C 栏：5 个镇字面 + 6 格容量（协调侧裁定：5 字面 + 6 格）
  const sealChar = sealCharOfChapter(level.chapter, ctx.seals);
  const sealChars = ctx.seals.chars.length > 0 ? [...ctx.seals.chars] : [sealChar];
  const seals: CharLibraryEntry[] = sealChars.map((ch) => ({
    char: ch,
    kinds: ['seal'],
    owned: ch === sealChar ? state.seals : 0,
    maxLevel: 0,
    plus: 0,
    heroIds: heroesByChar.get(ch) ?? [],
    source: 'drop',
  }));
  const seal = seals.find((x) => x.char === sealChar) ?? seals[0]!;

  return {
    levelId: level.id,
    groups,
    recipe,
    soldiers,
    seals,
    seal,
    sealSlots: { cap: 6, used: state.seals },
    totalEntries: recipe.length + soldiers.length + seals.length,
    signature: libSignatureOf(state),
  };
}

/** spotlight 目标集合：字 → 字匣/阵台格（渲染层只读快照 + 状态） */
export function spotlightCells(state: BattleState, char: string | null): CellKey[] {
  if (!char) return [];
  const out: CellKey[] = [];
  for (const [key, cell] of Object.entries(state.cells)) {
    if (cell.content.kind === 'char') {
      const tile = state.tiles[cell.content.tileId];
      if (tile?.char === char) out.push(key);
    }
  }
  return out;
}
