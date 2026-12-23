/** 配置加载：7 个 JSON（types/heroes/weapons/enemies/scenes/levels） */
import type { EffectsConfig, EnemiesConfig, HeroesConfig, LevelsConfig, ScenesConfig, SealsConfig, SoldiersConfig, TypesConfig, WeaponsConfig } from './types';

export interface RawConfig {
  types: TypesConfig;
  heroes: HeroesConfig;
  weapons: WeaponsConfig;
  enemies: EnemiesConfig;
  scenes: ScenesConfig;
  levels: LevelsConfig;
  soldiers: SoldiersConfig;
  seals: SealsConfig;
  effects: EffectsConfig;
}

const FILES = ['types', 'heroes', 'weapons', 'enemies', 'scenes', 'levels', 'soldiers', 'seals', 'effects'] as const;

async function fetchJson<T>(base: string, name: string): Promise<T> {
  const res = await fetch(`${base}data/${name}.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`配置加载失败：data/${name}.json（HTTP ${res.status}）`);
  return (await res.json()) as T;
}

export async function loadConfig(base = './'): Promise<RawConfig> {
  const [types, heroes, weapons, enemies, scenes, levels, soldiers, seals, effects] = await Promise.all([
    fetchJson<TypesConfig>(base, 'types'),
    fetchJson<HeroesConfig>(base, 'heroes'),
    fetchJson<WeaponsConfig>(base, 'weapons'),
    fetchJson<EnemiesConfig>(base, 'enemies'),
    fetchJson<ScenesConfig>(base, 'scenes'),
    fetchJson<LevelsConfig>(base, 'levels'),
    fetchJson<SoldiersConfig>(base, 'soldiers'),
    fetchJson<SealsConfig>(base, 'seals'),
    fetchJson<EffectsConfig>(base, 'effects'),
  ]);
  void FILES;
  return { types, heroes, weapons, enemies, scenes, levels, soldiers, seals, effects };
}
