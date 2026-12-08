'use client';

/**
 * 本地优先存储（IndexedDB / Dexie）。
 *
 * 隐私设计：所有资料只存在本机浏览器，无任何自动上传。
 * 导出需用户明确点击「导出」，导入亦然。
 */

import Dexie, { type Table } from 'dexie';
import { resolveSchool, type PropertyProfile, type SchoolSettings } from '@hidefate/core-fengshui';
import { loadSchool, saveSchool } from './schoolStore';
import type { AppliedCure, ResidencePeriod } from '@hidefate/core-synthesis';
import type { BirthInput } from '@hidefate/core-bazi';
import type { PredictionRecord, QuietRecord } from '@hidefate/core-ledger';
import type { XiangPosterior } from '@hidefate/core-xiangyi';
import type { QiScanPayload } from './qiscan';

export interface StoredProperty extends PropertyProfile {
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface StoredMember extends BirthInput {
  id: string;
  propertyId: string;
  name: string;
  relation?: string;
  /** 常用房间 id。 */
  roomIds?: string[];
}

export interface StoredCure extends AppliedCure {
  propertyId: string;
  /** 化解生效年份（默认取 appliedOn 的年份）。 */
  effectiveFromYear?: number;
  photoDataUrl?: string;
}

export interface StoredScenario {
  id: string;
  propertyId: string;
  name: string;
  changesJson: string;
  note?: string;
  createdAt: string;
}

/** 居住史。人维度，跨房产，故与 properties／members 分表。 */
export interface StoredResidence extends ResidencePeriod {}

/**
 * 预测账本。**只增不改** —— 结算由 core-ledger 产出新对象后整条 put 回来，
 * 绝不在此处就地改字段。
 */
export interface StoredPrediction extends PredictionRecord {}

/** 负样本：「这年这方面平安无事」。只能由用户主动填写。 */
export interface StoredQuiet extends QuietRecord {}

/** 个人象意后验。可随时由账本重算，故此表是缓存而非事实来源。 */
export interface StoredPosterior extends XiangPosterior {
  /** 复合主键 `${personId}|${xiangId}`。 */
  key: string;
}

export type DivinationStatus = '待结算' | '已结算' | '窗口过期' | '已作废';

/** 占局盘面快照。权威仍是按 castAt 重放，此表只为回看省一次重排。 */
export interface StoredDivinationRow {
  id: string;
  key: string;
  /** 同一件事的第几次占。复占留档，序号是它们的次序。 */
  sequence: number;
  question: string;
  category: string;
  castAt: string;
  resolveBy: string;
  juShu: string;
  status: DivinationStatus;
  outcome?: string;
  /** 作废留痕。作废的局不删除 —— 复占编号照算，只是不再显示于默认列表、不参与校准。 */
  voided?: { recordedAt: string; reason?: string; previousStatus: Exclude<DivinationStatus, '已作废'> };
  resolution: { criterion: string; judge: '用户自评' | '客观记录'; windowDays: number };
  predictionId: string;
  chartJson: string;
}

/**
 * 户型图与叠盘设定。一处房屋一张图，与 properties 分表 ——
 * 图片动辄几百 KB，不该在每次读房屋清单时一并载入。
 * 房间的宫位仍以 property.rooms 为准；这里只多记房间钉在图上的位置，换定向时可重新归宫。
 */
export interface StoredPlan {
  propertyId: string;
  /** 缩小后的 JPEG data URL（长边不超过 1600px）。 */
  image: string;
  width: number;
  height: number;
  /** 外墙多边形（图片像素）。未描时为空，视作整张图。 */
  polygon: [number, number][];
  /** 太极点；未设时取外墙重心。 */
  taiji?: [number, number];
  /** 北在图上的角度（图正上方 0°，顺时针）。 */
  northImageAngle: number;
  /** 房间钉在图上的位置。roomId 对应 property.rooms[].id。 */
  pins: { roomId: string; x: number; y: number }[];
  updatedAt: string;
}

/**
 * QiScan 实测。一处房屋可收多份（每个 QiScan 户型一份）；同一户型再送来时整份覆盖，
 * 因为 QiScan 每次都送出该户型的全部读数。
 */
export interface StoredQiScan {
  /** `${propertyId}:${layoutId}` */
  id: string;
  propertyId: string;
  layoutId: string;
  importedAt: string;
  payload: QiScanPayload;
}

export interface AppSettings {
  key: 'settings';
  /** AI 供应商配置（全部可留空，不影响任何离线推算）。 */
  aiProvider?: 'deepseek' | 'groq' | 'openrouter' | 'gemini' | 'siliconflow' | 'ollama' | 'custom';
  aiApiKey?: string;
  aiBaseUrl?: string;
  aiModel?: string;
  /** 直连供应商而不经本机 Next 转发。 */
  aiDirect?: boolean;
  /** 用户是否已知悉「提问会把宅盘与成员命理送往第三方」。 */
  aiConsent?: boolean;
  /** 上次成功拉取的模型列表（离线时仍可选，避免每次进设置都要联网）。 */
  aiModelCache?: { id: string; name: string; free: boolean; contextLength: number | null }[];
  aiModelCacheAt?: string;
  language?: 'zh-CN' | 'en';
}

export const SETTINGS_KEY = 'settings' as const;

export async function loadSettings(): Promise<AppSettings> {
  const s = await db().settings.get(SETTINGS_KEY);
  return s ?? { key: SETTINGS_KEY };
}

export async function saveSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const cur = await loadSettings();
  const next: AppSettings = { ...cur, ...patch, key: SETTINGS_KEY };
  await db().settings.put(next);
  return next;
}

