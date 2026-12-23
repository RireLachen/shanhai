/**
 * v8 英雄一览（纯派生，只读）：本局已合成英雄的姓名 / 类型 / 品阶 / 将星 / 武器 / 简介。
 * 规则层不引用渲染层，也不读 DOM；渲染层只负责把这里的数据画成面板。
 */
import type { BattleState } from '../config/types';
import type { GameContext } from '../config/index';

export interface HeroRosterRow {
  uid: number;
  heroId: string;
  name: string;
  /** 类型 id（渲染层映射中文名） */
  type: string;
  /** 品阶 id（R/SR/SSR/UR，渲染层映射中文名） */
  rank: string;
  element: string | null;
  star: number;
  chars: string[];
  weaponId: string | null;
  weaponName: string;
  bio: string;
}

/** 按合成顺序（uid）列出本局英雄；空手武器名为「空手」 */
export function heroRosterRows(battle: BattleState, ctx: GameContext): HeroRosterRow[] {
  const rows: HeroRosterRow[] = [];
  for (const hero of Object.values(battle.heroes)) {
    const cfg = ctx.heroesById.get(hero.heroId);
    if (!cfg) continue;
    const weapon = hero.weaponId ? ctx.weaponsById.get(hero.weaponId) : null;
    rows.push({
      uid: hero.uid,
      heroId: cfg.id,
      name: cfg.name,
      type: cfg.type,
      rank: cfg.rank,
      element: cfg.element,
      star: hero.star,
      chars: [...cfg.chars],
      weaponId: weapon?.id ?? null,
      weaponName: weapon?.name ?? '空手',
      bio: cfg.bio ?? '',
    });
  }
  return rows.sort((a, c) => a.uid - c.uid);
}

/** 面板重绘签名：英雄集合、将星、武器变化才重绘 */
export function rosterSignatureOf(battle: BattleState): string {
  return Object.values(battle.heroes)
    .map((h) => `${h.uid}:${h.heroId}:${h.star}:${h.weaponId ?? ''}`)
    .sort()
    .join('|');
}
