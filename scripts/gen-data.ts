/**
 * 数据生成器：data-src/*.csv + 设计数值 → public/data/*.json
 * 用法：npm run gen:data
 * 说明：路线/可布阵格由固定算法一次生成后冻结（设计 §2.6.2），运行时不生成。
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'data-src');
const OUT = path.join(ROOT, 'public', 'data');

/* ---------------- 基础表（设计 §2.1 / §2.3.1 / §2.4） ---------------- */

export const TYPE_DEFS = [
  { id: 'melee', name: '近战型', baseAtk: 52, baseRange: 0.75, baseAtkSpeed: 1.15, targetKind: 'single', antiAir: false, damageType: 'phys', innateArmorPen: 0, weaponClasses: ['sword', 'axe'], trait: '贴路输出，攻速最高' },
  { id: 'ranged', name: '远程型', baseAtk: 48, baseRange: 3.0, baseAtkSpeed: 0.85, targetKind: 'single', antiAir: false, damageType: 'phys', innateArmorPen: 0, weaponClasses: ['bow'], trait: '最远射程，可对空' },
  { id: 'pierce', name: '穿刺型', baseAtk: 44, baseRange: 2.0, baseAtkSpeed: 0.95, targetKind: 'multi', antiAir: false, damageType: 'phys', innateArmorPen: 0, weaponClasses: ['spear'], trait: '沿路线穿透，最多 3–4 目标' },
  { id: 'caster', name: '术法型', baseAtk: 40, baseRange: 1.5, baseAtkSpeed: 1.0, targetKind: 'splash', antiAir: false, damageType: 'magic', innateArmorPen: 0.3, weaponClasses: ['talisman'], trait: '溅射清场，无视 30% 抗性' },
  { id: 'guard', name: '守护型', baseAtk: 58, baseRange: 0.75, baseAtkSpeed: 0.7, targetKind: 'single', antiAir: false, damageType: 'phys', innateArmorPen: 0, weaponClasses: ['heavy'], trait: '可阻挡路线，伤害最低' },
  { id: 'support', name: '辅助型', baseAtk: 34, baseRange: 2.0, baseAtkSpeed: 1.0, targetKind: 'aura', antiAir: false, damageType: 'magic', innateArmorPen: 0, weaponClasses: ['music'], trait: '光环增益 + 减速，可对空' },
] as const;

const COUNTER: Record<string, Record<string, number>> = {
  melee: { melee: 1.0, ranged: 0.8, pierce: 1.0, caster: 1.25, guard: 0.8, support: 1.25 },
  ranged: { melee: 1.25, ranged: 1.0, pierce: 0.8, caster: 1.0, guard: 1.0, support: 1.0 },
  pierce: { melee: 1.0, ranged: 1.25, pierce: 1.0, caster: 0.8, guard: 0.8, support: 1.0 },
  caster: { melee: 0.8, ranged: 1.0, pierce: 1.0, caster: 1.0, guard: 1.25, support: 1.0 },
  guard: { melee: 0.8, ranged: 1.0, pierce: 1.25, caster: 0.8, guard: 1.0, support: 1.0 },
  support: { melee: 1.0, ranged: 1.0, pierce: 1.0, caster: 1.0, guard: 1.0, support: 1.0 },
};

export const CLASS_DEFAULT: Record<string, { range: number; atkSpeed: number; kind: string; count: number; radius: number; antiAir: boolean; damageType: string; armorPen: number }> = {
  sword: { range: 0.75, atkSpeed: 1.15, kind: 'single', count: 1, radius: 0, antiAir: false, damageType: 'phys', armorPen: 0 },
  axe: { range: 0.75, atkSpeed: 0.85, kind: 'single', count: 1, radius: 0, antiAir: false, damageType: 'phys', armorPen: 0.2 },
  bow: { range: 3.0, atkSpeed: 0.85, kind: 'single', count: 1, radius: 0, antiAir: true, damageType: 'phys', armorPen: 0 },
  spear: { range: 2.0, atkSpeed: 0.95, kind: 'multi', count: 3, radius: 0, antiAir: false, damageType: 'phys', armorPen: 0 },
  talisman: { range: 1.5, atkSpeed: 1.0, kind: 'splash', count: 0, radius: 0.75, antiAir: true, damageType: 'magic', armorPen: 0 },
  music: { range: 2.0, atkSpeed: 1.0, kind: 'aura', count: 0, radius: 1.5, antiAir: true, damageType: 'magic', armorPen: 0 },
  heavy: { range: 0.75, atkSpeed: 0.7, kind: 'single', count: 1, radius: 0, antiAir: false, damageType: 'phys', armorPen: 0 },
};

export const SWING_BY_CLASS: Record<string, string> = {
  sword: 'swing-sword', axe: 'swing-axe', bow: 'swing-bow', spear: 'swing-spear',
  talisman: 'swing-talisman', music: 'swing-music', heavy: 'swing-heavy',
};

const SKILL_BY_TYPE: Record<string, { name: string; template: string; power: number; radius: number; durationSec: number; targets: number }> = {
  melee: { name: '力劈', template: 'damage', power: 2.2, radius: 0.9, durationSec: 0, targets: 3 },
  ranged: { name: '贯日', template: 'damage', power: 2.6, radius: 0, durationSec: 0, targets: 1 },
  pierce: { name: '穿云', template: 'damage', power: 1.9, radius: 0.0, durationSec: 0, targets: 3 },
  caster: { name: '术爆', template: 'damage', power: 1.8, radius: 1.25, durationSec: 0, targets: 6 },
  guard: { name: '镇岳', template: 'control', power: 0.8, radius: 1.0, durationSec: 1.5, targets: 6 },
  support: { name: '清音', template: 'buff', power: 0, radius: 1.5, durationSec: 4, targets: 6 },
};

const ELEMENTS = ['金', '木', '水', '火', '土'] as const;

/* ---------------- CSV ---------------- */

function readCsv(name: string): Record<string, string>[] {
  const text = fs.readFileSync(path.join(SRC, name), 'utf8').trim();
  const lines = text.split(/\r?\n/);
  const header = (lines[0] ?? '').split(',');
  const rows: Record<string, string>[] = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const cells = line.split(',');
    const row: Record<string, string> = {};
    header.forEach((h, idx) => { row[h] = cells[idx] ?? ''; });
    rows.push(row);
  }
  return rows;
}