class HideFateDB extends Dexie {
  properties!: Table<StoredProperty, string>;
  members!: Table<StoredMember, string>;
  cures!: Table<StoredCure, string>;
  scenarios!: Table<StoredScenario, string>;
  settings!: Table<AppSettings, string>;
  residences!: Table<StoredResidence, string>;
  predictions!: Table<StoredPrediction, string>;
  quiets!: Table<StoredQuiet, string>;
  posteriors!: Table<StoredPosterior, string>;
  divinations!: Table<StoredDivinationRow, string>;
  plans!: Table<StoredPlan, string>;
  qiscans!: Table<StoredQiScan, string>;

  constructor() {
    super('hidefate');
    this.version(1).stores({
      properties: 'id, name, buildingType, updatedAt',
      members: 'id, propertyId, name',
      cures: 'id, propertyId, palace, appliedOn',
      scenarios: 'id, propertyId, createdAt',
      settings: 'key',
    });
    // v2：对轨回路的四张表。旧库升级时自动建表，既有资料不动。
    this.version(2).stores({
      residences: 'id, personId, propertyId, fromYear',
      predictions: 'id, personId, status, domain, createdAt',
      quiets: 'id, personId, year, domain',
      posteriors: 'key, personId, xiangId',
    });
    // v3：占局盘面。
    this.version(3).stores({
      divinations: 'id, key, castAt, status, category',
    });
    // v4：户型图。只加表，旧表不动。
    this.version(4).stores({
      plans: 'propertyId, updatedAt',
    });
    // v5：QiScan 实测。只加表，旧表不动。
    this.version(5).stores({
      qiscans: 'id, propertyId, importedAt',
    });
  }
}

let _db: HideFateDB | null = null;

/** 惰性取得 DB —— 避免在服务端渲染时触碰 IndexedDB。 */
export function db(): HideFateDB {
  if (typeof window === 'undefined') {
    throw new Error('本地资料库只能在浏览器端使用。');
  }
  if (!_db) _db = new HideFateDB();
  return _db;
}

