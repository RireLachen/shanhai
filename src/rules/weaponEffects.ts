/** v5 武器特效：一次攻击动作只掷一次 proc 骰；onHit/onCrit/onKill 分组派发 */
import type { BattleState, EnemyRuntime, HeroRuntime, WeaponConfig, WeaponEffectConfig } from '../config/types';
import { ENERGY_MAX } from '../config/constants';
import { nextRandom } from '../util/rng';
import { applyKnockback, applyStatus, throttleWeaponEffect } from './effects';
import type { GameContext } from '../config/index';

export interface RolledWeaponEffects {
  onHit: WeaponEffectConfig[];
  proc: WeaponEffectConfig[];
  onCrit: WeaponEffectConfig[];
  onKill: WeaponEffectConfig[];
}

export function rollWeaponEffects(
  state: BattleState,
  _hero: HeroRuntime,
  weapon: WeaponConfig | null,
  _primary: EnemyRuntime | null,
): RolledWeaponEffects {
  const out: RolledWeaponEffects = { onHit: [], proc: [], onCrit: [], onKill: [] };
  if (!weapon?.effects?.length) return out;
  const procs = weapon.effects.filter((e) => e.trigger === 'proc');
  let hit = 0;
  if (procs.length > 0) {
    const r = nextRandom(state.combatRngState);
    state.combatRngState = r.state;
    hit = r.value;
  }
  for (const e of weapon.effects) {
    if (e.trigger === 'proc') {
      if (e.chance !== null && hit < e.chance) out.proc.push(e);
    } else {
      out[e.trigger].push(e);
    }
  }
  return out;
}

/** 对一个目标结算一条武器特效。返回是否实际生效。 */
export function applyWeaponEffect(
  state: BattleState,
  ctx: GameContext,
  hero: HeroRuntime,
  enemy: EnemyRuntime,
  effect: WeaponEffectConfig,
  tick: number,
): boolean {
  if (!enemy.alive) return false;
  const p = effect.params;
  switch (effect.id) {
    case 'burn':
      applyStatus(state, enemy, { id: 'burn', value: p.pct, durationSec: p.sec || 3, sourceUid: hero.uid }, ctx.effects, tick);
      return true;
    case 'defShred':
      applyStatus(state, enemy, { id: 'defShred', value: p.pct, durationSec: p.sec || 3, sourceUid: hero.uid }, ctx.effects, tick);
      return true;
    case 'slow':
      applyStatus(state, enemy, { id: 'slow', value: p.pct || 0.2, durationSec: p.sec || 3, sourceUid: hero.uid }, ctx.effects, tick);
      return true;
    case 'stun':
      applyStatus(state, enemy, { id: 'stun', value: 0, durationSec: p.sec || 0.5, sourceUid: hero.uid }, ctx.effects, tick);
      return true;
    case 'root':
      applyStatus(state, enemy, { id: 'root', value: 1, durationSec: p.sec || 0.8, sourceUid: hero.uid }, ctx.effects, tick);
      return true;
    case 'silence':
      applyStatus(state, enemy, { id: 'silence', value: 0, durationSec: p.sec || 2, sourceUid: hero.uid }, ctx.effects, tick);
      return true;
    case 'mark':
      applyStatus(state, enemy, { id: 'mark', value: p.pct || 0.1, durationSec: p.sec || 4, sourceUid: hero.uid }, ctx.effects, tick);
      return true;
    case 'knockback': {
      const d = applyKnockback(enemy, p.pct || 0.3, tick);
      if (d > 0) state.stats.knockbackApplied = (state.stats.knockbackApplied ?? 0) + 1;
      return d > 0;
    }
    case 'spiritRegen':
      hero.energy = Math.min(ENERGY_MAX, hero.energy + Math.max(1, p.amount || 1));
      return true;
    case 'bounty':
      state.gold += Math.max(1, p.amount || 1);
      state.stats.goldEarned += Math.max(1, p.amount || 1);
      return true;
    default:
      return false;
  }
}

/** onKill 只作用于击杀者自身（回灵/犒赏）。 */
export function applyKillEffects(state: BattleState, hero: HeroRuntime, effects: WeaponEffectConfig[]): void {
  for (const e of effects) {
    if (e.id === 'spiritRegen') hero.energy = Math.min(ENERGY_MAX, hero.energy + Math.max(1, e.params.amount || 1));
    else if (e.id === 'bounty') {
      state.gold += Math.max(1, e.params.amount || 1);
      state.stats.goldEarned += Math.max(1, e.params.amount || 1);
    }
  }
}

export function applyWeaponEffects(
  state: BattleState,
  ctx: GameContext,
  hero: HeroRuntime,
  enemy: EnemyRuntime,
  effects: WeaponEffectConfig[],
  tick: number,
): void {
  for (const e of effects) {
    // 1s 节流只对武器特效；技能不经过这里
    if (!throttleWeaponEffect(state, enemy, tick)) return;
    applyWeaponEffect(state, ctx, hero, enemy, e, tick);
  }
}
