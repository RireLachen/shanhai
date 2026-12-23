import { describe, expect, it } from 'vitest';
import {
  applyReflect,
  hasTemplate,
  nextRotateElement,
  nextRotateTickOf,
  nextSummonTickOf,
  rotateDue,
  splitTriggers,
  summonDue,
} from '../../src/rules/boss';

describe('BOSS 四模板', () => {
  it('T1 五行轮转按 金→木→水→火→土', () => {
    let idx = 0;
    const seq: string[] = [];
    for (let i = 0; i < 5; i++) {
      const r = nextRotateElement(idx);
      idx = r.rotateIndex;
      seq.push(r.element);
    }
    expect(seq).toEqual(['木', '水', '火', '土', '金']);
  });

  it('轮转/召唤按 tick 触发', () => {
    expect(rotateDue(599, 600)).toBe(false);
    expect(rotateDue(600, 600)).toBe(true);
    expect(summonDue(449, 450)).toBe(false);
    expect(summonDue(450, 450)).toBe(true);
    expect(nextRotateTickOf(0)).toBe(600);
    expect(nextSummonTickOf(0)).toBe(450);
  });

  it('T2 在 70% / 40% 各触发一次', () => {
    expect(splitTriggers(1000, 690, [])).toEqual([0.7]);
    expect(splitTriggers(1000, 390, [])).toEqual([0.7, 0.4]);
    expect(splitTriggers(1000, 390, [0.7])).toEqual([0.4]);
    expect(splitTriggers(1000, 390, [0.7, 0.4])).toEqual([]);
  });

  it('T3 反震只作用于远程来源', () => {
    expect(applyReflect(200, true)).toEqual({ amount: 140, stopTicks: 12 });
    expect(applyReflect(200, false)).toEqual({ amount: 200, stopTicks: 0 });
  });

  it('模板判定', () => {
    expect(hasTemplate(['T1', 'T4'], 'T4')).toBe(true);
    expect(hasTemplate(['T1'], 'T2')).toBe(false);
  });
});
