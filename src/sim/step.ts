/** 固定步长 1/30s 推进（§3.10 十二阶段）；渲染只读快照 */
import type { BattleState, EnemyRuntime, LevelConfig, WaveConfig } from '../config/types';
import type { GameContext } from '../config/index';
import { ENERGY_MAX, FX_QUEUE_MAX, KILL_PER_DRAW, MAX_STEPS_PER_FRAME, SKILL_MIN_INTERVAL_TICKS, TICKS_PER_SEC } from '../config/constants';
import { ELEMENT_CYCLE, splitTriggers } from '../rules/boss';
import { castHeroSkill, cooldownFor, killEnemy, makeEnemyRuntime, performHeroAttack, performSoldierAttack } from './combat';
import { tickEnemyV5 } from '../rules/effects';
import { boardSignature, hasLongCandidate, recomputeCandidates, selectionSignature } from '../state/candidates';
import { attackReachOf, canAttackEnemy, cellCenterOf } from '../rules/targeting';
import { dist, pointAtS } from '../util/geom';
import { isSoldierChar } from '../rules/soldier';
import { attackParamsOf } from '../rules/weapon';
import { attackCellOf } from '../rules/heroCell';

function buildSpawnQueue(level: LevelConfig, wave: WaveConfig, startTick: number): { enemyId: string; atTick: number }[] {
  const out: { enemyId: string; atTick: number }[] = [];
  for (const group of wave.groups) {
    for (let i = 0; i < group.count; i++) {
      out.push({ enemyId: group.enemyId, atTick: startTick + Math.round((group.delaySec + i * group.intervalSec) * TICKS_PER_SEC) });
    }
  }
  out.sort((a, b) => a.atTick - b.atTick || (a.enemyId < b.enemyId ? -1 : 1));
  return out;
}

function spawn(state: BattleState, ctx: GameContext, level: LevelConfig, enemyId: string, s: number): EnemyRuntime | null {
  const e = makeEnemyRuntime(state, { ctx, level }, enemyId, s, state.waveIndex);
  if (e) state.enemies.push(e);
  return e;
}

function blockRadius(hero: { heroId: string; weaponId: string | null }, ctx: GameContext): number {
  const cfg = ctx.heroesById.get(hero.heroId);
  if (!cfg) return 0;
  if (cfg.type === 'guard') return 0.8;
  const w = hero.weaponId ? ctx.weaponsById.get(hero.weaponId) : null;
  if (w?.affix?.includes('block')) return 1.0;
  return 0;
}

function effectiveSpeed(state: BattleState, ctx: GameContext, level: LevelConfig, e: EnemyRuntime): number {
  let speed = e.speed;
  let slow = 0;
  let rooted = false;
  let stunned = false;
  for (const b of e.effects) {
    if (b.kind === 'slow') slow = Math.max(slow, b.value);
    if (b.kind === 'root') rooted = true;
    // block（格挡）与 stun/root 同属 hardControl 组，同样按停止移动结算
    if (b.kind === 'stun' || b.kind === 'block') stunned = true;
  }
  // 辅助光环减速
  for (const hero of Object.values(state.heroes)) {
    const cfg = ctx.heroesById.get(hero.heroId);
    if (!cfg || cfg.type !== 'support') continue;
    const radius = 1.5;
    const at = attackCellOf(state, ctx, level, hero);
    if (dist(cellCenterOf(at), pointAtS(level.route.points, e.s)) <= radius) slow = Math.max(slow, 0.15);
  }
  speed *= 1 - Math.min(0.85, slow);
  if (rooted || stunned) speed = 0;
  if (!e.airborne) {
    const coverage = ctx.coverage(level).cells;
    for (const hero of Object.values(state.heroes)) {
      const r = blockRadius(hero, ctx);
      if (r <= 0) continue;
      const cfg = ctx.heroesById.get(hero.heroId);
      const typeDef = cfg ? ctx.typesById.get(cfg.type) : undefined;
      if (!cfg || !typeDef) continue;
      const weapon = hero.weaponId ? ctx.weaponsById.get(hero.weaponId) ?? null : null;
      const params = attackParamsOf(weapon, typeDef);
      const at = attackCellOf(state, ctx, level, hero);
      // 关键：阻挡只能停在「该单位确实打得到」的位置。
      // 守护 0.8 / 盾 1.0 都可能大于空手 0.6 或近战 0.75，直接冻结会形成永久死区。
      const stopR = Math.min(r, Math.max(0.05, attackReachOf(params) - 0.01));
      if (dist(cellCenterOf(at), pointAtS(level.route.points, e.s)) > stopR) continue;
      if (canAttackEnemy(params, coverage[at], e, level.route.points, at)) {
        speed = 0;
        break;
      }
    }
  }
  return speed;
}

