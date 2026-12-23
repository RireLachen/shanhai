/**
 * 构建期全量校验 V-01 ～ V-20（设计 §2.8 + v4 增量；`npm run validate`）
 * 任一失败以中文输出并退出码 1。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { buildCoverage, channelStats, deriveBuckets, mapStats } from '../src/rules/range.ts';
import { sampleHeroes, chapterMyth } from '../src/rules/sampling.ts';
import { sixthSealWave, sealGoalWave } from '../src/rules/seals.ts';
import { maxMatching } from '../src/rules/placement.ts';
import { enemyFontSize, gapOf, metricsOf, nameType, pitchOf, safetyOf } from '../src/render/metrics.ts';
import { H_MIN_BY_CHAPTER } from '../src/config/constants.ts';
import type { EnemyConfig, HeroConfig, LevelConfig, SceneConfig, SealsConfig, SoldiersConfig, TypeDef, WeaponConfig } from '../src/config/types.ts';

const initialOpenOf = (capacity: number, chapter = 1): number => {
  const hMin = [2, 3, 4, 5, 6][Math.min(4, Math.max(0, chapter - 1))]!;
  return Math.max(12, 2 * hMin + 7, Math.floor(0.35 * capacity));
};
const SEAL_MAX = 6;

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA = path.join(ROOT, 'public', 'data');
const SCHEMA = path.join(ROOT, 'docs', 'schema');

const errors: string[] = [];
const info: string[] = [];

function fail(v: string, msg: string): void {
  errors.push(`[${v}] ${msg}`);
}
function ok(msg: string): void {
  info.push(`  ✓ ${msg}`);
}

function read<T>(file: string): T {
  return JSON.parse(fs.readFileSync(path.join(DATA, file), 'utf8')) as T;
}

/* ---------------- 极简 JSON Schema 子集校验 ---------------- */

type Schema = Record<string, unknown>;

function typeOk(value: unknown, t: string): boolean {
  switch (t) {
    case 'object': return typeof value === 'object' && value !== null && !Array.isArray(value);
    case 'array': return Array.isArray(value);
    case 'string': return typeof value === 'string';
    case 'integer': return typeof value === 'number' && Number.isInteger(value);
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    case 'boolean': return typeof value === 'boolean';
    case 'null': return value === null;
    default: return true;
  }
}

function validateSchema(value: unknown, schema: Schema, root: Schema, at: string, out: string[]): void {
  if (schema.$ref && typeof schema.$ref === 'string') {
    const defs = root.definitions as Schema | undefined;
    const name = schema.$ref.split('/').pop() ?? '';
    const target = defs?.[name] as Schema | undefined;
    if (target) validateSchema(value, target, root, at, out);
    return;
  }
  if (schema.const !== undefined && JSON.stringify(value) !== JSON.stringify(schema.const)) out.push(`${at}: 期望常量 ${JSON.stringify(schema.const)}`);
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) out.push(`${at}: 不在枚举 ${JSON.stringify(schema.enum)}`);
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => typeOk(value, String(t)))) out.push(`${at}: 类型应为 ${types.join('|')}`);
  }
  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) out.push(`${at}: 小于最小值 ${schema.minimum}`);
    if (typeof schema.maximum === 'number' && value > schema.maximum) out.push(`${at}: 大于最大值 ${schema.maximum}`);
  }
  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) out.push(`${at}: 长度小于 ${schema.minLength}`);
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) out.push(`${at}: 长度大于 ${schema.maxLength}`);
    if (typeof schema.pattern === 'string' && !new RegExp(schema.pattern).test(value)) out.push(`${at}: 不匹配模式 ${schema.pattern}`);
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) out.push(`${at}: 元素数小于 ${schema.minItems}`);
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) out.push(`${at}: 元素数大于 ${schema.maxItems}`);
    if (schema.uniqueItems === true) {
      const set = new Set(value.map((v) => JSON.stringify(v)));
      if (set.size !== value.length) out.push(`${at}: 元素重复（uniqueItems）`);
    }
    if (schema.items) for (let i = 0; i < value.length; i++) validateSchema(value[i], schema.items as Schema, root, `${at}[${i}]`, out);
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    for (const req of (schema.required as string[] | undefined) ?? []) {
      if (!(req in obj)) out.push(`${at}: 缺少必填字段 ${req}`);
    }
    const props = (schema.properties as Record<string, Schema> | undefined) ?? {};
    const patterns = (schema.patternProperties as Record<string, Schema> | undefined) ?? {};
    for (const [k, v] of Object.entries(obj)) {
      if (props[k]) validateSchema(v, props[k], root, `${at}.${k}`, out);
      else {
        let matched = false;
        for (const [pat, sub] of Object.entries(patterns)) {
          if (new RegExp(pat).test(k)) { matched = true; validateSchema(v, sub, root, `${at}.${k}`, out); }
        }
        if (!matched && schema.additionalProperties === false) out.push(`${at}: 不允许的字段 ${k}`);
      }
    }
  }
}

function checkSchema(name: string, data: unknown): void {
  const schema = JSON.parse(fs.readFileSync(path.join(SCHEMA, name), 'utf8')) as Schema;
  const out: string[] = [];
  validateSchema(data, schema, schema, name, out);
  if (out.length) fail('V-01', `${name} 结构校验失败：\n      ${out.slice(0, 8).join('\n      ')}`);
  else ok(`${name} 通过 Schema`);
}

/* ---------------- 载入 ---------------- */

const typesCfg = read<{ version: number; types: TypeDef[]; counter: Record<string, Record<string, number>> }>('types.json');
const heroesCfg = read<{ version: number; heroes: HeroConfig[] }>('heroes.json');
const weaponsCfg = read<{ version: number; initialWeaponIds: string[]; weapons: WeaponConfig[] }>('weapons.json');
const enemiesCfg = read<{ version: number; enemies: EnemyConfig[] }>('enemies.json');
const scenesCfg = read<{ version: number; scenes: SceneConfig[] }>('scenes.json');
const levelsCfg = read<{ version: number; levels: LevelConfig[] }>('levels.json');
const soldiersCfg = read<SoldiersConfig>('soldiers.json');
const sealsCfg = read<SealsConfig>('seals.json');

/* ---------------- V-01 ---------------- */
checkSchema('types.v3.schema.json', typesCfg);
checkSchema('heroes.v5.delta.schema.json', heroesCfg);
checkSchema('weapons.v5.delta.schema.json', weaponsCfg);
checkSchema('enemies.v3.schema.json', enemiesCfg);
checkSchema('scenes.v3.schema.json', scenesCfg);
checkSchema('levels.v5.delta.schema.json', levelsCfg);
checkSchema('soldiers.v4.schema.json', soldiersCfg);
checkSchema('seals.v4.schema.json', sealsCfg);
{
  const save = {
    schemaVersion: 3, saveSeed: 1, unlockedLevels: 1, levelStars: {}, levelSeeds: {},
    clearedLevels: [], ownedWeapons: weaponsCfg.initialWeaponIds, obtainedHeroes: [],
    chapterCleared: [], totals: { clears: 0, kills: 0, draws: 0 },
    settings: { autoSkill: true, sound: false, effect: 'on', emergencyDraw: true },
  };
  checkSchema('save.v3.schema.json', save);
}

