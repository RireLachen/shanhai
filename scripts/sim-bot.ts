/**
 * 离线平衡模拟：把 `sim-bot` 升级为「有经验玩家」代理（代表真人下限，而非稻草人）。
 * 行为：优先成守护/远程 → 阻挡贴路封锁 → 高覆盖格布置输出 → 主动投喂升星与升字 →
 *      花墨扩建/洗牌/紧急祈字 → 灵力满即放技能 → 装备与镇字同步处理。
 * 约束：只通过公开 Action 驱动，不读内部随机数、不写游戏数值，固定 seed 完全可复现。
 */
import type { Action, CellKey, CharTile, GameState, HeroConfig, LevelConfig } from '../config/types';
import { buildContext } from '../src/config';
import fs from 'node:fs';
import path from 'node:path';
import { createBus } from '../src/util/events';
import { createGameState, reduce } from '../src/state/reducer';
import { defaultSave, loadSave, writeSave, SAVE_KEY } from '../src/persist/save';
import { bucketKey } from '../src/rules/range';
import { expandCost } from '../src/rules/economy';
import {
  EMERGENCY_DRAW_COST,
  EMERGENCY_DRAW_MAX,
  ENERGY_MAX,
  HAND_CAP,
  SHUFFLE_COST,
} from '../src/config/constants';

const DATA = path.resolve(import.meta.dirname, '..', 'public', 'data');
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
const raw = {
  types: read('types.json'), heroes: read('heroes.json'), weapons: read('weapons.json'),
  enemies: read('enemies.json'), scenes: read('scenes.json'), levels: read('levels.json'),
  soldiers: read('soldiers.json'), seals: read('seals.json'), effects: read('effects.json'),
};
// Node 侧内存版 localStorage：writeSave/loadSave 走真实读写路径（用于「重开还在」验证）
const store = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => store.clear(),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
} as Storage;

const ctx = buildContext(raw as never, createBus(), (s) => writeSave(s));
// 参数：`npm run sim -- 9` 单关复跑；`npm run sim -- 1-5` 首通连打（逐关记录掉落/存档）；
// 不带参数仍为关 1。只切换关卡，不改机器人策略。
const levelArg = process.argv[2] ?? '';
if (levelArg && !/^\d+(-\d+)?$/.test(levelArg)) {
  console.error(`参数应为关卡号或区间（如 9 / 1-5）：${levelArg}`);
  process.exit(1);
}
const seedEnv = Number(process.env.ZSS_SEED ?? 20261220);
const save = defaultSave(Number.isFinite(seedEnv) ? seedEnv : 20261220);
save.ownedWeapons = [...raw.weapons.initialWeaponIds];
let game: GameState = createGameState(ctx, save);
const dispatch = (a: Action): void => { game = reduce(game, a, ctx); };

let level = ctx.levelsById.get('level-1')!;
let cov = ctx.coverage(level).cells;

/** 职业优先级：守护抗线 > 远程持续 > 术法溅射 > 穿刺 > 近战 > 辅助 */
const TYPE_PRIO: Record<string, number> = { guard: 6, ranged: 5, caster: 4, pierce: 3, melee: 2, support: 1 };
/** 各类型实际射程（用于选高覆盖格） */
const TYPE_RANGE: Record<string, number> = { guard: 0.75, melee: 0.75, ranged: 3, pierce: 2, caster: 1.5, support: 2 };

const arcAt = (k: CellKey, range: number): number => cov[k]?.coveredArc[bucketKey(range)] ?? 0;
const startS = (k: CellKey): number => cov[k]?.byRange[bucketKey(0.75)]?.[0]?.s0 ?? Infinity;

function unlockedCells(g: GameState): CellKey[] {
  const b = g.battle!;
  const out = level.unlockOrder.slice(0, b.unlockedCount).map(([c, r]) => `${c},${r}`);
  for (const key of b.sealUnlocked) if (!out.includes(key)) out.push(key);
  return out;
}

