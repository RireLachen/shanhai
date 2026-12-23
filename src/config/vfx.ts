/**
 * v7 七类攻击表现配置与三档状态机（§5.3 / §5.7 / §5.12）。
 * 纯函数：时钟与 FPS 由调用方注入，便于单测；渲染层只读。
 * 表现开关复用 settings.effect（on/keyOnly/off），不新增存档字段（X-v7-11）。
 */
import type { WeaponClass } from './types';
import {
  VFX_HIGH_FPS,
  VFX_HIGH_HOLD_MS,
  VFX_LOW_CAP_SCALE,
  VFX_LOW_DURATION_SCALE,
  VFX_LOW_FPS,
  VFX_LOW_HOLD_MS,
  VFX_OFF_FPS,
  VFX_OFF_HOLD_MS,
} from './constants';

export type VfxTier = 'high' | 'low' | 'off';
export type VfxPool = 'flying' | 'melee' | 'heroRadical' | 'soldierRadical' | 'hit';
export type VfxProjectile = 'arrow' | 'orb' | 'wave' | null;

export interface WeaponVfxSpec {
  durationMs: number;
  /** 视觉命中帧；弓为 0 且 impactMode='arrival' */
  impactMs: number;
  projectile: VfxProjectile;
  /** 格/秒；无飞行体为 0 */
  speedCellsPerSec: number;
  maxLifeMs: number;
  /** 高档单类并发上限 */
  cap: number;
  pool: 'flying' | 'melee';
  shake: boolean;
  impactMode: 'arrival' | 'frame' | 'arrivalOrFrame';
}

/** 数值与 PRD 4.2 / DV-282~284 一一对应；渲染层只读 */
/** 用户反馈表现偏小：视觉尺寸统一 ×1.5；时长/弹速/命中帧/并发池不随之变化 */
export const VFX_VISUAL_SCALE = 1.5;

export const WEAPON_VFX: Record<WeaponClass, WeaponVfxSpec> = {
  bow: { durationMs: 200, impactMs: 0, projectile: 'arrow', speedCellsPerSec: 16, maxLifeMs: 500, cap: 12, pool: 'flying', shake: false, impactMode: 'arrival' },
  spear: { durationMs: 160, impactMs: 60, projectile: null, speedCellsPerSec: 0, maxLifeMs: 0, cap: 12, pool: 'melee', shake: false, impactMode: 'frame' },
  sword: { durationMs: 180, impactMs: 60, projectile: null, speedCellsPerSec: 0, maxLifeMs: 0, cap: 12, pool: 'melee', shake: false, impactMode: 'frame' },
  axe: { durationMs: 320, impactMs: 160, projectile: null, speedCellsPerSec: 0, maxLifeMs: 0, cap: 6, pool: 'melee', shake: true, impactMode: 'frame' },
  talisman: { durationMs: 260, impactMs: 180, projectile: 'orb', speedCellsPerSec: 10, maxLifeMs: 500, cap: 8, pool: 'flying', shake: false, impactMode: 'arrivalOrFrame' },
  music: { durationMs: 300, impactMs: 100, projectile: 'wave', speedCellsPerSec: 0, maxLifeMs: 0, cap: 6, pool: 'flying', shake: false, impactMode: 'frame' },
  heavy: { durationMs: 360, impactMs: 200, projectile: null, speedCellsPerSec: 0, maxLifeMs: 0, cap: 4, pool: 'melee', shake: true, impactMode: 'frame' },
};

export interface VfxBudget {
  flying: 24;
  melee: 16;
  heroRadical: 12;
  soldierRadical: 12;
  hit: 48;
  queue: 1024;
}

export const VFX_BUDGET: VfxBudget = { flying: 24, melee: 16, heroRadical: 12, soldierRadical: 12, hit: 48, queue: 1024 };

export interface VfxSample {
  fps: number;
  dtMs: number;
}

