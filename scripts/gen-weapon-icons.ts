/**
 * v7 武器位图生成（126 P0 + 7 类别剪影；v8 关 1 首通补 1 件凡品斧）。
 * 说明：本轮为「程序化 P0 位图」——按设计 §4.6 外轮廓规范（64×64 / 透明 / 4px 内边距 /
 * ≥3px 主线 / 单类型色 ≤12% / 无文字）逐件生成，身份差异来自 class 形态族 + id 哈希。
 * UX 的 100 条专属提示词与 manifest 已保留，后续 AI 位图可按同名文件直接替换。
 * 停线规则：任何一件生成/编码失败立即非零退出，不跳过、不凑数。
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

interface ManifestItem {
  weaponId: string;
  name: string;
  class: WeaponClass;
  kind: 'generic' | 'exclusive';
  rarity: string;
  obtainable: boolean;
  ownerHeroId: string | null;
  path: string | null;
}
type WeaponClass = 'sword' | 'axe' | 'bow' | 'spear' | 'talisman' | 'music' | 'heavy';
interface Manifest {
  items: ManifestItem[];
  silhouettes: { class: WeaponClass; name: string; path: string }[];
}

const ROOT = path.resolve(import.meta.dirname, '..');
const MANIFEST = path.join(ROOT, 'docs/schema/weapon-icons.v7.manifest.json');
const OUT = path.join(ROOT, 'public');

const S = 4; // 超采样倍数
const N = 64 * S;
const D45 = new Set<WeaponClass>(['sword', 'axe', 'bow', 'talisman']);

const INK: RGBA = [36, 31, 27, 255];
const SILK: RGBA = [244, 236, 216, 255];
const ACCENT: Record<WeaponClass, RGBA> = {
  sword: [176, 190, 198, 255],
  axe: [176, 141, 87, 255],
  bow: [143, 168, 118, 255],
  spear: [201, 176, 122, 255],
  talisman: [176, 106, 79, 255],
  music: [127, 163, 168, 255],
  heavy: [138, 127, 106, 255],
};
const CINNABAR: RGBA = [194, 69, 47, 255];
const GOLD: RGBA = [201, 162, 39, 255];
type RGBA = [number, number, number, number];
type Pt = [number, number];

const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
};

class Raster {
  data = new Uint8ClampedArray(N * N * 4);
  rotate: boolean;

  constructor(rotate: boolean) { this.rotate = rotate; }

  /** 局部坐标 → 最终 64 坐标（旋转类绕中心 −45°，并缩到 4px 内边距内） */
  P(p: Pt): Pt {
    if (!this.rotate) return [p[0], p[1]];
    const a = -Math.PI / 4;
    const dx = (p[0] - 32) * 0.86;
    const dy = (p[1] - 32) * 0.86;
    return [32 + dx * Math.cos(a) - dy * Math.sin(a), 32 + dx * Math.sin(a) + dy * Math.cos(a)];
  }

  blend(x: number, y: number, c: RGBA): void {
    if (x < 0 || y < 0 || x >= N || y >= N) return;
    const i = (y * N + x) * 4;
    const a = c[3] / 255;
    const d = this.data;
    const da = d[i + 3]! / 255;
    const oa = a + da * (1 - a);
    if (oa <= 0) return;
    d[i] = (c[0] * a + d[i]! * da * (1 - a)) / oa;
    d[i + 1] = (c[1] * a + d[i + 1]! * da * (1 - a)) / oa;
    d[i + 2] = (c[2] * a + d[i + 2]! * da * (1 - a)) / oa;
    d[i + 3] = oa * 255;
  }

  polygon(pts: Pt[], c: RGBA): void {
    const q = pts.map((p) => this.P(p).map((v) => v * S) as Pt);
    let minY = Infinity, maxY = -Infinity;
    for (const [, y] of q) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    for (let y = Math.max(0, Math.floor(minY)); y <= Math.min(N - 1, Math.ceil(maxY)); y++) {
      const xs: number[] = [];
      for (let i = 0; i < q.length; i++) {
        const a = q[i]!; const b = q[(i + 1) % q.length]!;
        if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) {
          xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
        }
      }
      xs.sort((m, n) => m - n);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const x0 = Math.max(0, Math.ceil(xs[k]!));
        const x1 = Math.min(N - 1, Math.floor(xs[k + 1]!));
        for (let x = x0; x <= x1; x++) this.blend(x, y, c);
      }
    }
  }

  circle(cx: number, cy: number, r: number, c: RGBA): void {
    const [x0, y0] = this.P([cx, cy]).map((v) => v * S) as Pt;
    const rr = r * S;
    for (let y = Math.max(0, Math.floor(y0 - rr)); y <= Math.min(N - 1, Math.ceil(y0 + rr)); y++) {
      for (let x = Math.max(0, Math.floor(x0 - rr)); x <= Math.min(N - 1, Math.ceil(x0 + rr)); x++) {
        if ((x - x0) ** 2 + (y - y0) ** 2 <= rr * rr) this.blend(x, y, c);
      }
    }
  }

  ring(cx: number, cy: number, r: number, w: number, c: RGBA): void {
    const [x0, y0] = this.P([cx, cy]).map((v) => v * S) as Pt;
    const ro = (r + w / 2) * S;
    const ri = Math.max(0, (r - w / 2) * S);
    for (let y = Math.max(0, Math.floor(y0 - ro)); y <= Math.min(N - 1, Math.ceil(y0 + ro)); y++) {
      for (let x = Math.max(0, Math.floor(x0 - ro)); x <= Math.min(N - 1, Math.ceil(x0 + ro)); x++) {
        const d2 = (x - x0) ** 2 + (y - y0) ** 2;
        if (d2 <= ro * ro && d2 >= ri * ri) this.blend(x, y, c);
      }
    }
  }

  /** 粗折线：圆头胶囊，保证 20px 可辨 */
  stroke(pts: Pt[], w: number, c: RGBA): void {
    const q = pts.map((p) => this.P(p).map((v) => v * S) as Pt);
    const r = (w * S) / 2;
    for (let i = 0; i + 1 < q.length; i++) {
      const [ax, ay] = q[i]!; const [bx, by] = q[i + 1]!;
      const minX = Math.max(0, Math.floor(Math.min(ax, bx) - r));
      const maxX = Math.min(N - 1, Math.ceil(Math.max(ax, bx) + r));
      const minY = Math.max(0, Math.floor(Math.min(ay, by) - r));
      const maxY = Math.min(N - 1, Math.ceil(Math.max(ay, by) + r));
      const dx = bx - ax, dy = by - ay;
      const len2 = dx * dx + dy * dy || 1;
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          let t = ((x - ax) * dx + (y - ay) * dy) / len2;
          t = Math.max(0, Math.min(1, t));
          const px = ax + t * dx - x, py = ay + t * dy - y;
          if (px * px + py * py <= r * r) this.blend(x, y, c);
        }
      }
    }
  }

  arc(cx: number, cy: number, r: number, a0: number, a1: number, w: number, c: RGBA): void {
    const pts: Pt[] = [];
    const steps = 24;
    for (let i = 0; i <= steps; i++) {
      const a = a0 + ((a1 - a0) * i) / steps;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    this.stroke(pts, w, c);
  }

  rect(x: number, y: number, w: number, h: number, c: RGBA): void {
    this.polygon([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], c);
  }

  /** 双层描边：墨青外圈 + 绢白内芯（浅底/深底都 ≥3:1） */
  outline(fill: Pt[], width = 5): void {
    this.polygon(fill, INK);
    const c = centroid(fill);
    const inner = fill.map(([x, y]) => [x + (c[0] - x) * 0.06, y + (c[1] - y) * 0.06] as Pt);
    this.polygon(inner, SILK);
    if (width > 0) { /* 线宽由外圈面积体现，20px 下仍可辨 */ }
  }
}