function emptyCells(g: GameState): CellKey[] {
  const b = g.battle!;
  return unlockedCells(g).filter((k) => b.cells[k]?.content.kind === 'empty');
}

/** 单格评分：守护取「最早可拦 + 贴路」，其余取该射程下的可打击弧长 */
function cellScore(k: CellKey, type: string): number {
  const c = cov[k];
  if (!c) return -1e9;
  if (type === 'guard') {
    if (c.distToPath > 0.72) return -1e9;
    return 1000 - startS(k) * 8 + arcAt(k, 0.75) * 3;
  }
  return arcAt(k, TYPE_RANGE[type] ?? 0.75) * 10 - startS(k) * 0.2;
}

function typeOfHero(heroId: string): string {
  return ctx.heroesById.get(heroId)?.type ?? 'melee';
}

function heroCfgOf(heroId: string): HeroConfig | undefined {
  return ctx.heroesById.get(heroId);
}

function pickHandTile(b: NonNullable<GameState['battle']>, char: string): CharTile | undefined {
  return [...b.hand].filter((t) => t.char === char).sort((a, c) => a.level - c.level || a.tileId - c.tileId)[0];
}

/** 待成英雄还需要的字（用于决定哪些字不能喂/不能熔） */
function pendingChars(g: GameState): Map<string, number> {
  const b = g.battle!;
  const created = new Set(Object.values(b.heroes).map((x) => x.heroId));
  const need = new Map<string, number>();
  for (const id of b.heroPoolIds) {
    if (created.has(id)) continue;
    const cfg = ctx.heroesById.get(id);
    if (!cfg) continue;
    for (const ch of cfg.chars) need.set(ch, (need.get(ch) ?? 0) + 1);
  }
  return need;
}

/** 从起点贪心扩出一组连通空格（支持 2～4 字配方） */
function connectedGroup(start: CellKey, size: number, type: string): CellKey[] {
  const empties = new Set(emptyCells(game));
  const out: CellKey[] = [];
  let cur: CellKey | undefined = start;
  while (cur && out.length < size) {
    out.push(cur);
    empties.delete(cur);
    const [c, r] = cur.split(',').map(Number);
    const nbs = [`${c + 1},${r}`, `${c},${r + 1}`, `${c - 1},${r}`, `${c},${r - 1}`]
      .filter((k) => empties.has(k))
      .sort((a, b) => cellScore(b, type) - cellScore(a, type) || a.localeCompare(b));
    cur = nbs[0];
  }
  return out.length === size ? out : [];
}

/** 优先成字：按职业优先级把整条配方放到该职业最优连通格（2 字以上同样支持） */
function placeRecipe(): boolean {
  const b = game.battle;
  if (!b) return false;
  const pool = b.heroPoolIds
    .map((id) => ctx.heroesById.get(id))
    .filter((h): h is HeroConfig => Boolean(h && h.chars.length >= 2))
    .sort((a, c) => (TYPE_PRIO[c.type] ?? 0) - (TYPE_PRIO[a.type] ?? 0) || a.chars.length - c.chars.length || a.id.localeCompare(c.id));
  const created = new Set(Object.values(b.heroes).map((x) => x.heroId));
  for (const h of pool) {
    if (created.has(h.id)) continue;
    const tiles: CharTile[] = [];
    for (const ch of h.chars) {
      const t = pickHandTile(b, ch);
      if (!t || tiles.some((x) => x.tileId === t.tileId)) { tiles.length = 0; break; }
      tiles.push(t);
    }
    if (tiles.length !== h.chars.length) continue;
    let best: { cells: CellKey[]; score: number } | null = null;
    for (const start of emptyCells(game)) {
      const cells = connectedGroup(start, h.chars.length, h.type);
      if (cells.length === 0) continue;
      const score = cells.reduce((s, k) => s + cellScore(k, h.type), 0);
      if (!best || score > best.score) best = { cells, score };
    }
    if (!best) continue;
    tiles.forEach((t, i) => dispatch({ type: 'PLACE_TILE', tileId: t.tileId, targetCell: best!.cells[i]! }));
    return true;
  }
  return false;
}

