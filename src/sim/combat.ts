/** 战斗结算：攻击帧即时结算、技能、词条、击杀（§3.7 / §3.9） */
import type { BattleState, EnemyRuntime, HeroRuntime, LevelConfig } from '../config/types';
import type { GameContext } from '../config/index';
import type { DamageResult } from '../rules/damage';
import { AURA_MAX_TARGETS, EMPTY_HAND_RADICAL, ENERGY_MAX, ENERGY_ON_HIT, ENERGY_ON_KILL, RADICAL_OF, SKILL_MIN_INTERVAL_TICKS, SKILL_STAR_3_MUL, SKILL_STAR_5_MUL, WEAPON_CLASS_RADICAL } from '../config/constants';
import { computeDamage, computeSkillDamage, computeSoldierDamage, baseMulOfWave, type DamageInput } from '../rules/damage';
import { attackParamsOf, isRangedSource, parseAffix } from '../rules/weapon';
import { selectTargets } from '../rules/targeting';
import { applyReflect } from '../rules/boss';
import { selectSkillTargets, skillMultiplier, statusPlans } from '../rules/skills';
import { enemyMaxHp, enemyDef, enemyRes, enemySpeed } from '../rules/damage';
import { applyKnockback, applyStatus } from '../rules/effects';
import { applyKillEffects, applyWeaponEffects, rollWeaponEffects } from '../rules/weaponEffects';
import { nextRandom } from '../util/rng';
import { dist, pointAtS } from '../util/geom';
import { cellCenterOf } from '../rules/targeting';
import { isAttackable } from '../rules/range';
import { attackCellOf } from '../rules/heroCell';
import { drawCharges } from '../rules/economy';
import { soldierAtk, soldierParams } from '../rules/soldier';
import { rollSealDrop } from '../rules/seals';
import type { CharTile } from '../config/types';

export interface CombatEnv {
  ctx: GameContext;
  level: LevelConfig;
}

export function cooldownFor(hero: HeroRuntime, state: BattleState, env: CombatEnv): number {
  const cfg = env.ctx.heroesById.get(hero.heroId);
  const typeDef = cfg ? env.ctx.typesById.get(cfg.type) : undefined;
  if (!cfg || !typeDef) return 30;
  const weapon = hero.weaponId ? env.ctx.weaponsById.get(hero.weaponId) ?? null : null;
  const params = attackParamsOf(weapon, typeDef);
  let speed = params.atkSpeed;
  // 辅助光环：攻速 +15%
  for (const other of Object.values(state.heroes)) {
    const oc = env.ctx.heroesById.get(other.heroId);
    if (!oc || oc.type !== 'support' || other.uid === hero.uid) continue;
    const ot = env.ctx.typesById.get(oc.type);
    if (!ot) continue;
    const center = cellCenterOf(attackCellOf(state, env.ctx, env.level, other));
    const mine = cellCenterOf(attackCellOf(state, env.ctx, env.level, hero));
    const radius = 1.5;
    if (dist(center, mine) <= radius) speed *= 1 + (ot.id === 'support' ? 0.15 : 0);
  }
  for (const b of hero.buffs) if (b.kind === 'atkSpeed') speed *= 1 + b.value;
  return Math.max(6, Math.round(30 / Math.max(0.05, speed)));
}

export function effectiveDefense(enemy: EnemyRuntime, kind: 'phys' | 'magic'): number {
  let shred = 0;
  for (const b of enemy.effects) if (b.kind === 'defShred') shred = Math.max(shred, b.value);
  const base = kind === 'phys' ? enemy.def : enemy.res;
  return Math.max(0, base * (1 - Math.min(0.8, shred)));
}

export function energyGainPerAttack(): number {
  return ENERGY_ON_HIT;
}

