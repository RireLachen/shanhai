/**
 * 可复现随机（mulberry32），状态为单个 32 位整数，可序列化进 BattleState。
 * 规则/模拟层禁止 Math.random()，统一走这里。
 */

export interface RngResult {
  value: number;
  state: number;
}

/** 单步推进：返回 [0,1) 的值与新状态 */
export function nextRandom(state: number): RngResult {
  let a = (state + 0x6d2b79f5) >>> 0;
  let t = a;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, state: a };
}

/** [0, n) 的整数 */
export function nextInt(state: number, n: number): { value: number; state: number } {
  const r = nextRandom(state);
  return { value: Math.min(n - 1, Math.floor(r.value * n)), state: r.state };
}

export function pickOne<T>(state: number, items: readonly T[]): { value: T; state: number } {
  const r = nextInt(state, items.length);
  const value = items[r.value];
  if (value === undefined) {
    throw new Error('随机取值为空：配置数组不得为空');
  }
  return { value, state: r.state };
}

export function seedFromString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
