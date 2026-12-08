'use client';

/** 房屋 —— 大九宫格 + 底部弹层看单宫详情 + 预测与化解。 */

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  PALACE_DIRECTION,
  ROOM_META,
  STAR_META,
  STAR_NAME,
  YOU_NIAN_META,
  chartOptionsFor,
  floorLevelsOf,
  voidLineCharts,
  type PalaceIndex,
  type VoidLineChoice,
} from '@hidefate/core-fengshui';
import {
  RISK_COLOR,
  WINDFALL_NOTE,
  checkLayout,
  findOpportunities,
  judgeRoomPlacement,
  layoutSummary,
  opportunitySummary,
  predictionsForMember,
  probabilityFor,
} from '@hidefate/core-synthesis';
import { roomExposure } from '@hidefate/core-fengshui';
import {
  dailyStar,
  monthlyStar,
  solarMonthIndexOf,
  xingShiCures,
  STAR_NAME as SN,
} from '@hidefate/core-fengshui';
import { computeComposite } from '@hidefate/core-synthesis';
import { BigNineGrid, type LayerToggles } from '../../components/mobile/BigNineGrid';
import { VoidLineCompare } from '../../components/mobile/VoidLineCompare';
import { db } from '../../lib/db';
import { AppBar, Empty, Expandable, SegRow, Sheet, Skeleton } from '../../components/mobile/ui';
import { useProperty } from '../../lib/PropertyContext';
import { OPEN_TAB_KEY } from '../../lib/qiscan';
import { QiScanPanel } from '../../components/QiScanPanel';

type View = '九宫' | '峦头' | '吉方' | '布局' | '预测' | '化解' | '实测';

const OPP_TONE: Record<string, string> = {
  正财位: 'border-jade/40 bg-jade/10 text-jade',
  偏财位: 'border-gold/40 bg-gold/10 text-gold',
  文昌位: 'border-cinnabar/40 bg-cinnabar/10 text-cinnabar',
  桃花位: 'border-cinnabar/30 bg-cinnabar/[0.07] text-cinnabar',
  贵人位: 'border-gold/40 bg-gold/10 text-gold',
  添丁位: 'border-jade/40 bg-jade/10 text-jade',
  健康位: 'border-jade/40 bg-jade/10 text-jade',
  当旺气口: 'border-jade/50 bg-jade/[0.12] text-jade',
};

const SEV_TONE: Record<string, string> = {
  严重: 'border-risk-crit/40 bg-risk-crit/10 text-risk-crit',
  中等: 'border-risk-warn/40 bg-risk-warn/10 text-risk-warn',
  轻微: 'border-rice-line text-ink-mute',
};

const CONF_TONE: Record<string, string> = {
  高: 'border-jade/40 bg-jade/10 text-jade',
  中: 'border-gold/40 bg-gold/10 text-gold',
  低: 'border-ink-mute/30 bg-ink-mute/10 text-ink-mute',
};

const SCHOOL_TONE: Record<string, string> = {
  玄空飞星: 'border-cinnabar/40 bg-cinnabar/10 text-cinnabar',
  八宅: 'border-jade/40 bg-jade/10 text-jade',
  山向奇门: 'border-gold/40 bg-gold/10 text-gold',
  八字命理: 'border-ink-soft/30 bg-ink-soft/10 text-ink-soft',
  形峦缺角: 'border-risk-high/40 bg-risk-high/10 text-risk-high',
};

