/** D-10 回归：投喂点数/将星点数必须进入阵台重绘签名 */
import { describe, it, expect } from 'vitest';
import type { BattleState } from '../../src/config/types';
import { boardSignature } from '../../src/render/sig';

type Sig = Pick<BattleState, 'cells' | 'tiles' | 'heroes'>;

function base(): Sig {
  return {
    cells: {
      '0,0': { content: { kind: 'char', char: '村', tileId: 1 } },
      '1,0': { content: { kind: 'hero', heroUid: 5 } },
    },
    tiles: { 1: { tileId: 1, char: '村', level: 2, feedPoints: 0 } },
    heroes: { 5: { uid: 5, heroId: 'jingwei', cellKey: '1,0', star: 2, starPoints: 0, weaponId: null } },
  } as unknown as Sig;
}

describe('阵台重绘签名（D-10）', () => {
  it('投喂点数变化立即改变签名（字牌与英雄两条路径）', () => {
    const before = base();
    const sig0 = boardSignature(before);

    // 字牌投喂：L2 目标 +1 点 → 进度环 0% → 25%
    const tileCase = base();
    tileCase.tiles[1]!.feedPoints = 1;
    expect(boardSignature(tileCase)).not.toBe(sig0);

    // 英雄投喂：将星点数 +1 → 进度环 0% → 8%
    const heroCase = base();
    heroCase.heroes[5]!.starPoints = 1;
    expect(boardSignature(heroCase)).not.toBe(sig0);

    // 同一点数不产生抖动（幂等）
    expect(boardSignature(tileCase)).toBe(boardSignature(tileCase));
  });
});