/** 攻击帧：选目标 → 伤害唯一入口 → 状态/词条（同一 tick 内完成） */
export function performHeroAttack(state: BattleState, hero: HeroRuntime, env: CombatEnv): boolean {
  const cfg = env.ctx.heroesById.get(hero.heroId);
  const typeDef = cfg ? env.ctx.typesById.get(cfg.type) : undefined;
  if (!cfg || !typeDef) return false;
  const weapon = hero.weaponId ? env.ctx.weaponsById.get(hero.weaponId) ?? null : null;
  const params = attackParamsOf(weapon, typeDef);
  const at = attackCellOf(state, env.ctx, env.level, hero);
  const coverage = env.ctx.coverage(env.level).cells[at];
  const targets = selectTargets(params, coverage, state.enemies, env.level.route.points, at);
  if (targets.length === 0) return false;

  const affix = parseAffix(weapon?.affix ?? null);
  const ranged = isRangedSource(weapon);
  // 攻击动作级：一次攻击只掷一次 proc 骰，与命中段数无关（AC-184）
  const rolled = rollWeaponEffects(state, hero, weapon, targets[0] ?? null);
  /** v7：目标快照（仅 uid/s/crit；伤害已在 0ms 结算，事件不含 amount） */
  const snapshot: { uid: number; s: number; crit: boolean }[] = [];
  let kills = 0;
  for (const enemy of targets) {
    if (!enemy.alive) continue;
    const r = nextRandom(state.combatRngState);
    state.combatRngState = r.state;
    const input: DamageInput = {
      hero: cfg,
      typeDef,
      star: hero.star,
      weapon,
      target: {
        def: effectiveDefense(enemy, 'phys'),
        res: effectiveDefense(enemy, 'magic'),
        element: enemy.element,
        type: enemy.type,
        tags: enemy.tier === 'boss' ? ['boss', 'elite'] : enemy.tier === 'general' ? ['elite'] : [],
        airborne: enemy.airborne,
        markPct: enemy.markPct ?? 0,
      },
      counter: env.ctx.raw.types.counter,
    };
    const res: DamageResult = computeDamage(input, r.value);
    let amount = res.amount;
    if (enemy.boss && enemy.boss.templates.includes('T3')) {
      const reflected = applyReflect(amount, ranged);
      amount = reflected.amount;
      if (reflected.stopTicks > 0) hero.stopUntilTick = Math.max(hero.stopUntilTick, state.tick + reflected.stopTicks);
    }
    enemy.hp -= amount;
    state.stats.damageDealt += amount;
    snapshot.push({ uid: enemy.uid, s: enemy.s, crit: res.crit });
    if (!weapon) {
      // 空手：保留 L5.5 偏旁层（有武器时由 weaponAttack 动作替代，避免双层，C-v7-05）
      state.fx.push({
        kind: 'radical',
        tick: state.tick,
        heroUid: hero.uid,
        fromCell: at,
        toEnemyUid: enemy.uid,
        crit: res.crit,
        weaponClass: 'empty',
        glyph: cfg.glyph ?? EMPTY_HAND_RADICAL,
        durationMs: 270,
        variant: params.targets.kind === 'splash' ? 'splash' : params.targets.kind === 'multi' ? 'pierce' : 'single',
      });
    }
    state.fx.push({ kind: 'hit', tick: state.tick, enemyUid: enemy.uid, amount, crit: res.crit });
    applyOnHit(state, enemy, affix, hero.uid);
    applyWeaponEffects(state, env.ctx, hero, enemy, rolled.onHit, state.tick);
    applyWeaponEffects(state, env.ctx, hero, enemy, rolled.proc, state.tick);
    if (res.crit) applyWeaponEffects(state, env.ctx, hero, enemy, rolled.onCrit, state.tick);
    if (enemy.hp <= 0 && killEnemy(state, enemy, env, 'hero', hero)) kills += 1;
  }
  if (kills > 0) applyKillEffects(state, hero, rolled.onKill);
  hero.attackCount += 1;
  hero.energy = Math.min(ENERGY_MAX, hero.energy + ENERGY_ON_HIT);
  if (weapon) {
    // v7：每次攻击 1 条，只含 class + 目标快照；不含伤害/时序（D-v7-14）
    state.fx.push({
      kind: 'weaponAttack',
      tick: state.tick,
      heroUid: hero.uid,
      cellKey: at,
      weaponClass: weapon.weaponClass,
      variant: params.targets.kind === 'splash' ? 'splash' : params.targets.kind === 'multi' ? 'pierce' : 'single',
      targets: snapshot,
    });
  } else {
    state.fx.push({ kind: 'swing', tick: state.tick, heroUid: hero.uid, weaponClass: 'empty', durationMs: 180 });
  }
  return true;
}

