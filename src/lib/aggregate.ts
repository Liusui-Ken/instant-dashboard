import type { Agg, Column, Dataset, Filters, Grain, Value } from './types';

export const DAY = 86_400_000;
export const OTHER = 'Other';
export const BLANK = '(blank)';

export function applyFilters(ds: Dataset, f: Filters, dateCol: number | null): Value[][] {
  const cats = Object.entries(f.cats)
    .filter(([, vals]) => vals.length > 0)
    .map(([k, vals]) => [Number(k), new Set(vals)] as const);
  return ds.rows.filter((row) => {
    if (f.range && dateCol !== null) {
      const t = row[dateCol];
      if (typeof t !== 'number' || t < f.range[0] || t >= f.range[1]) return false;
    }
    for (const [col, set] of cats) {
      if (!set.has(categoryKey(row[col]))) return false;
    }
    return true;
  });
}

export function categoryKey(v: Value): string {
  return v === null || v === '' ? BLANK : String(v);
}

/** `count` counts rows (blank measure cells included); the others ignore blanks. */
export function aggregate(values: Value[], agg: Agg): number | null {
  if (agg === 'count') return values.length;
  let n = 0;
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    if (typeof v !== 'number') continue;
    n++;
    sum += v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (agg === 'sum') return sum;
  if (n === 0) return null;
  if (agg === 'avg') return sum / n;
  return agg === 'min' ? min : max;
}

function measureOf(row: Value[], measure: number | null): Value {
  return measure === null ? 1 : row[measure];
}

export interface Bar {
  key: string;
  value: number | null;
}

/**
 * Groups rows by a category and aggregates the measure, largest first.
 * Groups past `limit` are folded into "Other", aggregated from their raw values
 * (so an average of "Other" is a true average, not an average of averages).
 */
export function groupBy(rows: Value[][], dim: number, measure: number | null, agg: Agg, limit = 10): Bar[] {
  const groups = new Map<string, Value[]>();
  for (const row of rows) {
    const k = categoryKey(row[dim]);
    let g = groups.get(k);
    if (!g) groups.set(k, (g = []));
    g.push(measureOf(row, measure));
  }
  const all = [...groups.entries()]
    .map(([key, vals]) => ({ key, vals, value: aggregate(vals, agg) }))
    .sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity));
  if (all.length <= limit) return all.map(({ key, value }) => ({ key, value }));
  const head = all.slice(0, limit - 1);
  const rest = all.slice(limit - 1).flatMap((g) => g.vals);
  return [...head.map(({ key, value }) => ({ key, value })), { key: OTHER, value: aggregate(rest, agg) }];
}

/**
 * The series a split-by column is allowed to show, ranked on the *whole* dataset,
 * so that filtering never re-ranks (and therefore never re-colors) a series.
 */
export function topKeys(ds: Dataset, dim: number, limit: number): string[] {
  const counts = new Map<string, number>();
  for (const row of ds.rows) {
    const k = categoryKey(row[dim]);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([k]) => k);
}

export function bucketStart(t: number, grain: Grain): number {
  const d = new Date(t);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  switch (grain) {
    case 'day':
      return Date.UTC(y, m, d.getUTCDate());
    case 'week': {
      const day = Date.UTC(y, m, d.getUTCDate());
      const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
      return day - dow * DAY;
    }
    case 'month':
      return Date.UTC(y, m, 1);
    case 'quarter':
      return Date.UTC(y, m - (m % 3), 1);
    case 'year':
      return Date.UTC(y, 0, 1);
  }
}

export function nextBucket(t: number, grain: Grain): number {
  const d = new Date(t);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  switch (grain) {
    case 'day':
      return t + DAY;
    case 'week':
      return t + 7 * DAY;
    case 'month':
      return Date.UTC(y, m + 1, 1);
    case 'quarter':
      return Date.UTC(y, m + 3, 1);
    case 'year':
      return Date.UTC(y + 1, 0, 1);
  }
}

const GRAIN_ORDER: Grain[] = ['day', 'week', 'month', 'quarter', 'year'];

