/** 类型克制（6×6，数据来自 types.json）与五行克制；合成后裁切 [0.64,1.56]（K-12） */
import type { Element, TypeId } from '../config/types';
import { COUNTER_MAX, COUNTER_MIN } from '../config/constants';

export const ELEMENT_BEATS: Record<Element, Element> = {
  金: '木',
  木: '土',
  土: '水',
  水: '火',
  火: '金',
};

export function typeCounterMul(counter: Record<TypeId, Record<TypeId, number>>, attacker: TypeId, defender: TypeId): number {
  return counter[attacker]?.[defender] ?? 1.0;
}

export function elementCounterMul(attacker: Element | null, defender: Element | null): number {
  if (!attacker || !defender) return 1.0;
  if (ELEMENT_BEATS[attacker] === defender) return 1.25;
  if (ELEMENT_BEATS[defender] === attacker) return 0.8;
  return 1.0;
}

/** 先乘后裁：只裁乘积，不单独裁每一项 */
export function counterCombo(typeMul: number, elemMul: number): number {
  return Math.min(COUNTER_MAX, Math.max(COUNTER_MIN, typeMul * elemMul));
}
