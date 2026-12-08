'use client';

/**
 * 房屋页「实测」分页：QiScan 送来的读数按九宫、时辰、时星排开，与本宅飞星并列。
 *
 * 只做统计与并列，不下断语。读数受测点位置、电器开关、手机放法影响，
 * 九宫之间的差别未必是「气场」—— 页面照实写出这些限制。
 */

import { useEffect, useMemo, useState } from 'react';
import { GRID_LAYOUT, PALACE_DIRECTION, STAR_NAME, type PalaceIndex } from '@hidefate/core-fengshui';
import type { SynthesisResult } from '@hidefate/core-synthesis';
import { db, type StoredQiScan } from '../lib/db';
import { SHICHEN, formatValue, median, withTimeStars, type TimedReading } from '../lib/qiscan';
import { Expandable, SegRow } from './mobile/ui';

const SHORT: Record<string, string> = {
  MAG: '磁场',
  MAG_WOBBLE: '磁场波动',
  HUM: '50Hz 电噪',
  SOUND: '背景声',
  WIFI: 'Wi-Fi',
  MOBILE: '手机信号',
};

function fmtTime(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function QiScanPanel({ propertyId, result }: { propertyId: string; result: SynthesisResult }) {
  const [rows, setRows] = useState<StoredQiScan[] | null>(null);
  const [which, setWhich] = useState<string>('');
  const [metric, setMetric] = useState<string>('MAG');
  const [time, setTime] = useState<string>('all');
  const [floor, setFloor] = useState<number>(0);
  const [token, setToken] = useState(0);

  useEffect(() => {
    let alive = true;
    void db()
      .qiscans.where('propertyId')
      .equals(propertyId)
      .toArray()
      .then((r) => {
        if (!alive) return;
        r.sort((a, b) => b.importedAt.localeCompare(a.importedAt));
        setRows(r);
        setWhich((w) => (r.some((x) => x.id === w) ? w : (r[0]?.id ?? '')));
      });
    return () => {
      alive = false;
    };
  }, [propertyId, token]);

  const rec = rows?.find((r) => r.id === which) ?? null;
  const timed = useMemo(() => (rec ? withTimeStars(rec.payload) : []), [rec]);
  const m = rec?.payload.metrics.find((x) => x.key === metric) ?? rec?.payload.metrics[0] ?? null;

  const shichens = useMemo(() => [...new Set(timed.map((r) => r.shichenHere))].sort((a, b) => a - b), [timed]);
  const floors = rec?.payload.floors ?? [];

  const shown: TimedReading[] = useMemo(() => {
    if (!m) return [];
    return timed.filter(
      (r) =>
        r.values[m.key] != null &&
        (floor === 0 || r.floor === floor) &&
        (time === 'all' || (time.startsWith('sc') && r.shichenHere === Number(time.slice(2)))),
    );
  }, [timed, m, floor, time]);

  const byPalace = useMemo(() => {
    const out = new Map<number, number[]>();
    for (const r of shown) {
      if (r.palace < 1 || r.palace > 9) continue;
      out.set(r.palace, [...(out.get(r.palace) ?? []), r.values[m!.key]!]);
    }
    return out;
  }, [shown, m]);

  const byHourStar = useMemo(() => {
    const out = new Map<number, number[]>();
    for (const r of shown) {
      if (r.hourStar == null) continue;
      out.set(r.hourStar, [...(out.get(r.hourStar) ?? []), r.values[m!.key]!]);
    }
    return out;
  }, [shown, m]);

  if (rows == null) return <p className="card text-[0.875rem] text-ink-mute">载入中…</p>;

  if (rows.length === 0 || !rec || !m) {
    return (
      <div className="card space-y-2 text-[0.875rem] leading-relaxed">
        <p className="font-semibold">还没有 QiScan 实测</p>
        <p className="text-ink-soft">
          QiScan 是配套的手机应用：画好户型、定好北方与大门，在各处测磁场、电噪、信号。测完在它的热图页点「HideFate」，
          资料会随链接带到本站，选这处房屋存下，即在此按九宫、时辰与飞星并列。
        </p>
      </div>
    );
  }

  const meds = [...byPalace.values()].map((v) => median(v)!);
  const lo = Math.min(...meds);
  const hi = Math.max(...meds);
  const house = median(shown.map((r) => r.values[m.key]!));
  const p = rec.payload;

  async function remove() {
    if (!rec) return;
    if (!confirm(`删除「${rec.payload.layout.name}」的全部实测读数？QiScan 里的原始资料不受影响。`)) return;
    await db().qiscans.delete(rec.id);
    setToken((t) => t + 1);
  }

  return (
    <div className="space-y-4">
      {rows.length > 1 && (
        <SegRow
          label="QiScan 户型"
          options={rows.map((r) => ({ value: r.id, label: r.payload.layout.name }))}
          value={which}
          onChange={setWhich}
        />
      )}
      <p className="px-1 text-[0.75rem] text-ink-mute">
        {p.layout.name} · {p.readings.length} 次读数 · 收于 {rec.importedAt.slice(0, 10)} · 时辰依
        {p.time.trueSolar ? '真太阳时' : '钟表时间'}
      </p>

      <SegRow label="读数" options={p.metrics.map((x) => ({ value: x.key, label: SHORT[x.key] ?? x.label }))} value={m.key} onChange={setMetric} />
      <SegRow
        label="时间"
        options={[{ value: 'all', label: '全部' }, ...shichens.map((i) => ({ value: `sc${i}`, label: `${SHICHEN[i]}时` }))]}
        value={time}
        onChange={setTime}
      />
      {floors.length > 1 && (
        <SegRow
          label="楼层"
          options={[{ value: 0, label: '全部' }, ...floors.map((f) => ({ value: f.level, label: f.label.split(' ·')[0]! }))]}
          value={floor}
          onChange={setFloor}
        />
      )}

      {/* 九宫：中位数 + 本宅飞星（山·运·向） */}
      <div className="grid grid-cols-3 gap-1.5">
        {GRID_LAYOUT.map((pal) => {
          const v = byPalace.get(pal);
          const md = v ? median(v) : null;
          const t = md != null && hi > lo ? (md - lo) / (hi - lo) : md != null ? 0.5 : 0;
          const st = result.palaces[pal as PalaceIndex].stars;
          return (
            <div
              key={pal}
              className="rounded-xl border border-rice-line p-2 text-center"
              style={md != null ? { background: `rgba(178, 56, 40, ${0.06 + t * 0.32})` } : undefined}
            >
              <p className="text-[0.6875rem] text-ink-mute">{PALACE_DIRECTION[pal as PalaceIndex]}</p>
              <p className="mt-0.5 font-serif text-[1rem] font-semibold leading-tight">{md != null ? formatValue(m, md) : '—'}</p>
              <p className="text-[0.625rem] text-ink-mute">{v ? `${v.length} 次` : '未测'}</p>
              <p className="mt-0.5 text-[0.6875rem] text-ink-soft">
                {st.shan}·{st.yun}·{st.xiang}
              </p>
            </div>
          );
        })}
      </div>
      <p className="px-1 text-[0.75rem] leading-relaxed text-ink-mute">
        格中为该宫各次读数的中位数，颜色越深数值越高；下排小字为本宅飞星 山·运·向。
        {house != null && ` 全宅中位数 ${formatValue(m, house)}。`}
      </p>

      <Expandable title="按时星看" badge={<span className="text-[0.75rem] text-ink-mute">{byHourStar.size} 星</span>}>
        <p className="mb-2 text-[0.8125rem] leading-relaxed text-ink-mute">
          每次读数按「实测当时，时盘飞到该宫的是哪颗星」归类（时辰依据同上）。同一颗时星底下的读数来自不同测点，
          测点本身的差别也混在里面，只宜看大势。
        </p>
        <div className="space-y-1">
          {([1, 2, 3, 4, 5, 6, 7, 8, 9] as PalaceIndex[]).map((s) => {
            const v = byHourStar.get(s);
            if (!v) return null;
            return (
              <div key={s} className="flex justify-between text-[0.875rem]">
                <span>{STAR_NAME[s]}</span>
                <span>
                  {formatValue(m, median(v)!)} <span className="text-[0.75rem] text-ink-mute">· {v.length} 次</span>
                </span>
              </div>
            );
          })}
        </div>
      </Expandable>

      <Expandable title="逐次读数" badge={<span className="text-[0.75rem] text-ink-mute">{shown.length}</span>}>
        <div className="space-y-2">
          {[...shown]
            .sort((a, b) => b.at - a.at)
            .map((r, i) => (
              <div key={i} className="border-b border-rice-line pb-1.5 text-[0.8125rem] last:border-0">
                <div className="flex justify-between">
                  <span>
                    {fmtTime(r.at)} · {SHICHEN[r.shichenHere]}时 · {r.spot}
                  </span>
                  <span className="font-semibold">{formatValue(m, r.values[m.key]!)}</span>
                </div>
                <p className="text-[0.75rem] text-ink-mute">
                  {r.palace >= 1 && r.palace <= 9 ? PALACE_DIRECTION[r.palace as PalaceIndex] : '未归宫'}
                  {r.zone ? ` · ${r.zone}` : ''}
                  {floors.length > 1 ? ` · ${floors.find((f) => f.level === r.floor)?.label.split(' ·')[0] ?? r.floor}` : ''}
                  {r.hourStar ? ` · 时星${STAR_NAME[r.hourStar]}` : ''}
                  {r.dayStar ? ` · 日星${STAR_NAME[r.dayStar]}` : ''}
                  {r.on.length ? ` · 开着：${r.on.join('、')}` : ''}
                </p>
              </div>
            ))}
        </div>
      </Expandable>

      <p className="px-1 text-[0.75rem] leading-relaxed text-ink-mute">
        宫位由 QiScan 按其户型、北方与大门算出；若与本站坐向不一致，请先在 QiScan 校正北方。
        读数是手机传感器的相对值，适合同一部手机、同样放法前后比较，不是仪器级测量。
      </p>
      <button type="button" className="btn btn-sm text-cinnabar" onClick={() => void remove()}>
        删除这份实测
      </button>
    </div>
  );
}
