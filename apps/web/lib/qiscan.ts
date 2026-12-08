/**
 * QiScan 实测资料。
 *
 * QiScan 是另一个手机应用：在屋内逐点实测磁场、电噪声、背景声、Wi-Fi 与手机信号，
 * 每个测点按户型图与坐向归入九宫。它把资料放在链接的 # 之后（gzip + base64url），
 * 打开本站 /qiscan 页即可存进某处房屋。# 之后的内容不会送到任何服务器。
 *
 * 这里只存、只统计，不下断语：实测值与飞星、时星并排给人看，相关与否由人判断。
 */

import { timeChart, type HourBasis, type PalaceIndex } from '@hidefate/core-fengshui';

export interface QiScanMetric {
  key: string;
  label: string;
  unit: string;
}

export interface QiScanReading {
  floor: number;
  spot: string;
  /** 1–9；0 表示未能归宫。 */
  palace: number;
  zone?: string;
  /** 毫秒时间戳。 */
  at: number;
  /** QiScan 按其设定算出的时辰序号，0 = 子。 */
  shichen: number;
  part: string;
  weekend: boolean;
  /** 实测时开着的电器名称。 */
  on: string[];
  values: Record<string, number>;
}

export interface QiScanPayload {
  app: 'qiscan';
  v: number;
  sentAt: number;
  layout: {
    id: string;
    name: string;
    place?: string;
    buildingType?: string;
    storeys?: number;
    hasBasement?: boolean;
    unitFloor?: number;
    upBearingDeg?: number;
    doorBearingDeg?: number;
    /** QiScan 估的向：大门所在那一面朝外的方向（度）。较新的 QiScan 才有。 */
    facingDeg?: number;
  };
  time: { trueSolar: boolean; longitude: number; tzOffsetMin: number };
  metrics: QiScanMetric[];
  floors: {
    level: number;
    label: string;
    zones: { name: string; areaM2: number; palaces: [number, number][] }[];
    items: { kind: string; name: string; palace: number; source: boolean }[];
  }[];
  readings: QiScanReading[];
}

/** 房屋页读到这个键（sessionStorage）就直接打开「实测」分页。 */
export const OPEN_TAB_KEY = 'hidefate.house.openTab';

export const SHICHEN = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const;

function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function gunzip(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return await new Response(stream).text();
}

/** 校验并整理一份 QiScan 资料；不合格时抛出可读的错误。 */
export function parsePayload(raw: unknown): QiScanPayload {
  const o = raw as Partial<QiScanPayload> | null;
  if (!o || o.app !== 'qiscan') throw new Error('这不是 QiScan 的资料。');
  if (typeof o.v !== 'number' || o.v > 1) throw new Error('QiScan 资料版本较新，请先更新本站。');
  if (!o.layout?.id || !Array.isArray(o.readings) || !Array.isArray(o.metrics)) throw new Error('QiScan 资料不完整。');
  return o as QiScanPayload;
}

/** 从链接的 # 部分（形如 `d=...`）或贴上的 JSON 文字读出资料。 */
export async function decodeQiScan(input: string): Promise<QiScanPayload> {
  const t = input.trim();
  if (t.startsWith('{')) return parsePayload(JSON.parse(t));
  const m = /(?:^|[#&])d=([A-Za-z0-9_-]+)/.exec(t);
  if (!m) throw new Error('链接里没有 QiScan 资料。');
  return parsePayload(JSON.parse(await gunzip(b64urlToBytes(m[1]!))));
}

export function median(v: readonly number[]): number | null {
  if (v.length === 0) return null;
  const s = [...v].sort((a, b) => a - b);
  const h = Math.floor(s.length / 2);
  return s.length % 2 ? s[h]! : (s[h - 1]! + s[h]!) / 2;
}

export function formatValue(m: QiScanMetric, v: number): string {
  return m.unit === 'µT' ? `${v.toFixed(1)} ${m.unit}` : `${Math.round(v)} ${m.unit}`;
}

/** 一次读数当时落在其宫位的年、月、日、时紫白星（依 QiScan 送来的时辰依据与经度）。 */
export interface TimedReading extends QiScanReading {
  yearStar: PalaceIndex | null;
  monthStar: PalaceIndex | null;
  hourStar: PalaceIndex | null;
  dayStar: PalaceIndex | null;
  /** 本站按同一依据算出的时辰序号。 */
  shichenHere: number;
}

export function withTimeStars(p: QiScanPayload): TimedReading[] {
  const hourBasis: HourBasis = p.time.trueSolar ? '真太阳时' : '钟表时间';
  return p.readings.map((r) => {
    let yearStar: PalaceIndex | null = null;
    let monthStar: PalaceIndex | null = null;
    let hourStar: PalaceIndex | null = null;
    let dayStar: PalaceIndex | null = null;
    let shichenHere = r.shichen;
    try {
      const c = timeChart(new Date(r.at), {
        hourBasis,
        longitude: p.time.longitude,
        utcOffsetHours: p.time.tzOffsetMin / 60,
      });
      shichenHere = c.shiChen.index;
      if (r.palace >= 1 && r.palace <= 9) {
        yearStar = c.year.plate[r.palace as PalaceIndex];
        monthStar = c.month.plate[r.palace as PalaceIndex];
        hourStar = c.hour.plate[r.palace as PalaceIndex];
        dayStar = c.day.plate[r.palace as PalaceIndex];
      }
    } catch {
      // 时盘算不出时只缺星，读数照列
    }
    return { ...r, yearStar, monthStar, hourStar, dayStar, shichenHere };
  });
}
