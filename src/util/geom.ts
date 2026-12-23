/** 几何工具：点到线段距离、折线弧长、按弧长取点、投影 */
import type { Vec2 } from '../config/types';

export interface Projection {
  /** 沿折线的弧长 */
  s: number;
  /** 到折线的最短距离（格） */
  dist: number;
}

export function dist(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

export function pointSegmentDistance(p: Vec2, a: Vec2, b: Vec2): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len2 = abx * abx + aby * aby;
  if (len2 === 0) return dist(p, a);
  let t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2;
  t = Math.max(0, Math.min(1, t));
  const proj = { x: a.x + abx * t, y: a.y + aby * t };
  return dist(p, proj);
}

export function polylineLength(points: Vec2[]): number {
  let sum = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (!a || !b) continue;
    sum += dist(a, b);
  }
  return sum;
}

/** 按弧长 s 取折线上的点（超出范围自动夹取端点） */
export function pointAtS(points: Vec2[], s: number): Vec2 {
  if (points.length === 0) return { x: 0, y: 0 };
  const first = points[0] as Vec2;
  if (s <= 0) return { x: first.x, y: first.y };
  let acc = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (!a || !b) continue;
    const segLen = dist(a, b);
    if (acc + segLen >= s) {
      const t = segLen === 0 ? 0 : (s - acc) / segLen;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    acc += segLen;
  }
  const last = points[points.length - 1] as Vec2;
  return { x: last.x, y: last.y };
}

/** 点到折线的最近距离与投影弧长 */
export function projectToPolyline(points: Vec2[], p: Vec2): Projection {
  let best: Projection = { s: 0, dist: Number.POSITIVE_INFINITY };
  let offset = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (!a || !b) continue;
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const segLen = Math.sqrt(abx * abx + aby * aby);
    if (segLen === 0) continue;
    const ux = abx / segLen;
    const uy = aby / segLen;
    let t = (p.x - a.x) * ux + (p.y - a.y) * uy;
    t = Math.max(0, Math.min(segLen, t));
    const proj = { x: a.x + ux * t, y: a.y + uy * t };
    const d = dist(p, proj);
    if (d < best.dist) best = { s: offset + t, dist: d };
    offset += segLen;
  }
  return best;
}
