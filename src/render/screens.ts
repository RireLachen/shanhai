/** 主菜单 / 选关 / 备战 / 图鉴 */
import type { Action, GameState, HeroConfig, LevelConfig, WeaponConfig } from '../config/types';
import type { GameContext } from '../config/index';
import { clear, h, qsa, qs, on, stars } from './dom';
import { avatarUri, RANK_NAME, sceneBg, TYPE_NAME, typeColor, typeIconStyle } from './svg';
import { mountWeaponIcon } from './weaponIcon';
import { CLASS_LABEL, RARITY_LABEL, usableTypesOf, weaponTooltip, sampleOfLevel } from './labels';
import { LOADOUT_MAX } from '../rules/loadout';

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] ?? c));

export function screenRoot(): HTMLElement {
  const app = document.getElementById('app')!;
  clear(app);
  const root = h('div', 'screen');
  app.appendChild(root);
  return root;
}

/* ---------------- 主菜单 ---------------- */

export function renderMenu(root: HTMLElement, game: GameState, ctx: GameContext, dispatch: (a: Action) => void): void {
  const wrap = h('div', 'menu');
  const heroScene = ctx.scenes[8] ?? ctx.scenes[0];
  if (heroScene) wrap.style.background = `linear-gradient(180deg, rgba(7,12,14,.55), rgba(7,12,14,.86)), url('./${heroScene.variants[1]?.bgImage1280 ?? heroScene.variants[0]?.bgImage1280 ?? ''}') center/cover`;
  wrap.innerHTML = `
    <div class="menu-inner">
      <div class="title-seal"><div class="seal">镇</div><div><div class="title-main">字镇山海</div><div class="title-sub">连 字 成 神</div></div></div>
      <div class="menu-btns">
        <button class="btn primary" data-act="start">开始征战</button>
        <button class="btn" data-act="codex">山海图鉴</button>
        <button class="btn ghost" data-act="effect">动效：${game.save.settings.effect === 'on' ? '开' : game.save.settings.effect === 'keyOnly' ? '仅关键' : '关'}</button>
        <button class="btn ghost" data-act="reset">重置存档</button>
      </div>
      <div class="smalltext muted">已通关 ${game.save.clearedLevels.length} / 20 · 英雄 ${game.save.obtainedHeroes.length} / 100 · 武器 ${game.save.ownedWeapons.length} / ${ctx.weapons.length}</div>
    </div>
    <div class="menu-foot">v5 · 纯前端 · 字牌塔防 · 无音频</div>`;
  root.appendChild(wrap);
  qs<HTMLButtonElement>(wrap, '[data-act="start"]')!.onclick = () => dispatch({ type: 'GO_SELECT' });
  qs<HTMLButtonElement>(wrap, '[data-act="codex"]')!.onclick = () => dispatch({ type: 'GO_CODEX' });
  qs<HTMLButtonElement>(wrap, '[data-act="effect"]')!.onclick = () => {
    const next = game.save.settings.effect === 'on' ? 'keyOnly' : game.save.settings.effect === 'keyOnly' ? 'off' : 'on';
    dispatch({ type: 'SET_EFFECT', value: next });
    renderMenu(root, { ...game, save: { ...game.save, settings: { ...game.save.settings, effect: next } } }, ctx, dispatch);
  };
  qs<HTMLButtonElement>(wrap, '[data-act="reset"]')!.onclick = () => {
    if (!window.confirm('重置将清空全部通关进度与收集，确定？')) return;
    dispatch({ type: 'TOAST', text: '存档已重置', ticks: 120 });
    dispatch({ type: 'RESET_SAVE' });
  };
}

/* ---------------- 选关 ---------------- */

const CHAPTER_NAMES = ['洪荒', '山海', '封神', '西游', '天庭幽冥'];
const CHAPTER_SCENES = ['荒村野渡', '九幽毒泽', '封神劫火', '东海龙宫', '天庭云阙'];

