import type { Bar, Series, TimeSeries } from './aggregate';
import { OTHER } from './aggregate';
import { formatAxisDate, formatDate, formatFull, formatNumber } from './format';
import type { Grain } from './types';

export interface ChartTokens {
  font: string;
  surface: string;
  text: string;
  text2: string;
  grid: string;
  axis: string;
  border: string;
  hover: string;
  other: string;
  series: string[];
}

export function readTokens(): ChartTokens {
  const cs = getComputedStyle(document.documentElement);
  const v = (n: string) => cs.getPropertyValue(n).trim();
  return {
    font: v('--font'),
    surface: v('--surface'),
    text: v('--text'),
    text2: v('--text-2'),
    grid: v('--grid'),
    axis: v('--axis'),
    border: v('--border'),
    hover: v('--hover'),
    other: v('--other'),
    series: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => v(`--s${i}`)),
  };
}

/** Column names and category values come from the user's file: never put them in HTML unescaped. */
export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Color follows the entity: a key's slot is its rank in the whole dataset, never in the filtered view. */
export function colorFor(key: string, keys: string[], t: ChartTokens): string {
  if (key === OTHER) return t.other;
  const i = keys.indexOf(key);
  return i >= 0 && i < t.series.length ? t.series[i] : t.other;
}

interface TipRow {
  color: string;
  name: string;
  value: string;
}

function tipHtml(title: string, rows: TipRow[]): string {
  return (
    `<div class="tt-title">${esc(title)}</div>` +
    rows
      .map((r) => `<div class="tt-row"><span class="tt-key" style="background:${r.color}"></span><b>${esc(r.value)}</b><span class="tt-name">${esc(r.name)}</span></div>`)
      .join('')
  );
}

function base(t: ChartTokens) {
  return {
    backgroundColor: 'transparent',
    textStyle: { fontFamily: t.font, color: t.text2 },
    animationDuration: 250,
    animationDurationUpdate: 250,
  };
}

function tooltip(t: ChartTokens, pointer: 'line' | 'shadow') {
  return {
    trigger: 'axis' as const,
    confine: true,
    backgroundColor: t.surface,
    borderColor: t.border,
    borderWidth: 1,
    padding: [8, 10],
    textStyle: { color: t.text, fontSize: 12, fontFamily: t.font },
    extraCssText: 'box-shadow:0 6px 20px rgba(0,0,0,.14);border-radius:8px;',
    axisPointer: { type: pointer, lineStyle: { color: t.axis, width: 1, type: 'solid' }, shadowStyle: { color: t.hover } },
  };
}

const fullTick = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const compactTick = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

/** Largest bar/point the axis must reach (stacks add up), so every tick on one axis uses one number style. */
function axisMax(series: Series[], stacked: boolean): number {
  let max = 0;
  const n = Math.max(0, ...series.map((s) => s.values.length));
  for (let i = 0; i < n; i++) {
    if (stacked) max = Math.max(max, Math.abs(series.reduce((a, s) => a + (s.values[i] ?? 0), 0)));
    else for (const s of series) max = Math.max(max, Math.abs(s.values[i] ?? 0));
  }
  return max;
}

function valueAxis(t: ChartTokens, max: number) {
  const fmt = max >= 10_000 ? compactTick : fullTick;
  return {
    type: 'value' as const,
    axisLabel: { color: t.text2, formatter: (v: number) => fmt.format(v), hideOverlap: true },
    splitLine: { lineStyle: { color: t.grid, width: 1, type: 'solid' as const } },
    axisLine: { show: false },
    axisTick: { show: false },
  };
}

function legend(t: ChartTokens, kind: 'line' | 'bar') {
  return {
    top: 0,
    left: 0,
    type: 'scroll' as const,
    icon: kind === 'line' ? 'rect' : 'roundRect',
    itemWidth: kind === 'line' ? 14 : 10,
    itemHeight: kind === 'line' ? 3 : 10,
    // The marks' 2px surface ring would paint over a thin legend key, so keys get no border.
    itemStyle: { borderWidth: 0 },
    itemGap: 16,
    textStyle: { color: t.text2, fontSize: 12 },
    pageTextStyle: { color: t.text2 },
  };
}