/**
 * Picks a grain that gives a readable number of points (roughly 12-60), never finer than the
 * data itself: a monthly report must not be drawn per week with three empty weeks in four.
 */
export function autoGrain(min: number, max: number, finest: Grain = 'day'): Grain {
  const days = (max - min) / DAY;
  const g: Grain = days <= 60 ? 'day' : days <= 366 ? 'week' : days <= 366 * 5 ? 'month' : days <= 366 * 15 ? 'quarter' : 'year';
  return GRAIN_ORDER.indexOf(g) < GRAIN_ORDER.indexOf(finest) ? finest : g;
}

/** How often the data itself is dated: 'month' when every date is the 1st of a month, 'year' when every date is 1 January. */
export function dataGrain(rows: Value[][], col: number): Grain {
  let g: Grain = 'year';
  let any = false;
  for (const row of rows) {
    const t = row[col];
    if (typeof t !== 'number') continue;
    any = true;
    const d = new Date(t);
    if (d.getUTCDate() !== 1 || t % DAY !== 0) return 'day';
    if (d.getUTCMonth() !== 0) g = 'month';
  }
  return any ? g : 'day';
}

export function dateExtent(rows: Value[][], col: number): [number, number] | null {
  let min = Infinity;
  let max = -Infinity;
  for (const row of rows) {
    const t = row[col];
    if (typeof t !== 'number') continue;
    if (t < min) min = t;
    if (t > max) max = t;
  }
  return min === Infinity ? null : [min, max];
}

export interface Series {
  key: string;
  values: (number | null)[];
}

export interface TimeSeries {
  buckets: number[];
  series: Series[];
  /** True where the data covers only part of the bucket (it starts or ends mid-week/month). */
  partial: boolean[];
  /** First and last day that has data (UTC midnight). */
  extent: [number, number] | null;
}

/**
 * Aggregates the measure per time bucket. Every bucket between the first and last
 * is present: empty buckets are 0 for sum/count (nothing sold that week) and a gap
 * for avg/min/max (there is no average of nothing).
 */
export function timeSeries(
  rows: Value[][],
  dateCol: number,
  measure: number | null,
  agg: Agg,
  grain: Grain,
  split?: { col: number; keys: string[] },
): TimeSeries {
  const ext = dateExtent(rows, dateCol);
  if (!ext) return { buckets: [], series: [], partial: [], extent: null };
  const buckets: number[] = [];
  for (let t = bucketStart(ext[0], grain); t <= ext[1]; t = nextBucket(t, grain)) buckets.push(t);
  // A file exported mid-month has a last bucket with only a few days in it. Flag it so the
  // chart doesn't present "the month isn't over yet" as "sales collapsed".
  const firstDay = bucketStart(ext[0], 'day');
  const lastDay = bucketStart(ext[1], 'day');
  // In a monthly report, the row dated 1 December stands for all of December.
  const dg = dataGrain(rows, dateCol);
  const lastEnd = dg === 'day' ? lastDay + DAY : nextBucket(lastDay, dg);
  const partial = buckets.map((b) => b < firstDay || nextBucket(b, grain) > lastEnd);
  const index = new Map(buckets.map((b, i) => [b, i]));
  const keys = split ? [...split.keys] : ['value'];
  const keySet = new Set(keys);
  let hasOther = false;
  const cells = new Map<string, Value[][]>();
  for (const row of rows) {
    const t = row[dateCol];
    if (typeof t !== 'number') continue;
    let key = 'value';
    if (split) {
      key = categoryKey(row[split.col]);
      if (!keySet.has(key)) {
        key = OTHER;
        hasOther = true;
      }
    }
    let grid = cells.get(key);
    if (!grid) cells.set(key, (grid = buckets.map(() => [])));
    grid[index.get(bucketStart(t, grain))!].push(measureOf(row, measure));
  }
  if (hasOther) keys.push(OTHER);
  const zeroFill = agg === 'sum' || agg === 'count';
  const series = keys
    .filter((k) => cells.has(k))
    .map((key) => ({
      key,
      values: cells.get(key)!.map((vals) => (vals.length ? aggregate(vals, agg) : zeroFill ? 0 : null)),
    }));
  return { buckets, series, partial, extent: [firstDay, lastDay] };
}

