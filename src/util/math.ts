/** 通用数学与格式化 */

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function floor(v: number): number {
  return Math.floor(v);
}

export function round(v: number): number {
  return Math.round(v);
}

/** 秒 → tick（§2.8） */
export function secToTicks(sec: number, ticksPerSec = 30): number {
  return Math.max(0, Math.round(sec * ticksPerSec));
}

/** tick → 「分:秒」 */
export function formatDuration(ticks: number, ticksPerSec = 30): string {
  const totalSec = Math.max(0, Math.floor(ticks / ticksPerSec));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}分${String(s).padStart(2, '0')}秒`;
}

/** 千分位不必要，保留整数显示 */
export function formatInt(v: number): string {
  return String(Math.floor(v));
}

export function formatPct(v: number): string {
  return `${Math.round(v * 100)}%`;
}
