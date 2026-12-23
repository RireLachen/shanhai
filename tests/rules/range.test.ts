import { describe, expect, it } from 'vitest';
import {
  bucketOf,
  buildCoverage,
  channelLanes,
  channelStats,
  coverageForCell,
  isAttackable,
  mapStats,
} from '../../src/rules/range';
import { makeContext, level1 } from '../helpers';

const line = { points: [{ x: 0, y: 0 }, { x: 10, y: 0 }], length: 10 };

describe('射程（弧长区间）', () => {
  it('近战格 0.75 能打到贴着路线的敌人', () => {
    const table = buildCoverage([[0, 0]], line, [0.75, 2]);
    expect(isAttackable(table.cells['0,0'], 0.75, 0.5)).toBe(true);
  });

  it('距离 2.0 的格在 0.75 射程外', () => {
    const cov = coverageForCell({ x: 5, y: 2 }, line.points, [0.75]);
    expect(cov.coveredArc['0.75']).toBe(0);
  });

  it('射程桶按 0.05 取整', () => {
    expect(bucketOf(0.74)).toBe(0.75);
    expect(bucketOf(1.249)).toBe(1.25);
  });

  it('区间端点包含在可攻击范围（二分边界）', () => {
    const table = buildCoverage([[0, 0]], line, [0.75]);
    const arc = table.cells['0,0']!.byRange['0.75']![0]!;
    expect(isAttackable(table.cells['0,0'], 0.75, arc.s0)).toBe(true);
    expect(isAttackable(table.cells['0,0'], 0.75, arc.s1)).toBe(true);
  });

  it('同一格折返两次 → 两段不连续区间（交叉火力）', () => {
    const snake = { points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 2 }, { x: 0, y: 2 }], length: 24 };
    const cov = coverageForCell({ x: 5.5, y: 1.5 }, snake.points, [2.0]);
    expect(cov.byRange['2']!.length).toBeGreaterThanOrEqual(2);
    expect(cov.crossfire['2']).toBeGreaterThanOrEqual(2);
  });

  it('关 1 通道图：无死格 / 贴路 / 双侧夹道 / 覆盖率与交叉火力新口径', () => {
    const ctx = makeContext();
    const level = level1(ctx);
    const table = ctx.coverage(level);
    const stats = mapStats(table.cells, level.capacity);
    expect(stats.deadCells).toBe(0);
    expect(stats.coverageRate).toBeGreaterThanOrEqual(0.95);
    expect(stats.crossfireCells).toBeGreaterThanOrEqual(Math.ceil(level.capacity * 0.5));

    const ch = channelStats(table.cells, level.route);
    expect(ch.twoSidedRate).toBe(1);
    expect(ch.minSideCells).toBeGreaterThanOrEqual(2);
    expect(ch.aboveArcRate).toBeGreaterThanOrEqual(0.12);
    expect(ch.belowArcRate).toBeGreaterThanOrEqual(0.12);

    // 所有可布阵格都在路线 0.75 内（贴路才有输出）
    for (const [c, r] of level.buildable) {
      expect(table.cells[`${c},${r}`]!.distToPath).toBeLessThanOrEqual(0.75);
    }
  });

  it('关 1 路线从阵台中部穿过：折返线不贴上/下边缘，且每条通道上下两侧都能攻击', () => {
    const ctx = makeContext();
    const level = level1(ctx);
    const lanes = channelLanes(level.route);
    expect(lanes.length).toBeGreaterThanOrEqual(2);
    for (const lane of lanes) {
      expect(lane.y).toBeGreaterThanOrEqual(1);
      expect(lane.y).toBeLessThanOrEqual(level.grid.rows - 1);
    }
    // 每条通道：上（y−1）与下（y）两行都有可布阵格，且 0.75 射程覆盖到该通道段
    const table = ctx.coverage(level);
    const laneCovered = (row: number, lane: { s0: number; s1: number }) =>
      level.buildable
        .filter(([, r]) => r === row)
        .map(([c]) => `${c},${row}`)
        .filter((k) => {
          const arcs = table.cells[k]?.byRange['0.75'] ?? [];
          return arcs.some((iv) => Math.min(iv.s1, lane.s1) > Math.max(iv.s0, lane.s0));
        });
    for (const lane of lanes) {
      expect(laneCovered(lane.y - 1, lane).length).toBeGreaterThanOrEqual(1);
      expect(laneCovered(lane.y, lane).length).toBeGreaterThanOrEqual(1);
    }
  });

  it('20 关通道图：双侧夹道 / 贴路 / 覆盖率与交叉火力全线达标', () => {
    const ctx = makeContext();
    for (const level of ctx.levels) {
      const table = ctx.coverage(level);
      const stats = mapStats(table.cells, level.capacity);
      const ch = channelStats(table.cells, level.route);
      expect(stats.deadCells, `${level.id} 死格`).toBe(0);
      expect(stats.coverageRate, `${level.id} 覆盖率`).toBeGreaterThanOrEqual(0.95);
      expect(stats.crossfireCells, `${level.id} 交叉火力`).toBeGreaterThanOrEqual(Math.ceil(level.capacity * 0.5));
      expect(ch.twoSidedRate, `${level.id} 双侧`).toBe(1);
      expect(ch.minSideCells, `${level.id} 单侧格数`).toBeGreaterThanOrEqual(2);
      for (const [c, r] of level.buildable) {
        expect(table.cells[`${c},${r}`]!.distToPath, `${level.id} 贴路`).toBeLessThanOrEqual(0.75);
      }
    }
  });
});
