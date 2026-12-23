/**
 * v7 武器位图：路径解析、加载状态机、缓存与三级回退（§4.5–§4.8）。
 * 命名由 id/ownerHeroId 直接推导（X-v7-03），manifest 只用于构建期校验。
 * 三级回退：位图 → 类别剪影 PNG → 现有 7 类雪碧图（永不裂图、不重试）。
 */
import type { WeaponClass, WeaponConfig } from '../config/types';

export type IconState = 'idle' | 'loading' | 'ok' | 'error';

export interface IconCacheEntry {
  state: IconState;
  img?: HTMLImageElement;
}

const cache = new Map<string, IconCacheEntry>();

/** 运行时前缀与 sceneBg() 一致：Vite base 变化只在这里加 */
export function iconSrcOf(w: WeaponConfig, initialIds: readonly string[]): string | null {
  if (w.kind === 'exclusive') {
    if (!w.ownerHeroId) return null;
    return `./assets/weapons/exclusive/weapon_exc_${w.ownerHeroId}.png`;
  }
  const obtainable = w.unlockLevel !== null && w.unlockLevel !== undefined ? true : initialIds.includes(w.id);
  if (!obtainable) return null;
  return `./assets/weapons/general/weapon_${w.id}.png`;
}

export function silhouetteSrcOf(cls: WeaponClass): string {
  return `./assets/weapons/placeholder/silhouette_${cls}.png`;
}

/** 17 件非获取通用件：走类别剪影，不是问号/空白（AC-260） */
export function isPlaceholderWeapon(w: WeaponConfig, initialIds: readonly string[]): boolean {
  return iconSrcOf(w, initialIds) === null;
}

export function iconCacheState(weaponId: string): IconState {
  return cache.get(weaponId)?.state ?? 'idle';
}

export function resetIconCache(): void {
  cache.clear();
}

/**
 * 挂载图标：先渲染剪影底层（保证永不空白），位图加载成功后淡入。
 * 失败只标记 error，同一会话不重试；剪影也失败时退回 7 类雪碧图 class。
 */
export function mountWeaponIcon(el: HTMLElement, w: WeaponConfig, initialIds: readonly string[], size = 22): void {
  el.classList.add('weapon-ico');
  el.dataset.size = String(size);
  // 尺寸按调用方给的实际像素（英雄牌 0.34b 等），不依赖离散 data-size 档位
  el.style.width = `${size}px`;
  el.style.height = `${size}px`;
  el.textContent = '';
  const sil = document.createElement('img');
  sil.className = 'ico-fallback';
  sil.alt = '';
  sil.width = 64;
  sil.height = 64;
  sil.decoding = 'async';
  sil.draggable = false; // D-02：禁止 Chrome 原生图片拖拽打断 Pointer Events
  sil.src = silhouetteSrcOf(w.weaponClass);
  sil.onerror = () => {
    sil.remove();
    // 二级回退：保留旧雪碧图 class（7 类可辨）
    el.classList.add('weapon-icon', 'sprite-fallback');
    el.style.backgroundPosition = spritePos(w.weaponClass);
  };
  el.appendChild(sil);

  const src = iconSrcOf(w, initialIds);
  if (!src) return;
  const hit = cache.get(w.id);
  if (hit?.state === 'error') return;
  if (hit?.state === 'ok') {
    appendReal(el, src);
    return;
  }
  cache.set(w.id, { state: 'loading' });
  const img = new Image();
  img.decoding = 'async';
  img.width = 64;
  img.height = 64;
  img.onload = () => {
    cache.set(w.id, { state: 'ok', img });
    if (el.isConnected) appendReal(el, src);
  };
  img.onerror = () => {
    cache.set(w.id, { state: 'error' });
  };
  img.src = src;
}

function appendReal(el: HTMLElement, src: string): void {
  let real = el.querySelector<HTMLImageElement>('img.ico');
  if (!real) {
    real = document.createElement('img');
    real.className = 'ico';
    real.alt = '';
    real.width = 64;
    real.height = 64;
    real.decoding = 'async';
    real.draggable = false; // D-02
    el.appendChild(real);
  }
  if (real.getAttribute('src') !== src) real.src = src;
  el.classList.add('ico-ok');
}

const CLASS_ORDER: WeaponClass[] = ['sword', 'axe', 'bow', 'spear', 'talisman', 'music', 'heavy'];

function spritePos(cls: WeaponClass): string {
  const i = Math.max(0, CLASS_ORDER.indexOf(cls));
  return `-${i * 22}px 0`;
}
