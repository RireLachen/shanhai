/** 只读上下文与索引：heroesById / weaponsById / levelsById / scenesById / typeById / 覆盖表缓存 */
import type {
  CellKey,
  CoverageTable,
  EnemyConfig,
  HeroConfig,
  LevelConfig,
  RangeCoverage,
  RecipeIndex,
  SaveData,
  SceneConfig,
  SealsConfig,
  SoldiersConfig,
  EffectsConfig,
  TypeDef,
  WeaponConfig,
} from './types';
import type { RawConfig } from './loader';
import type { EventBus } from '../util/events';
import { buildCoverage, deriveBuckets } from '../rules/range';
import { buildRecipeIndex } from '../rules/recipe';
import { sampleHeroes } from '../rules/sampling';

export interface GameContext {
  raw: RawConfig;
  heroes: HeroConfig[];
  weapons: WeaponConfig[];
  enemies: EnemyConfig[];
  levels: LevelConfig[];
  scenes: SceneConfig[];
  types: TypeDef[];
  heroesById: Map<string, HeroConfig>;
  weaponsById: Map<string, WeaponConfig>;
  enemiesById: Map<string, EnemyConfig>;
  levelsById: Map<string, LevelConfig>;
  scenesById: Map<string, SceneConfig>;
  typesById: Map<string, TypeDef>;
  initialWeaponIds: string[];
  buckets: number[];
  soldiers: SoldiersConfig;
  seals: SealsConfig;
  effects: EffectsConfig;
  /** v4：本关场景的 12 个普通字（字兵）字池 */
  soldierPoolFor: (level: LevelConfig) => string[];
  bus: EventBus;
  onSave: (save: SaveData) => void;
  coverage: (level: LevelConfig) => CoverageTable;
  recipeIndexFor: (heroes: HeroConfig[]) => RecipeIndex;
  heroesForLevel: (level: LevelConfig, seed: number) => HeroConfig[];
}

export function buildContext(raw: RawConfig, bus: EventBus, onSave: (s: SaveData) => void): GameContext {
  const heroesById = new Map(raw.heroes.heroes.map((h) => [h.id, h]));
  const weaponsById = new Map(raw.weapons.weapons.map((w) => [w.id, w]));
  const enemiesById = new Map(raw.enemies.enemies.map((e) => [e.id, e]));
  const levelsById = new Map(raw.levels.levels.map((l) => [l.id, l]));
  const scenesById = new Map(raw.scenes.scenes.map((s) => [s.id, s]));
  const typesById = new Map(raw.types.types.map((t) => [t.id, t]));

  const ranges: number[] = [];
  for (const w of raw.weapons.weapons) ranges.push(w.range);
  for (const t of raw.types.types) ranges.push(t.baseRange * 0.8);
  const buckets = deriveBuckets(ranges);

  const cache = new Map<string, CoverageTable>();
  const recipeCache = new Map<string, RecipeIndex>();
  const heroCache = new Map<string, HeroConfig[]>();

  return {
    raw,
    heroes: raw.heroes.heroes,
    weapons: raw.weapons.weapons,
    enemies: raw.enemies.enemies,
    levels: raw.levels.levels,
    scenes: raw.scenes.scenes,
    types: raw.types.types,
    heroesById,
    weaponsById,
    enemiesById,
    levelsById,
    scenesById,
    typesById,
    initialWeaponIds: raw.weapons.initialWeaponIds,
    buckets,
    soldiers: raw.soldiers,
    seals: raw.seals,
    effects: raw.effects,
    soldierPoolFor(level: LevelConfig): string[] {
      return scenesById.get(level.sceneId)?.soldierChars ?? [];
    },
    bus,
    onSave,
    coverage(level: LevelConfig): CoverageTable {
      const hit = cache.get(level.id);
      if (hit) return hit;
      const built = buildCoverage(level.buildable, level.route, buckets);
      cache.set(level.id, built);
      return built;
    },
    recipeIndexFor(heroes: HeroConfig[]): RecipeIndex {
      const key = heroes.map((h) => h.id).sort().join(',');
      const hit = recipeCache.get(key);
      if (hit) return hit;
      const built = buildRecipeIndex(heroes);
      recipeCache.set(key, built);
      return built;
    },
    heroesForLevel(level: LevelConfig, seed: number): HeroConfig[] {
      const key = `${level.id}:${seed}`;
      const hit = heroCache.get(key);
      if (hit) return hit;
      const built = sampleHeroes(level, raw.heroes.heroes, seed);
      heroCache.set(key, built);
      return built;
    },
  };
}

export function coverageOf(ctx: GameContext, level: LevelConfig): Record<CellKey, RangeCoverage> {
  return ctx.coverage(level).cells;
}
