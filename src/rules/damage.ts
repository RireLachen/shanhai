/**
 * 伤害唯一入口（设计 §3.7；历史坑 K-02/K-10/K-11/K-13）
 * 全工程只有这里能产出伤害；品阶/将星/武器倍率只在 ATK_final 内各乘一次。
 */
import type { DamageType, Element, HeroConfig, TypeDef, TypeId, WeaponConfig } from '../config/types';
import {
  ARMOR_K,
  ARMOR_PEN_CAP,
  CHAPTER_BOSS_MUL,
  CRIT_MUL,
  CRIT_RATE,
  ENEMY_DEF_PER_WAVE,
  ENEMY_HP_PER_WAVE,
  ENEMY_SPEED_BASE_MUL,
  ENEMY_SPEED_CAP,
  ENEMY_SPEED_PER_WAVE,
  RANK_COEF,
  STAR_COEF_STEP,
} from '../config/constants';
import { attackParamsOf, parseAffix, type AttackParams } from './weapon';
import { counterCombo, elementCounterMul, typeCounterMul } from './typeCounter';

/** ATK_final = 类型基础ATK × 品阶系数 × 将星系 × 武器倍率 × (1 + 词条攻击加成) */
export function atkFinal(hero: HeroConfig, typeDef: TypeDef, star: number, weapon: WeaponConfig | null): number {
  const rankCoef = RANK_COEF[hero.rank] ?? 1;
  const starCoef = 1 + STAR_COEF_STEP * (Math.min(5, Math.max(1, star)) - 1);
  const weaponMul = weapon ? weapon.atkMul : 0.5;
  return typeDef.baseAtk * rankCoef * starCoef * weaponMul;
}

/** 有效破甲：1 − (1−类型穿透)(1−武器破甲)(1−词条)，上限 0.8（D-21） */
export function effectiveArmorPen(typeDef: TypeDef, weapon: WeaponConfig | null, affixPen = 0): number {
  const wp = weapon ? weapon.armorPen : 0;
  const combined = 1 - (1 - typeDef.innateArmorPen) * (1 - wp) * (1 - affixPen);
  return Math.min(ARMOR_PEN_CAP, Math.max(0, combined));
}

export interface DamageInput {
  hero: HeroConfig;
  typeDef: TypeDef;
  star: number;
  weapon: WeaponConfig | null;
  target: { def: number; res: number; element: Element | null; type: TypeId; tags?: string[]; airborne?: boolean; markPct?: number };
  counter: Record<TypeId, Record<TypeId, number>>;
  /** 技能倍率（已含将星与专属强化） */
  skillMul?: number;
  extraMul?: number;
  /** T3 反震：远程来源 ×0.7 */
  reflect?: boolean;
  /** 词条破甲追加 */
  affixArmorPen?: number;
}

export interface DamageResult {
  amount: number;
  crit: boolean;
  atkFinal: number;
  mitigation: number;
  typeMul: number;
  elemMul: number;
  combo: number;
  armorPen: number;
}

/** 公式内核（唯一实现）：英雄与字兵都只经过这里，避免出现第二套伤害入口 */
interface DamageParts {
  atk: number;
  attackerType: TypeId;
  target: { def: number; res: number; type: TypeId };
  counter: Record<TypeId, Record<TypeId, number>>;
  damageType: DamageType;
  armorPen: number;
  critRate: number;
  critMul: number;
  elemMul: number;
  skillMul?: number;
  extraMul?: number;
  takenMul?: number;
}

function damageFromParts(parts: DamageParts, rngValue: number): DamageResult {
  const typeMul = typeCounterMul(parts.counter, parts.attackerType, parts.target.type);
  const combo = counterCombo(typeMul, parts.elemMul);
  const armorRaw = parts.damageType === 'phys' ? parts.target.def : parts.target.res;
  const armor = Math.max(0, armorRaw) * (1 - parts.armorPen);
  const mitigation = armor / (armor + ARMOR_K);
  const crit = rngValue < parts.critRate ? parts.critMul : 1;
  const raw = parts.atk * crit * combo * (1 - mitigation) * (parts.skillMul ?? 1) * (parts.extraMul ?? 1) * (parts.takenMul ?? 1);
  return {
    amount: Math.max(1, Math.floor(raw)),
    crit: crit > 1,
    atkFinal: parts.atk,
    mitigation,
    typeMul,
    elemMul: parts.elemMul,
    combo,
    armorPen: parts.armorPen,
  };
}

export function computeDamage(input: DamageInput, rngValue: number): DamageResult {
  const params: AttackParams = attackParamsOf(input.weapon, input.typeDef);
  const atk = atkFinal(input.hero, input.typeDef, input.star, input.weapon);
  const affix = parseAffix(input.weapon?.affix ?? null);
  const elemMul = elementCounterMul(input.hero.element, input.target.element);
  const armorPen = effectiveArmorPen(input.typeDef, input.weapon, input.affixArmorPen ?? 0);

  let extra = input.extraMul ?? 1;
  for (const t of affix.dmgVsTag) {
    if (input.target.tags?.includes(t.tag)) extra *= 1 + t.value;
  }
  if (affix.antiAirBonus > 0 && input.target.airborne) extra *= 1 + affix.antiAirBonus;
  if (input.reflect) extra *= 0.7;

  return damageFromParts({
    atk,
    attackerType: input.typeDef.id,
    target: { def: input.target.def, res: input.target.res, type: input.target.type },
    counter: input.counter,
    damageType: params.damageType,
    armorPen,
    critRate: CRIT_RATE + affix.critRate,
    critMul: CRIT_MUL + affix.critMul,
    elemMul,
    skillMul: input.skillMul,
    extraMul: extra,
    takenMul: 1 + Math.max(0, input.target.markPct ?? 0),
  }, rngValue);
}

