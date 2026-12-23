/** 程序化头像 / 图标定位（UX 矢量集复用；头像为程序化兜底，登记待补） */
import type { HeroConfig, TypeId, WeaponClass } from '../config/types';

const TYPE_ORDER: TypeId[] = ['melee', 'ranged', 'pierce', 'caster', 'guard', 'support'];
const CLASS_ORDER: WeaponClass[] = ['sword', 'axe', 'bow', 'spear', 'talisman', 'music', 'heavy'];

export const TYPE_COLOR: Record<string, string> = {
  melee: '#B33A2B',
  ranged: '#4FA3A6',
  pierce: '#6C8AA6',
  caster: '#7B5E9B',
  guard: '#8A6A3F',
  support: '#C9A227',
};

export const TYPE_NAME: Record<string, string> = {
  melee: '近战',
  ranged: '远程',
  pierce: '穿刺',
  caster: '术法',
  guard: '守护',
  support: '辅助',
};

export const RANK_NAME: Record<string, string> = { R: '凡品', SR: '灵品', SSR: '仙品', UR: '神品' };

function typeIndex(typeId: string): number {
  const i = TYPE_ORDER.indexOf(typeId as TypeId);
  return i < 0 ? 0 : i;
}

function classIndex(cls: string): number {
  const i = CLASS_ORDER.indexOf(cls as WeaponClass);
  return i < 0 ? 0 : i;
}

export function typeIconStyle(typeId: string): string {
  return `background-position: -${typeIndex(typeId) * 18}px 0;`;
}

export function weaponIconStyle(cls: string): string {
  return `background-position: -${classIndex(cls) * 22}px 0;`;
}

export function typeColor(typeId: string): string {
  return TYPE_COLOR[typeId] ?? '#8C9490';
}

/* ---------------- 程序化头像（墨底 + 字 + 品阶印） ---------------- */

const avatarCache = new Map<string, string>();

function hashSeed(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function inkBlob(seed: number, cx: number, cy: number, r: number): string {
  const a = (seed % 360) * (Math.PI / 180);
  const dx = Math.cos(a) * r * 0.6;
  const dy = Math.sin(a) * r * 0.6;
  return `M ${cx - r} ${cy} Q ${cx - r * 0.4 + dx} ${cy - r * 0.9 + dy} ${cx} ${cy - r} T ${cx + r} ${cy} Q ${cx + r * 0.3 - dy} ${cy + r * 0.8 - dx} ${cx} ${cy + r} T ${cx - r} ${cy} Z`;
}

const RANK_RING: Record<string, string> = { R: '#8C9490', SR: '#4FA3A6', SSR: '#C9A227', UR: '#D4543F' };

export function avatarUri(hero: HeroConfig): string {
  const hit = avatarCache.get(hero.id);
  if (hit) return hit;
  const seed = hashSeed(hero.id);
  const accent = typeColor(hero.type);
  const ring = RANK_RING[hero.rank] ?? '#8C9490';
  const glyph = hero.glyph ?? hero.chars[0] ?? hero.name[0] ?? '字';
  const blobs = [0, 1, 2].map((i) => `<path d="${inkBlob(seed + i * 97, 26 + ((seed >> (i * 3)) % 44), 30 + ((seed >> (i * 5)) % 36), 14 + ((seed >> (i * 7)) % 12))}" fill="rgba(237,230,214,${0.05 + i * 0.03})"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
<defs><radialGradient id="g" cx="50%" cy="35%" r="75%"><stop offset="0" stop-color="#24343a"/><stop offset="1" stop-color="#0a1113"/></radialGradient></defs>
<rect width="96" height="96" fill="url(#g)"/>
${blobs}
<circle cx="48" cy="48" r="43" fill="none" stroke="${ring}" stroke-width="2" opacity="0.85"/>
<circle cx="48" cy="48" r="37" fill="none" stroke="${accent}" stroke-width="1" opacity="0.5"/>
<text x="48" y="62" font-family="STKaiti,KaiTi,serif" font-size="40" fill="#f6f0e1" text-anchor="middle">${glyph}</text>
<circle cx="76" cy="76" r="7" fill="${accent}" opacity="0.9"/>
<text x="76" y="80" font-family="serif" font-size="8" fill="#0a1113" text-anchor="middle">${RANK_NAME[hero.rank] ?? ''}</text>
</svg>`;
  const uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  avatarCache.set(hero.id, uri);
  return uri;
}

/** 满级金印头像（24×24 角标） */
export function badgeAvatarUri(hero: HeroConfig): string {
  return avatarUri(hero);
}

export function sceneBg(scene: { variants: { bgImage1280: string }[] } | undefined, variant: 'A' | 'B'): string {
  const v = scene?.variants.find((x) => x.bgImage1280.includes(`_${variant}`)) ?? scene?.variants[0];
  return v ? `./${v.bgImage1280}` : '';
}
