import fs from 'node:fs';
import path from 'node:path';
import type {
  CellKey,
  CellState,
  EnemyConfig,
  EnemyRuntime,
  HeroConfig,
  LevelConfig,
  SaveData,
  TypeDef,
  WeaponConfig,
  WeaponClass,
} from '../src/config/types';
import type { GameContext } from '../src/config/index';
import { buildContext } from '../src/config';
import { createBus } from '../src/util/events';
import { defaultSave } from '../src/persist/save';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA = path.join(ROOT, 'public', 'data');
const read = <T>(f: string): T => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')) as T;

export function makeContext(onSave: (save: SaveData) => void = () => undefined): GameContext {
  const raw = {
    types: read('types.json'),
    heroes: read('heroes.json'),
    weapons: read('weapons.json'),
    enemies: read('enemies.json'),
    scenes: read('scenes.json'),
    levels: read('levels.json'),
    soldiers: read('soldiers.json'),
    seals: read('seals.json'),
    effects: read('effects.json'),
  } as Parameters<typeof buildContext>[0];
  return buildContext(raw as never, createBus(), onSave);
}

export function makeSave(ctx: GameContext): SaveData {
  const s = defaultSave(777);
  s.ownedWeapons = [...ctx.initialWeaponIds];
  return s;
}

export function level1(ctx: GameContext): LevelConfig {
  return ctx.levelsById.get('level-1')!;
}

export function typeDef(over: Partial<TypeDef> = {}): TypeDef {
  return {
    id: 'melee',
    name: '近战型',
    baseAtk: 52,
    baseRange: 1.5,
    baseAtkSpeed: 1.15,
    targetKind: 'single',
    antiAir: false,
    damageType: 'phys',
    innateArmorPen: 0,
    weaponClasses: ['sword', 'axe'],
    trait: 'test',
    ...over,
  } as TypeDef;
}

export function hero(over: Partial<HeroConfig> = {}): HeroConfig {
  return {
    id: 'h_test',
    name: '测试',
    chars: ['测', '试'],
    rank: 'R',
    myth: '洪荒',
    type: 'melee',
    element: '金',
    glyph: '测',
    exclusiveWeaponId: 'w_ex_h_test',
    skill: { id: 'sk', name: '力劈', template: 'damage', power: 2, params: { radius: 1, durationSec: 0, targets: 3 } },
    ...over,
  } as HeroConfig;
}

export function weapon(over: Partial<WeaponConfig> = {}): WeaponConfig {
  return {
    id: 'w_test',
    name: '测试剑',
    kind: 'generic',
    weaponClass: 'sword' as WeaponClass,
    rarity: 'common',
    atkMul: 1,
    range: 1.5,
    atkSpeed: 1,
    targets: { kind: 'single', count: 1, radius: 0 },
    antiAir: false,
    damageType: 'phys',
    armorPen: 0,
    affix: null,
    iconId: 'ico_sword',
    swingId: 'swing-sword',
    unlockLevel: null,
    ...over,
  } as WeaponConfig;
}

export function enemy(over: Partial<EnemyRuntime> = {}): EnemyRuntime {
  return {
    uid: 1,
    enemyId: 'yao',
    tier: 'bing',
    type: 'melee',
    s: 1,
    hp: 100,
    maxHp: 100,
    speed: 1,
    def: 0,
    res: 0,
    element: null,
    airborne: false,
    leakCost: 1,
    killWeight: 1,
    effects: [],
    alive: true,
    ...over,
  } as EnemyRuntime;
}

export function enemyCfg(over: Partial<EnemyConfig> = {}): EnemyConfig {
  return {
    id: 'yao',
    name: '妖',
    tier: 'bing',
    type: 'melee',
    baseHp: 140,
    speed: 2.2,
    def: 0,
    res: 0,
    element: null,
    leakCost: 1,
    killWeight: 1,
    airborne: false,
    tags: [],
    bossTemplates: [],
    special: null,
    ...over,
  } as EnemyConfig;
}

/** 用 "坐标:字" 构造棋盘；字符 "-" 表示空格 */
export function board(spec: Record<string, string>, tileSeqStart = 1): { cells: Record<CellKey, CellState>; tiles: Record<number, { tileId: number; char: string; level: 1 }> } {
  const cells: Record<CellKey, CellState> = {};
  const tiles: Record<number, { tileId: number; char: string; level: 1 }> = {};
  let id = tileSeqStart;
  for (const [key, ch] of Object.entries(spec)) {
    const [c, r] = key.split(',').map(Number);
    if (ch === '-') {
      cells[key] = { key, col: c!, row: r!, content: { kind: 'empty' }, sealedUntilTick: 0 };
    } else {
      const tileId = id++;
      tiles[tileId] = { tileId, char: ch, level: 1 };
      cells[key] = { key, col: c!, row: r!, content: { kind: 'char', char: ch, tileId }, sealedUntilTick: 0 };
    }
  }
  return { cells, tiles };
}