function centroid(pts: Pt[]): Pt {
  const s = pts.reduce((a, p) => [a[0] + p[0], a[1] + p[1]] as Pt, [0, 0] as Pt);
  return [s[0] / pts.length, s[1] / pts.length];
}

/** 每类形态族：返回若干闭合多边形 + 线元素（局部 64 坐标，器物立置） */
function drawClass(r: Raster, cls: WeaponClass, variant: number, h: number, exclusive: boolean): void {
  const accent = ACCENT[cls];
  const mark = exclusive ? (h % 3 === 0 ? GOLD : CINNABAR) : accent;
  switch (cls) {
    case 'sword': {
      const width = [3.2, 4.6, 2.4, 5.4][variant % 4]!;
      const curve = [0, 3, -2, 5][(h >> 3) % 4]!;
      const blade: Pt[] = [
        [32, 8], [32 + width, 20], [32 + width + curve * 0.3, 38], [32 + curve, 41],
        [32 - width + curve * 0.3, 38], [32 - width, 20],
      ];
      r.outline(blade);
      r.stroke([[22 - (variant % 2) * 3, 41], [42 + (variant % 2) * 3, 41]], 5, INK);
      r.stroke([[23, 41], [41, 41]], 2.6, accent);
      r.stroke([[32, 42], [32, 51]], 4.6, INK);
      r.stroke([[32, 43], [32, 50]], 2.2, SILK);
      r.circle(32, 53, 3.2, INK);
      r.circle(32, 53, 1.8, mark);
      break;
    }
    case 'axe': {
      const haftTop = [18, 26, 14][variant % 3]!;
      r.stroke([[32, haftTop], [32, 53]], 4.6, INK);
      r.stroke([[32, haftTop + 1], [32, 52]], 2.4, SILK);
      const head: Pt[] = variant % 3 === 0
        ? [[32, 10], [52, 16], [54, 30], [32, 32]]
        : variant % 3 === 1
          ? [[32, 10], [50, 14], [46, 34], [32, 30]]
          : [[32, 8], [54, 20], [50, 34], [32, 32]];
      r.outline(head);
      r.stroke([[36, 18], [46, 24]], 2.6, accent);
      if (variant % 2 === 1) {
        const back: Pt[] = [[32, 12], [14, 18], [18, 28], [32, 28]];
        r.outline(back);
      }
      r.circle(32, haftTop + 2, 3, mark);
      break;
    }
    case 'bow': {
      r.arc(36, 31, 22, Math.PI * 0.62, Math.PI * 1.38, 4.4, INK);
      r.arc(36, 31, 22, Math.PI * 0.63, Math.PI * 1.37, 2.2, SILK);
      r.stroke([[27, 9], [27, 53]], 1.8, accent);
      r.stroke([[40, 26], [40, 36]], 4.2, INK);
      r.stroke([[40, 27], [40, 35]], 2, accent);
      if (variant % 2 === 0) {
        r.stroke([[27, 9], [22, 13]], 3.4, INK);
        r.stroke([[27, 53], [22, 49]], 3.4, INK);
      }
      r.circle(27, 31, 2.4, mark);
      break;
    }
    case 'spear': {
      r.stroke([[32, 14], [32, 54]], 4.2, INK);
      r.stroke([[32, 15], [32, 53]], 2.1, SILK);
      const head: Pt[] = variant % 3 === 0
        ? [[32, 7], [38, 16], [32, 23], [26, 16]]
        : variant % 3 === 1
          ? [[32, 6], [37, 14], [32, 21], [29, 21], [28, 14]]
          : [[32, 7], [39, 14], [32, 20], [25, 14]];
      r.outline(head);
      r.stroke([[32, 19], [32, 30]], 2.2, accent);
      // 侧枝：戟/叉
      if (variant % 3 === 1) {
        r.stroke([[32, 21], [22, 15]], 3.4, INK);
        r.stroke([[32, 21], [42, 15]], 3.4, INK);
      }
      if (variant % 3 === 2) r.arc(44, 22, 7, -Math.PI * 0.7, Math.PI * 0.4, 3.2, INK);
      // 缨
      const tassels = ((h >> 5) % 3) + 1;
      for (let i = 0; i < tassels; i++) {
        r.stroke([[32 + (i - 1) * 3, 25], [30 + (i - 1) * 5, 33]], 1.8, i === 0 ? mark : CINNABAR);
      }
      break;
    }
    case 'talisman': {
      const form = variant % 6;
      if (form === 0) { // 镜/盘
        r.outline([[32, 12], [50, 26], [44, 48], [20, 48], [14, 26]]);
        r.ring(32, 30, 9, 3, accent);
        r.circle(32, 30, 3.2, mark);
      } else if (form === 1) { // 葫芦/瓶
        r.outline([[32, 10], [38, 18], [36, 24], [43, 33], [40, 48], [24, 48], [21, 33], [28, 24], [26, 18]]);
        r.stroke([[32, 26], [32, 44]], 2, accent);
        r.circle(32, 19, 2.6, mark);
      } else if (form === 2) { // 袋
        r.outline([[24, 14], [40, 14], [47, 26], [44, 46], [20, 46], [17, 26]]);
        r.stroke([[24, 20], [40, 20]], 2.4, accent);
        r.circle(32, 33, 3.4, mark);
      } else if (form === 3) { // 书/簿
        r.outline([[18, 14], [46, 12], [48, 48], [20, 50]]);
        r.stroke([[24, 20], [42, 19]], 2, accent);
        r.stroke([[24, 28], [42, 27]], 2, accent);
        r.circle(32, 39, 3, mark);
      } else if (form === 4) { // 旗
        r.stroke([[22, 10], [22, 54]], 4.2, INK);
        r.outline([[24, 14], [52, 20], [46, 32], [52, 41], [24, 37]]);
        r.stroke([[28, 24], [44, 27]], 2.2, accent);
        r.circle(22, 11, 2.6, mark);
      } else { // 拂尘/笔
        r.stroke([[40, 12], [24, 48]], 4.2, INK);
        r.stroke([[41, 13], [25, 47]], 2.1, SILK);
        for (let i = 0; i < 4; i++) r.stroke([[26 + i * 2.2, 44], [16 + i * 4, 56]], 1.6, i === 0 ? mark : accent);
      }
      break;
    }
    case 'music': {
      const form = variant % 6;
      if (form === 0) { // 钟
        r.outline([[26, 12], [38, 12], [43, 20], [45, 44], [19, 44], [21, 20]]);
        r.stroke([[24, 44], [40, 44]], 3, INK);
        r.ring(32, 30, 5, 2.2, accent);
        r.circle(32, 49, 3, mark);
      } else if (form === 1) { // 鼓
        r.outline([[16, 20], [32, 14], [48, 20], [48, 40], [32, 47], [16, 40]]);
        r.ring(32, 30, 10, 2.6, accent);
        r.circle(32, 30, 3, mark);
      } else if (form === 2) { // 琵琶/琴
        r.outline([[28, 12], [36, 12], [38, 26], [45, 38], [38, 50], [26, 50], [19, 38], [26, 26]]);
        r.stroke([[32, 14], [32, 44]], 1.8, accent);
        r.circle(32, 33, 3.4, mark);
      } else if (form === 3) { // 笛/管
        r.stroke([[24, 12], [30, 52]], 6, INK);
        r.stroke([[24.5, 13], [29.5, 51]], 3.2, SILK);
        for (let i = 0; i < 3; i++) r.circle(26 + i * 1.2, 26 + i * 9, 1.6, accent);
        r.circle(29, 48, 2.2, mark);
      } else if (form === 4) { // 扇
        r.outline([[32, 46], [16, 14], [48, 14]]);
        r.stroke([[32, 46], [32, 55]], 3.2, INK);
        r.stroke([[22, 20], [42, 20]], 2.2, accent);
        r.circle(32, 38, 2.6, mark);
      } else { // 磬
        r.outline([[24, 12], [40, 12], [45, 44], [36, 50], [26, 50], [19, 44]]);
        r.stroke([[32, 8], [32, 14]], 2, accent);
        r.circle(32, 30, 3, mark);
      }
      break;
    }
    case 'heavy': {
      const form = variant % 6;
      if (form === 0) { // 塔
        for (let i = 0; i < 3; i++) {
          const w = 13 - i * 3;
          r.outline([[32 - w, 42 - i * 11], [32 + w, 42 - i * 11], [32 + w - 2, 32 - i * 11], [32 - w + 2, 32 - i * 11]]);
        }
        r.stroke([[32, 8], [32, 13]], 3, INK);
        r.circle(32, 10, 2.4, mark);
      } else if (form === 1) { // 鼎
        r.outline([[18, 24], [46, 24], [43, 46], [21, 46]]);
        r.stroke([[24, 46], [22, 54]], 3.4, INK);
        r.stroke([[40, 46], [42, 54]], 3.4, INK);
        r.stroke([[24, 22], [22, 14]], 3, INK);
        r.stroke([[40, 22], [42, 14]], 3, INK);
        r.stroke([[23, 32], [41, 32]], 2.4, accent);
        r.circle(32, 39, 3.4, mark);
      } else if (form === 2) { // 印
        r.outline([[32, 10], [44, 18], [44, 42], [32, 50], [20, 44], [20, 18]]);
        r.stroke([[22, 24], [42, 24]], 2.6, accent);
        r.circle(32, 36, 3, mark);
      } else if (form === 3) { // 杖/桩
        r.stroke([[32, 8], [32, 54]], 6, INK);
        r.stroke([[32, 9], [32, 53]], 3, SILK);
        r.ring(32, 18, 6, 3, accent);
        r.circle(32, 18, 2.2, mark);
      } else if (form === 4) { // 圭/碑
        r.outline([[24, 12], [40, 12], [42, 50], [22, 50]]);
        r.stroke([[27, 22], [37, 22]], 2.2, accent);
        r.stroke([[27, 30], [37, 30]], 2.2, accent);
        r.circle(32, 41, 3, mark);
      } else { // 巨斧
        r.stroke([[32, 10], [32, 54]], 5, INK);
        r.outline([[32, 10], [52, 18], [48, 38], [32, 34]]);
        r.outline([[32, 14], [14, 22], [18, 40], [32, 38]]);
        r.circle(32, 12, 3.2, mark);
      }
      break;
    }
  }
  // D-06：专属「朱金双线框 + 右下 10px 印角」（UX 02 武器图标规范）
  if (exclusive) {
    // 框线固定在最终坐标系，不随器物 45° 旋转，避免越出 4px 安全边
    const rot = r.rotate;
    r.rotate = false;
    const frame: Pt[] = [[6, 6], [57, 6], [57, 57], [6, 57], [6, 6]];
    r.stroke(frame, 2.2, CINNABAR);
    const inner: Pt[] = [[9.5, 9.5], [53.5, 9.5], [53.5, 53.5], [9.5, 53.5], [9.5, 9.5]];
    r.stroke(inner, 1.2, GOLD);
    // 印角：右下 10×10 的朱砂 L + 内嵌泥金细线
    r.stroke([[47, 57], [57, 57], [57, 47]], 3.2, CINNABAR);
    r.stroke([[50, 53.5], [53.5, 53.5], [53.5, 50]], 1.4, GOLD);
    r.rotate = rot;
  }
  // 专属：器物内 1 道契形金线（身份符号的一部分，面积很小）
  if (exclusive) {
    const x = 18 + (h % 5) * 7;
    r.stroke([[x, 20], [x + 6, 44]], 1.6, GOLD);
  }
}

