/**
 * v7 字库面板（只读视图，§2.5–§2.9）。
 * 只做 class 切换与滚动定位：不 dispatch、不拖拽、不熔字、不写存档。
 * 数据唯一来源是 rules/charLibrary 的纯派生快照。
 */
import type { BattleState, CharLibrarySnapshot, GameState } from '../config/types';
import type { GameContext } from '../config/index';
import { buildCharLibrary, libSignatureOf } from '../rules/charLibrary';
import { TYPE_NAME, typeColor } from './svg';
import { RANK_NAME } from './svg';

export type LibraryHost = 'side' | 'drawer' | 'bottom';

export function libraryHostOf(vw: number): LibraryHost {
  if (vw >= 1280) return 'side';
  if (vw >= 1024) return 'drawer';
  return 'bottom';
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] ?? c));

export interface LibraryView {
  readonly open: boolean;
  readonly spotlight: string | null;
  toggle(): void;
  close(): void;
  handleKey(ev: KeyboardEvent): boolean;
  update(game: GameState): void;
  setHost(host: LibraryHost): void;
  destroy(): void;
}

interface Options {
  root: HTMLElement;
  ctx: GameContext;
  levelId: string;
  onOpenChange?: (open: boolean) => void;
}

export function mountCharLibrary(opts: Options): LibraryView {
  const { root, ctx } = opts;
  const panel = document.createElement('section');
  panel.id = 'lib-panel';
  panel.className = 'lib-panel host-side';
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-label', '字库 · 本关字表');
  panel.hidden = true;
  root.appendChild(panel);

  let open = false;
  let host: LibraryHost = 'side';
  let spotlightChar: string | null = null;
  let lastSig = '';
  let current: BattleState | null = null;
  /** D-05：关闭时焦点回到真正可见的触发按钮（≥1280 的侧栏按钮 / <1280 的悬浮按钮） */
  let opener: HTMLElement | null = null;

  const triggers = (): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>('[data-act="library"]'));

  function setExpanded(value: boolean): void {
    for (const t of triggers()) t.setAttribute('aria-expanded', String(value));
  }

  function build(): void {
    if (!current) return;
    const level = ctx.levelsById.get(current.levelId);
    if (!level) return;
    const snap = buildCharLibrary(current, ctx, level);
    lastSig = libSignatureOf(current);
    void snap;
    const groups = snap.groups
      .map((g) => {
        const rows = g.claimed.length > 0
          ? g.claimed
              .map((ch) => {
                const e = snap.recipe.find((x) => x.char === ch);
                if (!e) return '';
                return entryHtml(e, g.name);
              })
              .join('')
          : '<div class="lib-empty">配方字均见前组</div>';
        return `<div class="lib-hero" data-hero="${esc(g.heroId)}" role="button" tabindex="0" aria-pressed="false" title="高亮该英雄全部配方字">
          <b class="hname" style="--type-color:${typeColor(g.type)}">${esc(g.name)}</b>
          <span class="hmeta">${TYPE_NAME[g.type] ?? ''} · ${RANK_NAME[g.rank] ?? ''} · ${g.chars.length} 字</span>
        </div>${rows}`;
      })
      .join('');
    panel.innerHTML = `
      <header class="lib-head">
        <h3>字库 <span class="lib-sub">本关字表</span></h3>
        <button class="lib-close" data-act="library-close" aria-label="关闭字库">×</button>
      </header>
      <div class="lib-jump" role="tablist" aria-label="字库分区">
        <button role="tab" aria-selected="true" data-jump="recipe">英雄配方字 <b>${snap.recipe.length}</b></button>
        <button role="tab" aria-selected="false" data-jump="soldier">兵字 <b>${snap.soldiers.length}</b></button>
        <button role="tab" aria-selected="false" data-jump="seal">镇字 <b>${snap.seals.length}</b></button>
      </div>
      <div class="lib-body">
        <section class="lib-sec" data-sec="recipe">${groups}</section>
        <section class="lib-sec" data-sec="soldier">${snap.soldiers.map((e) => entryHtml(e, '')).join('')}</section>
        <section class="lib-sec" data-sec="seal">
          ${snap.seals.map((e) => entryHtml(e, e.char === snap.seal.char ? '本章镇字' : '')).join('')}
          <div class="seal-slots" aria-label="镇字容量 ${snap.sealSlots.used}/${snap.sealSlots.cap}">
            ${Array.from({ length: snap.sealSlots.cap }, (_, i) => `<i class="${i < snap.sealSlots.used ? 'on' : ''}"></i>`).join('')}
          </div>
        </section>
      </div>
      <footer class="lib-foot">只读视图 · 不改变持有 · 点击字条定位</footer>`;
    applySpotlight();
  }

  function entryHtml(e: CharLibrarySnapshot['seal'], groupName: string): string {
    const meta = e.kinds.includes('seal')
      ? `击杀掉落 · 上限 6`
      : '本关可得';
    const heroNames = e.heroIds.map((id) => ctx.heroesById.get(id)?.name ?? id);
    const who = heroNames.length > 0 ? heroNames.join(' · ') : '—';
    const tags = e.kinds.map((k) => `<i class="tag ${k}">${k === 'recipe' ? '配方' : k === 'soldier' ? '兵' : '镇'}</i>`).join('');
    const title = `${e.char} · ${e.kinds.join('/')} · ${meta}${heroNames.length > 0 ? ` · 可组：${heroNames.join('、')}` : ''}${groupName ? ` · ${groupName}` : ''}`;
    const owned = e.owned === 0
      ? '<span class="count none">未持有</span>'
      : `<span class="count">×${e.owned}</span>`;
    return `<button class="lib-entry${spotlightChar === e.char ? ' active' : ''}" data-char="${esc(e.char)}" data-kinds="${e.kinds.join(',')}" data-heroes="${esc(e.heroIds.join(','))}" data-source="${e.source}"
      aria-pressed="${spotlightChar === e.char}" aria-label="${esc(title)}" title="${esc(title)}">
      <span class="glyph">${esc(e.char)}</span>
      <span class="tags">${tags}</span>
      <span class="avail">${meta}</span>
      <span class="plus">${e.plus > 0 ? `+${e.plus}` : ''}</span>
      <span class="who">${esc(who)}</span>${owned}
    </button>`;
  }

  /** 联动高亮：只 toggle class / scrollIntoView，不改任何状态（AC-242/247） */
  function applySpotlight(): void {
    const mark = (sel: string, on: boolean): void => {
      for (const el of Array.from(root.querySelectorAll<HTMLElement>(sel))) el.classList.toggle('lib-spot', on);
    };
    for (const el of Array.from(root.querySelectorAll<HTMLElement>('.lib-spot'))) el.classList.remove('lib-spot');
    for (const el of Array.from(root.querySelectorAll<HTMLElement>('.lib-spot-hero'))) el.classList.remove('lib-spot-hero');
    for (const el of Array.from(root.querySelectorAll<HTMLElement>('.lib-spot-group'))) el.classList.remove('lib-spot-group');
    if (!spotlightChar) return;
    mark(`.hand .tile[data-char="${spotlightChar}"]`, true);
    mark(`.tile-token[data-char="${spotlightChar}"]`, true);
    for (const entry of Array.from(panel.querySelectorAll<HTMLElement>(`.lib-entry[data-char="${spotlightChar}"]`))) {
      entry.classList.add('active');
      entry.setAttribute('aria-pressed', 'true');
    }
    // 2 格英雄牌：配方含该字 → 整张牌高亮（两格）
    if (current) {
      const level = ctx.levelsById.get(current.levelId);
      if (level) {
        for (const hero of Object.values(current.heroes)) {
          const cfg = ctx.heroesById.get(hero.heroId);
          if (!cfg?.chars.includes(spotlightChar)) continue;
          for (const el of Array.from(root.querySelectorAll<HTMLElement>(`.hero-token[data-hero="${hero.uid}"]`))) el.classList.add('lib-spot-hero');
          for (const el of Array.from(panel.querySelectorAll<HTMLElement>(`.lib-hero[data-hero="${cfg.id}"]`))) el.classList.add('lib-spot-group');
        }
      }
    }
    const first = root.querySelector<HTMLElement>(`.hand .tile[data-char="${spotlightChar}"]`);
    first?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }

  function toggleSpotlight(char: string | null): void {
    if (char === spotlightChar) char = null;
    spotlightChar = char;
    for (const entry of Array.from(panel.querySelectorAll<HTMLElement>('.lib-entry'))) {
      entry.classList.toggle('active', entry.dataset.char === char);
      entry.setAttribute('aria-pressed', String(entry.dataset.char === char));
    }
    applySpotlight();
  }

  /** 组头点击：按 group.chars 全量高亮（共享字不依赖字条是否存在） */
  function spotlightGroup(heroId: string): void {
    const hero = current ? ctx.heroesById.get(heroId) : undefined;
    if (!hero) return;
    const wasActive = panel.querySelector(`.lib-hero[data-hero="${heroId}"]`)?.classList.contains('active');
    for (const el of Array.from(panel.querySelectorAll<HTMLElement>('.lib-hero'))) el.classList.remove('active');
    for (const el of Array.from(panel.querySelectorAll<HTMLElement>('.lib-spot'))) el.classList.remove('lib-spot');
    for (const el of Array.from(panel.querySelectorAll<HTMLElement>('.lib-spot-hero'))) el.classList.remove('lib-spot-hero');
    if (wasActive) { spotlightChar = null; return; }
    spotlightChar = null;
    panel.querySelector(`.lib-hero[data-hero="${heroId}"]`)?.classList.add('active');
    for (const ch of hero.chars) {
      for (const el of Array.from(root.querySelectorAll<HTMLElement>(`.hand .tile[data-char="${ch}"], .tile-token[data-char="${ch}"]`))) el.classList.add('lib-spot');
    }
  }

  function openPanel(): void {
    if (open) return;
    const active = document.activeElement as HTMLElement | null;
    opener = active && active.closest('[data-act="library"]')
      ? active
      : triggers().find((t) => t.offsetParent !== null) ?? triggers()[0] ?? null;
    open = true;
    panel.hidden = false;
    setExpanded(true);
    setHost(libraryHostOf(window.innerWidth));
    build();
    const first = panel.querySelector<HTMLElement>('.lib-entry, .lib-close');
    first?.focus();
    opts.onOpenChange?.(true);
  }

  function closePanel(): void {
    if (!open) return;
    open = false;
    panel.hidden = true;
    setExpanded(false);
    spotlightChar = null;
    for (const el of Array.from(root.querySelectorAll<HTMLElement>('.lib-spot, .lib-spot-hero, .lib-spot-group'))) {
      el.classList.remove('lib-spot', 'lib-spot-hero', 'lib-spot-group');
    }
    opts.onOpenChange?.(false);
    const target = opener && opener.isConnected && opener.offsetParent !== null
      ? opener
      : triggers().find((t) => t.offsetParent !== null) ?? null;
    target?.focus();
  }

  function setHost(next: LibraryHost): void {
    host = next;
    panel.classList.toggle('host-side', next === 'side');
    panel.classList.toggle('host-drawer', next === 'drawer');
    panel.classList.toggle('host-bottom', next === 'bottom');
    // ≥1280：面板进入侧栏（替换四段内容）；<1280：浮层挂在战斗根节点，绝对定位不占布局
    const side = root.querySelector<HTMLElement>('.side');
    if (next === 'side' && side) {
      const body = side.querySelector<HTMLElement>('[data-k="side-body"]');
      if (panel.parentElement !== side || panel.nextElementSibling !== body) side.insertBefore(panel, body);
    } else if (panel.parentElement !== root) {
      root.appendChild(panel);
    }
  }

  // 单一 click 委托（打开/关闭不重复注册监听）
  panel.addEventListener('click', (ev) => {
    const target = ev.target as HTMLElement;
    if (target.closest('[data-act="library-close"]')) { closePanel(); return; }
    const jump = target.closest<HTMLElement>('[data-jump]');
    if (jump) {
      const sec = panel.querySelector<HTMLElement>(`.lib-sec[data-sec="${jump.dataset.jump}"]`);
      sec?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      for (const b of Array.from(panel.querySelectorAll<HTMLElement>('[data-jump]'))) b.setAttribute('aria-selected', String(b === jump));
      return;
    }
    const entry = target.closest<HTMLElement>('.lib-entry');
    if (entry) { toggleSpotlight(entry.dataset.char ?? null); return; }
    const group = target.closest<HTMLElement>('.lib-hero');
    if (group) { spotlightGroup(group.dataset.hero ?? ''); }
  });
  panel.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const group = (ev.target as HTMLElement).closest<HTMLElement>('.lib-hero');
    if (!group) return;
    ev.preventDefault();
    spotlightGroup(group.dataset.hero ?? '');
  });
  window.addEventListener('resize', () => { if (open) setHost(libraryHostOf(window.innerWidth)); });

  // A 案：1024–1279 抽屉指针离开 300ms 自动收起；点击抽屉外任意处立即关闭
  let autoTimer = 0;
  const clearAuto = (): void => { if (autoTimer) { window.clearTimeout(autoTimer); autoTimer = 0; } };
  panel.addEventListener('pointerenter', clearAuto);
  panel.addEventListener('pointerleave', () => {
    if (!open || host !== 'drawer') return;
    clearAuto();
    autoTimer = window.setTimeout(() => { autoTimer = 0; closePanel(); }, 300);
  });
  document.addEventListener('pointerdown', (ev) => {
    if (!open || host === 'side') return;
    const t = ev.target as HTMLElement | null;
    if (!t || panel.contains(t)) return;
    if (t.closest('[data-act="library"]')) return;
    closePanel();
  });

  return {
    get open() { return open; },
    get spotlight() { return spotlightChar; },
    toggle() { open ? closePanel() : openPanel(); },
    close() { closePanel(); },
    setHost,
    handleKey(ev) {
      if (ev.key === 'k' || ev.key === 'K') {
        if (ev.repeat) return true;
        const el = document.activeElement as HTMLElement | null;
        if (el && /^(input|textarea|select)$/i.test(el.tagName)) return true;
        if (document.querySelector('.backdrop')) return true;
        open ? closePanel() : openPanel();
        return true;
      }
      if (ev.key === 'Escape' && open) { closePanel(); return true; }
      if (ev.key === 'Tab' && open) {
        const focusables = Array.from(panel.querySelectorAll<HTMLElement>('button, [tabindex="0"]')).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return true;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); return true; }
        if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); return true; }
      }
      return false;
    },
    update(game) {
      const b = game.battle;
      if (!b) return;
      current = b;
      if (!open) return;
      if (libSignatureOf(b) === lastSig) return;
      const keep = spotlightChar;
      build();
      if (keep) applySpotlight();
    },
    destroy() {
      panel.remove();
    },
  };
}