export function renderSelect(root: HTMLElement, game: GameState, ctx: GameContext, dispatch: (a: Action) => void): void {
  let tab = Number(localStorage.getItem('zss.selectTab') ?? '1') || 1;
  const bar = h('div', 'topbar');
  bar.innerHTML = `<button class="btn small ghost" data-act="back">返回</button><h1>选择关卡</h1><div class="spacer"></div><span class="smalltext muted">已解锁至第 ${game.save.unlockedLevels} 关</span>`;
  root.appendChild(bar);
  const tabs = h('div', 'chapter-tabs');
  root.appendChild(tabs);
  const body = h('div', 'grow scroll');
  root.appendChild(body);

  const paint = (): void => {
    clear(tabs);
    for (let c = 1; c <= 5; c++) {
      const t = h('button', `chapter-tab${c === tab ? ' active' : ''}`, `第${'一二三四五'[c - 1]}章 · ${CHAPTER_NAMES[c - 1]}`);
      t.onclick = () => { tab = c; localStorage.setItem('zss.selectTab', String(c)); paint(); };
      tabs.appendChild(t);
    }
    clear(body);
    const block = h('div', 'chapter-block active');
    const head = h('div', 'chapter-head', `${CHAPTER_SCENES[tab - 1]} · 四关`);
    block.appendChild(head);
    const grid = h('div', 'level-grid');
    for (const level of ctx.levels.filter((l) => l.chapter === tab)) {
      const scene = ctx.scenesById.get(level.sceneId);
      const boss = ctx.enemiesById.get(level.bossId);
      const locked = level.index > game.save.unlockedLevels;
      const st = game.save.levelStars[level.id] ?? 0;
      const card = h('div', `level-card${locked ? ' locked' : ''}`);
      card.innerHTML = `
        <div class="thumb" style="background-image:url('${sceneBg(scene, level.variant)}')"></div>
        <div class="veil"></div>
        <div class="meta">
          <div class="idx">第 ${level.index} 关 · ${level.chapter} 章</div>
          <div class="name">${esc(scene?.name ?? level.chartName)}</div>
          <div class="boss">关底：${esc(boss?.name ?? '未知')} · ${level.variant === 'A' ? '甲' : '乙'}景</div>
          <div class="row smalltext muted"><span>${level.grid.cols}×${level.grid.rows}</span><span>容量 ${level.capacity}</span><span>${level.waveCount} 波</span></div>
        </div>
        <div class="stars">${st ? '★'.repeat(st) : ''}</div>
        ${locked ? '<div class="lockmark">锁</div>' : ''}`;
      card.onclick = () => { if (!locked) dispatch({ type: 'OPEN_LOADOUT', levelId: level.id }); };
      grid.appendChild(card);
    }
    block.appendChild(grid);
    body.appendChild(block);
  };
  paint();
  qs<HTMLButtonElement>(bar, '[data-act="back"]')!.onclick = () => dispatch({ type: 'GO_MENU' });
}

/* ---------------- 备战 ---------------- */

