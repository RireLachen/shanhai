/**
 * 祈字：两段式抽样 + 单批同字 ≤2 + 两类保底（设计 §3.4；AC-59/60/61/62）
 * RNG 一律注入；本函数无状态。
 */
import { DRAW_BATCH, DRAW_REROLL, HERO_CHAR_P, MAX_SAME_IN_BATCH, PITY_GAP_EVERY, PITY_NO_PROGRESS } from '../config/constants';
import { nextRandom } from '../util/rng';

export interface DrawCtx {
  drawsUsed: number;
  noProgressDraws: number;
  /** 阵台 ∪ 字匣已有字符 */
  boardChars: Set<string>;
  /** 本关 10 名英雄配方 */
  recipes: { heroId: string; chars: string[] }[];
}

export interface DrawResult {
  batch: string[];
  rngState: number;
}

function countIn(batch: string[], ch: string): number {
  let n = 0;
  for (const c of batch) if (c === ch) n += 1;
  return n;
}

/** 缺口字：属于某名"已有部分字"的未成英雄，且补上即可成 */
export function gapChars(ctx: DrawCtx): string[] {
  const out: string[] = [];
  for (const r of ctx.recipes) {
    const has = r.chars.filter((c) => ctx.boardChars.has(c));
    if (has.length === 0 || has.length === r.chars.length) continue;
    const missing = r.chars.filter((c) => !ctx.boardChars.has(c));
    for (const m of missing) if (!out.includes(m)) out.push(m);
  }
  return out;
}

/** 保底替换：优先普通字槽位，其次最后一张；替换后保证同字 ≤2 */
function forceChar(batch: string[], isHeroSlot: boolean[], ch: string): void {
  if (!ch) return;
  const order = isHeroSlot.map((isHero, i) => ({ isHero, i })).filter((x) => !x.isHero).map((x) => x.i);
  if (order.length === 0) order.push(batch.length - 1);
  for (const idx of order) {
    const prev = batch[idx];
    if (prev === undefined) continue;
    batch[idx] = ch;
    if (countIn(batch, ch) <= MAX_SAME_IN_BATCH) return;
    batch[idx] = prev;
  }
  // 所有槽位都塞满：接受最后一次替换（不阻塞）
  const last = batch.length - 1;
  const prev = batch[last];
  if (prev !== undefined) batch[last] = ch;
}

export function drawBatch(rngState: number, heroChars: string[], normalPool: string[], ctx: DrawCtx): DrawResult {
  let state = rngState;
  const batch: string[] = [];
  const isHeroSlot: boolean[] = [];

  for (let i = 0; i < DRAW_BATCH; i++) {
    let ch = '';
    let hero = false;
    for (let attempt = 0; attempt <= DRAW_REROLL; attempt++) {
      const r1 = nextRandom(state);
      state = r1.state;
      hero = r1.value < HERO_CHAR_P && heroChars.length > 0;
      if (hero) {
        const r2 = nextRandom(state);
        state = r2.state;
        ch = heroChars[Math.min(heroChars.length - 1, Math.floor(r2.value * heroChars.length))] ?? '';
      } else {
        const r2 = nextRandom(state);
        state = r2.state;
        ch = normalPool[Math.min(normalPool.length - 1, Math.floor(r2.value * normalPool.length))] ?? '';
      }
      if (countIn(batch, ch) < MAX_SAME_IN_BATCH) break;
    }
    // 兜底：若候选池过小导致连续抽到满额字，改为扫描未满额字，保证单批同字 ≤2
    if (countIn(batch, ch) >= MAX_SAME_IN_BATCH) {
      const pool = [...heroChars, ...normalPool];
      const free = pool.find((c) => countIn(batch, c) < MAX_SAME_IN_BATCH);
      if (free) { ch = free; hero = heroChars.includes(free); }
    }
    batch.push(ch);
    isHeroSlot.push(hero);
  }

  // 保底 A：每 5 次祈字至少 1 张缺口字
  if (ctx.drawsUsed % PITY_GAP_EVERY === PITY_GAP_EVERY - 1) {
    const gaps = gapChars(ctx);
    if (gaps.length > 0) {
      const idx = Math.floor((ctx.drawsUsed * 7 + 3) % gaps.length);
      forceChar(batch, isHeroSlot, gaps[idx] ?? gaps[0]!);
    }
  }
  // 保底 B：连续 3 次无进展 → 第 4 次强制给缺口字
  if (ctx.noProgressDraws >= PITY_NO_PROGRESS) {
    const gaps = gapChars(ctx);
    if (gaps.length > 0) forceChar(batch, isHeroSlot, gaps[0]!);
  }

  return { batch, rngState: state };
}

/** 洗牌：保持张数与英雄字/普通字比例，仅换字符（AC-23） */
export function reshuffleChars(rngState: number, chars: string[], heroChars: string[], normalPool: string[]): DrawResult {
  let state = rngState;
  const batch: string[] = [];
  for (let i = 0; i < chars.length; i++) {
    let ch = chars[i] ?? '';
    for (let attempt = 0; attempt < 10 && ch === chars[i]; attempt++) {
      const r1 = nextRandom(state);
      state = r1.state;
      const hero = r1.value < HERO_CHAR_P && heroChars.length > 0;
      const r2 = nextRandom(state);
      state = r2.state;
      ch = hero
        ? heroChars[Math.min(heroChars.length - 1, Math.floor(r2.value * heroChars.length))] ?? ''
        : normalPool[Math.min(normalPool.length - 1, Math.floor(r2.value * normalPool.length))] ?? '';
    }
    batch.push(ch);
  }
  return { batch, rngState: state };
}

/** 本关英雄字权重表：按配方字出现次数展开（B4） */
export function heroCharPool(recipes: { chars: string[] }[]): string[] {
  const out: string[] = [];
  for (const r of recipes) for (const c of r.chars) out.push(c);
  return out;
}
