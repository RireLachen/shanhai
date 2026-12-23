/** 每关 10 名英雄抽样（设计 §3.11；硬约束：本章体系 / 配额 / 不重复） */
import type { HeroConfig, LevelConfig } from '../config/types';
import { nextRandom } from '../util/rng';

const MYTH_BY_CHAPTER: Record<number, string> = { 1: '洪荒', 2: '山海', 3: '封神', 4: '西游', 5: '天庭幽冥' };

export function chapterMyth(chapter: number): string {
  return MYTH_BY_CHAPTER[chapter] ?? '洪荒';
}

export function hash32(a: number, b: string): number {
  let h = (a ^ 2166136261) >>> 0;
  for (let i = 0; i < b.length; i++) {
    h ^= b.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return h >>> 0;
}

function shuffle<T>(items: T[], state: number): { items: T[]; state: number } {
  const arr = [...items];
  let s = state;
  for (let i = arr.length - 1; i > 0; i--) {
    const r = nextRandom(s);
    s = r.state;
    const j = Math.floor(r.value * (i + 1));
    const t = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = t;
  }
  return { items: arr, state: s };
}

function pickByQuota(pool: HeroConfig[], quota: Record<string, number>, seed: number): HeroConfig[] {
  const sh = shuffle(pool, seed);
  const picked: HeroConfig[] = [];
  for (const rank of ['R', 'SR', 'SSR', 'UR'] as const) {
    const need = quota[rank] ?? 0;
    const candidates = sh.items.filter((h) => h.rank === rank && !picked.includes(h));
    picked.push(...candidates.slice(0, need));
  }
  return picked;
}

function satisfiesSoft(picked: HeroConfig[], relaxCharRange: boolean): boolean {
  if (picked.length !== 10) return false;
  const keys = new Set(picked.map((h) => h.chars.slice().sort().join('')));
  if (keys.size !== picked.length) return false;
  const chars = new Set<string>();
  for (const h of picked) for (const c of h.chars) chars.add(c);
  if (!relaxCharRange && (chars.size < 18 || chars.size > 34)) return false;
  const shortHeroes = picked.filter((h) => h.chars.length <= 3).length;
  if (shortHeroes < 4) return false;
  // 至少 1 组共享字（AC-82）
  let shared = false;
  for (const a of picked) for (const b of picked) {
    if (a === b) continue;
    if (a.chars.some((c) => b.chars.includes(c))) { shared = true; break; }
  }
  return shared;
}

export function sampleHeroes(level: LevelConfig, allHeroes: HeroConfig[], seed: number): HeroConfig[] {
  const myth = chapterMyth(level.chapter);
  const pool = allHeroes.filter((h) => h.myth === myth);
  let last: HeroConfig[] = [];
  for (let attempt = 0; attempt < 50; attempt++) {
    const picked = pickByQuota(pool, level.heroQuota as unknown as Record<string, number>, (seed + attempt * 7919) >>> 0);
    last = picked;
    if (satisfiesSoft(picked, attempt > 40)) return picked;
  }
  return last;
}
