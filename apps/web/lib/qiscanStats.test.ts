import { describe, expect, it } from 'vitest';
import type { PalaceIndex } from '@hidefate/core-fengshui';
import { testStars, verdict, type StatRow } from './qiscanStats';

function spot(name: string, star: PalaceIndex, values: number[]): StatRow[] {
  return values.map((value) => ({ spot: name, star, value }));
}

describe('实测对照检验', () => {
  // 六个测点：逢五黄的三点高，其余三点低
  const fixed: StatRow[] = [
    ...spot('A', 5, [10]), ...spot('B', 5, [11]), ...spot('C', 5, [12]),
    ...spot('D', 1, [1]), ...spot('E', 8, [2]), ...spot('F', 6, [3]),
  ];

  it('测点之间：中位数之差，一个测点一票', () => {
    const t = testStars(fixed, [5], '测点之间');
    expect(t.effect).toBe(9);
    expect(t.nIn).toBe(3);
    expect(t.nOut).toBe(3);
    expect(t.spots).toBe(6);
    // 六取三共 20 种分法，有 4 种的中位数差达到 ±9：p 约 0.2。六个测点再整齐也说明不了什么。
    expect(t.p!).toBeGreaterThan(0.15);
    expect(t.p!).toBeLessThan(0.25);
    expect(verdict(t)).toBe('可能只是巧合');
  });

  it('同一测点多测几次不会把 p 压低', () => {
    const many = fixed.flatMap((r) => Array.from({ length: 10 }, () => r));
    const a = testStars(fixed, [5], '测点之间');
    const b = testStars(many, [5], '测点之间');
    expect(b.readings).toBe(60);
    expect(b.nIn).toBe(3);
    expect(Math.abs(b.p! - a.p!)).toBeLessThan(0.03);
  });

  it('同点异时：扣掉测点本身的高低，只看逢星时多出多少', () => {
    const rows: StatRow[] = [];
    const base = [5, 40, 80, 120, 15];
    base.forEach((b, i) => {
      for (let k = 0; k < 8; k++) {
        const hit = k % 2 === 0;
        rows.push({ spot: `S${i}`, star: hit ? 5 : ((k % 8) + 1 === 5 ? 6 : (((k % 8) + 1) as PalaceIndex)), value: b + (hit ? 2 : 0) + (k % 3) * 0.1 });
      }
    });
    const t = testStars(rows, [5], '同点异时');
    expect(t.spots).toBe(5);
    expect(t.effect!).toBeGreaterThan(1.8);
    expect(t.effect!).toBeLessThan(2.2);
    expect(t.p!).toBeLessThan(0.01);
    expect(verdict(t)).toBe('很难用巧合解释');
  });

  it('同点异时：只逢过一种情形的测点不算', () => {
    const rows: StatRow[] = [...spot('X', 5, [1, 2, 3]), ...spot('Y', 2, [4, 5, 6])];
    const t = testStars(rows, [5], '同点异时');
    expect(t.spots).toBe(0);
    expect(t.effect).toBeNull();
    expect(verdict(t)).toBe('缺一组资料');
  });

  it('样本太少不给 p', () => {
    const t = testStars(fixed.slice(0, 4), [5], '测点之间');
    expect(t.nOut).toBe(1);
    expect(t.p).toBeNull();
    expect(verdict(t)).toBe('样本太少，无从判断');
  });

  it('同一份资料每次算出同一个 p', () => {
    expect(testStars(fixed, [5], '测点之间').p).toBe(testStars(fixed, [5], '测点之间').p);
  });
});
