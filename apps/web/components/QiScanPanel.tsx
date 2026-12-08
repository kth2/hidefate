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
import { STAR_QUESTIONS, formatP, testStars, verdict, type GroupTest, type StatMode, type StatRow } from '../lib/qiscanStats';
import { Expandable, SegRow } from './mobile/ui';

const SHORT: Record<string, string> = {
  MAG: '磁场',
  MAG_WOBBLE: '磁场波动',
  HUM: '50Hz 电噪',
  SOUND: '背景声',
  WIFI: 'Wi-Fi',
  MOBILE: '手机信号',
};

/** 与读数对照的星层：本宅山向盘（固定），或实测当时的年、月、日、时紫白。 */
type Layer = '山向' | '年' | '月' | '日' | '时';
const LAYERS: { value: Layer; label: string }[] = [
  { value: '山向', label: '本宅山向' },
  { value: '年', label: '年星' },
  { value: '月', label: '月星' },
  { value: '日', label: '日星' },
  { value: '时', label: '时星' },
];

function starOf(r: TimedReading, layer: Layer, result: SynthesisResult): PalaceIndex | null {
  switch (layer) {
    case '山向':
      return r.palace >= 1 && r.palace <= 9 ? result.palaces[r.palace as PalaceIndex].stars.xiang : null;
    case '年':
      return r.yearStar;
    case '月':
      return r.monthStar;
    case '日':
      return r.dayStar;
    case '时':
      return r.hourStar;
  }
}

function signed(m: { unit: string }, v: number): string {
  const s = v > 0 ? '+' : v < 0 ? '−' : '±';
  const a = Math.abs(v);
  return `${s}${m.unit === 'µT' ? a.toFixed(1) : a < 10 ? a.toFixed(1) : Math.round(a)} ${m.unit}`;
}