function num(v: string | undefined, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/* ---------------- 几何：路线 / 覆盖 / 可布阵格 ---------------- */

export const BUCKETS = [0.6, 0.75, 0.9, 1.0, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0, 3.5, 4.0];
export const keyOf = (r: number): string => String(Math.round(r * 20) / 20);

interface Pt { x: number; y: number }

/**
 * 蛇形折返路线：k 条水平折返 + k−1 段纵向连接，末段水平可裁剪，总长恰为 targetLen。
 * v3.1：折返线整体平移到阵台垂直中部（1 ≤ y ≤ rows−1），每条水平通道的上/下各留一行可布阵格，
 * 形成「两侧夹道」的穿行通道；左右折返段仍在阵台边缘，作为通道端头。
 */
export function genRoute(cols: number, rows: number, targetLen: number): Pt[] {
  let best: { k: number; V: number; trim: number } | null = null;
  // 优先「等距 2」蛇形：所有行都夹在两条折返线之间，交叉火力点天然充足
  for (let k2 = 2; k2 <= 12; k2++) {
    const base = k2 * cols + 2 * (k2 - 1);
    const trim2 = base - targetLen;
    if (2 * (k2 - 1) <= rows && trim2 >= 0 && trim2 <= cols - 1) {
      best = { k: k2, V: 2 * (k2 - 1), trim: trim2 };
      break;
    }
  }
  if (!best) {
    for (let sweeps = 2; sweeps <= 12; sweeps++) {
      const vmin = Math.max(2 * (sweeps - 1), targetLen - sweeps * cols);
      const vmax = Math.min(rows, targetLen - sweeps * cols + cols - 1);
      if (vmin <= vmax && vmin >= 0) {
        best = { k: sweeps, V: Math.max(vmin, 2 * (sweeps - 1)), trim: sweeps * cols + Math.max(vmin, 2 * (sweeps - 1)) - targetLen };
        break;
      }
    }
  }
  if (!best) throw new Error(`路线不可解：cols=${cols} rows=${rows} len=${targetLen}`);
  const { k } = best;
  // 统一等距 2（相邻折返线之间正好夹一行字格）；长度差额由末段裁剪/少量缩短吸收，
  // 实测最大偏差 2 格（关 17 为 98 vs 100），远小于 V-10 的 ±5% 容差。
  const V = 2 * (k - 1);
  const trim = Math.max(0, Math.min(cols - 1, k * cols + V - targetLen));
  const ys: number[] = [0];
  for (let i = 0; i < k - 1; i++) ys.push((ys[i] ?? 0) + 2);
  // 通道居中：折返带高 V，上下留白尽量相等；至少保证 1 ≤ y ≤ rows−1（两侧都有格行）
  const span = ys[ys.length - 1] ?? 0;
  const maxShift = rows - 1 - span;
  if (maxShift < 1) throw new Error(`折返带超出阵台：rows=${rows} span=${span}`);
  const shift = Math.min(maxShift, Math.max(1, Math.floor((rows - span) / 2)));
  for (let i = 0; i < ys.length; i++) ys[i] = (ys[i] ?? 0) + shift;
  // v6：末段宽度 < 4 时把 trim 均分到末两段（否则末段只剩 1–2 格，可布阵格被迫挤在极窄区间）
  let trimLast = Math.max(0, Math.min(cols - 1, k * cols + V - targetLen));
  let trimPrev = 0;
  if (cols - trimLast < 4 && trimLast >= 2) {
    trimPrev = Math.floor(trimLast / 2);
    trimLast -= trimPrev;
  }
  const pts: Pt[] = [];
  const push = (p: Pt): void => {
    const last = pts[pts.length - 1];
    if (!last || last.x !== p.x || last.y !== p.y) pts.push(p);
  };
  let prevEndX = 0;
  for (let i = 0; i < k; i++) {
    const y = ys[i] ?? 0;
    const leftToRight = i % 2 === 0;
    const isLast = i === k - 1;
    const isPrev = i === k - 2;
    const startX = i === 0 ? (leftToRight ? 0 : cols) : prevEndX;
    let endX: number;
    if (isLast) endX = startX + (leftToRight ? 1 : -1) * (cols - trimLast);
    else if (isPrev && trimPrev > 0) endX = leftToRight ? cols - trimPrev : trimPrev;
    else endX = leftToRight ? cols : 0;
    push({ x: startX, y });
    push({ x: endX, y });
    if (!isLast) push({ x: endX, y: ys[i + 1] ?? y });
    prevEndX = endX;
  }
  return pts;
}

export function polylineLen(pts: Pt[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    s += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return s;
}

interface CellCov { dist: number; arcs: Record<string, { s0: number; s1: number }[]>; covered: Record<string, number>; crossfire: Record<string, number> }

export function coverageForCell(center: Pt, pts: Pt[]): CellCov {
  const raw: Record<string, { s0: number; s1: number }[]> = {};
  let offset = 0;
  let minDist = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const segLen = Math.hypot(abx, aby);
    if (segLen === 0) continue;
    const ux = abx / segLen;
    const uy = aby / segLen;
    let t = (center.x - a.x) * ux + (center.y - a.y) * uy;
    t = Math.max(0, Math.min(segLen, t));
    const d = Math.hypot(center.x - (a.x + ux * t), center.y - (a.y + uy * t));
    minDist = Math.min(minDist, d);
    for (const R of BUCKETS) {
      if (d > R) continue;
      const half = Math.sqrt(Math.max(0, R * R - d * d));
      const s0 = offset + Math.max(0, t - half);
      const s1 = offset + Math.min(segLen, t + half);
      if (s1 > s0) (raw[keyOf(R)] ??= []).push({ s0, s1 });
    }
    offset += segLen;
  }
  const covered: Record<string, number> = {};
  const crossfire: Record<string, number> = {};
  const arcs: Record<string, { s0: number; s1: number }[]> = {};
  for (const R of BUCKETS) {
    const kk = keyOf(R);
    const list = (raw[kk] ?? []).slice().sort((p, q) => p.s0 - q.s0);
    const merged: { s0: number; s1: number }[] = [];
    for (const it of list) {
      const cur = merged[merged.length - 1];
      if (cur && it.s0 <= cur.s1 + 0.05) cur.s1 = Math.max(cur.s1, it.s1);
      else merged.push({ ...it });
    }
    arcs[kk] = merged;
    covered[kk] = merged.reduce((s, it) => s + (it.s1 - it.s0), 0);
    crossfire[kk] = merged.filter((it, i) => (i === 0 ? true : it.s0 - merged[i - 1]!.s1 >= 0.5)).length;
  }
  return { dist: minDist, arcs, covered, crossfire };
}

/** 水平通道段（格缝折线上的水平段），s0/s1 为整条路线的弧长区间 */
export interface ChannelSeg { y: number; x0: number; x1: number; s0: number; s1: number; dir: 1 | -1 }

export function channelSegs(pts: Pt[]): ChannelSeg[] {
  const out: ChannelSeg[] = [];
  let offset = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > 0 && a.y === b.y && a.x !== b.x) {
      out.push({ y: a.y, x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), s0: offset, s1: offset + len, dir: b.x > a.x ? 1 : -1 });
    }
    offset += len;
  }
  return out;
}

