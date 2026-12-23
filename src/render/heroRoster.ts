/**
 * v8 英雄一览面板（只读视图）。
 * 入口：兵器架「英雄」按钮 / H 键；≥1280 侧栏内，1024–1279 右侧抽屉，<1024 底部抽屉。
 * 只做展示：不 dispatch、不暂停战斗、不遮挡字匣（底部抽屉贴在 dock 之上）。
 */
import type { GameState } from '../config/types';
import type { GameContext } from '../config/index';
import { heroRosterRows, rosterSignatureOf, type HeroRosterRow } from '../rules/heroRoster';
import { avatarUri, RANK_NAME, TYPE_NAME, typeColor } from './svg';
import { mountWeaponIcon } from './weaponIcon';
import { libraryHostOf, type LibraryHost } from './charLibrary';

export interface HeroRosterView {
  readonly open: boolean;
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
  onOpenChange?: (open: boolean) => void;
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] ?? c));
const STAR_SLOTS = 5;

function starText(star: number): string {
  const n = Math.max(0, Math.min(STAR_SLOTS, star));
  return '★'.repeat(n) + '☆'.repeat(STAR_SLOTS - n);
}

export function mountHeroRoster(opts: Options): HeroRosterView {
  const { root, ctx } = opts;
  const panel = document.createElement('section');
  panel.id = 'roster-panel';
  panel.className = 'lib-panel roster-panel host-side';
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-label', '英雄一览 · 本局已成');
  panel.hidden = true;
  root.appendChild(panel);

  let open = false;
  let host: LibraryHost = 'side';
  let lastSig = '';
  let current: GameState | null = null;
  let opener: HTMLElement | null = null;

  const triggers = (): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>('[data-act="heroes"]'));

  function setExpanded(value: boolean): void {
    for (const t of triggers()) t.setAttribute('aria-expanded', String(value));
  }

  function rowHtml(row: HeroRosterRow): string {
    const cfg = ctx.heroesById.get(row.heroId);
    if (!cfg) return '';
    const color = typeColor(row.type);
    const typeName = TYPE_NAME[row.type] ?? row.type;
    const rankName = RANK_NAME[row.rank] ?? row.rank;
    return `<article class="roster-row" data-uid="${row.uid}" style="--type-color:${color}">
      <img class="roster-av" src="${avatarUri(cfg)}" alt="" width="40" height="40" draggable="false"/>
      <div class="roster-main">
        <div class="roster-top"><b class="roster-name">${esc(row.name)}</b>
          <span class="roster-rank">${esc(rankName)} · ${esc(typeName)} · ${esc(row.element ?? '')}</span>
          <span class="roster-stars" title="将星 ${row.star} / 5">${starText(row.star)}</span></div>
        <div class="roster-weapon"><span class="roster-wico" data-weapon-icon="${row.weaponId ? esc(row.weaponId) : ''}"></span><span class="roster-wname">${esc(row.weaponName)}</span><span class="roster-chars">配方 ${esc(row.chars.join(' + '))}</span></div>
        <p class="roster-bio"><span class="roster-bio-k">简介</span>${row.bio ? esc(row.bio) : '暂无简介'}</p>
      </div>
    </article>`;
  }

  function build(): void {
    if (!current?.battle) return;
    const b = current.battle;
    const rows = heroRosterRows(b, ctx);
    lastSig = rosterSignatureOf(b);
    panel.innerHTML = `
      <header class="lib-head">
        <h3>英雄 <span class="lib-sub">本局已成 ${rows.length}</span></h3>
        <button class="lib-close" data-act="roster-close" aria-label="关闭英雄一览">×</button>
      </header>
      <div class="lib-body roster-body">
        ${rows.length === 0
          ? '<div class="roster-empty">本局尚未合成英雄。<br>相邻字牌连成英雄后，可在此查看姓名、品阶、将星、武器与简介。</div>'
          : rows.map(rowHtml).join('')}
      </div>
      <footer class="lib-foot">只读视图 · 战斗不暂停 · 仅列本局已合成英雄</footer>`;
    for (const el of Array.from(panel.querySelectorAll<HTMLElement>('.roster-row'))) {
      const wid = el.querySelector<HTMLElement>('[data-weapon-icon]')?.dataset.weaponIcon;
      if (!wid) continue;
      const w = ctx.weaponsById.get(wid);
      const slot = el.querySelector<HTMLElement>('[data-weapon-icon]');
      if (w && slot) mountWeaponIcon(slot, w, ctx.initialWeaponIds, 32);
    }
  }

  function setHost(next: LibraryHost): void {
    host = next;
    panel.classList.toggle('host-side', next === 'side');
    panel.classList.toggle('host-drawer', next === 'drawer');
    panel.classList.toggle('host-bottom', next === 'bottom');
    const side = root.querySelector<HTMLElement>('.side');
    if (next === 'side' && side) {
      const body = side.querySelector<HTMLElement>('[data-k="side-body"]');
      if (panel.parentElement !== side || panel.nextElementSibling !== body) side.insertBefore(panel, body);
    } else if (panel.parentElement !== root) {
      root.appendChild(panel);
    }
  }

  function openPanel(): void {
    if (open) return;
    const active = document.activeElement as HTMLElement | null;
    opener = active && active.closest('[data-act="heroes"]') ? active : triggers().find((t) => t.offsetParent !== null) ?? triggers()[0] ?? null;
    open = true;
    panel.hidden = false;
    setExpanded(true);
    setHost(libraryHostOf(window.innerWidth));
    build();
    panel.querySelector<HTMLElement>('.lib-close')?.focus();
    opts.onOpenChange?.(true);
  }

  function closePanel(): void {
    if (!open) return;
    open = false;
    panel.hidden = true;
    setExpanded(false);
    opts.onOpenChange?.(false);
    const target = opener && opener.isConnected && opener.offsetParent !== null ? opener : triggers().find((t) => t.offsetParent !== null) ?? null;
    target?.focus();
  }

  panel.addEventListener('click', (ev) => {
    if ((ev.target as HTMLElement).closest('[data-act="roster-close"]')) closePanel();
  });
  window.addEventListener('resize', () => { if (open) setHost(libraryHostOf(window.innerWidth)); });
  document.addEventListener('pointerdown', (ev) => {
    if (!open || host === 'side') return;
    const t = ev.target as HTMLElement | null;
    if (!t || panel.contains(t)) return;
    if (t.closest('[data-act="heroes"]')) return;
    closePanel();
  });
  // 1024–1279 抽屉：指针离开 300ms 自动收起（与字库一致）
  let autoTimer = 0;
  const clearAuto = (): void => { if (autoTimer) { window.clearTimeout(autoTimer); autoTimer = 0; } };
  panel.addEventListener('pointerenter', clearAuto);
  panel.addEventListener('pointerleave', () => {
    if (!open || host !== 'drawer') return;
    clearAuto();
    autoTimer = window.setTimeout(() => { autoTimer = 0; closePanel(); }, 300);
  });

  return {
    get open() { return open; },
    toggle() { open ? closePanel() : openPanel(); },
    close() { closePanel(); },
    setHost,
    update(game) {
      if (!game.battle) return;
      current = game;
      if (!open) return;
      if (rosterSignatureOf(game.battle) === lastSig) return;
      build();
    },
    handleKey(ev) {
      if (ev.key === 'h' || ev.key === 'H') {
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
    destroy() { panel.remove(); },
  };
}