/** 成字：优先守护/远程候选人 */
function chooseCandidate(): boolean {
  const b = game.battle;
  if (!b || b.candidates.length === 0) return false;
  const cand = [...b.candidates].sort((x, y) => {
    const px = TYPE_PRIO[typeOfHero(x.heroId)] ?? 0;
    const py = TYPE_PRIO[typeOfHero(y.heroId)] ?? 0;
    return py - px || x.heroId.localeCompare(y.heroId);
  })[0]!;
  const before = Object.keys(b.heroes).length;
  dispatch({ type: 'CHOOSE_CANDIDATE', heroId: cand.heroId });
  return Object.keys(game.battle?.heroes ?? {}).length > before;
}

/** 投喂升星：把不再用于成字的配方字喂给主力英雄（英雄只吃自己的配方字） */
function feedHeroes(): number {
  const b = game.battle;
  if (!b) return 0;
  const need = pendingChars(game);
  const heroes = Object.values(b.heroes).sort(
    (x, y) => (TYPE_PRIO[typeOfHero(y.heroId)] ?? 0) - (TYPE_PRIO[typeOfHero(x.heroId)] ?? 0) || x.uid - y.uid,
  );
  let n = 0;
  for (const hero of heroes) {
    if (hero.star >= 5) continue;
    const cfg = heroCfgOf(hero.heroId);
    if (!cfg) continue;
    const sources = [...b.hand]
      .filter((t) => cfg.chars.includes(t.char) && (need.get(t.char) ?? 0) <= 0)
      .sort((a, c) => a.level - c.level || a.tileId - c.tileId);
    for (const src of sources.slice(0, 1)) {
      const starBefore = b.heroes[hero.uid]?.star ?? hero.star;
      const pointsBefore = b.heroes[hero.uid]?.starPoints ?? 0;
      dispatch({ type: 'DRAG', src: { zone: 'hand', tileId: src.tileId }, dst: hero.cellKey });
      const after = game.battle?.heroes[hero.uid];
      if (after && ((after.starPoints ?? 0) > pointsBefore || after.star > starBefore)) n += 1;
      if ((game.battle?.heroes[hero.uid]?.star ?? 5) >= 5) break;
    }
  }
  return n;
}

/** 阵上补位：余牌优先贴到「同一配方」的邻格以继续成字，否则铺到字兵射程覆盖最高的贴路格 */
function placeRest(): number {
  const b = game.battle;
  if (!b) return 0;
  const recipes = b.heroPoolIds.map((id) => ctx.heroesById.get(id)).filter((h): h is HeroConfig => Boolean(h));
  const related = (a: string, c: string): boolean => recipes.some((r) => r.chars.includes(a) && r.chars.includes(c));
  const hand = [...b.hand].sort((x, y) => y.level - x.level || x.tileId - y.tileId);
  let placed = 0;
  for (const tile of hand) {
    const empties = emptyCells(game);
    if (empties.length === 0) break;
    const boardChars = new Map<CellKey, string>();
    for (const k of unlockedCells(game)) {
      const content = game.battle!.cells[k]?.content;
      if (content?.kind === 'char') boardChars.set(k, content.char);
    }
    const scored = empties.map((k) => {
      const [c, r] = k.split(',').map(Number);
      const nbs = [`${c + 1},${r}`, `${c},${r + 1}`, `${c - 1},${r}`, `${c},${r - 1}`];
      const link = nbs.some((nb) => {
        const ch = boardChars.get(nb);
        return ch ? related(tile.char, ch) : false;
      });
      return { k, s: cellScore(k, 'melee') + (link ? 400 : 0) };
    }).sort((a, c) => c.s - a.s || a.k.localeCompare(c.k));
    const target = scored[0]?.k;
    if (!target) break;
    const before = game.battle!.hand.length;
    dispatch({ type: 'PLACE_TILE', tileId: tile.tileId, targetCell: target });
    if ((game.battle?.hand.length ?? before) < before) {
      placed += 1;
      boardChars.set(target, tile.char); // 同批次后续字牌继续贴这条配方
    }
  }
  return placed;
}