export interface TimeChartInput {
  ts: TimeSeries;
  grain: Grain;
  kind: 'line' | 'bar';
  keys: string[];
  stacked: boolean;
  measureLabel: string;
  t: ChartTokens;
}

export function timeOption({ ts, grain, kind, keys, stacked, measureLabel, t }: TimeChartInput) {
  const multi = ts.series.length > 1 || (ts.series[0] && ts.series[0].key !== 'value');
  const name = (s: Series) => (s.key === 'value' ? measureLabel : s.key);
  const color = (s: Series) => (s.key === 'value' ? t.series[0] : colorFor(s.key, keys, t));
  return {
    ...base(t),
    grid: { left: 4, right: multi ? 12 : 56, top: multi ? 36 : 12, bottom: 4, containLabel: true },
    legend: multi ? legend(t, kind) : undefined,
    tooltip: {
      ...tooltip(t, kind === 'line' ? 'line' : 'shadow'),
      formatter: (params: unknown) => {
        const i = (params as { dataIndex: number }[])[0]?.dataIndex ?? 0;
        const rows = ts.series.map((s) => ({ color: color(s), name: name(s), value: formatFull(s.values[i]) }));
        if (stacked && ts.series.length > 1) {
          const total = ts.series.reduce((n, s) => n + (s.values[i] ?? 0), 0);
          rows.unshift({ color: 'transparent', name: 'Total', value: formatFull(total) });
        }
        return tipHtml(formatDate(ts.buckets[i], grain) + (ts.partial[i] ? ' (partial)' : ''), rows);
      },
    },
    xAxis: {
      type: 'category' as const,
      data: ts.buckets.map((b) => formatAxisDate(b, grain)),
      boundaryGap: kind === 'bar',
      axisLine: { lineStyle: { color: t.axis } },
      axisTick: { show: false },
      axisLabel: { color: t.text2, hideOverlap: true },
    },
    yAxis: valueAxis(t, axisMax(ts.series, stacked)),
    series: ts.series.flatMap<object>((s) => {
      const c = color(s);
      if (kind === 'line') {
        const last = [...s.values].reverse().find((v) => v !== null) ?? null;
        const p = ts.partial;
        const anyPartial = p.length > 1 && p.some(Boolean);
        const lastPartial = anyPartial && p[p.length - 1];
        const line = (data: (number | null)[], dashed: boolean, withEndLabel: boolean) => ({
          type: 'line' as const,
          name: name(s), // same name as the solid line, so the legend toggles both together
          data,
          showSymbol: false,
          symbol: 'circle',
          symbolSize: 8,
          lineStyle: { width: 2, color: c, cap: 'round', join: 'round', type: dashed ? ('dashed' as const) : ('solid' as const) },
          itemStyle: { color: c, borderColor: t.surface, borderWidth: 2 },
          areaStyle: multi ? undefined : { color: c, opacity: dashed ? 0.05 : 0.1 },
          emphasis: { disabled: true },
          // One series: label its latest value at the line end. Several: the legend + tooltip carry it.
          endLabel: multi || !withEndLabel ? undefined : { show: true, color: t.text, fontWeight: 600, formatter: () => formatNumber(last) },
        });
        if (!anyPartial) return [line(s.values, false, true)];
        // Solid line over full periods; dashed segments into the partial first/last period.
        const solid = s.values.map((v, i) => (p[i] ? null : v));
        const dashed = s.values.map((v, i) => (p[i] || p[i - 1] || p[i + 1] ? v : null));
        return [line(solid, false, !lastPartial), line(dashed, true, lastPartial)];
      }
      return [{
        type: 'bar' as const,
        name: name(s),
        data: s.values.map((v, i) => (ts.partial[i] ? { value: v, itemStyle: { opacity: 0.4 } } : v)),
        stack: stacked ? 'total' : undefined,
        barMaxWidth: 24,
        itemStyle: {
          color: c,
          borderRadius: stacked ? 0 : [4, 4, 0, 0],
          borderColor: t.surface,
          borderWidth: stacked ? 1 : 0,
        },
        emphasis: { itemStyle: { opacity: 0.85 } },
      }];
    }),
  };
}

export interface BarChartInput {
  categories: string[];
  series: Series[];
  keys: string[];
  stacked: boolean;
  measureLabel: string;
  t: ChartTokens;
}