export default function HousePage() {
  const { property, result, members, loading, enableQiMen, setEnableQiMen, qiMenLoading, qiMenError, retryQiMen, year, school, reload } =
    useProperty();
  // 空亡线：下卦、替卦两盘并排（X-5）。择定存进房屋资料，全 App 的分析随之改用该盘。
  const voidCmp = useMemo(() => {
    if (!property || !result?.flyingStar.voidLine) return null;
    try {
      const { chartYear: _cy, ...opts } = chartOptionsFor(property, school);
      return voidLineCharts(opts);
    } catch {
      return null;
    }
  }, [property, result, school]);
  const [voidBusy, setVoidBusy] = useState(false);
  async function chooseVoidLine(c: VoidLineChoice | undefined) {
    if (!property) return;
    setVoidBusy(true);
    try {
      await db().properties.update(property.id, { voidLineChart: c, updatedAt: new Date().toISOString() });
      reload();
    } finally {
      setVoidBusy(false);
    }
  }
  const [view, setView] = useState<View>('九宫');
  // 刚从 QiScan 收下实测时，直接打开「实测」
  useEffect(() => {
    if (sessionStorage.getItem(OPEN_TAB_KEY) === '实测') {
      sessionStorage.removeItem(OPEN_TAB_KEY);
      setView('实测');
    }
  }, []);
  const [selected, setSelected] = useState<PalaceIndex | null>(null);
  const [layers, setLayers] = useState<LayerToggles>({ feixing: true, bazhai: true, qimen: false });
  const [activeFloor, setActiveFloor] = useState(1);
  /** 预测按人看：'all' 为全部；否则只列此人的，并按其个人概率排序。 */
  const [who, setWho] = useState<string>('all');

  const floors = property ? floorLevelsOf(property) : [];
  const shownPredictions = useMemo(
    () => (!result ? [] : who === 'all' ? result.predictions : predictionsForMember(result.predictions, who)),
    [result, who],
  );
  /** 还没指定使用者的专属房间（卧房、书房…）—— 它们的吉凶落不到人身上。 */
  const unassignedRooms = useMemo(
    () =>
      (property?.rooms ?? [])
        .filter((r) => roomExposure(r.kind) === '专属' && !(r.occupants?.length))
        .map((r) => r.label ?? r.kind),
    [property],
  );
  const layoutIssues = useMemo(() => (result ? checkLayout(result) : []), [result]);
  const opportunities = useMemo(
    () => (result ? findOpportunities(result, members) : []),
    [result, members],
  );

  /** 峦头 × 理气 综合分。峦头未填时权重自动降至 15%。 */
  const composite = useMemo(
    () => (result ? computeComposite(result, property?.xingShi ?? []) : null),
    [result, property?.xingShi],
  );
  const shaCures = useMemo(() => (composite ? xingShiCures(composite.landform) : []), [composite]);

  /**
   * 年 / 月 / 日 三层紫白。
   *
   * 力量分级是关键：年为主，月为应，日时为触机。
   * 日星逐日变动，若与年星等量呈现，用户会被颜色牵着走，反而抓不住重点。
   */
  const timeLayers = useMemo(() => {
    const now = new Date();
    try {
      const mIdx = solarMonthIndexOf(now);
      const d = dailyStar(now);
      return {
        month: { star: monthlyStar(year, mIdx), index: mIdx },
        day: { star: d.star, label: d.label },
      };
    } catch {
      return null;
    }
  }, [year]);

  /**
   * 多层住宅时，九宫上只显示当前楼层的房间。
   * 飞星盘与八宅盘全楼共用（由坐向决定），变的只是房间归属。
   */
  const viewResult = useMemo(() => {
    if (!result || floors.length <= 1) return result;
    const palaces = { ...result.palaces };
    for (const key of Object.keys(palaces).map(Number) as PalaceIndex[]) {
      palaces[key] = {
        ...palaces[key],
        rooms: palaces[key].rooms.filter((r) => (r.floorLevel ?? 1) === activeFloor),
      };
    }
    return { ...result, palaces };
  }, [result, floors.length, activeFloor]);

  if (loading) {
    return (
      <>
        <AppBar title="房屋" />
        <div className="px-4 py-4">
          <Skeleton lines={5} />
        </div>
      </>
    );
  }

  if (!property || !result) {
    return (
      <>
        <AppBar title="房屋" />
        <div className="px-4 py-4">
          <Empty
            title="还没有房屋"
            desc="先建立一处房屋，才有九宫盘可看。"
            action={
              <Link href="/new" className="btn btn-primary btn-block">
                建立房屋
              </Link>
            }
          />
        </div>
      </>
    );
  }

  const a = selected != null ? result.palaces[selected] : null;

  return (
    <>
      <AppBar
        title={property.name}
        subtitle={`${year} 年 · ${result.flyingStar.pattern} · ${result.overallRisk}`}
        right={
          <Link href="/report" className="btn btn-sm">
            报告
          </Link>
        }
      />

      <div className="space-y-4 px-4 py-4">
        <Link href="/floorplan" className="card flex items-center gap-3 py-3 active:bg-rice-deep/40">
          <div className="min-w-0 flex-1">
            <p className="text-[0.9375rem] font-semibold">户型图叠盘</p>
            <p className="mt-0.5 text-[0.75rem] text-ink-mute">二十四山与飞星叠在户型图上，在图上点房间自动归宫</p>
          </div>
          <span className="text-ink-mute">→</span>
        </Link>
        <div className="seg-row">
          {(['九宫', '峦头', '吉方', '布局', '预测', '化解', '实测'] as View[]).map((v) => (
            <button key={v} type="button" className={`seg ${view === v ? 'seg-on' : ''}`} onClick={() => setView(v)}>
              {v}
              {v === '峦头' && composite?.veto.triggered && <span className="ml-1 text-[0.6875rem]">⚠</span>}
              {v === '吉方' && opportunities.length > 0 && (
                <span className="ml-1 text-[0.6875rem] opacity-75">{opportunities.length}</span>
              )}
              {v === '布局' && layoutIssues.length > 0 && (
                <span className="ml-1 text-[0.6875rem] opacity-75">{layoutIssues.length}</span>
              )}
              {v === '预测' && result.predictions.length > 0 && (
                <span className="ml-1 text-[0.6875rem] opacity-75">{result.predictions.length}</span>
              )}
              {v === '化解' && result.prioritisedCures.length > 0 && (
                <span className="ml-1 text-[0.6875rem] opacity-75">{result.prioritisedCures.length}</span>
              )}
            </button>
          ))}
        </div>

        {/* 楼层切换：多层住宅时，九宫上显示的房间按层过滤 */}
        {floors.length > 1 && view === '九宫' && (
          <div className="seg-row">
            {floors.map((f) => (
              <button
                key={f.level}
                type="button"
                className={`seg ${activeFloor === f.level ? 'seg-on' : ''}`}
                onClick={() => setActiveFloor(f.level)}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}

        {view === '九宫' && (
          <>
            {voidCmp && (
              <VoidLineCompare
                cmp={voidCmp}
                onChoose={(c) => void chooseVoidLine(c)}
                onClear={() => void chooseVoidLine(undefined)}
                busy={voidBusy}
              />
            )}

            {/* 图层开关 */}
            <div className="seg-row">
              {(
                [
                  ['feixing', '飞星'],
                  ['bazhai', '八宅'],
                  ['qimen', '奇门'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`seg ${layers[key] ? 'seg-on' : ''}`}
                  onClick={() => {
                    if (key === 'qimen' && !enableQiMen) {
                      setEnableQiMen(true);
                      setLayers((l) => ({ ...l, qimen: true }));
                      return;
                    }
                    setLayers((l) => ({ ...l, [key]: !l[key] }));
                  }}
                >
                  {label}
                  {key === 'qimen' && !enableQiMen && <span className="ml-1 text-[0.6875rem] opacity-70">未开</span>}
                </button>
              ))}
            </div>

            {enableQiMen && qiMenLoading && (
              <p className="rounded-xl border border-gold/40 bg-gold/5 p-3 text-[0.8125rem] text-gold">
                正在载入山向奇门引擎（约 416 KB，仅首次需要，之后离线可用）…
              </p>
            )}
            {enableQiMen && qiMenError && (
              <div className="rounded-xl border border-cinnabar/40 bg-cinnabar/5 p-3 text-[0.8125rem] text-cinnabar">
                <p>山向奇门层载入失败：{qiMenError}</p>
                <button type="button" className="btn btn-sm mt-2" onClick={retryQiMen}>
                  重试
                </button>
              </div>
            )}

            <BigNineGrid result={viewResult ?? result} layers={layers} onSelect={setSelected} />

            {/* 年 / 月 / 日 三层紫白 —— 力量分级必须写清楚 */}
            {timeLayers && (
              <Expandable title="流年 · 流月 · 流日 紫白">
                <div className="space-y-2 text-[0.875rem] leading-relaxed">
                  <p>
                    <b className="text-cinnabar">流年</b>：{SN[result.palaces[5].stars.annual]}入中 ——
                    <span className="text-ink-mute">主一年之气，断吉凶以此为主。</span>
                  </p>
                  <p>
                    <b className="text-gold">流月</b>：{SN[timeLayers.month.star]}入中（第 {timeLayers.month.index} 个节气月）——
                    <span className="text-ink-mute">主一月之应期，用以定「何时发」。</span>
                  </p>
                  <p>
                    <b className="text-ink-soft">流日</b>：{SN[timeLayers.day.star]}入中 ——
                    <span className="text-ink-mute">仅为触机，宜用于择日，不宜据以论断吉凶。</span>
                  </p>
                  <p className="mt-1 text-[0.75rem] text-ink-mute">{timeLayers.day.label}</p>
                </div>
                <p className="mt-3 rounded-lg border border-rice-line bg-rice-deep/40 p-2.5 text-[0.8125rem] leading-relaxed text-ink-soft">
                  <b>年为主，月为应，日时为触机。</b>
                  日星逐日轮转，力量最微 —— 若把它与年星等量齐观，只会被日日变换的颜色牵着走，
                  反而抓不住真正要紧的事。故本 App 的风险评分只计年与月，日星单列，供择日与应期参考。
                </p>
              </Expandable>
            )}

            <Expandable title="本屋总述">
              <p className="text-[0.9375rem] leading-relaxed">{result.summary}</p>
              <p className="mt-3 text-[0.8125rem] font-medium text-ink-soft">置信度：{result.confidence.level}</p>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-[0.8125rem] leading-relaxed text-ink-mute">
                {result.confidence.reasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </Expandable>

            <Expandable title="排盘是怎么来的">
              <ol className="list-decimal space-y-1.5 pl-4 text-[0.8125rem] leading-relaxed text-ink-soft">
                {result.flyingStar.derivation.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
                {result.baZhai.derivation.map((d, i) => (
                  <li key={`b${i}`}>{d}</li>
                ))}
              </ol>
            </Expandable>
          </>
        )}

        {view === '峦头' && composite && (
          <div className="space-y-3">
            {/* 否决警示置顶 —— 形煞当前，不该先谈催财 */}
            {composite.veto.triggered && (
              <div className="rounded-2xl border-2 border-risk-crit bg-risk-crit/[0.07] p-4">
                <p className="font-serif text-[1.0625rem] font-bold text-risk-crit">
                  ⚠ 理气虽好，峦头有缺
                </p>
                <p className="mt-2 text-[0.9375rem] leading-relaxed">{composite.veto.reason}</p>
              </div>
            )}

            {/* 综合分与拆解 */}
            <section className="card">
              <h2 className="card-title">综合评分拆解</h2>
              <p className="mb-1 text-center font-serif text-3xl font-bold tabular-nums text-cinnabar">
                {composite.score >= 0 ? '+' : ''}
                {composite.score.toFixed(2)}
              </p>
              <p className="mb-3 text-center text-[0.8125rem] text-ink-mute">
                {composite.scenario}场景 · 置信度 {composite.confidence}
              </p>

              <div className="space-y-2.5">
                {composite.breakdown.map((b) => (
                  <div key={b.label}>
                    <div className="flex items-baseline justify-between text-[0.875rem]">
                      <span className="font-medium">{b.label}</span>
                      <span className="tabular-nums text-ink-mute">
                        {b.value >= 0 ? '+' : ''}
                        {b.value.toFixed(2)} × {b.weight.toFixed(2)} ={' '}
                        <b className={b.contribution >= 0 ? 'text-jade' : 'text-cinnabar'}>
                          {b.contribution >= 0 ? '+' : ''}
                          {b.contribution.toFixed(3)}
                        </b>
                      </span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-rice-deep">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, Math.abs(b.contribution) * 200)}%`,
                          background: b.contribution >= 0 ? '#2f6b52' : '#a8352a',
                        }}
                      />
                    </div>
                    <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-mute">{b.note}</p>
                  </div>
                ))}
              </div>

              <p className="mt-3 rounded-lg border border-rice-line bg-rice-deep/40 p-2.5 text-[0.8125rem] leading-relaxed text-ink-soft">
                <b>「峦头为体，理气为用；峦头差，理气无用。」</b>
                故设否决机制：理气再好，若形煞当前，综合评价强制压低 ——
                先化形煞，再论布局。
              </p>
            </section>

            {/* 置信度理由 */}
            <Expandable title={`置信度 ${composite.confidence} —— 为什么`}>
              <ul className="list-disc space-y-1 pl-4 text-[0.8125rem] leading-relaxed text-ink-soft">
                {composite.confidenceReasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </Expandable>

            {/* 未填提示 */}
            {!composite.landform.assessed && (
              <Empty
                title="尚未填写外部环境"
                desc="门前有没有路冲、背后有没有靠、前方开不开阔 —— 这些比盘上的星更先决定吉凶。补填后峦头权重会从 15% 升到场景权重。"
                action={
                  <Link href="/edit" className="btn btn-primary btn-block">
                    去填外部环境
                  </Link>
                }
              />
            )}

            {/* 峦头逐项 */}
            {composite.landform.assessed && (
              <section>
                <h2 className="section-title">峦头逐项</h2>
                <div className="space-y-2">
                  {composite.landform.contributions.map((c, i) => (
                    <Expandable
                      key={`${c.feature}-${i}`}
                      title={
                        <span className="flex items-center gap-2 text-[0.9375rem]">
                          <span className="min-w-0 flex-1 truncate">
                            {c.direction ? `${c.direction} · ` : ''}
                            {c.feature}
                          </span>
                        </span>
                      }
                      badge={
                        <span
                          className={`tag shrink-0 tabular-nums ${
                            c.contribution >= 0
                              ? 'border-jade/40 bg-jade/10 text-jade'
                              : 'border-cinnabar/40 bg-cinnabar/10 text-cinnabar'
                          }`}
                        >
                          {c.contribution >= 0 ? '+' : ''}
                          {c.contribution.toFixed(2)}
                        </span>
                      }
                      defaultOpen={c.contribution <= -0.3}
                    >
                      <p className="text-[0.875rem] leading-relaxed">
                        <b>应象</b>：{c.meta.affects}
                      </p>
                      <p className="mt-2 border-l-2 border-rice-line pl-2.5 text-[0.8125rem] leading-relaxed text-ink-mute">
                        {c.meta.classical}
                      </p>
                      <h4 className="mt-3 text-[0.875rem] font-semibold">
                        {c.contribution >= 0 ? '怎么借力' : '化解'}
                      </h4>
                      <ul className="mt-1 list-disc space-y-1 pl-4 text-[0.875rem] leading-relaxed">
                        {c.meta.cures.map((x, k) => (
                          <li key={k}>{x}</li>
                        ))}
                      </ul>
                    </Expandable>
                  ))}
                </div>
              </section>
            )}

            {shaCures.length > 0 && (
              <p className="card card-sub">
                化解形煞以「<b>移形易位</b>」为先，摆件次之 —— 能改格局的，强于任何风水物件。
                共 {shaCures.length} 项形煞待处理，其中{' '}
                {shaCures.filter((c) => c.severity === '严重').length} 项属严重。
              </p>
            )}
          </div>
        )}

        {view === '吉方' && (
          <div className="space-y-3">
            <p className="card card-sub">{opportunitySummary(opportunities)}</p>

            {opportunities.length === 0 ? (
              <Empty
                title="本宅当元未见明显旺位"
                desc="元运流转，待流年吉星到方时另有可用之机。眼下以守成与化解为主。"
              />
            ) : (
              opportunities.map((o, i) => (
                <Expandable
                  key={`${o.kind}-${o.palace}-${i}`}
                  title={<span className="text-[0.9375rem] leading-snug">{o.headline}</span>}
                  badge={<span className={`tag shrink-0 ${OPP_TONE[o.kind] ?? 'border-rice-line'}`}>{o.kind}</span>}
                  defaultOpen={i < 2}
                >
                  <p className="text-[0.9375rem] leading-relaxed">{o.finding.statement}</p>
                  <p className="mt-2 border-l-2 border-rice-line pl-2.5 text-[0.8125rem] leading-relaxed text-ink-mute">
                    依据：{o.finding.principle}
                  </p>

                  <h4 className="mt-3 text-[0.875rem] font-semibold text-jade">怎么用起来</h4>
                  <ul className="mt-1 list-disc space-y-1 pl-4 text-[0.875rem] leading-relaxed">
                    {o.howToUse.map((h, k) => (
                      <li key={k}>{h}</li>
                    ))}
                  </ul>

                  <h4 className="mt-3 text-[0.875rem] font-semibold text-cinnabar">忌</h4>
                  <ul className="mt-1 list-disc space-y-1 pl-4 text-[0.875rem] leading-relaxed text-ink-soft">
                    {o.avoid.map((h, k) => (
                      <li key={k}>{h}</li>
                    ))}
                  </ul>

                  {o.bestFor.length > 0 && (
                    <p className="mt-3 rounded-lg border border-jade/30 bg-jade/[0.05] p-2.5 text-[0.8125rem] leading-relaxed text-jade">
                      此方对 {o.bestFor.map((id) => members.find((m) => m.id === id)?.name ?? id).join('、')} 尤其有利
                      （其命卦四吉方之一）。
                    </p>
                  )}

                  <button
                    type="button"
                    className="btn btn-sm mt-3"
                    onClick={() => {
                      setSelected(o.palace);
                      setView('九宫');
                    }}
                  >
                    看 {o.direction} 的完整盘面
                  </button>
                </Expandable>
              ))
            )}

            <Expandable title="关于「偏财位」与中彩票">
              <pre className="whitespace-pre-wrap font-sans text-[0.875rem] leading-relaxed text-ink-soft">
                {WINDFALL_NOTE}
              </pre>
            </Expandable>
          </div>
        )}

        {view === '布局' && (
          <div className="space-y-3">
            <p className="card card-sub">{layoutSummary(layoutIssues)}</p>

            {layoutIssues.length === 0 ? (
              <Empty
                title="未见明显布局硬伤"
                desc="没有穿堂煞、污秽压吉、中宫受污或灶压煞方。若房间尚未标全，建议先到「我的 → 房间管理」补齐再看。"
                action={
                  <Link href="/rooms" className="btn btn-block">
                    去补标房间
                  </Link>
                }
              />
            ) : (
              layoutIssues.map((issue) => (
                <Expandable
                  key={issue.id}
                  title={<span className="text-[0.9375rem] leading-snug">{issue.title}</span>}
                  badge={<span className={`tag shrink-0 ${SEV_TONE[issue.severity]}`}>{issue.severity}</span>}
                  defaultOpen={issue.severity === '严重'}
                >
                  <p className="text-[0.9375rem] leading-relaxed">{issue.finding.statement}</p>
                  <p className="mt-2 border-l-2 border-rice-line pl-2.5 text-[0.8125rem] leading-relaxed text-ink-mute">
                    依据：{issue.finding.principle}
                  </p>
                  <div className="mt-3 space-y-2">
                    {issue.cures.map((c, i) => (
                      <div key={i} className="rounded-xl border border-rice-line bg-rice-deep/30 p-3">
                        <p className="text-[0.9375rem] leading-relaxed">{c.action}</p>
                        <p className="mt-1 text-[0.8125rem] leading-relaxed text-ink-mute">理据：{c.rationale}</p>
                        {c.avoid.length > 0 && (
                          <p className="mt-1 text-[0.8125rem] leading-relaxed text-cinnabar">切忌：{c.avoid.join('、')}</p>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {issue.palaces.map((p) => (
                      <button
                        key={p}
                        type="button"
                        className="tag border-cinnabar/40 bg-cinnabar/10 text-cinnabar"
                        onClick={() => {
                          setSelected(p);
                          setView('九宫');
                        }}
                      >
                        看 {PALACE_DIRECTION[p]}
                      </button>
                    ))}
                  </div>
                </Expandable>
              ))
            )}
          </div>
        )}

        {view === '预测' && (
          <div className="space-y-2">
            {members.length > 0 && (
              <SegRow
                label="按人看"
                value={who}
                onChange={setWho}
                options={[{ value: 'all', label: '全部' }, ...members.map((m) => ({ value: m.id, label: m.name }))]}
              />
            )}
            {unassignedRooms.length > 0 && (
              <Link
                href="/members"
                className="block rounded-xl border border-risk-warn/40 bg-risk-warn/[0.06] p-3 text-[0.8125rem] leading-relaxed text-ink-soft"
              >
                <b className="text-risk-warn">{unassignedRooms.join('、')}</b> 还没指定谁住 ——
                这些房间的吉凶落不到具体的人身上。<span className="text-cinnabar">到成员页指定 ›</span>
              </Link>
            )}
            {shownPredictions.length === 0 ? (
              <Empty
                title={who === 'all' ? '本年未触发显著风险' : '本年此人未触发显著风险'}
                desc={
                  who === 'all'
                    ? '若尚未标注房间与成员，建议先补齐 —— 房间权重与个人命理是概率的主要来源。'
                    : '此人常用的房间与全家共用处，今年都没有达到出报门槛。若还没指定此人住哪间，先去成员页指定。'
                }
              />
            ) : (
              shownPredictions.map((p) => {
                const pct = who === 'all' ? p.probability : (probabilityFor(p, who) ?? p.probability);
                const rel = who === 'all' ? p.relative : (p.perMember.find((m) => m.memberId === who)?.relative ?? p.relative);
                const mine = p.cures.filter((c) => c.memberId && (who === 'all' || c.memberId === who));
                const general = p.cures.filter((c) => !c.memberId);
                return (
                <Expandable
                  key={p.id}
                  title={
                    <span className="flex items-center gap-2">
                      <span
                        className={`shrink-0 rounded-md px-1.5 py-0.5 text-[0.75rem] font-bold ${
                          rel === '明显偏高' ? 'bg-cinnabar text-white' : rel === '偏高' ? 'bg-cinnabar/20 text-cinnabar' : rel.includes('偏低') ? 'bg-jade/15 text-jade' : 'bg-rice-deep text-ink-mute'
                        }`}
                      >
                        {rel === '与平常相当' ? '如常' : rel}
                      </span>
                      <span className="text-[0.75rem] text-ink-mute">{Math.round(pct * 100)}</span>
                      <span className="min-w-0 flex-1 truncate text-[0.875rem]">
                        {p.direction}
                        {p.room && ` · ${p.room}`}
                        {who === 'all' && (
                          <span className="ml-1 text-[0.75rem] text-ink-mute">
                            {p.perMember.length === 0
                              ? '· 未落到人'
                              : `· ${p.perMember.filter((m) => p.memberIds.includes(m.memberId)).map((m) => m.name).join('、')}`}
                          </span>
                        )}
                      </span>
                    </span>
                  }
                  badge={<span className="tag shrink-0 border-cinnabar/40 bg-cinnabar/10 text-cinnabar">{p.domainLabel}</span>}
                >
                  <p className="text-[0.9375rem] leading-relaxed">{p.headline}。</p>
                  <p className="mt-2 text-[0.8125rem] text-ink-mute">置信度 {p.confidence}</p>

                  {p.perMember.length > 0 && (
                    <ul className="mt-3 space-y-1.5">
                      {p.perMember.map((m) => (
                        <li key={m.memberId} className="flex items-baseline gap-2 text-[0.8125rem]">
                          <b className="w-[4.5rem] shrink-0 text-[0.8125rem]">{m.relative === '与平常相当' ? '如常' : m.relative}</b>
                          <span className="min-w-0 flex-1 leading-relaxed">
                            <b>{m.name}</b>
                            <span className="text-ink-mute">（指数 {Math.round(m.probability * 100)}，平常约 {Math.round(m.neutral * 100)}）</span>
                            {m.domainLabel !== p.domain && <span className="text-cinnabar">（{m.domainLabel}）</span>}
                            <span className="text-ink-mute"> · {m.via}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}

                  {(mine.length > 0 || general.length > 0) && (
                    <div className="mt-3 rounded-xl border border-jade/30 bg-jade/[0.05] p-3">
                      <p className="text-[0.75rem] font-medium text-jade">怎么做</p>
                      <ul className="mt-1 space-y-1.5 text-[0.875rem] leading-relaxed">
                        {[...mine, ...general].slice(0, 3).map((c, i) => (
                          <li key={i}>
                            {c.urgency !== '可从容安排' && <span className="mr-1 text-cinnabar">〔{c.urgency}〕</span>}
                            {c.action}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <details className="mt-3">
                    <summary className="min-h-[2.5rem] cursor-pointer text-[0.8125rem] text-cinnabar">
                      这个指数怎么算的？
                    </summary>
                    <ul className="mt-2 space-y-1.5 border-l-2 border-rice-line pl-3 text-[0.75rem] leading-relaxed text-ink-mute">
                      {p.breakdown.map((b, i) => (
                        <li key={i}>
                          <b className="text-ink-soft">{b.factor}</b>
                          <span className={b.contribution >= 0 ? 'text-risk-high' : 'text-jade'}>
                            （{b.contribution >= 0 ? '+' : ''}
                            {b.contribution.toFixed(2)}）
                          </span>
                          ：{b.note}
                        </li>
                      ))}
                    </ul>
                  </details>

                  <button type="button" className="btn btn-sm mt-3" onClick={() => setSelected(p.palace)}>
                    看 {PALACE_DIRECTION[p.palace]} 的完整依据
                  </button>
                </Expandable>
                );
              })
            )}
          </div>
        )}

        {view === '实测' && <QiScanPanel propertyId={property.id} result={result} />}

        {view === '化解' && (
          <div className="space-y-2">
            {result.prioritisedCures.map((c) => (
              <Expandable
                key={`${c.palace}-${c.priority}`}
                title={
                  <span className="flex items-center gap-2">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink text-[0.75rem] text-white">
                      {c.priority}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      {c.direction}
                      {c.room && ` · ${c.room}`}
                    </span>
                    {c.intent !== '化凶' && (
                      <span className="tag shrink-0 border-jade/40 bg-jade/10 text-jade">{c.intent}</span>
                    )}
                  </span>
                }
                badge={
                  <span
                    className={`tag shrink-0 ${
                      c.urgency === '立即'
                        ? 'border-risk-crit/40 bg-risk-crit/10 text-risk-crit'
                        : c.urgency === '本年内'
                          ? 'border-risk-warn/40 bg-risk-warn/10 text-risk-warn'
                          : 'border-rice-line text-ink-mute'
                    }`}
                  >
                    {c.urgency}
                  </span>
                }
              >
                <p className="text-[0.9375rem] leading-relaxed">{c.action}</p>
                <p className="mt-2 text-[0.8125rem] leading-relaxed text-ink-mute">理据：{c.rationale}</p>
                {c.avoid.length > 0 && (
                  <p className="mt-1 text-[0.8125rem] leading-relaxed text-cinnabar">切忌：{c.avoid.join('、')}</p>
                )}
              </Expandable>
            ))}
          </div>
        )}
      </div>

      {/* 单宫详情弹层 */}
      <Sheet
        open={a != null}
        onClose={() => setSelected(null)}
        title={
          a && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-serif text-[1.125rem] font-semibold">{a.direction}</span>
              <span
                className="tag text-white"
                style={{ background: RISK_COLOR[a.riskLevel], borderColor: RISK_COLOR[a.riskLevel] }}
              >
                {a.riskLevel}
              </span>
              {a.rooms.map((r) => (
                <span key={r.id} className="tag border-rice-line bg-rice-deep text-ink-soft">
                  {r.label ?? r.kind}
                </span>
              ))}
            </div>
          )
        }
      >
        {a && (
          <div className="space-y-4">
            {/* 三派速览 */}
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl border border-rice-line bg-white p-2.5">
                <p className="text-[0.6875rem] text-ink-mute">飞星</p>
                {/* 三个数字必须分得开：山/运/向 连写成「363」会被读成一个数 */}
                <p className="mt-1 flex items-baseline justify-center gap-1 font-serif text-[1.25rem] font-bold leading-none">
                  <span title="山星">{a.stars.shan}</span>
                  <span className="text-[0.75rem] font-normal text-ink-mute" title="运星">
                    ·{a.stars.yun}·
                  </span>
                  <span title="向星">{a.stars.xiang}</span>
                </p>
                <p className="mt-0.5 text-[0.625rem] text-ink-mute">山·运·向</p>
                <p className="mt-1 text-[0.6875rem] text-cinnabar">{a.combinationName}</p>
              </div>
              <div className="rounded-xl border border-rice-line bg-white p-2.5">
                <p className="text-[0.6875rem] text-ink-mute">八宅</p>
                <p className="mt-1 font-serif text-[1.0625rem] font-semibold leading-tight">{a.baZhaiStar ?? '—'}</p>
                <p className="mt-1 text-[0.6875rem] text-ink-mute">
                  {a.baZhaiStar ? YOU_NIAN_META[a.baZhaiStar].governs : '中宫不论'}
                </p>
              </div>
              <div className="rounded-xl border border-rice-line bg-white p-2.5">
                <p className="text-[0.6875rem] text-ink-mute">奇门</p>
                <p className="mt-1 font-serif text-[1.0625rem] font-semibold leading-tight">
                  {a.qiMen ? a.qiMen.men || '—' : '未开'}
                </p>
                <p className="mt-1 text-[0.6875rem] text-ink-mute">{a.qiMen ? a.qiMen.xing : '可在上方开启'}</p>
              </div>
            </div>

            {a.missing && (
              <div className="rounded-xl border border-risk-high/30 bg-risk-high/5 p-3 text-[0.875rem] leading-relaxed">
                <b className="text-risk-high">缺角</b>：{a.missing.summary}
              </div>
            )}

            {/* 房间宜忌 —— 判据与「布局体检」共用 judgeRoomPlacement，两处结论必然一致 */}
            {a.rooms.map((r) => {
              const meta = ROOM_META[r.kind];
              const j = judgeRoomPlacement(result, a.palace, r.kind);
              const good = j.verdict === '得当' || j.verdict === '平常';
              return (
                <div
                  key={r.id}
                  className={`rounded-xl border p-3 text-[0.875rem] leading-relaxed ${
                    good ? 'border-jade/30 bg-jade/[0.05]' : 'border-gold/40 bg-gold/[0.05]'
                  }`}
                >
                  <b>{r.label ?? r.kind}</b>（{meta.nature}）
                  {j.text && <span className={good ? 'text-jade' : 'text-gold'}> — {j.text}</span>}
                  <span className="mt-1 block text-[0.8125rem] text-ink-mute">{meta.note}</span>
                </div>
              );
            })}

            {/* 本宫预测 */}
            {result.predictions
              .filter((p) => p.palace === a.palace)
              .map((p) => (
                <div key={p.id} className="rounded-xl border border-rice-line bg-rice-deep/40 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="tag border-cinnabar/40 bg-cinnabar/10 text-cinnabar">{p.domain}</span>
                    <b className="font-serif text-lg">{Math.round(p.probability * 100)}%</b>
                    <span className={`tag ${CONF_TONE[p.confidence]}`}>置信度 {p.confidence}</span>
                  </div>
                  <p className="mt-1.5 text-[0.875rem] leading-relaxed text-ink-soft">{p.headline}。</p>
                </div>
              ))}

            {/* 依据 */}
            <div>
              <h3 className="section-title px-0">为何这样判断</h3>
              <ul className="space-y-2">
                {a.findings.map((f, i) => (
                  <li key={i} className="rounded-xl border border-rice-line bg-white p-3">
                    <div className="mb-1.5 flex flex-wrap gap-1">
                      {f.schools.map((s) => (
                        <span key={s} className={`tag ${SCHOOL_TONE[s] ?? 'border-rice-line text-ink-mute'}`}>
                          {s}
                        </span>
                      ))}
                      <span className={`tag ${CONF_TONE[f.confidence]}`}>置信度 {f.confidence}</span>
                    </div>
                    <p className="text-[0.9375rem] leading-relaxed">{f.statement}</p>
                    <p className="mt-1.5 border-l-2 border-rice-line pl-2.5 text-[0.8125rem] leading-relaxed text-ink-mute">
                      依据：{f.principle}
                    </p>
                  </li>
                ))}
              </ul>
            </div>

            {/* 化解 */}
            {a.cures.length > 0 && (
              <div>
                <h3 className="section-title px-0">化解</h3>
                <ol className="space-y-2">
                  {a.cures.map((c, i) => (
                    <li key={i} className="rounded-xl border border-rice-line bg-white p-3">
                      <span
                        className={`tag ${
                          c.urgency === '立即'
                            ? 'border-risk-crit/40 bg-risk-crit/10 text-risk-crit'
                            : c.urgency === '本年内'
                              ? 'border-risk-warn/40 bg-risk-warn/10 text-risk-warn'
                              : 'border-rice-line text-ink-mute'
                        }`}
                      >
                        {c.urgency}
                      </span>
                      <p className="mt-1.5 text-[0.9375rem] leading-relaxed">{c.action}</p>
                      <p className="mt-1 text-[0.8125rem] leading-relaxed text-ink-mute">理据：{c.rationale}</p>
                      {c.avoid.length > 0 && (
                        <p className="mt-1 text-[0.8125rem] leading-relaxed text-cinnabar">切忌：{c.avoid.join('、')}</p>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {/* 脏腑应象 */}
            <Expandable title="此宫各星的脏腑与人物应象">
              <div className="space-y-2 text-[0.8125rem] leading-relaxed text-ink-soft">
                {[a.stars.shan, a.stars.xiang, a.stars.annual].map((s, i) => (
                  <p key={i}>
                    <b className="text-ink">{STAR_NAME[s]}</b>（{STAR_META[s].alias}·{STAR_META[s].wuXing}·
                    {STAR_META[s].person}）：应 {STAR_META[s].organs.join('、')}方面（传统取象，非医学判断）。
                  </p>
                ))}
              </div>
            </Expandable>
          </div>
        )}
      </Sheet>
    </>
  );
}