function equipAll(): void {
  const b = game.battle;
  if (!b) return;
  const used = new Set(Object.values(b.heroes).map((x) => x.weaponId).filter(Boolean));
  const heroes = Object.values(b.heroes).sort(
    (x, y) => (TYPE_PRIO[typeOfHero(y.heroId)] ?? 0) - (TYPE_PRIO[typeOfHero(x.heroId)] ?? 0) || x.uid - y.uid,
  );
  for (const hero of heroes) {
    if (hero.weaponId) continue;
    const cfg = heroCfgOf(hero.heroId);
    const typeDef = cfg ? ctx.typesById.get(cfg.type) : undefined;
    if (!cfg || !typeDef) continue;
    for (const id of b.loadout.carried) {
      if (used.has(id)) continue;
      const w = ctx.weaponsById.get(id);
      if (!w || !typeDef.weaponClasses.includes(w.weaponClass)) continue;
      dispatch({ type: 'EQUIP_WEAPON', heroUid: hero.uid, weaponId: id });
      if (game.battle?.heroes[hero.uid]?.weaponId === id) used.add(id);
      break;
    }
  }
}


let tileUpgrades = 0;
let tileFeeds = 0;
let swaps = 0;
let spentGold = 0;
let draws = 0;
let lastShuffleTick = -9999;
let lastEmergencyTick = -9999;
let lastSwapTick = -9999;

/** 阵上字牌清单（用于升字与重排） */
function boardTiles(): { key: CellKey; tile: CharTile }[] {
  const b = game.battle;
  if (!b) return [];
  const out: { key: CellKey; tile: CharTile }[] = [];
  for (const key of unlockedCells(game)) {
    const c = b.cells[key];
    if (c?.content.kind === 'char') {
      const t = b.tiles[c.content.tileId];
      if (t) out.push({ key, tile: t });
    }
  }
  return out;
}

function adjacent(a: CellKey, c: CellKey): boolean {
  const [ac, ar] = a.split(',').map(Number);
  const [cc, cr] = c.split(',').map(Number);
  return Math.abs(ac - cc) + Math.abs(ar - cr) === 1;
}

/** 字级投喂（AC-175/176）：把同字余牌喂给「已贴路、输出最高」的字兵，跨级计入 upgrades */
function upgradeTiles(): void {
  const b = game.battle;
  if (!b) return;
  const need = pendingChars(game);
  const groups = new Map<string, { key: CellKey; tile: CharTile }[]>();
  for (const x of boardTiles()) {
    const list = groups.get(x.tile.char) ?? [];
    list.push(x);
    groups.set(x.tile.char, list);
  }
  const order = [...groups.entries()].sort((a, c) => {
    const best = (g: { key: CellKey }[]): number => Math.max(...g.map((x) => cellScore(x.key, 'melee')));
    return best(c[1]) - best(a[1]) || a[0].localeCompare(c[0]);
  });
  for (const [ch, list] of order) {
    const target = [...list].sort(
      (x, y) => cellScore(y.key, 'melee') - cellScore(x.key, 'melee') || x.tile.level - y.tile.level,
    )[0]!;
    if (target.tile.level >= 5) continue;
    const handSources = b.hand.filter((t) => t.char === ch).map((t) => ({ hand: t }));
    const boardSources = list.filter((x) => x.key !== target.key).map((x) => ({ cell: x }));
    const sources = [...handSources, ...boardSources];
    // 留够待成英雄所需的配方字，其余才可作为材料
    const keep = need.get(ch) ?? 0;
    let acted = 0;
    for (const src of sources) {
      if (acted >= 3) break;
      if (sources.length - acted <= keep) break;
      const lv0 = game.battle!.tiles[target.tile.tileId]?.level ?? 1;
      const fp0 = game.battle!.tiles[target.tile.tileId]?.feedPoints ?? 0;
      if ('hand' in src) dispatch({ type: 'DRAG', src: { zone: 'hand', tileId: src.hand.tileId }, dst: target.key });
      else dispatch({ type: 'DRAG', src: { zone: 'cell', cellKey: src.cell.key }, dst: target.key });
      const after = game.battle!.tiles[target.tile.tileId];
      if (!after) break;
      const lv1 = after.level;
      if (lv1 > lv0) tileUpgrades += 1;
      if (lv1 > lv0 || (after.feedPoints ?? 0) !== fp0) { tileFeeds += 1; acted += 1; } else break;
    }
  }
}

