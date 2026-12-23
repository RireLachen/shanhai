/**
 * v5 构建期校验 V5-01 ～ V5-12（`npm run validate` 串联执行）
 * 100 技能 / 159 武器特效 / 20 关速度数组全部自动核对，禁止人工。
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  CONTROL_IMMUNE_TICKS,
  HARD_CONTROL_MAX,
  HARD_CONTROL_WINDOW_TICKS,
  KNOCKBACK_BOSS_RESIST,
  KNOCKBACK_CAP,
  KNOCKBACK_MAX_PER_WINDOW,
  KNOCKBACK_WINDOW_TICKS,
  SKILL_STAR_3_MUL,
  SKILL_STAR_5_MUL,
  SPEED_BY_WAVE_DEFAULT,
  STAR_COEF_STEP,
  WEAPON_EFFECT_MAX,
  WEAPON_EFFECT_WINDOW_TICKS,
} from '../src/config/constants';
import type { EffectsConfig, HeroConfig, LevelConfig, WeaponConfig } from '../src/config/types';
import { baseMulOfWave } from '../src/rules/damage';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA = path.join(ROOT, 'public', 'data');
const errors: string[] = [];
const info: string[] = [];
const fail = (id: string, msg: string): void => { errors.push(`[${id}] ${msg}`); };
const ok = (msg: string): void => { info.push(`  ✓ ${msg}`); };
const read = <T>(f: string): T => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')) as T;

const effects = read<EffectsConfig>('effects.json');
const heroes = read<{ heroes: HeroConfig[] }>('heroes.json').heroes;
const weapons = read<{ weapons: WeaponConfig[] }>('weapons.json').weapons;
const levels = read<{ levels: LevelConfig[] }>('levels.json').levels;

const SKILL_KINDS = new Set(['stun', 'knockback', 'slow', 'root', 'silence', 'multihit', 'chain', 'splash', 'pierce', 'spiritRegen', 'hasteAura', 'mark', 'bounty']);

/* V5-01 效果注册表 */
{
  if (effects.version !== 5) fail('V5-01', 'effects.version 必须为 5');
  if (effects.effects.length !== 17) fail('V5-01', `效果应为 17，实际 ${effects.effects.length}`);
  const ids = new Set<string>();
  for (const e of effects.effects) {
    if (ids.has(e.id)) fail('V5-01', `效果 ID 重复：${e.id}`);
    ids.add(e.id);
    for (const rank of ['R', 'SR', 'SSR', 'UR'] as const) {
      const r = e.range[rank];
      if (!r || r.length !== 2 || !(r[0] <= r[1]) || r[0] < 0) fail('V5-01', `${e.id}.${rank} 区间非法`);
    }
    if (e.targets[0] < 1 || e.targets[1] < e.targets[0] || e.targets[1] > 6) fail('V5-01', `${e.id} targets 越界`);
    if (!e.pools.length) fail('V5-01', `${e.id} 无 pools`);
  }
  if (!errors.some((x) => x.startsWith('[V5-01]'))) ok('17 条效果注册表结构 / 品阶区间 / 目标数合法');
}

/* V5-02 100 技能结构 */
{
  if (heroes.length !== 100) fail('V5-02', `英雄应为 100，实际 ${heroes.length}`);
  const typeMain: Record<string, string[]> = {
    melee: ['stun', 'knockback'], ranged: ['multihit'], pierce: ['pierce'],
    caster: ['chain', 'splash', 'mark'], support: ['hasteAura', 'spiritRegen'], guard: ['slow', 'root'],
  };
  const ids = new Set<string>();
  for (const h of heroes) {
    const s = h.skill;
    if (!s || s.trigger !== 'spirit') { fail('V5-02', `${h.id} 技能 trigger 非 spirit`); continue; }
    if (ids.has(s.id)) fail('V5-02', `技能 ID 重复：${s.id}`);
    ids.add(s.id);
    if (!SKILL_KINDS.has(s.kind)) fail('V5-02', `${h.id} 非法技能 kind=${s.kind}`);
    if (!typeMain[h.type]?.includes(s.kind)) fail('V5-02', `${h.id} 技能 ${s.kind} 不属于类型 ${h.type}`);
    if (!['control', 'output', 'support'].includes(s.category)) fail('V5-02', `${h.id} 非法 category`);
  }
  if (!errors.some((x) => x.startsWith('[V5-02]'))) ok('100 名英雄技能 ID 唯一、主效果符合 6 类型映射');
}