/* ---------------- V-02 ---------------- */
{
  const hs = heroesCfg.heroes;
  if (hs.length !== 100) fail('V-02', `英雄数应为 100，实际 ${hs.length}`);
  const rankNeed: Record<string, number> = { R: 41, SR: 28, SSR: 21, UR: 10 };
  for (const [rank, need] of Object.entries(rankNeed)) {
    const got = hs.filter((h) => h.rank === rank).length;
    if (got !== need) fail('V-02', `品阶 ${rank} 数量应为 ${need}，实际 ${got}`);
  }
  for (const myth of ['洪荒', '山海', '封神', '西游', '天庭幽冥']) {
    const got = hs.filter((h) => h.myth === myth).length;
    if (got !== 20) fail('V-02', `体系 ${myth} 应有 20 名，实际 ${got}`);
  }
  const lenNeed: Record<number, number> = { 2: 56, 3: 28, 4: 14, 5: 2 };
  for (const [len, need] of Object.entries(lenNeed)) {
    const got = hs.filter((h) => h.chars.length === Number(len)).length;
    if (got !== need) fail('V-02', `配方 ${len} 字数量应为 ${need}，实际 ${got}`);
  }
  // D-07：摘要不得硬编码，一律按 heroes.json 实算后打印（配方字数与名字字数分开label）
  const distOf = (pick: (h: { name: string; chars: string[] }) => number): string => {
    const m = new Map<number, number>();
    for (const h of hs) m.set(pick(h), (m.get(pick(h)) ?? 0) + 1);
    return [...m.keys()].sort((a, b) => a - b).map((k) => `${k}:${m.get(k)}`).join('-');
  };
  if (!errors.some((e) => e.startsWith('[V-02]'))) {
    ok(`100 英雄 / 品阶 41-28-21-10 / 体系各 20 / 配方字数 ${distOf((h) => h.chars.length)} / 名字字数 ${distOf((h) => h.name.length)}`);
  }
}

/* ---------------- V-03 ---------------- */
{
  const seen = new Map<string, string>();
  let dup = 0;
  for (const h of heroesCfg.heroes) {
    const key = h.chars.slice().sort().join('|');
    if (seen.has(key)) { dup += 1; fail('V-03', `配方多重集重复：${h.name} 与 ${seen.get(key)}`); }
    else seen.set(key, h.name);
    const nameChars = new Set([...h.name]);
    for (const c of h.chars) if (!nameChars.has(c)) fail('V-03', `${h.name} 的配方字「${c}」不在名号中`);
    if (new Set(h.chars).size < h.chars.length) fail('V-03', `${h.name} 配方含重复字`);
    if (h.chars.length > new Set([...h.name]).size) fail('V-03', `${h.name} 配方长度超过名号去重字数`);
  }
  for (let ch = 1; ch <= 5; ch++) {
    const pool = heroesCfg.heroes.filter((h) => h.myth === chapterMyth(ch));
    const types = new Set(pool.map((h) => h.type));
    if (types.size !== 6) fail('V-03', `第 ${ch} 章六类型未全覆盖（${[...types].join(',')}）`);
    if (!pool.some((h) => h.type === 'melee') || !pool.some((h) => h.type === 'ranged')) fail('V-03', `第 ${ch} 章近战/远程不足`);
  }
  if (dup === 0 && !errors.some((e) => e.startsWith('[V-03]'))) ok('配方多重集唯一 / chars ⊆ name / 每章六类型全覆盖');
}

/* ---------------- V-04 ---------------- */
{
  const byId = new Map(weaponsCfg.weapons.map((w) => [w.id, w]));
  for (const h of heroesCfg.heroes) {
    const w = byId.get(h.exclusiveWeaponId);
    if (!w) { fail('V-04', `${h.name} 的专属武器 ${h.exclusiveWeaponId} 不存在`); continue; }
    if (w.ownerHeroId !== h.id) fail('V-04', `${w.name} 的 ownerHeroId 未回指 ${h.name}`);
    if (w.kind !== 'exclusive' || w.atkMul !== 1.45) fail('V-04', `${w.name} 专属属性不符（kind/atkMul）`);
    const td = typesCfg.types.find((t) => t.id === h.type);
    if (!td || !td.weaponClasses.includes(w.weaponClass)) fail('V-04', `${h.name} 的类型与专属武器类不匹配`);
  }
  if (!errors.some((e) => e.startsWith('[V-04]'))) ok('100 专属武器存在且回指，类型映射一致');
}

/* ---------------- V-05 ---------------- */
{
  const all = weaponsCfg.weapons;
  if (all.length !== 142) fail('V-05', `武器总数应为 142，实际 ${all.length}`);
  const generic = all.filter((w) => w.kind === 'generic');
  const exclusive = all.filter((w) => w.kind === 'exclusive');
  if (generic.length !== 42) fail('V-05', `通用武器应为 42，实际 ${generic.length}`);
  if (exclusive.length !== 100) fail('V-05', `专属武器应为 100，实际 ${exclusive.length}`);
  const need: Record<string, number> = { common: 8, rare: 14, epic: 12, legend: 8 };
  for (const [r, n] of Object.entries(need)) {
    const got = generic.filter((w) => w.rarity === r).length;
    if (got !== n) fail('V-05', `通用 ${r} 应为 ${n}，实际 ${got}`);
  }
  for (const cls of ['sword', 'axe', 'bow', 'spear', 'talisman', 'music', 'heavy']) {
    const got = generic.filter((w) => w.weaponClass === cls).length;
    if (got !== 6) fail('V-05', `${cls} 类通用武器应为 6，实际 ${got}`);
  }
  const ids = new Set(all.map((w) => w.id));
  if (ids.size !== all.length) fail('V-05', '武器 id 存在重复');
  for (const w of generic) if ('ownerHeroId' in w && w.ownerHeroId) fail('V-05', `通用武器 ${w.name} 不应有 ownerHeroId`);
  if (!errors.some((e) => e.startsWith('[V-05]'))) ok('142 件 = 专属 100 + 通用 42；每类 6 件；品阶 8/14/12/8');
}

/* ---------------- V-06 ---------------- */
{
  const byId = new Map(weaponsCfg.weapons.map((w) => [w.id, w]));
  const init = weaponsCfg.initialWeaponIds;
  if (init.length !== 6) fail('V-06', `初始武器应为 6 件，实际 ${init.length}`);
  if (new Set(init).size !== init.length) fail('V-06', '初始武器有重复');
  for (const id of init) {
    const w = byId.get(id);
    if (!w) fail('V-06', `初始武器 ${id} 不存在`);
    else if (w.weaponClass === 'heavy') fail('V-06', `初始武器不应含重器：${w.name}`);
  }
  const names = init.map((id) => byId.get(id)?.name ?? id);
  if (!errors.some((e) => e.startsWith('[V-06]'))) ok(`初始 6 件且无重器：${names.join(' / ')}`);
}