/** 换位重排：配方字都在阵上但不连通时，把其中一个挪到另一个的邻格（先空格，再与非配方字交换） */
function assembleRecipes(): boolean {
  const b = game.battle;
  if (!b || b.candidates.length > 0) return false;
  if (swaps >= 60 || b.tick - lastSwapTick < 90) return false; // 节流：避免反复搬字
  const created = new Set(Object.values(b.heroes).map((x) => x.heroId));
  const recipes = b.heroPoolIds
    .map((id) => ctx.heroesById.get(id))
    .filter((h): h is HeroConfig => Boolean(h && !created.has(h.id)));
  const onBoard = boardTiles();
  for (const r of recipes) {
    const have = r.chars.map((ch) => onBoard.find((x) => x.tile.char === ch));
    if (have.some((x) => !x)) continue;
    for (let i = 0; i < have.length; i++) {
      for (let j = 0; j < have.length; j++) {
        if (i === j) continue;
        const a = have[i]!;
        const c = have[j]!;
        if (adjacent(a.key, c.key)) continue;
        const [cc, rr] = c.key.split(',').map(Number);
        const nbs = [`${cc + 1},${rr}`, `${cc},${rr + 1}`, `${cc - 1},${rr}`, `${cc},${rr - 1}`];
        const empty = nbs.find((k) => b.cells[k]?.content.kind === 'empty');
        if (empty) {
          dispatch({ type: 'DRAG', src: { zone: 'cell', cellKey: a.key }, dst: empty });
          swaps += 1;
          lastSwapTick = game.battle?.tick ?? b.tick;
          return true;
        }
        const other = nbs.find((k) => {
          const content = b.cells[k]?.content;
          return content?.kind === 'char' && !r.chars.includes(content.char);
        });
        if (other) {
          dispatch({ type: 'DRAG', src: { zone: 'cell', cellKey: a.key }, dst: other });
          swaps += 1;
          lastSwapTick = game.battle?.tick ?? b.tick;
          return true;
        }
      }
    }
  }
  return false;
}

/** 付费动作统一记账（spentGold） */
function pay(a: Action): void {
  const g0 = game.battle?.gold ?? 0;
  dispatch(a);
  const g1 = game.battle?.gold ?? 0;
  if (g1 < g0) spentGold += g0 - g1;
}

