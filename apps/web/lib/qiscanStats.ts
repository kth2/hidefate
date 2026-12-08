/**
 * QiScan 实测与飞星的对照检验。
 *
 * 问的是「某几颗星所在之处，读数是否比其余处高（或低）」，答的是：差多少、凭几个测点几次读数、
 * 这个差别用巧合解释的机会有多大（置换检验的 p 值）。只做统计，不下断语。
 *
 * 两种比法，按星层而定：
 *  - 测点之间（本宅山向、年星、月星）：星随宫位固定，每个测点先取中位数，
 *    再比「星在此的测点」与「其余测点」的中位数之差。置换时打乱测点的标签。
 *    同一测点重复测很多次不会把样本灌大 —— 一个测点只算一票。
 *  - 同一测点、不同时间（日星、时星）：星随时间飞动，同一测点有时逢该星、有时不逢。
 *    每次读数先减去该测点自己的中位数，再比两组的平均差。置换只在同一测点内打乱，
 *    所以测点之间本来的高低（离电箱近、靠窗）不会混进来。只用两种情形都测到过的测点。
 */

import type { PalaceIndex } from '@hidefate/core-fengshui';
import { median } from './qiscan';

/** 一次读数，已标好所属测点与所选星层下的星。 */
export interface StatRow {
  spot: string;
  value: number;
  star: PalaceIndex | null;
}

export type StatMode = '测点之间' | '同点异时';

export interface StarQuestion {
  key: string;
  label: string;
  stars: readonly PalaceIndex[];
}

/** 常问的几组星。 */
export const STAR_QUESTIONS: readonly StarQuestion[] = [
  { key: '25', label: '五黄或二黑', stars: [5, 2] },
  { key: '5', label: '五黄', stars: [5] },
  { key: '2', label: '二黑', stars: [2] },
  { key: '37', label: '三碧或七赤', stars: [3, 7] },
  { key: '168', label: '一白、六白、八白', stars: [1, 6, 8] },
  { key: '9', label: '九紫', stars: [9] },
];

export interface GroupTest {
  mode: StatMode;
  /** 逢星组减其余组：测点之间为中位数之差，同点异时为平均差。null = 有一组没有资料。 */
  effect: number | null;
  /** 两组各有几票：测点之间是测点数，同点异时是读数次数。 */
  nIn: number;
  nOut: number;
  /** 用到的测点数与读数次数。 */
  spots: number;
  readings: number;
  /** 双尾置换检验 p 值；样本不够（任一组少于 3 票）时为 null。 */
  p: number | null;
}

export const MIN_PER_GROUP = 3;

/** 可重现的伪随机数（mulberry32），同一份资料每次算出同一个 p。 */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(a: T[], r: () => number): void {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
}

function mean(v: readonly number[]): number {
  let s = 0;
  for (const x of v) s += x;
  return s / v.length;
}

function groupBy<T>(rows: readonly T[], key: (t: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    const cur = out.get(k);
    if (cur) cur.push(r);
    else out.set(k, [r]);
  }
  return out;
}

/** 测点最常逢的星（星盘固定时一个测点只有一颗）。 */
function usualStar(rows: readonly StatRow[]): PalaceIndex | null {
  const n = new Map<PalaceIndex, number>();
  for (const r of rows) if (r.star != null) n.set(r.star, (n.get(r.star) ?? 0) + 1);
  let best: PalaceIndex | null = null;
  let bestN = 0;
  for (const [s, c] of n) if (c > bestN) [best, bestN] = [s, c];
  return best;
}

function pValue(obs: number, perms: number, draw: () => number): number {
  let hits = 0;
  const tol = 1e-9 * Math.max(1, Math.abs(obs));
  for (let i = 0; i < perms; i++) if (Math.abs(draw()) >= Math.abs(obs) - tol) hits++;
  return (hits + 1) / (perms + 1);
}

export function testStars(
  rows: readonly StatRow[],
  stars: readonly PalaceIndex[],
  mode: StatMode,
  opts: { permutations?: number; seed?: number } = {},
): GroupTest {
  const perms = opts.permutations ?? 2000;
  const r = rng(opts.seed ?? 20261208);
  const isIn = (s: PalaceIndex | null) => s != null && stars.includes(s);
  const usable = rows.filter((x) => x.star != null && Number.isFinite(x.value));

  if (mode === '测点之间') {
    const spots = [...groupBy(usable, (x) => x.spot).values()].map((v) => ({
      value: median(v.map((x) => x.value))!,
      in: isIn(usualStar(v)),
      n: v.length,
    }));
    const values = spots.map((s) => s.value);
    const labels = spots.map((s) => s.in);
    const stat = (lab: readonly boolean[]) => {
      const a = values.filter((_, i) => lab[i]);
      const b = values.filter((_, i) => !lab[i]);
      return a.length && b.length ? median(a)! - median(b)! : null;
    };
    const nIn = labels.filter(Boolean).length;
    const nOut = labels.length - nIn;
    const effect = stat(labels);
    let p: number | null = null;
    if (effect != null && nIn >= MIN_PER_GROUP && nOut >= MIN_PER_GROUP) {
      const lab = [...labels];
      p = pValue(effect, perms, () => {
        shuffle(lab, r);
        return stat(lab)!;
      });
    }
    return { mode, effect, nIn, nOut, spots: spots.length, readings: spots.reduce((s, x) => s + x.n, 0), p };
  }

  // 同点异时：只用两种情形都测到过的测点，读数减去该测点自己的中位数。
  const groups = [...groupBy(usable, (x) => x.spot).values()].filter((v) => v.some((x) => isIn(x.star)) && v.some((x) => !isIn(x.star)));
  const centred: number[] = [];
  const labels: boolean[] = [];
  const strata: [number, number][] = [];
  for (const g of groups) {
    const md = median(g.map((x) => x.value))!;
    const start = centred.length;
    for (const x of g) {
      centred.push(x.value - md);
      labels.push(isIn(x.star));
    }
    strata.push([start, centred.length]);
  }
  const stat = (lab: readonly boolean[]) => {
    const a = centred.filter((_, i) => lab[i]);
    const b = centred.filter((_, i) => !lab[i]);
    return a.length && b.length ? mean(a) - mean(b) : null;
  };
  const nIn = labels.filter(Boolean).length;
  const nOut = labels.length - nIn;
  const effect = stat(labels);
  let p: number | null = null;
  if (effect != null && nIn >= MIN_PER_GROUP && nOut >= MIN_PER_GROUP) {
    const lab = [...labels];
    p = pValue(effect, perms, () => {
      for (const [s, e] of strata) {
        const part = lab.slice(s, e);
        shuffle(part, r);
        for (let i = s; i < e; i++) lab[i] = part[i - s]!;
      }
      return stat(lab)!;
    });
  }
  return { mode, effect, nIn, nOut, spots: groups.length, readings: centred.length, p };
}

/** p 值的白话。 */
export function verdict(t: GroupTest): string {
  if (t.effect == null) return '缺一组资料';
  if (t.p == null) return '样本太少，无从判断';
  if (t.p < 0.01) return '很难用巧合解释';
  if (t.p < 0.05) return '不太像巧合';
  if (t.p < 0.2) return '可能只是巧合';
  return '看不出差别';
}

export function formatP(p: number | null): string {
  if (p == null) return '—';
  if (p < 0.001) return 'p < 0.001';
  return `p ≈ ${p < 0.1 ? p.toFixed(3) : p.toFixed(2)}`;
}
