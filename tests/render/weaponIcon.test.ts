/** v7 武器位图：命名推导 = manifest（X-v7-03），占位与剪影口径（AC-257/258/260） */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { iconCacheState, iconSrcOf, isPlaceholderWeapon, resetIconCache, silhouetteSrcOf } from '../../src/render/weaponIcon';
import { makeContext } from '../helpers';

interface ManifestItem {
  weaponId: string;
  name: string;
  class: string;
  kind: 'generic' | 'exclusive';
  obtainable: boolean;
  ownerHeroId: string | null;
  placeholder: boolean;
  path: string | null;
}
interface Manifest {
  version: number;
  master: { width: number; height: number; format: string; bitDepth: number; colorType: string; alpha: boolean; paddingPx: number };
  naming: { general: string; exclusive: string; dirs: Record<string, string> };
  counts: Record<string, number>;
  silhouettes: { class: string; name: string; path: string }[];
  items: ManifestItem[];
}

const ROOT = path.resolve(import.meta.dirname, '../..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/schema/weapon-icons.v7.manifest.json'), 'utf8')) as Manifest;

describe('v7 位图 manifest 契约', () => {
  it('142 条 = 126 P0 + 16 占位；专属 100 / 通用 26 / 剪影 7', () => {
    expect(manifest.version).toBe(7);
    expect(manifest.items).toHaveLength(142);
    expect(manifest.items.filter((i) => i.obtainable)).toHaveLength(126);
    expect(manifest.items.filter((i) => !i.obtainable)).toHaveLength(16);
    expect(manifest.items.filter((i) => i.kind === 'exclusive')).toHaveLength(100);
    expect(manifest.items.filter((i) => i.kind === 'generic')).toHaveLength(42); // 26 可获得 + 16 占位
    expect(manifest.silhouettes).toHaveLength(7);
    expect(manifest.counts).toMatchObject({ p0: 126, obtainableGeneral: 26, exclusive: 100, placeholders: 16, silhouettes: 7 });
  });

  it('母图规格：64×64 PNG-32 RGBA / 内边距 4px', () => {
    expect(manifest.master).toMatchObject({ width: 64, height: 64, format: 'png', bitDepth: 8, colorType: 'RGBA', alpha: true, paddingPx: 4 });
  });

  it('路径两两不同；命名严格按 id/ownerHeroId 推导', () => {
    const paths = new Set<string>();
    for (const item of manifest.items) {
      if (!item.obtainable) {
        expect(item.path).toBeNull();
        expect(item.placeholder).toBe(true);
        continue;
      }
      const expectPath = item.kind === 'exclusive'
        ? `assets/weapons/exclusive/weapon_exc_${item.ownerHeroId}.png`
        : `assets/weapons/general/weapon_${item.weaponId}.png`;
      expect(item.path).toBe(expectPath);
      expect(paths.has(item.path!)).toBe(false);
      paths.add(item.path!);
    }
    expect(paths.size).toBe(126);
  });

  it('专属 ownerHeroId 均在 heroes.json；剪影覆盖 7 类且命名一致', () => {
    const heroes = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/heroes.json'), 'utf8')) as { heroes: { id: string }[] };
    const ids = new Set(heroes.heroes.map((h) => h.id));
    for (const item of manifest.items.filter((i) => i.kind === 'exclusive')) {
      expect(ids.has(item.ownerHeroId!)).toBe(true);
    }
    expect(manifest.silhouettes.map((s) => s.class).sort()).toEqual(['axe', 'bow', 'heavy', 'music', 'spear', 'sword', 'talisman']);
    for (const s of manifest.silhouettes) {
      expect(s.path).toBe(`assets/weapons/placeholder/silhouette_${s.class}.png`);
      expect(silhouetteSrcOf(s.class as never)).toBe(`./${s.path}`);
    }
  });
});

describe('v7 iconSrcOf：唯一真源 = 武器数据 + manifest', () => {
  const ctx = makeContext();

  it('126 件可获得武器的运行时路径逐条命中 manifest', () => {
    const byPath = new Map(manifest.items.filter((i) => i.obtainable).map((i) => [i.path, i]));
    let hit = 0;
    for (const [id, w] of ctx.weaponsById) {
      const src = iconSrcOf(w, ctx.initialWeaponIds);
      if (!src) continue;
      hit += 1;
      const rel = src.replace(/^\.\//, '');
      expect(byPath.has(rel)).toBe(true);
      expect(byPath.get(rel)!.weaponId).toBe(id);
    }
    expect(hit).toBe(126);
  });

  it('16 件非获取通用件返回 null（走类别剪影，不是问号/空白）', () => {
    const missing = [...ctx.weaponsById.values()].filter((w) => iconSrcOf(w, ctx.initialWeaponIds) === null);
    expect(missing).toHaveLength(16);
    for (const w of missing) {
      expect(w.kind).toBe('generic');
      expect(isPlaceholderWeapon(w, ctx.initialWeaponIds)).toBe(true);
    }
    expect(silhouetteSrcOf('sword')).toBe('./assets/weapons/placeholder/silhouette_sword.png');
    expect(silhouetteSrcOf('heavy')).toBe('./assets/weapons/placeholder/silhouette_heavy.png');
  });

  it('通用件示例 id 为 w_sword_common_taomu（不是 PRD 的 taomujian）', () => {
    const w = ctx.weaponsById.get('w_sword_common_taomu')!;
    expect(iconSrcOf(w, ctx.initialWeaponIds)).toBe('./assets/weapons/general/weapon_w_sword_common_taomu.png');
    expect(ctx.weaponsById.has('taomujian')).toBe(false);
    expect(ctx.weaponsById.has('w_taomujian')).toBe(false);
  });

  it('缓存初始 idle；reset 后仍 idle（错误态不重试由 mount 保证）', () => {
    resetIconCache();
    expect(iconCacheState('w_sword_common_taomu')).toBe('idle');
  });
});
