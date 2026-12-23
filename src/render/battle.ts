/** 战斗界面：阵台 DOM + 路径/敌人/动效 Canvas + 字匣/侧栏/弹窗 */
import type {
  Action,
  BattleState,
  CellKey,
  CharTile,
  EnemyRuntime,
  GameState,
  DragDecision,
  DragSrc,
  HeroRuntime,
  LevelConfig,
} from '../config/types';
import type { GameContext } from '../config/index';
import { clear, fmtTime, h, qs, qsa } from './dom';
import { avatarUri, sceneBg, TYPE_NAME, typeColor, typeIconStyle, weaponIconStyle, RANK_NAME } from './svg';
import { CLASS_LABEL, RARITY_LABEL, usableTypesOf, weaponTooltip } from './labels';
import { atkFinal, effectiveArmorPen } from '../rules/damage';
import { attackParamsOf } from '../rules/weapon';
import { drawCharges, expandCost } from '../rules/economy';
import { pointAtS } from '../util/geom';
import { parseKey } from '../rules/board';
import { RADICAL_OF } from '../config/constants';
import { boardOccupancy, isSoldierChar } from '../rules/soldier';
import { isCellOpen, openCellCount, sealCandidateCells } from '../rules/seals';
import { feedProgress, starFromFeed } from '../rules/feed';
import { boardSignature } from './sig';
import { attackCellOf, heroCells } from '../rules/heroCell';
import { resolveDrag } from '../rules/drag';
import { cellOrigin, enemyFontSize, heroRect, metricsOf, nameType, pathPoint, pitchOf, safetyOf, type Metrics } from './metrics';
import { DOCK_AVATAR_SIZE, DOCK_AVATAR_SIZE_WIDE, RACK_SLOTS, VFX_HERO_RADICAL_POOL, VFX_HIT_POOL, VFX_SOLDIER_RADICAL_POOL } from '../config/constants';
import { mountCharLibrary, libraryHostOf } from './charLibrary';
import { mountHeroRoster } from './heroRoster';
import { VfxLayer } from './vfx';
import { mountWeaponIcon } from './weaponIcon';
import { initialVfxState, nextVfxState, type VfxState } from '../config/vfx';

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] ?? c));

interface ActiveFx {
  kind: string;
  start: number;
  dur: number;
  glyph?: string;
  from?: { x: number; y: number };
  to?: { x: number; y: number };
  crit?: boolean;
  split?: boolean;
  variant?: 'single' | 'splash' | 'pierce';
  enemyUid?: number;
  amount?: number;
  cell?: { x: number; y: number };
  heroUid?: number;
  cells?: CellKey[];
  /** v7：偏旁/命中/熔兵分层与分池标记 */
  pool?: 'hero' | 'soldier' | 'hit';
}

export interface BattleView {
  update(game: GameState): void;
  draw(now: number): void;
  togglePause(): void;
  /** v7：K / Esc / Tab 优先交给字库；返回 true 表示已消费 */
  handleLibraryKey(ev: KeyboardEvent): boolean;
  readonly paused: boolean;
  readonly levelId: string;
}