function basis(t: GroupTest): string {
  return t.mode === '测点之间' ? `${t.nIn} 对 ${t.nOut} 个测点` : `${t.spots} 个测点 · ${t.nIn} 对 ${t.nOut} 次`;
}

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
  const [layer, setLayer] = useState<Layer>('时');
  const [token, setToken] = useState(0);
  const [question, setQuestion] = useState<string>(STAR_QUESTIONS[0]!.key);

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

  const byStar = useMemo(() => {
    const out = new Map<number, number[]>();
    for (const r of shown) {
      const st = starOf(r, layer, result);
      if (st == null) continue;
      out.set(st, [...(out.get(st) ?? []), r.values[m!.key]!]);
    }
    return out;
  }, [shown, m, layer, result]);

  /** 每宫在所选星层下出现过的星（时、日星随读数时间而变，故可能不止一颗）。 */
  const starsInPalace = useMemo(() => {
    const out = new Map<number, PalaceIndex[]>();
    if (layer === '山向') return out;
    for (const r of shown) {
      const st = starOf(r, layer, result);
      if (st == null) continue;
      const cur = out.get(r.palace) ?? [];
      if (!cur.includes(st)) out.set(r.palace, [...cur, st]);
    }
    return out;
  }, [shown, layer, result]);
  const layerLabel = LAYERS.find((x) => x.value === layer)!.label;

  /** 对照检验：所选时间、楼层之内，按所选星层分组。 */
  const statMode: StatMode = layer === '日' || layer === '时' ? '同点异时' : '测点之间';
  const q = STAR_QUESTIONS.find((x) => x.key === question) ?? STAR_QUESTIONS[0]!;
  const corr = useMemo(() => {
    if (!rec) return null;
    const inScope = timed.filter(
      (r) =>
        r.palace >= 1 &&
        r.palace <= 9 &&
        (floor === 0 || r.floor === floor) &&
        (time === 'all' || (time.startsWith('sc') && r.shichenHere === Number(time.slice(2)))),
    );
    const rowsFor = (key: string): StatRow[] =>
      inScope
        .filter((r) => r.values[key] != null)
        .map((r) => ({ spot: `${r.floor}:${r.spot}`, value: r.values[key]!, star: starOf(r, layer, result) }));
    const byMetric = rec.payload.metrics.map((mm) => ({ m: mm, t: testStars(rowsFor(mm.key), q.stars, statMode) }));
    const cur = m ? rowsFor(m.key) : [];
    const byStar = ([1, 2, 3, 4, 5, 6, 7, 8, 9] as PalaceIndex[])
      .map((s) => ({ s, t: testStars(cur, [s], statMode) }))
      .filter((x) => x.t.nIn > 0);
    return { byMetric, byStar };
  }, [rec, timed, floor, time, layer, result, q, statMode, m]);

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

      <SegRow label="对照星盘" options={LAYERS} value={layer} onChange={setLayer} />

      {/* 九宫：中位数 + 所选星层 */}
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
                {layer === '山向'
                  ? `${st.shan}·${st.yun}·${st.xiang}`
                  : (starsInPalace.get(pal) ?? []).map((x) => STAR_NAME[x]).join('、') || '—'}
              </p>
            </div>
          );
        })}
      </div>
      <p className="px-1 text-[0.75rem] leading-relaxed text-ink-mute">
        格中为该宫各次读数的中位数，颜色越深数值越高。下排小字：
        {layer === '山向'
          ? '本宅飞星 山·运·向（随坐向固定，不随时间变）。'
          : `各次实测当时飞到该宫的${layerLabel}；读数跨了不同${layer === '年' ? '年份' : layer === '月' ? '月份' : layer === '日' ? '日子' : '时辰'}时会列出多颗。`}
        {house != null && ` 全宅中位数 ${formatValue(m, house)}。`}
      </p>

      <Expandable
        title={layer === '山向' ? '按向星看' : `按${layerLabel}看`}
        badge={<span className="text-[0.75rem] text-ink-mute">{byStar.size} 星</span>}
      >
        <p className="mb-2 text-[0.8125rem] leading-relaxed text-ink-mute">
          {layer === '山向'
            ? '每次读数按其所在宫的向星归类（本宅盘，固定）。'
            : `每次读数按「实测当时，${layerLabel}飞到该宫的是哪颗星」归类（时辰依据同上）。`}
          同一颗星底下的读数来自不同测点，测点本身的差别也混在里面，只宜看大势。
        </p>
        <div className="space-y-1">
          {([1, 2, 3, 4, 5, 6, 7, 8, 9] as PalaceIndex[]).map((s) => {
            const v = byStar.get(s);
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

      {corr && (
        <Expandable title="对照检验" badge={<span className="text-[0.75rem] text-ink-mute">{q.label}</span>}>
          <div className="space-y-3">
            <p className="text-[0.8125rem] leading-relaxed text-ink-mute">
              问：{layerLabel}的「{q.label}」所在之处，读数是否和其余处不同？按上面选的时间与楼层，
              {statMode === '测点之间'
                ? '每个测点先取中位数、算一票，比两组测点的中位数之差。'
                : '只用两种情形都测到过的测点，比同一测点逢星与不逢星时的平均差（测点本身的高低已扣掉）。'}
              p 值是置换检验：把标签随机打乱两千次，差别不小于实测的比例。
            </p>
            <SegRow label="问哪几颗星" options={STAR_QUESTIONS.map((x) => ({ value: x.key, label: x.label }))} value={q.key} onChange={setQuestion} />
            <div className="overflow-x-auto">
              <table className="w-full text-[0.8125rem]">
                <thead>
                  <tr className="text-left text-[0.75rem] text-ink-mute">
                    <th className="py-1 pr-2 font-normal">读数</th>
                    <th className="py-1 pr-2 font-normal">差（逢星 − 其余）</th>
                    <th className="py-1 pr-2 font-normal">凭</th>
                    <th className="py-1 font-normal">巧合？</th>
                  </tr>
                </thead>
                <tbody>
                  {corr.byMetric.map(({ m: mm, t }) => (
                    <tr key={mm.key} className={`border-t border-rice-line ${mm.key === m.key ? 'font-semibold' : ''}`}>
                      <td className="py-1.5 pr-2">{SHORT[mm.key] ?? mm.label}</td>
                      <td className="py-1.5 pr-2">{t.effect != null ? signed(mm, t.effect) : '—'}</td>
                      <td className="py-1.5 pr-2 text-ink-soft">{basis(t)}</td>
                      <td className="py-1.5">
                        {verdict(t)}
                        {t.p != null && <span className="block text-[0.6875rem] font-normal text-ink-mute">{formatP(t.p)}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[0.8125rem] font-semibold">{SHORT[m.key] ?? m.label}：九星逐一与其余相比</p>
            <div className="space-y-1">
              {corr.byStar.map(({ s, t }) => (
                <div key={s} className="flex justify-between gap-2 text-[0.8125rem]">
                  <span>{STAR_NAME[s]}</span>
                  <span className="text-right">
                    {t.effect != null ? signed(m, t.effect) : '—'}{' '}
                    <span className="text-[0.75rem] text-ink-mute">
                      · {basis(t)} · {t.p != null ? formatP(t.p) : '样本太少'}
                    </span>
                  </span>
                </div>
              ))}
            </div>
            <p className="text-[0.75rem] leading-relaxed text-ink-mute">
              「不太像巧合」是 p &lt; 0.05，「很难用巧合解释」是 p &lt; 0.01。同时比很多组（六种读数、九颗星），
              碰巧有一两组 p &lt; 0.05 并不稀奇；要在另一天、另一处房屋重测仍然成立，才值得当真。
              差别也可能来自测点本身（近电箱、电器开着、靠窗），而不是星。
            </p>
          </div>
        </Expandable>
      )}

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
                  {r.yearStar ? ` · 年${STAR_NAME[r.yearStar]}` : ''}
                  {r.monthStar ? ` · 月${STAR_NAME[r.monthStar]}` : ''}
                  {r.dayStar ? ` · 日${STAR_NAME[r.dayStar]}` : ''}
                  {r.hourStar ? ` · 时${STAR_NAME[r.hourStar]}` : ''}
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
