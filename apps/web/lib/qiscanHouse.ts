/**
 * 由 QiScan 户型建一处新房屋：类别、层数、坐向、各层房间与宫位都从 QiScan 带过来，免得再输入一次。
 *
 * QiScan 的分区名称是自由文字（如「Master bedroom 主卧」），这里按关键字归到本站的房间种类；
 * 认不出的归「其他」并保留原名。楼梯、灶、神台、电箱、鱼缸这几样 QiScan 记为物件，也一并转成房间。
 * 坐向取 QiScan 估的「大门所在那一面朝外的方向」，只是起点，建好后宜到现场用罗盘复核。
 */

import {
  COMMERCIAL_TYPES,
  RESIDENTIAL_TYPES,
  requiresFloor,
  requiresStoreys,
  type BuildingType,
  type PalaceIndex,
  type PropertyProfile,
  type RoomKind,
  type RoomPlacement,
} from '@hidefate/core-fengshui';
import type { QiScanPayload } from './qiscan';

const KIND_RULES: [RegExp, RoomKind][] = [
  [/主卧|master/i, '主卧'],
  [/儿童|kid|child|baby/i, '儿童房'],
  [/老人|elder|grand/i, '老人房'],
  [/客房|guest/i, '客房'],
  [/佣人|maid|helper/i, '佣人房'],
  [/卧|bed ?room|^bed\b/i, '次卧'],
  [/家庭厅|family/i, '家庭厅'],
  [/客厅|living|hall\b/i, '客厅'],
  [/餐|dining/i, '餐厅'],
  [/厨|kitchen|pantry/i, '厨房'],
  [/书房|study|library/i, '书房'],
  [/神|祖先|prayer|altar/i, '神位'],
  [/阳台|balcony/i, '阳台'],
  [/玄关|entrance|foyer/i, '玄关'],
  [/天井|courtyard|air ?well/i, '天井'],
  [/花园|庭院|garden|yard|lawn/i, '庭院花园'],
  [/洗衣|laundry|utility|wash/i, '洗衣房'],
  [/厕所|toilet|\bwc\b|powder/i, '厕所'],
  [/卫|浴|bath|shower/i, '卫浴'],
  [/车库|车房|garage|car ?porch|porch/i, '车库'],
  [/楼梯|stair/i, '楼梯'],
  [/储|仓|store|storage|closet/i, '储藏'],
  [/泳池|pool/i, '泳池'],
  [/办公|office|work/i, '办公位'],
];

/** 分区名称 → 房间种类。 */
export function roomKindOf(name: string): RoomKind {
  for (const [re, kind] of KIND_RULES) if (re.test(name)) return kind;
  return '其他';
}

/** QiScan 物件中要当成房间的几样。 */
const ITEM_KIND: Record<string, RoomKind> = {
  STAIRS: '楼梯',
  STOVE: '灶位',
  ALTAR: '神位',
  DB_BOX: '电箱',
  AQUARIUM: '鱼缸水景',
};

const TYPES: readonly BuildingType[] = [...RESIDENTIAL_TYPES, ...COMMERCIAL_TYPES];

export function buildingTypeOf(p: QiScanPayload): BuildingType | null {
  const t = p.layout.buildingType;
  return t && (TYPES as readonly string[]).includes(t) ? (t as BuildingType) : null;
}

const isPalace = (n: number): n is PalaceIndex => Number.isInteger(n) && n >= 1 && n <= 9;

/** 罗盘八方 → 洛书宫（与 QiScan 同法）。 */
export function palaceForBearing(deg: number): PalaceIndex {
  const sector = Math.floor((((deg % 360) + 360) % 360 + 22.5) / 45) % 8;
  return ([1, 8, 3, 4, 9, 2, 7, 6] as const)[sector]!;
}

/** QiScan 送来的向（度）；旧版没送时退而用大门方位。 */
export function facingOf(p: QiScanPayload): number | null {
  const f = p.layout.facingDeg ?? p.layout.doorBearingDeg;
  return typeof f === 'number' && Number.isFinite(f) ? ((f % 360) + 360) % 360 : null;
}

/** 由 QiScan 户型列出房间：各层分区、几样物件、地面层的大门。 */
export function roomsFromQiScan(p: QiScanPayload, newId: (prefix: string) => string): RoomPlacement[] {
  const multi = p.floors.length > 1;
  const out: RoomPlacement[] = [];
  for (const f of p.floors) {
    const floorLevel = multi ? f.level : undefined;
    for (const z of f.zones) {
      const cells = z.palaces.filter(([pal]) => isPalace(pal));
      const total = cells.reduce((s, [, n]) => s + n, 0);
      if (total === 0) continue;
      // 只取占该分区一成半以上的宫，免得擦边一两格也算进去；最大的一宫总会留下
      const palaces = cells.filter(([, n], i) => i === 0 || n / total >= 0.15).map(([pal]) => pal as PalaceIndex);
      const kind = roomKindOf(z.name);
      out.push({
        id: newId('r'),
        kind,
        label: z.name,
        palaces,
        primaryPalace: palaces[0]!,
        ...(floorLevel != null ? { floorLevel } : {}),
      });
    }
    for (const it of f.items) {
      const kind = ITEM_KIND[it.kind];
      if (!kind || !isPalace(it.palace)) continue;
      out.push({
        id: newId('r'),
        kind,
        label: it.name,
        palaces: [it.palace],
        primaryPalace: it.palace,
        ...(floorLevel != null ? { floorLevel } : {}),
      });
    }
  }
  const door = p.layout.doorBearingDeg;
  if (typeof door === 'number' && Number.isFinite(door)) {
    const pal = palaceForBearing(door);
    out.unshift({ id: newId('r'), kind: '大门', label: '大门', palaces: [pal], primaryPalace: pal, ...(multi ? { floorLevel: 1 } : {}) });
  }
  return out;
}

export interface NewHouseInput {
  name: string;
  buildingType: BuildingType;
  /** 向首度数。坐山取其对冲。 */
  facingDeg: number;
  moveInYear: number;
  /** 公寓、办公室等：单位所在楼层。 */
  floor?: number;
}

export function propertyFromQiScan(
  p: QiScanPayload,
  input: NewHouseInput,
  newId: (prefix: string) => string,
): PropertyProfile {
  const t = input.buildingType;
  const storeys = Math.max(1, p.layout.storeys ?? p.floors.filter((f) => f.level >= 1).length);
  return {
    id: newId('p'),
    name: input.name.trim() || p.layout.name,
    buildingType: t,
    floor: requiresFloor(t) ? (input.floor ?? p.layout.unitFloor) : undefined,
    storeys: requiresStoreys(t) ? storeys : undefined,
    hasBasement: requiresStoreys(t) ? Boolean(p.layout.hasBasement) : undefined,
    sitting: Math.round((((input.facingDeg + 180) % 360) + 360) % 360 * 10) / 10,
    moveInYear: input.moveInYear,
    missingCorners: [],
    rooms: roomsFromQiScan(p, newId),
    entryMode: '九宫格',
    note: `由 QiScan 户型「${p.layout.name}」建立；坐向取自 QiScan 的大门一面，宜到现场用罗盘复核。`,
  };
}
