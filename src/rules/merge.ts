/** 将星判定（设计 §3.6；AC-67/68/69/70） */
import type { CharTile } from '../config/types';
import { STAR_CAP } from '../config/constants';

/** 将星 = 配方字最低兵级（clamp 1–5） */
export function starOf(tiles: Pick<CharTile, 'level'>[]): 1 | 2 | 3 | 4 | 5 {
  if (tiles.length === 0) return 1;
  const min = Math.min(...tiles.map((t) => t.level));
  return Math.min(STAR_CAP, Math.max(1, min)) as 1 | 2 | 3 | 4 | 5;
}

export function starCoef(star: number): number {
  return 1 + 0.25 * (Math.min(STAR_CAP, Math.max(1, star)) - 1);
}
