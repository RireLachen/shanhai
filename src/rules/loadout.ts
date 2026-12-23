/** 携带规则（设计 §4.3；AC-94/95/99）：≤6、不重复、必须已拥有、不消耗资源 */
import type { WeaponConfig } from '../config/types';
import { HAND_CAP } from '../config/constants';

export const LOADOUT_MAX = 6;

export interface ToggleResult {
  ok: boolean;
  carried: string[];
  code?: 'W_NOT_OWNED' | 'W_SLOT_FULL' | 'W_DUPLICATE' | 'W_LOADOUT_LOCKED';
}

export function toggleCarry(
  owned: string[],
  carried: string[],
  weaponId: string,
  locked = false,
): ToggleResult {
  if (locked) return { ok: false, carried, code: 'W_LOADOUT_LOCKED' };
  const idx = carried.indexOf(weaponId);
  if (idx >= 0) {
    const next = carried.slice();
    next.splice(idx, 1);
    return { ok: true, carried: next };
  }
  if (!owned.includes(weaponId)) return { ok: false, carried, code: 'W_NOT_OWNED' };
  if (carried.length >= LOADOUT_MAX) return { ok: false, carried, code: 'W_SLOT_FULL' };
  if (carried.includes(weaponId)) return { ok: false, carried, code: 'W_DUPLICATE' };
  return { ok: true, carried: [...carried, weaponId] };
}

export interface RecommendInput {
  levelHeroes: { type: string }[];
  weapons: WeaponConfig[];
  owned: string[];
  classOfType: Record<string, string[]>;
}

/** 一键推荐：按本关 10 英雄的类型分布自动选 6 件（优先专属、再按品阶） */
export function recommendLoadout(input: RecommendInput): string[] {
  const need = new Map<string, number>();
  for (const h of input.levelHeroes) need.set(h.type, (need.get(h.type) ?? 0) + 1);
  const order = [...need.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t);
  const out: string[] = [];
  const rarityRank: Record<string, number> = { exclusive: 5, legend: 4, epic: 3, rare: 2, common: 1 };
  const ownedWeapons = input.weapons.filter((w) => input.owned.includes(w.id) && w.kind === 'generic');
  for (const typeId of order) {
    const classes = input.classOfType[typeId] ?? [];
    const pool = ownedWeapons
      .filter((w) => classes.includes(w.weaponClass))
      .sort((a, b) => (rarityRank[b.rarity] ?? 0) - (rarityRank[a.rarity] ?? 0));
    for (const w of pool) {
      if (out.length >= LOADOUT_MAX) break;
      if (!out.includes(w.id)) out.push(w.id);
    }
    if (out.length >= LOADOUT_MAX) break;
  }
  return out.slice(0, Math.min(LOADOUT_MAX, HAND_CAP));
}