/**
 * 可布阵格（v3.1 通道口径）：
 * 只取通道水平段的相邻上/下两行（y−1 / y），且格心必须落在该段 x 区间内，
 * 因此每个可布阵格距路线 0.5、对 0.75 近战射程必然有覆盖（无死格）。
 * 容量按通道段分配，每段上/下两侧各取一段连续格（保证「两侧同时有输出」），
 * 同段两侧的起点沿列向错开、相邻段的起点沿走廊方向错开，形成交错夹道。
 */
/** v6：I = max(12, 2×H_min+7, floor(0.35C))，H_min 由章节决定（一 2 / 二 3 / 三 4 / 四 5 / 五 6） */
export function initialOpenOf(capacity: number, chapter = 1): number {
  const hMin = [2, 3, 4, 5, 6][Math.min(4, Math.max(0, chapter - 1))]!;
  return Math.max(12, 2 * hMin + 7, Math.floor(0.35 * capacity));
}

const key4 = (c: number, r: number): string => `${c},${r}`;

/**
 * 可布阵格（v4 通道 + 连通初始区口径）：
 * 只取通道水平段上/下两行；容量按通道段分配，每段两侧各 ≥2 格。
 * 所有 run 以阵台中央列为锚点（保证相邻通道的贴路行在纵向重叠 → 4-邻接连通），
 * 再按「交叉火力优先、贴路优先」BFS 生长出前 I 个初始格。
 */
export function pickBuildable(cols: number, rows: number, capacity: number, pts: Pt[], chapter = 1): { order: [number, number][]; cov: Record<string, CellCov> } {
  const all: Record<string, CellCov> = {};
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      all[key4(c, r)] = coverageForCell({ x: c + 0.5, y: r + 0.5 }, pts);
    }
  }

  const lanes = channelSegs(pts).map((lane, i) => {
    const c0 = Math.max(0, Math.ceil(lane.x0 - 0.5));
    const c1 = Math.min(cols - 1, Math.floor(lane.x1 - 0.5));
    const width = Math.max(0, c1 - c0 + 1);
    const sideRows = [lane.y - 1, lane.y].filter((r) => r >= 0 && r < rows);
    return { i, lane, c0, c1, width, sideRows };
  }).filter((l) => l.width >= 2 && l.sideRows.length === 2);
  if (lanes.length === 0) throw new Error('通道两侧无可布阵行');
  // 每段上/下各至少 2 格（V-10 双侧夹道）
  if (capacity < lanes.length * 4) throw new Error(`容量 ${capacity} 不足 4×通道数 ${lanes.length}`);
  const maxTotal = lanes.reduce((s, l) => s + l.width * 2, 0);
  if (capacity > maxTotal) throw new Error(`容量 ${capacity} 超通道两侧可选格 ${maxTotal}`);

  const alloc = lanes.map(() => 4);
  let remaining = capacity - lanes.length * 4;
  for (let guard = 0; remaining > 0 && guard < cols * rows; guard++) {
    let added = false;
    for (let i = 0; i < lanes.length && remaining > 0; i++) {
      if (alloc[i]! < lanes[i]!.width * 2) { alloc[i] = alloc[i]! + 1; remaining -= 1; added = true; }
    }
    if (!added) break;
  }
  if (remaining > 0) throw new Error('可布阵格不足');

  const anchor = Math.floor(cols / 2);
  const cells: [number, number][] = [];
  const seen = new Set<string>();
  const pushCell = (c: number, r: number): void => {
    const k = key4(c, r);
    if (seen.has(k)) return;
    seen.add(k);
    cells.push([c, r]);
  };
  lanes.forEach((l, li) => {
    const above = Math.ceil(alloc[li]! / 2);
    const below = Math.floor(alloc[li]! / 2);
    const parts = [above, below];
    l.sideRows.forEach((row, si) => {
      const len = Math.min(parts[si] ?? 0, l.width);
      if (len <= 0) return;
      const start = Math.min(l.c1 - len + 1, Math.max(l.c0, anchor - Math.floor(len / 2)));
      for (let k = 0; k < len; k++) pushCell(start + k, row);
    });
  });

  // 4-邻接分量
  const cellSet = new Set(cells.map(([c, r]) => key4(c, r)));
  const compSeen = new Set<string>();
  const comps: string[][] = [];
  for (const key of cellSet) {
    if (compSeen.has(key)) continue;
    const stack = [key];
    compSeen.add(key);
    const comp: string[] = [];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      comp.push(cur);
      const [c, r] = cur.split(',').map(Number);
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nk = key4(c! + dc, r! + dr);
        if (cellSet.has(nk) && !compSeen.has(nk)) {
          compSeen.add(nk);
          stack.push(nk);
        }
      }
    }
    comps.push(comp);
  }
  comps.sort((a, b) => b.length - a.length);
  const initialSize = initialOpenOf(capacity, chapter);
  const main = comps[0];
  if (!main || main.length < initialSize) {
    throw new Error(`初始 ${initialSize} 格无法 4-邻接连通（最大连通块 ${main?.length ?? 0}）`);
  }
  // v6 生长序：交叉火力(双向) → 交叉火力 → 4-邻接配对数 → 距路
  const pairCountOf = (key: string): number => {
    const [c, r] = key.split(',').map(Number);
    let n = 0;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      if (cellSet.has(key4(c! + dc, r! + dr))) n += 1;
    }
    return n;
  };
  const rankOf = (key: string): [number, number, number] => {
    const cov = all[key];
    const cross = cov?.crossfire['2'] ?? 0;
    return [cross >= 2 ? 0 : cross >= 1 ? 1 : 2, -pairCountOf(key), cov?.dist ?? 99];
  };
  const better = (a: string, b: string): boolean => {
    const ra = rankOf(a);
    const rb = rankOf(b);
    for (let i = 0; i < ra.length; i++) {
      if (ra[i]! < rb[i]! - 1e-9) return true;
      if (ra[i]! > rb[i]! + 1e-9) return false;
    }
    return a < b;
  };
  let seed = main[0]!;
  for (const key of main) if (better(key, seed)) seed = key;
  const chosen = new Set<string>([seed]);
  const initialOrder: [number, number][] = [seed.split(',').map(Number) as [number, number]];
  while (chosen.size < initialSize) {
    let best: string | null = null;
    for (const key of chosen) {
      const [c, r] = key.split(',').map(Number);
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nk = key4(c! + dc, r! + dr);
        if (!cellSet.has(nk) || chosen.has(nk)) continue;
        if (best === null || better(nk, best)) best = nk;
      }
    }
    if (!best) throw new Error('初始区生长失败');
    chosen.add(best);
    initialOrder.push(best.split(',').map(Number) as [number, number]);
  }
  const rest = cells
    .filter(([c, r]) => !chosen.has(key4(c, r)))
    .sort((a, b) => (all[key4(a[0], a[1])]?.dist ?? 99) - (all[key4(b[0], b[1])]?.dist ?? 99) || key4(a[0], a[1]).localeCompare(key4(b[0], b[1])));
  return { order: [...initialOrder, ...rest], cov: all };
}

