import { describe, expect, it } from 'vitest';
import { feedHero, feedProgress, feedTile, levelFromTotal, ptsOf, starFromFeed } from '../../src/rules/feed';
import type { SkillConfig } from '../../src/config/types';

const skill = { id: 's', name: 's', category: 'output', kind: 'pierce', trigger: 'spirit', targets: 1, power: 1, duration: 0, params: { hits: 0, jumps: 0, amount: 0, distance: 0 }, mods: [] } as SkillConfig;

describe('v5 投喂：三条入口共用 feedProgress', () => {
  it('字↔字、字→英雄、一键投入的基础换算一致', () => {
    const direct = feedProgress('渡', 1, 0, ptsOf(1));
    const tile = feedTile({ char: '渡', level: 1, feedPoints: 0 }, { char: '渡', level: 1 });
    expect(tile.total).toBe(direct.total);
    expect(tile.levelAfter).toBe(direct.levelAfter);
    expect(tile.progress).toBeCloseTo(direct.progress, 8);

    const hero = { bornStar: 1 as const, star: 1 as const, starPoints: 0 };
    const h = feedHero(hero, skill, ['渡'], { char: '渡', level: 1 });
    expect(h.starPoints).toBe(1);
    expect(h.progress).toBeCloseTo(1 / 12, 8);
  });

  it('目标 L1 + 材料 L1 = L2；目标 L2 再收 L1 = 2/4 进度', () => {
    const first = feedTile({ char: '渡', level: 1, feedPoints: 0 }, { char: '渡', level: 1 });
    expect(first.levelAfter).toBe(2);
    expect(first.feedPoints).toBe(0);
    const second = feedTile({ char: '渡', level: 2, feedPoints: first.feedPoints }, { char: '渡', level: 1 });
    expect(second.levelAfter).toBe(2);
    expect(second.progress).toBeCloseTo(0.25, 8);
  });

  it('累计 120 点恰好 L5；L5 后拒绝继续投喂', () => {
    expect(levelFromTotal(119)).toBe(4);
    expect(levelFromTotal(120)).toBe(5);
    const capped = feedTile({ char: '渡', level: 5, feedPoints: 0 }, { char: '渡', level: 1 });
    expect(capped.ok).toBe(false);
  });

  it('异字不可投喂', () => {
    expect(feedTile({ char: '渡', level: 1, feedPoints: 0 }, { char: '村', level: 1 }).ok).toBe(false);
  });

  it('将星 12 点升 2★、120 点升满 5★', () => {
    expect(starFromFeed(1, 11).star).toBe(1);
    expect(starFromFeed(1, 12).star).toBe(2);
    expect(starFromFeed(1, 120).star).toBe(5);
    const h = feedHero({ bornStar: 1, star: 1, starPoints: 0 }, skill, ['渡'], { char: '渡', level: 5 });
    expect(h.starPoints).toBe(120);
    expect(h.star).toBe(5);
  });

  it('非配方字不可投喂英雄', () => {
    const h = feedHero({ bornStar: 1, star: 1, starPoints: 0 }, skill, ['孙', '悟', '空'], { char: '渡', level: 1 });
    expect(h.ok).toBe(false);
    expect(h.code).toBe('NOT_RECIPE_CHAR');
  });

  it('出生 4★：48 点升 5★，之后拒绝继续投喂且不溢出（AC-178）', () => {
    expect(starFromFeed(4, 47).star).toBe(4);
    expect(starFromFeed(4, 48).star).toBe(5);
    const capped = feedHero({ bornStar: 4, star: 5, starPoints: 48 }, skill, ['渡'], { char: '渡', level: 5 });
    expect(capped.ok).toBe(false);
    expect(capped.code).toBe('STAR_CAP');
    expect(capped.starPoints).toBe(48);
  });
});