/* ---------------- V-07 ---------------- */
{
  const drops = weaponsCfg.weapons.filter((w) => w.kind === 'generic' && w.unlockLevel !== null && w.unlockLevel !== undefined);
  if (drops.length !== 20) fail('V-07', `首通产出应为 20 件（关 1–20 各 1），实际 ${drops.length}`);
  const at = new Map<number, string>();
  for (const w of drops) {
    const lv = w.unlockLevel as number;
    if (at.has(lv)) fail('V-07', `第 ${lv} 关有多个首通产出：${at.get(lv)} 与 ${w.name}`);
    at.set(lv, w.name);
  }
  for (let lv = 1; lv <= 20; lv++) if (!at.has(lv)) fail('V-07', `第 ${lv} 关缺少首通产出`);
  if (!errors.some((e) => e.startsWith('[V-07]'))) ok('首通产出 20 件（关 1–20 各 1，无重复）');
}

/* ---------------- V-08（v6）：三层格子模型 I + ΣM + S = C ---------------- */
{
  if (levelsCfg.levels.length !== 20) fail('V-08', `关卡应为 20，实际 ${levelsCfg.levels.length}`);
  for (const l of levelsCfg.levels) {
    if (l.grid.cols > 20 || l.grid.rows > 12) fail('V-08', `关 ${l.index} 网格超 20×12`);
    if (l.capacity > 56) fail('V-08', `关 ${l.index} 可布阵格 ${l.capacity} 超 56`);
    const expectI = initialOpenOf(l.capacity, l.chapter);
    if (l.initialUnlocked !== expectI) fail('V-08', `关 ${l.index} 初始开放 ${l.initialUnlocked} ≠ max(12, 2H+7, floor(0.35C)) = ${expectI}`);
    const m = l.expansions.reduce((s, e) => s + e.add, 0);
    if (l.initialUnlocked + m + SEAL_MAX !== l.capacity) {
      fail('V-08', `关 ${l.index} 恒等式不成立：I ${l.initialUnlocked} + ΣM ${m} + S ${SEAL_MAX} ≠ C ${l.capacity}`);
    }
    const needM = l.capacity - l.initialUnlocked - SEAL_MAX;
    const a = Math.floor(needM / 3);
    const b = Math.floor((needM - a) / 2);
    const c = needM - a - b;
    const got = l.expansions.map((e) => e.add).join('/');
    if (got !== [a, b, c].join('/')) fail('V-08', `关 ${l.index} 墨三段分配 ${got} ≠ ${a}/${b}/${c}`);
    if (l.expansions.length !== 3 || l.expansions.map((e) => e.cost).join('/') !== '60/110/180') {
      fail('V-08', `关 ${l.index} 墨扩建应为 3 段 60/110/180`);
    }
    if (l.unlockOrder.length !== l.capacity) fail('V-08', `关 ${l.index} unlockOrder 长度 ≠ 容量`);
    if (l.buildable.length !== l.capacity) fail('V-08', `关 ${l.index} buildable 长度 ≠ 容量`);
    const setA = new Set(l.unlockOrder.map(([c2, r2]) => `${c2},${r2}`));
    const setB = new Set(l.buildable.map(([c2, r2]) => `${c2},${r2}`));
    if (setA.size !== setB.size || [...setA].some((k) => !setB.has(k))) fail('V-08', `关 ${l.index} buildable 与 unlockOrder 非同一集合`);
    if (l.sealPityWeight !== 5 && l.sealPityWeight !== 6) fail('V-08', `关 ${l.index} 镇字保底权重应为 5 或 6`);
  }
  if (!errors.some((e) => e.startsWith('[V-08]'))) {
    const l1 = levelsCfg.levels[0]!;
    const l10 = levelsCfg.levels[9]!;
    const l20 = levelsCfg.levels[19]!;
    if (l1.initialUnlocked !== 12 || l1.expansions.reduce((s, e) => s + e.add, 0) !== 10) fail('V-08', '关 1 应为 I/ΣM/S = 12/10/6');
    if (l10.initialUnlocked !== 15 || l10.expansions.reduce((s, e) => s + e.add, 0) !== 23) fail('V-08', '关 10 应为 15/23/6');
    if (l20.initialUnlocked !== 19 || l20.expansions.reduce((s, e) => s + e.add, 0) !== 31) fail('V-08', '关 20 应为 19/31/6');
    if (!errors.some((e) => e.startsWith('[V-08]'))) ok('20 关：C ≤56 / I=max(12,2H+7,floor(0.35C)) / S=6 / I+ΣM+S=C / 墨三段 60-110-180');
  }
}

/* ---------------- V-09 / V-11 ---------------- */
{
  const seq = [8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13, 13, 14, 14, 14, 15, 15, 15, 15];
  levelsCfg.levels.forEach((l, i) => {
    if (l.waveCount !== seq[i]) fail('V-09', `关 ${l.index} 波数应为 ${seq[i]}，实际 ${l.waveCount}`);
    if (l.waves.length !== l.waveCount) fail('V-09', `关 ${l.index} waves 长度 ≠ waveCount`);
    const last = l.waves[l.waves.length - 1];
    if (!last || !last.isBossWave) fail('V-09', `关 ${l.index} 末波不是 BOSS 波`);
    else if (last.groups.length !== 1 || last.groups[0]?.enemyId !== l.bossId) fail('V-09', `关 ${l.index} 末波未只含 BOSS 组`);
    else if (last.groups[0]?.count !== 1) fail('V-09', `关 ${l.index} 末波 BOSS 数量应为 1`);
    for (let w = 0; w < l.waves.length - 1; w++) if (l.waves[w]?.isBossWave) fail('V-09', `关 ${l.index} 第 ${w + 1} 波不应是 BOSS 波`);
    const isChapter = l.index % 4 === 0;
    const boss = enemiesCfg.enemies.find((e) => e.id === l.bossId);
    if (!boss) fail('V-11', `关 ${l.index} 的 BOSS ${l.bossId} 不存在于 enemies`);
    else {
      if (isChapter && boss.bossTemplates.length < 2) fail('V-09', `章节 BOSS ${boss.name} 应至少双模板`);
      if (isChapter && boss.baseHp !== 9000 * 1.6) fail('V-09', `章节 BOSS ${boss.name} 基础血量应为 14400`);
      if (!isChapter && boss.baseHp !== 9000) fail('V-09', `关底 BOSS ${boss.name} 基础血量应为 9000`);
    }
  });
  const bosses = levelsCfg.levels.map((l) => enemiesCfg.enemies.find((e) => e.id === l.bossId)).filter(Boolean) as EnemyConfig[];
  const names = new Set(bosses.map((b) => b.name));
  if (names.size !== 20) fail('V-11', `20 个 BOSS 名号不唯一（${names.size}）`);
  for (const b of bosses) {
    const base = b.name.split('·')[0] ?? b.name;
    const chars = [...base];
    if (chars.length < 2 || chars.length > 4) fail('V-11', `BOSS「${b.name}」名号主体字数 ${chars.length} 不在 2–4`);
  }
  if (!errors.some((e) => e.startsWith('[V-09]') || e.startsWith('[V-11]'))) ok('波数序列 8…15 / 末波仅 BOSS / 章节 BOSS ×1.6 双模板 / 20 名号唯一 2–4 字');
}