export function mountBattle(
  app: HTMLElement,
  initialGame: GameState,
  ctx: GameContext,
  dispatch: (a: Action) => void,
  onTogglePause: () => void,
): BattleView {
  let game = initialGame;
  const battle = game.battle;
  if (!battle) throw new Error('无战斗状态');
  const level = ctx.levelsById.get(battle.levelId)!;
  const scene = ctx.scenesById.get(level.sceneId);
  const buildable = new Set(level.buildable.map(([c, r]) => `${c},${r}`));
  const orderIndex = new Map<string, number>();
  level.unlockOrder.forEach(([c, r], i) => orderIndex.set(`${c},${r}`, i));

  clear(app);
  const root = h('div', 'screen battle');
  root.innerHTML = `
    <div class="hud">
      <button class="btn small ghost" data-act="retreat">撤退</button>
      <div class="levelname">${esc(scene?.name ?? '')} · 第 ${level.index} 关</div>
      <div class="qi"><span class="smalltext muted">气运</span><div class="qi-bar"><i data-k="qibar" style="width:100%"></i></div><b data-k="qi">30</b></div>
      <div class="stat wave" data-k="wave">第 1 / ${level.waveCount} 波</div>
      <div class="stat">墨 <b class="gold" data-k="gold">0</b></div>
      <div class="stat">斩 <b data-k="kills">0</b></div>
      <div class="stat" data-k="timer">00:00</div>
      <div class="spacer"></div>
      <button class="icon-btn" data-act="pause" title="暂停/继续">⏸</button>
      <button class="icon-btn" data-act="speed" title="速度">1×</button>
      <button class="icon-btn" data-act="auto" title="自动技能">技</button>
      <button class="icon-btn" data-act="fx" title="动效">效</button>
    </div>
    <div class="stage">
      <div class="bg" style="background-image:url('${sceneBg(scene, level.variant)}')"></div>
      <div class="bg-veil"></div>
      <div class="board-wrap">
        <div class="board" style="--cols:${level.grid.cols};--rows:${level.grid.rows};--cell:48px">
          <canvas class="path"></canvas>
          <canvas class="hover"></canvas>
          <div class="cells"></div>
          <canvas class="enemies"></canvas>
          <canvas class="fx-radical"></canvas>
          <canvas class="fx-weapon"></canvas>
          <canvas class="fx-hit"></canvas>
          <div class="tokens"></div>
        </div>
        <div class="board-badges">
          <span class="badge soldier" data-k="soldierbadge">字兵 0 · 空余 0</span>
          <span class="badge seal" data-k="sealbadge">镇字 0/6</span>
          <button class="btn small ghost seal-near" data-act="seal-near">就近开格</button>
        </div>
        <div class="board-full-banner" data-k="board-full" role="status" hidden>
          <span>阵台已满，可熔兵腾格</span>
          <button class="btn small" data-act="melt-lowest-2">熔最低 2 兵</button>
          <button class="btn small ghost" data-act="recall-hint">取回字匣</button>
        </div>
      </div>
      <button class="lib-trigger fab" data-act="library" aria-expanded="false" aria-controls="lib-panel">字库 <kbd>K</kbd></button>
      <div class="enemy-tip hidden"></div>
      <div class="rack" data-k="rack">
        <button class="rack-hero" data-act="heroes" aria-controls="roster-panel" aria-expanded="false" title="英雄一览（H）"><span>英雄</span></button>
        <span class="rack-label">兵器架</span>
        <div class="rack-slots" data-k="rack-slots"></div>
      </div>
      <div class="tutorial hidden"></div>
      <div class="phase-banner hidden"></div>
      <div class="narrow-cands" data-k="narrow-cands"></div>
      <div class="narrow-tileops hidden" data-k="narrow-tileops"></div>
    </div>
    <aside class="side">
      <button class="lib-trigger side-trigger" data-act="library" aria-expanded="false" aria-controls="lib-panel">字库 <kbd>K</kbd></button>
      <div class="side-body" data-k="side-body">
      <h3>可成之字</h3>
      <div class="candidate-list" data-k="candidates"><div class="hint">相邻字牌可连成英雄；三字以上会弹出候选。</div></div>
      <h3>阵上英雄</h3>
      <div class="hero-list" data-k="heroes"><div class="hint">尚未成字。</div></div>
      <h3>字牌操作</h3>
      <div class="hint" data-k="tileops">点击阵台字牌可查看操作（取回 / 熔解）。</div>
      <h3>战况</h3>
      <div class="hint" data-k="info"></div>
      </div>
    </aside>
    <div class="dock">
      <div class="dock-avatar" data-k="dock-avatar"></div>
      <div class="hand" data-k="hand"></div>
      <div class="dock-actions">
        <button class="btn btn-rel" data-act="draw">祈字<span class="badge-dot" data-k="drawbadge">0</span></button>
        <button class="btn" data-act="emergency">紧急祈字</button>
        <button class="btn" data-act="shuffle">洗牌</button>
        <button class="btn" data-act="expand">扩建</button>
        <button class="btn" data-act="melt">熔解</button>
        <button class="btn" data-act="recall">取回</button>
        <button class="btn" data-act="clearsel">清除框选</button>
      </div>
    </div>
    <div class="toast-wrap" data-k="toasts"></div>`;
  app.appendChild(root);

  const board = qs<HTMLElement>(root, '.board')!;
  const cellsEl = qs<HTMLElement>(root, '.cells')!;
  const tokensEl = qs<HTMLElement>(root, '.tokens')!;
  const pathCanvas = qs<HTMLCanvasElement>(root, 'canvas.path')!;
  const hoverCanvas = qs<HTMLCanvasElement>(root, 'canvas.hover')!;
  const enemyCanvas = qs<HTMLCanvasElement>(root, 'canvas.enemies')!;
  const fxCanvas = qs<HTMLCanvasElement>(root, 'canvas.fx-weapon')!;
  const radicalCanvas = qs<HTMLCanvasElement>(root, 'canvas.fx-radical')!;
  const hitCanvas = qs<HTMLCanvasElement>(root, 'canvas.fx-hit')!;
  const stage = qs<HTMLElement>(root, '.stage')!;
  const handEl = qs<HTMLElement>(root, '[data-k="hand"]')!;
  const toastEl = qs<HTMLElement>(root, '[data-k="toasts"]')!;
  const tutorialEl = qs<HTMLElement>(root, '.tutorial')!;
  const bannerEl = qs<HTMLElement>(root, '.phase-banner')!;

  let cellSize = 0;
  let metrics: Metrics = metricsOf(48, level.grid.cols, level.grid.rows);
  let dpr = Math.min(2, window.devicePixelRatio || 1);
  let lastBoardSig = '';
  let lastRackSig = '';
  let lastHandSig = '';
  let lastDockSig = '';
  let selectedCell: CellKey | null = null;
  let showCandidatesModal = false;
  let paused = false;
  let lastPause = false;
  let tutorialDismissed = false;
  /** AC-191：落格吸附动画的命中格（120ms，纯视觉，不参与判定） */
  let snapCells: CellKey[] = [];
  let snapAt = 0;
  const fx: ActiveFx[] = [];
  let consumedFx = 0;
  /** v7：武器表现层（分池 + 三档），独立 canvas，不与偏旁/命中挤占 */
  const vfx = new VfxLayer();
  const reducedMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let vfxState: VfxState = initialVfxState(game.save.settings.effect, reducedMotion);
  let fpsAccum: number[] = [];
  let lastDrawAt = 0;

  /* ---------- 格子 ---------- */
  cellsEl.style.gridTemplateColumns = `repeat(${level.grid.cols}, var(--frame))`;
  cellsEl.style.gridTemplateRows = `repeat(${level.grid.rows}, var(--frame))`;
  for (let r = 0; r < level.grid.rows; r++) {
    for (let c = 0; c < level.grid.cols; c++) {
      const key = `${c},${r}`;
      const isBuild = buildable.has(key);
      const cell = h('div', `cell${isBuild ? ' buildable' : ''}`);
      cell.dataset.cell = key;
      cell.style.gridColumn = String(c + 1);
      cell.style.gridRow = String(r + 1);
      cell.title = isBuild ? `格 ${c},${r}` : '';
      cellsEl.appendChild(cell);
    }
  }

  function refreshCellLock(b: BattleState): void {
    const candidates = b.seals > 0 ? new Set(sealCandidateCells(level, b)) : new Set<string>();
    for (const cell of qsa(cellsEl, '.cell.buildable')) {
      const key = cell.dataset.cell!;
      const open = isCellOpen(level, b, key);
      cell.classList.toggle('locked', !open);
      cell.classList.toggle('open', open);
      cell.classList.toggle('seal-candidate', !open && candidates.has(key));
      const sealed = b.cells[key] && b.tick < b.cells[key]!.sealedUntilTick;
      cell.classList.toggle('sealed', Boolean(sealed));
      cell.classList.toggle('selected-match', b.matchSelection.includes(key));
      const idx = orderIndex.get(key) ?? -1;
      cell.title = open ? `格 ${key}` : idx < 0 ? '' : '未开放：击杀获得镇字后可开放相邻格';
    }
  }

  /* ---------- 尺寸 / 路径（离散档位，唯一入口 pitchOf） ---------- */
  function layout(): void {
    const vw = window.innerWidth;
    const safety = safetyOf(vw);
    const p = pitchOf(level.grid.cols, level.grid.rows, stage.clientWidth - 2 * safety, stage.clientHeight, vw);
    if (p !== cellSize) {
      cellSize = p;
      metrics = metricsOf(p, level.grid.cols, level.grid.rows);
      board.style.width = `${metrics.boardW}px`;
      board.style.height = `${metrics.boardH}px`;
      board.style.setProperty('--pitch', `${p}px`);
      board.style.setProperty('--gap', `${metrics.g}px`);
      board.style.setProperty('--frame', `${metrics.b}px`);
      board.style.setProperty('--pad', `${metrics.m + metrics.g}px`);
      board.dataset.pitch = String(p);
    }
    for (const canvas of [pathCanvas, hoverCanvas, enemyCanvas, fxCanvas, radicalCanvas, hitCanvas]) {
      const w = metrics.boardW;
      const hgt = metrics.boardH;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(hgt * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${hgt}px`;
    }
    drawPath();
    drawHoverRange(hoverCell);
  }

  /** 路径整数坐标 → 画布像素 */
  function routePx(p: { x: number; y: number }): { x: number; y: number } {
    return pathPoint(p.x, p.y, metrics);
  }

  /* ---------- 悬停射程高亮（AC-40） ---------- */
  let hoverCell: CellKey | null = null;

  function drawHoverRange(cellKey: CellKey | null): void {
    const g = hoverCanvas.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, hoverCanvas.width, hoverCanvas.height);
    if (!cellKey) return;
    const cov = ctx.coverage(level).cells[cellKey];
    if (!cov) return;
    const buckets = Object.keys(cov.byRange).map(Number).filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
    if (buckets.length === 0) return;
    // 用最接近典型武器射程 2.0 的桶做示意
    const bucket = buckets.reduce((best, b) => (Math.abs(b - 2) < Math.abs(best - 2) ? b : best), buckets[0]!);
    const intervals = cov.byRange[String(bucket)] ?? [];
    if (intervals.length === 0) return;
    // AC-236：2px 泥金描边（与令牌同色 --gold-400），外层只做一层柔光
    const segs: { x: number; y: number }[][] = [];
    for (const iv of intervals) {
      const pts: { x: number; y: number }[] = [];
      for (let s = iv.s0; s <= iv.s1 + 0.001; s += 0.2) {
        pts.push(routePx(pointAtS(level.route.points, Math.min(iv.s1, s))));
      }
      pts.push(routePx(pointAtS(level.route.points, iv.s1)));
      segs.push(pts);
    }
    const strokeSegs = (width: number, color: string): void => {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      for (const pts of segs) {
        g.beginPath();
        pts.forEach((pp, i) => (i === 0 ? g.moveTo(pp.x, pp.y) : g.lineTo(pp.x, pp.y)));
        g.stroke();
      }
    };
    strokeSegs(8, 'rgba(231,194,92,.16)');
    strokeSegs(2, 'rgba(231,194,92,.95)');
  }

  function drawPath(): void {
    const g = pathCanvas.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, pathCanvas.width, pathCanvas.height);
    const pts = level.route.points.map((p) => routePx(p));
    if (pts.length < 2) return;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    // 墨底：宽度 = 通道 g
    g.strokeStyle = 'rgba(6,11,13,.82)';
    g.lineWidth = metrics.g;
    g.beginPath();
    g.moveTo(pts[0]!.x, pts[0]!.y);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i]!.x, pts[i]!.y);
    g.stroke();
    // 泥金虚线
    g.strokeStyle = 'rgba(201,162,39,.72)';
    g.lineWidth = Math.max(1, cellSize * 0.045);
    g.setLineDash([cellSize * 0.32, cellSize * 0.22]);
    g.stroke();
    g.setLineDash([]);
    // 山门
    const start = pts[0]!;
    const gateX = Math.min(metrics.boardW - cellSize * 0.22, Math.max(cellSize * 0.22, start.x));
    const gateY = Math.min(metrics.boardH - cellSize * 0.22, Math.max(cellSize * 0.22, start.y));
    g.fillStyle = 'rgba(179,58,43,.9)';
    g.beginPath();
    g.arc(gateX, gateY, cellSize * 0.20, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#f6f0e1';
    g.font = `${Math.round(cellSize * 0.22)}px STKaiti, KaiTi, serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('门', gateX, gateY + 1);
    // 阵眼
    const end = pts[pts.length - 1]!;
    g.strokeStyle = 'rgba(201,162,39,.8)';
    g.lineWidth = 1;
    g.strokeRect(end.x - cellSize * 0.2, end.y - cellSize * 0.2, cellSize * 0.4, cellSize * 0.4);
    g.fillStyle = 'rgba(201,162,39,.85)';
    g.beginPath();
    g.arc(end.x, end.y, cellSize * 0.09, 0, Math.PI * 2);
    g.fill();
  }

  /* ---------- 字牌 / 英雄 DOM ---------- */
  function tileAt(b: BattleState, key: CellKey): CharTile | null {
    const cell = b.cells[key];
    if (!cell || cell.content.kind !== 'char') return null;
    return b.tiles[cell.content.tileId] ?? null;
  }

  /** 落格吸附：重建 token 时若命中本次落位格，播 120ms 缩放 */
  function applySnap(el: HTMLElement, cells: readonly CellKey[]): void {
    if (performance.now() - snapAt > 260) return;
    if (!cells.some((k) => snapCells.includes(k))) return;
    el.classList.add('snap-in');
    setTimeout(() => el.classList.remove('snap-in'), 140);
  }

  function rebuildTokens(b: BattleState): void {
    clear(tokensEl);
    const seenHero = new Set<number>();
    for (const key of Object.keys(b.cells).sort()) {
      const cell = b.cells[key]!;
      const { col, row } = parseKey(key);
      const origin = cellOrigin(col, row, metrics);
      if (cell.content.kind === 'char') {
        const tile = b.tiles[cell.content.tileId];
        if (!tile) continue;
        const soldier = isSoldierChar(ctx, level, tile.char);
        const el = h('div', `tile-token${soldier ? ' soldier' : ' ingredient'}`);
        el.style.cssText = `left:${origin.x}px;top:${origin.y}px;width:${metrics.b}px;height:${metrics.b}px;font-size:${Math.round(metrics.b * 0.5)}px;`;
        const tp = feedProgress(tile.char, tile.level, tile.feedPoints ?? 0, 0);
        el.innerHTML = `<span class="ch">${esc(tile.char)}</span>${tile.level > 1 ? `<span class="lv">L${tile.level}</span>` : ''}${soldier ? '<span class="soldier-mark">兵</span>' : ''}${tile.level >= 5 ? `<span class="radical-seal">${esc(RADICAL_OF[tile.char] ?? '满')}</span>` : `<span class="feed-ring" style="--p:${Math.round(tp.progress * 100)}%"></span>`}`;
        el.title = soldier
          ? `字兵「${tile.char}」 L${tile.level} · 近战 · 射程 0.75 · 攻速 0.9 · 单体物理 · 不可对空`
          : `英雄字「${tile.char}」 L${tile.level} · 合字素材，单独摆放不攻击`;
        el.dataset.dragSource = `board:${key}`;
        el.dataset.boardTile = key;
        el.dataset.cell = key;
        el.dataset.char = tile.char; // D-04：字库 spotlight 选择器命中阵台字牌
        applySnap(el, [key]);
        el.onclick = (ev) => {
          ev.stopPropagation();
          if (clickBlocked()) return;
          selectedCell = selectedCell === key ? null : key;
          paintTileOps(b);
        };
        tokensEl.appendChild(el);
      } else if (cell.content.kind === 'hero') {
        const hero = b.heroes[cell.content.heroUid];
        if (!hero) continue;
        if (seenHero.has(hero.uid)) continue;
        seenHero.add(hero.uid);
        const cfg = ctx.heroesById.get(hero.heroId);
        if (!cfg) continue;
        const cells = [...heroCells(hero)];
        const rect = cells.length >= 2 ? heroRect(cells, metrics) : { x: origin.x, y: origin.y, w: metrics.b, h: metrics.b };
        const horizontal = cells.length < 2 || parseKey(cells[0]!).row === parseKey(cells[1]!).row;
        const nt = nameType(cfg.name.length, horizontal ? 2 * metrics.p : 2 * metrics.p, metrics.b);
        const atk = attackCellOf(b, ctx, level, hero);
        const atkPos = parseKey(atk);
        const dotX = horizontal ? (atkPos.col === Math.min(...cells.map((k) => parseKey(k).col)) ? metrics.b - 6 : 2 * metrics.p - 6) : metrics.b - 6;
        const dotY = horizontal ? metrics.b - 6 : atkPos.row === Math.min(...cells.map((k) => parseKey(k).row)) ? metrics.b - 6 : 2 * metrics.p - 6;
        const nameLines = nt.lines === 2 ? `${esc(cfg.name.slice(0, 3))}<br>${esc(cfg.name.slice(3))}` : esc(cfg.name);
        const el = h('div', `hero-token domino${hero.star >= 5 ? ' star5' : ''}`);
        const useRotate = !horizontal;
        const left = useRotate ? rect.x + rect.w / 2 - metrics.p : rect.x;
        const top = useRotate ? rect.y + rect.h / 2 - metrics.b / 2 : rect.y;
        el.style.cssText = `left:${left}px;top:${top}px;width:${2 * metrics.p}px;height:${metrics.b}px;--type-color:${typeColor(cfg.type)};${useRotate ? 'transform:rotate(90deg);' : ''}`;
        const sp = starFromFeed(hero.bornStar ?? hero.star, hero.starPoints ?? 0);
        const weapon = hero.weaponId ? ctx.weaponsById.get(hero.weaponId) : null;
        el.innerHTML = `
          <span class="ht-name" style="font-size:${nt.fs}px;line-height:${nt.lines === 2 ? 0.92 : 1}">${nameLines}</span>
          <span class="pips">${'<i></i>'.repeat(hero.star)}</span>
          <span class="feed-ring" style="--p:${Math.round(sp.progress * 100)}%"></span>
          ${weapon ? `<span class="ht-weapon" data-weapon-icon="${esc(weapon.id)}"></span>` : ''}
          <span class="energy" data-energy="${hero.uid}"><i style="width:${hero.energy}%"></i></span>
          <i class="ht-notch" style="width:${metrics.g}px"></i>
          <i class="ht-atk" style="left:${dotX}px;top:${dotY}px"></i>`;
        el.title = `${cfg.name} · ${TYPE_NAME[cfg.type]} · ${hero.star}★${weapon ? ` · ${weapon.name}` : ' · 空手'}\n占 2 格（${horizontal ? '横' : '竖'}）· 攻击格 ${atk}`;
        el.dataset.dragSource = `board:${key}`;
        el.dataset.cell = key;
        el.dataset.hero = String(hero.uid);
        applySnap(el, cells);
        // 用户反馈图标过小：英雄牌图标 = max(18, round(0.42b))（44 档 18px / 64 档 27px）
        if (weapon) mountIconIn(el, weapon.id, Math.max(18, Math.round(0.42 * metrics.b)));
        el.onclick = (ev) => {
          ev.stopPropagation();
          if (clickBlocked()) return;
          dispatch({ type: 'SELECT_HERO', heroUid: hero.uid });
          dispatch({ type: 'OPEN_HERO_DETAIL', heroUid: hero.uid });
        };
        tokensEl.appendChild(el);
      }
    }
    refreshCellLock(b);
  }

  function rebuildHand(b: BattleState): void {
    clear(handEl);
    if (b.hand.length === 0) {
      const empty = h('div', 'empty', '字匣空空，击杀敌人后祈字');
      handEl.appendChild(empty);
      return;
    }
    for (const tile of b.hand) {
      const el = h('div', `tile${b.selectedTileId === tile.tileId ? ' selected' : ''}`);
      el.dataset.dragSource = `hand:${tile.tileId}`;
      el.dataset.tile = String(tile.tileId);
      el.dataset.char = tile.char; // D-04：字库 spotlight 选择器命中字匣
      el.innerHTML = `<span class="ch">${esc(tile.char)}</span>${tile.level > 1 ? `<span class="lv">L${tile.level}</span>` : ''}<span class="cap">字</span>${tile.level >= 5 ? `<span class="radical-seal">${esc(RADICAL_OF[tile.char] ?? '满')}</span>` : ''}`;
      el.onclick = (ev) => {
        ev.stopPropagation();
        if (clickBlocked()) return;
        const selected = b.selectedTileId;
        if (selected === tile.tileId) { dispatch({ type: 'SELECT_TILE', tileId: null }); return; }
        if (selected !== null) {
          const other = b.tiles[selected];
          if (other && other.char === tile.char && other.tileId !== tile.tileId) {
            // v5：字匣内同字 = 投喂（第四入口，共用 feedProgress），不再走旧 MERGE_TILES 语义
            dispatch({ type: 'FEED_TILE', targetTileId: selected, sourceTileId: tile.tileId });
            dispatch({ type: 'SELECT_TILE', tileId: null });
            return;
          }
        }
        dispatch({ type: 'SELECT_TILE', tileId: tile.tileId });
      };
      handEl.appendChild(el);    }
  }

  /* ---------- 武器位图（v7：manifest 路径 + 三级回退） ---------- */
  function mountIconIn(scope: HTMLElement, weaponId: string, size: number): void {
    const weapon = ctx.weaponsById.get(weaponId);
    const slot = scope.querySelector<HTMLElement>('[data-weapon-icon]');
    if (!weapon || !slot) return;
    mountWeaponIcon(slot, weapon, ctx.initialWeaponIds, size);
  }

  /* ---------- 拖放：Pointer Events 统一鼠标与触屏 ----------
   * AC-201：只用 pointerdown/move/up（触屏与鼠标同一条路径），不再依赖 HTML5 DnD。
   * AC-200：拖两格英雄时按 resolveDrag 的落位结果同时高亮将要占的两格（含自动转向），
   *         非法时两格转朱砂；判定与执行共用同一 resolveDrag，不另写一套。
   */
  let suppressClickUntil = 0;
  const clickBlocked = (): boolean => performance.now() < suppressClickUntil;

  interface DragState {
    src: DragSrc;
    originEl: HTMLElement;
    startX: number;
    startY: number;
    ghost: HTMLElement | null;
    active: boolean;
    previewCells: CellKey[];
    decision: DragDecision | null;
    handTarget: number | null;
    overHand: boolean;
  }
  let dragState: DragState | null = null;

  const cellElOf = (key: CellKey): HTMLElement | null => qs<HTMLElement>(cellsEl, `.cell[data-cell="${key}"]`);

  const parseDragSource = (raw: string): DragSrc | null => {
    if (raw.startsWith('board:')) return { zone: 'cell', cellKey: raw.slice(6) as CellKey };
    if (raw.startsWith('hand:')) return { zone: 'hand', tileId: Number(raw.slice(5)) };
    if (raw.startsWith('weapon:')) return { zone: 'weapon', weaponId: raw.slice(7) };
    return null;
  };

  const cellKeyFromPoint = (x: number, y: number): CellKey | null => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const hit = el?.closest('.cell, .tile-token, .hero-token') as HTMLElement | null;
    if (!hit || !root.contains(hit)) return null;
    return (hit.dataset.cell ?? hit.dataset.boardTile ?? null) as CellKey | null;
  };

  const clearDropPreview = (st: DragState): void => {
    for (const k of st.previewCells) {
      const el = cellElOf(k);
      el?.classList.remove('drop-hover', 'drop-invalid');
    }
    st.previewCells = [];
    handEl.classList.remove('drop-hover');
    st.overHand = false;
    st.handTarget = null;
  };

  /** 英雄源在无合法落位时，用「角色承接C1」的两格做朱砂预览，保证总能看到两格反馈 */
  const fallbackPairCells = (b: BattleState, hero: HeroRuntime, dstKey: CellKey): CellKey[] => {
    const cells = heroCells(hero);
    const first = cells[0] ?? dstKey;
    const orient = hero.orient ?? (cells.length < 2 || parseKey(cells[0]!).row === parseKey(cells[1]!).row ? 'h' : 'v');
    const step: [number, number] = orient === 'h' ? [1, 0] : [0, 1];
    const { col, row } = parseKey(dstKey);
    // 不按 state.cells 过滤：非法格往往正是「不存在/未开放」的格，仍要给出两格朱砂反馈
    return [`${col},${row}` as CellKey, `${col + step[0]},${row + step[1]}` as CellKey];
  };

  const paintDropPreview = (st: DragState, dst: CellKey | { zone: 'hand' }): void => {
    clearDropPreview(st);
    const b = game.battle;
    if (!b) return;
    if (typeof dst === 'object') {
      const tileEl = (document.elementFromPoint(lastPointer.x, lastPointer.y) as HTMLElement | null)?.closest('.tile') as HTMLElement | null;
      st.overHand = true;
      st.handTarget = tileEl?.dataset.tile ? Number(tileEl.dataset.tile) : null;
      handEl.classList.add('drop-hover');
      st.decision = null;
      return;
    }
    const decision = resolveDrag(b, level, ctx, st.src, dst);
    st.decision = decision;
    let cells: CellKey[] = [dst];
    let bad = decision.kind === 'reject';
    if (decision.kind === 'hero-move' && decision.pair) {
      cells = [...decision.pair.cells];
    } else if (decision.kind === 'hero-swap' && decision.otherUid != null) {
      const other = b.heroes[decision.otherUid];
      if (other) cells = [...heroCells(other)];
    } else if (bad && st.src.zone === 'cell') {
      const srcKey = st.src.cellKey;
      const hero = Object.values(b.heroes).find((hh) => heroCells(hh).includes(srcKey));
      if (hero) cells = fallbackPairCells(b, hero, dst);
    }
    if (decision.kind === 'noop') return;
    for (const k of cells) {
      const el = cellElOf(k);
      el?.classList.add(bad ? 'drop-invalid' : 'drop-hover');
    }
    st.previewCells = cells;
  };

  const ghostFor = (st: DragState, b: BattleState): HTMLElement => {
    const el = h('div', 'drag-ghost');
    if (st.src.zone === 'cell') {
      const cell = b.cells[st.src.cellKey];
      if (cell?.content.kind === 'hero') {
        const hero = b.heroes[cell.content.heroUid];
        const cfg = hero ? ctx.heroesById.get(hero.heroId) : null;
        el.classList.add('ghost-hero');
        el.style.width = `${2 * metrics.p}px`;
        el.style.height = `${metrics.b}px`;
        el.textContent = cfg?.name ?? '英雄';
      } else {
        const tile = cell?.content.kind === 'char' ? b.tiles[cell.content.tileId] : null;
        el.classList.add('ghost-tile');
        el.style.width = `${metrics.b}px`;
        el.style.height = `${metrics.b}px`;
        el.textContent = tile?.char ?? '';
      }
    } else if (st.src.zone === 'hand') {
      const handTileId = st.src.tileId;
      const tile = b.tiles[handTileId] ?? b.hand.find((t) => t.tileId === handTileId);
      el.classList.add('ghost-tile');
      el.style.width = `${metrics.b}px`;
      el.style.height = `${metrics.b}px`;
      el.textContent = tile?.char ?? '';
    } else {
      const weapon = ctx.weaponsById.get(st.src.weaponId);
      el.classList.add('ghost-weapon');
      el.textContent = weapon?.name ?? '武器';
    }
    return el;
  };

  const positionGhost = (): void => {
    const st = dragState;
    if (!st?.ghost) return;
    const b = game.battle;
    let rot = 0;
    if (b && st.src.zone === 'cell') {
      const cell = b.cells[st.src.cellKey];
      if (cell?.content.kind === 'hero' && st.decision?.pair) {
        rot = st.decision.pair.orient === 'v' ? 90 : 0;
      }
    }
    st.ghost.style.transform = `translate(-50%,-50%) rotate(${rot}deg)`;
    st.ghost.style.left = `${lastPointer.x}px`;
    st.ghost.style.top = `${lastPointer.y}px`;
  };

  const lastPointer = { x: 0, y: 0 };

  const endDrag = (commit: boolean, x: number, y: number): void => {
    const st = dragState;
    if (!st) return;
    dragState = null;
    st.ghost?.remove();
    st.originEl.classList.remove('dragging');
    const wasActive = st.active;
    if (wasActive) suppressClickUntil = performance.now() + 260;
    if (!commit || !wasActive) { clearDropPreview(st); return; }
    const b = game.battle;
    if (!b) { clearDropPreview(st); return; }
    const key = cellKeyFromPoint(x, y);
    const overHand = !key && x >= 0 && y >= 0 && (document.elementFromPoint(x, y) as HTMLElement | null)?.closest('.hand, .dock');
    const cellsDest = key;
    const hs = st.overHand ? { overHand: true, handTarget: st.handTarget } : null;
    clearDropPreview(st);
    if (cellsDest) {
      const decision = resolveDrag(b, level, ctx, st.src, cellsDest);
      if (decision.kind !== 'noop' && decision.kind !== 'reject') {
        snapCells = decision.kind === 'hero-move' && decision.pair ? [...decision.pair.cells]
          : decision.kind === 'hero-swap' && decision.otherUid != null && b.heroes[decision.otherUid] ? [...heroCells(b.heroes[decision.otherUid]!)]
            : [cellsDest];
        snapAt = performance.now();
      }
      dispatch({ type: 'DRAG', src: st.src, dst: cellsDest });
      return;
    }
    if (hs?.overHand) {
      if (st.src.zone === 'hand' && hs.handTarget !== null) {
        if (hs.handTarget !== st.src.tileId) dispatch({ type: 'FEED_TILE', targetTileId: hs.handTarget, sourceTileId: st.src.tileId });
        return;
      }
      if (st.src.zone === 'hand') return;
      dispatch({ type: 'DRAG', src: st.src, dst: { zone: 'hand' } });
    }
  };

  root.addEventListener('pointerdown', (ev) => {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    const hit = (ev.target as HTMLElement).closest('[data-drag-source]') as HTMLElement | null;
    if (!hit || !root.contains(hit)) return;
    const src = parseDragSource(hit.dataset.dragSource ?? '');
    if (!src) return;
    // 清掉可能的文本选区，否则 Chrome 会在下一次拖动时启动原生 dragstart（触发 pointercancel）
    window.getSelection()?.removeAllRanges();
    lastPointer.x = ev.clientX;
    lastPointer.y = ev.clientY;
    dragState = {
      src, originEl: hit, startX: ev.clientX, startY: ev.clientY,
      ghost: null, active: false, previewCells: [], decision: null, handTarget: null, overHand: false,
    };
    try { hit.setPointerCapture?.(ev.pointerId); } catch { /* 合成事件/指针已释放 */ }
  });
  // D-02：位图 <img> 即使漏设 draggable，也不让原生拖拽打断 Pointer Events
  root.addEventListener('dragstart', (ev) => ev.preventDefault());

  root.addEventListener('pointermove', (ev) => {
    const st = dragState;
    if (!st) return;
    lastPointer.x = ev.clientX;
    lastPointer.y = ev.clientY;
    if (!st.active) {
      if (Math.hypot(ev.clientX - st.startX, ev.clientY - st.startY) < 7) return;
      const b = game.battle;
      if (!b) return;
      st.active = true;
      st.originEl.classList.add('dragging');
      st.ghost = ghostFor(st, b);
      root.appendChild(st.ghost);
    }
    ev.preventDefault();
    const key = cellKeyFromPoint(ev.clientX, ev.clientY);
    const overHand = !key && Boolean((document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest('.hand, .dock'));
    if (key) paintDropPreview(st, key);
    else if (overHand) paintDropPreview(st, { zone: 'hand' });
    else clearDropPreview(st);
    positionGhost();
  });

  root.addEventListener('pointerup', (ev) => {
    endDrag(true, ev.clientX, ev.clientY);
  });
  root.addEventListener('pointercancel', () => {
    const st = dragState;
    if (!st) return;
    dragState = null;
    st.ghost?.remove();
    st.originEl.classList.remove('dragging');
    clearDropPreview(st);
  });
  cellsEl.addEventListener('click', (ev) => {
    if (clickBlocked()) return;
    const target = (ev.target as HTMLElement).closest('.cell') as HTMLElement | null;
    if (!target) return;
    const key = target.dataset.cell as CellKey;
    if (ev.shiftKey) {
      const b = game.battle;
      if (!b) return;
      const sel = new Set(b.matchSelection);
      if (sel.has(key)) sel.delete(key); else sel.add(key);
      dispatch({ type: 'SET_MATCH_SELECTION', cells: [...sel] });
      return;
    }
    const now = game.battle;
    // v4：持镇字时，点击「候选格」直接开放（不依赖侧栏，AC-166）
    if (now && !isCellOpen(level, now, key) && now.seals > 0 && sealCandidateCells(level, now).includes(key)) {
      dispatch({ type: 'UNLOCK_CELL', cellKey: key });
      return;
    }
    const cur = game.battle;
    if (selectedCell && selectedCell !== key && cur?.cells[selectedCell] && cur.cells[selectedCell]!.content.kind !== 'empty') {
      dispatch({ type: 'DRAG', src: { zone: 'cell', cellKey: selectedCell }, dst: key });
      selectedCell = null;
      return;
    }
    const b = game.battle;
    if (!b) return;
    if (b.selectedTileId !== null) {
      dispatch({ type: 'DRAG', src: { zone: 'hand', tileId: b.selectedTileId }, dst: key });
      return;
    }
    selectedCell = selectedCell === key ? null : key;
    paintTileOps(b);
  });

  // 悬停可布阵格 → 高亮该格可攻击的路线弧段（AC-40）
  cellsEl.addEventListener('pointerover', (ev) => {
    const target = (ev.target as HTMLElement).closest('.cell') as HTMLElement | null;
    if (!target) return;
    const key = target.dataset.cell as CellKey;
    if (key === hoverCell) return;
    const buildableCell = target.classList.contains('buildable') && !target.classList.contains('locked');
    hoverCell = buildableCell ? key : null;
    drawHoverRange(hoverCell);
  });
  cellsEl.addEventListener('pointerleave', () => {
    if (hoverCell === null) return;
    hoverCell = null;
    drawHoverRange(null);
  });

  /* ---------- 兵器架（右下浮层，不随右栏隐藏） ---------- */
  function rebuildRack(b: BattleState): void {
    const wrap = qs<HTMLElement>(root, '[data-k="rack-slots"]')!;
    clear(wrap);
    const holders = new Map<string, { uid: number; name: string }>();
    for (const hero of Object.values(b.heroes)) {
      if (!hero.weaponId) continue;
      holders.set(hero.weaponId, { uid: hero.uid, name: ctx.heroesById.get(hero.heroId)?.name ?? '英雄' });
    }
    for (let i = 0; i < RACK_SLOTS; i++) {
      const weaponId = b.loadout.carried[i];
      const slot = h('div', 'rack-slot');
      const weapon = weaponId ? ctx.weaponsById.get(weaponId) : null;
      if (!weapon) {
        slot.classList.add('empty');
        slot.innerHTML = '<span class="rw-empty">空</span>';
        wrap.appendChild(slot);
        continue;
      }
      const holder = holders.get(weapon.id);
      slot.innerHTML = `<span class="rw-icon" data-weapon-icon="${esc(weapon.id)}"></span><span class="rw-name">${esc(weapon.name)}</span>${holder ? `<span class="rw-holder">${esc(holder.name)}</span>` : ''}`;
      mountIconIn(slot, weapon.id, 64);
      slot.title = `${weapon.name} · ${RARITY_LABEL[weapon.rarity]} · ${CLASS_LABEL[weapon.weaponClass]}\n拖到英雄身上装备${holder ? `（当前：${holder.name}）` : ''}`;
      slot.dataset.weapon = weapon.id;
      slot.dataset.dragSource = `weapon:${weapon.id}`;
      slot.classList.toggle('equipped', Boolean(holder));
      slot.onclick = (ev) => {
        ev.stopPropagation();
        if (clickBlocked()) return;
        if (holder) {
          dispatch({ type: 'UNEQUIP_WEAPON', heroUid: holder.uid });
          return;
        }
        const target = b.selectedHeroUid;
        if (target === null) {
          pushToast('先点阵上英雄选中，再点武器装备；也可直接拖到英雄身上', false);
          return;
        }
        dispatch({ type: 'EQUIP_WEAPON', heroUid: target, weaponId: weapon.id });
      };
      wrap.appendChild(slot);
    }
  }

  /** AC-107/108：满级头像在底栏左端（不占名字带），16px；≥56 档 20px */
  function paintDockAvatar(b: BattleState): void {
    const wrap = qs<HTMLElement>(root, '[data-k="dock-avatar"]')!;
    const size = metrics.p >= 56 ? DOCK_AVATAR_SIZE_WIDE : DOCK_AVATAR_SIZE;
    wrap.style.setProperty('--dock-avatar', `${size}px`);
    clear(wrap);
    const full = Object.values(b.heroes).filter((x) => x.star >= 5).sort((a, c) => a.uid - c.uid);
    if (full.length === 0) { wrap.classList.add('empty'); return; }
    wrap.classList.remove('empty');
    for (const hero of full.slice(0, 3)) {
      const cfg = ctx.heroesById.get(hero.heroId);
      if (!cfg) continue;
      const img = document.createElement('img');
      img.className = 'dock-avatar-img';
      img.src = avatarUri(cfg);
      img.alt = cfg.name;
      img.title = `${cfg.name} · 满级`;
      wrap.appendChild(img);
    }
  }

  /* ---------- 侧栏 ---------- */
  function paintCandidates(b: BattleState): void {
    const wrap = qs(root, '[data-k="candidates"]')!;
    const narrow = qs<HTMLElement>(root, '[data-k="narrow-cands"]')!;
    clear(wrap);
    clear(narrow);
    narrow.classList.toggle('has-cands', b.candidates.length > 0);
    // AC-06：相邻可成字高亮
    const candCells = new Set<string>(b.candidates.flatMap((c) => c.cells));
    for (const cell of qsa(cellsEl, '.cell')) cell.classList.toggle('cand-hl', candCells.has(cell.dataset.cell ?? ''));
    if (b.candidates.length === 0) {
      wrap.innerHTML = '<div class="hint">当前没有可成的字组。相邻格的字牌会按配方自动匹配。</div>';
      return;
    }
    const makeRow = (cand: BattleState['candidates'][number], compact: boolean): HTMLElement | null => {
      const cfg = ctx.heroesById.get(cand.heroId);
      if (!cfg) return null;
      const row = h('div', `candidate${compact ? ' compact' : ''}`);
      row.innerHTML = compact
        ? `<span class="cname">${esc(cfg.name)}</span><span class="stars">${'★'.repeat(cand.previewStar)}</span><span class="smalltext muted">将星 ${cand.previewStar} · ${TYPE_NAME[cfg.type]}</span><button class="btn small primary cand-btn" data-hero="${esc(cand.heroId)}">成</button>`
        : `<img src="${avatarUri(cfg)}" width="30" height="30" style="border-radius:50%"/><span class="grow"><span class="cname">${esc(cfg.name)}</span> <span class="stars">${'★'.repeat(cand.previewStar)}</span><br><span class="cchars">${esc(cfg.chars.join('·'))}</span><br><span class="smalltext muted">预计将星 ${cand.previewStar} · ${TYPE_NAME[cfg.type]}</span></span><button class="btn small primary cand-btn" data-hero="${esc(cand.heroId)}">成</button>`;
      row.onclick = () => dispatch({ type: 'CHOOSE_CANDIDATE', heroId: cand.heroId });
      qs<HTMLButtonElement>(row, '.cand-btn')!.onclick = (ev) => {
        ev.stopPropagation();
        dispatch({ type: 'CHOOSE_CANDIDATE', heroId: cand.heroId });
      };
      return row;
    };
    for (const cand of b.candidates) {
      const row = makeRow(cand, false);
      if (row) wrap.appendChild(row);
      // 窄窗（≤1279px）侧栏隐藏：同一候选与「成」入口渲染到阵台上方浮层（AC-88）
      const mini = makeRow(cand, true);
      if (mini) narrow.appendChild(mini);
    }
  }

  function paintHeroes(b: BattleState): void {
    const wrap = qs(root, '[data-k="heroes"]')!;
    clear(wrap);
    const heroes = Object.values(b.heroes);
    if (heroes.length === 0) { wrap.innerHTML = '<div class="hint">尚未成字。</div>'; return; }
    for (const hero of heroes) {
      const cfg = ctx.heroesById.get(hero.heroId);
      if (!cfg) continue;
      const w = hero.weaponId ? ctx.weaponsById.get(hero.weaponId) : null;
      const line = h('div', 'hero-line');
      line.innerHTML = `<span class="glyph" style="--type-color:${typeColor(cfg.type)}">${esc(cfg.glyph ?? '字')}</span><span class="info"><span class="hname">${esc(cfg.name)} ${'★'.repeat(hero.star)}</span><br><span class="hmeta" data-hero-meta="${hero.uid}">${TYPE_NAME[cfg.type]} · ${w ? esc(w.name) : '空手'} · 灵力 ${Math.floor(hero.energy)}</span></span>`;
      line.onclick = () => dispatch({ type: 'OPEN_HERO_DETAIL', heroUid: hero.uid });
      wrap.appendChild(line);
    }
  }

  function paintTileOps(b: BattleState): void {
    const wrap = qs(root, '[data-k="tileops"]')!;
    const narrow = qs(root, '[data-k="narrow-tileops"]')!;
    narrow.classList.toggle('hidden', selectedCell === null);
    clear(narrow);
    if (!selectedCell) { wrap.textContent = '点击阵台字牌可查看操作（字兵 / 素材）。'; return; }
    const tile = tileAt(b, selectedCell);
    if (!tile) { wrap.textContent = '该格没有字牌。'; return; }
    const soldier = isSoldierChar(ctx, level, tile.char);
    const detail = soldier
      ? `字兵 · 近战 · 射程 0.75 · 攻速 0.9/s · 单体物理 · 不可对空 · ATK ${ctx.soldiers.atkByLevel[Math.min(4, tile.level - 1)] ?? 12}`
      : '英雄字 · 合字素材（单独摆放不攻击；就地合并请回字匣）';
    const fp = feedProgress(tile.char, tile.level, tile.feedPoints ?? 0, 0);
    wrap.innerHTML = `<div class="row spread"><span>「${esc(tile.char)}」 L${tile.level}<br><span class="smalltext muted">${detail}</span><br><span class="smalltext muted">投喂进度 ${Math.round(fp.progress * 100)}%（${fp.total} 点）</span></span><span>${soldier ? '<button class="btn small" data-op="meltboard">就地熔兵 +3</button> ' : ''}<button class="btn small" data-op="feedall" ${tile.level >= 5 ? 'disabled' : ''}>一键投入</button> <button class="btn small" data-op="recall">取回</button></span></div>
      <div class="smalltext muted" style="margin-top:4px">拖同字到这张牌=投喂；异字=交换。${soldier ? '就地熔兵 +3 墨；字匣熔解 +6 墨。' : '熔解只能在字匣发起。'}</div>`;
    qs<HTMLButtonElement>(wrap, '[data-op="feedall"]')!.onclick = () => dispatch({ type: 'FEED_ALL', target: { kind: 'tile', tileId: tile.tileId } });
    qs<HTMLButtonElement>(wrap, '[data-op="recall"]')!.onclick = () => dispatch({ type: 'RECALL_TILE', cellKey: selectedCell! });
    const meltBtn = qs<HTMLButtonElement>(wrap, '[data-op="meltboard"]');
    if (meltBtn) {
      meltBtn.onclick = () => {
        if (!window.confirm(`就地熔兵：${tile.char} L${tile.level} → +3 墨；字匣熔解为 +6 墨`)) return;
        dispatch({ type: 'MELT_SOLDIER', tileId: tile.tileId });
        selectedCell = null;
        paintTileOps(game.battle!);
      };
    }
    narrow.innerHTML = wrap.innerHTML;
    qs<HTMLButtonElement>(narrow, '[data-op="feedall"]')!.onclick = () => dispatch({ type: 'FEED_ALL', target: { kind: 'tile', tileId: tile.tileId } });
    qs<HTMLButtonElement>(narrow, '[data-op="recall"]')!.onclick = () => dispatch({ type: 'RECALL_TILE', cellKey: selectedCell! });
    const meltNarrow = qs<HTMLButtonElement>(narrow, '[data-op="meltboard"]');
    if (meltNarrow) {
      meltNarrow.onclick = () => {
        if (!window.confirm(`就地熔兵：${tile.char} L${tile.level} → +3 墨；字匣熔解为 +6 墨`)) return;
        dispatch({ type: 'MELT_SOLDIER', tileId: tile.tileId });
        selectedCell = null;
        paintTileOps(game.battle!);
      };
    }
  }

  function paintInfo(b: BattleState): void {
    const wrap = qs(root, '[data-k="info"]')!;
    const eq = Object.values(b.heroes).filter((x) => x.weaponId).length;
    wrap.innerHTML = `击杀权重 ${b.killCount} · 祈字 ${b.drawsUsed} · 合字 ${b.stats.merges} · 升级 ${b.stats.upgrades}<br>携武英雄 ${eq}/${Object.keys(b.heroes).length} · 击杀 ${b.stats.kills} · 漏怪 ${b.stats.leaks}`;
  }

  /* ---------- HUD ---------- */
  function updateHud(b: BattleState): void {
    const qi = Math.max(0, b.qi);
    qs<HTMLElement>(root, '[data-k="qi"]')!.textContent = String(qi);
    qs<HTMLElement>(root, '[data-k="qibar"]')!.style.width = `${Math.min(100, (qi / 30) * 100)}%`;
    qs<HTMLElement>(root, '[data-k="wave"]')!.textContent = `第 ${Math.min(b.waveIndex, level.waveCount)} / ${level.waveCount} 波`;
    qs<HTMLElement>(root, '[data-k="gold"]')!.textContent = String(b.gold);
    qs<HTMLElement>(root, '[data-k="kills"]')!.textContent = String(b.stats.kills);
    qs<HTMLElement>(root, '[data-k="timer"]')!.textContent = fmtTime(b.stats.elapsedTicks);
    const charges = drawCharges(b.killCount, b.drawsUsed);
    qs<HTMLElement>(root, '[data-k="drawbadge"]')!.textContent = String(charges);
    qs<HTMLElement>(root, '[data-k="drawbadge"]')!.style.display = charges > 0 ? 'grid' : 'none';
    const expand = expandCost(level, b.expandStage);
    const expandBtn = qs<HTMLButtonElement>(root, '[data-act="expand"]')!;
    expandBtn.textContent = expand === null ? '扩建已满' : `扩建 ${expand}`;
    expandBtn.disabled = expand === null || b.gold < expand;
    qs<HTMLButtonElement>(root, '[data-act="emergency"]')!.disabled = b.emergencyDrawUsed >= 2 || b.gold < 60;
    qs<HTMLButtonElement>(root, '[data-act="shuffle"]')!.disabled = b.gold < 40 || b.hand.length === 0;
    qs<HTMLButtonElement>(root, '[data-act="melt"]')!.disabled = b.selectedTileId === null;
    qs<HTMLButtonElement>(root, '[data-act="recall"]')!.disabled = selectedCell === null;
    qs<HTMLButtonElement>(root, '[data-act="clearsel"]')!.disabled = b.matchSelection.length === 0;
    qs<HTMLButtonElement>(root, '[data-act="draw"]')!.disabled = charges <= 0;
    // v7：角标 `字兵 N · 空余 F`（禁止 /6、/4 与「字兵已满」）
    const occ = boardOccupancy(b, ctx, level);
    const sb = qs<HTMLElement>(root, '[data-k="soldierbadge"]')!;
    sb.textContent = occ.text;
    sb.classList.toggle('full', occ.tone === 'full');
    sb.classList.toggle('warn', occ.tone === 'warn');
    sb.title = `本关阵台上限 ${occ.capacity} 格，已开放 ${occ.open} 格`;
    const fullBanner = qs<HTMLElement>(root, '[data-k="board-full"]')!;
    fullBanner.classList.toggle('hidden', occ.tone !== 'full');
    const melt2 = qs<HTMLButtonElement>(fullBanner, '[data-act="melt-lowest-2"]');
    if (melt2) {
      melt2.classList.toggle('hidden', occ.soldiers === 0);
      melt2.textContent = '熔最低 2 兵';
    }
    const sbadge = qs<HTMLElement>(root, '[data-k="sealbadge"]')!;
    sbadge.textContent = `镇字 ${b.seals}/${ctx.seals.maxPerLevel}`;
    sbadge.classList.toggle('full', b.sealsEarned >= ctx.seals.maxPerLevel || b.sealUnlocked.length >= ctx.seals.maxPerLevel);
    const nearBtn = qs<HTMLButtonElement>(root, '[data-act="seal-near"]')!;
    nearBtn.disabled = b.seals <= 0 || sealCandidateCells(level, b).length === 0;
    const autoBtn = qs<HTMLButtonElement>(root, '[data-act="auto"]')!;
    autoBtn.classList.toggle('on', game.save.settings.autoSkill);
    const fxBtn = qs<HTMLButtonElement>(root, '[data-act="fx"]')!;
    fxBtn.classList.toggle('on', game.save.settings.effect === 'on');
    fxBtn.textContent = game.save.settings.effect === 'on' ? '效' : game.save.settings.effect === 'keyOnly' ? '关' : '无';
    qs<HTMLElement>(root, '[data-act="speed"]')!.textContent = `${game.speed}×`;
    qs<HTMLElement>(root, '[data-act="pause"]')!.textContent = paused ? '▶' : '⏸';
    const banner = b.phase === 'prep' ? `第 ${b.waveIndex} 波 · ${Math.ceil(b.prepTicksLeft / 30)}` : '';
    bannerEl.textContent = banner;
    bannerEl.classList.toggle('hidden', !banner);
  }

  /* ---------- 教程 ---------- */
  function updateTutorial(b: BattleState): void {
    if (level.index !== 1 || tutorialDismissed) { tutorialEl.classList.add('hidden'); return; }
    const hasHero = Object.keys(b.heroes).length > 0;
    const armed = Object.values(b.heroes).some((x) => x.weaponId);
    const placed = Object.values(b.cells).some((c) => c.content.kind === 'char');
    const step = !placed && !hasHero ? 1 : !hasHero ? 2 : !armed ? 3 : 4;
    const texts = [
      '普通字拖到阵台即成「字兵」自动攻击；英雄字要凑齐配方才能成将',
      '相邻字牌按配方连成英雄；2 字自动出按钮，3 字以上弹窗',
      '点击英雄 → 更换武器；弓可对空，空手 ATK ×0.5',
      '击杀累计 8 权重可「祈字」6 张；墨可扩建/洗牌/紧急祈字',
      '守住气运，击破末波 BOSS 即可通关',
    ];
    tutorialEl.classList.remove('hidden');
    tutorialEl.innerHTML = `<span class="step">引导 ${step}/5</span><span>${texts[step - 1]}</span><button class="btn small ghost" data-act="tut-close">关闭</button>`;
    qs<HTMLButtonElement>(tutorialEl, '[data-act="tut-close"]')!.onclick = () => { tutorialDismissed = true; tutorialEl.classList.add('hidden'); };
  }

  /* ---------- 按钮 ---------- */
  qs<HTMLButtonElement>(root, '[data-act="draw"]')!.onclick = () => dispatch({ type: 'DRAW' });
  qs<HTMLButtonElement>(root, '[data-act="emergency"]')!.onclick = () => dispatch({ type: 'EMERGENCY_DRAW' });
  qs<HTMLButtonElement>(root, '[data-act="shuffle"]')!.onclick = () => dispatch({ type: 'SHUFFLE_HAND' });
  qs<HTMLButtonElement>(root, '[data-act="expand"]')!.onclick = () => dispatch({ type: 'EXPAND_BOARD' });
  qs<HTMLButtonElement>(root, '[data-act="seal-near"]')!.onclick = () => dispatch({ type: 'UNLOCK_NEAREST' });
  qs<HTMLButtonElement>(root, '[data-act="melt-lowest-2"]')!.onclick = () => {
    const b = game.battle;
    if (!b) return;
    const occ = boardOccupancy(b, ctx, level);
    if (occ.soldiers === 0) return;
    if (!window.confirm('熔解等级最低的 2 个阵台字兵（不足 2 个则熔实际数量），每个 +3 墨。确定？')) return;
    dispatch({ type: 'MELT_LOWEST_SOLDIERS', count: 2 });
  };
  qs<HTMLButtonElement>(root, '[data-act="recall-hint"]')!.onclick = () => pushToast('点击阵台字兵 →「取回」放回字匣；字匣熔解 +6 墨', false);
  qs<HTMLButtonElement>(root, '[data-act="melt"]')!.onclick = () => {
    const b = game.battle;
    if (b?.selectedTileId != null) dispatch({ type: 'MELT_TILE', tileId: b.selectedTileId });
  };
  qs<HTMLButtonElement>(root, '[data-act="recall"]')!.onclick = () => {
    if (selectedCell) dispatch({ type: 'RECALL_TILE', cellKey: selectedCell });
  };
  qs<HTMLButtonElement>(root, '[data-act="clearsel"]')!.onclick = () => dispatch({ type: 'SET_MATCH_SELECTION', cells: [] });
  qs<HTMLButtonElement>(root, '[data-act="pause"]')!.onclick = () => { paused = !paused; onTogglePause(); updateHud(game.battle!); };
  qs<HTMLButtonElement>(root, '[data-act="speed"]')!.onclick = () => dispatch({ type: 'SET_SPEED', value: game.speed === 1 ? 2 : 1 });
  qs<HTMLButtonElement>(root, '[data-act="auto"]')!.onclick = () => dispatch({ type: 'SET_AUTO_SKILL', value: !game.save.settings.autoSkill });
  qs<HTMLButtonElement>(root, '[data-act="fx"]')!.onclick = () => {
    const cur = game.save.settings.effect;
    dispatch({ type: 'SET_EFFECT', value: cur === 'on' ? 'keyOnly' : cur === 'keyOnly' ? 'off' : 'on' });
  };
  qs<HTMLButtonElement>(root, '[data-act="retreat"]')!.onclick = () => {
    if (window.confirm('撤退将放弃本关进度，确定？')) dispatch({ type: 'GO_SELECT' });
  };

  /* ---------- 弹窗 ---------- */
  let lastModal = 'none';
  let lastModalUid: number | null = null;
  let lastModalSig = '';
  function paintModal(g: GameState): void {
    const uid = g.ui.detailHeroUid;
    const heroSig = uid != null ? (() => { const hh = g.battle?.heroes[uid]; return hh ? `${hh.weaponId ?? ''}:${hh.star}` : ''; })() : '';
    const sig = `${g.ui.modal}|${uid ?? ''}|${heroSig}|${g.battle?.candidates.map((c) => c.heroId).join(',') ?? ''}|${g.result ? '1' : '0'}`;
    if (sig === lastModalSig) return;
    lastModalSig = sig;
    qs(root, '.backdrop')?.remove();
    lastModal = g.ui.modal;
    lastModalUid = uid;
    if (g.ui.modal === 'none') return;
    const b = g.battle!;
    if (g.ui.modal === 'candidates') {
      const back = h('div', 'backdrop');
      const dlg = h('div', 'dialog narrow');
      dlg.innerHTML = `<h2>可成之字</h2><div class="sub">从连通字组中择一成形；成形后字牌消耗，格变英雄。</div>`;
      for (const cand of b.candidates) {
        const cfg = ctx.heroesById.get(cand.heroId);
        if (!cfg) continue;
        const row = h('div', 'candidate');
        row.innerHTML = `<img src="${avatarUri(cfg)}" width="36" height="36" style="border-radius:50%"/><span class="grow"><span class="cname">${esc(cfg.name)}</span> <span class="stars">${'★'.repeat(cand.previewStar)}</span><br><span class="cchars">${esc(cfg.chars.join('·'))} · ${TYPE_NAME[cfg.type]}</span></span>`;
        row.onclick = () => dispatch({ type: 'CHOOSE_CANDIDATE', heroId: cand.heroId });
        dlg.appendChild(row);
      }
      const close = h('button', 'btn ghost wide', '稍后再成');
      close.style.marginTop = '12px';
      close.onclick = () => dispatch({ type: 'CLOSE_MODAL' });
      dlg.appendChild(close);
      back.appendChild(dlg);
      back.onclick = (ev) => { if (ev.target === back) dispatch({ type: 'CLOSE_MODAL' }); };
      root.appendChild(back);
      return;
    }
    if ((g.ui.modal === 'heroDetail' || g.ui.modal === 'weaponPicker') && g.ui.detailHeroUid != null) {
      paintHeroDetail(g, b, g.ui.detailHeroUid);
      return;
    }
    if (g.ui.modal === 'result' && g.result) {
      const back = h('div', 'backdrop');
      const dlg = h('div', 'dialog narrow');
      const drop = g.result.firstClearWeaponId ? ctx.weaponsById.get(g.result.firstClearWeaponId) : null;
      const reward = drop
        ? `<div class="result-reward" data-k="reward">
            <div class="rr-label">首通奖励 · 获得武器</div>
            <div class="rr-card"><span class="rr-ico" data-weapon-icon="${esc(drop.id)}"></span>
              <span class="rr-meta"><b class="rr-name">${esc(drop.name)}</b><span class="rr-sub">${RARITY_LABEL[drop.rarity] ?? ''} · ${CLASS_LABEL[drop.weaponClass] ?? ''} · 攻击×${drop.atkMul}</span></span>
              <span class="rr-tag">已入库</span></div>
            <div class="rr-hint">已存入兵装库 · 下一关备战可直接携带</div>
          </div>`
        : `<div class="result-reward none" data-k="reward">
            <div class="rr-label">${g.result.firstClear ? '首通奖励' : '首通奖励（已领取）'}</div>
            <div class="rr-hint">${g.result.firstClear ? '可获取武器已全部到手 · 本关无新增' : '重复通关不掉落 · 每关首通必得 1 件未持有武器'}</div>
          </div>`;
      dlg.innerHTML = `<h2>关隘已镇</h2><div class="sub">第 ${level.index} 关 · ${esc(scene?.name ?? '')}</div>
        <div class="result-stars">${'★'.repeat(g.result.stars)}${'☆'.repeat(2 - g.result.stars)}</div>
        ${reward}
        <div class="result-rows">
          <div class="r"><span>击杀</span><b>${g.result.kills}</b></div>
          <div class="r"><span>气运</span><b>${b.qi}</b></div>
          <div class="r"><span>合成 / 升级</span><b>${g.result.merges} / ${g.result.upgrades}</b></div>
          <div class="r"><span>字兵击杀 / 伤害占比</span><b>${g.result.soldierKills} / ${b.stats.damageDealt > 0 ? Math.round((g.result.soldierDamage / b.stats.damageDealt) * 100) : 0}%</b></div>
          <div class="r"><span>漏怪</span><b>${g.result.leaks}</b></div>
          <div class="r"><span>祈字</span><b>${g.result.draws}</b></div>
          <div class="r"><span>用时</span><b>${fmtTime(g.result.durationTicks)}</b></div>
          <div class="r"><span>获得墨</span><b class="gold">${g.result.goldEarned}</b></div>
          ${g.result.unlockedLevel > level.index ? `<div class="r"><span>解锁关卡</span><b class="gold">第 ${g.result.unlockedLevel} 关</b></div>` : ''}
        </div>
        <div class="result-actions"><button class="btn ghost" data-act="to-select">返回选关</button><button class="btn" data-act="replay">再战</button><button class="btn primary" data-act="next">下一关</button></div>`;
      back.appendChild(dlg);
      root.appendChild(back);
      if (drop) mountIconIn(dlg, drop.id, 64);
      qs<HTMLButtonElement>(dlg, '[data-act="to-select"]')!.onclick = () => dispatch({ type: 'GO_SELECT' });
      qs<HTMLButtonElement>(dlg, '[data-act="replay"]')!.onclick = () => dispatch({ type: 'RESTART_LEVEL' });
      qs<HTMLButtonElement>(dlg, '[data-act="next"]')!.onclick = () => dispatch({ type: 'NEXT_LEVEL' });
      return;
    }
    if (g.ui.modal === 'defeat') {
      const back = h('div', 'backdrop');
      const dlg = h('div', 'dialog narrow');
      dlg.innerHTML = `<h2>气运已尽</h2><div class="sub">${b.bossLeaked ? '关底 BOSS 冲破山门，未能镇守。' : '妖潮冲破山门。'}调整阵型与武器后再战。</div>
        <div class="result-rows"><div class="r"><span>坚守波次</span><b>${b.waveIndex} / ${level.waveCount}</b></div><div class="r"><span>击杀</span><b>${b.stats.kills}</b></div><div class="r"><span>漏怪</span><b>${b.stats.leaks}</b></div></div>
        <div class="result-actions"><button class="btn ghost" data-act="to-select">返回选关</button><button class="btn primary" data-act="retry">再战</button></div>`;
      back.appendChild(dlg);
      root.appendChild(back);
      qs<HTMLButtonElement>(dlg, '[data-act="to-select"]')!.onclick = () => dispatch({ type: 'GO_SELECT' });
      qs<HTMLButtonElement>(dlg, '[data-act="retry"]')!.onclick = () => dispatch({ type: 'RESTART_LEVEL' });
    }
  }

  function paintHeroDetail(g: GameState, b: BattleState, uid: number): void {
    const hero = b.heroes[uid];
    if (!hero) return;
    const cfg = ctx.heroesById.get(hero.heroId)!;
    const typeDef = ctx.typesById.get(cfg.type)!;
    const weapon = hero.weaponId ? ctx.weaponsById.get(hero.weaponId) ?? null : null;
    const params = attackParamsOf(weapon, typeDef);
    const atk = atkFinal(cfg, typeDef, hero.star, weapon);
    // AC-12：占格 / 朝向 / 攻击格
    const pairCells = [...heroCells(hero)];
    const pairHoriz = pairCells.length < 2 || parseKey(pairCells[0]!).row === parseKey(pairCells[1]!).row;
    const atkCell = attackCellOf(b, ctx, level, hero);
    const back = h('div', 'backdrop');
    const dlg = h('div', 'dialog');
    const sp = starFromFeed(hero.bornStar ?? hero.star, hero.starPoints ?? 0);
    dlg.innerHTML = `
      <button class="btn small ghost dialog-close" data-act="close">关闭</button>
      <div class="hero-detail">
        <div class="big-avatar"><img src="${avatarUri(cfg)}" alt=""/><div class="star5-seal">${hero.star >= 5 ? '满' : '★' + hero.star}</div></div>
        <div>
          <h2>${esc(cfg.name)} <span class="smalltext muted">${RANK_NAME[cfg.rank]} · ${esc(cfg.myth)}</span></h2>
          <div class="sub">${TYPE_NAME[cfg.type]} · 配方 ${esc(cfg.chars.join(' + '))} · 将星 ${hero.star} / 5</div>
          <div class="stat-grid">
            <div class="stat-box"><div class="k">占格</div><div class="v">2 格（${pairHoriz ? '横' : '竖'}）</div></div>
            <div class="stat-box"><div class="k">朝向</div><div class="v">${pairHoriz ? '横排' : '竖排'}</div></div>
            <div class="stat-box"><div class="k">攻击格</div><div class="v">${esc(atkCell)}</div></div>
            <div class="stat-box"><div class="k">攻击力</div><div class="v">${atk.toFixed(1)}</div></div>
            <div class="stat-box"><div class="k">射程</div><div class="v">${params.range.toFixed(2)}</div></div>
            <div class="stat-box"><div class="k">攻速</div><div class="v">${params.atkSpeed.toFixed(2)} /s</div></div>
            <div class="stat-box"><div class="k">目标</div><div class="v">${params.targets.kind === 'single' ? '单体' : params.targets.kind === 'multi' ? `穿透 ${params.targets.count}` : params.targets.kind === 'splash' ? `溅射 ${params.targets.radius}` : `光环 ${params.targets.radius}`}</div></div>
            <div class="stat-box"><div class="k">伤害类型</div><div class="v">${params.damageType === 'phys' ? '物理' : '术法'}</div></div>
            <div class="stat-box"><div class="k">对空</div><div class="v">${params.antiAir ? '可' : '不可'}</div></div>
            <div class="stat-box"><div class="k">破甲</div><div class="v">${Math.round(effectiveArmorPen(typeDef, weapon) * 100)}%</div></div>
            <div class="stat-box"><div class="k">灵力</div><div class="v">${Math.floor(hero.energy)} / 100</div></div>
            <div class="stat-box"><div class="k">出手</div><div class="v">${hero.attackCount}</div></div>
          </div>
          <div class="smalltext muted">技能：${esc(cfg.skill.name)}（${cfg.skill.category === 'support' ? '辅助' : cfg.skill.category === 'control' ? '控制' : '伤害'}）· 倍率 ${cfg.skill.power}</div>
          ${cfg.bio ? `<div class="bio-block"><div class="bio-title">简介</div><p class="hero-bio">${esc(cfg.bio)}</p></div>` : ''}
          <div class="equip-slot" style="margin-top:12px">
            <span class="equip-ico" data-weapon-icon="${weapon ? esc(weapon.id) : ''}"></span>
            <span class="grow"><b>${weapon ? esc(weapon.name) : '空手'}</b><br><span class="smalltext muted">${weapon ? `${RARITY_LABEL[weapon.rarity] ?? ''} · ${CLASS_LABEL[weapon.weaponClass] ?? ''} · 攻击×${weapon.atkMul}` : 'ATK ×0.5，射程/攻速 ×0.8'}</span></span>
            <button class="btn small" data-act="equip">${weapon ? '更换' : '装备'}</button>
            ${weapon ? '<button class="btn small ghost" data-act="unequip">卸下</button>' : ''}
          </div>
          <button class="btn small" data-act="cast" style="margin-top:8px" ${hero.energy >= 100 ? '' : 'disabled'}>释放技能（灵力 ${Math.floor(hero.energy)}/100）</button>
          <div class="feed-panel" style="margin-top:10px">
            <div class="smalltext muted">投喂配方字：将星 ${hero.star}/5 · 进度 ${Math.round(sp.progress * 100)}%（已投 ${hero.starPoints ?? 0} 点）</div>
            <button class="btn small" data-act="feedall" style="margin-top:6px" ${hero.star >= 5 ? 'disabled' : ''}>一键投入配方字（${esc(cfg.chars.join('·'))}）</button>
          </div>
        </div>
      </div>`;
    back.appendChild(dlg);
    root.appendChild(back);
    if (weapon) mountIconIn(dlg, weapon.id, 32);
    back.onclick = (ev) => { if (ev.target === back) dispatch({ type: 'CLOSE_MODAL' }); };
    qs<HTMLButtonElement>(dlg, '[data-act="close"]')!.onclick = () => dispatch({ type: 'CLOSE_MODAL' });
    qs<HTMLButtonElement>(dlg, '[data-act="equip"]')!.onclick = () => dispatch({ type: 'OPEN_WEAPON_PICKER', heroUid: uid });
    qs<HTMLButtonElement>(dlg, '[data-act="unequip"]')?.addEventListener('click', () => dispatch({ type: 'UNEQUIP_WEAPON', heroUid: uid }));
    qs<HTMLButtonElement>(dlg, '[data-act="cast"]')?.addEventListener('click', () => dispatch({ type: 'CAST_SKILL', heroUid: uid }));
    qs<HTMLButtonElement>(dlg, '[data-act="feedall"]')?.addEventListener('click', () => dispatch({ type: 'FEED_ALL', target: { kind: 'hero', uid } }));
    if (g.ui.modal === 'weaponPicker') paintWeaponPicker(b, hero, cfg, typeDef.weaponClasses, dlg);
  }

  function paintWeaponPicker(b: BattleState, hero: HeroRuntime, cfg: { id: string; name: string }, classes: string[], dlg: HTMLElement): void {
    const holder = h('div');
    holder.innerHTML = `<h3 style="margin-top:18px;color:var(--gold-400)">选择携带武器</h3><div class="smalltext muted">可装武器类：${classes.map((c) => CLASS_LABEL[c] ?? c).join(' / ')}</div>`;
    const list = h('div', 'pick-list');
    const used = new Map<string, number>();
    for (const hh of Object.values(b.heroes)) if (hh.weaponId) used.set(hh.weaponId, hh.uid);
    for (const id of b.loadout.carried) {
      const w = ctx.weaponsById.get(id);
      if (!w) continue;
      const allowed = classes.includes(w.weaponClass)
        && (w.kind !== 'exclusive' || w.ownerHeroId === cfg.id)
        && (!used.has(id) || used.get(id) === hero.uid);
      const row = h('div', `pick${allowed ? '' : ' disabled'}`);
      row.title = `${weaponTooltip(ctx, w)}\n可装备：${usableTypesOf(ctx, w.weaponClass)}`;
      const owner = used.get(id);
      row.innerHTML = `<span class="pick-ico" data-weapon-icon="${esc(w.id)}"></span><span class="grow"><span class="wname">${esc(w.name)}</span><br><span class="wmeta ${'rarity-' + w.rarity}">${RARITY_LABEL[w.rarity]} · ${CLASS_LABEL[w.weaponClass]} ${owner && owner !== hero.uid ? '· 占用中' : ''}</span></span>`;
      mountIconIn(row, w.id, 24);
      if (allowed) row.onclick = () => dispatch({ type: 'EQUIP_WEAPON', heroUid: hero.uid, weaponId: id });
      list.appendChild(row);
    }
    if (b.loadout.carried.length === 0) list.innerHTML = '<div class="hint">本关未携带武器。</div>';
    holder.appendChild(list);
    const close = h('button', 'btn small ghost', '返回英雄');
    close.style.marginTop = '10px';
    close.onclick = () => dispatch({ type: 'OPEN_HERO_DETAIL', heroUid: hero.uid });
    holder.appendChild(close);
    dlg.appendChild(holder);
  }

  /* ---------- 动效（v7：三档 + 分池；命中描边/数字永不降级） ---------- */
  function consumeFx(b: BattleState): void {
    if (b.fx.length === 0) return;
    const events = b.fx.splice(0, b.fx.length);
    const now = performance.now();
    const tier = vfxState.tier;
    for (const ev of events) {
      // 命中反馈：任何档位都保留（AC-272）；命中池 48，超出丢最旧数字
      if (ev.kind === 'hit') {
        fx.push({ kind: 'hit', start: now, dur: 700, enemyUid: ev.enemyUid, amount: ev.amount, crit: ev.crit, pool: 'hit' });
        continue;
      }
      // 武器表现：独立层 + 分池（飞行 24 / 近战 16）
      if (ev.kind === 'weaponAttack') {
        if (tier !== 'off') vfx.spawnWeapon(now, ev);
        continue;
      }
      if (ev.kind === 'meltBoard') {
        if (tier !== 'off') fx.push({ kind: 'meltBoard', start: now, dur: 520, cell: cellCenterPx(ev.cellKey), glyph: ev.char });
        continue;
      }
      if (tier === 'off') continue;
      if (tier === 'low' && ev.kind !== 'skill' && ev.kind !== 'merge' && ev.kind !== 'starUp' && ev.kind !== 'sealUnlock' && ev.kind !== 'sealGain' && ev.kind !== 'tileUp') continue;
      if (ev.kind === 'radical') {
        const hero = b.heroes[ev.heroUid];
        const enemy = b.enemies.find((e) => e.uid === ev.toEnemyUid);
        if (!hero) continue;
        const heroPos = cellCenterPx(hero.cellKey);
        const to = enemy ? enemyPx(enemy) : heroPos;
        // 英雄偏旁池 12（与字兵偏旁、武器飞行体互不挤占）
        if (fx.filter((x) => x.kind === 'radical' && x.pool === 'hero').length >= VFX_HERO_RADICAL_POOL) continue;
        const split = hero.star >= 5 && tier === 'high';
        fx.push({ kind: 'radical', start: now, dur: 270, glyph: ev.glyph, from: heroPos, to, crit: ev.crit, split, variant: ev.variant, pool: 'hero' });
      } else if (ev.kind === 'soldierRadical') {
        const enemy = b.enemies.find((e) => e.uid === ev.toEnemyUid);
        const from = cellCenterPx(ev.cellKey);
        const to = enemy ? enemyPx(enemy) : from;
        // 字兵偏旁池 12（56 兵同屏时超出仅描边+数字，AC-273）
        if (fx.filter((x) => x.kind === 'radical' && x.pool === 'soldier').length < VFX_SOLDIER_RADICAL_POOL) {
          fx.push({ kind: 'radical', start: now, dur: 270, glyph: ev.glyph, from, to, crit: false, split: false, variant: 'single', pool: 'soldier' });
        }
      } else if (ev.kind === 'sealGain') {
        pushToast('获得 1 个镇字', false);
      } else if (ev.kind === 'sealUnlock') {
        fx.push({ kind: 'sealUnlock', start: now, dur: 450, cell: cellCenterPx(ev.cellKey) });
      } else if (ev.kind === 'swing') {
        const hero = b.heroes[ev.heroUid];
        if (hero) fx.push({ kind: 'swing', start: now, dur: 180, cell: cellCenterPx(hero.cellKey) });
      } else if (ev.kind === 'skill') {
        const hero = b.heroes[ev.heroUid];
        if (hero) fx.push({ kind: 'skill', start: now, dur: 600, cell: cellCenterPx(hero.cellKey) });
      } else if (ev.kind === 'merge') {
        const cell = ev.cells[0] ? parseKey(ev.cells[0]) : { col: 0, row: 0 };
        const o = cellOrigin(cell.col, cell.row, metrics);
        fx.push({ kind: 'merge', start: now, dur: 600, cell: { x: o.x + metrics.b / 2, y: o.y + metrics.b / 2 } });
      } else if (ev.kind === 'starUp') {
        const hero = b.heroes[ev.heroUid];
        if (hero) fx.push({ kind: 'starUp', start: now, dur: 600, cell: cellCenterPx(hero.cellKey) });
      }
    }
    // 命中池 48：只丢最旧数字，不丢描边（同一实例两条一起退，属可接受简化）
    const hitFx = fx.filter((x) => x.kind === 'hit');
    if (hitFx.length > VFX_HIT_POOL) {
      let drop = hitFx.length - VFX_HIT_POOL;
      for (let i = 0; i < fx.length && drop > 0; i++) {
        if (fx[i]!.kind === 'hit') { fx.splice(i, 1); i -= 1; drop -= 1; }
      }
    }
    while (fx.length > 140) fx.shift();
    void consumedFx;
  }

  function cellCenterPx(key: CellKey): { x: number; y: number } {
    const { col, row } = parseKey(key);
    const o = cellOrigin(col, row, metrics);
    return { x: o.x + metrics.b / 2, y: o.y + metrics.b / 2 };
  }

  function enemyPx(e: EnemyRuntime): { x: number; y: number } {
    const p = pointAtS(level.route.points, e.s);
    const px = routePx(p);
    return { x: px.x, y: px.y - (e.airborne ? 0.18 : 0) * cellSize };
  }

  /* ---------- 敌人悬停浮层（AC-91：类型可见） ---------- */
  const tipEl = qs<HTMLElement>(root, '.enemy-tip')!;
  let pointerPos: { x: number; y: number } | null = null;
  board.addEventListener('pointermove', (ev) => {
    const r = board.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    pointerPos = {
      x: (ev.clientX - r.left) * (board.clientWidth / r.width),
      y: (ev.clientY - r.top) * (board.clientHeight / r.height),
    };
  });
  board.addEventListener('pointerleave', () => {
    pointerPos = null;
    tipEl.classList.add('hidden');
  });

  function paintEnemyTip(b: BattleState): void {
    if (!pointerPos) { tipEl.classList.add('hidden'); return; }
    let best: EnemyRuntime | null = null;
    let bestD = cellSize * 0.62;
    for (const e of b.enemies) {
      if (!e.alive) continue;
      const p = enemyPx(e);
      const d = Math.hypot(p.x - pointerPos.x, p.y - pointerPos.y);
      if (d < bestD) { bestD = d; best = e; }
    }
    if (!best) { tipEl.classList.add('hidden'); return; }
    const cfg = ctx.enemiesById.get(best.enemyId);
    if (!cfg) { tipEl.classList.add('hidden'); return; }
    const tier = best.tier === 'boss' ? 'BOSS' : '敌方';
    tipEl.textContent = `${cfg.name} · ${TYPE_NAME[best.type]} · ${tier} · 气血 ${Math.max(0, Math.ceil(best.hp))}/${Math.ceil(best.maxHp)} · 护甲 ${Math.round(best.def)} · 法抗 ${Math.round(best.res)}`;
    tipEl.classList.remove('hidden');
    const left = Math.min(board.clientWidth + board.offsetLeft - 220, Math.max(board.offsetLeft, board.offsetLeft + pointerPos.x + 16));
    tipEl.style.left = `${left}px`;
    tipEl.style.top = `${board.offsetTop + pointerPos.y + 18}px`;
  }

  function draw(now: number): void {
    // v7：FPS 滑动平均（最近 60 帧）→ 三档滞回；只改视图状态，不碰逻辑
    const dtMs = lastDrawAt > 0 ? Math.max(1, Math.min(50, now - lastDrawAt)) : 16;
    lastDrawAt = now;
    fpsAccum.push(dtMs);
    if (fpsAccum.length > 60) fpsAccum.shift();
    const avgDt = fpsAccum.reduce((a, b) => a + b, 0) / fpsAccum.length;
    vfxState = nextVfxState(vfxState, { fps: 1000 / Math.max(1, avgDt), dtMs }, game.save.settings.effect, reducedMotion);
    vfx.setTier(vfxState.tier);
    const ge = enemyCanvas.getContext('2d')!;
    let g = ge;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, enemyCanvas.width, enemyCanvas.height);
    const b = game.battle;
    if (!b) return;

    // 敌人：一律文字名号（1px 描边、无圆点/色块，AC-36）；类型与血量见悬停浮层（AC-91）
    for (const e of b.enemies) {
      if (!e.alive) continue;
      const cfg = ctx.enemiesById.get(e.enemyId);
      if (!cfg) continue;
      const rawP = enemyPx(e);
      // 贴边时把名号/血条夹在阵台内，避免被裁切
      const margin = cellSize * 0.45;
      const p = {
        x: Math.min(metrics.boardW - margin, Math.max(margin, rawP.x)),
        y: Math.min(metrics.boardH - cellSize * 0.3, Math.max(cellSize * 0.42, rawP.y)),
      };
      const isBoss = e.tier === 'boss';
      const isGeneral = e.tier === 'general';
      const tierColor = isBoss ? '#e2735c' : isGeneral ? '#e7c25c' : '#f6f0e1';
      if (e.airborne) {
        g.fillStyle = 'rgba(0,0,0,.28)';
        g.beginPath();
        g.ellipse(p.x, p.y + cellSize * 0.24, cellSize * 0.14, cellSize * 0.05, 0, 0, Math.PI * 2);
        g.fill();
      }
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      if (isBoss) {
        const chars = [...cfg.name];
        const perRow = Math.min(4, chars.length);
        const w = cellSize * 0.17;
        g.font = `700 ${Math.round(cellSize * 0.17)}px STKaiti, KaiTi, serif`;
        chars.forEach((ch, i) => {
          const row = Math.floor(i / perRow);
          const col = i % perRow;
          const x = p.x + (col - (perRow - 1) / 2) * w;
          const y = p.y + (row - (chars.length > perRow ? 0.5 : 0)) * w;
          g.lineWidth = 1;
          g.strokeStyle = 'rgba(10,17,19,.95)';
          g.strokeText(ch, x, y);
          g.fillStyle = tierColor;
          g.fillText(ch, x, y);
        });
      } else {
        const name = cfg.name;
        const size = enemyFontSize(cellSize);
        g.font = `700 ${Math.round(size)}px STKaiti, KaiTi, serif`;
        g.lineWidth = 1;
        g.strokeStyle = 'rgba(10,17,19,.95)';
        g.strokeText(name, p.x, p.y + 1);
        g.fillStyle = tierColor;
        g.fillText(name, p.x, p.y + 1);
      }
      // 状态：以文字下方短线表达（不用圆环）
      const stun = e.effects.some((x) => x.kind === 'stun' || x.kind === 'root');
      const slow = e.effects.some((x) => x.kind === 'slow');
      if (stun || slow) {
        g.lineWidth = 2;
        g.strokeStyle = stun ? 'rgba(201,162,39,.9)' : 'rgba(79,163,166,.85)';
        g.beginPath();
        g.moveTo(p.x - cellSize * 0.16, p.y + cellSize * 0.24);
        g.lineTo(p.x + cellSize * 0.16, p.y + cellSize * 0.24);
        g.stroke();
      }
      // 血条
      const barW = cellSize * 0.9;
      const barX = p.x - barW / 2;
      const barY = p.y - cellSize * 0.34 - (isBoss ? 6 : 2);
      g.fillStyle = 'rgba(0,0,0,.6)';
      g.fillRect(barX, barY, barW, 3);
      g.fillStyle = isBoss ? '#d7654e' : '#5fa37a';
      g.fillRect(barX, barY, Math.max(0, barW * Math.min(1, e.hp / e.maxHp)), 3);
    }
    paintEnemyTip(b);

    // FX：按契约分层（偏旁 z5 / 武器 z6 / 命中 z7），不再与敌人同画布
    const gr = radicalCanvas.getContext('2d')!;
    const gw = fxCanvas.getContext('2d')!;
    const gh = hitCanvas.getContext('2d')!;
    for (const [cv, cx] of [[radicalCanvas, gr], [fxCanvas, gw], [hitCanvas, gh]] as const) {
      cx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cx.clearRect(0, 0, cv.width, cv.height);
    }
    for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i]!;
      g = f.kind === 'hit' ? gh : gr;
      const rawT = (now - f.start) / f.dur;
      if (rawT >= 1) { fx.splice(i, 1); continue; }
      const t = Math.max(0, rawT);
      if (f.kind === 'radical' && f.from && f.to && f.glyph) {
        const ease = 1 - Math.pow(1 - t, 3);
        const x = f.from.x + (f.to.x - f.from.x) * ease;
        const y = f.from.y + (f.to.y - f.from.y) * ease - Math.sin(t * Math.PI) * cellSize * 0.35;
        const size = cellSize * (f.crit ? 0.65 : 0.5);
        g.font = `${Math.round(size)}px STKaiti, KaiTi, serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.globalAlpha = 1 - t * 0.3;
        g.fillStyle = f.crit ? '#c2452f' : '#f6f0e1';
        if (f.variant === 'pierce') {
          // 穿透：笔画条横向拉长（判定仍逐个结算）
          g.save();
          g.translate(x, y);
          g.scale(1.45, 0.85);
          g.fillText(f.glyph, 0, 0);
          g.restore();
        } else if (f.variant === 'splash' && t > 0.5) {
          // 溅射：命中后炸开 3 片同偏旁碎片
          const sp = (t - 0.5) * 2;
          for (let k = -1; k <= 1; k += 1) {
            const ang = k * 0.9 - Math.PI / 2;
            g.globalAlpha = Math.max(0, (1 - t) * 0.9);
            g.fillText(f.glyph, x + Math.cos(ang) * size * 0.9 * sp, y + Math.sin(ang) * size * 0.9 * sp);
          }
          g.globalAlpha = 1 - t * 0.3;
          g.fillText(f.glyph, x, y);
        } else if (f.split) {
          // L5.5 偏旁动效：左右两半分离飞行（不参与判定）
          g.save();
          g.beginPath();
          g.rect(x - size, y - size, size * 0.55, size * 2);
          g.clip();
          g.fillText(f.glyph, x + t * size * 0.12, y);
          g.restore();
          g.save();
          g.beginPath();
          g.rect(x + size * 0.06, y - size, size, size * 2);
          g.clip();
          g.fillText(f.glyph, x - t * size * 0.12, y);
          g.restore();
        } else {
          g.fillText(f.glyph, x, y);
        }
        g.globalAlpha = 1;
      } else if (f.kind === 'hit' && f.enemyUid != null) {
        const e = b.enemies.find((x) => x.uid === f.enemyUid);
        const p = e ? enemyPx(e) : { x: 0, y: 0 };
        g.font = `${Math.round(cellSize * (f.crit ? 0.36 : 0.28))}px Georgia, serif`;
        g.textAlign = 'center';
        g.globalAlpha = 1 - t;
        g.fillStyle = f.crit ? '#e7c25c' : '#f6f0e1';
        g.fillText(`-${Math.round(f.amount ?? 0)}`, p.x, p.y - cellSize * 0.35 - t * cellSize * 0.6);
        g.globalAlpha = 1;
      } else if (f.kind === 'swing' && f.cell) {
        g.strokeStyle = `rgba(201,162,39,${0.7 * (1 - t)})`;
        g.lineWidth = 2;
        g.beginPath();
        g.arc(f.cell.x, f.cell.y, Math.max(0, cellSize * (0.3 + t * 0.4)), -0.7, 0.7);
        g.stroke();
      } else if (f.kind === 'skill' && f.cell) {
        g.strokeStyle = `rgba(79,163,166,${0.9 * (1 - t)})`;
        g.lineWidth = 3;
        g.beginPath();
        g.arc(f.cell.x, f.cell.y, Math.max(0, cellSize * (0.5 + t * 2)), 0, Math.PI * 2);
        g.stroke();
      } else if (f.kind === 'merge' && f.cell) {
        g.strokeStyle = `rgba(201,162,39,${0.9 * (1 - t)})`;
        g.lineWidth = 3;
        g.beginPath();
        g.arc(f.cell.x, f.cell.y, Math.max(0, cellSize * (0.3 + t * 1.4)), 0, Math.PI * 2);
        g.stroke();
      } else if (f.kind === 'starUp' && f.cell) {
        g.fillStyle = `rgba(231,194,92,${1 - t})`;
        g.font = `${Math.round(cellSize * 0.5)}px STKaiti, KaiTi, serif`;
        g.textAlign = 'center';
        g.fillText('印', f.cell.x, f.cell.y - t * cellSize);
      } else if (f.kind === 'sealUnlock' && f.cell) {
        // 金色弧箭头 + 泥金扩散（一次性 0.45s，不阻塞操作）
        g.strokeStyle = `rgba(201,162,39,${0.9 * (1 - t)})`;
        g.lineWidth = 3;
        g.beginPath();
        g.arc(f.cell.x, f.cell.y, Math.max(0, cellSize * (0.25 + t * 1.1)), -Math.PI * 0.85, Math.PI * 0.15);
        g.stroke();
        g.fillStyle = `rgba(201,162,39,${0.95 * (1 - t)})`;
        g.beginPath();
        const ang = -Math.PI * 0.85;
        const rr = cellSize * (0.25 + t * 1.1);
        g.arc(f.cell.x + Math.cos(ang) * rr, f.cell.y + Math.sin(ang) * rr, cellSize * 0.07, 0, Math.PI * 2);
        g.fill();
      } else if (f.kind === 'meltBoard' && f.cell) {
        // 就地熔兵：+3 墨上浮（纯视觉，不改变结算）
        g.fillStyle = `rgba(231,194,92,${0.95 * (1 - t)})`;
        g.font = `${Math.round(cellSize * 0.34)}px STKaiti, KaiTi, serif`;
        g.textAlign = 'center';
        g.fillText('+3', f.cell.x, f.cell.y - t * cellSize * 0.7);
        g.strokeStyle = `rgba(201,162,39,${0.7 * (1 - t)})`;
        g.lineWidth = 2;
        g.beginPath();
        g.arc(f.cell.x, f.cell.y, cellSize * (0.2 + t * 0.3), 0, Math.PI * 2);
        g.stroke();
      }
    }
    // 武器层（z6）：七类动作/弹道，独立分池；只读快照
    vfx.draw(gw, now, {
      cellCenter: (key) => cellCenterPx(key),
      enemyPoint: (s) => routePx(pointAtS(level.route.points, s)),
      cellSize,
    });
  }

  /* ---------- 更新 ---------- */
  function update(g: GameState): void {
    const b = g.battle;
    if (!b) return;
    game = g;
    const sig = boardSignature(b);
    if (sig !== lastBoardSig) { lastBoardSig = sig; rebuildTokens(b); }
    const handSig = b.hand.map((t) => `${t.tileId}:${t.char}:${t.level}`).join(',') + `|${b.selectedTileId}`;
    if (handSig !== lastHandSig) { lastHandSig = handSig; rebuildHand(b); }
    if (b.pendingMerge && g.ui.modal === 'none' && !showCandidatesModal) showCandidatesModal = true;
    if (!b.pendingMerge) showCandidatesModal = false;
    const candSig = b.candidates.map((c) => `${c.heroId}:${c.cells.join('/')}:${c.previewStar}`).join('|');
    if (candSig !== lastCandSig) { lastCandSig = candSig; paintCandidates(b); }
    const heroSig = Object.values(b.heroes).map((x) => `${x.uid}:${x.star}:${x.weaponId ?? ''}:${heroCells(x).join('/')}`).join('|');
    if (heroSig !== lastHeroSig) { lastHeroSig = heroSig; paintHeroes(b); }
    const dockSig = Object.values(b.heroes).filter((x) => x.star >= 5).map((x) => x.uid).join(',') + `|${metrics.p}`;
    if (dockSig !== lastDockSig) { lastDockSig = dockSig; paintDockAvatar(b); }
    const rackSig = b.loadout.carried.join(',') + '|' + Object.values(b.heroes).map((x) => `${x.uid}:${x.weaponId ?? ''}`).join(',');
    if (rackSig !== lastRackSig) { lastRackSig = rackSig; rebuildRack(b); }
    for (const el of qsa<HTMLElement>(root, '[data-hero-meta]')) {
      const hh = b.heroes[Number(el.dataset.heroMeta)];
      if (!hh) continue;
      const cfg2 = ctx.heroesById.get(hh.heroId);
      const w2 = hh.weaponId ? ctx.weaponsById.get(hh.weaponId) : null;
      if (cfg2) el.textContent = `${TYPE_NAME[cfg2.type]} · ${w2 ? w2.name : '空手'} · 灵力 ${Math.floor(hh.energy)}`;
    }
    paintInfo(b);
    const opSig = `${selectedCell ?? ''}|${selectedCell ? tileAt(b, selectedCell)?.level ?? 0 : 0}`;
    if (opSig !== lastOpSig) { lastOpSig = opSig; paintTileOps(b); }
    updateHud(b);
    updateTutorial(b);
    refreshCellLock(b);
    for (const el of qsa<HTMLElement>(tokensEl, '[data-energy]')) {
      const uid = Number(el.dataset.energy);
      const hero = b.heroes[uid];
      if (hero) {
        const bar = el.firstElementChild as HTMLElement | null;
        if (bar) bar.style.width = `${Math.min(100, hero.energy)}%`;
      }
    }
    consumeFx(b);
    library.update(g);
    roster.update(g);
    paintModal(g);
    // 错误提示
    if (b.lastReject) {
      const key = `${b.tick}:${b.lastReject.code}`;
      if (key !== lastRejectKey) {
        lastRejectKey = key;
        pushToast(b.lastReject.message, true);
      }
      b.lastReject = null;
    }
    if (g.ui.toast && Date.now() > g.ui.toast.untilTick) g.ui.toast = null;
    if (g.ui.toast && g.ui.toast.text !== lastToastText) { lastToastText = g.ui.toast.text; pushToast(g.ui.toast.text, false); }
  }

  let lastRejectKey = '';
  let lastToastText = '';
  let lastCandSig = '';
  let lastHeroSig = '';
  let lastOpSig = '';
  function pushToast(text: string, bad: boolean): void {
    if (!text) return;
    const el = h('div', `toast${bad ? ' bad' : ''}`, text);
    toastEl.appendChild(el);
    setTimeout(() => el.remove(), 2200);
    while (toastEl.children.length > 3) toastEl.firstElementChild?.remove();
  }

  // 初次布局
  const roster = mountHeroRoster({
    root,
    ctx,
    onOpenChange(open) {
      if (open) library.close();
      const body = qs<HTMLElement>(root, '[data-k="side-body"]');
      if (body) body.classList.toggle('hidden', open && libraryHostOf(window.innerWidth) === 'side');
    },
  });
  const library = mountCharLibrary({
    root,
    ctx,
    levelId: level.id,
    onOpenChange(open) {
      if (open) roster.close();
      // ≥1280：面板在侧栏内替换原四段；<1280：浮层不遮字匣
      const body = qs<HTMLElement>(root, '[data-k="side-body"]');
      if (body) body.classList.toggle('hidden', open && libraryHostOf(window.innerWidth) === 'side');
    },
  });
  for (const btn of qsa<HTMLButtonElement>(root, '[data-act="library"]')) {
    btn.addEventListener('click', () => library.toggle());
  }
  for (const btn of qsa<HTMLButtonElement>(root, '[data-act="heroes"]')) {
    btn.addEventListener('click', () => roster.toggle());
  }
  const ro = new ResizeObserver(() => { layout(); lastBoardSig = ''; });
  ro.observe(stage);
  layout();
  update(game);

  return {
    update,
    draw,
    togglePause() { paused = !paused; updateHud(game.battle!); },
    handleLibraryKey(ev: KeyboardEvent) { return roster.handleKey(ev) || library.handleKey(ev); },
    get paused() { return paused; },
    get levelId() { return level.id; },
  };
}

const TYPE_ORDER_SMALL = ['melee', 'ranged', 'pierce', 'caster', 'guard', 'support'];
function typeIconStyleSmall(typeId: string): string {
  const i = Math.max(0, TYPE_ORDER_SMALL.indexOf(typeId));
  return `background-position: -${i * 12}px 0;`;
}

const ELEMENT_COLOR: Record<string, string> = {
  金: '#D9C36A', 木: '#6FA37A', 水: '#4FA3A6', 火: '#C2452F', 土: '#A98A6A',
};