/** Rows for a category x split chart: one series per split key, aligned to the x categories. */
export function crossTab(
  rows: Value[][],
  dim: number,
  measure: number | null,
  agg: Agg,
  split: { col: number; keys: string[] },
  limit = 10,
): { categories: string[]; series: Series[] } {
  const categories = groupBy(rows, dim, measure, agg, limit).map((b) => b.key);
  const catSet = new Set(categories);
  const keySet = new Set(split.keys);
  const cells = new Map<string, Map<string, Value[]>>();
  for (const row of rows) {
    let c = categoryKey(row[dim]);
    if (!catSet.has(c)) c = OTHER;
    let s = categoryKey(row[split.col]);
    if (!keySet.has(s)) s = OTHER;
    let byCat = cells.get(s);
    if (!byCat) cells.set(s, (byCat = new Map()));
    let vals = byCat.get(c);
    if (!vals) byCat.set(c, (vals = []));
    vals.push(measureOf(row, measure));
  }
  const keys = [...split.keys, OTHER].filter((k) => cells.has(k));
  const series = keys.map((key) => ({
    key,
    values: categories.map((c) => {
      const vals = cells.get(key)!.get(c);
      return vals ? aggregate(vals, agg) : null;
    }),
  }));
  return { categories, series };
}

// ---------- picking sensible defaults ----------

/** Per-unit and ratio columns: adding them up across rows is meaningless, so they default to an average. */
const AVG_HINT = /price|rate|ratio|percent|pct|%|avg|average|mean|score|rating|\bage\b|temp|\bcp[acm]\b|\bctr\b|\broas\b|\bper\b/i;
/** A line's total ("Total Price", "Price Total") adds up, even though "price" alone is per unit. */
const SUM_HINT = /total|amount|\bsum\b/i;
/** Headline measures, most important first. */
const MEASURE_TIERS = [/revenue|sales|amount|total|income/i, /profit|spend/i, /units|qty|quantity|orders|conversions/i, /cost|value|clicks/i];
const tier = (c: Column) => {
  const i = MEASURE_TIERS.findIndex((re) => re.test(c.name));
  return i === -1 ? MEASURE_TIERS.length : i;
};
const NOT_MEASURE = /(^|\b|_)id$|^id\b|year|zip|postal|code|phone|number$|no\.?$|#$|\bnbr\b|\bnum$|\bsku\b|\bref$/i;
/** "storeId", "StoreID": an identifier written in camel case. */
const CAMEL_ID = /[a-z](?:Id|ID)$/;

/**
 * Sum or average by default. `ds` lets a "Margin" column decide by its values: margins written as
 * ratios or percentages (0.35, 35.5, "35%") are averaged, margins in money ($1,250, 980.50 among
 * figures over 100) are added up.
 */
export function defaultAgg(col: Column, ds?: Dataset): Agg {
  if (/margin/i.test(col.name) && !AVG_HINT.test(col.name)) {
    if (!ds) return 'avg';
    const raw = ds.raw.rows.map((r) => r[col.index]).filter((v): v is string => typeof v === 'string');
    if (raw.some((v) => v.includes('%'))) return 'avg';
    if (raw.some((v) => /[$€£¥]|NT|USD|EUR/i.test(v))) return 'sum';
    // 0.35 or 35.5 reads as a share or percentage points; a figure over 100 can only be money.
    // When unsure, an average is the safer mistake: a summed percentage is plainly wrong.
    return ds.rows.every((r) => r[col.index] === null || Math.abs(r[col.index] as number) <= 100) ? 'avg' : 'sum';
  }
  // "Average order total" is still an average; "Total Price" is a line total.
  if (/avg|average|mean|%|percent|pct|\bper\b/i.test(col.name)) return 'avg';
  if (SUM_HINT.test(col.name)) return 'sum';
  return AVG_HINT.test(col.name) ? 'avg' : 'sum';
}