/* ---------------- V-10 ---------------- */
{
  const csv = fs.readFileSync(path.join(ROOT, 'data-src', 'levels-v3.csv'), 'utf8').trim().split(/\r?\n/);
  const head = (csv[0] ?? '').split(',');
  const routeIdx = head.indexOf('routeLen');
  const targetByLevel = new Map<number, number>();
  for (let i = 1; i < csv.length; i++) {
    const cells = (csv[i] ?? '').split(',');
    targetByLevel.set(Number(cells[0]), Number(cells[routeIdx]));
  }
  const ranges: number[] = [];
  for (const w of weaponsCfg.weapons) ranges.push(w.range);
  for (const t of typesCfg.types) ranges.push(t.baseRange * 0.8);
  const buckets = deriveBuckets(ranges);
  let minTwoSided = 1;
  let minArcRate = 1;
  let minCrossRatio = 1;
  let minFlank = 1;
  for (const l of levelsCfg.levels) {
    const coverage = buildCoverage(l.buildable, l.route, buckets);
    const stats = mapStats(coverage.cells, l.capacity);
    const ch = channelStats(coverage.cells, l.route);
    if (stats.deadCells !== 0) fail('V-10', `关 ${l.index} 有 ${stats.deadCells} 个死格`);
    // v3.1 新口径①：贴路率 = 可布阵格中距路线 ≤0.75 的占比（通道地图要求 100%）
    const flank = l.buildable.filter(([c, r]) => (coverage.cells[`${c},${r}`]?.distToPath ?? 99) <= 0.75).length;
    const flankRate = flank / l.capacity;
    if (flankRate < 1) fail('V-10', `关 ${l.index} 贴路率 ${(flankRate * 100).toFixed(1)}% < 100%`);
    // v3.1 新口径②：每条水平通道段的上/下两侧都要有可攻击格（双侧夹道）
    if (ch.twoSidedRate < 1) fail('V-10', `关 ${l.index} 双侧通道段 ${(ch.twoSidedRate * 100).toFixed(1)}% < 100%`);
    if (ch.minSideCells < 2) fail('V-10', `关 ${l.index} 通道单侧最少格数 ${ch.minSideCells} < 2`);
    // 单侧覆盖弧长占通道总长比例（受容量限制，实测下限约 16%）
    if (ch.aboveArcRate < 0.12 || ch.belowArcRate < 0.12) {
      fail('V-10', `关 ${l.index} 单侧覆盖弧长占比 ${(ch.aboveArcRate * 100).toFixed(1)}% / ${(ch.belowArcRate * 100).toFixed(1)}% < 12%`);
    }
    // v3.1 新口径③：通道格对 2.0 射程的覆盖弧长 ≥2（原 70% 提升为 95%：贴路格理论值 100%）
    if (stats.coverageRate < 0.95) fail('V-10', `关 ${l.index} 覆盖率 ${(stats.coverageRate * 100).toFixed(1)}% < 95%`);
    // v3.1 新口径④：交叉火力点按容量比例校准（实测 60%–80%，门槛 50%）
    if (stats.crossfireCells < Math.ceil(l.capacity * 0.5)) {
      fail('V-10', `关 ${l.index} 交叉火力点 ${stats.crossfireCells} < 容量 50%（${Math.ceil(l.capacity * 0.5)}）`);
    }
    minTwoSided = Math.min(minTwoSided, ch.twoSidedRate);
    minArcRate = Math.min(minArcRate, ch.aboveArcRate, ch.belowArcRate);
    minCrossRatio = Math.min(minCrossRatio, stats.crossfireCells / l.capacity);
    minFlank = Math.min(minFlank, flankRate);
    const target = targetByLevel.get(l.index) ?? 0;
    if (Math.abs(l.route.length - target) > target * 0.05 + 1e-6) fail('V-10', `关 ${l.index} 路线长 ${l.route.length.toFixed(2)} 偏离目标 ${target} > 5%`);
    for (const [c, r] of l.buildable) {
      if (c < 0 || c >= l.grid.cols || r < 0 || r >= l.grid.rows) fail('V-10', `关 ${l.index} 可布阵格越界 (${c},${r})`);
    }
  }
  if (!errors.some((e) => e.startsWith('[V-10]'))) {
    ok(
      `20 关通道图：无死格 / 贴路率 ${(minFlank * 100).toFixed(0)}% / 双侧通道 ${(minTwoSided * 100).toFixed(0)}% / ` +
      `单侧弧长 ≥${(minArcRate * 100).toFixed(1)}% / 覆盖 ≥95% / 交叉点 ≥${(minCrossRatio * 100).toFixed(0)}% 容量 / 路线长 ±5%`,
    );
  }
}

