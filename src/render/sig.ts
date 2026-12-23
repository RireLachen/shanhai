/** 阵台重绘签名：任何会影响 token 外观的状态都必须进入签名（D-10 回归点） */
import type { BattleState } from '../config/types';

/**
 * 触发重建的字段：
 * - 字牌：格位、字、兵级、**投喂点数**（进度环唯一输入）
 * - 英雄：格位、武器、将星、**将星点数**（进度环唯一输入）
 * 若漏掉投喂点数，投喂后只有等下一次其它状态变化才会重绘（历史缺陷 D-10）。
 */
export function boardSignature(b: Pick<BattleState, 'cells' | 'tiles' | 'heroes'>): string {
  const parts: string[] = [];
  for (const key of Object.keys(b.cells).sort()) {
    const c = b.cells[key]!;
    if (c.content.kind === 'char') {
      const t = b.tiles[c.content.tileId];
      parts.push(`${key}c${c.content.char}${t?.level ?? 1}:${t?.feedPoints ?? 0}`);
    } else if (c.content.kind === 'hero') {
      parts.push(`${key}h${c.content.heroUid}`);
    }
  }
  for (const hero of Object.values(b.heroes)) {
    const cells = hero.cells && hero.cells.length > 0 ? hero.cells.join('/') : hero.cellKey;
    parts.push(`hero${hero.uid}:${hero.weaponId ?? ''}:${hero.star}:${hero.starPoints ?? 0}:${cells}:${hero.orient ?? ''}`);
  }
  return parts.join('|');
}