/** 消费：镇字开格 → 扩建（优先）→ 无候选时洗牌 → 手牌少时紧急祈字 → 熔字 */
function economy(): void {
  const b = game.battle;
  if (!b) return;
  if (b.seals > 0) dispatch({ type: 'UNLOCK_NEAREST' });

  // 扩建优先，且一次 manage 内可连开
  let cost = expandCost(level, game.battle!.expandStage);
  while (cost != null && game.battle!.gold >= cost) {
    const before = game.battle!.expandStage;
    pay({ type: 'EXPAND_BOARD' });
    if (game.battle!.expandStage === before) break;
    cost = expandCost(level, game.battle!.expandStage);
  }

  const cur = game.battle!;
  const need = pendingChars(game);
  const useful = [...cur.hand].some((t) => (need.get(t.char) ?? 0) > 0);
  const alive = cur.enemies.some((e) => e.alive);
  if (cur.candidates.length === 0 && alive) {
    // 洗牌：无候选且手里有牌时重抽（12s 冷却，避免反复烧墨）
    if (cur.tick - lastShuffleTick >= 360 && cur.gold >= SHUFFLE_COST && cur.hand.length > 0) {
      pay({ type: 'SHUFFLE_HAND' });
      lastShuffleTick = game.battle?.tick ?? cur.tick;
    }
    const cur2 = game.battle!;
    // 紧急祈字：手牌见底且金够（10s 冷却）
    if (
      cur2.tick - lastEmergencyTick >= 300 &&
      !useful &&
      cur2.hand.length <= 3 &&
      cur2.gold >= EMERGENCY_DRAW_COST &&
      cur2.emergencyDrawUsed < EMERGENCY_DRAW_MAX
    ) {
      pay({ type: 'EMERGENCY_DRAW' });
      lastEmergencyTick = game.battle?.tick ?? cur2.tick;
    }
  }
  const cur3 = game.battle!;
  if (cur3.hand.length >= HAND_CAP - 1) {
    const junk = [...cur3.hand]
      .filter((t) => (need.get(t.char) ?? 0) <= 0)
      .sort((x, y) => x.level - y.level || x.tileId - y.tileId)[0];
    if (junk) dispatch({ type: 'MELT_TILE', tileId: junk.tileId });
  }
}

/** 技能：自动释放已在 step 内开启，这里只兜底「灵力满且未被放出」的英雄 */
function castSkills(): void {
  const b = game.battle;
  if (!b) return;
  for (const hero of Object.values(b.heroes)) {
    if ((hero.energy ?? 0) >= ENERGY_MAX) dispatch({ type: 'CAST_SKILL', heroUid: hero.uid });
  }
}

let manageCount = 0;
function manage(): void {
  chooseCandidate() || placeRecipe() || assembleRecipes();
  chooseCandidate();
  manageCount += 1;
  if (manageCount % 2 === 0) upgradeTiles();
  feedHeroes();
  placeRest();
  equipAll();
  economy();
  castSkills();
}

