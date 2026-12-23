/**
 * 射程判定：弧长区间预计算 + 射程桶 + 二分查询（设计 §3.1；历史坑 K-01）
 * 语义：格心到路线任意一点距离 ≤ range 的弧段集合；不是「到路径单点距离」。
 */
import type { CellKey, CoverageTable, Interval, RangeCoverage, RouteConfig, Vec2 } from '../config/types';

export function bucketOf(range: number): number {
  return Math.round(range * 20) / 20;
}

export function bucketKey(range: number): string {
  return String(bucketOf(range));
}

export function deriveBuckets(ranges: number[]): number[] {
  const set = new Set<number>();
  for (const r of ranges) set.add(bucketOf(r));
  return [...set].sort((a, b) => a - b);
}

function mergeIntervals(list: Interval[], eps = 0.05): Interval[] {
  if (list.length === 0) return [];
  const sorted = [...list].sort((a, b) => a.s0 - b.s0);
  const out: Interval[] = [];
  let cur: Interval | null = null;
  for (const it of sorted) {
    if (!cur) { cur = { s0: it.s0, s1: it.s1 }; continue; }
    if (it.s0 <= cur.s1 + eps) cur.s1 = Math.max(cur.s1, it.s1);
    else { out.push(cur); cur = { s0: it.s0, s1: it.s1 }; }
  }
  if (cur) out.push(cur);
  return out;
}

export interface CellCoverageRaw {
  distToPath: number;
  byRange: Record<string, Interval[]>;
  coveredArc: Record<string, number>;
  crossfire: Record<string, number>;
}

/** 单格对单条折线的覆盖（纯函数） */
export function coverageForCell(center: Vec2, points: Vec2[], buckets: number[]): CellCoverageRaw {
  const raw: Record<string, Interval[]> = {};
  let offset = 0;
  let minDist = Number.POSITIVE_INFINITY;

  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (!a || !b) continue;
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const segLen = Math.hypot(abx, aby);
    if (segLen === 0) continue;
    const ux = abx / segLen;
    const uy = aby / segLen;
    let t = (center.x - a.x) * ux + (center.y - a.y) * uy;
    t = Math.max(0, Math.min(segLen, t));
    const px = a.x + ux * t;
    const py = a.y + uy * t;
    const d = Math.hypot(center.x - px, center.y - py);
    minDist = Math.min(minDist, d);
    for (const R of buckets) {
      if (d > R) continue;
      const half = Math.sqrt(Math.max(0, R * R - d * d));
      const s0 = offset + Math.max(0, t - half);
      const s1 = offset + Math.min(segLen, t + half);
      if (s1 > s0) (raw[bucketKey(R)] ??= []).push({ s0, s1 });
    }
    offset += segLen;
  }

  const byRange: Record<string, Interval[]> = {};
  const coveredArc: Record<string, number> = {};
  const crossfire: Record<string, number> = {};
  for (const R of buckets) {
    const k = bucketKey(R);
    const merged = mergeIntervals(raw[k] ?? []);
    byRange[k] = merged;
    coveredArc[k] = merged.reduce((s, it) => s + (it.s1 - it.s0), 0);
    crossfire[k] = merged.filter((it, i) => (i === 0 ? true : it.s0 - (merged[i - 1]?.s1 ?? 0) >= 0.5)).length;
  }
  return { distToPath: minDist, byRange, coveredArc, crossfire };
}

/** 整关预计算（开局一次，O(1) 查询） */
export function buildCoverage(cellCoords: [number, number][], route: RouteConfig, buckets: number[]): CoverageTable {
  const cells: Record<CellKey, RangeCoverage> = {};
  for (const [col, row] of cellCoords) {
    const key = `${col},${row}`;
    const cov = coverageForCell({ x: col + 0.5, y: row + 0.5 }, route.points, buckets);
    cells[key] = { cellKey: key, ...cov };
  }
  return { buckets, cells };
}

/** 弧长 s 是否可攻击（二分） */
export function isAttackable(cov: RangeCoverage | undefined, range: number, s: number): boolean {
  if (!cov) return false;
  const list = cov.byRange[bucketKey(range)];
  if (!list || list.length === 0) return false;
  let lo = 0;
  let hi = list.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const it = list[mid];
    if (!it) return false;
    if (s < it.s0) hi = mid - 1;
    else if (s > it.s1) lo = mid + 1;
    else return true;
  }
  return false;
}

export function coveredArcOf(cov: RangeCoverage | undefined, range: number): number {
  return cov?.coveredArc[bucketKey(range)] ?? 0;
}

export function crossfireOf(cov: RangeCoverage | undefined, range: number): number {
  return cov?.crossfire[bucketKey(range)] ?? 0;
}

export interface MapStats {
  deadCells: number;
  coverageRate: number;
  crossfireCells: number;
}

