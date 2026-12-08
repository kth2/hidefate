'use client';

/**
 * 接收 QiScan 实测 —— QiScan 手机应用把资料放在链接 # 之后送来，这里选一处房屋存起来。
 * 资料只在本机浏览器里解开与保存，不经任何服务器。
 */

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { db, type StoredProperty } from '../../lib/db';
import { OPEN_TAB_KEY, decodeQiScan, type QiScanPayload } from '../../lib/qiscan';
import { AppBar } from '../../components/mobile/ui';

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
    if (!payload || !properties?.length || target) return;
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
    setBusy(true);
    try {
      await db().qiscans.put({
        id: `${target}:${payload.layout.id}`,
        propertyId: target,
        layoutId: payload.layout.id,
        importedAt: new Date().toISOString(),
        payload,
      });
      localStorage.setItem(ACTIVE_KEY, target);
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

            {properties && properties.length === 0 && (
              <div className="card text-[0.875rem]">
                本站还没有房屋。先 <Link href="/new" className="underline">建立房屋</Link>（坐向、入住年），再回 QiScan 送一次。
              </div>
            )}

            {properties && properties.length > 0 && (
              <div className="card space-y-2">
                <p className="text-[0.875rem] font-semibold">存到哪一处房屋？</p>
                {properties.map((p) => (
                  <label key={p.id} className="flex items-center gap-2 py-1 text-[0.9375rem]">
                    <input type="radio" name="target" checked={target === p.id} onChange={() => setTarget(p.id)} />
                    <span>{p.name}</span>
                    <span className="text-[0.75rem] text-ink-mute">{p.buildingType}</span>
                  </label>
                ))}
                {target_ && payload.layout.buildingType && target_.buildingType !== payload.layout.buildingType && (
                  <p className="text-[0.8125rem] text-ink-mute">
                    注意：QiScan 标为「{payload.layout.buildingType}」，这处房屋是「{target_.buildingType}」。
                  </p>
                )}
                <p className="text-[0.75rem] text-ink-mute">同一份 QiScan 户型再送来时，会整份替换上次的读数。</p>
                <button type="button" className="btn btn-primary btn-block" disabled={!target || busy} onClick={() => void save()}>
                  存入并查看
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