export function renderLoadout(root: HTMLElement, game: GameState, ctx: GameContext, dispatch: (a: Action) => void): void {
  const level = ctx.levelsById.get(game.loadoutLevelId ?? '');
  if (!level) { dispatch({ type: 'GO_SELECT' }); return; }
  const heroes = sampleOfLevel(ctx, game.save, level);
  const carried = game.loadoutDraft.filter((id) => game.save.ownedWeapons.includes(id)).slice(0, LOADOUT_MAX);
  const preload = game.loadoutPreload ?? {};
  const preloadCount = Object.keys(preload).length;
  const scene = ctx.scenesById.get(level.sceneId);

  const bar = h('div', 'topbar');
  bar.innerHTML = `<button class="btn small ghost" data-act="back">返回</button><h1>备战 · 第 ${level.index} 关 ${esc(scene?.name ?? '')}</h1><div class="spacer"></div><span class="smalltext muted">携带 ${carried.length} / ${LOADOUT_MAX}</span><span class="preload-summary">已预装 <b>${preloadCount}</b>/10 <button class="btn small ghost" data-act="clear-preload" ${preloadCount ? '' : 'disabled'}>清空</button></span>`;
  root.appendChild(bar);

  const grid = h('div', 'loadout');
  const left = h('div', 'panel');
  left.innerHTML = `<h3>本关英雄（抽中 10 名）</h3>
    <div class="smalltext muted" style="margin-bottom:10px">章节体系：${CHAPTER_NAMES[level.chapter - 1]} · 配额 R${level.heroQuota.R}/SR${level.heroQuota.SR}/SSR${level.heroQuota.SSR}/UR${level.heroQuota.UR}</div>
    <div class="hero-chips" data-k="hero-chips"></div>
    <h3 style="margin-top:18px">关底情报</h3>
    <div class="smalltext muted">${esc(ctx.enemiesById.get(level.bossId)?.name ?? '')} · ${level.waveCount} 波 · 初始气运 ${level.initialQi} · 路线长 ${Math.round(level.route.length)}</div>
    <div class="smalltext muted" style="margin-top:6px">★★ 条件：通关时气运 ≥ ${level.starThresholds.twoStarQi}</div>`;
  const mid = h('div', 'panel');
  mid.innerHTML = `<h3>携带武器（≤6，不消耗资源）</h3><div class="slot-grid" id="slots"></div>
    <div class="row" style="margin-top:12px;gap:8px"><button class="btn small" data-act="recommend">一键推荐</button><span class="smalltext muted">空手亦可出战（ATK ×0.5）</span></div>`;
  const right = h('div', 'panel');
  right.innerHTML = `<h3>已拥有武器（${game.save.ownedWeapons.length}）</h3><div class="weapon-list" id="owned"></div>`;
  const foot = h('div', 'loadout-foot');
  foot.innerHTML = `<span class="smalltext muted">提示：武器按类型硬映射；专属武器不可转移；进入战斗后锁定。</span><button class="btn primary" data-act="start">进入战场</button>`;
  grid.append(left, mid, right, foot);
  root.appendChild(grid);

  const paintHeroes = (): void => {
    const wrap = qs<HTMLElement>(left, '[data-k="hero-chips"]')!;
    clear(wrap);
    for (const hh of heroes) {
      const typeDef = ctx.typesById.get(hh.type);
      const classes = typeDef?.weaponClasses ?? [];
      const card = h('div', `hero-chip preloadable${preload[hh.id] ? ' has-preload' : ''}`);
      card.style.borderColor = `${typeColor(hh.type)}55`;
      card.innerHTML = `<img class="hav" src="${avatarUri(hh)}" alt="" width="20" height="20" style="border-radius:50%"/><span class="hname">${esc(hh.name)}</span><span class="rank">${RANK_NAME[hh.rank]}</span><span class="hmeta smalltext muted">${TYPE_NAME[hh.type]} · 可装 ${classes.map((c) => CLASS_LABEL[c] ?? c).join(' / ')}</span><span class="preload-row"><span class="weapon-ico" data-preload-icon="${esc(hh.id)}"></span><select class="preload-select" data-preload-hero="${esc(hh.id)}" aria-label="为${esc(hh.name)}预装武器"></select><button class="preload-clear" data-preload-clear="${esc(hh.id)}" title="清空预装" ${preload[hh.id] ? '' : 'hidden'}>×</button></span>`;
      const sel = qs<HTMLSelectElement>(card, 'select')!;
      const options = [`<option value="">预装：空手</option>`];
      for (const id of carried) {
        const w = ctx.weaponsById.get(id);
        if (!w) continue;
        const occupiedBy = Object.entries(preload).find(([hid, wid]) => wid === id && hid !== hh.id)?.[0];
        const allowed = classes.includes(w.weaponClass) && (w.kind !== 'exclusive' || w.ownerHeroId === hh.id) && !occupiedBy;
        const reason = occupiedBy ? `（已预装·${ctx.heroesById.get(occupiedBy)?.name ?? ''}）` : !classes.includes(w.weaponClass) ? '（类型不符）' : w.kind === 'exclusive' && w.ownerHeroId !== hh.id ? '（专属）' : '';
        options.push(`<option value="${esc(id)}" ${allowed ? '' : 'disabled'} ${preload[hh.id] === id ? 'selected' : ''}>${esc(w.name)}${reason}</option>`);
      }
      sel.innerHTML = options.join('');
      sel.onchange = () => dispatch({ type: 'SET_PRELOAD_WEAPON', heroId: hh.id, weaponId: sel.value || null });
      const iconHost = qs<HTMLElement>(card, '[data-preload-icon]');
      const pid = preload[hh.id];
      const chosen = pid ? ctx.weaponsById.get(pid) : null;
      if (chosen && iconHost) mountWeaponIcon(iconHost, chosen, ctx.initialWeaponIds, 32);
      qs<HTMLButtonElement>(card, '[data-preload-clear]')?.addEventListener('click', (ev) => {
        ev.stopPropagation();
        dispatch({ type: 'SET_PRELOAD_WEAPON', heroId: hh.id, weaponId: null });
      });
      wrap.appendChild(card);
    }
  };

  const paintSlots = (): void => {
    const slots = qs(mid, '#slots')!;
    slots.innerHTML = '';
    for (let i = 0; i < LOADOUT_MAX; i++) {
      const id = carried[i];
      const w = id ? ctx.weaponsById.get(id) : null;
      const el = h('div', `slot${w ? ' filled' : ''}${w && Object.values(preload).includes(w.id) ? ' preloaded' : ''}`);
      el.innerHTML = w
        ? `<span class="weapon-ico" data-weapon-icon="${esc(w.id)}"></span><span class="grow"><span class="name">${esc(w.name)}</span><br><span class="wmeta ${'rarity-' + w.rarity}">${RARITY_LABEL[w.rarity] ?? ''} · ${CLASS_LABEL[w.weaponClass] ?? ''}</span></span>`
        : `<span class="muted smalltext">空槽位 ${i + 1}</span>`;
      if (w) {
        const preHero = Object.entries(preload).find(([, wid]) => wid === w.id)?.[0];
        if (preHero) el.innerHTML += `<span class="preload-badge">预装·${esc(ctx.heroesById.get(preHero)?.name ?? '')}</span>`;
        mountWeaponIcon(qs<HTMLElement>(el, '[data-weapon-icon]')!, w, ctx.initialWeaponIds, 22);
        el.title = weaponTooltip(ctx, w);
        el.onclick = () => dispatch({ type: 'TOGGLE_LOADOUT_WEAPON', weaponId: w.id });
      }
      slots.appendChild(el);
    }
  };
  const paintOwned = (): void => {
    const list = qs(right, '#owned')!;
    list.innerHTML = '';
    for (const w of ctx.weapons.filter((x) => game.save.ownedWeapons.includes(x.id))) {
      const row = h('div', `weapon-row${carried.includes(w.id) ? ' carried' : ''}`);
      row.title = weaponTooltip(ctx, w);
      row.innerHTML = `<span class="weapon-ico" data-weapon-icon="${esc(w.id)}"></span><span class="grow"><span class="wname">${esc(w.name)}</span><br><span class="wmeta ${'rarity-' + w.rarity}">${RARITY_LABEL[w.rarity] ?? ''} · ${CLASS_LABEL[w.weaponClass] ?? ''} · 攻击×${w.atkMul.toFixed(2)}</span><br><span class="smalltext muted">可装：${usableTypesOf(ctx, w.weaponClass)}</span></span>`;
      mountWeaponIcon(qs<HTMLElement>(row, '[data-weapon-icon]')!, w, ctx.initialWeaponIds, 22);
      row.onclick = () => dispatch({ type: 'TOGGLE_LOADOUT_WEAPON', weaponId: w.id });
      list.appendChild(row);
    }
  };
  paintHeroes();
  paintSlots();
  paintOwned();
  qs<HTMLButtonElement>(bar, '[data-act="back"]')!.onclick = () => dispatch({ type: 'GO_SELECT' });
  qs<HTMLButtonElement>(bar, '[data-act="clear-preload"]')?.addEventListener('click', () => dispatch({ type: 'CLEAR_PRELOAD' }));
  qs<HTMLButtonElement>(foot, '[data-act="start"]')!.onclick = () => dispatch({ type: 'CONFIRM_LOADOUT', levelId: level.id });
  qs<HTMLButtonElement>(mid, '[data-act="recommend"]')!.onclick = () => dispatch({ type: 'RECOMMEND_LOADOUT' });
}

