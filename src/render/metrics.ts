/**
 * v6 渲染度量的唯一来源（棋盘/格/通道/名字/敌人字）。
 * 校验脚本与渲染层共用本文件，禁止在别处再写一套 p / g / b 公式。
 * 几何口径：UX 05 渲染契约（p=格距，g=0.22p，b=p−g，M=0.6p−g/2 为路径留白）。
 */
import {
  GAP_RATIO,
  MIN_TIER_WIDE,
  NAME_BAND_TOP,
  NAME_CHANNEL_WINDOW,
  NAME_FS_MIN,
  NAME_RATIO,
  NAME_RATIO_DEFAULT,
  NAME_SIDE_RESERVE,
  NARROW_VW,
  PATH_MARGIN_RATIO,
  PITCH_TIERS,
} from '../config/constants';
import type { NameType } from '../config/types';

export interface Metrics {
  /** 格距 */
  p: number;
  /** 通道宽 */
  g: number;
  /** 字框边长 */
  b: number;
  /** 路径留白（棋盘内边距） */
  m: number;
  boardW: number;
  boardH: number;
}

export const gapOf = (p: number): number => Math.round(GAP_RATIO * p);
/** 最外路径中心到棋盘边 = 0.6p */
export const marginOf = (p: number): number => Math.round(PATH_MARGIN_RATIO * p - gapOf(p) / 2);

export function metricsOf(p: number, cols: number, rows: number): Metrics {
  const g = gapOf(p);
  const m = marginOf(p);
  return { p, g, b: p - g, m, boardW: cols * p + g + 2 * m, boardH: rows * p + g + 2 * m };
}

/** 档位选择：从大到小试装；vw≥1024 只在 ≥44 的档位里选（兜底 44，高度不足转为纵向滚动） */
export function pitchOf(cols: number, rows: number, availW: number, availH: number, vw: number): number {
  const wide = vw >= NARROW_VW;
  for (const p of PITCH_TIERS) {
    if (wide && p < MIN_TIER_WIDE) continue;
    if (!wide && p === 36) continue;
    const m = metricsOf(p, cols, rows);
    if (m.boardW <= availW && m.boardH <= availH) return p;
  }
  return wide ? MIN_TIER_WIDE : 36;
}

/** 棋盘外安全边：≥1024 取 12；<1024 收到 2，让 20×12 在 768 宽仍能整盘可见（已知偏差） */
export const safetyOf = (vw: number): number => (vw >= NARROW_VW ? 12 : 2);

/**
 * 名字排版唯一入口：完整名字、绝不省略号。
 * 5 字起两行 3+2；13px 硬下限；名字区恒为 W−8（满级头像在底栏，不占名字带）。
 */
export function nameType(n: number, W: number, H: number): NameType {
  const lines: 1 | 2 = n >= 5 ? 2 : 1;
  const per = Math.ceil(n / lines);
  const band = H - NAME_BAND_TOP - NAME_CHANNEL_WINDOW;
  const avail = W - NAME_SIDE_RESERVE;
  const ratio = NAME_RATIO[n] ?? NAME_RATIO_DEFAULT;
  const p = W / 2;
  const byRatio = Math.round(ratio * p);
  const byBand = Math.floor(band / lines / 0.92);
  const byWidth = Math.floor(avail / (per + 0.02 * (per - 1)));
  // 36 档为登记在案的窄窗偏差：5–7 字允许 12px + 轻微 overhang（仍不省略）
  const fsMin = p < 40 ? 12 : NAME_FS_MIN;
  return { fs: Math.max(fsMin, Math.min(byRatio, byBand, byWidth)), lines };
}

/** 敌人字号：0.58p，下限 18px；允许外扩出通道（裁定 R2） */
export const enemyFontSize = (p: number): number => Math.max(18, 0.58 * p);

/** 格左上角（棋盘坐标系） */
export function cellOrigin(col: number, row: number, m: Metrics): { x: number; y: number } {
  return { x: m.m + m.g + col * m.p, y: m.m + m.g + row * m.p };
}

/** 路径整数坐标点 → 棋盘坐标（格线中心） */
export function pathPoint(x: number, y: number, m: Metrics): { x: number; y: number } {
  return { x: m.m + m.g / 2 + x * m.p, y: m.m + m.g / 2 + y * m.p };
}

/** 两格骨牌整体矩形：横跨 2p（含中间通道），高 b */
export function heroRect(cells: readonly string[], m: Metrics): { x: number; y: number; w: number; h: number } {
  const parsed = cells.map((k) => {
    const [c, r] = k.split(',').map(Number);
    return { c: c!, r: r! };
  });
  const minC = Math.min(...parsed.map((x) => x.c));
  const minR = Math.min(...parsed.map((x) => x.r));
  const horizontal = parsed.every((x) => x.r === minR);
  const origin = cellOrigin(minC, minR, m);
  return horizontal
    ? { x: origin.x, y: origin.y, w: 2 * m.p, h: m.b }
    : { x: origin.x, y: origin.y, w: m.b, h: 2 * m.p };
}
