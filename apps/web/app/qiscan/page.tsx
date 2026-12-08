'use client';

/**
 * 接收 QiScan 实测 —— QiScan 手机应用把资料放在链接 # 之后送来，这里选一处房屋存起来。
 * 资料只在本机浏览器里解开与保存，不经任何服务器。
 */

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import {
  COMMERCIAL_TYPES,
  RESIDENTIAL_TYPES,
  degreeToMountain,
  requiresFloor,
  type BuildingType,
} from '@hidefate/core-fengshui';
import { db, newId, type StoredProperty } from '../../lib/db';
import { OPEN_TAB_KEY, decodeQiScan, type QiScanPayload } from '../../lib/qiscan';
import { buildingTypeOf, facingOf, propertyFromQiScan, roomsFromQiScan } from '../../lib/qiscanHouse';
import { useProperty } from '../../lib/PropertyContext';
import { AppBar } from '../../components/mobile/ui';

/** 「存到哪一处」里代表「新建一处」的值。 */
const NEW = '__new';

const ACTIVE_KEY = 'hidefate.activeProperty';

function fmtTime(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export default function QiScanImportPage() {
  const router = useRouter();
  const [payload, setPayload] = useState<QiScanPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paste, setPaste] = useState('');
  const [properties, setProperties] = useState<StoredProperty[] | null>(null);
  const [target, setTarget] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const { reload, setActive } = useProperty();
  // 新建房屋的几项（由 QiScan 预填）
  const [hName, setHName] = useState('');
  const [hType, setHType] = useState<BuildingType>('半独立式');
  const [hFacing, setHFacing] = useState<string>('');
  const [hYear, setHYear] = useState<number>(new Date().getFullYear());
  const [hFloor, setHFloor] = useState<string>('');

  useEffect(() => {
    if (!payload) return;
    setHName(payload.layout.name);
    setHType(buildingTypeOf(payload) ?? '其他');
    const f = facingOf(payload);
    setHFacing(f == null ? '' : String(Math.round(f * 10) / 10));
    if (payload.layout.unitFloor != null) setHFloor(String(payload.layout.unitFloor));
  }, [payload]);

  const previewRooms = useMemo(() => (payload ? roomsFromQiScan(payload, (x) => x) : []), [payload]);
  const facingNum = hFacing.trim() === '' ? NaN : Number(hFacing);
  const facingOk = Number.isFinite(facingNum) && facingNum >= 0 && facingNum < 360;
  const newOk = hName.trim() !== '' && facingOk && hYear >= 1864 && hYear <= 2200 && (!requiresFloor(hType) || hFloor.trim() !== '');

  useEffect(() => {
    void db()
      .properties.orderBy('updatedAt')
      .reverse()
      .toArray()
      .then(setProperties);
    const h = window.location.hash;
    if (h.includes('d=')) {
      decodeQiScan(h)
        .then(setPayload)
        .catch((e) => setError(e instanceof Error ? e.message : String(e)));
    }
  }, []);

  // 默认选：同名房屋 > 上次打开的房屋 > 第一处
  useEffect(() => {
    if (!payload || !properties || target) return;
    if (properties.length === 0) {
      setTarget(NEW);
      return;
    }
    const active = localStorage.getItem(ACTIVE_KEY);
    const pick =
      properties.find((p) => p.name.trim() === payload.layout.name.trim())?.id ??
      properties.find((p) => p.id === active)?.id ??
      properties[0]!.id;
    setTarget(pick);
  }, [payload, properties, target]);

  const summary = useMemo(() => {
    if (!payload) return null;
    const times = payload.readings.map((r) => r.at).sort((a, b) => a - b);
    const spots = new Set(payload.readings.map((r) => `${r.floor}:${r.spot}`)).size;
    return {
      readings: payload.readings.length,
      spots,
      floors: payload.floors.length,
      from: times[0],
      to: times[times.length - 1],
      unplaced: payload.readings.filter((r) => !(r.palace >= 1 && r.palace <= 9)).length,
    };
  }, [payload]);

  async function save() {
    if (!payload || !target) return;
    if (target === NEW && !newOk) return;
    setBusy(true);
    try {
      let propertyId = target;
      if (target === NEW) {
        const now = new Date().toISOString();
        const prop = propertyFromQiScan(
          payload,
          { name: hName, buildingType: hType, facingDeg: facingNum, moveInYear: hYear, floor: hFloor.trim() === '' ? undefined : Number(hFloor) },
          newId,
        );
        await db().properties.put({ ...prop, createdAt: now, updatedAt: now });
        propertyId = prop.id;
        setActive(prop.id);
        reload();
      }
      await db().qiscans.put({
        id: `${propertyId}:${payload.layout.id}`,
        propertyId,
        layoutId: payload.layout.id,
        importedAt: new Date().toISOString(),
        payload,
      });
      localStorage.setItem(ACTIVE_KEY, propertyId);
      sessionStorage.setItem(OPEN_TAB_KEY, '实测');
      // 资料已存，清掉网址里的一长串，免得重整页面时又问一次
      history.replaceState(null, '', window.location.pathname);
      router.push('/house');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  async function readPaste() {
    setError(null);
    try {
      setPayload(await decodeQiScan(paste));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const target_ = properties?.find((p) => p.id === target);

  return (
    <>
      <AppBar title="接收 QiScan 实测" back="/" />
      <div className="space-y-4 px-4 py-4">
        {error && <p className="card border-cinnabar/40 text-[0.875rem] text-cinnabar">{error}</p>}

        {!payload && (
          <div className="card space-y-3">
            <p className="text-[0.875rem] leading-relaxed text-ink-soft">
              在 QiScan 的热图页点「HideFate」，会直接打开本页并带上资料。若是用「Share as text」分享出来的文字，贴在下面：
            </p>
            <textarea
              className="field min-h-[6rem] font-mono text-[0.75rem]"
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
              placeholder='{"app":"qiscan", …}'
            />
            <button type="button" className="btn btn-primary btn-block" onClick={() => void readPaste()} disabled={!paste.trim()}>
              读取
            </button>
          </div>
        )}

        {payload && summary && (
          <>
            <div className="card space-y-1.5">
              <p className="font-serif text-[1.0625rem] font-semibold">{payload.layout.name}</p>
              {payload.layout.place && <p className="text-[0.8125rem] text-ink-mute">{payload.layout.place}</p>}
              <p className="text-[0.875rem]">
                {summary.readings} 次读数 · {summary.spots} 个测点 · {summary.floors} 层
                {payload.layout.buildingType ? ` · ${payload.layout.buildingType}` : ''}
              </p>
              {summary.from != null && (
                <p className="text-[0.8125rem] text-ink-mute">
                  {fmtTime(summary.from)} 至 {fmtTime(summary.to!)}
                </p>
              )}
              <p className="text-[0.8125rem] text-ink-mute">
                时辰依{payload.time.trueSolar ? `真太阳时（经度 ${payload.time.longitude.toFixed(2)}）` : '钟表时间'}
                {payload.layout.doorBearingDeg != null ? ` · 大门在 ${Math.round(payload.layout.doorBearingDeg)}° 方` : ''}
              </p>
              {summary.unplaced > 0 && (
                <p className="text-[0.8125rem] text-cinnabar">有 {summary.unplaced} 次读数未能归宫（户型未画完），只列出不入九宫统计。</p>
              )}
              {payload.layout.upBearingDeg == null && (
                <p className="text-[0.8125rem] text-cinnabar">QiScan 里还没定北方，宫位是按「图上方为北」排的，可能与本站的盘对不上。</p>
              )}
            </div>

            {properties && (
              <div className="card space-y-2">
                <p className="text-[0.875rem] font-semibold">存到哪一处房屋？</p>
                {properties.map((p) => (
                  <label key={p.id} className="flex items-center gap-2 py-1 text-[0.9375rem]">
                    <input type="radio" name="target" checked={target === p.id} onChange={() => setTarget(p.id)} />
                    <span>{p.name}</span>
                    <span className="text-[0.75rem] text-ink-mute">{p.buildingType}</span>
                  </label>
                ))}
                <label className="flex items-center gap-2 py-1 text-[0.9375rem]">
                  <input type="radio" name="target" checked={target === NEW} onChange={() => setTarget(NEW)} />
                  <span>新建一处房屋（按这份户型）</span>
                </label>
                {target_ && payload.layout.buildingType && target_.buildingType !== payload.layout.buildingType && (
                  <p className="text-[0.8125rem] text-ink-mute">
                    注意：QiScan 标为「{payload.layout.buildingType}」，这处房屋是「{target_.buildingType}」。
                  </p>
                )}

                {target === NEW && (
                  <div className="space-y-3 rounded-xl border border-rice-line p-3">
                    <label className="block text-[0.8125rem]">
                      名称
                      <input className="field mt-1" value={hName} onChange={(e) => setHName(e.target.value)} />
                    </label>
                    <label className="block text-[0.8125rem]">
                      建筑类别
                      <select className="field mt-1" value={hType} onChange={(e) => setHType(e.target.value as BuildingType)}>
                        {[...RESIDENTIAL_TYPES, ...COMMERCIAL_TYPES].map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </label>
                    {requiresFloor(hType) && (
                      <label className="block text-[0.8125rem]">
                        所在楼层
                        <input className="field mt-1" inputMode="numeric" value={hFloor} onChange={(e) => setHFloor(e.target.value)} />
                      </label>
                    )}
                    <label className="block text-[0.8125rem]">
                      向首（度）
                      <input className="field mt-1" inputMode="decimal" value={hFacing} onChange={(e) => setHFacing(e.target.value)} placeholder="例：180" />
                      <span className="mt-1 block text-[0.75rem] text-ink-mute">
                        {facingOk
                          ? `${degreeToMountain(facingNum).name}向，坐${degreeToMountain(facingNum + 180).name}。`
                          : '请填 0–359 的度数。'}
                        {facingOf(payload) != null
                          ? ' 预填的是 QiScan 估的大门那一面朝外的方向，只准到大约；排盘前宜在门口用罗盘量一次再改。'
                          : ' QiScan 还没定大门或北方，请自己填。'}
                      </span>
                    </label>
                    <label className="block text-[0.8125rem]">
                      入住年（立春年）
                      <input className="field mt-1" inputMode="numeric" value={hYear} onChange={(e) => setHYear(Number(e.target.value))} />
                    </label>
                    <div className="text-[0.8125rem]">
                      <p>带过来的房间（{previewRooms.length}）：</p>
                      <p className="mt-1 leading-relaxed text-ink-soft">
                        {previewRooms.length === 0
                          ? 'QiScan 户型里还没有分区。'
                          : previewRooms
                              .map(
                                (r) =>
                                  `${r.label && r.label !== r.kind ? `${r.label}→${r.kind}` : r.kind}（${r.palaces.join('、')}宫${payload.floors.length > 1 && r.floorLevel != null ? `·${r.floorLevel}楼` : ''}）`,
                              )
                              .join('；')}
                      </p>
                      <p className="mt-1 text-[0.75rem] text-ink-mute">建好后可在房屋页「布局」改房间、补缺角与峦头。</p>
                    </div>
                  </div>
                )}

                <p className="text-[0.75rem] text-ink-mute">同一份 QiScan 户型再送来时，会整份替换上次的读数。</p>
                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  disabled={!target || busy || (target === NEW && !newOk)}
                  onClick={() => void save()}
                >
                  {target === NEW ? '建立房屋并存入' : '存入并查看'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
