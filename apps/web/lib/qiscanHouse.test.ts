import { describe, expect, it } from 'vitest';
import { analyzeLine } from '@hidefate/core-fengshui';
import type { QiScanPayload } from './qiscan';
import { facingOf, palaceForBearing, propertyFromQiScan, roomKindOf, roomsFromQiScan } from './qiscanHouse';

let n = 0;
const id = (prefix: string) => `${prefix}-${++n}`;

const payload: QiScanPayload = {
  app: 'qiscan',
  v: 1,
  sentAt: 0,
  layout: { id: 'L1', name: 'House', buildingType: '半独立式', storeys: 2, hasBasement: false, upBearingDeg: 10, doorBearingDeg: 350, facingDeg: 10 },
  time: { trueSolar: false, longitude: 101.7, tzOffsetMin: 480 },
  metrics: [],
  floors: [
    {
      level: 1,
      label: 'Ground 地面层',
      zones: [
        { name: 'Living 客厅', areaM2: 30, palaces: [[1, 60], [6, 30], [8, 4]] },
        { name: 'Kitchen 厨房', areaM2: 12, palaces: [[2, 48]] },
        { name: 'Porch', areaM2: 12, palaces: [[0, 48]] },
      ],
      items: [
        { kind: 'STOVE', name: 'Stove', palace: 2, source: true },
        { kind: 'FRIDGE', name: 'Fridge', palace: 2, source: true },
        { kind: 'STAIRS', name: 'Staircase', palace: 5, source: false },
      ],
    },
    { level: 2, label: 'Floor 2 · 2楼', zones: [{ name: 'Master bedroom 主卧', areaM2: 20, palaces: [[9, 80]] }], items: [] },
  ],
  readings: [],
};

describe('由 QiScan 户型建房屋', () => {
  it('分区名称归到房间种类', () => {
    expect(roomKindOf('Master bedroom 主卧')).toBe('主卧');
    expect(roomKindOf('Bedroom 卧室')).toBe('次卧');
    expect(roomKindOf('Guest bedroom')).toBe('客房');
    expect(roomKindOf('Bathroom 卫生间')).toBe('卫浴');
    expect(roomKindOf('Store 储物')).toBe('储藏');
    expect(roomKindOf('Corridor 走廊')).toBe('其他');
  });

  it('罗盘八方归宫', () => {
    expect(palaceForBearing(0)).toBe(1);
    expect(palaceForBearing(350)).toBe(1);
    expect(palaceForBearing(180)).toBe(9);
    expect(palaceForBearing(225)).toBe(2);
  });

  it('房间：大门在前，各层分区按宫位，小块擦边的宫不算，物件转成灶、楼梯', () => {
    const rooms = roomsFromQiScan(payload, id);
    expect(rooms[0]).toMatchObject({ kind: '大门', palaces: [1], floorLevel: 1 });
    const living = rooms.find((r) => r.label === 'Living 客厅')!;
    expect(living.kind).toBe('客厅');
    expect(living.palaces).toEqual([1, 6]);
    expect(living.primaryPalace).toBe(1);
    expect(rooms.find((r) => r.kind === '灶位')).toMatchObject({ palaces: [2] });
    expect(rooms.find((r) => r.kind === '楼梯')).toMatchObject({ palaces: [5] });
    expect(rooms.find((r) => r.kind === '主卧')).toMatchObject({ floorLevel: 2, palaces: [9] });
    // 未归宫的分区与普通电器不成房间
    expect(rooms.some((r) => r.label === 'Porch' || r.label === 'Fridge')).toBe(false);
  });

  it('坐山取向首之冲，排得出盘', () => {
    expect(facingOf(payload)).toBe(10);
    const p = propertyFromQiScan(payload, { name: 'House', buildingType: '半独立式', facingDeg: 10, moveInYear: 2024 }, id);
    expect(p.sitting).toBe(190);
    expect(p.storeys).toBe(2);
    expect(p.floor).toBeUndefined();
    expect(p.entryMode).toBe('九宫格');
    expect(() => analyzeLine(p.sitting)).not.toThrow();
  });

  it('旧版 QiScan 没送向时，退用大门方位', () => {
    const old = { ...payload, layout: { ...payload.layout, facingDeg: undefined } };
    expect(facingOf(old)).toBe(350);
  });
});