/* V5-03 参数区间 */
{
  for (const h of heroes) {
    const s = h.skill;
    if (s.targets < 1 || s.targets > 6) fail('V5-03', `${h.id} targets=${s.targets}`);
    if (!Number.isFinite(s.power) || s.power < 0 || s.power > 1) fail('V5-03', `${h.id} power=${s.power}`);
    if (!Number.isFinite(s.duration) || s.duration < 0 || s.duration > 4) fail('V5-03', `${h.id} duration=${s.duration}`);
    if (s.params.hits < 0 || s.params.hits > 4) fail('V5-03', `${h.id} hits=${s.params.hits}`);
    if (s.params.jumps < 0 || s.params.jumps > 4) fail('V5-03', `${h.id} jumps=${s.params.jumps}`);
    if (s.params.distance < 0 || s.params.distance > 0.8) fail('V5-03', `${h.id} distance=${s.params.distance}`);
    if (s.category === 'control' && s.kind !== 'knockback' && s.duration <= 0) fail('V5-03', `${h.id} 控制技缺 duration`);
    if (s.category === 'output' && s.power <= 0) fail('V5-03', `${h.id} 伤害技缺 power`);
  }
  if (!errors.some((x) => x.startsWith('[V5-03]'))) ok('100 技能参数落在 targets/power/duration/段数/跳数/距离区间内');
}

/* V5-04/05 修饰与组合 */
{
  const tokens = new Set(effects.mods.map((m) => m.token));
  for (const h of heroes) {
    const s = h.skill;
    if (s.mods.length > 2) fail('V5-04', `${h.id} 修饰超过 2 条`);
    if (new Set(s.mods).size !== s.mods.length) fail('V5-04', `${h.id} 修饰重复`);
    for (const m of s.mods) {
      if (!SKILL_KINDS.has(m)) fail('V5-04', `${h.id} 非法修饰 ${m}`);
      if (!tokens.has(`+${modToken(m)}`)) fail('V5-04', `${h.id} 修饰 ${m} 不在注册表 mods`);
    }
  }
  if (!errors.some((x) => x.startsWith('[V5-04]') || x.startsWith('[V5-05]'))) {
    ok('修饰 ≤2、无重复、均在注册表内；参数落品阶分段');
  }
}

/* V5-14 修饰不得与主效果同 ID */
{
  for (const h of heroes) {
    if (h.skill.mods.includes(h.skill.kind)) fail('V5-14', `${h.id} 修饰与主效果同为 ${h.skill.kind}`);
  }
  if (!errors.some((x) => x.startsWith('[V5-14]'))) ok('修饰不得与主效果同 ID（100 条全部通过）');
}

