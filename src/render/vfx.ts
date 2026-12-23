/**
 * v7 武器表现层（§5.3–§5.6）：七类动作/弹道/法阵/波纹 + 分池上限 + 三档降级。
 * 只读快照：不 import rules/damage、sim/combat，不反写任何战斗字段。
 * 伤害已在攻击帧 0ms 结算；本层只负责“看起来发生了什么”。
 */
import type { CellKey, WeaponClass } from '../config/types';
import { WEAPON_VFX, poolCapOf, vfxScaleOf, VFX_VISUAL_SCALE, type VfxTier } from '../config/vfx';
import { VFX_HIT_POOL, VFX_OUTLINE_MS } from '../config/constants';

export interface VfxGeometry {
  /** 攻击格中心（棋盘坐标） */
  cellCenter(key: CellKey): { x: number; y: number };
  /** 弧长 s → 快照点（棋盘坐标） */
  enemyPoint(s: number): { x: number; y: number };
  /** 当前格距（像素），用于缩放动作尺寸 */
  cellSize: number;
}

interface WeaponInstance {
  cls: WeaponClass;
  variant: 'single' | 'splash' | 'pierce';
  start: number;
  dur: number;
  impactAt: number;
  from: CellKey;
  targets: { s: number; crit: boolean }[];
  /** 目标数用于穿透线（3/4 个命中点） */
  shake: boolean;
  seed: number;
}

interface HitInstance {
  start: number;
  point: { x: number; y: number };
  amount: number;
  crit: boolean;
  enemyUid: number;
}

/** 环形/空闲表：预分配容量，超限丢最旧视觉（不丢伤害） */
export class VfxLayer {
  private flying: WeaponInstance[] = [];
  private melee: WeaponInstance[] = [];
  private hits: HitInstance[] = [];
  private tier: VfxTier = 'high';
  /** 视觉尺寸倍率（默认 1.5；仅缩放画面，不影响时长/弹速/命中/并发） */
  private visualScale = VFX_VISUAL_SCALE;
  private shakeUntil = 0;

  setVisualScale(scale: number): void {
    this.visualScale = scale;
  }

  get currentVisualScale(): number {
    return this.visualScale;
  }

  setTier(tier: VfxTier): void {
    if (tier === this.tier) return;
    this.tier = tier;
    // 降档：清空未完成动作（视觉可断），保留命中反馈（§5.7）
    this.flying = [];
    this.melee = [];
  }

  get currentTier(): VfxTier {
    return this.tier;
  }

  get counts(): { flying: number; melee: number; hits: number } {
    return { flying: this.flying.length, melee: this.melee.length, hits: this.hits.length };
  }

  clear(): void {
    this.flying = [];
    this.melee = [];
    this.hits = [];
    this.shakeUntil = 0;
  }

  /** 每次攻击 1 条：按武器类进飞行池或近战池；分类上限 + 全局硬顶，超限丢最旧 */
  spawnWeapon(
    now: number,
    ev: { weaponClass: WeaponClass; variant: 'single' | 'splash' | 'pierce'; cellKey: CellKey; targets: { s: number; crit: boolean }[] },
  ): void {
    if (this.tier === 'off') return;
    const spec = WEAPON_VFX[ev.weaponClass];
    if (!spec) return;
    const scale = vfxScaleOf(this.tier);
    const pool = spec.pool === 'flying' ? this.flying : this.melee;
    const cap = Math.max(0, Math.floor(spec.cap * scale.capScale));
    const sameClass = pool.filter((x) => x.cls === ev.weaponClass).length;
    if (sameClass >= cap) return; // 分类满：本类只保留命中描边+数字
    const globalCap = poolCapOf(this.tier, spec.pool);
    pool.push({
      cls: ev.weaponClass,
      variant: ev.variant,
      start: now,
      dur: spec.durationMs * scale.durationScale,
      impactAt: spec.impactMs * scale.durationScale,
      from: ev.cellKey,
      targets: ev.targets.map((t) => ({ s: t.s, crit: t.crit })),
      shake: spec.shake && this.tier === 'high',
      seed: ev.targets.length,
    });
    while (pool.length > globalCap) pool.shift();
    if (spec.shake && this.tier === 'high') this.shakeUntil = now + 120;
  }

  /** 命中反馈：80ms 描边 + 伤害数字；同敌 120ms 合并；满则丢最旧数字，描边不丢 */
  spawnHit(now: number, enemyUid: number, amount: number, crit: boolean, point: { x: number; y: number }): void {
    const last = this.hits[this.hits.length - 1];
    if (last && last.enemyUid === enemyUid && now - last.start < 120) {
      last.amount += amount;
      last.crit = last.crit || crit;
      return;
    }
    this.hits.push({ start: now, point, amount, crit, enemyUid });
    while (this.hits.length > VFX_HIT_POOL) this.hits.shift();
  }

