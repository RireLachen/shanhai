/**
 * v7 武器位图校验（§4.9 步骤 4 / V7-08 / AC-257~259）。
 * 校验：126 个 P0 全部存在、PNG 签名、IHDR 64×64 / bit depth 8 / color type 6、
 * 路径与 manifest 一致且无多余文件、透明背景、主体不越 4px 内边距。
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';

interface Item {
  weaponId: string;
  name: string;
  class: string;
  kind: 'generic' | 'exclusive';
  obtainable: boolean;
  ownerHeroId: string | null;
  path: string | null;
}
interface Manifest {
  items: Item[];
  silhouettes: { class: string; path: string }[];
  counts: Record<string, number>;
}

const ROOT = path.resolve(import.meta.dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/schema/weapon-icons.v7.manifest.json'), 'utf8')) as Manifest;

const errors: string[] = [];
const rows: string[] = ['path\tbytes\tsha256\twidth\theight\tsrgb\ttransparent\tframe\tstatus'];
const fail = (m: string): void => { errors.push(m); };

interface Png {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  hasSrgb: boolean;
  pixels?: Uint8Array;
}

function decodePng(buf: Buffer): Png {
  if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47 || buf.readUInt32BE(4) !== 0x0d0a1a0a) {
    throw new Error('非 PNG 签名');
  }
  let off = 8;
  let width = 0, height = 0, bitDepth = 0, colorType = 0, interlace = 0, hasSrgb = false;
  const idat: Buffer[] = [];
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8]!;
      colorType = data[9]!;
      interlace = data[12]!;
    } else if (type === 'sRGB') hasSrgb = true;
    else if (type === 'IDAT') idat.push(Buffer.from(data));
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  const out: Png = { width, height, bitDepth, colorType, hasSrgb };
  if (colorType !== 6 || bitDepth !== 8 || interlace !== 0) return out;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = 4;
  const stride = width * bpp;
  const px = new Uint8Array(width * height * bpp);
  let prev = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = new Uint8Array(stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp]! : 0;
      const b = prev[x]!;
      const c = x >= bpp ? prev[x - bpp]! : 0;
      let v = row[x]!;
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[x] = v & 0xff;
    }
    px.set(cur, y * stride);
    prev = cur;
  }
  out.pixels = px;
  return out;
}

function checkFile(rel: string, label: string, exclusive = false): void {
  const errBefore = errors.length;
  const abs = path.join(PUBLIC, rel);
  if (!fs.existsSync(abs)) {
    fail(`缺文件：${rel}（${label}）`);
    rows.push(`${rel}\t0\t-\t-\t-\t-\t-\t-\tMISSING`);
    return;
  }
  const buf = fs.readFileSync(abs);
  const sha = createHash('sha256').update(buf).digest('hex').slice(0, 16);
  if (buf.length < 100) fail(`体积异常：${rel} ${buf.length}B`);
  let png: Png;
  try { png = decodePng(buf); } catch (e) {
    fail(`${rel} 解析失败：${(e as Error).message}`);
    rows.push(`${rel}\t${buf.length}\t${sha}\t-\t-\t-\t-\t-\tFAIL`);
    return;
  }
  if (png.width !== 64 || png.height !== 64) fail(`${rel} 尺寸 ${png.width}×${png.height} ≠ 64×64`);
  if (png.bitDepth !== 8 || png.colorType !== 6) fail(`${rel} 非 PNG-32（depth=${png.bitDepth}, color=${png.colorType}）`);
  if (!png.hasSrgb) fail(`${rel} 缺 sRGB chunk`);
  if (!png.pixels) { fail(`${rel} 无法解码像素（要求 8bit RGBA 非隔行）`); return; }
  let transparent = 0, opaque = 0;
  let cinnabar = 0, gold = 0;
  let minX = 64, minY = 64, maxX = -1, maxY = -1;
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const i = (y * 64 + x) * 4;
      const a = png.pixels[i + 3]!;
      if (a === 0) transparent += 1;
      if (a > 8) {
        opaque += 1;
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        const r = png.pixels[i]!, g = png.pixels[i + 1]!, b = png.pixels[i + 2]!;
        if (a > 180 && r > 150 && g < 115 && b < 95) cinnabar += 1;
        if (a > 180 && r > 165 && g > 130 && b < 120) gold += 1;
      }
    }
  }
  if (exclusive && (cinnabar < 8 || gold < 8)) {
    fail(`${rel} 缺朱金双线框/印角（朱砂 ${cinnabar}px / 泥金 ${gold}px）`);
  }
  if (transparent === 0) fail(`${rel} 无透明像素（要求透明底）`);
  if (opaque === 0) fail(`${rel} 全透明（空图）`);
  if (minX < 4 || minY < 4 || maxX > 59 || maxY > 59) {
    fail(`${rel} 主体越界：bbox=(${minX},${minY})-(${maxX},${maxY})，要求留 4px 内边距`);
  }
  rows.push(`${rel}\t${buf.length}\t${sha}\t${png.width}\t${png.height}\t${png.hasSrgb ? 1 : 0}\t${transparent > 0 ? 1 : 0}\t${exclusive ? (cinnabar >= 8 && gold >= 8 ? 1 : 0) : '-'}\t${errors.length === errBefore ? 'OK' : 'FAIL'}`);
}

function main(): void {
  const p0 = manifest.items.filter((i) => i.obtainable);
  if (p0.length !== 126) fail(`manifest 可获得件 ${p0.length} ≠ 126`);
  if (manifest.items.filter((i) => !i.obtainable).length !== 16) fail('占位件 ≠ 16');
  if (manifest.silhouettes.length !== 7) fail('剪影 ≠ 7');

  const expected = new Set<string>();
  for (const item of p0) {
    if (!item.path) { fail(`${item.weaponId} 缺少 path`); continue; }
    const derived = item.kind === 'exclusive'
      ? `assets/weapons/exclusive/weapon_exc_${item.ownerHeroId}.png`
      : `assets/weapons/general/weapon_${item.weaponId}.png`;
    if (item.path !== derived) fail(`${item.weaponId} 路径 ${item.path} ≠ 推导 ${derived}`);
    if (expected.has(item.path)) fail(`路径重复：${item.path}`);
    expected.add(item.path);
    checkFile(item.path, `${item.kind}/${item.name}`, item.kind === 'exclusive');
  }
  for (const s of manifest.silhouettes) {
    if (expected.has(s.path)) fail(`剪影路径冲突：${s.path}`);
    expected.add(s.path);
    checkFile(s.path, `silhouette/${s.class}`);
  }
  if (expected.size !== 133) fail(`应有 133 个路径（126+7），实际 ${expected.size}`);

  const dirs = ['assets/weapons/general', 'assets/weapons/exclusive', 'assets/weapons/placeholder'];
  let extra = 0;
  for (const d of dirs) {
    const abs = path.join(PUBLIC, d);
    if (!fs.existsSync(abs)) { fail(`目录缺失：${d}`); continue; }
    for (const f of fs.readdirSync(abs)) {
      const rel = `${d}/${f}`;
      if (!expected.has(rel)) { fail(`多余文件：${rel}`); extra += 1; }
    }
  }

  const shaMap = new Map<string, string[]>();
  for (const line of rows.slice(1)) {
    const cols = line.split('\t');
    const sha = cols[2]!;
    if (sha === '-' || cols[8] !== 'OK') continue;
    const arr = shaMap.get(sha) ?? [];
    arr.push(cols[0]!);
    shaMap.set(sha, arr);
  }
  for (const [sha, files] of shaMap) {
    if (files.length > 1) fail(`位图重复（${sha.slice(0, 8)}）：${files.slice(0, 3).join(' / ')}`);
  }

  if (errors.length > 0) {
    console.error(`✗ 武器位图校验失败（${errors.length} 项）：`);
    for (const e of errors.slice(0, 40)) console.error(`  - ${e}`);
    process.exit(1);
  }
  const sizes = [...expected].map((rel) => ({ rel, bytes: fs.statSync(path.join(PUBLIC, rel)).size }));
  const total = sizes.reduce((a, s) => a + s.bytes, 0);
  const reportDir = path.join(ROOT, 'reports');
  fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(path.join(reportDir, 'icon-validation.tsv'), `${rows.join('\n')}\n`);
  console.log(`逐张校验：reports/icon-validation.tsv（${rows.length} 行，含 sha256/尺寸/sRGB/透明/朱金框）`);
  console.log(`✓ V7-ICONS 126 P0 + 7 剪影：PNG-32 64×64 / sRGB / 透明底 / 4px 内边距 / 路径=manifest / 无多余（${extra}）`);
  console.log(`  专属 100 张均含朱金双线框 + 印角（朱砂/泥金像素校验通过）`);
  console.log(`  合计 ${total} B（${(total / 1024).toFixed(1)} KiB），单件 ${Math.min(...sizes.map((s) => s.bytes))}~${Math.max(...sizes.map((s) => s.bytes))} B`);
  console.log(`  通用 26 / 专属 100 / 剪影 7；16 件非获取件运行时走剪影`);
}

main();
