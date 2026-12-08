import { describe, expect, it } from 'vitest';
import { gzipSync } from 'node:zlib';
import { decodeQiScan, median, withTimeStars, type QiScanPayload } from './qiscan';
import { DEFAULT_SCHOOL } from '@hidefate/core-fengshui';
import { buildExport, parseImport } from './db';

const sample: QiScanPayload = {
  app: 'qiscan',
  v: 1,
  sentAt: Date.UTC(2026, 11, 8, 4, 0),
  layout: { id: 'L1', name: 'House 2', buildingType: '半独立式', storeys: 2, upBearingDeg: 0, doorBearingDeg: 180 },
  time: { trueSolar: false, longitude: 101.7, tzOffsetMin: 480 },
  metrics: [{ key: 'MAG', label: 'Magnetic field', unit: 'µT' }],
  floors: [{ level: 1, label: 'Ground 地面层', zones: [], items: [] }],
  readings: [
    // 2026-12-08 12:00 马来西亚时间 = 04:00 UTC，午时
    { floor: 1, spot: 'Living', palace: 9, at: Date.UTC(2026, 11, 8, 4, 0), shichen: 6, part: 'Afternoon', weekend: false, on: [], values: { MAG: 48.2 } },
    { floor: 1, spot: 'Kitchen', palace: 0, at: Date.UTC(2026, 11, 8, 4, 5), shichen: 6, part: 'Afternoon', weekend: false, on: ['Fridge'], values: { MAG: 60 } },
  ],
};

function link(p: unknown): string {
  return '#d=' + gzipSync(Buffer.from(JSON.stringify(p))).toString('base64url');
}

describe('QiScan 实测资料', () => {
  it('从链接 # 解出 gzip + base64url 资料', async () => {
    const back = await decodeQiScan(link(sample));
    expect(back).toEqual(sample);
  });

  it('贴上的 JSON 文字也能读', async () => {
    expect((await decodeQiScan(JSON.stringify(sample))).layout.name).toBe('House 2');
  });

  it('不是 QiScan 的资料、或版本较新，拒收', async () => {
    await expect(decodeQiScan(link({ app: 'other' }))).rejects.toThrow(/不是 QiScan/);
    await expect(decodeQiScan(link({ ...sample, v: 2 }))).rejects.toThrow(/版本较新/);
    await expect(decodeQiScan('#x=1')).rejects.toThrow(/没有 QiScan/);
  });

  it('每次读数补上当时该宫的时星；未归宫的只缺星', () => {
    const t = withTimeStars(sample);
    expect(t[0]!.shichenHere).toBe(6);
    expect(t[0]!.hourStar).toBeGreaterThanOrEqual(1);
    expect(t[0]!.hourStar).toBeLessThanOrEqual(9);
    expect(t[1]!.hourStar).toBeNull();
    expect(t[0]!.yearStar).toBeGreaterThanOrEqual(1);
    expect(t[1]!.yearStar).toBeNull();
  });

  it('中位数', () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });

  it('备份 v5 含 QiScan 实测，往返不失真', () => {
    const empty = { properties: [], members: [], cures: [], scenarios: [], residences: [], predictions: [], quiets: [], divinations: [], plans: [] };
    const qiscans = [{ id: 'p1:L1', propertyId: 'p1', layoutId: 'L1', importedAt: '2026-12-08T04:10:00.000Z', payload: sample }];
    const back = parseImport(JSON.stringify(buildExport({ ...empty, qiscans }, DEFAULT_SCHOOL, new Date())));
    expect(back.qiscans).toEqual(qiscans);
  });
});