/** 地图硬指标（§3.1.5）：死格 0 / 覆盖率 ≥70%（r=2.0）/ 交叉点 ≥2 */
export function mapStats(cells: Record<CellKey, RangeCoverage>, capacity: number): MapStats {
  const list = Object.values(cells).slice(0, capacity);
  let dead = 0;
  let covered = 0;
  let cross = 0;
  for (const cov of list) {
    if ((cov.coveredArc[bucketKey(0.75)] ?? 0) <= 0) dead += 1;
    if ((cov.coveredArc[bucketKey(2.0)] ?? 0) >= 2) covered += 1;
    if ((cov.crossfire[bucketKey(2.0)] ?? 0) >= 2) cross += 1;
  }
  return { deadCells: dead, coverageRate: capacity > 0 ? covered / capacity : 0, crossfireCells: cross };
}

/* ---------------- 通道双侧（v3.1） ---------------- */

/** 通道水平段：路线在格缝上的水平折返段，s0/s1 为整条路线的弧长区间 */
export interface ChannelLane {
  y: number;
  x0: number;
  x1: number;
  s0: number;
  s1: number;
  dir: 1 | -1;
}

export function channelLanes(route: RouteConfig): ChannelLane[] {
  const out: ChannelLane[] = [];
  let offset = 0;
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1];
    const b = route.points[i];
    if (!a || !b) continue;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > 0 && a.y === b.y && a.x !== b.x) {
      out.push({ y: a.y, x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), s0: offset, s1: offset + len, dir: b.x > a.x ? 1 : -1 });
    }
    offset += len;
  }
  return out;
}

export interface LaneFlank {
  laneY: number;
  laneLen: number;
  /** 上侧（行 y−1）可布阵格数 / 对通道段的覆盖弧长（去重） */
  aboveCells: number;
  aboveArc: number;
  /** 下侧（行 y） */
  belowCells: number;
  belowArc: number;
}

/** 一侧贴路格对通道段的覆盖弧长：所有区间与 [lane.s0, lane.s1] 求交后合并 */
function coveredWithin(list: Interval[], lane: ChannelLane): number {
  const clipped: Interval[] = [];
  for (const it of list) {
    const s0 = Math.max(it.s0, lane.s0);
    const s1 = Math.min(it.s1, lane.s1);
    if (s1 > s0) clipped.push({ s0, s1 });
  }
  return mergeIntervals(clipped).reduce((s, it) => s + (it.s1 - it.s0), 0);
}

function flankOfRow(cells: Record<CellKey, RangeCoverage>, row: number, lane: ChannelLane, range: number): { count: number; arc: number } {
  const k = bucketKey(range);
  let count = 0;
  const intervals: Interval[] = [];
  for (const cov of Object.values(cells)) {
    const [, r] = cov.cellKey.split(',');
    if (Number(r) !== row) continue;
    const list = cov.byRange[k];
    if (!list || list.length === 0) continue;
    count += 1;
    intervals.push(...list);
  }
  return { count, arc: coveredWithin(intervals, lane) };
}

/**
 * 通道双侧审计（v3.1 新口径）：
 * 逐条水平通道段统计上/下两行的可布阵格数与覆盖弧长，判断「两侧夹道」是否成立。
 */
export function flankAudit(cells: Record<CellKey, RangeCoverage>, route: RouteConfig, range = 0.75): LaneFlank[] {
  return channelLanes(route).map((lane) => {
    const above = flankOfRow(cells, lane.y - 1, lane, range);
    const below = flankOfRow(cells, lane.y, lane, range);
    return {
      laneY: lane.y,
      laneLen: lane.s1 - lane.s0,
      aboveCells: above.count,
      aboveArc: above.arc,
      belowCells: below.count,
      belowArc: below.arc,
    };
  });
}

export interface ChannelStats {
  lanes: LaneFlank[];
  /** 上、下两侧都有可攻击格的通道段占比 */
  twoSidedRate: number;
  /** 上/下侧覆盖弧长占通道总长的比例 */
  aboveArcRate: number;
  belowArcRate: number;
  /** 全图单侧最少格数 */
  minSideCells: number;
}

export function channelStats(cells: Record<CellKey, RangeCoverage>, route: RouteConfig, range = 0.75): ChannelStats {
  const lanes = flankAudit(cells, route, range);
  const laneLen = lanes.reduce((s, l) => s + l.laneLen, 0);
  const above = lanes.reduce((s, l) => s + l.aboveArc, 0);
  const below = lanes.reduce((s, l) => s + l.belowArc, 0);
  const twoSided = lanes.filter((l) => l.aboveCells > 0 && l.belowCells > 0 && l.aboveArc > 0 && l.belowArc > 0).length;
  const minSideCells = lanes.length === 0
    ? 0
    : Math.min(...lanes.flatMap((l) => [l.aboveCells, l.belowCells]));
  return {
    lanes,
    twoSidedRate: lanes.length > 0 ? twoSided / lanes.length : 0,
    aboveArcRate: laneLen > 0 ? above / laneLen : 0,
    belowArcRate: laneLen > 0 ? below / laneLen : 0,
    minSideCells,
  };
}
