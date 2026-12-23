/** 经济与星级（设计 §3.12；B9） */
import type { LevelConfig } from '../config/types';
import { EMERGENCY_DRAW_COST, EXPAND_COSTS, KILL_PER_DRAW, DRAW_CHARGE_MAX, SHUFFLE_COST, WAVE_GOLD_BASE, WAVE_GOLD_PER } from '../config/constants';

export function expandCost(level: LevelConfig, stage: number): number | null {
  const exp = level.expansions[stage];
  return exp ? exp.cost : null;
}

export function expandGain(level: LevelConfig, stage: number): number {
  return level.expansions[stage]?.add ?? 0;
}

export function expandCosts(level: LevelConfig): number[] {
  return level.expansions.map((e) => e.cost);
}

/** 祈字次数 = min(2, floor(killWeight/8) − drawsUsed) */
export function drawCharges(killCount: number, drawsUsed: number): number {
  return Math.min(DRAW_CHARGE_MAX, Math.max(0, Math.floor(killCount / KILL_PER_DRAW) - drawsUsed));
}

export function waveGold(waveIndex: number): number {
  return WAVE_GOLD_BASE + WAVE_GOLD_PER * waveIndex;
}

export function emergencyCost(): number {
  return EMERGENCY_DRAW_COST;
}

export function shuffleCost(): number {
  return SHUFFLE_COST;
}

/** ★★ = 通关且结束时气运 ≥ 阈值（默认 15） */
export function starsForQi(qi: number, twoStarQi: number): 1 | 2 {
  return qi >= twoStarQi ? 2 : 1;
}

export function expandSequence(): readonly number[] {
  return EXPAND_COSTS;
}
