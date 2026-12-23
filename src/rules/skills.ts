/** v5 技能：注册表驱动（1 主效果 + 0–2 修饰），不再使用 v3 的 4 模板 */
import type { EnemyRuntime, SkillConfig, SkillKind, TypeId } from '../config/types';
import { EXCLUSIVE_SKILL_MUL, SKILL_STAR_3_MUL, SKILL_STAR_5_MUL } from '../config/constants';
import type { EffectsConfig } from '../config/types';
import { effectDef } from './effects';

export const TYPE_MAINS: Record<TypeId, SkillKind[]> = {
  melee: ['stun', 'knockback'],
  ranged: ['multihit'],
  pierce: ['pierce'],
  caster: ['chain', 'splash', 'mark'],
  support: ['hasteAura', 'spiritRegen'],
  guard: ['slow', 'root'],
};

export const TYPE_MODS: Record<TypeId, SkillKind[]> = {
  melee: ['slow', 'mark'],
  ranged: ['pierce', 'hasteAura'],
  pierce: ['slow', 'chain'],
  caster: ['splash', 'silence'],
  support: ['bounty', 'mark'],
  guard: ['bounty', 'knockback'],
};

export function skillMultiplier(star: number, exclusiveWeapon: boolean): number {
  const starMul = star >= 5 ? SKILL_STAR_5_MUL : star >= 3 ? SKILL_STAR_3_MUL : 1;
  return starMul * (exclusiveWeapon ? EXCLUSIVE_SKILL_MUL : 1);
}

export function selectSkillTargets(skill: SkillConfig, attackable: EnemyRuntime[]): EnemyRuntime[] {
  const n = Math.max(1, skill.targets);
  return attackable.slice(0, n);
}

export interface SkillStatusPlan {
  id: SkillKind;
  value: number;
  durationSec: number;
}

/** 控制/辅助类参数落到状态；伤害型返回空。 */
export function statusPlans(skill: SkillConfig, registry: EffectsConfig | undefined): SkillStatusPlan[] {
  const out: SkillStatusPlan[] = [];
  const def = effectDef(registry, skill.kind);
  if (!def) return out;
  if (def.category === 'control') {
    if (skill.kind === 'slow') out.push({ id: skill.kind, value: skill.power || 0.3, durationSec: skill.duration || 3 });
    else if (skill.kind === 'knockback') out.push({ id: skill.kind, value: skill.params.distance || 0.4, durationSec: 0 });
    else out.push({ id: skill.kind, value: skill.kind === 'root' ? 1 : 0, durationSec: skill.duration || 1 });
  } else if (def.category === 'support') {
    if (skill.kind === 'mark') out.push({ id: 'mark', value: skill.power || 0.15, durationSec: 4 });
    else if (skill.kind === 'bounty') out.push({ id: 'bounty', value: skill.params.amount || 1, durationSec: 0 });
    else if (skill.kind === 'spiritRegen') out.push({ id: 'spiritRegen', value: skill.params.amount || 1, durationSec: 0 });
    else if (skill.kind === 'hasteAura') out.push({ id: 'hasteAura', value: skill.power || 0.15, durationSec: 4 });
  }
  for (const m of skill.mods) {
    const md = effectDef(registry, m);
    if (!md) continue;
    if (md.category === 'control') {
      if (m === 'slow') out.push({ id: m, value: 0.15, durationSec: 3 });
      else if (m === 'knockback') out.push({ id: m, value: 0.3, durationSec: 0 });
      else out.push({ id: m, value: m === 'root' ? 1 : 0, durationSec: Math.max(0.5, (skill.duration || 1) * 0.5) });
    } else if (m === 'mark') out.push({ id: 'mark', value: 0.1, durationSec: 4 });
    else if (m === 'hasteAura') out.push({ id: 'hasteAura', value: 0.1, durationSec: 4 });
  }
  return out;
}

/** 单个技能对单目标的伤害倍率（每段/每跳）。 */
export function outputMul(skill: SkillConfig): number {
  if (skill.category !== 'output') return 0;
  return Math.max(0, skill.power);
}
