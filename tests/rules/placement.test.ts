import { describe, expect, it } from 'vitest';
import { dominoCandidates, maxMatching, placeHeroPair } from '../../src/rules/placement';
import type { CellKey, PairProbe } from '../../src/config/types';

const probe = (arcs: Record<string, number>, dists: Record<string, number> = {}): PairProbe => ({
  arcOf: (k: CellKey) => arcs[k] ?? 0,
  distOf: (k: CellKey) => dists[k] ?? 0.5,
});

describe('v6 placement：骨牌落位', () => {
  it('dominoCandidates 只产出子集内的 4-邻接对', () => {
    expect(dominoCandidates(['0,0', '1,0', '0,1', '1,1', '5,5'])).toHaveLength(4);
    expect(dominoCandidates(['0,0', '2,0'])).toHaveLength(0);
  });

  it('placeHeroPair 先比弧长，再比距路，最后按行/列', () => {
    const byArc = placeHeroPair(['0,0', '1,0', '2,0'], probe({ '0,0': 10 }));
    expect(byArc.cells).toEqual(['0,0', '1,0']);
    expect(byArc.anchor).toBe('0,0');
    expect(byArc.orient).toBe('h');

    const byDist = placeHeroPair(['0,0', '1,0', '2,0'], probe({}, { '0,0': 0.5, '1,0': 0.5, '2,0': 0.1 }));
    expect(byDist.cells).toEqual(['1,0', '2,0']);

    const byCol = placeHeroPair(['0,0', '1,0', '2,0'], probe({}, { '0,0': 0.5, '1,0': 0.5, '2,0': 0.5 }));
    expect(byCol.cells).toEqual(['0,0', '1,0']);

    const vertical = placeHeroPair(['3,3', '3,4'], probe({}));
    expect(vertical.orient).toBe('v');
    expect(vertical.anchor).toBe('3,3');
  });

  it('maxMatching 不能由连通性推出', () => {
    expect(maxMatching(['0,0', '1,0', '2,0', '3,0'])).toBe(2);
    expect(maxMatching(['0,0', '1,0', '0,1', '1,1'])).toBe(2);
    // 星形：中心 4 邻，最大匹配仍为 1
    expect(maxMatching(['1,1', '0,1', '2,1', '1,0', '1,2'])).toBe(1);
  });
});