function tickEnemyEffects(e: EnemyRuntime, tick: number): void {
  for (const b of e.effects) b.remainTicks -= 1;
  e.effects = e.effects.filter((b) => b.remainTicks > 0);
  tickEnemyV5(e, tick);
}

function bossTick(state: BattleState, ctx: GameContext, level: LevelConfig, e: EnemyRuntime): void {
  if (!e.boss || !e.alive) return;
  const stunned = e.effects.some((b) => b.kind === 'stun');
  if (stunned) return;
  // v5 沉默：暂停 T1 轮转 / T2 分裂 / T4 召唤的计时。
  // 做法是把下一次触发时刻逐 tick 后移，解除沉默后不补触发（否则等于「静默结束立刻爆发」）。
  if ((e.silencedUntilTick ?? 0) > state.tick) {
    if (e.boss.templates.includes('T1')) e.boss.nextRotateTick += 1;
    if (e.boss.templates.includes('T4')) e.boss.nextSummonTick += 1;
    return;
  }
  if (e.boss.templates.includes('T1') && state.tick >= e.boss.nextRotateTick) {
    e.boss.rotateIndex = (e.boss.rotateIndex + 1) % ELEMENT_CYCLE.length;
    e.element = ELEMENT_CYCLE[e.boss.rotateIndex] ?? e.element;
    e.boss.nextRotateTick = state.tick + 20 * TICKS_PER_SEC;
    e.boss.rotateUntilTick = state.tick + 3 * TICKS_PER_SEC;
  }
  if (e.boss.templates.includes('T4') && state.tick >= e.boss.nextSummonTick) {
    e.boss.nextSummonTick = state.tick + 15 * TICKS_PER_SEC;
    for (let i = 0; i < 2; i++) spawn(state, ctx, level, 'yao', Math.max(0, e.s - 0.4 - i * 0.4));
  }
  if (e.boss.templates.includes('T2')) {
    const hits = splitTriggers(e.maxHp, e.hp, e.boss.splitDone);
    for (const th of hits) {
      e.boss.splitDone.push(th);
      const child = makeEnemyRuntime(state, { ctx, level }, e.enemyId, Math.max(0, e.s - 0.2), state.waveIndex);
      if (child) {
        child.hp = Math.max(1, e.maxHp * 0.35);
        child.maxHp = Math.max(1, e.maxHp * 0.35);
        child.speed *= 0.7;
        if (child.boss) {
          child.boss.templates = [];
          child.boss.splitDone = [0.7, 0.4];
          child.boss.reflectActive = false;
        }
        state.enemies.push(child);
      }
    }
  }
}