/** 跑一关，返回逐关记录（含首通武器与存档核对）；不改变机器人策略 */
function playLevel(levelId: string): Record<string, unknown> {
  level = ctx.levelsById.get(levelId)!;
  cov = ctx.coverage(level).cells;
  // 机器人内部计数按关重置（不属于存档）
  manageCount = 0;
  draws = 0;
  tileUpgrades = 0;
  tileFeeds = 0;
  swaps = 0;
  spentGold = 0;
  lastShuffleTick = -9999;
  lastEmergencyTick = -9999;
  lastSwapTick = -9999;

  const ownedBefore = [...game.save.ownedWeapons];
  dispatch({ type: 'OPEN_LOADOUT', levelId });
  dispatch({ type: 'CONFIRM_LOADOUT', levelId });
  const started = game.screen === 'battle' && game.battle?.levelId === levelId && game.ui.modal === 'none';
  if (!started) {
    return { level: levelId, started: false, skipped: '未解锁或无法开战（上一关未首通）' };
  }
  // 调试入口：只验结算/掉落/存档接线，不评价平衡（ZSS_FORCE=1）
  if (process.env.ZSS_FORCE === '1') {
    game.battle!.phase = 'victory';
    dispatch({ type: 'SIM_STEP' });
  }

  // 开局先布第一批牌，再进入 tick 循环
  manage();
  const MAX_TICKS = 40000;
  const DEBUG = process.env.ZSS_DEBUG === '1';
  for (let i = 0; i < MAX_TICKS; i++) {
    if (game.battle?.phase === 'victory' || game.battle?.phase === 'defeat' || game.ui.modal === 'result' || game.ui.modal === 'defeat') break;
    dispatch({ type: 'SIM_STEP' });
    if (i % 15 === 0) manage();
    if (DEBUG && i % 300 === 0) {
      const d = game.battle!;
      console.error(i, JSON.stringify({
        phase: d.phase, wave: d.waveIndex, kills: d.stats.kills, leaks: d.stats.leaks, gold: d.gold, qi: d.qi,

        hand: d.hand.map((t) => `${t.char}${t.level}`).join(''),
        cand: d.candidates.length,
      }));
    }
    if (i % 15 === 0) {
      if (game.battle!.drawCharges > 0) {
        const before = game.battle!.stats.draws;
        dispatch({ type: 'DRAW' });
        if ((game.battle?.stats.draws ?? before) > before) draws += 1;
      }
    }
  }
  const b = game.battle!;
  const starTotal = Object.values(b.heroes).reduce((s, h) => s + h.star, 0);
  const dropId = game.result?.firstClearWeaponId ?? null;
  const persisted = loadSave();
  return {
    level: levelId,
    started: true,
    phase: b.phase, tick: b.tick, wave: b.waveIndex, qi: b.qi, gold: b.gold,
    kills: b.stats.kills, leaks: b.stats.leaks, damage: Math.round(b.stats.damageDealt),
    heroes: Object.keys(b.heroes).length, heroTypes: Object.values(b.heroes).map((h) => typeOfHero(h.heroId)),
    draws, merges: b.stats.merges, upgrades: tileUpgrades, tileFeeds, statsUpgrades: b.stats.upgrades, feeds: b.stats.feeds, spentGold, swaps,
    stars: game.result?.stars ?? null, starTotal,
    elapsedSec: Math.round(b.stats.elapsedTicks / 30 * 10) / 10,
    soldierDamage: Math.round(b.stats.soldierDamage),
    soldierShare: b.stats.damageDealt > 0 ? Math.round((b.stats.soldierDamage / b.stats.damageDealt) * 1000) / 10 : 0,
    skillCasts: b.stats.skillCasts ?? 0,
    effectThrottled: b.stats.effectThrottled ?? 0,
    controlImmune: b.stats.controlImmune ?? 0,
    // 首通武器 / 存档核对（关 1 起每关必得 1 件未持有武器）
    firstClear: game.result?.firstClear ?? false,
    dropId, dropName: dropId ? ctx.weaponsById.get(dropId)?.name ?? null : null,
    ownedBefore: ownedBefore.length,
    ownedAfter: game.save.ownedWeapons.length,
    ownedDelta: game.save.ownedWeapons.filter((id) => !ownedBefore.includes(id)),
    clearedLevels: [...game.save.clearedLevels],
    saveWritten: store.has(SAVE_KEY),
    saveHasDrop: dropId ? persisted.ownedWeapons.includes(dropId) : null,
    saveBytes: (store.get(SAVE_KEY) ?? '').length,
  };
}

if (levelArg.includes('-')) {
  const [from, to] = levelArg.split('-').map(Number) as [number, number];
  const chain: Record<string, unknown>[] = [];
  let stopped: string | null = null;
  for (let i = from; i <= to; i++) {
    const id = `level-${i}`;
    if (!ctx.levelsById.has(id)) { console.error(`未知关卡：${id}`); process.exit(1); }
    const report = playLevel(id);
    chain.push(report);
    if (report.started !== true) { stopped = `第 ${i} 关未开战：需先首通上一关`; break; }
    if (report.phase !== 'victory') { stopped = `第 ${i} 关未通关（${String(report.phase)}）`; break; }
  }
  const reloaded = loadSave();
  console.log(JSON.stringify({ chain, stopped, reloadOwnedWeapons: reloaded.ownedWeapons, reloadClearedLevels: reloaded.clearedLevels, saveBytes: (store.get(SAVE_KEY) ?? '').length }, null, 2));
} else {
  const levelNum = Number(levelArg || '1');
  const id = `level-${levelNum}`;
  if (!ctx.levelsById.has(id)) { console.error(`未知关卡：${id}`); process.exit(1); }
  game.save.unlockedLevels = Math.max(game.save.unlockedLevels, levelNum);
  console.log(JSON.stringify(playLevel(id)));
}