  get shakeOffset(): number {
    if (performance.now() > this.shakeUntil) return 0;
    return Math.sin(performance.now() / 18) * 2;
  }

  draw(g: CanvasRenderingContext2D, now: number, geom: VfxGeometry): void {
    g.save();
    // 先近战后飞行（§5.6 同帧顺序）
    for (let i = this.melee.length - 1; i >= 0; i--) {
      const inst = this.melee[i]!;
      if (!this.drawMelee(g, now, geom, inst)) this.melee.splice(i, 1);
    }
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const inst = this.flying[i]!;
      if (!this.drawFlying(g, now, geom, inst)) this.flying.splice(i, 1);
    }
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const hit = this.hits[i]!;
      const age = now - hit.start;
      if (age > 700) { this.hits.splice(i, 1); continue; }
      const t = age / 700;
      const isHitFlash = age <= VFX_OUTLINE_MS;
      if (isHitFlash) {
        g.strokeStyle = hit.crit ? 'rgba(231,194,92,.95)' : 'rgba(246,240,225,.85)';
        g.lineWidth = (hit.crit ? 3 : 2) * this.visualScale;
        g.beginPath();
        g.arc(hit.point.x, hit.point.y, geom.cellSize * (0.18 + (age / VFX_OUTLINE_MS) * 0.24) * this.visualScale, 0, Math.PI * 2);
        g.stroke();
      }
      g.globalAlpha = 1 - t;
      g.font = `${Math.round(geom.cellSize * (hit.crit ? 0.36 : 0.28))}px Georgia, serif`;
      g.textAlign = 'center';
      g.fillStyle = hit.crit ? '#e7c25c' : '#f6f0e1';
      g.fillText(`-${Math.round(hit.amount)}`, hit.point.x, hit.point.y - geom.cellSize * 0.35 - t * geom.cellSize * 0.6);
      g.globalAlpha = 1;
    }
    g.restore();
  }

  private drawMelee(g: CanvasRenderingContext2D, now: number, geom: VfxGeometry, inst: WeaponInstance): boolean {
    const t = (now - inst.start) / Math.max(1, inst.dur);
    if (t >= 1) return false;
    const from = geom.cellCenter(inst.from);
    const target = inst.targets[0] ? geom.enemyPoint(inst.targets[0].s) : from;
    const cs = geom.cellSize;
    const hitT = inst.impactAt / Math.max(1, inst.dur);
    const crit = inst.targets.some((x) => x.crit);
    const color = crit ? 'rgba(214,101,78,.95)' : 'rgba(231,194,92,.9)';
    if (inst.cls === 'spear') {
      const thrust = t < 0.25 ? t / 0.25 : t < 0.625 ? 1 : 1 - (t - 0.625) / 0.375;
      const dx = target.x - from.x;
      const dy = target.y - from.y;
      const len = Math.hypot(dx, dy) || 1;
      const reach = cs * 0.62 * this.visualScale * thrust;
      g.strokeStyle = color;
      g.lineWidth = 2 * this.visualScale;
      g.beginPath();
      g.moveTo(from.x, from.y);
      g.lineTo(from.x + (dx / len) * reach, from.y + (dy / len) * reach);
      g.stroke();
      if (t >= hitT) this.spark(g, target, cs, age01(t, hitT));
      return true;
    }
    if (inst.cls === 'sword') {
      const sweep = t < 0.22 ? t / 0.22 : t < 0.667 ? 1 : 1 - (t - 0.667) / 0.333;
      g.strokeStyle = color;
      g.lineWidth = 2 * this.visualScale;
      g.beginPath();
      g.arc(from.x, from.y, cs * 0.55 * this.visualScale, -0.9 + sweep * 0.4, 0.9 + sweep * 0.4);
      g.stroke();
      if (t >= hitT) this.spark(g, target, cs, age01(t, hitT));
      return true;
    }
    if (inst.cls === 'axe' || inst.cls === 'heavy') {
      const lift = inst.cls === 'heavy' ? 0.333 : 0.3125;
      const smash = t < lift ? -1 : t < 0.556 || t < 0.5 ? 1 : 0;
      g.strokeStyle = color;
      g.lineWidth = (inst.cls === 'heavy' ? 3 : 2) * this.visualScale;
      g.beginPath();
      if (smash < 0) {
        g.arc(from.x, from.y - cs * 0.15 * this.visualScale, cs * 0.4 * this.visualScale, -Math.PI * 0.75, -Math.PI * 0.25);
      } else {
        const w = (inst.cls === 'heavy' ? cs * 0.8 : cs * 0.6) * this.visualScale;
        g.moveTo(from.x - w / 2, target.y);
        g.lineTo(from.x + w / 2, target.y);
      }
      g.stroke();
      if (t >= hitT) this.spark(g, target, cs, age01(t, hitT));
      return true;
    }
    return false;
  }

  private drawFlying(g: CanvasRenderingContext2D, now: number, geom: VfxGeometry, inst: WeaponInstance): boolean {
    const spec = WEAPON_VFX[inst.cls];
    const t = (now - inst.start) / Math.max(1, inst.dur);
    const from = geom.cellCenter(inst.from);
    const cs = geom.cellSize;
    if (spec.projectile === 'wave') {
      if (t >= 1) return false;
      const rings = this.tier === 'low' ? 2 : 3;
      for (let r = 0; r < rings; r++) {
        const rt = (t * rings - r) / rings;
        if (rt < 0 || rt > 1) continue;
        g.strokeStyle = `rgba(79,163,166,${0.7 * (1 - rt)})`;
        g.lineWidth = 2 * this.visualScale;
        g.beginPath();
        g.arc(from.x, from.y, cs * (0.3 + rt * 1.2) * this.visualScale, 0, Math.PI * 2);
        g.stroke();
      }
      return true;
    }
    // 弓 / 法器：按弧长差算飞行时间，clamp [40,500]
    let alive = false;
    for (const target of inst.targets) {
      const to = geom.enemyPoint(target.s);
      const distCells = Math.hypot(to.x - from.x, to.y - from.y) / Math.max(1, cs);
      const flightMs = Math.max(40, Math.min(500, (distCells / Math.max(1, spec.speedCellsPerSec)) * 1000));
      const ft = (now - inst.start - inst.impactAt) / flightMs;
      if (ft < 0) { alive = true; continue; }
      if (ft > 1) { continue; }
      alive = true;
      const x = from.x + (to.x - from.x) * ft;
      const y = from.y + (to.y - from.y) * ft;
      if (spec.projectile === 'orb') {
        g.fillStyle = target.crit ? 'rgba(214,101,78,.95)' : 'rgba(123,94,155,.95)';
        g.beginPath();
        g.arc(x, y, cs * 0.1 * this.visualScale, 0, Math.PI * 2);
        g.fill();
      } else {
        const ang = Math.atan2(to.y - from.y, to.x - from.x);
        g.strokeStyle = target.crit ? 'rgba(214,101,78,.95)' : 'rgba(246,240,225,.95)';
        g.lineWidth = 2 * this.visualScale;
        g.beginPath();
        g.moveTo(x - Math.cos(ang) * cs * 0.22 * this.visualScale, y - Math.sin(ang) * cs * 0.22 * this.visualScale);
        g.lineTo(x, y);
        g.stroke();
      }
      if (ft >= 0.98) this.spark(g, to, cs, Math.min(1, (ft - 0.98) * 50));
    }
    // 动作本身（拉弦/结印）在 dur 内一直有效
    if (t < 1) {
      alive = true;
      if (t < 0.3) {
        g.strokeStyle = 'rgba(231,194,92,.55)';
        g.lineWidth = 1 * this.visualScale;
        g.beginPath();
        g.arc(from.x, from.y, cs * 0.22 * this.visualScale, -0.6, 0.6);
        g.stroke();
      }
    }
    return alive;
  }

  private spark(g: CanvasRenderingContext2D, at: { x: number; y: number }, cs: number, t: number): void {
    if (t > 1) return;
    g.strokeStyle = `rgba(231,194,92,${0.85 * (1 - t)})`;
    g.lineWidth = 2 * this.visualScale;
    for (let k = 0; k < 4; k++) {
      const ang = (Math.PI / 2) * k + Math.PI / 4;
      const r0 = cs * 0.08 * this.visualScale;
      const r1 = cs * (0.08 + 0.2 * t) * this.visualScale;
      g.beginPath();
      g.moveTo(at.x + Math.cos(ang) * r0, at.y + Math.sin(ang) * r0);
      g.lineTo(at.x + Math.cos(ang) * r1, at.y + Math.sin(ang) * r1);
      g.stroke();
    }
  }
}

function age01(t: number, from: number): number {
  return Math.max(0, Math.min(1, (t - from) * 6));
}