/** 单步推进：只修改传入的 state（调用方负责克隆） */
export function stepBattle(state: BattleState, ctx: GameContext, level: LevelConfig, autoSkill = true): void {
  if (state.phase === 'victory' || state.phase === 'defeat') return;
  state.tick += 1;
  state.stats.elapsedTicks += 1;
  const tick = state.tick;

  // 1. 状态衰减
  for (const e of state.enemies) if (e.alive) tickEnemyEffects(e, tick);
  for (const hero of Object.values(state.heroes)) {
    for (const b of hero.buffs) b.remainTicks -= 1;
    hero.buffs = hero.buffs.filter((b) => b.remainTicks > 0);
  }

  // 2. BOSS 行为
  for (const e of [...state.enemies]) if (e.alive) bossTick(state, ctx, level, e);

  // 3. 移动 + 漏怪
  for (const e of state.enemies) {
    if (!e.alive) continue;
    const speed = effectiveSpeed(state, ctx, level, e);
    e.s += (speed * 1) / TICKS_PER_SEC;
    if (e.s >= level.route.length) {
      e.alive = false;
      state.stats.leaks += 1;
      state.qi -= e.leakCost;
      // 关底 BOSS 本体漏过山门：只扣气运，但不得据此判定通关（PRD 9.2 / D-04）
      if (e.tier === 'boss' && (!e.boss || e.boss.templates.length > 0)) state.bossLeaked = true;
    }
  }

  // 4. 燃烧结算
  for (const e of state.enemies) {
    if (!e.alive) continue;
    for (const b of e.effects) {
      if (b.kind !== 'burn') continue;
      e.hp -= (b.value * e.maxHp) / TICKS_PER_SEC;
    }
    if (e.hp <= 0) killEnemy(state, e, { ctx, level });
  }

  // 5. 波次 / 刷怪
  if (state.phase === 'prep') {
    state.prepTicksLeft -= 1;
    if (state.prepTicksLeft <= 0) {
      const wave = level.waves[state.waveIndex - 1];
      if (wave) {
        state.phase = 'wave';
        state.spawnQueue = buildSpawnQueue(level, wave, tick);
      }
    }
  } else if (state.phase === 'wave') {
    while (state.spawnQueue.length > 0 && (state.spawnQueue[0]?.atTick ?? Infinity) <= tick) {
      const next = state.spawnQueue.shift();
      if (next) spawn(state, ctx, level, next.enemyId, 0);
    }
    const alive = state.enemies.some((e) => e.alive);
    if (state.spawnQueue.length === 0 && !alive) {
      const wave = level.waves[state.waveIndex - 1];
      if (wave) {
        state.gold += wave.rewardGold;
        state.stats.goldEarned += wave.rewardGold;
      }
      if (wave?.isBossWave) {
        // 只有击杀关底 BOSS 才通关；BOSS 漏过山门按失败结算（气运已扣 10）
        state.phase = state.bossLeaked ? 'defeat' : 'victory';
      } else {
        state.waveIndex += 1;
        state.phase = 'prep';
        state.bossLeaked = false;
        state.prepTicksLeft = (level.waves[state.waveIndex - 1]?.prepSec ?? 5) * TICKS_PER_SEC;
        state.spawnQueue = [];
      }
    }
  }

  // 6. 英雄攻击 / 充能 / 技能
  for (const hero of Object.values(state.heroes)) {
    if (state.tick < hero.stopUntilTick) continue;
    // v5：冷却挂在英雄对象上，交换不重置；仅「交换当 tick 不攻击」，其余 tick 冷却照常递减（AC-170）
    if (hero.cooldownTicks > 0) hero.cooldownTicks -= 1;
    const swapLocked = (state.swapLockUntilTick ?? 0) > state.tick;
    if (!swapLocked && hero.cooldownTicks <= 0) {
      const attacked = performHeroAttack(state, hero, { ctx, level });
      hero.cooldownTicks = attacked ? cooldownFor(hero, state, { ctx, level }) : 3;
    }
    if (autoSkill && state.phase === 'wave' && hero.energy >= ENERGY_MAX && state.tick - (hero.lastSkillTick ?? -9999) >= SKILL_MIN_INTERVAL_TICKS) {
      castHeroSkill(state, hero, { ctx, level });
    }
  }

  // 6.5 字兵攻击（普通字落台即兵；英雄字不进入此循环，因此单摆 0 伤害）
  const cfg = ctx.soldiers;
  if (cfg) {
    const interval = Math.max(1, Math.round(TICKS_PER_SEC / Math.max(0.05, cfg.atkSpeed)));
    for (const key of Object.keys(state.cells).sort()) {
      const cell = state.cells[key];
      if (!cell || cell.content.kind !== 'char') continue;
      const tile = state.tiles[cell.content.tileId];
      if (!tile) { delete state.soldierCooldowns[cell.content.tileId]; continue; }
      if (!isSoldierChar(ctx, level, tile.char)) continue;
      const cd = state.soldierCooldowns[tile.tileId] ?? 0;
      if (cd > 0) {
        state.soldierCooldowns[tile.tileId] = cd - 1;
        continue;
      }
      const attacked = performSoldierAttack(state, key, tile, { ctx, level });
      state.soldierCooldowns[tile.tileId] = attacked ? interval : 3;
    }
  }

  // 7. 清理
  state.enemies = state.enemies.filter((e) => e.alive);
  state.drawCharges = Math.min(2, Math.max(0, Math.floor(state.killCount / KILL_PER_DRAW) - state.drawsUsed));

  // 8. 失败判定
  if (state.qi <= 0) {
    state.qi = 0;
    state.phase = 'defeat';
    return;
  }

  // 9. 候选重算（签名变化或脏标记，每 3 tick 检查一次）
  if (state.candidatesDirty || tick % 3 === 0) {
    const sig = boardSignature(state.cells) + '#' + selectionSignature(state);
    if (state.candidatesDirty || sig !== state.boardSignature) {
      recomputeCandidates(state, ctx, level);
      if (hasLongCandidate(state) && !state.pendingMerge) {
        state.pendingMerge = { candidates: state.candidates, openedAtTick: tick };
      }
    }
  }

  // 10. v7：视觉事件队列上限（丢最旧视觉，不影响伤害与结算）
  if (state.fx.length > FX_QUEUE_MAX) state.fx.splice(0, state.fx.length - FX_QUEUE_MAX);
}

/** 最多追 5 步，dt 截断 0.25s（K-08） */
export function advance(state: BattleState, ctx: GameContext, level: LevelConfig, dtSeconds: number): void {
  const dt = Math.min(0.25, Math.max(0, dtSeconds));
  let budget = Math.min(MAX_STEPS_PER_FRAME, Math.ceil(dt * TICKS_PER_SEC));
  while (budget-- > 0 && state.phase !== 'victory' && state.phase !== 'defeat') stepBattle(state, ctx, level);
}

export function victoryCheck(state: BattleState): boolean {
  return state.phase === 'victory';
}

