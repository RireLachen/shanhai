import { describe, expect, it } from 'vitest';
import { buildCoverage } from '../../src/rules/range';
import { selectTargets } from '../../src/rules/targeting';
import { attackParamsOf } from '../../src/rules/weapon';
import { enemy, typeDef, weapon } from '../helpers';

const route = { points: [{ x: 0, y: 0 }, { x: 20, y: 0 }], length: 20 };
const table = buildCoverage([[0, 0], [0, 1]], route, [0.75, 2, 3]);
const cov = table.cells['0,0'];

const params = (kind: 'single' | 'multi' | 'splash' | 'aura', count = 1, radius = 0) =>
  attackParamsOf(weapon({ range: 3, targets: { kind, count, radius } }), typeDef());

describe('索敌', () => {
  it('单体选最靠山门（s 最大）', () => {
    const list = [enemy({ uid: 1, s: 1 }), enemy({ uid: 2, s: 2.5 })];
    expect(selectTargets(params('single'), cov, list, route.points, '0,0')[0]!.uid).toBe(2);
  });

  it('穿透按 s 降序取前 N', () => {
    const list = [enemy({ uid: 1, s: 1 }), enemy({ uid: 2, s: 2 }), enemy({ uid: 3, s: 3 })];
    expect(selectTargets(params('multi', 2), cov, list, route.points, '0,0').map((e) => e.uid)).toEqual([3, 2]);
  });

  it('溅射以主目标落点为中心', () => {
    const list = [enemy({ uid: 1, s: 1 }), enemy({ uid: 2, s: 1.2 }), enemy({ uid: 3, s: 9 })];
    const got = selectTargets(params('splash', 1, 0.75), cov, list, route.points, '0,0');
    expect(got.map((e) => e.uid)).toEqual([2, 1]);
  });

  it('光环按格心半径筛，最近 6 个', () => {
    const list = Array.from({ length: 10 }, (_, i) => enemy({ uid: i + 1, s: i * 0.1 }));
    expect(selectTargets(params('aura', 0, 1.5), cov, list, route.points, '0,0').length).toBe(6);
  });

  it('对空过滤：不可对空武器打不到空中单位', () => {
    const list = [enemy({ uid: 1, s: 1, airborne: true })];
    expect(selectTargets(params('single'), cov, list, route.points, '0,0')).toHaveLength(0);
    const p = attackParamsOf(weapon({ range: 3, antiAir: true }), typeDef());
    expect(selectTargets(p, cov, list, route.points, '0,0')).toHaveLength(1);
  });

  it('超出射程的敌人不入选', () => {
    const list = [enemy({ uid: 1, s: 19 })];
    expect(selectTargets(params('single'), cov, list, route.points, '0,0')).toHaveLength(0);
  });
});
