import { describe, expect, it } from 'vitest';
import { buildRecipeIndex, encodeCounts, enumerateCandidates, multisetKey } from '../../src/rules/recipe';
import { hero } from '../helpers';

const heroic = (id: string, name: string, chars: string[]) =>
  hero({ id, name, chars, glyph: chars[0] });
const dist = (keys: string[]) => Object.fromEntries(keys.map((k) => [k, 0.5]));

describe('配方（多重集 + 连通子集）', () => {
  it('key 与字序无关', () => {
    expect(multisetKey(encodeCounts(['玄', '冥']))).toBe(multisetKey(encodeCounts(['冥', '玄'])));
  });

  it('key 含长度：两字与三字不会误命中', () => {
    expect(multisetKey(encodeCounts(['玄', '冥']))).not.toBe(multisetKey(encodeCounts(['玄', '冥', '玄'])));
  });

  it('两字相邻即命中', () => {
    const cells = buildBoard({ '0,0': '玄', '1,0': '冥' });
    const index = buildRecipeIndex([heroic('h1', '玄冥', ['玄', '冥'])]);
    const res = enumerateCandidates(cells, index, dist(['0,0', '1,0']), () => 'R');
    expect(res.candidates).toHaveLength(1);
    expect(res.candidates[0]!.heroId).toBe('h1');
    expect(res.candidates[0]!.cells).toHaveLength(2);
  });

  it('不连通不命中', () => {
    const cells = buildBoard({ '0,0': '玄', '5,0': '冥' });
    const index = buildRecipeIndex([heroic('h1', '玄冥', ['玄', '冥'])]);
    const res = enumerateCandidates(cells, index, dist(['0,0', '5,0']), () => 'R');
    expect(res.candidates).toHaveLength(0);
  });

  it('剂量剪枝：单字超过配方上限直接剪掉', () => {
    const cells = buildBoard({ '0,0': '玄', '1,0': '玄', '2,0': '玄' });
    const index = buildRecipeIndex([heroic('h1', '玄冥', ['玄', '冥'])]);
    const res = enumerateCandidates(cells, index, dist(['0,0', '1,0', '2,0']), () => 'R');
    expect(res.candidates).toHaveLength(0);
  });

  it('重复字配方按重数匹配', () => {
    const cells = buildBoard({ '0,0': '叠', '1,0': '叠' });
    const index = buildRecipeIndex([heroic('h1', '叠叠', ['叠', '叠'])]);
    const res = enumerateCandidates(cells, index, dist(['0,0', '1,0']), () => 'R');
    expect(res.candidates[0]?.heroId).toBe('h1');
  });

  it('同一英雄只保留一个代表子集', () => {
    const cells = buildBoard({ '0,0': '玄', '1,0': '冥', '1,1': '冥' });
    const index = buildRecipeIndex([heroic('h1', '玄冥', ['玄', '冥'])]);
    const res = enumerateCandidates(cells, index, dist(['0,0', '1,0', '1,1']), () => 'R');
    expect(res.candidates.filter((c) => c.heroId === 'h1')).toHaveLength(1);
  });

  it('五字连通最多 5 层，不无限枚举', () => {
    const cells = buildBoard({ '0,0': '一', '1,0': '二', '2,0': '三', '3,0': '四', '4,0': '五' });
    const index = buildRecipeIndex([heroic('h1', '一二三四五', ['一', '二', '三', '四', '五'])]);
    const res = enumerateCandidates(cells, index, dist(['0,0', '1,0', '2,0', '3,0', '4,0']), () => 'R');
    expect(res.candidates[0]?.cells).toHaveLength(5);
  });

  it('框选只影响匹配范围', () => {
    const cells = buildBoard({ '0,0': '玄', '1,0': '冥', '2,0': '玄', '3,0': '冥' });
    const index = buildRecipeIndex([heroic('h1', '玄冥', ['玄', '冥'])]);
    const res = enumerateCandidates(cells, index, dist(['0,0', '1,0', '2,0', '3,0']), () => 'R', {
      selection: new Set(['2,0', '3,0']),
    });
    expect(res.candidates[0]!.cells).toEqual(['2,0', '3,0']);
  });

  it('previewStar 取子集最低兵级', () => {
    const cells = buildBoard({ '0,0': '玄', '1,0': '冥' });
    const index = buildRecipeIndex([heroic('h1', '玄冥', ['玄', '冥'])]);
    const res = enumerateCandidates(cells, index, dist(['0,0', '1,0']), () => 'R', {
      tileLevel: (k) => (k === '0,0' ? 3 : 1),
    });
    expect(res.candidates[0]!.previewStar).toBe(1);
  });

  it('英雄格阻断连通', () => {
    const cells = buildBoard({ '0,0': '玄', '1,0': '-', '2,0': '冥' });
    cells['1,0']!.content = { kind: 'hero', heroUid: 9 };
    const index = buildRecipeIndex([heroic('h1', '玄冥', ['玄', '冥'])]);
    const res = enumerateCandidates(cells, index, dist(['0,0', '2,0']), () => 'R');
    expect(res.candidates).toHaveLength(0);
  });
});

function buildBoard(spec: Record<string, string>) {
  const cells: Record<string, import('../../src/config/types').CellState> = {};
  let id = 1;
  for (const [key, ch] of Object.entries(spec)) {
    const [c, r] = key.split(',').map(Number);
    cells[key] = ch === '-'
      ? { key, col: c!, row: r!, content: { kind: 'empty' }, sealedUntilTick: 0 }
      : { key, col: c!, row: r!, content: { kind: 'char', char: ch, tileId: id++ }, sealedUntilTick: 0 };
  }
  return cells;
}