function applyOnHit(state: BattleState, enemy: EnemyRuntime, affix: ReturnType<typeof parseAffix>, sourceUid: number): void {
  if (!enemy.alive) return;
  if (affix.slowOnHit > 0) enemy.effects.push({ kind: 'slow', value: affix.slowOnHit, remainTicks: 90, sourceUid });
  if (affix.burn) enemy.effects.push({ kind: 'burn', value: affix.burn.pct, remainTicks: Math.round(affix.burn.sec * 30), sourceUid });
  if (affix.defShred) enemy.effects.push({ kind: 'defShred', value: affix.defShred.value, remainTicks: Math.round(affix.defShred.sec * 30), sourceUid });
  if (affix.stunOnHit) enemy.effects.push({ kind: 'stun', value: affix.stunOnHit.p, remainTicks: Math.round(affix.stunOnHit.sec * 30), sourceUid });
  if (affix.knockback > 0) enemy.s = Math.max(0, enemy.s - affix.knockback);
}

export function killEnemy(state: BattleState, enemy: EnemyRuntime, env: CombatEnv, source: 'hero' | 'soldier' = 'hero', killer?: HeroRuntime): boolean {
  if (!enemy.alive) return false;
  enemy.alive = false;
  enemy.hp = 0;
  state.stats.kills += 1;
  if (source === 'soldier') state.stats.soldierKills += 1;
  if (killer) killer.energy = Math.min(ENERGY_MAX, killer.energy + ENERGY_ON_KILL);
  state.killCount += enemy.killWeight;
  state.gold += 1;
  state.stats.goldEarned += 1;
  state.drawCharges = drawCharges(state.killCount, state.drawsUsed);
  maybeDropSeal(state, enemy, env);
  return true;
}

/** 镇字掉落：与祈字计数完全独立（DV-160） */
function maybeDropSeal(state: BattleState, enemy: EnemyRuntime, env: CombatEnv): void {
  const cfg = env.ctx.seals;
  if (!cfg || state.sealsEarned >= cfg.maxPerLevel) return;
  const r = nextRandom(state.combatRngState);
  state.combatRngState = r.state;
  const res = rollSealDrop({
    tier: enemy.tier,
    killWeight: enemy.killWeight,
    seals: state.seals,
    sealsEarned: state.sealsEarned,
    sealPity: state.sealPity,
    rngValue: r.value,
    cfg,
    pityWeight: env.level.sealPityWeight,
  });
  state.seals = res.seals;
  state.sealsEarned = res.sealsEarned;
  state.sealPity = res.sealPity;
  if (res.drop) state.fx.push({ kind: 'sealGain', tick: state.tick });
}

/** 字兵攻击帧：与英雄共用索敌与伤害入口，只是参数与 ATK 不同（DV-149） */
export function performSoldierAttack(
  state: BattleState,
  cellKey: string,
  tile: CharTile,
  env: CombatEnv,
): boolean {
  const cfg = env.ctx.soldiers;
  if (!cfg) return false;
  const params = soldierParams(cfg);
  const coverage = env.ctx.coverage(env.level).cells[cellKey];
  const targets = selectTargets(params, coverage, state.enemies, env.level.route.points, cellKey);
  if (targets.length === 0) return false;
  const enemy = targets[0];
  if (!enemy || !enemy.alive) return false;
  const res = computeSoldierDamage(
    soldierAtk(cfg, tile.level),
    { def: effectiveDefense(enemy, 'phys'), type: enemy.type },
    env.ctx.raw.types.counter,
  );
  enemy.hp -= res.amount;
  state.stats.damageDealt += res.amount;
  state.stats.soldierDamage += res.amount;
  state.fx.push({
    kind: 'soldierRadical',
    tick: state.tick,
    cellKey,
    toEnemyUid: enemy.uid,
    glyph: RADICAL_OF[tile.char] ?? EMPTY_HAND_RADICAL,
    durationMs: 270,
  });
  state.fx.push({ kind: 'hit', tick: state.tick, enemyUid: enemy.uid, amount: res.amount, crit: false });
  if (enemy.hp <= 0) killEnemy(state, enemy, env, 'soldier');
  return true;
}

