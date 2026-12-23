import { describe, expect, it } from 'vitest';
import { drawCharges, expandCost, expandCosts, starsForQi, waveGold } from '../../src/rules/economy';
import { level1, makeContext } from '../helpers';

describe('经济 / 星级', () => {
  it('扩建三档费用 60/110/180', () => {
    const ctx = makeContext();
    const level = ctx.levels.find((l) => l.expansions.length === 3)!;
    expect(expandCosts(level)).toEqual([60, 110, 180]);
    expect(expandCost(level, 0)).toBe(60);
    expect(expandCost(level, 3)).toBeNull();
  });

  it('祈字次数 = floor(击杀权重/8) − 已用，上限 2', () => {
    expect(drawCharges(0, 0)).toBe(0);
    expect(drawCharges(8, 0)).toBe(1);
    expect(drawCharges(23, 0)).toBe(2);
    expect(drawCharges(24, 1)).toBe(2);
    expect(drawCharges(8, 1)).toBe(0);
  });

  it('波次奖励 15 + 5×波序', () => {
    expect(waveGold(1)).toBe(20);
    expect(waveGold(10)).toBe(65);
  });

  it('★★ = 通关气运 ≥15', () => {
    expect(starsForQi(14, 15)).toBe(1);
    expect(starsForQi(15, 15)).toBe(2);
  });

  it('关 1 配置与常量一致', () => {
    const level = level1(makeContext());
    expect(level.initialQi).toBe(30);
    expect(level.starThresholds.twoStarQi).toBe(15);
  });
});
