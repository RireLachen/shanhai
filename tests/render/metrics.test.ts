import { describe, expect, it } from 'vitest';
import { cellOrigin, enemyFontSize, gapOf, heroRect, marginOf, metricsOf, nameType, pitchOf, safetyOf } from '../../src/render/metrics';

describe('v6 渲染度量：档位 / 通道 / 名字', () => {
  it('pitchOf 在五个断点视口取值，vw≥1024 恒定 ≥44', () => {
    const views: [number, number, number, number, number][] = [
      [1440, 900, 1120, 740, 48],
      [1366, 768, 1046, 608, 44],
      [1280, 800, 960, 640, 44],
      [1024, 768, 1024, 612, 44],
      [768, 1024, 768, 800, 36],
    ];
    for (const [vw, , stageW, stageH, expectP] of views) {
      const s = safetyOf(vw);
      const p = pitchOf(20, 12, stageW - 2 * s, stageH, vw);
      expect(p).toBe(expectP);
      if (vw >= 1024) expect(p).toBeGreaterThanOrEqual(44);
      if (vw < 1024) expect(p).toBe(36);
      const m = metricsOf(p, 20, 12);
      expect(m.boardW).toBeLessThanOrEqual(stageW - 2 * s + 1e-6);
      expect(m.boardH).toBeLessThanOrEqual(stageH + 1e-6);
      expect(m.g).toBe(Math.round(0.22 * p));
      expect(m.b).toBe(p - m.g);
    }
  });

  it('1366 档：p=44 / g=10 / 棋盘 932×580；1440 档：p=48 / 棋盘 1017×633', () => {
    const m44 = metricsOf(44, 20, 12);
    expect(m44.g).toBe(10);
    expect(m44.b).toBe(34);
    expect(m44.m).toBe(marginOf(44));
    expect([m44.boardW, m44.boardH]).toEqual([932, 580]);
    const m48 = metricsOf(48, 20, 12);
    expect(m48.g).toBe(11);
    expect([m48.boardW, m48.boardH]).toEqual([1017, 633]);
    expect(gapOf(44)).toBe(10);
  });

  it('nameType 完整名字不缩写：44/48 档数值与两行规则', () => {
    const table44 = [26, 19, 18, 14, 14, 14];
    const table48 = [29, 21, 19, 16, 16, 16];
    for (let n = 2; n <= 7; n++) {
      const a = nameType(n, 88, 34);
      const b = nameType(n, 96, 37);
      expect(a.fs).toBe(table44[n - 2]!);
      expect(b.fs).toBe(table48[n - 2]!);
      expect(a.lines).toBe(n >= 5 ? 2 : 1);
      const per = Math.ceil(n / a.lines);
      expect(per * a.lines).toBeGreaterThanOrEqual(n);
      expect(a.fs).toBeGreaterThanOrEqual(13);
    }
    // 36 档为已知偏差：允许 12px，但仍不省略
    const narrow = nameType(5, 72, 28);
    expect(narrow.fs).toBeGreaterThanOrEqual(12);
  });

  it('2 格牌几何：横 88×34、竖旋转后 34×88 覆盖两格', () => {
    const m = metricsOf(44, 20, 12);
    const origin = cellOrigin(3, 4, m);
    expect(origin.x).toBe(m.m + m.g + 3 * 44);
    const hRect = heroRect(['3,4', '4,4'], m);
    expect(hRect).toEqual({ x: origin.x, y: origin.y, w: 88, h: 34 });
    const vRect = heroRect(['3,4', '3,5'], m);
    expect(vRect).toEqual({ x: origin.x, y: origin.y, w: 34, h: 88 });
  });

  it('敌人字号 0.58p 且 ≥18px（允许外扩出通道）', () => {
    expect(enemyFontSize(44)).toBeCloseTo(25.52, 2);
    expect(enemyFontSize(36)).toBeGreaterThanOrEqual(18);
    for (const p of [36, 40, 44, 48, 52, 56, 64]) {
      expect(enemyFontSize(p)).toBeGreaterThanOrEqual(18);
      expect(enemyFontSize(p)).toBeLessThanOrEqual(p - gapOf(p));
    }
  });
});