/* ---------------- V-12 ---------------- */
{
  const keys = new Set<string>();
  const hashes = new Map<string, string>();
  for (const l of levelsCfg.levels) {
    const key = `${l.sceneId}/${l.variant}`;
    if (keys.has(key)) fail('V-12', `背景 ${key} 被重复使用`);
    keys.add(key);
    const scene = scenesCfg.scenes.find((s) => s.id === l.sceneId);
    const variant = scene?.variants.find((v) => v.key === l.variant);
    if (!variant) { fail('V-12', `关 ${l.index} 找不到场景变体 ${key}`); continue; }
    const file = path.join(ROOT, 'public', variant.bgImage.replace(/^\.\//, ''));
    if (!fs.existsSync(file)) { fail('V-12', `背景文件缺失：${variant.bgImage}`); continue; }
    const hash = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    const prev = hashes.get(hash);
    if (prev) fail('V-12', `背景 ${key} 与 ${prev} 文件哈希相同`);
    hashes.set(hash, key);
  }
  if (keys.size !== 20) fail('V-12', `背景组合应为 20，实际 ${keys.size}`);
  if (!errors.some((e) => e.startsWith('[V-12]'))) ok('20 张背景两两不同（sceneId+variant 唯一、文件存在、哈希不同）');
}

/* ---------------- V-13（v4）：10 场景 × 12 字，三池两两零交集 ---------------- */
{
  const heroChars = new Set<string>();
  for (const h of heroesCfg.heroes) for (const c of h.chars) heroChars.add(c);
  const sealChars = new Set(sealsCfg.chars);
  const all: string[] = [];
  for (const scene of scenesCfg.scenes) {
    const pool = scene.soldierChars;
    if (!Array.isArray(pool) || pool.length !== 12) { fail('V-13', `${scene.name} 普通字池应为 12 字，实际 ${pool?.length ?? 0}`); continue; }
    if (new Set(pool).size !== pool.length) fail('V-13', `${scene.name} 普通字池有重复字`);
    for (const ch of pool) {
      if (heroChars.has(ch)) fail('V-13', `${scene.name} 普通字「${ch}」与英雄配方字冲突`);
      if (sealChars.has(ch)) fail('V-13', `${scene.name} 普通字「${ch}」与镇字池冲突`);
      all.push(ch);
    }
  }
  if (all.length !== 120) fail('V-13', `10 场景普通字总计应为 120，实际 ${all.length}`);
  if (new Set(all).size !== all.length) fail('V-13', '120 个普通字存在跨场景重复');
  for (const ch of sealsCfg.spares) {
    if (heroChars.has(ch)) fail('V-13', `备选字「${ch}」与英雄配方字冲突`);
    if (sealChars.has(ch)) fail('V-13', `备选字「${ch}」与镇字池冲突`);
    if (all.includes(ch)) fail('V-13', `备选字「${ch}」与场景字池冲突`);
  }
  if (sealsCfg.spares.length !== 12) fail('V-13', `备选字应为 12，实际 ${sealsCfg.spares.length}`);
  if (!errors.some((e) => e.startsWith('[V-13]'))) ok('10 场景 × 12 普通字 = 120 且互不重复；场景池 / 镇字池 / 英雄配方字三池两两零交集；备选 12 字可用');
}

/* ---------------- V-16（v4）：字兵与镇字配置 ---------------- */
{
  if (soldiersCfg.class !== 'melee') fail('V-16', `字兵类型应为 melee，实际 ${soldiersCfg.class}`);
  if (soldiersCfg.range !== 0.75) fail('V-16', `字兵射程应为 0.75，实际 ${soldiersCfg.range}`);
  if (soldiersCfg.atkSpeed !== 0.9) fail('V-16', `字兵攻速应为 0.9，实际 ${soldiersCfg.atkSpeed}`);
  if (soldiersCfg.targets !== 1) fail('V-16', '字兵目标数应为 1');
  if (soldiersCfg.antiAir !== false) fail('V-16', '字兵不可对空');
  if (soldiersCfg.damageType !== 'phys') fail('V-16', '字兵伤害类型应为物理');
  if (soldiersCfg.armorPen !== 0 || soldiersCfg.crit !== 0) fail('V-16', '字兵破甲/暴击应为 0');
  if (soldiersCfg.element !== null) fail('V-16', '字兵不应有五行');
  if (soldiersCfg.atkByLevel.join('/') !== '12/18/27/40/60') fail('V-16', `字兵兵级 ATK 应为 12/18/27/40/60，实际 ${soldiersCfg.atkByLevel.join('/')}`);
  // V7-01：字兵上限字段与常量必须彻底删除（R7-4）
  if ('capPerLevel' in soldiersCfg) fail('V7-01', 'soldiers.json 不得再含 capPerLevel');
  if (sealsCfg.chars.join('') !== '镇开启辟拓') fail('V-16', `镇字字面应为 镇/开/启/辟/拓，实际 ${sealsCfg.chars.join('')}`);
  if (sealsCfg.dropRate.minion !== 0.03 || sealsCfg.dropRate.general !== 0.25 || sealsCfg.dropRate.boss !== 1) {
    fail('V-16', '镇字掉率应为 兵 3% / 将 25% / BOSS 100%');
  }
  if (sealsCfg.pityWeight !== 6) fail('V-16', '镇字保底权重应为 6');
  if (sealsCfg.maxPerLevel !== 6) fail('V-16', '镇字每关上限应为 6');
  if (!errors.some((e) => e.startsWith('[V-16]'))) ok('字兵参数 0.75/0.9/单体/物理/无对空/ATK 12-18-27-40-60；镇字 3%/25%/100%、保底 6、封顶 6');
}

/* ---------------- V-17（v4）：初始格 4-邻接连通 + ≥70% 可攻击 + ≥1 交叉火力 ---------------- */
{
  const ranges: number[] = [];
  for (const w of weaponsCfg.weapons) ranges.push(w.range);
  for (const t of typesCfg.types) ranges.push(t.baseRange * 0.8);
  const buckets = deriveBuckets(ranges);
  let minAttackable = 1;
  let minPrefixCells = 999;
  for (const l of levelsCfg.levels) {
    const coverage = buildCoverage(l.buildable, l.route, buckets);
    const prefix = l.unlockOrder.slice(0, l.initialUnlocked).map(([c, r]) => `${c},${r}`);
    const set = new Set(prefix);
    // 4-邻接连通性（BFS）
    const seen = new Set<string>();
    const start = prefix[0];
    if (!start) { fail('V-17', `关 ${l.index} 初始格为空`); continue; }
    const stack = [start];
    seen.add(start);
    while (stack.length > 0) {
      const cur = stack.pop()!;
      const [c, r] = cur.split(',').map(Number);
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nk = `${c! + dc},${r! + dr}`;
        if (set.has(nk) && !seen.has(nk)) { seen.add(nk); stack.push(nk); }
      }
    }
    if (seen.size !== set.size) fail('V-17', `关 ${l.index} 初始 ${set.size} 格不是 4-邻接连通（连通 ${seen.size}）`);
    const attackable = prefix.filter((k) => (coverage.cells[k]?.coveredArc['1'] ?? 0) > 0).length;
    const crossfire = prefix.filter((k) => (coverage.cells[k]?.crossfire['2'] ?? 0) >= 2).length;
    if (attackable / set.size < 0.7) fail('V-17', `关 ${l.index} 初始格可攻击占比 ${(attackable / set.size * 100).toFixed(0)}% < 70%`);
    if (crossfire < 1) fail('V-17', `关 ${l.index} 初始格无交叉火力格`);
    minAttackable = Math.min(minAttackable, attackable / set.size);
    minPrefixCells = Math.min(minPrefixCells, set.size);
  }
  if (!errors.some((e) => e.startsWith('[V-17]'))) {
    ok(`20 关初始格：4-邻接连通 / 可攻击占比 ≥${(minAttackable * 100).toFixed(0)}%（最低 ${minPrefixCells} 格）/ 每关 ≥1 交叉火力格`);
  }
}

/* ---------------- V-18（v4）：每关字池 = 所属场景 12 字 ---------------- */
{
  for (const l of levelsCfg.levels) {
    const scene = scenesCfg.scenes.find((s) => s.id === l.sceneId);
    if (!scene) { fail('V-18', `关 ${l.index} 场景 ${l.sceneId} 不存在`); continue; }
    if (scene.soldierChars.length !== 12) fail('V-18', `关 ${l.index} 所属场景字池不是 12 字`);
  }
  if (!errors.some((e) => e.startsWith('[V-18]'))) ok('20 关普通字池均由 sceneId 派生，10 场景各 12 字');
}

/* ---------------- V-19（v4 AC-168）：第 6 个镇字到手波次 ---------------- */
{
  const weightById = new Map(enemiesCfg.enemies.map((e) => [e.id, e.killWeight]));
  const rows: string[] = [];
  for (const l of levelsCfg.levels) {
    const w6 = sixthSealWave(l, l.sealPityWeight, (id) => weightById.get(id) ?? 1);
    const goal = sealGoalWave(l);
    rows.push(`关 ${String(l.index).padStart(2)}：I=${l.initialUnlocked} ΣM=${l.expansions.reduce((s, e) => s + e.add, 0)} S=6，第 6 镇字 = 波 ${w6 ?? '—'}（目标 ≤${goal}，保底 ${l.sealPityWeight}）`);
    if (w6 === null) fail('V-19', `关 ${l.index} 全程拿不到 6 个镇字`);
    else if (w6 > goal) fail('V-19', `关 ${l.index} 第 6 个镇字在波 ${w6}，晚于目标 ≤${goal}`);
  }
  if (!errors.some((e) => e.startsWith('[V-19]'))) {
    ok('镇字节奏（按 waves.json 实算，仅计保底）：');
    for (const row of rows) info.push(`      ${row}`);
  }
}

/* ---------------- V-20（v4.2）：BOSS 有效血量曲线 ---------------- */
{
  const rows: string[] = [];
  const values: number[] = [];
  for (const l of levelsCfg.levels) {
    const boss = enemiesCfg.enemies.find((e) => e.id === l.bossId);
    if (!boss) { fail('V-20', `关 ${l.index} 缺少 BOSS 配置`); continue; }
    if (!(l.bossHpMul > 0)) fail('V-20', `关 ${l.index} bossHpMul 必须 > 0`);
    const oldEff = boss.baseHp * (1 + 0.1 * (l.waveCount - 1)) * l.hpScale;
    const eff = oldEff * l.bossHpMul;
    if (eff > oldEff + 1) fail('V-20', `关 ${l.index} BOSS 有效血量 ${Math.round(eff)} 高于原基线 ${Math.round(oldEff)}（只允许下调）`);
    values.push(eff);
    rows.push(`关 ${String(l.index).padStart(2)}：BOSS 有效血量 ${Math.round(eff)}（原基线 ${Math.round(oldEff)}，基血 ${boss.baseHp} × 波次 ${(1 + 0.1 * (l.waveCount - 1)).toFixed(1)} × hpScale ${l.hpScale} × 折扣 ${l.bossHpMul}）`);
  }
  if (values[0] !== undefined && values[0] > 600) {
    fail('V-20', `关 1 BOSS 有效血量 ${Math.round(values[0])} 超过 sim 实测可打穿上限 600`);
  }
  for (let i = 1; i < values.length; i++) {
    if (!(values[i]! > values[i - 1]!)) fail('V-20', `关 ${i + 1} BOSS 有效血量未严格递增`);
  }
  const baseline20 = 14400 * (1 + 0.1 * ((levelsCfg.levels[19]?.waveCount ?? 15) - 1)) * (levelsCfg.levels[19]?.hpScale ?? 1);
  if (values[19] !== undefined && Math.abs(values[19] - baseline20) / baseline20 > 0.05) {
    fail('V-20', `关 20 BOSS 有效血量 ${Math.round(values[19])} 偏离现基线 ${Math.round(baseline20)} 超过 5%`);
  }
  if (!errors.some((e) => e.startsWith('[V-20]'))) {
    ok('BOSS 有效血量：关 1 ≤600、20 关严格递增、只降不升、关 20 回到现基线 ±5%；明细：');
    for (const row of rows) info.push(`      ${row}`);
  }
}

/* ---------------- V-14 ---------------- */
{
  for (const l of levelsCfg.levels) {
    const pool = heroesCfg.heroes.filter((h) => h.myth === chapterMyth(l.chapter));
    for (const rank of ['R', 'SR', 'SSR', 'UR'] as const) {
      const need = l.heroQuota[rank];
      const stock = pool.filter((h) => h.rank === rank).length;
      if (need > stock) fail('V-14', `关 ${l.index} 配额 ${rank}=${need} 超过本章存量 ${stock}`);
    }
  }
  if (!errors.some((e) => e.startsWith('[V-14]'))) ok('每关配额 ≤ 本章对应品阶存量');
}

/* ---------------- V-15 ---------------- */
{
  let bad = 0;
  for (const l of levelsCfg.levels) {
    for (let s = 0; s < 200; s++) {
      const seed = (0x9e3779b9 ^ (l.index * 2654435761) ^ (s * 40503)) >>> 0;
      const picked = sampleHeroes(l, heroesCfg.heroes, seed);
      if (picked.length !== 10 || new Set(picked.map((h) => h.id)).size !== 10) { bad += 1; continue; }
      for (const rank of ['R', 'SR', 'SSR', 'UR'] as const) {
        const got = picked.filter((h) => h.rank === rank).length;
        if (got !== l.heroQuota[rank]) bad += 1;
      }
      if (picked.some((h) => h.myth !== chapterMyth(l.chapter))) bad += 1;
    }
  }
  if (bad > 0) fail('V-15', `200 seed × 20 关抽样有 ${bad} 次不满足配额/去重/体系约束`);
  else ok('200 seed × 20 关：10 名不重复、配额精确、全部来自本章体系');
}

/* ---------------- V6-01 ~ V6-14（v6 增量） ---------------- */
{
  const ranges: number[] = [];
  for (const w of weaponsCfg.weapons) ranges.push(w.range);
  for (const t of typesCfg.types) ranges.push(t.baseRange * 0.8);
  const buckets = deriveBuckets(ranges);
  const csvLines = fs.readFileSync(path.join(ROOT, 'data-src', 'levels-v3.csv'), 'utf8').trim().split(/\r?\n/);
  const head = (csvLines[0] ?? '').split(',');
  const routeIdx = head.indexOf('routeLen');
  const targetByLevel = new Map<number, number>();
  for (let i = 1; i < csvLines.length; i++) {
    const cells = (csvLines[i] ?? '').split(',');
    targetByLevel.set(Number(cells[0]), Number(cells[routeIdx]));
  }
  let minPairs = 999;
  for (const l of levelsCfg.levels) {
    const hMin = H_MIN_BY_CHAPTER[(l.chapter as 1 | 2 | 3 | 4 | 5)] ?? 2;
    // V6-01
    if (l.grid.cols > 20 || l.grid.rows > 12) fail('V6-01', `关 ${l.index} 网格超 20×12`);
    if (l.capacity > 56) fail('V6-01', `关 ${l.index} 可布阵格 ${l.capacity} 超 56`);
    if (l.initialUnlocked !== initialOpenOf(l.capacity, l.chapter)) fail('V6-01', `关 ${l.index} I 不符 v6 公式`);
    const mSum = l.expansions.reduce((s, e) => s + e.add, 0);
    if (l.initialUnlocked + mSum + 6 !== l.capacity) fail('V6-01', `关 ${l.index} I+ΣM+S ≠ C`);
    if (l.expansions.length !== 3 || l.expansions.map((e) => e.cost).join('/') !== '60/110/180') {
      fail('V6-14', `关 ${l.index} 墨扩建费用/段数不符 60/110/180 × 3`);
    }
    for (const e of l.expansions) {
      if (e.add < (l.index === 1 ? 3 : 2)) fail('V6-01', `关 ${l.index} 墨段 ${e.add} < ${l.index === 1 ? 3 : 2}`);
    }
    // V6-03
    if (l.unlockOrder.length !== l.capacity || l.buildable.length !== l.capacity) {
      fail('V6-03', `关 ${l.index} unlockOrder/buildable 长度 ≠ C`);
    }
    const keys = l.unlockOrder.map(([c, r]) => `${c},${r}`);
    const uniq = new Set(keys);
    if (uniq.size !== keys.length) fail('V6-03', `关 ${l.index} unlockOrder 有重复格`);
    for (const [c, r] of l.unlockOrder) {
      if (c < 0 || c >= l.grid.cols || r < 0 || r >= l.grid.rows) fail('V6-03', `关 ${l.index} 格 (${c},${r}) 越界`);
    }
    // V6-04 / V6-13
    const prefix = keys.slice(0, l.initialUnlocked);
    const pset = new Set(prefix);
    let pairs = 0;
    let minDeg = 99;
    for (const k of prefix) {
      const [c, r] = k.split(',').map(Number);
      let deg = 0;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        if (pset.has(`${c! + dc},${r! + dr}`)) { deg += 1; pairs += 1; }
      }
      minDeg = Math.min(minDeg, deg);
    }
    pairs /= 2;
    minPairs = Math.min(minPairs, pairs - hMin);
    if (minDeg < 1) fail('V6-04', `关 ${l.index} 初始区存在孤立格（度 0）`);
    if (pairs < hMin + 2) fail('V6-04', `关 ${l.index} 初始区合法骨牌对 ${pairs} < H_min+2=${hMin + 2}`);
    const mm = maxMatching(prefix);
    if (mm < hMin) fail('V6-04', `关 ${l.index} maxMatching ${mm} < H_min ${hMin}（连通性推不出匹配）`);
    if (l.initialUnlocked < 2 * hMin + 5) fail('V6-13', `关 ${l.index} I ${l.initialUnlocked} < 2H+5=${2 * hMin + 5}`);
    // V6-05
    const coverage = buildCoverage(l.buildable, l.route, buckets);
    const badDist = prefix.filter((k) => Math.abs((coverage.cells[k]?.distToPath ?? -1) - 0.5) > 1e-9);
    if (badDist.length > 0) fail('V6-05', `关 ${l.index} ${badDist.length} 个初始格 distToPath ≠ 0.5`);
    // V7-01：放置只受开放格约束（初始开放 ≥ 12，故可放兵数 = I，无 4/6/8 上限）
    // V6-07
    const pts = l.route.points;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      if (a.x !== b.x && a.y !== b.y) fail('V6-07', `关 ${l.index} 路线段 ${i} 非轴向（45°）`);
    }
    const targetLen = targetByLevel.get(l.index) ?? 0;
    if (targetLen > 0 && Math.abs(l.route.length - targetLen) > targetLen * 0.05 + 1e-6) {
      fail('V6-07', `关 ${l.index} 路线长 ${l.route.length.toFixed(2)} 偏离 ${targetLen} > 5%`);
    }
  }
  // V6-02：锚点
  const l1 = levelsCfg.levels[0]!;
  const l20 = levelsCfg.levels[19]!;
  if (l1.grid.cols !== 16 || l1.grid.rows !== 10 || l1.capacity !== 28 || l1.initialUnlocked !== 12 || l1.expansions.reduce((s, e) => s + e.add, 0) !== 10) {
    fail('V6-02', '关 1 应为 16×10 / C=28 / I=12 / ΣM=10');
  }
  if (l20.grid.cols !== 20 || l20.grid.rows !== 12 || l20.capacity !== 56 || l20.initialUnlocked !== 19) {
    fail('V6-02', '关 20 应为 20×12 / C=56 / I=19');
  }
  // V7-01：旧 V6-06 字兵上限锚点已作废（去上限后不再有 4/5/6）
  // V6-08 / V6-09 / V6-10 / V6-11
  for (const p of [36, 40, 44, 48, 52, 56, 64]) {
    const g = gapOf(p);
    const m = metricsOf(p, 20, 12);
    if (g !== Math.round(0.22 * p)) fail('V6-08', `p=${p} g=${g} 不符 round(0.22p)`);
    if (m.b <= 0 || m.b / 2 < 8) fail('V6-08', `p=${p} 字框 ${m.b} 非法`);
    const enemy = enemyFontSize(p);
    if (enemy > m.b + 1e-9) fail('V6-09', `p=${p} 敌人字 ${enemy} > 字框 ${m.b}`);
    if (Math.abs(enemy - Math.max(18, 0.58 * p)) > 1e-9) fail('V6-09', `p=${p} 敌人字 ${enemy} ≠ max(18,0.58p)`);
    const W = 2 * p;
    const H = m.b;
    for (let n = 2; n <= 7; n++) {
      const nt = nameType(n, W, H);
      if (nt.fs < (p < 40 ? 12 : 13)) fail('V6-10', `p=${p} n=${n} 字号 ${nt.fs} < ${p < 40 ? 12 : 13}`);
      const per = Math.ceil(n / nt.lines);
      const lineW = per * nt.fs + 0.15 * (per - 1) * nt.fs;
      if (lineW > W - 6 + 1e-6) fail('V6-10', `p=${p} n=${n} 单行宽 ${lineW.toFixed(1)} > ${W - 6}`);
      if (nt.lines * nt.fs * 0.92 > H - 7 + 2.5) fail('V6-10', `p=${p} n=${n} 名字带高溢出`);
    }
  }
  const viewports: [number, number, number, number][] = [
    [1440, 900, 1120, 740],
    [1366, 768, 1046, 608],
    [1280, 800, 960, 640],
    [1024, 768, 1024, 612],
    [768, 1024, 768, 800],
  ];
  const pitchOut: string[] = [];
  for (const [vw, vh, stageW, stageH] of viewports) {
    const safety = safetyOf(vw);
    const availW = stageW - 2 * safety;
    const availH = stageH;
    const p = pitchOf(20, 12, availW, availH, vw);
    const m = metricsOf(p, 20, 12);
    pitchOut.push(`${vw}×${vh}:${p}`);
    if (vw >= 1024 && p < 44) fail('V6-11', `${vw}×${vh} 档位 ${p} < 44`);
    if (p === 36 && vw >= 1024) fail('V6-11', `${vw}×${vh} 出现 36 档`);
    if (m.boardW > availW + 1e-6 || m.boardH > availH + 1e-6) {
      if (vw >= 1024 && p === 44) {
        info.push(`  ! V6-11：${vw}×${vh} 高度不足，固定 p=44 并允许纵向滚动（已登记偏差）`);
      } else {
        fail('V6-11', `${vw}×${vh} 棋盘 ${m.boardW}×${m.boardH} 超可用 ${availW}×${availH}`);
      }
    }
  }
  // V6-12：英雄名字长度分布
  const dist: Record<number, number> = {};
  for (const h of heroesCfg.heroes) dist[h.name.length] = (dist[h.name.length] ?? 0) + 1;
  const maxLen = Math.max(...heroesCfg.heroes.map((h) => h.name.length));
  if (maxLen > 7) fail('V6-12', `存在 ${maxLen} 字英雄名，排版未覆盖`);
  if (!errors.some((e) => e.startsWith('[V6-'))) {
    ok(`V6-01~14：20 关网格 ≤20×12 / C ≤56 / 初始骨牌对余量 ≥${minPairs} / maxMatching ≥ H_min`);
    ok(`V6-11 档位 ${pitchOut.join(' / ')}（vw≥1024 均 ≥44）`);
    ok(`V6-12 英雄名长度分布 ${Object.entries(dist).sort((a, b) => Number(a[0]) - Number(b[0])).map(([k, v]) => `${k}字×${v}`).join(' ')}`);
  }

  /* ---------------- v7 增量 ---------------- */
  // V7-01：上限字段/常量/函数必须删净（静态护栏）
  const srcFiles = walk(path.join(ROOT, 'src'));
  const banned = [
    { re: /soldierCap\s*\(/, why: 'soldierCap() 已删除' },
    { re: /SOLDIER_CAP_HARD/, why: 'SOLDIER_CAP_HARD 已删除' },
    { re: /SOLDIER_RESERVED_CELLS/, why: 'SOLDIER_RESERVED_CELLS 已删除' },
    { re: /capPerLevel/, why: 'capPerLevel 已删除' },
    { re: /字兵已满/, why: '「字兵已满」文案已作废（阵台满用 BOARD_FULL）' },
    { re: /MAX_FLIGHT_SPRITES/, why: '60 全局飞行体旧口径已删除' },
  ];
  for (const file of srcFiles) {
    const raw = fs.readFileSync(file, 'utf8');
    // 只查代码，注释里允许出现「已删除」说明
    const text = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
    for (const b of banned) {
      if (b.re.test(text)) fail('V7-01', `${path.relative(ROOT, file)} 仍含 ${b.why}`);
    }
  }
  // V7-02：镇字面 = 5，容量 = 6（协调侧裁定，AC-238）
  const sealsCfg = read<SealsConfig & { chars?: string[] }>('seals.json');
  const sealChars = sealsCfg.chars ?? [];
  if (sealChars.length !== 5) fail('V7-02', `seals.json 字面 ${sealChars.length} 个，应为 5（镇开启辟拓）`);
  if (SEAL_MAX !== 6) fail('V7-02', '镇字容量应为 6 格');
  // V7-03：每场景兵字 = 12（字库 B 栏固定 12 条）
  const scenesCfg = read<{ scenes: SceneConfig[] }>('scenes.json');
  for (const s of scenesCfg.scenes) {
    if ((s.soldierChars ?? []).length !== 12) fail('V7-03', `场景 ${s.id} 兵字 ${s.soldierChars?.length ?? 0}，应为 12`);
  }
  // V7-04：每关配方字去重后 ≤50（12 + 50 + 5 = 67）；用多 seed 取最坏抽样
  for (const l of levelsCfg.levels) {
    let worst = 0;
    for (let seed = 0; seed < 4; seed++) {
      const pool = sampleHeroes(l, heroesCfg.heroes, seed * 7919 + l.index);
      worst = Math.max(worst, new Set(pool.flatMap((h) => h.chars)).size);
    }
    if (worst > 50) fail('V7-04', `关 ${l.index} 配方字去重最坏 ${worst} > 50，字库条目将超 67`);
  }
  // V7-05：武器位图 manifest 与数据一致（142 = 126 P0 + 16 占位 + 7 剪影）
  const manPath = path.join(SCHEMA, 'weapon-icons.v7.manifest.json');
  if (!fs.existsSync(manPath)) {
    fail('V7-05', '缺少 docs/schema/weapon-icons.v7.manifest.json');
  } else {
    const man = JSON.parse(fs.readFileSync(manPath, 'utf8')) as {
      counts: { p0: number; obtainableGeneral: number; exclusive: number; placeholders: number; silhouettes: number };
      items: { weaponId: string; kind: string; class: string; obtainable: boolean; placeholder: boolean; path: string; ownerHeroId: string | null }[];
      silhouettes: { class: string; path: string }[];
    };
    const p0 = man.items.filter((i) => i.obtainable);
    const exc = man.items.filter((i) => i.kind === 'exclusive');
    const gen = man.items.filter((i) => i.kind === 'generic' && i.obtainable);
    const ph = man.items.filter((i) => i.placeholder);
    if (man.items.length !== 142) fail('V7-05', `manifest 条目 ${man.items.length}，应为 142`);
    if (p0.length !== 126) fail('V7-05', `P0 ${p0.length}，应为 126`);
    if (exc.length !== 100 || gen.length !== 26) fail('V7-05', `专属 ${exc.length}/通用 ${gen.length}，应为 100/26`);
    if (ph.length !== 16) fail('V7-05', `占位 ${ph.length}，应为 16`);
    if (man.silhouettes.length !== 7) fail('V7-05', `类别剪影 ${man.silhouettes.length}，应为 7`);
    for (const i of exc) {
      if (!i.ownerHeroId || !i.path.endsWith(`weapon_exc_${i.ownerHeroId}.png`)) fail('V7-05', `专属命名不符：${i.path}`);
    }
    for (const i of gen) if (!i.path.endsWith(`weapon_${i.weaponId}.png`)) fail('V7-05', `通用命名不符：${i.path}`);
    if (new Set(man.items.map((i) => i.weaponId)).size !== man.items.length) fail('V7-05', 'manifest weaponId 重复（占位应使用独立 id）');
    // 与 weapons.json 一一对应
    for (const w of weaponsCfg.weapons) {
      const hit = man.items.find((i) => i.weaponId === w.id);
      if (!hit) fail('V7-06', `weapons.json ${w.id} 未出现在 manifest`);
      else if (hit.class !== w.weaponClass) fail('V7-06', `${w.id} 类别 ${hit.class} ≠ ${w.weaponClass}`);
    }
  }
  // V7-07：表现开关复用 settings.effect（不新增存档字段）
  const saveSchema = path.join(SCHEMA, 'save.v3.schema.json');
  const saveText = fs.readFileSync(saveSchema, 'utf8');
  if (!saveText.includes('effect')) fail('V7-07', 'save schema 应保留 settings.effect');
  for (const extra of ['vfxTier', 'vfxState', 'particleLevel']) {
    if (saveText.includes(extra)) fail('V7-07', `存档 schema 新增了表现字段 ${extra}`);
  }
  // V7-09：英雄简介 100/100，≤60 字（v7.1）
  const noBio = heroesCfg.heroes.filter((h) => !h.bio || [...h.bio].length === 0);
  const longBio = heroesCfg.heroes.filter((h) => h.bio && [...h.bio].length > 60);
  if (noBio.length > 0) fail('V7-09', `英雄简介缺失 ${noBio.length} 名：${noBio.slice(0, 5).map((h) => h.id).join(',')}`);
  if (longBio.length > 0) fail('V7-09', `英雄简介超 60 字：${longBio.slice(0, 5).map((h) => h.id).join(',')}`);
  if (heroesCfg.heroes.length !== 100) fail('V7-09', `英雄总数 ${heroesCfg.heroes.length}，应为 100`);
  if (!errors.some((e) => e.startsWith('[V7-09]'))) {
    const lens = heroesCfg.heroes.map((h) => [...(h.bio ?? '')].length);
    ok(`V7-09：英雄简介 ${heroesCfg.heroes.length}/100，${Math.min(...lens)}–${Math.max(...lens)} 字（≤60）`);
  }
  if (!errors.some((e) => e.startsWith('[V7-'))) {
    ok(`V7-01~09：去上限静态护栏 / 镇字 ${sealChars.length} 字面 × ${SEAL_MAX} 格 / 兵字 ${scenesCfg.scenes.length}×12 / manifest 142(126P0+16占位+7剪影) / 简介 100`);
  }
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|css)$/.test(entry.name)) out.push(full);
  }
  return out;
}

/* ---------------- 汇总 ---------------- */

for (const line of info) console.log(line);
if (errors.length > 0) {
  console.error(`\n✗ validate 失败：${errors.length} 项`);
  for (const e of errors.slice(0, 40)) console.error(`  ${e}`);
  process.exit(1);
}
console.log('\n✓ validate 全绿：V-01 ～ V-20 / V5 / V6 / V7-01~09 通过');