/** 二分图最大匹配（Kuhn）：生成期校验初始区能放几个两格英雄 */
export function maxMatching(keys: readonly string[]): number {
  const set = new Set(keys);
  const nb = new Map<string, string[]>();
  for (const k of keys) {
    const [c, r] = k.split(',').map(Number);
    const list: string[] = [];
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nk = key4(c! + dc, r! + dr);
      if (set.has(nk)) list.push(nk);
    }
    nb.set(k, list);
  }
  const black = keys.filter((k) => {
    const [c, r] = k.split(',').map(Number);
    return ((c! + r!) % 2) === 0;
  });
  const match = new Map<string, string>();
  const aug = (u: string, seen: Set<string>): boolean => {
    for (const v of nb.get(u) ?? []) {
      if (seen.has(v)) continue;
      seen.add(v);
      const cur = match.get(v);
      if (!cur || aug(cur, seen)) {
        match.set(v, u);
        return true;
      }
    }
    return false;
  };
  let n = 0;
  for (const u of black) if (aug(u, new Set())) n += 1;
  return n;
}

/* ---------------- 波次生成（D-07；关 1 手写） ---------------- */interface WaveGroup { enemyId: string; count: number; intervalSec: number; delaySec: number }
interface Wave { index: number; prepSec: number; groups: WaveGroup[]; rewardGold: number; isBossWave: boolean }

const GENERAL_ROTATION = ['shanxiao', 'yecha', 'chimian'];

function buildWaves(levelIndex: number, waveCount: number, bossId: string): Wave[] {
  const waveList: Wave[] = [];
  if (levelIndex === 1) {
    const table: { yao: number; yan: number; jia: number; chi: number; general: string | null; interval: number }[] = [
      { yao: 5, yan: 0, jia: 0, chi: 0, general: null, interval: 1.4 },
      { yao: 6, yan: 1, jia: 0, chi: 0, general: null, interval: 1.3 },
      { yao: 6, yan: 2, jia: 0, chi: 1, general: null, interval: 1.2 },
      { yao: 7, yan: 2, jia: 0, chi: 1, general: 'shanxiao', interval: 1.1 },
      { yao: 7, yan: 2, jia: 0, chi: 1, general: null, interval: 1.1 },
      { yao: 8, yan: 3, jia: 0, chi: 2, general: 'shanxiao', interval: 1.0 },
      { yao: 8, yan: 3, jia: 0, chi: 2, general: null, interval: 0.9 },
      { yao: 0, yan: 0, jia: 0, chi: 0, general: null, interval: 1.0 },
    ];
    for (let w = 1; w <= waveCount; w++) {
      const row = table[w - 1]!;
      const isBoss = w === waveCount;
      const groups: WaveGroup[] = [];
      if (isBoss) groups.push({ enemyId: bossId, count: 1, intervalSec: 1, delaySec: 0 });
      if (row.yao) groups.push({ enemyId: 'yao', count: row.yao, intervalSec: row.interval, delaySec: 0 });
      if (row.yan) groups.push({ enemyId: 'yan', count: row.yan, intervalSec: row.interval, delaySec: 0.4 });
      if (row.jia) groups.push({ enemyId: 'jia', count: row.jia, intervalSec: row.interval, delaySec: 0.8 });
      if (row.chi) groups.push({ enemyId: 'chi', count: row.chi, intervalSec: row.interval, delaySec: 1.2 });
      if (row.general) groups.push({ enemyId: row.general, count: 1, intervalSec: 1, delaySec: 2 });
      waveList.push({ index: w, prepSec: w === 1 ? 3 : 5, groups, rewardGold: 15 + 5 * w, isBossWave: isBoss });
    }
    return waveList;
  }

  for (let w = 1; w <= waveCount; w++) {
    const isBoss = w === waveCount;
    const groups: WaveGroup[] = [];
    if (isBoss) {
      groups.push({ enemyId: bossId, count: 1, intervalSec: 1, delaySec: 0 });
      waveList.push({ index: w, prepSec: 5, groups, rewardGold: 15 + 5 * w, isBossWave: true });
      continue;
    }
    const n = Math.min(12, Math.max(5, 5 + Math.floor(w / 2) + Math.floor((levelIndex - 1) / 4)));
    let wYao = Math.round(n * 0.45);
    let wYan = w >= 2 ? Math.round(n * 0.2) : 0;
    let wJia = levelIndex >= 2 && w >= 3 ? Math.round(n * 0.2) : 0;
    let wChi = w >= 3 ? Math.round(n * 0.15) : 0;
    const sum = wYao + wYan + wJia + wChi;
    wYao = Math.max(1, wYao + (n - sum));
    const interval = Math.min(1.5, Math.max(0.8, 1.5 - 0.05 * w));
    groups.push({ enemyId: 'yao', count: wYao, intervalSec: interval, delaySec: 0 });
    if (wYan > 0) groups.push({ enemyId: 'yan', count: wYan, intervalSec: interval, delaySec: 0.4 });
    if (wJia > 0) groups.push({ enemyId: 'jia', count: wJia, intervalSec: interval, delaySec: 0.8 });
    if (wChi > 0) groups.push({ enemyId: 'chi', count: wChi, intervalSec: interval, delaySec: 1.2 });
    const generalWaves = [Math.ceil(waveCount / 2), waveCount - 2];
    if (levelIndex >= 2 && generalWaves.includes(w)) {
      const chapter = Math.ceil(levelIndex / 4);
      groups.push({ enemyId: GENERAL_ROTATION[(chapter - 1) % 3]!, count: 1, intervalSec: 1, delaySec: 2 });
    }
    waveList.push({ index: w, prepSec: 5, groups, rewardGold: 15 + 5 * w, isBossWave: false });
  }
  return waveList;
}

/* ---------------- 主流程 ---------------- */