export function barHeight(n: number, multi: boolean): number {
  return Math.max(180, n * 34 + (multi ? 56 : 24));
}

/** Horizontal bars: category labels stay readable however long they are. */
export function barOption({ categories, series, keys, stacked, measureLabel, t }: BarChartInput) {
  const multi = series.length > 1 || (series[0] && series[0].key !== 'value');
  const name = (s: Series) => (s.key === 'value' ? measureLabel : s.key);
  return {
    ...base(t),
    grid: { left: 4, right: multi ? 16 : 56, top: multi ? 36 : 4, bottom: 4, containLabel: true },
    legend: multi ? legend(t, 'bar') : undefined,
    tooltip: {
      ...tooltip(t, 'shadow'),
      formatter: (params: unknown) => {
        const i = (params as { dataIndex: number }[])[0]?.dataIndex ?? 0;
        const rows = series.map((s) => ({
          color: s.key === 'value' ? (categories[i] === OTHER ? t.other : t.series[0]) : colorFor(s.key, keys, t),
          name: name(s),
          value: formatFull(s.values[i]),
        }));
        return tipHtml(categories[i], rows);
      },
    },
    yAxis: {
      type: 'category' as const,
      data: categories,
      inverse: true,
      axisLine: { lineStyle: { color: t.axis } },
      axisTick: { show: false },
      axisLabel: { color: t.text, width: 130, overflow: 'truncate' as const },
    },
    xAxis: valueAxis(t, axisMax(series, stacked)),
    series: series.map((s) => ({
      type: 'bar' as const,
      name: name(s),
      stack: stacked ? 'total' : undefined,
      barMaxWidth: 24,
      data: s.values.map((v, i) => ({
        value: v,
        itemStyle: s.key === 'value' && categories[i] === OTHER ? { color: t.other } : undefined,
      })),
      itemStyle: {
        color: s.key === 'value' ? t.series[0] : colorFor(s.key, keys, t),
        borderRadius: stacked ? 0 : [0, 4, 4, 0],
        borderColor: t.surface,
        borderWidth: stacked ? 1 : 0,
      },
      label: multi
        ? undefined
        : { show: true, position: 'right' as const, color: t.text2, formatter: (p: { value: number | null }) => formatNumber(p.value) },
      emphasis: { itemStyle: { opacity: 0.85 } },
    })),
  };
}

export function barsToSeries(bars: Bar[]): { categories: string[]; series: Series[] } {
  return { categories: bars.map((b) => b.key), series: [{ key: 'value', values: bars.map((b) => b.value) }] };
}

export interface TableData {
  headers: string[];
  rows: string[][];
}

export function timeTable(ts: TimeSeries, grain: Grain, measureLabel: string): TableData {
  return {
    headers: ['Period', ...ts.series.map((s) => (s.key === 'value' ? measureLabel : s.key))],
    rows: ts.buckets.map((b, i) => [formatDate(b, grain) + (ts.partial[i] ? ' (partial)' : ''), ...ts.series.map((s) => formatFull(s.values[i]))]),
  };
}

/** Subtitle note explaining a dashed/faded first or last period, or null when every period is complete. */
export function partialNote(ts: TimeSeries, grain: Grain, kind: 'line' | 'bar'): string | null {
  const n = ts.partial.length;
  if (!ts.extent || n < 2) return null;
  const first = ts.partial[0];
  const last = ts.partial[n - 1];
  if (!first && !last) return null;
  const style = kind === 'line' ? 'Dashed' : 'Faded';
  const what = first && last ? `first and last ${grain}` : first ? `first ${grain}` : `last ${grain}`;
  const range = first && last
    ? `data covers ${formatDate(ts.extent[0])} – ${formatDate(ts.extent[1])}`
    : first ? `data starts ${formatDate(ts.extent[0])}` : `data ends ${formatDate(ts.extent[1])}`;
  return `${style}: ${what} only partly covered (${range})`;
}

export function barTable(categories: string[], series: Series[], dimLabel: string, measureLabel: string): TableData {
  return {
    headers: [dimLabel, ...series.map((s) => (s.key === 'value' ? measureLabel : s.key))],
    rows: categories.map((c, i) => [c, ...series.map((s) => formatFull(s.values[i]))]),
  };
}