/** 技能（v5）：主效果 + 0–2 修饰；同一 4s 间隔由 step 与本函数共同守卫。 */
export function castHeroSkill(state: BattleState, hero: HeroRuntime, env: CombatEnv): boolean {
  const cfg = env.ctx.heroesById.get(hero.heroId);
  const typeDef = cfg ? env.ctx.typesById.get(cfg.type) : undefined;
  if (!cfg || !typeDef) return false;
  if (hero.energy < ENERGY_MAX) return false;
  if (state.tick - (hero.lastSkillTick ?? -SKILL_MIN_INTERVAL_TICKS) < SKILL_MIN_INTERVAL_TICKS) return false;
  const weapon = hero.weaponId ? env.ctx.weaponsById.get(hero.weaponId) ?? null : null;
  const params = attackParamsOf(weapon, typeDef);
  const at = attackCellOf(state, env.ctx, env.level, hero);
  const coverage = env.ctx.coverage(env.level).cells[at];
  const attackable = state.enemies
    .filter((e) => e.alive && (params.antiAir || !e.airborne) && isAttackable(coverage, params.range, e.s))
    .sort((a, b) => b.s - a.s || a.uid - b.uid);
  if (attackable.length === 0) return false;

  const skill = cfg.skill;
  const targets = selectSkillTargets(skill, attackable);
  const mul = skillMultiplier(hero.star, weapon?.kind === 'exclusive');
  let regen = 0;

  if (skill.category === 'support') {
    if (skill.kind === 'spiritRegen') regen += skill.params.amount || 1;
    if (skill.kind === 'bounty') {
      state.gold += skill.params.amount || 1;
      state.stats.goldEarned += skill.params.amount || 1;
    }
    if (skill.kind === 'hasteAura') {
      const center = cellCenterOf(at);
      for (const ally of Object.values(state.heroes)) {
        if (dist(cellCenterOf(attackCellOf(state, env.ctx, env.level, ally)), center) <= 1.5) {
          ally.buffs.push({ kind: 'atkSpeed', value: 0.15 * mul, remainTicks: 4 * 30, sourceUid: hero.uid });
        }
      }
    }
  }

  if (skill.category === 'output') {
    const hitOnce = (enemy: EnemyRuntime, power: number): void => {
      if (!enemy.alive) return;
      const r = nextRandom(state.combatRngState);
      state.combatRngState = r.state;
      const res = computeSkillDamage({
        hero: cfg,
        typeDef,
        star: hero.star,
        target: {
          def: effectiveDefense(enemy, 'phys'),
          res: effectiveDefense(enemy, 'magic'),
          element: enemy.element,
          type: enemy.type,
          markPct: enemy.markPct ?? 0,
        },
        counter: env.ctx.raw.types.counter,
        skillMul: power * mul,
      }, r.value);
      enemy.hp -= res.amount;
      state.stats.damageDealt += res.amount;
      state.fx.push({ kind: 'hit', tick: state.tick, enemyUid: enemy.uid, amount: res.amount, crit: false });
      if (enemy.hp <= 0) killEnemy(state, enemy, env, 'hero', hero);
    };
    if (skill.kind === 'multihit') {
      const hits = Math.max(2, Math.min(4, skill.params.hits || 2));
      for (const enemy of targets) for (let i = 0; i < hits; i++) hitOnce(enemy, skill.power);
    } else if (skill.kind === 'chain') {
      const jumps = Math.max(2, Math.min(4, skill.params.jumps || 2));
      const main = targets[0];
      if (main) {
        let mulChain = skill.power;
        hitOnce(main, mulChain);
        const others = attackable.filter((e) => e.uid !== main.uid).slice(0, jumps - 1);
        for (const e of others) {
          mulChain *= 0.7;
          hitOnce(e, mulChain);
        }
      }
    } else if (skill.kind === 'splash') {
      const main = targets[0];
      if (main) {
        hitOnce(main, skill.power);
        const p = pointAtS(env.level.route.points, main.s);
        for (const e of state.enemies) {
          if (!e.alive || e.uid === main.uid) continue;
          if (dist(pointAtS(env.level.route.points, e.s), p) <= 1) hitOnce(e, skill.power * 0.6);
        }
      }
    } else if (skill.kind === 'pierce') {
      for (const enemy of attackable.slice(0, Math.max(2, Math.min(3, skill.targets)))) hitOnce(enemy, skill.power);
    } else {
      for (const enemy of targets) hitOnce(enemy, skill.power);
    }
  }

  // 伤害型修饰：按 50% 强度补一段（同走 computeSkillDamage 唯一入口）
  const damageMods = skill.mods.filter((m) => ['multihit', 'chain', 'splash', 'pierce'].includes(m));
  if (skill.category === 'output' && damageMods.length > 0) {
    for (const enemy of targets) {
      for (const m of damageMods) {
        void m;
        const r = nextRandom(state.combatRngState);
        state.combatRngState = r.state;
        const res = computeSkillDamage({
          hero: cfg, typeDef, star: hero.star,
          target: { def: effectiveDefense(enemy, 'phys'), res: effectiveDefense(enemy, 'magic'), element: enemy.element, type: enemy.type, markPct: enemy.markPct ?? 0 },
          counter: env.ctx.raw.types.counter, skillMul: 0.5 * mul,
        }, r.value);
        enemy.hp -= res.amount;
        state.stats.damageDealt += res.amount;
        state.fx.push({ kind: 'hit', tick: state.tick, enemyUid: enemy.uid, amount: res.amount, crit: false });
        if (enemy.hp <= 0) killEnemy(state, enemy, env, 'hero', hero);
      }
    }
  }

  // 主效果中的控制/辅助状态 + 修饰
  for (const enemy of targets) {
    for (const plan of statusPlans(skill, env.ctx.effects)) {
      if (plan.id === 'knockback') {
        const d = applyKnockback(enemy, plan.value, state.tick);
        if (d > 0) state.stats.knockbackApplied = (state.stats.knockbackApplied ?? 0) + 1;
      } else {
        applyStatus(state, enemy, { id: plan.id, value: plan.value, durationSec: plan.durationSec, sourceUid: hero.uid }, env.ctx.effects, state.tick);
      }
    }
  }

  // 修饰中的资源类效果（+赏 / +灵）落地；状态类修饰由下方 statusPlans 统一施加
  for (const m of skill.mods) {
    if (m === 'bounty') {
      const gain = Math.max(1, Math.round(skill.params.amount || 1));
      state.gold += gain;
      state.stats.goldEarned += gain;
    } else if (m === 'spiritRegen') {
      regen += Math.max(1, Math.round(skill.params.amount || 1));
    }
  }

  hero.energy = Math.min(ENERGY_MAX, regen);
  hero.lastSkillTick = state.tick;
  state.stats.skillCasts = (state.stats.skillCasts ?? 0) + 1;
  state.fx.push({ kind: 'skill', tick: state.tick, heroUid: hero.uid, durationMs: 600 });
  return true;
}

