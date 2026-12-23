/** v5 效果结算内核：注册表、硬控免疫、取强、击退、武器特效节流 */
import type { BattleState, Buff, EffectDef, EffectId, EffectsConfig, EnemyRuntime } from '../config/types';
import {
  CONTROL_IMMUNE_TICKS,
  HARD_CONTROL_MAX,
  HARD_CONTROL_WINDOW_TICKS,
  KNOCKBACK_BOSS_RESIST,
  KNOCKBACK_CAP,
  KNOCKBACK_MAX_PER_WINDOW,
  KNOCKBACK_WINDOW_TICKS,
  TICKS_PER_SEC,
  WEAPON_EFFECT_MAX,
  WEAPON_EFFECT_WINDOW_TICKS,
} from '../config/constants';

export function effectDef(registry: EffectsConfig | undefined, id: EffectId): EffectDef | undefined {
  return registry?.effects.find((e) => e.id === id);
}

/** 10s 内第 4 次硬控无效，并进入 4s 免疫。stun/root/block 共用。 */
export function canApplyHardControl(state: BattleState | null, enemy: EnemyRuntime, tick: number): boolean {
  if ((enemy.controlImmuneUntilTick ?? 0) > tick) return false;
  const recent = (enemy.controlLog ?? []).filter((t) => tick - t < HARD_CONTROL_WINDOW_TICKS);
  if (recent.length >= HARD_CONTROL_MAX) {
    enemy.controlLog = recent;
    enemy.controlImmuneUntilTick = tick + CONTROL_IMMUNE_TICKS;
    if (state) {
      state.stats.controlImmune = (state.stats.controlImmune ?? 0) + 1;
      state.fx.push({ kind: 'immune', tick, enemyUid: enemy.uid });
    }
    return false;
  }
  enemy.controlLog = [...recent, tick];
  return true;
}

function existingEffect(enemy: EnemyRuntime, kind: string): Buff | undefined {
  return enemy.effects.find((b) => b.kind === kind);
}

export interface ApplyStatusInput {
  id: EffectId;
  value: number;
  durationSec: number;
  sourceUid: number;
}

/** 统一状态施加：同 ID 取强 / 刷新 / +50% 补偿。 */
export function applyStatus(
  state: BattleState | null,
  enemy: EnemyRuntime,
  input: ApplyStatusInput,
  registry: EffectsConfig | undefined,
  tick: number,
): boolean {
  if (!enemy.alive) return false;
  const def = effectDef(registry, input.id);
  const kind = (def?.statusKey ?? input.id) as Buff['kind'];
  const hard = def?.immunePolicy === 'hardControlShared' || input.id === 'stun' || input.id === 'root' || input.id === 'block';
  if (hard && !canApplyHardControl(state, enemy, tick)) return false;

  const durationTicks = Math.max(0, Math.round(input.durationSec * TICKS_PER_SEC));
  if (kind === 'burn' || kind === 'defShred' || kind === 'slow' || kind === 'stun' || kind === 'root' || kind === 'block' || kind === 'groundAir') {
    const old = existingEffect(enemy, kind);
    const rule = def?.stackRule ?? 'takeStrongRefresh';
    if (!old) {
      enemy.effects.push({ kind, value: input.value, remainTicks: durationTicks, sourceUid: input.sourceUid });
      return true;
    }
    if (rule === 'refreshOnly') {
      old.remainTicks = Math.max(old.remainTicks, durationTicks);
      return true;
    }
    if (rule === 'takeMax' || rule === 'takeMaxRefresh') {
      old.value = Math.max(old.value, input.value);
      old.remainTicks = Math.max(old.remainTicks, durationTicks);
      return true;
    }
    const stronger = input.value > old.value + 1e-9;
    const otherSource = old.sourceUid !== input.sourceUid;
    old.value = Math.max(old.value, input.value);
    old.sourceUid = input.sourceUid;
    const base = Math.max(old.remainTicks, durationTicks);
    // 取强并刷新；另一来源按 PRD 转参数补偿：时长 ×1.5（同源刷新不额外加成）
    old.remainTicks = stronger || otherSource ? Math.round(base * 1.5) : base;
    return true;
  }
  if (input.id === 'silence') {
    enemy.silencedUntilTick = Math.max(enemy.silencedUntilTick ?? 0, tick + durationTicks);
    return true;
  }
  if (input.id === 'mark') {
    enemy.markPct = Math.max(enemy.markPct ?? 0, input.value);
    enemy.markUntilTick = Math.max(enemy.markUntilTick ?? 0, tick + Math.max(durationTicks, 4 * TICKS_PER_SEC));
    return true;
  }
  return false;
}

/** 击退：只改 s；BOSS 25% 距离；6s ≤2 次；不越起点。 */
export function applyKnockback(enemy: EnemyRuntime, distance: number, tick: number): number {
  const recent = (enemy.knockbackLog ?? []).filter((t) => tick - t < KNOCKBACK_WINDOW_TICKS);
  if (recent.length >= KNOCKBACK_MAX_PER_WINDOW) return 0;
  const cap = KNOCKBACK_CAP * (enemy.tier === 'boss' ? 1 - KNOCKBACK_BOSS_RESIST : 1);
  const d = Math.min(cap, Math.max(0, distance));
  if (d <= 0) return 0;
  enemy.s = Math.max(0, enemy.s - d);
  enemy.knockbackLog = [...recent, tick];
  return d;
}

/** 同敌 1s 内 ≤3 个武器特效；技能不受此限。 */
export function throttleWeaponEffect(state: BattleState, enemy: EnemyRuntime, tick: number): boolean {
  const recent = (enemy.weaponEffectTicks ?? []).filter((t) => tick - t < WEAPON_EFFECT_WINDOW_TICKS);
  if (recent.length >= WEAPON_EFFECT_MAX) {
    enemy.weaponEffectTicks = recent;
    state.stats.effectThrottled = (state.stats.effectThrottled ?? 0) + 1;
    return false;
  }
  enemy.weaponEffectTicks = [...recent, tick];
  return true;
}

/** 每 tick 清理过期状态与日志；mark 到期归零。 */
export function tickEnemyV5(enemy: EnemyRuntime, tick: number): void {
  if (enemy.markUntilTick !== undefined && enemy.markUntilTick <= tick) {
    enemy.markPct = 0;
    enemy.markUntilTick = 0;
  }
  if (enemy.silencedUntilTick !== undefined && enemy.silencedUntilTick <= tick) enemy.silencedUntilTick = 0;
  enemy.controlLog = (enemy.controlLog ?? []).filter((t) => tick - t < HARD_CONTROL_WINDOW_TICKS);
  enemy.knockbackLog = (enemy.knockbackLog ?? []).filter((t) => tick - t < KNOCKBACK_WINDOW_TICKS);
  enemy.weaponEffectTicks = (enemy.weaponEffectTicks ?? []).filter((t) => tick - t < WEAPON_EFFECT_WINDOW_TICKS);
}