export interface VfxState {
  tier: VfxTier;
  reason: 'auto' | 'manual' | 'reduced';
  lowAccumMs: number;
  offAccumMs: number;
  highAccumMs: number;
}

export function initialVfxState(manual: 'on' | 'off' | 'keyOnly', reducedMotion = false): VfxState {
  if (reducedMotion) return { tier: 'off', reason: 'reduced', lowAccumMs: 0, offAccumMs: 0, highAccumMs: 0 };
  if (manual === 'off') return { tier: 'off', reason: 'manual', lowAccumMs: 0, offAccumMs: 0, highAccumMs: 0 };
  if (manual === 'keyOnly') return { tier: 'low', reason: 'manual', lowAccumMs: 0, offAccumMs: 0, highAccumMs: 0 };
  return { tier: 'high', reason: 'auto', lowAccumMs: 0, offAccumMs: 0, highAccumMs: 0 };
}

/**
 * 三档滞回（§5.7）：
 * - 手动 off / reduced-motion 锁定，自动逻辑不得打开；
 * - 自动 on：高档 <50 3s → 低；<40 3s → 关；低/关 ≥55 10s → 高；
 * - 手动 keyOnly：上限为低，<40 3s 仍可降到关，≥55 10s 只回到低。
 */
export function nextVfxState(
  prev: VfxState,
  sample: VfxSample,
  manual: 'on' | 'off' | 'keyOnly',
  reducedMotion: boolean,
): VfxState {
  const dt = Math.max(0, Math.min(50, sample.dtMs));
  if (reducedMotion) return { tier: 'off', reason: 'reduced', lowAccumMs: 0, offAccumMs: 0, highAccumMs: 0 };
  if (manual === 'off') return { tier: 'off', reason: 'manual', lowAccumMs: 0, offAccumMs: 0, highAccumMs: 0 };

  const lowAccumMs = sample.fps < VFX_LOW_FPS ? prev.lowAccumMs + dt : 0;
  const offAccumMs = sample.fps < VFX_OFF_FPS ? prev.offAccumMs + dt : 0;
  const highAccumMs = sample.fps >= VFX_HIGH_FPS ? prev.highAccumMs + dt : 0;

  let tier = prev.tier;
  if (tier === 'high' && lowAccumMs >= VFX_LOW_HOLD_MS) tier = 'low';
  if (tier !== 'off' && offAccumMs >= VFX_OFF_HOLD_MS) tier = 'off';
  if (tier !== 'high' && highAccumMs >= VFX_HIGH_HOLD_MS) tier = 'high';
  // keyOnly：档位上限为低（恢复也不回高）
  if (manual === 'keyOnly') tier = tier === 'high' ? 'low' : tier;

  const reason: VfxState['reason'] = prev.reason === 'manual' && tier === 'low' && manual === 'keyOnly' ? 'manual' : 'auto';
  return { tier, reason, lowAccumMs, offAccumMs, highAccumMs };
}

/** 档位参数：低档时长 ×0.6、并发 ×0.5；关档只留描边 + 数字 */
export function vfxScaleOf(tier: VfxTier): { durationScale: number; capScale: number; outlineOnly: boolean } {
  if (tier === 'off') return { durationScale: 0, capScale: 0, outlineOnly: true };
  if (tier === 'low') return { durationScale: VFX_LOW_DURATION_SCALE, capScale: VFX_LOW_CAP_SCALE, outlineOnly: false };
  return { durationScale: 1, capScale: 1, outlineOnly: false };
}

/** 分池上限（高档），低档按 capScale 折半并向下取整 */
export function poolCapOf(tier: VfxTier, pool: 'flying' | 'melee'): number {
  const base = pool === 'flying' ? VFX_BUDGET.flying : VFX_BUDGET.melee;
  if (tier === 'off') return 0;
  if (tier === 'low') return Math.floor(base * VFX_LOW_CAP_SCALE);
  return base;
}
