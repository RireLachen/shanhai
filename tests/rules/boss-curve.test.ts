import { describe, expect, it } from 'vitest';
import { level1, makeContext } from '../helpers';
import { enemyMaxHp } from '../../src/rules/damage';

/** v4.2：BOSS 有效血量 = 基血 × 波次成长 × hpScale × bossHpMul（普通怪不吃 bossHpMul） */
function effectiveBossHp(ctx: ReturnType<typeof makeContext>, levelId: string): number {
  const level = ctx.levelsById.get(levelId)!;
  const boss = ctx.enemiesById.get(level.bossId)!;
  return enemyMaxHp(boss.baseHp, level.waveCount, level.hpScale) * level.bossHpMul;
}

describe('v4.2 BOSS 血量曲线', () => {
  it('关 1 BOSS 有效血量不超过 sim 机器人实测可打穿的上限 600', () => {
    // 2026-12-20 用 `npm run sim`（seed 20261220）实测：595 可通关但仅剩 23 HP，544 仅剩 3 HP。
    // 取 600 作为不可逾越的上限，防止后续调参把首关再次变成不可通关。
    const ctx = makeContext();
    const hp = effectiveBossHp(ctx, level1(ctx).id);
    expect(hp).toBeGreaterThan(0);
    expect(hp).toBeLessThanOrEqual(600);
  });

  it('20 关 BOSS 有效血量逐关递增，关 20 回到现基线 ±5%', () => {
    const ctx = makeContext();
    const values = ctx.levels.map((l) => effectiveBossHp(ctx, l.id));
    for (let i = 1; i < values.length; i++) expect(values[i]!).toBeGreaterThan(values[i - 1]!);
    for (const l of ctx.levels) {
      const boss = ctx.enemiesById.get(l.bossId)!;
      const oldEff = enemyMaxHp(boss.baseHp, l.waveCount, l.hpScale);
      expect(effectiveBossHp(ctx, l.id)).toBeLessThanOrEqual(oldEff + 1);
    }
    const baseline20 = 14400 * (1 + 0.1 * 14) * 14.23;
    expect(Math.abs(values[19]! - baseline20) / baseline20).toBeLessThanOrEqual(0.05);
  });
});