/** 字兵伤害：ATK(L) × 类型克制 × (1 − DEF/(DEF+200))；无五行、无暴击、无破甲（AC-144） */
export function computeSoldierDamage(
  atk: number,
  target: { def: number; type: TypeId },
  counter: Record<TypeId, Record<TypeId, number>>,
): DamageResult {
  return damageFromParts({
    atk,
    attackerType: 'melee',
    target: { def: target.def, res: target.def, type: target.type },
    counter,
    damageType: 'phys',
    armorPen: 0,
    critRate: 0,
    critMul: 1,
    elemMul: 1,
  }, 1);
}

/** v5 技能 ATK：类型基础 × 品阶 × 将星；不含武器倍率、不含空手 0.5（X-v5-07） */
export function atkForSkill(hero: HeroConfig, typeDef: TypeDef, star: number): number {
  const rankCoef = RANK_COEF[hero.rank] ?? 1;
  const starCoef = 1 + STAR_COEF_STEP * (Math.min(5, Math.max(1, star)) - 1);
  return typeDef.baseAtk * rankCoef * starCoef;
}

export interface SkillDamageInput {
  hero: HeroConfig;
  typeDef: TypeDef;
  star: number;
  target: { def: number; res: number; type: TypeId; element: Element | null; markPct: number };
  counter: Record<TypeId, Record<TypeId, number>>;
  skillMul: number;
}

/** 技能伤害：与普攻共用 damageFromParts；critRate=0，不叠武器破甲。 */
export function computeSkillDamage(input: SkillDamageInput, rngValue: number): DamageResult {
  return damageFromParts({
    atk: atkForSkill(input.hero, input.typeDef, input.star),
    attackerType: input.typeDef.id,
    target: { def: input.target.def, res: input.target.res, type: input.target.type },
    counter: input.counter,
    damageType: input.typeDef.damageType,
    armorPen: Math.min(ARMOR_PEN_CAP, input.typeDef.innateArmorPen),
    critRate: 0,
    critMul: 1,
    elemMul: elementCounterMul(input.hero.element, input.target.element),
    skillMul: input.skillMul,
    takenMul: 1 + Math.max(0, input.target.markPct),
  }, rngValue);
}

/* ---------------- 敌人成长（唯一入口，K-11） ---------------- */

export function enemyMaxHp(baseHp: number, waveIndex: number, hpScale: number): number {
  return baseHp * (1 + ENEMY_HP_PER_WAVE * (Math.max(1, waveIndex) - 1)) * hpScale;
}

export function enemyDef(baseDef: number, waveIndex: number): number {
  return baseDef * (1 + ENEMY_DEF_PER_WAVE * (Math.max(1, waveIndex) - 1));
}

export function enemyRes(baseRes: number, waveIndex: number): number {
  return baseRes * (1 + ENEMY_DEF_PER_WAVE * (Math.max(1, waveIndex) - 1));
}

/**
 * 敌人移速唯一入口（v5.1）：baseMul 由调用方给出「绝对基准倍率」，本函数不做任何二次折扣。
 * baseMul 必须来自 baseMulOfWave()，保证 speedByWave 直接替换 0.75 而不是与其相乘。
 */
export function enemySpeed(baseSpeed: number, waveIndex: number, speedFactor: number, baseMul: number): number {
  const waveMul = Math.min(ENEMY_SPEED_CAP, 1 + ENEMY_SPEED_PER_WAVE * (Math.max(1, waveIndex) - 1));
  return baseSpeed * baseMul * speedFactor * waveMul;
}

/**
 * 波次绝对基准倍率（v5.1 裁决）：speedByWave 直接替换 0.75；波 ≥6 或数据缺失时回落到 fallback。
 * 全工程唯一允许引用 ENEMY_SPEED_BASE_MUL 的地方就是本函数的默认值（V5-13 静态检查）。
 */
export function baseMulOfWave(speedByWave: readonly number[] | undefined, waveIndex: number, fallback = ENEMY_SPEED_BASE_MUL): number {
  if (!speedByWave || speedByWave.length === 0) return fallback;
  if (waveIndex > 5) return fallback;
  return speedByWave[Math.max(1, waveIndex) - 1] ?? fallback;
}

export function bossHpMul(isChapterBoss: boolean): number {
  return isChapterBoss ? CHAPTER_BOSS_MUL : 1;
}

/** 远程伤害来源标记（弓弩/枪矛），T3 反震判定 */
export function damageTypeOf(weapon: WeaponConfig | null, typeDef: TypeDef): DamageType {
  return weapon ? weapon.damageType : typeDef.damageType;
}