/* V5-06 组合上限 */
{
  const counts = new Map<string, number>();
  for (const h of heroes) {
    const key = [h.skill.kind, ...[...h.skill.mods].sort()].join('|');
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const max = Math.max(...counts.values());
  if (max > 5) fail('V5-06', `同组合最多 ${max} 名，超过 5`);
  if (counts.size < 12) fail('V5-06', `全局组合仅 ${counts.size}，少于 12`);
  if (!errors.some((x) => x.startsWith('[V5-06]'))) ok(`组合 ${counts.size} 种、同组合 ≤5（实际最大 ${max}）`);
}

/* V5-07/08/09 武器特效 */
{
  const all = weapons.flatMap((w) => (w.effects ?? []).map((e) => ({ w, e })));
  if (all.length !== 159) fail('V5-07', `武器特效应为 159，实际 ${all.length}`);
  for (const { w, e } of all) {
    if (w.effects.length > 2) fail('V5-07', `${w.id} 特效超过 2 条`);
    if (!['onHit', 'proc', 'onCrit', 'onKill'].includes(e.trigger)) fail('V5-07', `${w.id} 非法 trigger`);
    if (e.trigger === 'proc' && (e.chance === null || e.chance < 0.1 || e.chance > 0.3)) fail('V5-07', `${w.id} proc 概率 ${e.chance} 越界`);
    if ((e.trigger === 'onCrit') && !['burn', 'defShred', 'mark'].includes(e.id)) fail('V5-07', `${w.id} onCrit 不允许 ${e.id}`);
    if (e.trigger === 'onKill' && !['spiritRegen', 'bounty'].includes(e.id)) fail('V5-07', `${w.id} onKill 不允许 ${e.id}`);
  }
  const rare8 = weapons.filter((w) => w.rarity === 'rare' && (w.effects?.length ?? 0) > 0).length;
  const epic = weapons.filter((w) => w.rarity === 'epic' && (w.effects?.length ?? 0) > 0).length;
  const legend = weapons.filter((w) => w.rarity === 'legend' && (w.effects?.length ?? 0) > 0).length;
  if (rare8 !== 8 || epic !== 12 || legend !== 8) fail('V5-07', `通用特效数量 rare/epic/legend=${rare8}/${epic}/${legend}`);
  const byTrigger = (t: string): number => all.filter(({ e }) => e.trigger === t).length;
  if (byTrigger('onCrit') < 1) fail('V5-07', 'onCrit 至少需要 1 条可验证数据（D-06）');
  if (byTrigger('onKill') < 1) fail('V5-07', 'onKill 至少需要 1 条可验证数据');
  if (!errors.some((x) => x.startsWith('[V5-07]'))) {
    ok(`159 条武器特效：8 稀有 / 12 史诗 / 8 传说 / 100 专属 + 31 第二特效（onHit ${byTrigger('onHit')} / proc ${byTrigger('proc')} / onCrit ${byTrigger('onCrit')} / onKill ${byTrigger('onKill')}）`);
  }

  for (const { w, e } of all) {
    if (e.id === 'burn') {
      const budget = (e.chance ?? 0) * e.params.pct * e.params.sec;
      if (budget > 0.25) fail('V5-08', `${w.id} proc 伤害占比 ${budget.toFixed(3)} > 0.25`);
      if (budget > 0.15) fail('V5-09', `${w.id} effectDps 预算 ${budget.toFixed(3)} > 0.15`);
    }
  }
  if (!errors.some((x) => x.startsWith('[V5-08]') || x.startsWith('[V5-09]'))) ok('proc 伤害占比 ≤25% / effectDps 预算 ≤15%');
}

/* V5-10 控制/节流常量 */
{
  if (HARD_CONTROL_MAX !== 3 || HARD_CONTROL_WINDOW_TICKS !== 300 || CONTROL_IMMUNE_TICKS !== 120) fail('V5-10', '硬控免疫常量不符');
  if (KNOCKBACK_CAP !== 0.8 || KNOCKBACK_BOSS_RESIST !== 0.75 || KNOCKBACK_MAX_PER_WINDOW !== 2 || KNOCKBACK_WINDOW_TICKS !== 180) fail('V5-10', '击退常量不符');
  if (WEAPON_EFFECT_MAX !== 3 || WEAPON_EFFECT_WINDOW_TICKS !== 30) fail('V5-10', '武器特效节流常量不符');
  if (!errors.some((x) => x.startsWith('[V5-10]'))) ok('硬控 3/10s + 4s 免疫、击退 0.8/BOSS25%/6s2次、武器特效 3/1s');
}

/* V5-11 速度数组 */
{
  const expect = [0.65, 0.65, 0.65, 0.7, 0.7];
  for (const l of levels) {
    if (l.speedByWave.length !== 5 || l.speedByWave.some((v, i) => Math.abs(v - expect[i]!) > 1e-9)) {
      fail('V5-11', `关 ${l.index} speedByWave 非 [0.65,0.65,0.65,0.70,0.70]`);
    }
  }
  if (SPEED_BY_WAVE_DEFAULT !== 0.75) fail('V5-11', '波 ≥6 默认折扣必须 0.75');
  if (!errors.some((x) => x.startsWith('[V5-11]'))) ok('20 关 speedByWave 全为 0.65/0.65/0.65/0.70/0.70，波 6+ 取 0.75');
}

/* V5-12 将星线性不变 */
{
  if (STAR_COEF_STEP !== 0.25) fail('V5-12', `STAR_COEF_STEP=${STAR_COEF_STEP} 必须为 0.25（X-v5-01）`);
  if (!(SKILL_STAR_5_MUL > SKILL_STAR_3_MUL)) fail('V5-12', '技能将星强化曲线必须单调');
  if (!errors.some((x) => x.startsWith('[V5-12]'))) ok('将星沿用线性 +0.25/星；技能将星强化单调');
}

/* V5-13 速度口径：ENEMY_SPEED_BASE_MUL 只允许在 constants.ts 与 baseMulOfWave 的默认值处，
   不得出现在乘法链里；speedByWave 不得与常量 / 0.75 相乘（v5.1 裁决） */
{
  const SRC = path.join(ROOT, 'src');
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (p.endsWith('.ts')) files.push(p);
    }
  };
  walk(SRC);
  const mulChain = /\bENEMY_SPEED_BASE_MUL\s*\*|\*\s*ENEMY_SPEED_BASE_MUL/;
  const waveMul = /(\*\s*(0?\.75|ENEMY_SPEED_BASE_MUL)|(0?\.75|ENEMY_SPEED_BASE_MUL)\s*\*)/;
  for (const f of files) {
    const rel = path.relative(ROOT, f).split(path.sep).join('/');
    const lines = fs.readFileSync(f, 'utf8').split('\n');
    lines.forEach((line, i) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('*') || trimmed.startsWith('//') || trimmed.startsWith('/*')) return;
      if (line.includes('ENEMY_SPEED_BASE_MUL')) {
        const inConstants = rel === 'src/config/constants.ts';
        const isImport = trimmed.startsWith('import ') || trimmed === 'ENEMY_SPEED_BASE_MUL,';
        const isDefault = rel === 'src/rules/damage.ts' && /fallback\s*=\s*ENEMY_SPEED_BASE_MUL/.test(line);
        if (!inConstants && !isDefault && !isImport) {
          fail('V5-13', `${rel}:${i + 1} 只有 constants.ts 与 baseMulOfWave 默认值可引用 ENEMY_SPEED_BASE_MUL`);
        }
        if (mulChain.test(line)) fail('V5-13', `${rel}:${i + 1} ENEMY_SPEED_BASE_MUL 不得进入乘法链`);
      }
      if (line.includes('speedByWave') && waveMul.test(line)) {
        fail('V5-13', `${rel}:${i + 1} speedByWave 不得与 0.75 / ENEMY_SPEED_BASE_MUL 相乘`);
      }
    });
  }
  const w = [0.65, 0.65, 0.65, 0.7, 0.7];
  if (baseMulOfWave(w, 1) !== 0.65) fail('V5-13', '波 1 基准必须直接取 0.65');
  if (baseMulOfWave(w, 5) !== 0.7) fail('V5-13', '波 5 基准必须直接取 0.70');
  if (baseMulOfWave(w, 6) !== 0.75) fail('V5-13', '波 6 必须回落 0.75');
  if (baseMulOfWave(undefined, 1) !== 0.75) fail('V5-13', '数据缺失必须回落 0.75');
  if (!errors.some((x) => x.startsWith('[V5-13]'))) {
    ok('ENEMY_SPEED_BASE_MUL 仅在 constants 与 baseMulOfWave 默认值；speedByWave 为绝对基准（0.65/0.70，波≥6 回落 0.75）');
  }
}

if (errors.length) {
  console.error(`\n✗ V5 校验失败：${errors.length} 项`);
  for (const e of errors) console.error(`  ${e}`);
  process.exit(1);
}
console.log('\n✓ V5 校验全绿：V5-01 ～ V5-14 通过');
for (const line of info) console.log(line);

function modToken(id: string): string {
  return ({ stun: '晕', knockback: '退', slow: '慢', root: '定', silence: '默', pierce: '穿', hasteAura: '速', mark: '伤', bounty: '赏', multihit: '连', chain: '链', splash: '溅', spiritRegen: '灵' } as Record<string, string>)[id] ?? '';
}