/** Whether a column holds more than one value anywhere, not just in the first rows. */
function varies(ds: Dataset, i: number): boolean {
  let first: Value | undefined;
  for (const r of ds.rows) {
    if (r[i] === null) continue;
    if (first === undefined) first = r[i];
    else if (r[i] !== first) return true;
  }
  return false;
}

export function pickMeasures(ds: Dataset, max = 3): Column[] {
  const nums = ds.columns.filter((c) => c.type === 'number' && !NOT_MEASURE.test(c.name) && !CAMEL_ID.test(c.name));
  // A constant column is usually a flag or a version number; but a fixed $9.99 subscription
  // under a "Revenue" or "Amount" heading is still the headline number.
  const varying = nums.filter((c) => tier(c) < MEASURE_TIERS.length || varies(ds, c.index));
  const ranked = [...varying].sort((a, b) => tier(a) - tier(b) || a.index - b.index);
  return ranked.slice(0, max);
}

export function distinctCount(ds: Dataset, col: number): number {
  return new Set(ds.rows.map((r) => categoryKey(r[col]))).size;
}

/** Categories worth a breakdown chart: more than one value, few enough to read. */
export function pickDimensions(ds: Dataset, max = 2): Column[] {
  return ds.columns
    .filter((c) => c.type === 'category')
    .map((c) => ({ c, n: distinctCount(ds, c.index) }))
    .filter(({ n }) => n >= 2 && n <= 60)
    .sort((a, b) => Number(b.n <= 12) - Number(a.n <= 12) || a.c.index - b.c.index)
    .slice(0, max)
    .map(({ c }) => c);
}

export function pickDateColumn(ds: Dataset): Column | null {
  const dates = ds.columns.filter((c) => c.type === 'date');
  // A column set to Date by hand may hold no readable dates (a "Year" of 2023, 2024); the trend
  // and the date filter go on the first one that does.
  return dates.find((c) => ds.rows.some((r) => r[c.index] !== null)) ?? dates[0] ?? null;
}

// ---------- KPI tiles ----------

export interface Kpi {
  label: string;
  value: number | null;
  /** Fractional change vs the previous period, or null when no fair comparison exists. */
  delta: number | null;
}

/**
 * A delta is only shown when the data fully covers the previous period of the same length.
 * Comparing against a half-empty period would show a fake surge at the start of the data.
 */
export function previousRange(range: [number, number], extent: [number, number] | null): [number, number] | null {
  if (!extent) return null;
  // A range of whole calendar months ("Last 12 months") is compared with the same number of
  // months before it. Stepping back by its length in days would take 13 months when the window
  // holds a 29 February, and the change would show a drop that isn't there.
  const s = new Date(range[0]);
  const e = new Date(range[1]);
  const months = (e.getUTCFullYear() - s.getUTCFullYear()) * 12 + e.getUTCMonth() - s.getUTCMonth();
  const midnight = range[0] % 86_400_000 === 0 && range[1] % 86_400_000 === 0;
  const prev: [number, number] =
    midnight && months >= 2 && s.getUTCDate() === e.getUTCDate() && s.getUTCDate() <= 28
      ? [Date.UTC(s.getUTCFullYear(), s.getUTCMonth() - months, s.getUTCDate()), range[0]]
      : [range[0] - (range[1] - range[0]), range[0]];
  return bucketStart(extent[0], 'day') <= prev[0] ? prev : null;
}

export function kpi(label: string, rows: Value[][], prevRows: Value[][] | null, measure: number | null, agg: Agg): Kpi {
  const pick = (rs: Value[][]) => rs.map((r) => measureOf(r, measure));
  const value = aggregate(pick(rows), agg);
  let delta: number | null = null;
  if (prevRows && prevRows.length > 0 && value !== null) {
    const prev = aggregate(pick(prevRows), agg);
    if (prev !== null && prev !== 0) delta = (value - prev) / Math.abs(prev);
  }
  return { label, value, delta };
}