function main(): void {
  fs.mkdirSync(OUT, { recursive: true });

  /* types.json */
  const types = {
    version: 3,
    types: TYPE_DEFS,
    counter: COUNTER,
    combat: { counterClampMin: 0.64, counterClampMax: 1.56, elementBeats: 1.25, elementBeaten: 0.8, elementNeutral: 1.0 },
  };
  fs.writeFileSync(path.join(OUT, 'types.json'), JSON.stringify(types, null, 2));

  /* effects.json（v5） */
  const effectsRaw = fs.readFileSync(path.join(SRC, 'effects-v5.json'), 'utf8');
  fs.writeFileSync(path.join(OUT, 'effects.json'), effectsRaw);

  /* heroes.json：skill 来自 v5 CSV 种子 */
  const skillRows = new Map(readCsv('skills-v5.csv').map((r) => [r.heroId!, r]));
  const heroRows = readCsv('heroes-v3.csv');
  /* v7.1：英雄简介 100/100（产品 heroes-bio-v7.csv，≤60 字） */
  const bioById = new Map(readCsv('heroes-bio-v7.csv').map((r) => [r.heroId!, r.bio!]));
  const missingBio = heroRows.filter((r) => !bioById.get(r.id!)).map((r) => r.id);
  if (missingBio.length > 0) throw new Error(`英雄简介缺失：${missingBio.slice(0, 10).join(',')}`);
  const overlong = [...bioById.entries()].filter(([, bio]) => [...bio].length > 60);
  if (overlong.length > 0) throw new Error(`英雄简介超过 60 字：${overlong.slice(0, 5).map(([id]) => id).join(',')}`);
  const heroes = heroRows.map((row, i) => {
    const chars = row.chars!.split('+');
    const type = row.type!;
    const skill = SKILL_BY_TYPE[type]!;
    const v5 = skillRows.get(row.id!);
    const glyph = row.glyph && row.glyph.length === 1 ? row.glyph : null;
    return {
      id: row.id!,
      name: row.name!,
      chars,
      rank: row.rank!,
      myth: row.myth!,
      type,
      element: ELEMENTS[i % 5]!,
      glyph,
      exclusiveWeaponId: `w_ex_${row.id}`,
      bio: bioById.get(row.id!)!,
      skill: v5 ? {
        id: v5.skillId!,
        name: v5.skillName!,
        category: v5.category!,
        kind: v5.kind!,
        trigger: 'spirit',
        targets: num(v5.targets, 1),
        power: num(v5.power, 0),
        duration: num(v5.duration, 0),
        params: { hits: num(v5.hits, 0), jumps: num(v5.jumps, 0), amount: num(v5.amount, 0), distance: num(v5.distance, 0) },
        mods: (v5.mods ?? '').split('/').filter(Boolean),
      } : {
        id: `sk_${row.id}`,
        name: skill.name,
        category: 'output',
        kind: 'pierce',
        trigger: 'spirit',
        targets: skill.targets,
        power: skill.power,
        duration: 0,
        params: { hits: 0, jumps: 0, amount: 0, distance: 0 },
        mods: [],
      },
    };
  });
  fs.writeFileSync(path.join(OUT, 'heroes.json'), JSON.stringify({ version: 3, heroes }, null, 2));

  /* weapons.json */
  const weaponRows = readCsv('weapons-generic-v3.csv');
  const generic = weaponRows.map((row) => {
    const cls = row.weaponClass!;
    return {
      id: row.id!,
      name: row.name!,
      kind: 'generic',
      weaponClass: cls,
      rarity: row.rarity!,
      atkMul: num(row.atkMul, 1),
      range: num(row.range, 1),
      atkSpeed: num(row.atkSpeed, 1),
      targets: { kind: row.targetKind!, count: num(row.targetCount, 1), radius: num(row.targetRadius, 0) },
      antiAir: row.antiAir === 'true',
      damageType: row.damageType!,
      armorPen: num(row.armorPen, 0),
      affix: row.affix ? row.affix : null,
      iconId: `ico_${cls}`,
      swingId: SWING_BY_CLASS[cls]!,
      ownerHeroId: undefined as string | undefined,
      unlockLevel: row.unlockLevel && row.unlockLevel !== 'initial' ? num(row.unlockLevel) : null,
      effects: [] as unknown[],
    };
  });
  // 专属 100
  const heroById = new Map(heroes.map((h) => [h.id, h]));
  const exclusiveNames = new Map(heroRows.map((r) => [r.id!, r.exclusive!]));
  const exclusives = heroes.map((h) => {
    const cls = heroRows.find((r) => r.id === h.id)!.weaponClass!;
    const def = CLASS_DEFAULT[cls]!;
    return {
      id: `w_ex_${h.id}`,
      name: exclusiveNames.get(h.id) ?? `${h.name}之器`,
      kind: 'exclusive',
      weaponClass: cls,
      rarity: 'exclusive',
      atkMul: 1.45,
      range: def.range,
      atkSpeed: def.atkSpeed,
      targets: { kind: def.kind, count: def.count, radius: def.radius },
      antiAir: def.antiAir,
      damageType: def.damageType,
      armorPen: def.armorPen,
      affix: null,
      iconId: `ico_ex_${h.id}`,
      swingId: SWING_BY_CLASS[cls]!,
      ownerHeroId: h.id,
      unlockLevel: null,
      effects: [] as unknown[],
    };
  });
  /* v5 武器特效：159 条 = 通用 8+12+8 + 专属 100 + SSR/UR 第二特效 31 */
  type WE = { id: string; trigger: string; chance: number | null; params: { pct: number; sec: number; targets: number; amount: number } };
  const rare = generic.filter((w) => w.rarity === 'rare');
  rare.slice(0, 8).forEach((w) => { w.effects = [{ id: 'defShred', trigger: 'onHit', chance: null, params: { pct: 0.08, sec: 3, targets: 1, amount: 0 } }]; });
  for (const w of generic.filter((x) => x.rarity === 'epic')) {
    w.effects = [{ id: 'slow', trigger: 'proc', chance: 0.12, params: { pct: 0.2, sec: 3, targets: 1, amount: 0 } }];
  }
  // v5.1（D-06）：传说 8 件按设计拆成 4 件 onCrit 追击 + 4 件 onKill 回灵，保证 onCrit 至少有一条可验证数据
  const legends = generic.filter((x) => x.rarity === 'legend');
  legends.forEach((w, i) => {
    w.effects = i < 4
      ? [{ id: 'burn', trigger: 'onCrit', chance: null, params: { pct: 0.04, sec: 2, targets: 1, amount: 0 } }]
      : [{ id: 'spiritRegen', trigger: 'onKill', chance: null, params: { pct: 0, sec: 0, targets: 1, amount: 1 } }];
  });
  for (const w of exclusives) {
    const cls = w.weaponClass;
    let one: WE;
    if (cls === 'sword' || cls === 'axe' || cls === 'heavy') one = { id: 'knockback', trigger: 'proc', chance: 0.25, params: { pct: 0.3, sec: 0, targets: 1, amount: 0 } };
    else if (cls === 'bow' || cls === 'spear') one = { id: 'mark', trigger: 'proc', chance: 0.25, params: { pct: 0.1, sec: 4, targets: 1, amount: 0 } };
    else if (cls === 'talisman') one = { id: 'burn', trigger: 'proc', chance: 0.25, params: { pct: 0.05, sec: 3, targets: 1, amount: 0 } };
    else one = { id: 'spiritRegen', trigger: 'onKill', chance: null, params: { pct: 0, sec: 0, targets: 1, amount: 1 } };
    const owner = heroById.get(w.ownerHeroId!);
    const two: WE = owner && (owner.rank === 'SSR' || owner.rank === 'UR')
      ? { id: 'slow', trigger: 'proc', chance: 0.2, params: { pct: 0.15, sec: 3, targets: 1, amount: 0 } }
      : null as never;
    w.effects = [one, ...(two ? [two] : [])];
  }

  const initialRows = weaponRows.filter((r) => (r.note ?? '').startsWith('初始'));
  const initialWeaponIds = generic.filter((w) => initialRows.some((r) => r.id === w.id)).map((w) => w.id);
  fs.writeFileSync(
    path.join(OUT, 'weapons.json'),
    JSON.stringify({ version: 3, initialWeaponIds, weapons: [...generic, ...exclusives] }, null, 2),
  );

  /* enemies.json */
  const enemies = [
    { id: 'yao', name: '妖', tier: 'bing', type: 'melee', baseHp: 140, speed: 2.2, def: 0, res: 0, element: null, leakCost: 1, killWeight: 1, airborne: false, tags: [], bossTemplates: [], special: null },
    { id: 'yan', name: '魇', tier: 'bing', type: 'pierce', baseHp: 110, speed: 3.6, def: 0, res: 0, element: null, leakCost: 1, killWeight: 1, airborne: false, tags: ['fast'], bossTemplates: [], special: null },
    { id: 'jia', name: '甲', tier: 'bing', type: 'guard', baseHp: 380, speed: 1.6, def: 90, res: 0, element: '土', leakCost: 1, killWeight: 1, airborne: false, tags: ['guard'], bossTemplates: [], special: null },
    { id: 'chi', name: '魑', tier: 'bing', type: 'caster', baseHp: 80, speed: 2.4, def: 0, res: 60, element: null, leakCost: 1, killWeight: 1, airborne: true, tags: [], bossTemplates: [], special: null },
    { id: 'shanxiao', name: '山魈', tier: 'general', type: 'melee', baseHp: 1200, speed: 1.8, def: 60, res: 30, element: '木', leakCost: 3, killWeight: 3, airborne: false, tags: ['elite'], bossTemplates: [], special: 'immuneSlow' },
    { id: 'yecha', name: '夜叉', tier: 'general', type: 'pierce', baseHp: 1400, speed: 2.0, def: 40, res: 30, element: '水', leakCost: 3, killWeight: 3, airborne: false, tags: ['elite'], bossTemplates: [], special: 'energyOnHit' },
    { id: 'chimian', name: '赤面鬼将', tier: 'general', type: 'caster', baseHp: 1600, speed: 1.7, def: 100, res: 80, element: '火', leakCost: 3, killWeight: 3, airborne: false, tags: ['elite'], bossTemplates: [], special: 'sealCell' },
  ];
  const levelRows = readCsv('levels-v3.csv');

  /* v4.2 BOSS 有效血量曲线：关 1 = 510（sim 机器人可稳定打穿），关 20 = 现基线 491789，逐关等比递增。
   * 只作用于 BOSS（bossHpMul），普通怪仍走 hpScale，避免反向放宽既有硬约束。 */
  const BOSS_HP_L1 = 510;
  const bossWaveMul = (waveCount: number): number => 1 + 0.1 * (Math.max(1, waveCount) - 1);
  const level20Row = levelRows.find((r) => num(r.level) === 20)!;
  const bossHpBaseline20 = (20 % 4 === 0 ? 14400 : 9000) * bossWaveMul(num(level20Row.waveCount)) * num(level20Row.hpScale, 1);
  const bossHpTargetOf = (row: Record<string, string>): number => {
    const index = num(row.level);
    const base = (index % 4 === 0 ? 14400 : 9000) * bossWaveMul(num(row.waveCount)) * num(row.hpScale, 1);
    const geometric = Math.round(BOSS_HP_L1 * Math.pow(bossHpBaseline20 / BOSS_HP_L1, (index - 1) / 19));
    // 封顶：不超过该关原基线，保证「只降不升」，避免中后期被曲线反推得更难
    return Math.min(geometric, base);
  };
  const bossHpMulOf = (row: Record<string, string>): number => {
    const index = num(row.level);
    const base = (index % 4 === 0 ? 14400 : 9000) * bossWaveMul(num(row.waveCount)) * num(row.hpScale, 1);
    return Math.round((bossHpTargetOf(row) / base) * 1e8) / 1e8;
  };

  for (const row of levelRows) {
    const idx = num(row.level);
    const isChapter = idx % 4 === 0;
    enemies.push({
      id: `boss_${idx}`,
      name: row.boss!,
      tier: 'boss',
      type: row.bossType!,
      baseHp: isChapter ? 14400 : 9000,
      speed: isChapter ? 0.9 : 1.0,
      def: isChapter ? 160 : 120,
      res: isChapter ? 120 : 80,
      element: row.bossElement!,
      leakCost: 10,
      killWeight: 10,
      airborne: false,
      tags: ['elite', 'boss'],
      bossTemplates: row.bossTemplate!.split('+'),
      special: null,
    });
  }
  fs.writeFileSync(path.join(OUT, 'enemies.json'), JSON.stringify({ version: 3, enemies }, null, 2));

  /* scenes.json */
  const sceneMeta = [
    { id: 'sc01', name: '荒村野渡', myth: '洪荒', tone: '墨青底 + 绢白雾 + 泥金枯枝', routeStyle: '3 折，中段最宽', difficulty: '低', palette: ['#1C2A2E', '#6E7B76', '#D9D2C3', '#C9A227'], variants: ['晨雾', '暮色'] },
    { id: 'sc02', name: '混沌初开', myth: '洪荒', tone: '墨青 + 无彩灰 + 一线灵蓝', routeStyle: '4 折，中心留空洞', difficulty: '低-中', palette: ['#1C2A2E', '#3E4A4E', '#9FB4C4', '#C9A227'], variants: ['浊', '清'] },
    { id: 'sc03', name: '九幽毒泽', myth: '山海', tone: '墨青 + 幽绿瘴气 + 灵蓝', routeStyle: '4 折，"弓"字内凹', difficulty: '中', palette: ['#1C2A2E', '#3C5045', '#6C8AA6', '#B33A2B'], variants: ['瘴', '骨沼'] },
    { id: 'sc04', name: '不周山墟', myth: '洪荒', tone: '墨青 + 石灰灰 + 泥金裂线', routeStyle: '5 折，跨断柱', difficulty: '中', palette: ['#1C2A2E', '#6B6E6A', '#A9A79F', '#C9A227'], variants: ['崩', '残柱'] },
    { id: 'sc05', name: '封神劫火', myth: '封神', tone: '墨青 + 朱砂火光 + 焦褐', routeStyle: '5 折，"之"字最长', difficulty: '高', palette: ['#1C2A2E', '#5A3327', '#B33A2B', '#C9A227'], variants: ['焦', '焚'] },
    { id: 'sc06', name: '万仙阵', myth: '封神', tone: '墨青 + 灵蓝阵光 + 泥金符纹', routeStyle: '6 折，回环', difficulty: '高', palette: ['#1C2A2E', '#2F4A52', '#4FA3A6', '#C9A227'], variants: ['阵启', '阵破'] },
    { id: 'sc07', name: '火焰山', myth: '西游', tone: '朱砂 + 焦褐 + 墨青阴影', routeStyle: '4 折，绕熔流', difficulty: '中-高', palette: ['#1C2A2E', '#6B2E22', '#B33A2B', '#C9A227'], variants: ['焰', '烬'] },
    { id: 'sc08', name: '东海龙宫', myth: '西游', tone: '灵蓝 + 墨青 + 朱色珊瑚', routeStyle: '5 折，环形', difficulty: '中', palette: ['#1C2A2E', '#24505E', '#4FA3A6', '#B33A2B'], variants: ['潮', '深渊'] },
    { id: 'sc09', name: '幽冥地府', myth: '天庭幽冥', tone: '墨青 + 幽紫 + 鬼火青白', routeStyle: '6 折，双向汇流', difficulty: '高', palette: ['#1C2A2E', '#3B2E4A', '#9FB4C4', '#C9A227'], variants: ['黄泉', '奈何'] },
    { id: 'sc10', name: '天庭云阙', myth: '天庭幽冥', tone: '绢白 + 泥金 + 淡灵蓝', routeStyle: '7 折，最长', difficulty: '最高', palette: ['#E9E2D2', '#C9A227', '#9FB4C4', '#1C2A2E'], variants: ['云海', '天门'] },
  ];
  /* v4：10 场景 × 12 普通字（字兵字池）；与英雄配方字、镇字池零交集 */
  const soldierPools: Record<string, string[]> = {
    sc01: [...'渡村墟垣篱炊桥舟滩苇陌畦'],
    sc02: [...'鸿蒙溟氤氲浮沉垠寥廓穹元'],
    sc03: [...'沼瘴苔菌蛭蚓潭渚湫腐腥淤'],
    sc04: [...'柱砾崖嶂壑巅岫矶垩罅崩堑'],
    sc05: [...'烬燧燎炽炬烽燹焦炭灰煤焚'],
    sc06: [...'幡箓坛罡卦爻篆醮斋磬铎旌'],
    sc07: [...'岩熔炙燥灼烘窑炉硫硝烁焱'],
    sc08: [...'潮汐涌涛澜贝珊瑚鲸蜃涎渊'],
    sc09: [...'幽泉魂柩棺隧磷狱龛盂香纸'],
    sc10: [...'阙阶霞霓虹曦皎苍岚露霜雾'],
  };
  const soldierThemes: Record<string, string> = {
    sc01: '村舍、渡口、田埂',
    sc02: '未分天地、气旋',
    sc03: '沼泽、腐水、虫豸',
    sc04: '断柱、乱石、裂谷',
    sc05: '战火、余烬、烽燧',
    sc06: '阵旗、符箓、法器',
    sc07: '熔岩、地热、硫火',
    sc08: '潮汐、珊瑚、海兽',
    sc09: '黄泉、鬼火、祭器',
    sc10: '云阶、霞光、天象',
  };
  const promptZh: Record<string, string> = {
    sc01: '中国水墨风俯视战场背景，荒废村落与古渡口，枯树三两、断墙残瓦、薄雾弥漫的河滩，远山淡墨，四角枯枝剪影，中央留白，泥金细线勾勒屋檐与渡船，低饱和；',
    sc02: '中国水墨风俯视战场背景，天地未分的混沌旋涡，浊气与清气交缠成环形，无地平线，中央留出完整空地，泥金细线勾出气旋边界；',
    sc03: '中国水墨风俯视沼泽战场背景，黑水毒沼、泛绿瘴气、白骨与枯苇、歪斜枯木桩，水面漂浮暗绿雾，泥金细线勾边，中央平整暗色空地；',
    sc04: '中国水墨风俯视战场背景，断裂的天柱与乱石废墟，天穹一道裂痕，巨柱截面与碎石环绕四周，中央空出石板空地，泥金细线勾出裂纹；',
    sc05: '中国水墨风俯视焦土战场背景，燃烧的劫火余烬、折断军旗与残破阵台、龟裂焦土、远处残塔剪影，朱砂色火光映照，浓墨烟尘，泥金细线勾边，中央空旷焦地；',
    sc06: '中国水墨风俯视战场背景，万仙大阵的阵旗与符箓，地面刻八卦与阵纹，四角立阵幡，中央圆形阵眼空地，泥金细线勾出阵纹；',
    sc07: '中国水墨风俯视战场背景，赤红岩山与熔岩流，热浪扭曲，黑色烟柱，山体裂隙透出橙光，中央冷却的黑色岩台，泥金细线勾出岩缝；',
    sc08: '中国水墨风俯视海底战场背景，珊瑚礁与贝阙珠宫，水幕与暗流，鱼群剪影，朱色珊瑚点缀，中央平整沙地，泥金细线勾出贝纹；',
    sc09: '中国水墨风俯视地府战场背景，黄泉路与忘川河、鬼火幽灯、判官殿飞檐剪影，青白鬼火点点，浓墨与暗紫，中央空旷石道，泥金细线勾边；',
    sc10: '中国水墨风俯视天庭战场背景，翻涌云海、白玉台阶、南天门牌楼剪影、金乌远悬，绢白与淡金为主，云气留白，中央云台空旷，恢宏清冷；',
  };
  const promptEn: Record<string, string> = {
    sc01: 'top-down Chinese ink-wash battlefield background, abandoned village and old ferry crossing, sparse dead trees, broken walls, misty riverbank, pale distant mountains, dry branches at corners, clean empty center, fine gold-leaf contours, low saturation',
    sc02: 'top-down Chinese ink-wash battlefield background, primordial chaos vortex before heaven and earth split, turbid and clear qi coiling into a ring, no horizon, empty center, gold-leaf contour of the vortex',
    sc03: 'top-down Chinese ink-wash swamp battlefield background, black-water poisonous marsh, greenish miasma, bones and withered reeds, leaning dead stumps, dark green fog over water, gold-leaf thin contours, flat dark empty center',
    sc04: 'top-down Chinese ink-wash battlefield background, broken pillar of heaven and rubble ruins, a crack across the sky, huge column cross-sections and debris at the edges, empty stone floor at center, gold-leaf hairline cracks',
    sc05: 'top-down Chinese ink-wash scorched battlefield background, smoldering calamity fire, broken war banners, ruined array platform, cracked burnt earth, distant pagoda silhouette, vermilion glow, heavy ink smoke, gold-leaf contours, empty scorched center',
    sc06: 'top-down Chinese ink-wash battlefield background, array of ten thousand immortals, banners and talismans, bagua and array patterns carved on the ground, banners at four corners, circular empty array-eye at center, gold-leaf array lines',
    sc07: 'top-down Chinese ink-wash battlefield background, crimson rock mountain and lava flows, heat distortion, black smoke columns, orange glow from fissures, cooled black rock platform at center, gold-leaf rock seams',
    sc08: 'top-down Chinese ink-wash undersea dragon-palace background, coral reefs and shell palace, water curtains and currents, fish silhouettes, vermilion coral accents, flat sandy center, gold-leaf shell patterns',
    sc09: 'top-down Chinese ink-wash underworld battlefield background, road of Yellow Springs and river of forgetting, ghost-fire lanterns, judge-hall eaves silhouette, pale cyan will-o-wisps, deep ink and dark purple, empty stone path at center',
    sc10: 'top-down Chinese ink-wash heavenly-court battlefield background, rolling sea of clouds, white jade stairs, silhouette of Southern Heaven Gate, distant golden crow, silk-white and pale gold, cloud negative space, empty cloud terrace at center',
  };
  const negative = '文字, 符文, 人脸, 高对比光斑, 鲜艳饱和, 3D 渲染, 写实照片, text, runes, faces, high-contrast highlights, oversaturated, 3D render, photorealistic';
  const scenes = sceneMeta.map((s) => ({
    id: s.id,
    name: s.name,
    myth: s.myth,
    tone: s.tone,
    routeStyle: s.routeStyle,
    difficulty: s.difficulty,
    palette: s.palette,
    variants: (['A', 'B'] as const).map((k, i) => ({
      key: k,
      label: s.variants[i]!,
      bgImage: `assets/bg/${s.id}_${k}.webp`,
      bgImage1280: `assets/bg/${s.id}_${k}_1280.webp`,
    })),
    soldierChars: soldierPools[s.id]!,
    soldierTheme: soldierThemes[s.id]!,
    prompt: { zh: promptZh[s.id]!, en: promptEn[s.id]!, negative },
    readability: { dimOverlay: 'rgba(28,42,46,0.35)', brightnessRange: [35, 55], contrastMax: 30, saturationMax: 40 },
  }));
  fs.writeFileSync(path.join(OUT, 'scenes.json'), JSON.stringify({ version: 3, scenes }, null, 2));

  /* soldiers.json（v4 增量一） */
  const soldiers = {
    version: 3,
    class: 'melee',
    range: 0.75,
    atkSpeed: 0.9,
    targets: 1,
    antiAir: false,
    damageType: 'phys',
    armorPen: 0,
    crit: 0,
    element: null,
    atkByLevel: [12, 18, 27, 40, 60],
  };
  fs.writeFileSync(path.join(OUT, 'soldiers.json'), JSON.stringify(soldiers, null, 2));

  /* seals.json（v4 增量二） */
  const seals = {
    version: 3,
    chars: ['镇', '开', '启', '辟', '拓'],
    dropRate: { minion: 0.03, general: 0.25, boss: 1.0 },
    pityWeight: 6,
    maxPerLevel: 6,
    spares: [...'峦碣荻蓼澹湮凇霰嵯嶙汀沚'],
  };
  fs.writeFileSync(path.join(OUT, 'seals.json'), JSON.stringify(seals, null, 2));

  /* levels.json */
  const levels = levelRows.map((row) => {
    const index = num(row.level);
    const cols = num(row.cols);
    const rows = num(row.rows);
    const capacity = num(row.capacity);
    const chapter = num(row.chapter);
    const initial = initialOpenOf(capacity, chapter);
    const routeLen = num(row.routeLen);
    const pts = genRoute(cols, rows, routeLen);
    const length = polylineLen(pts);
    const { order } = pickBuildable(cols, rows, capacity, pts, chapter);
    // 生成期硬校验（§7.5）：初始区必须真的能容纳 H_min 个两格英雄（连通性推不出匹配数）
    const hMin = [2, 3, 4, 5, 6][Math.min(4, Math.max(0, chapter - 1))]!;
    const openKeys = order.slice(0, initial).map(([c, r]) => key4(c, r));
    const mm = maxMatching(openKeys);
    if (mm < hMin) throw new Error(`关 ${index} 初始区最大匹配 ${mm} < H_min ${hMin}`);
    // v4 DV-153：墨扩建三段格数 M = C − I − 6，按 a/b/c 分配（余数在后段）
    const waveCount = num(row.waveCount);
    const waves = buildWaves(index, waveCount, `boss_${index}`);
    const mTotal = capacity - initial - 6;
    const a = Math.floor(mTotal / 3);
    const b = Math.floor((mTotal - a) / 2);
    const c = mTotal - a - b;
    const costs = [60, 110, 180];
    const expansions = [a, b, c].map((add, i) => ({ cost: costs[i]!, add }));
    const quota = row.quotaR_SR_SSR_UR!.split('/').map(Number);
    const bossId = `boss_${index}`;
    // v4 DV-168：按 waves.json 实算第 6 个镇字波次；超目标则本关保底权重 6 → 5
    const weightById = new Map(enemies.map((e) => [e.id, e.killWeight]));
    let cumWeight = 0;
    let sixthWave: number | null = null;
    for (const wave of waves) {
      for (const group of wave.groups) cumWeight += (weightById.get(group.enemyId) ?? 1) * group.count;
      if (sixthWave === null && Math.floor(cumWeight / 6) >= 6) sixthWave = wave.index;
    }
    const sealGoal = index === 1 ? 7 : [10, 15, 20].includes(index) ? 6 : Math.ceil(waveCount * 0.75);
    const sealPityWeight = sixthWave !== null && sixthWave > sealGoal ? 5 : 6;
    return {
      id: `level-${index}`,
      index,
      chapter: num(row.chapter),
      chartName: row.chapterName!,
      sceneId: row.sceneId!,
      variant: (sceneMeta.find((s) => s.id === row.sceneId)?.variants[0] === row.variant ? 'A' : 'B'),
      grid: { cols, rows },
      capacity,
      initialUnlocked: initial,
      unlockOrder: order,
      expansions,
      buildable: order,
      route: { points: pts, length },
      initialQi: 30,
      speedFactor: num(row.speedFactor, 1),
      hpScale: num(row.hpScale, 1),
      bossHpMul: bossHpMulOf(row),
      speedByWave: [0.65, 0.65, 0.65, 0.7, 0.7],
      heroQuota: { R: quota[0] ?? 0, SR: quota[1] ?? 0, SSR: quota[2] ?? 0, UR: quota[3] ?? 0 },
      waveCount,
      waves,
      bossId,
      starThresholds: { twoStarQi: 15 },
      tutorialId: index === 1 ? 'tut-1' : null,
      sealPityWeight,
    };
  });
  fs.writeFileSync(path.join(OUT, 'levels.json'), JSON.stringify({ version: 3, levels }, null, 2));

  console.log(`[gen-data] 完成：heroes=${heroes.length} weapons=${generic.length + exclusives.length} enemies=${enemies.length} scenes=${scenes.length} levels=${levels.length}`);
}

main();