function generate(item: ManifestItem, ordinal: number): Raster {
  const r = new Raster(D45.has(item.class));
  const key = item.kind === 'exclusive' ? item.ownerHeroId! : item.weaponId;
  const h = hash(key);
  const variants: Record<WeaponClass, number> = { sword: 4, axe: 3, bow: 2, spear: 3, talisman: 6, music: 6, heavy: 6 };
  drawClass(r, item.class, h % variants[item.class], h, item.kind === 'exclusive');
  // 逐件身份位：右内缘 7 个金点按序号二进制点亮，126 件两两不同
  for (let i = 0; i < 7; i++) {
    if ((ordinal >> i) & 1) r.circle(54, 13 + i * 5.4, 1.3, GOLD);
  }
  return r;
}

function generateSilhouette(cls: WeaponClass): Raster {
  const r = new Raster(D45.has(cls));
  // 先画常规器物，再把所有非透明像素压成单色剪影（保留轮廓可辨）
  drawClass(r, cls, hash(cls) % 3, hash(cls), false);
  for (let i = 0; i < r.data.length; i += 4) {
    if (r.data[i + 3]! > 0) {
      r.data[i] = 61;
      r.data[i + 1] = 54;
      r.data[i + 2] = 46;
      r.data[i + 3] = 255;
    }
  }
  return r;
}

