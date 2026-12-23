import { describe, expect, it } from 'vitest';
import { drawBatch, gapChars, heroCharPool, reshuffleChars } from '../../src/rules/draw';

const ctx = (over: Partial<Parameters<typeof drawBatch>[3]> = {}) => ({
  drawsUsed: 0,
  noProgressDraws: 0,
  boardChars: new Set<string>(),
  recipes: [],
  ...over,
});

describe('祈字', () => {
  it('每次固定 6 字', () => {
    const res = drawBatch(12345, ['玄'], ['山', '水', '火', '土'], ctx());
    expect(res.batch).toHaveLength(6);
  });

  it('同批同字 ≤2', () => {
    const res = drawBatch(999, ['玄'], ['山', '水', '火'], ctx());
    const counts = new Map<string, number>();
    for (const c of res.batch) counts.set(c, (counts.get(c) ?? 0) + 1);
    for (const n of counts.values()) expect(n).toBeLessThanOrEqual(2);
  });

  it('相同 rng 状态结果完全一致（可固定种子复现）', () => {
    const a = drawBatch(42, ['玄', '冥'], ['山', '水'], ctx());
    const b = drawBatch(42, ['玄', '冥'], ['山', '水'], ctx());
    expect(a.batch).toEqual(b.batch);
    expect(a.rngState).toBe(b.rngState);
  });

  it('普通字池只出普通字，英雄字池只出英雄字', () => {
    for (let seed = 1; seed < 40; seed++) {
      const res = drawBatch(seed * 7919, ['甲'], ['乙'], ctx());
      for (const c of res.batch) expect(['甲', '乙']).toContain(c);
    }
  });

  it('保底 A：每 5 次至少 1 张缺口字', () => {
    const res = drawBatch(7, ['甲'], ['丙', '丁'], ctx({ drawsUsed: 4, recipes: [{ heroId: 'h', chars: ['甲', '乙'] }], boardChars: new Set(['甲']) }));
    expect(res.batch).toContain('乙');
  });

  it('保底 B：连续 3 次无进展后强制缺口字', () => {
    const res = drawBatch(7, ['甲'], ['丙'], ctx({ noProgressDraws: 3, recipes: [{ heroId: 'h', chars: ['甲', '乙'] }], boardChars: new Set(['甲']) }));
    expect(res.batch).toContain('乙');
  });

  it('缺口字只含「已有一部分的英雄」缺的字', () => {
    const gaps = gapChars(ctx({ recipes: [{ heroId: 'h', chars: ['甲', '乙'] }, { heroId: 'g', chars: ['丙', '丁'] }], boardChars: new Set(['甲']) }));
    expect(gaps).toEqual(['乙']);
  });

  it('洗牌保持张数', () => {
    const res = reshuffleChars(88, ['甲', '乙', '丙', '丁', '戊', '己'], ['甲'], ['乙', '丙']);
    expect(res.batch).toHaveLength(6);
  });

  it('英雄字权重 = 配方字出现次数展开', () => {
    expect(heroCharPool([{ chars: ['甲', '乙', '乙'] }])).toEqual(['甲', '乙', '乙']);
  });
});
