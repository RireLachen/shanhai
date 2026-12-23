/**
 * v7 浏览器实测（开发期证据脚本，不参与 CI）：
 * - 56 兵渲染压测（1366×768）：rAF 帧率、draw p95
 * - 字库三形态避让：1440/1366/1280/1152/1024/768
 * - 抽屉 300ms 自动收起、战斗不暂停
 * - 英雄牌武器图标尺寸（0.34b 下限 12）
 * - 七类层序 z-index 与分池并发
 * - 125 图 20/48px 抽检截图
 * 依赖本机 chromium；产物写入 reports/。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const REPORTS = path.join(ROOT, 'reports');
const SHOTS = path.join(REPORTS, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const PORT = 9333;
const BASE = process.env.ZSS_BASE ?? 'http://127.0.0.1:5173';
const CHROME = process.env.CHROME ?? '/usr/local/bin/chromium';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function waitJson(url: string, tries = 60): Promise<unknown> {
  for (let i = 0; i < tries; i++) {
    try { return await (await fetch(url)).json(); } catch { await sleep(150); }
  }
  throw new Error(`无法连接 ${url}`);
}

const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=/tmp/zss-cdp-${Date.now()}`, 'about:blank',
], { stdio: 'ignore' });

interface Msg { id?: number; result?: unknown; error?: { message: string } }
let seq = 0;
const pending = new Map<number, (m: Msg) => void>();
let ws: WebSocket;

function send(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => {
    pending.set(id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
  });
}

async function evaluate<T>(expression: string): Promise<T> {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }) as { result: { value: T } };
  return r.result.value;
}

async function waitReady(): Promise<void> {
  for (let i = 0; i < 200; i++) {
    const ok = await evaluate<boolean>('Boolean(window.__ready)').catch(() => false);
    if (ok) return;
    await sleep(100);
  }
  throw new Error('页面未就绪');
}

async function waitFor(expression: string, tries = 150): Promise<void> {
  for (let i = 0; i < tries; i++) {
    const ok = await evaluate<boolean>(`Boolean(${expression})`).catch(() => false);
    if (ok) return;
    await sleep(100);
  }
  throw new Error(`等待超时：${expression}`);
}

async function viewport(width: number, height: number): Promise<void> {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await sleep(160);
}

async function shot(name: string, full = false): Promise<void> {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: full }) as { data: string };
  fs.writeFileSync(path.join(SHOTS, name), Buffer.from(r.data, 'base64'));
}

const mouseAt = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', x: number, y: number): Promise<unknown> =>
  send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });

async function dragMouse(from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await mouseAt('mousePressed', from.x, from.y);
  for (let i = 1; i <= 8; i++) {
    await mouseAt('mouseMoved', from.x + ((to.x - from.x) * i) / 8, from.y + ((to.y - from.y) * i) / 8);
    await sleep(16);
  }
  await mouseAt('mouseReleased', to.x, to.y);
  await sleep(180);
}

async function dragTouch(from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
  for (let i = 1; i <= 8; i++) {
    await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8, id: 1 }] });
    await sleep(16);
  }
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(180);
}

async function main(): Promise<void> {
  const version = await waitJson(`http://127.0.0.1:${PORT}/json/version`) as { webSocketDebuggerUrl: string };
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json() as { type: string; webSocketDebuggerUrl: string }[];
  const page = list.find((t) => t.type === 'page')!;
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise<void>((res, rej) => { ws.onopen = () => res(); ws.onerror = () => rej(new Error('ws error')); });
  ws.onmessage = (ev) => {
    const m = JSON.parse(String(ev.data)) as Msg;
    if (m.id && pending.has(m.id)) { pending.get(m.id)!(m); pending.delete(m.id); }
  };
  await send('Page.enable');
  await send('Runtime.enable');
  void version;

  // 1) 56 兵渲染压测
  await viewport(1366, 768);
  await send('Page.navigate', { url: `${BASE}/scripts/harness/perf-harness.html` });
  await waitReady();
  const perf = await evaluate<Record<string, number>>('window.__perf');
  const layers = await evaluate<unknown>('window.__layerInfo()');
  await shot('perf-56-1366.png');

  // 2) 字库三形态避让 + 图标尺寸
  const widths: [number, number][] = [[1920, 1080], [1440, 900], [1366, 768], [1280, 800], [1152, 864], [1024, 768], [768, 1024]];
  const lib: unknown[] = [];
  const icons: unknown[] = [];
  for (const [w, h] of widths) {
    await viewport(w, h);
    const m = await evaluate<unknown>('window.__library()');
    lib.push(m);
    await shot(`library-${w}x${h}.png`);
    await evaluate('window.__closeLibrary()');
    icons.push({ vw: w, ...(await evaluate<Record<string, number>>('window.__heroIcon()')) });
  }
  await viewport(1152, 864);
  const auto = await evaluate<unknown>('window.__autoClose()');

  // 2b) D-01 / D-04 / D-05 / D-08 真实浏览器审计
  await viewport(1366, 768);
  const lib1366 = await evaluate<Record<string, unknown>>('window.__library()');
  const audit = await evaluate<unknown>('window.__libAudit()');
  const spotlight = await evaluate<unknown>('window.__spotlight()');
  await shot('library-audit-1366.png');
  const focus = await evaluate<unknown>('window.__closeFocus()');

  // 2c) D-02 鼠标 / 触屏拖装（真实 CDP 输入，含原生图片拖拽路径）
  type Pt = { x: number; y: number };
  type Prep = { slot: Pt; badSlot: Pt | null; hero: Pt; soldier: Pt; empty: Pt | null; nonBuild: Pt | null; goodSlots: (Pt & { i: number; id: string })[] };
  const drag: Record<string, unknown> = {};
  let prep = await evaluate<Prep>('window.__dragPrep()');
  await dragMouse(prep.slot, prep.hero);
  drag.mouseEquip = await evaluate('window.__dragResult()');
  await shot('drag-mouse-equipped.png');
  drag.mouseUnequip = await evaluate('window.__unequip()');
  prep = await evaluate<Prep>('window.__dragPrep()');
  if (prep.goodSlots.length > 1) {
    await dragMouse(prep.goodSlots[0]!, prep.hero);
    drag.mouseEquipFirst = await evaluate('window.__dragResult()');
    await dragMouse(prep.goodSlots[1]!, prep.hero);
    drag.mouseReplace = await evaluate('window.__dragResult()');
  }
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  prep = await evaluate<Prep>('window.__dragPrep()');
  await dragTouch(prep.slot, prep.hero);
  drag.touchEquip = await evaluate('window.__dragResult()');
  await shot('drag-touch-equipped.png');
  await evaluate('window.__unequip()');
  prep = await evaluate<Prep>('window.__dragPrep()');
  await dragMouse(prep.slot, prep.soldier);
  drag.rejectSoldier = await evaluate('window.__dragResult()');
  prep = await evaluate<Prep>('window.__dragPrep()');
  if (prep.empty) { await dragMouse(prep.slot, prep.empty); drag.rejectEmpty = await evaluate('window.__dragResult()'); }
  prep = await evaluate<Prep>('window.__dragPrep()');
  if (prep.nonBuild) { await dragMouse(prep.slot, prep.nonBuild); drag.rejectNonBuild = await evaluate('window.__dragResult()'); }
  prep = await evaluate<Prep>('window.__dragPrep()');
  if (prep.badSlot) { await dragMouse(prep.badSlot, prep.hero); drag.rejectType = await evaluate('window.__dragResult()'); }

  // 2d) 英雄简介 10 名抽检 + 44/48/64 三档高度
  const bioPrep = await evaluate<unknown>('window.__bioPrep()');
  const bio10: unknown[] = [];
  await viewport(1366, 768);
  for (let i = 0; i < 10; i++) bio10.push(await evaluate(`window.__bioDetail(${i})`));
  const bioTiers: unknown[] = [];
  for (const [w, h] of [[1366, 768], [1440, 900], [1920, 1080]] as [number, number][]) {
    await viewport(w, h);
    bioTiers.push({ vw: w, ...(await evaluate<Record<string, unknown>>('window.__bioDetail(0)')) });
  }

  // 2e) 七类表现放大对照（1.0× vs 1.5×，同一实例数据）
  await viewport(1366, 768);
  const vfxScene = await evaluate<unknown>('window.__vfxScene()');
  await shot('vfx-scale-compare.png');

  // 2f) 武器预装：备战预装 2 件 → 合成自动携带；冲突降级空手
  await viewport(1366, 768);
  await send('Page.navigate', { url: `${BASE}/scripts/harness/preload-harness.html` });
  await waitReady();
  await sleep(500);
  const preloadUi = await evaluate<unknown>('window.__preloadReady');
  await shot('preload-loadout.png');
  await evaluate('window.__mergeOk()');
  await waitFor('window.__mergeReady');
  await sleep(300);
  const preloadMerge = await evaluate<unknown>('window.__mergeReady');
  await shot('preload-merged.png');
  await send('Page.navigate', { url: `${BASE}/scripts/harness/preload-harness.html` });
  await waitReady();
  await sleep(400);
  await evaluate('window.__mergeConflict()');
  await waitFor('window.__mergeReady');
  await sleep(300);
  const preloadConflict = await evaluate<unknown>('window.__mergeReady');
  await shot('preload-conflict.png');

  // 2g) 图鉴武器页：卡片 32px + 点击放大 64px
  await viewport(1366, 768);
  await send('Page.navigate', { url: `${BASE}/` });
  await sleep(900);
  const codex = await evaluate<Record<string, unknown>>(`(async () => {
    const byText = (sel, t) => [...document.querySelectorAll(sel)].find((b) => (b.textContent || '').includes(t));
    const nav = byText('button, a, .menu-item', '图鉴');
    if (!nav) return { error: '未找到图鉴入口' };
    nav.click();
    await new Promise((r) => setTimeout(r, 250));
    const wt = byText('button', '武器');
    if (!wt) return { error: '未找到武器页签' };
    wt.click();
    await new Promise((r) => setTimeout(r, 250));
    const card = document.querySelector('.codex-card');
    if (!card) return { error: '无武器卡片' };
    const cimg = card.querySelector('.weapon-ico img');
    card.click();
    await new Promise((r) => setTimeout(r, 350));
    const prev = document.querySelector('.codex-preview');
    const pimg = prev && prev.querySelector('.weapon-ico img');
    return {
      cardIconW: cimg ? cimg.getBoundingClientRect().width : 0,
      previewOpen: !!prev && !prev.hidden,
      previewIconW: pimg ? pimg.getBoundingClientRect().width : 0,
      previewNatural: pimg ? pimg.naturalWidth + 'x' + pimg.naturalHeight : null,
      previewName: prev ? prev.querySelector('.cp-name')?.textContent ?? null : null,
    };
  })()`);
  await shot('codex-64.png');

  // 3) 图标 20/32/64px 抽检
  await viewport(1400, 1500);
  await send('Page.navigate', { url: `${BASE}/scripts/harness/icon-sheet.html` });
  await waitReady();
  const sheet = await evaluate<unknown>('window.__iconSheet');
  await shot('icons-20-32-64.png', true);

  const report = {
    perf56: perf, layers, library: lib, heroIcon: icons, drawerAutoClose: auto,
    libAudit: { open: lib1366, audit, spotlight, focus },
    drag, bio: { prep: bioPrep, ten: bio10, tiers: bioTiers }, vfxScene, iconSheet: sheet,
    preload: { ui: preloadUi, merged: preloadMerge, conflict: preloadConflict },
    codex,
  };
  fs.writeFileSync(path.join(REPORTS, 'browser-measure.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
}

main()
  .catch((e) => { console.error('✗ 实测失败：', (e as Error).message); process.exitCode = 1; })
  .finally(() => { try { ws?.close(); } catch { /* ignore */ } chrome.kill('SIGTERM'); });
