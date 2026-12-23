/**
 * 武器：攻击模式推导、装备状态机守卫、词条 DSL（设计 §2.3 / §3.8 / §3.7.4）
 * 纯函数：不读全局、不抛异常（返回拒绝码）。
 */
import type { HeroConfig, RejectCode, TypeDef, WeaponConfig, WeaponTargets } from '../config/types';
import { TEXT } from '../config/constants';

export interface AttackParams {
  range: number;
  atkSpeed: number;
  targets: WeaponTargets;
  antiAir: boolean;
  damageType: 'phys' | 'magic';
  armorPen: number;
  atkMul: number;
}

/** 空手参数：ATK ×0.5；射程/攻速 = 类型 ×0.8；单目标；不可对空；破甲 0（D-20） */
export function emptyHandParams(typeDef: TypeDef): AttackParams {
  return {
    range: typeDef.baseRange * 0.8,
    atkSpeed: typeDef.baseAtkSpeed * 0.8,
    targets: { kind: typeDef.targetKind, count: 1, radius: 0 },
    antiAir: false,
    damageType: typeDef.damageType,
    armorPen: 0,
    atkMul: 0.5,
  };
}

export function attackParamsOf(weapon: WeaponConfig | null, typeDef: TypeDef): AttackParams {
  if (!weapon) return emptyHandParams(typeDef);
  return {
    range: weapon.range,
    atkSpeed: weapon.atkSpeed,
    targets: weapon.targets,
    antiAir: weapon.antiAir,
    damageType: weapon.damageType,
    armorPen: weapon.armorPen,
    atkMul: weapon.atkMul,
  };
}

/* ---------------- 词条 DSL ---------------- */

export interface Affix {
  critRate: number;
  critMul: number;
  dmgVsTag: { tag: string; value: number }[];
  knockback: number;
  slowOnHit: number;
  burn: { pct: number; sec: number } | null;
  defShred: { value: number; sec: number } | null;
  stunOnHit: { p: number; sec: number } | null;
  antiAirBonus: number;
  block: number | null;
  dmgReduceAura: number;
  speedDebuffAura: number;
  groundAir: number | null;
}

export function emptyAffix(): Affix {
  return { critRate: 0, critMul: 0, dmgVsTag: [], knockback: 0, slowOnHit: 0, burn: null, defShred: null, stunOnHit: null, antiAirBonus: 0, block: null, dmgReduceAura: 0, speedDebuffAura: 0, groundAir: null };
}

export function parseAffix(affix: string | null | undefined): Affix {
  const out = emptyAffix();
  if (!affix) return out;
  for (const part of affix.split(';')) {
    const [name, ...args] = part.split(':');
    const n0 = Number(args[0]);
    switch (name) {
      case 'critRate': out.critRate += n0; break;
      case 'critMul': out.critMul += n0; break;
      case 'dmgVsTag': out.dmgVsTag.push({ tag: args[0] ?? '', value: Number(args[1] ?? 0) }); break;
      case 'knockback': out.knockback += n0; break;
      case 'slowOnHit': out.slowOnHit = Math.max(out.slowOnHit, n0); break;
      case 'burn': out.burn = { pct: n0, sec: Number(args[1] ?? 3) }; break;
      case 'defShred': out.defShred = { value: n0, sec: Number(args[1] ?? 3) }; break;
      case 'stunOnHit': out.stunOnHit = { p: n0, sec: Number(args[1] ?? 0.3) }; break;
      case 'antiAirBonus': out.antiAirBonus += n0; break;
      case 'block': out.block = n0; break;
      case 'dmgReduceAura': out.dmgReduceAura = Math.max(out.dmgReduceAura, n0); break;
      case 'speedDebuffAura': out.speedDebuffAura = Math.max(out.speedDebuffAura, n0); break;
      case 'groundAir': out.groundAir = n0; break;
      default: break;
    }
  }
  return out;
}

/* ---------------- 装备状态机 ---------------- */

export type EquipFail = { ok: false; code: RejectCode; message: string };
export type EquipOk = { ok: true };

export interface EquipCtx {
  hero: HeroConfig;
  typeDef: TypeDef;
  weapon: WeaponConfig;
  carried: string[];
  /** 该武器当前被哪个 heroUid 占用（null = 空闲） */
  equippedBy: number | null;
  heroUid: number;
  /** 占用者英雄名（用于「该武器已被{名}装备」文案；缺省走通用文案） */
  holderName?: string;
  /** 专属武器的主人英雄名（用于「专属武器仅限{名}使用」文案） */
  ownerName?: string;
}

/** 3.8.2 守卫：携带 / 类型 / 专属 / 占用（判定顺序按 PRD：类型 → 专属 → 占用） */
export function canEquip(ctx: EquipCtx): EquipOk | EquipFail {
  const { hero, typeDef, weapon, carried, equippedBy, heroUid } = ctx;
  if (!carried.includes(weapon.id)) return { ok: false, code: 'W_NOT_CARRIED', message: TEXT.weaponNotCarried };
  if (!classAllowed(typeDef, weapon)) return { ok: false, code: 'W_TYPE_MISMATCH', message: typeMismatchMessage(typeDef) };
  if (weapon.kind === 'exclusive') {
    if (weapon.ownerHeroId !== hero.id) {
      return {
        ok: false,
        code: 'W_EXCLUSIVE_OTHER',
        message: ctx.ownerName ? `专属武器仅限${ctx.ownerName}使用` : TEXT.weaponExclusiveOther,
      };
    }
  }
  if (equippedBy !== null && equippedBy !== heroUid) {
    return {
      ok: false,
      code: 'W_IN_USE',
      message: ctx.holderName ? `该武器已被${ctx.holderName}装备，请先卸下` : TEXT.weaponInUse,
    };
  }
  return { ok: true };
}

/** 类型硬映射：weaponClass ∈ typeDef.weaponClasses */
export function classAllowed(typeDef: TypeDef, weapon: WeaponConfig): boolean {
  return typeDef.weaponClasses.includes(weapon.weaponClass);
}

export function typeMismatchMessage(typeDef: TypeDef): string {
  return `该武器仅限${typeDef.name.replace(/型$/, '')}型`;
}

/** 是否远程伤害来源（T3 反震只针对弓弩/枪矛） */
export function isRangedSource(weapon: WeaponConfig | null): boolean {
  if (!weapon) return false;
  return weapon.weaponClass === 'bow' || weapon.weaponClass === 'spear';
}