/* ---------------- 图鉴 ---------------- */

export function renderCodex(root: HTMLElement, game: GameState, ctx: GameContext, dispatch: (a: Action) => void): void {
  let tab: 'hero' | 'weapon' = 'hero';
  let myth = '全部';
  const bar = h('div', 'topbar');
  bar.innerHTML = `<button class="btn small ghost" data-act="back">返回</button><h1>山海图鉴</h1><div class="spacer"></div><span class="smalltext muted">英雄 ${game.save.obtainedHeroes.length}/100 · 武器 ${game.save.ownedWeapons.length}/${ctx.weapons.length}</span>`;
  const tabs = h('div', 'codex-tabs');
  const body = h('div', 'grow scroll');
  root.append(bar, tabs, body);

  const paint = (): void => {
    clear(tabs);
    const mk = (label: string, active: boolean, fn: () => void): void => {
      const b = h('button', `chapter-tab${active ? ' active' : ''}`, label);
      b.onclick = fn;
      tabs.appendChild(b);
    };
    mk('英雄', tab === 'hero', () => { tab = 'hero'; paint(); });
    mk('武器', tab === 'weapon', () => { tab = 'weapon'; paint(); });
    if (tab === 'hero') {
      for (const m of ['全部', '洪荒', '山海', '封神', '西游', '天庭幽冥']) {
        mk(m, myth === m, () => { myth = m; paint(); });
      }
    }
    clear(body);
    const grid = h('div', 'codex-grid');
    const preview = h('div', 'codex-preview');
    preview.hidden = true;
    if (tab === 'hero') {
      for (const hh of ctx.heroes.filter((x) => myth === '全部' || x.myth === myth)) {
        const got = game.save.obtainedHeroes.includes(hh.id);
        const card = h('div', `codex-card${got ? '' : ' locked'}`);
        card.innerHTML = `<img src="${avatarUri(hh)}" alt=""/><span class="who"><span class="n">${got ? esc(hh.name) : '未遇'}</span><br><span class="m">${RANK_NAME[hh.rank]} · ${TYPE_NAME[hh.type]} · ${esc(hh.myth)}</span></span>`;
        if (got) card.onclick = () => dispatch({ type: 'TOAST', text: `${hh.name}：${hh.chars.join(' + ')} · ${TYPE_NAME[hh.type]}`, ticks: 180 });
        grid.appendChild(card);
      }
    } else {
      for (const w of ctx.weapons) {
        const got = game.save.ownedWeapons.includes(w.id);
        const card = h('div', `codex-card${got ? '' : ' locked'}`);
        card.innerHTML = `<span class="weapon-ico" data-weapon-icon="${esc(w.id)}"></span><span class="who"><span class="n">${got ? esc(w.name) : '未得'}</span><br><span class="m ${'rarity-' + w.rarity}">${RARITY_LABEL[w.rarity] ?? ''} · ${CLASS_LABEL[w.weaponClass] ?? ''}${got ? '' : ' · 图标待补'}</span></span>`;
        mountWeaponIcon(qs<HTMLElement>(card, '[data-weapon-icon]')!, w, ctx.initialWeaponIds, 32);
        // 图鉴 64px 档：点击卡片在详情位放大（兵器架之外的第二个 64px 展示位）
        card.onclick = () => {
          clear(preview);
          preview.hidden = false;
          preview.innerHTML = `<button class="codex-preview-close" aria-label="关闭放大">×</button><span class="weapon-ico" data-weapon-icon="${esc(w.id)}"></span><div class="cp-text"><div class="cp-name">${got ? esc(w.name) : '未得'}</div><div class="cp-meta ${'rarity-' + w.rarity}">${RARITY_LABEL[w.rarity] ?? ''} · ${CLASS_LABEL[w.weaponClass] ?? ''}</div><div class="cp-hint">64px 母版 · 点击右上角关闭</div></div>`;
          mountWeaponIcon(qs<HTMLElement>(preview, '[data-weapon-icon]')!, w, ctx.initialWeaponIds, 64);
          qs<HTMLButtonElement>(preview, '.codex-preview-close')!.onclick = (ev) => {
            ev.stopPropagation();
            preview.hidden = true;
          };
          preview.scrollIntoView({ block: 'nearest' });
        };
        grid.appendChild(card);
      }
    }
    body.append(grid, preview);
  };
  paint();
  qs<HTMLButtonElement>(bar, '[data-act="back"]')!.onclick = () => dispatch({ type: 'GO_MENU' });
}

function weaponOffset(cls: string): string {
  const order = ['sword', 'axe', 'bow', 'spear', 'talisman', 'music', 'heavy'];
  const i = Math.max(0, order.indexOf(cls));
  return `background-position: -${i * 36}px 0;`;
}

export { stars };
