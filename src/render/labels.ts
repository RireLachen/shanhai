/** 中文标签与关内抽样查询 */
import type { WeaponConfig } from '../config/types';
import type { GameContext } from '../config/index';

/** 武器类中文名（PRD 3.4 词表） */
export const CLASS_LABEL: Record<string, string> = {
  sword: '刀剑', axe: '斧锤', bow: '弓弩', spear: '枪矛', talisman: '法器', music: '音律', heavy: '重器',
};

/** 武器品阶中文名（PRD 4.1 词表） */
export const RARITY_LABEL: Record<string, string> = {
  common: '凡品', rare: '灵品', epic: '仙品', legend: '神品', exclusive: '专属',
};

/** 某武器类可装备的英雄类型（中文） */
export function usableTypesOf(ctx: GameContext, weaponClass: string): string {
  return ctx.types
    .filter((t) => t.weaponClasses.includes(weaponClass as never))
    .map((t) => t.name)
    .join('、');
}

/** 武器悬停详情（AC-76）：名称 / 武器类 / 品阶 / 可装备类型 / 专属主人 */
export function weaponTooltip(ctx: GameContext, w: WeaponConfig): string {
  const owner = w.kind === 'exclusive' ? ctx.heroesById.get(w.ownerHeroId ?? '')?.name ?? '' : '';
  return [
    w.name,
    `${RARITY_LABEL[w.rarity] ?? ''} · ${CLASS_LABEL[w.weaponClass] ?? ''}`,
    `可装备：${usableTypesOf(ctx, w.weaponClass) || '—'}`,
    owner ? `专属：${owner}` : '',
  ].filter(Boolean).join('\n');
}

export { sampleOfLevel } from '../rules/sample';
