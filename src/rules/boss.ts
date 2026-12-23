/** BOSS 四模板（设计 §3.9；T3 默认 A2：远程伤害 ×0.7 + 0.4s 停火） */
import type { BossTemplate, Element } from '../config/types';
import { BOSS_ROTATE_TICKS, BOSS_SPLIT_THRESHOLDS, BOSS_SUMMON_TICKS, REFLECT_MUL, REFLECT_STOP_TICKS } from '../config/constants';

export const ELEMENT_CYCLE: Element[] = ['金', '木', '水', '火', '土'];

export function nextRotateElement(rotateIndex: number): { element: Element; rotateIndex: number } {
  const idx = (rotateIndex + 1) % ELEMENT_CYCLE.length;
  return { element: ELEMENT_CYCLE[idx]!, rotateIndex: idx };
}

export function rotateDue(tick: number, nextRotateTick: number): boolean {
  return tick >= nextRotateTick;
}

export function summonDue(tick: number, nextSummonTick: number): boolean {
  return tick >= nextSummonTick;
}

export function nextSummonTickOf(tick: number): number {
  return tick + BOSS_SUMMON_TICKS;
}

export function nextRotateTickOf(tick: number): number {
  return tick + BOSS_ROTATE_TICKS;
}

/** 分裂：HP 首次跌破 70% / 40% 各触发一次 */
export function splitTriggers(maxHp: number, hp: number, splitDone: number[]): number[] {
  const out: number[] = [];
  for (const th of BOSS_SPLIT_THRESHOLDS) {
    if (hp <= maxHp * th && !splitDone.includes(th)) out.push(th);
  }
  return out;
}

export function hasTemplate(templates: BossTemplate[], t: BossTemplate): boolean {
  return templates.includes(t);
}

/** T3 反震：仅远程来源（弓弩/枪矛）受影响 */
export function applyReflect(amount: number, rangedSource: boolean): { amount: number; stopTicks: number } {
  if (!rangedSource) return { amount, stopTicks: 0 };
  return { amount: Math.max(1, Math.floor(amount * REFLECT_MUL)), stopTicks: REFLECT_STOP_TICKS };
}
