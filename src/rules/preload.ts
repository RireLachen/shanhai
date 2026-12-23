/**
 * v7 武器预装（备战期指定，合成瞬间自动装备）。
 * 纯规则：不写存档、不读渲染层；唯一占用与专属/类型拒绝复用 canEquip 语义。
 */
import type { BattleState, HeroConfig, HeroRuntime, WeaponConfig } from '../config/types';
import type { GameContext } from '../config/index';
import { canEquip } from './weapon';
import { TEXT } from '../config/constants';

export type PreloadFailCode =
  | 'W_NOT_CARRIED'
  | 'W_TYPE_MISMATCH'
  | 'W_EXCLUSIVE_OTHER'
  | 'W_IN_USE'
  | 'PRELOAD_OCCUPIED'
  | 'HERO_NOT_IN_POOL';

export interface PreloadResult {
  ok: boolean;
  code?: PreloadFailCode;
  message?: string;
}

/** 备战期校验：仅本关抽中英雄、仅携带武器、预装层面一器一人 */
export function validatePreload(
  ctx: GameContext,
  carried: readonly string[],
  preload: Readonly<Record<string, string>>,
  heroId: string,
  weaponId: string,
): PreloadResult {
  const hero = ctx.heroesById.get(heroId);
  const weapon = ctx.weaponsById.get(weaponId);
  if (!hero || !weapon) return { ok: false, code: 'PRELOAD_OCCUPIED', message: '预装无效' };
  const holder = Object.entries(preload).find(([hid, wid]) => wid === weaponId && hid !== heroId);
  if (holder) {
    const holderName = ctx.heroesById.get(holder[0])?.name ?? '其他英雄';
    return { ok: false, code: 'PRELOAD_OCCUPIED', message: `该武器已预装给${holderName}，请先清空` };
  }
  const res = canEquip({
    hero,
    typeDef: ctx.typesById.get(hero.type)!,
    weapon,
    carried: [...carried],
    equippedBy: null,
    heroUid: -1,
  });
  if (!res.ok) return { ok: false, code: res.code as PreloadFailCode, message: res.message };
  return { ok: true };
}

/** 合成瞬间：条件仍成立才自动装备；否则空手（不阻塞合成） */
export function applyPreloadAtMerge(
  battle: BattleState,
  hero: HeroRuntime,
  ctx: GameContext,
): PreloadResult {
  const wanted = battle.preload?.[hero.heroId];
  if (!wanted) return { ok: true };
  const weapon = ctx.weaponsById.get(wanted);
  const cfg = ctx.heroesById.get(hero.heroId);
  if (!weapon || !cfg) return { ok: true };
  const holder = Object.values(battle.heroes).find((x) => x.uid !== hero.uid && x.weaponId === wanted);
  const res = canEquip({
    hero: cfg as HeroConfig,
    typeDef: ctx.typesById.get(cfg.type)!,
    weapon: weapon as WeaponConfig,
    carried: battle.loadout.carried,
    equippedBy: holder ? holder.uid : null,
    heroUid: hero.uid,
    holderName: holder ? ctx.heroesById.get(holder.heroId)?.name : undefined,
  });
  if (!res.ok) {
    return { ok: false, code: res.code as PreloadFailCode, message: res.message };
  }
  hero.weaponId = wanted;
  return { ok: true };
}

/** 预装失败提示（合成不阻塞） */
export function preloadFailToast(result: PreloadResult): string | null {
  if (result.ok) return null;
  const reason = result.message ?? TEXT.weaponInUse;
  return `预装武器未生效：${reason}；英雄以空手出战（ATK ×0.5）`;
}