/** 敌方数值建档（唯一入口） */
export function makeEnemyRuntime(
  state: BattleState,
  env: CombatEnv,
  enemyId: string,
  s: number,
  waveIndex: number,
): EnemyRuntime | null {
  const cfg = env.ctx.enemiesById.get(enemyId);
  if (!cfg) return null;
  // v4.2：BOSS 额外乘独立折扣曲线，普通怪不受影响
  const maxHp = enemyMaxHp(cfg.baseHp, waveIndex, env.level.hpScale) * (cfg.tier === 'boss' ? env.level.bossHpMul : 1);
  const uid = state.uidSeq++;
  return {
    uid,
    enemyId,
    tier: cfg.tier,
    type: cfg.type,
    s,
    hp: maxHp,
    maxHp,
    speed: enemySpeed(cfg.speed, waveIndex, env.level.speedFactor, baseMulOfWave(env.level.speedByWave, waveIndex)),
    def: enemyDef(cfg.def, waveIndex),
    res: enemyRes(cfg.res, waveIndex),
    element: cfg.element,
    airborne: cfg.airborne,
    leakCost: cfg.leakCost,
    killWeight: cfg.killWeight,
    effects: [],
    boss: cfg.tier === 'boss'
      ? {
          templates: cfg.bossTemplates,
          rotateUntilTick: 0,
          rotateIndex: 0,
          nextSummonTick: state.tick + 15 * 30,
          nextRotateTick: state.tick + 20 * 30,
          splitDone: [],
          reflectActive: cfg.bossTemplates.includes('T3'),
        }
      : undefined,
    alive: true,
    controlLog: [],
    controlImmuneUntilTick: 0,
    knockbackLog: [],
    silencedUntilTick: 0,
    weaponEffectTicks: [],
    markPct: 0,
    markUntilTick: 0,
  };
}

/** v5：无条件被动回灵已删除；回灵只由 spiritRegen 效果提供。 */
export function energyRegen(_hero: HeroRuntime): void {
  void _hero;
}

export function skillStarLabel(star: number): string {
  if (star >= 5) return `技能 ×${SKILL_STAR_5_MUL}`;
  if (star >= 3) return `技能 ×${SKILL_STAR_3_MUL}`;
  return '';
}

export function auraTargets(state: BattleState, env: CombatEnv, cellKey: string): EnemyRuntime[] {
  const center = cellCenterOf(cellKey);
  return state.enemies.filter((e) => e.alive && dist(pointAtS(env.level.route.points, e.s), center) <= 1.5).slice(0, AURA_MAX_TARGETS);
}