export function newId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${rand}`;
}

/** 导出文件格式版本。v3：补上占局盘面与门派设置（第零期审计 D5）；v4：户型图；v5：QiScan 实测。 */
export const EXPORT_VERSION = 5;

export interface ExportShape {
  version?: number;
  exportedAt?: string;
  properties?: StoredProperty[];
  members?: StoredMember[];
  cures?: StoredCure[];
  scenarios?: StoredScenario[];
  residences?: StoredResidence[];
  predictions?: StoredPrediction[];
  quiets?: StoredQuiet[];
  /** v3 起：占局盘面。账本里的占局预测要靠它回看盘面。 */
  divinations?: StoredDivinationRow[];
  /** v4 起：户型图与叠盘设定。 */
  plans?: StoredPlan[];
  /** v5 起：QiScan 实测。 */
  qiscans?: StoredQiScan[];
  /** v3 起：门派设置。 */
  school?: Partial<SchoolSettings>;
}

/**
 * 组出导出内容（纯函数，便于测试）。
 *
 * 刻意**不导出**：
 *   - `posteriors` —— 随时可由账本重算；导出它只会在导入后与账本不一致，且不一致时没人看得出来。
 *   - `settings` —— 内含 AI 供应商的 API Key。导出文件常被转发、存云盘，Key 不该跟着走。
 */
export function buildExport(
  tables: Required<Omit<ExportShape, 'version' | 'exportedAt' | 'school'>>,
  school: SchoolSettings,
  now: Date,
): ExportShape {
  return { version: EXPORT_VERSION, exportedAt: now.toISOString(), ...tables, school };
}

/** 解析导入文件；v2 及更早的文件照样可读（缺的表视为空）。 */
export function parseImport(json: string): ExportShape {
  const data = JSON.parse(json) as ExportShape;
  if (data == null || typeof data !== 'object') throw new Error('不是有效的备份文件。');
  if (data.version != null && data.version > EXPORT_VERSION) {
    throw new Error(`备份文件版本 v${data.version} 比本 App 新（v${EXPORT_VERSION}），请先更新 App。`);
  }
  return data;
}

/** 导出全部资料为 JSON（用户主动触发）。 */
export async function exportAll(): Promise<string> {
  const d = db();
  const [properties, members, cures, scenarios, residences, predictions, quiets, divinations, plans, qiscans] = await Promise.all([
    d.properties.toArray(),
    d.members.toArray(),
    d.cures.toArray(),
    d.scenarios.toArray(),
    d.residences.toArray(),
    d.predictions.toArray(),
    d.quiets.toArray(),
    d.divinations.toArray(),
    d.plans.toArray(),
    d.qiscans.toArray(),
  ]);
  const out = buildExport(
    { properties, members, cures, scenarios, residences, predictions, quiets, divinations, plans, qiscans },
    loadSchool(),
    new Date(),
  );
  return JSON.stringify(out, null, 2);
}

/** 导入 JSON（覆盖同 id 记录）。 */
export async function importAll(
  json: string,
): Promise<{ properties: number; members: number; predictions: number; divinations: number }> {
  const data = parseImport(json);
  const d = db();
  await d.transaction(
    'rw',
    [d.properties, d.members, d.cures, d.scenarios, d.residences, d.predictions, d.quiets, d.divinations, d.plans, d.qiscans],
    async () => {
      if (data.properties?.length) await d.properties.bulkPut(data.properties);
      if (data.members?.length) await d.members.bulkPut(data.members);
      if (data.cures?.length) await d.cures.bulkPut(data.cures);
      if (data.scenarios?.length) await d.scenarios.bulkPut(data.scenarios);
      if (data.residences?.length) await d.residences.bulkPut(data.residences);
      if (data.predictions?.length) await d.predictions.bulkPut(data.predictions);
      if (data.quiets?.length) await d.quiets.bulkPut(data.quiets);
      if (data.divinations?.length) await d.divinations.bulkPut(data.divinations);
      if (data.plans?.length) await d.plans.bulkPut(data.plans);
      if (data.qiscans?.length) await d.qiscans.bulkPut(data.qiscans);
    },
  );
  if (data.school) saveSchool(resolveSchool(data.school));
  return {
    properties: data.properties?.length ?? 0,
    members: data.members?.length ?? 0,
    predictions: data.predictions?.length ?? 0,
    divinations: data.divinations?.length ?? 0,
  };
}
