/** 索敌（设计 §3.2）：single / multi（沿 s 穿透）/ splash（落点半径）/ aura（格心圆） */
import type { CellKey, EnemyRuntime, RangeCoverage, Vec2 } from '../config/types';
import type { AttackParams } from './weapon';
import { isAttackable } from './range';
import { pointAtS } from '../util/geom';
import { AURA_MAX_TARGETS } from '../config/constants';

export function sortBySDescThenUid(a: EnemyRuntime, b: EnemyRuntime): number {
  if (Math.abs(a.s - b.s) > 1e-9) return b.s - a.s;
  return a.uid - b.uid;
}

export function attackableEnemies(
  params: AttackParams,
  cov: RangeCoverage | undefined,
  enemies: EnemyRuntime[],
): EnemyRuntime[] {
  return enemies.filter(
    (e) => e.alive && e.hp > 0 && (params.antiAir || !e.airborne) && isAttackable(cov, params.range, e.s),
  );
}

export function cellCenterOf(cellKey: CellKey): Vec2 {
  const [c, r] = cellKey.split(',');
  return { x: Number(c) + 0.5, y: Number(r) + 0.5 };
}

/** 攻击可达半径：光环按光环半径，其余按射程 */
export function attackReachOf(params: AttackParams): number {
  if (params.targets.kind === 'aura') {
    return params.targets.radius > 0 ? params.targets.radius : params.range;
  }
  return params.range;
}

/**
 * 该单位此刻能否打到指定敌人。
 * 阻挡判定必须用它兜底：速度可以置 0，但只能停在「确实能被打到」的位置。
 */
export function canAttackEnemy(
  params: AttackParams,
  cov: RangeCoverage | undefined,
  enemy: EnemyRuntime,
  pathPoints: Vec2[],
  cellKey: CellKey,
): boolean {
  if (!enemy.alive || enemy.hp <= 0) return false;
  if (!params.antiAir && enemy.airborne) return false;
  if (params.targets.kind === 'aura') {
    const center = cellCenterOf(cellKey);
    const p = pointAtS(pathPoints, enemy.s);
    return Math.hypot(p.x - center.x, p.y - center.y) <= attackReachOf(params);
  }
  return isAttackable(cov, params.range, enemy.s);
}

export function selectTargets(
  params: AttackParams,
  cov: RangeCoverage | undefined,
  enemies: EnemyRuntime[],
  pathPoints: Vec2[],
  cellKey: CellKey,
): EnemyRuntime[] {
  if (params.targets.kind === 'aura') {
    const center = cellCenterOf(cellKey);
    const radius = params.targets.radius > 0 ? params.targets.radius : params.range;
    return enemies
      .filter((e) => e.alive && e.hp > 0 && (params.antiAir || !e.airborne))
      .filter((e) => {
        const p = pointAtS(pathPoints, e.s);
        return Math.hypot(p.x - center.x, p.y - center.y) <= radius;
      })
      .sort(sortBySDescThenUid)
      .slice(0, AURA_MAX_TARGETS);
  }

  const pool = attackableEnemies(params, cov, enemies).sort(sortBySDescThenUid);
  if (pool.length === 0) return [];
  if (params.targets.kind === 'single') return [pool[0]!];
  if (params.targets.kind === 'multi') return pool.slice(0, Math.max(1, params.targets.count));

  // splash：以最靠山门者为中心，按落点欧氏距离选中
  const primary = pool[0]!;
  const center = pointAtS(pathPoints, primary.s);
  const radius = params.targets.radius > 0 ? params.targets.radius : 0.75;
  return enemies
    .filter((e) => e.alive && e.hp > 0)
    .filter((e) => {
      const p = pointAtS(pathPoints, e.s);
      return Math.hypot(p.x - center.x, p.y - center.y) <= radius;
    })
    .sort(sortBySDescThenUid);
}

/** 选中目标数（UI 展示用） */
export function targetCountLabel(params: AttackParams): string {
  switch (params.targets.kind) {
    case 'single': return '单体';
    case 'multi': return `穿透 ${params.targets.count}`;
    case 'splash': return `溅射 ${params.targets.radius}`;
    case 'aura': return `光环 ${params.targets.radius}`;
  }
}