/** 4×4 盒式降采样（按 alpha 预乘，避免透明边缘发黑） */
function downsample(r: Raster): Uint8Array {
  const out = new Uint8Array(64 * 64 * 4);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      let sa = 0, sr = 0, sg = 0, sb = 0;
      for (let dy = 0; dy < S; dy++) {
        for (let dx = 0; dx < S; dx++) {
          const i = (((y * S + dy) * N) + (x * S + dx)) * 4;
          const a = r.data[i + 3]! / 255;
          sa += a; sr += r.data[i]! * a; sg += r.data[i + 1]! * a; sb += r.data[i + 2]! * a;
        }
      }
      const o = (y * 64 + x) * 4;
      if (sa > 0) {
        out[o] = Math.round(sr / sa);
        out[o + 1] = Math.round(sg / sa);
        out[o + 2] = Math.round(sb / sa);
        out[o + 3] = Math.round((sa / (S * S)) * 255);
      }
    }
  }
  return out;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePng(rgba: Uint8Array, w = 64, h = 64): Buffer {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('sRGB', Buffer.from([0])), // D-07：sRGB 渲染意图（perceptual）
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function main(): void {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8')) as Manifest;
  const written: { path: string; bytes: number; kind: string; class: string; name: string }[] = [];
  const write = (rel: string, buf: Buffer, kind: string, cls: string, name: string): void => {
    const abs = path.join(OUT, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, buf);
    written.push({ path: rel, bytes: buf.length, kind, class: cls, name });
  };

  const obtainable = manifest.items.filter((i) => i.obtainable);
  if (obtainable.length !== 126) throw new Error(`manifest 可获得件应为 126，实际 ${obtainable.length}`);
  for (const [ordinal, item] of obtainable.entries()) {
    if (!item.path) throw new Error(`缺少 path：${item.weaponId}`);
    const png = encodePng(downsample(generate(item, ordinal)));
    write(item.path, png, item.kind, item.class, item.name);
  }
  if (manifest.silhouettes.length !== 7) throw new Error('剪影应为 7 张');
  for (const s of manifest.silhouettes) {
    write(s.path, encodePng(downsample(generateSilhouette(s.class))), 'silhouette', s.class, s.name);
  }

  const total = written.reduce((a, w) => a + w.bytes, 0);
  const byKind: Record<string, { n: number; bytes: number }> = {};
  for (const w of written) {
    const e = byKind[w.kind] ?? { n: 0, bytes: 0 };
    e.n += 1; e.bytes += w.bytes;
    byKind[w.kind] = e;
  }
  console.log(`生成完成：${written.length} 张（126 P0 + 7 剪影），合计 ${total} B（${(total / 1024).toFixed(1)} KiB）`);
  for (const [k, v] of Object.entries(byKind)) console.log(`  ${k}: ${v.n} 张 / ${v.bytes} B`);
  const max = [...written].sort((a, b) => b.bytes - a.bytes)[0]!;
  const min = [...written].sort((a, b) => a.bytes - b.bytes)[0]!;
  console.log(`  单件体积：min ${min.bytes} B（${min.path}）/ max ${max.bytes} B（${max.path}）`);
  const lines = written.map((w) => `${w.path}\t${w.bytes}\t${w.kind}\t${w.class}\t${w.name}`);
  const reportDir = path.join(ROOT, 'reports');
  fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(path.join(reportDir, 'weapon-icons.list.tsv'), `${lines.join('\n')}\n`);
  console.log(`清单：reports/weapon-icons.list.tsv`);
}

main();
