/** 本关抽中英雄（纯派生，供备战/规则层共用） */
import type { HeroConfig, LevelConfig, SaveData } from '../config/types';
import type { GameContext } from '../config/index';
import { hash32 } from './sampling';

export function sampleOfLevel(ctx: GameContext, save: SaveData, level: LevelConfig): HeroConfig[] {
  const seed = save.levelSeeds[level.id] ?? hash32(save.saveSeed, level.id);
  return ctx.heroesForLevel(level, seed);
}
