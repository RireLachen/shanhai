/**
 * v5 逐次投喂：唯一货币 = L1 等价点数。
 * 字↔字、字→英雄、一键投入三条入口都必须走 feedProgress，禁止各写一套（K-03）。
 */
import type { CharTile, HeroRuntime, SkillConfig } from '../config/types';
import { FEED_POINTS, STAR_CAP, STAR_STEP_BASE } from '../config/constants';

export type Level = 1 | 2 | 3 | 4 | 5;

export function ptsOf(level: number): number {
  return FEED_POINTS[Math.min(5, Math.max(1, Math.round(level))) - 1] ?? 0;
}

export function levelFromTotal(total: number): Level {
  let lv: Level = 1;
  for (let i = 0; i < FEED_POINTS.length; i++) if (total >= FEED_POINTS[i]!) lv = (i + 1) as Level;
  return lv;
}

export interface FeedProgress {
  total: number;
  levelAfter: Level;
  progress: number;
  feedPoints: number;
}

/** 兵级累计点数 → 等级 + 跨级余量。唯一换算入口。 */
export function feedProgress(char: string, level: number, feedPoints: number, addPoints: number): FeedProgress {
  void char;
  const total = ptsOf(level) + Math.max(0, feedPoints) + Math.max(0, addPoints);
  const levelAfter = levelFromTotal(total);
  const threshold = FEED_POINTS[levelAfter - 1] ?? 120;
  const next = (FEED_POINTS as readonly number[])[levelAfter] ?? threshold;
  const progress = levelAfter >= 5 ? 1 : Math.min(1, Math.max(0, (total - threshold) / Math.max(1, next - threshold)));
  return { total, levelAfter, progress, feedPoints: total - threshold };
}

export interface FeedTileResult {
  ok: boolean;
  code?: 'TILE_LEVEL_CAP' | 'NO_MATERIAL' | 'TILE_LEVEL_MISMATCH';
  levelAfter: Level;
  progress: number;
  total: number;
  feedPoints: number;
}

/** 字牌投喂：目标与材料必须同字；材料只需提供自己的 L1 点数。 */
export function feedTile(target: Pick<CharTile, 'char' | 'level' | 'feedPoints'>, source: Pick<CharTile, 'char' | 'level'>): FeedTileResult {
  if (target.level >= 5) return { ok: false, code: 'TILE_LEVEL_CAP', levelAfter: 5, progress: 1, total: 120, feedPoints: 0 };
  if (target.char !== source.char) return { ok: false, code: 'TILE_LEVEL_MISMATCH', levelAfter: target.level, progress: 0, total: ptsOf(target.level) + (target.feedPoints ?? 0), feedPoints: target.feedPoints ?? 0 };
  const r = feedProgress(target.char, target.level, target.feedPoints ?? 0, ptsOf(source.level));
  return { ok: true, levelAfter: r.levelAfter, progress: r.progress, total: r.total, feedPoints: r.feedPoints };
}

export interface FeedStarProgress {
  star: 1 | 2 | 3 | 4 | 5;
  progress: number;
  nextNeed: number;
}

/** 将星：出生星 + 累计投喂点数；第 S 星 → S+1 需 12×S 点。 */
export function starFromFeed(bornStar: number, points: number): FeedStarProgress {
  let star = Math.min(STAR_CAP, Math.max(1, Math.floor(bornStar))) as 1 | 2 | 3 | 4 | 5;
  let used = 0;
  while (star < 5) {
    const need = STAR_STEP_BASE * star;
    if (points - used < need) return { star, progress: Math.max(0, (points - used) / need), nextNeed: need };
    used += need;
    star += 1;
  }
  return { star: 5, progress: 1, nextNeed: 0 };
}

export interface FeedHeroResult extends FeedStarProgress {
  ok: boolean;
  code?: 'STAR_CAP' | 'NOT_RECIPE_CHAR';
  starPoints: number;
}

/** 字 → 英雄：只接受该英雄配方字，累加其 L1 点数。 */
export function feedHero(hero: Pick<HeroRuntime, 'bornStar' | 'star' | 'starPoints'>, skill: SkillConfig, recipeChars: string[], source: Pick<CharTile, 'char' | 'level'>): FeedHeroResult {
  void skill;
  const current = hero.starPoints ?? 0;
  if (hero.star >= 5) return { ok: false, code: 'STAR_CAP', star: 5, progress: 1, nextNeed: 0, starPoints: current };
  if (!recipeChars.includes(source.char)) return { ok: false, code: 'NOT_RECIPE_CHAR', star: hero.star, progress: 0, nextNeed: 12 * hero.star, starPoints: current };
  const born = (hero.bornStar ?? hero.star) as 1 | 2 | 3 | 4 | 5;
  const starPoints = current + ptsOf(source.level);
  const r = starFromFeed(born, starPoints);
  return { ok: true, ...r, starPoints };
}
