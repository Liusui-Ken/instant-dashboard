import { describe, expect, it } from 'vitest';
import { buildDataset, inferType, parseDate, parseNumber, setColumnType } from './infer';
import { aggregate, applyFilters, autoGrain, dataGrain, defaultAgg, groupBy, kpi, previousRange, timeSeries, topKeys, DAY, OTHER } from './aggregate';
import { toCsv } from './export';
import { parseCsvText } from './parse';
import type { Value } from './types';

const csv = (text: string) => buildDataset(parseCsvText('t.csv', text));

describe('reading numbers the way people write them in spreadsheets', () => {
  it('understands currency, thousands separators, percents and accounting negatives', () => {
    expect(parseNumber('$1,234.50')).toBe(1234.5);
    expect(parseNumber('12%')).toBe(12);
    expect(parseNumber('(300)')).toBe(-300);
    expect(parseNumber(' 7 ')).toBe(7);
  });
  it('keeps zip codes and product codes as text so the leading zero is not lost', () => {
    expect(parseNumber('00123')).toBeNull();
    expect(inferType(['02134', '00501', '10001'])).not.toBe('number');
  });
  it('does not misread a European decimal comma as a thousands separator', () => {
    // "1,5" must not become 15 — that would silently inflate totals tenfold.
    expect(parseNumber('1,5')).toBeNull();
  });
});

describe('reading dates', () => {
  it('reads ISO, US and month-name dates as the same calendar day', () => {
    const want = Date.UTC(2024, 2, 5);
    expect(parseDate('2024-03-05')).toBe(want);
    expect(parseDate('03/05/2024')).toBe(want);
    expect(parseDate('Mar 5, 2024')).toBe(want);
    expect(parseDate('5 March 2024')).toBe(want);
  });
  it('switches a whole column to day-first when one value proves it (31/01/2024)', () => {
    const ds = csv('d,v\n05/03/2024,1\n31/01/2024,2');
    expect(ds.columns[0].type).toBe('date');
    expect(ds.rows[0][0]).toBe(Date.UTC(2024, 2, 5)); // 5 March, not May 3
  });
  it('rejects impossible dates instead of rolling them into the next month', () => {
    expect(parseDate('2024-02-31')).toBeNull();
  });
  it('keeps the calendar day of spreadsheet Dates regardless of the viewer time zone', () => {
    expect(parseDate(new Date(2024, 0, 5))).toBe(Date.UTC(2024, 0, 5));
  });
});

describe('detecting column types', () => {
  it('treats repeated labels as categories but unique IDs and notes as text', () => {
    const ds = csv('id,region,note\nA1,North,hello there\nA2,South,something else\nA3,North,another one\nA4,South,yet another');
    expect(ds.columns.map((c) => c.type)).toEqual(['text', 'category', 'text']);
  });
  it('tolerates a few dirty cells in a numeric column (95% rule)', () => {
    const values = Array.from({ length: 40 }, (_, i) => String(i));
    values.push('n/a');
    expect(inferType(values)).toBe('number');
  });
  it('lets the user override a detected type and re-reads the original cells', () => {
    const ds = csv('year,v\n2023,1\n2024,2');
    expect(ds.columns[0].type).toBe('number');
    const asCat = setColumnType(ds, 0, 'category');
    expect(asCat.rows[0][0]).toBe('2023');
    expect(asCat.columns[0].detected).toBe('number');
  });
  it('gives blank and duplicate headers usable names', () => {
    const ds = csv('Sales,,Sales\n1,2,3');
    expect(ds.columns.map((c) => c.name)).toEqual(['Sales', 'Column 2', 'Sales (2)']);
  });
});

describe('aggregating', () => {
  it('ignores blanks in sum/avg but count still counts the row', () => {
    expect(aggregate([1, null, 3], 'sum')).toBe(4);
    expect(aggregate([1, null, 3], 'avg')).toBe(2);
    expect(aggregate([1, null, 3], 'count')).toBe(3);
    expect(aggregate([null], 'avg')).toBeNull();
  });
  it('computes the "Other" average from raw rows, not as an average of averages', () => {
    // a: one row of 10, b: three rows of 0, c: 100. limit 2 keeps the top group + Other.
    const rows = [['a', 10], ['b', 0], ['b', 0], ['b', 0], ['c', 100]] as const;
    const bars = groupBy(rows.map((r) => [...r]), 0, 1, 'avg', 2);
    expect(bars[0]).toEqual({ key: 'c', value: 100 });
    // True average of the 4 folded rows is 2.5; an average of the group averages would wrongly say 5.
    expect(bars[1]).toEqual({ key: OTHER, value: 2.5 });
  });
  it('keeps a series in the same slot when a filter removes others (colors follow the entity)', () => {
    const ds = csv('r,v\nA,1\nA,1\nA,1\nB,1\nB,1\nC,1');
    const before = topKeys(ds, 0, 3);
    expect(before).toEqual(['A', 'B', 'C']);
    // topKeys is ranked on the whole dataset, so it does not change with a filter.
    applyFilters(ds, { range: null, cats: { 0: ['C'] } }, null);
    expect(topKeys(ds, 0, 3)).toEqual(before);
  });
});

describe('time series', () => {
  const rows = [
    [Date.UTC(2024, 0, 1), 5],
    [Date.UTC(2024, 2, 15), 7],
  ];
  it('shows a month with no sales as zero, so the line does not skip over a bad month', () => {
    const ts = timeSeries(rows, 0, 1, 'sum', 'month');
    expect(ts.series[0].values).toEqual([5, 0, 7]);
  });
  it('leaves a gap for averages, because there is no average of nothing', () => {
    const ts = timeSeries(rows, 0, 1, 'avg', 'month');
    expect(ts.series[0].values).toEqual([5, null, 7]);
  });
  it('starts weeks on Monday', () => {
    const ts = timeSeries([[Date.UTC(2024, 0, 7), 1]], 0, 1, 'sum', 'week'); // Sun Jan 7
    expect(ts.buckets[0]).toBe(Date.UTC(2024, 0, 1));
  });
  it('flags a month the data only partly covers, so an export taken mid-month does not look like a sales crash', () => {
    // Data runs Jan 1 – Mar 15: March has only half its days, January and February are whole.
    const ts = timeSeries(rows, 0, 1, 'sum', 'month');
    expect(ts.partial).toEqual([false, false, true]);
  });
  it('flags a first week that starts mid-week, but not one that starts on Monday', () => {
    const wed = Date.UTC(2024, 0, 3);
    const sun = Date.UTC(2024, 0, 14);
    expect(timeSeries([[wed, 1], [sun, 1]], 0, 1, 'sum', 'week').partial).toEqual([true, false]);
    const mon = Date.UTC(2024, 0, 1);
    expect(timeSeries([[mon, 1], [sun, 1]], 0, 1, 'sum', 'week').partial).toEqual([false, false]);
  });
  it('treats a month as complete when the last row is late on its last day (times of day do not matter)', () => {
    const ts = timeSeries([[Date.UTC(2024, 0, 1, 9), 1], [Date.UTC(2024, 0, 31, 18), 1]], 0, 1, 'sum', 'month');
    expect(ts.partial).toEqual([false]);
  });
  it('picks a grain that gives a readable number of points', () => {
    const start = Date.UTC(2024, 0, 1);
    expect(autoGrain(start, start + 30 * DAY)).toBe('day');
    expect(autoGrain(start, start + 200 * DAY)).toBe('week');
    expect(autoGrain(start, start + 700 * DAY)).toBe('month');
  });
});

describe('KPI deltas', () => {
  const jan1 = Date.UTC(2024, 0, 1);
  it('compares against the previous period of the same length', () => {
    expect(previousRange([jan1 + 30 * DAY, jan1 + 60 * DAY], [jan1, jan1 + 90 * DAY])).toEqual([jan1, jan1 + 30 * DAY]);
  });
  it('shows no delta when the data does not cover the whole previous period (avoids a fake surge)', () => {
    expect(previousRange([jan1 + 10 * DAY, jan1 + 40 * DAY], [jan1, jan1 + 90 * DAY])).toBeNull();
  });
  it('reports change as a fraction of the previous value', () => {
    const k = kpi('Revenue', [[150]], [[100]], 0, 'sum');
    expect(k.delta).toBeCloseTo(0.5);
    expect(kpi('Revenue', [[150]], null, 0, 'sum').delta).toBeNull();
  });
});

describe('filters', () => {
  it('applies the date range and every category filter together', () => {
    const ds = csv('d,r,v\n2024-01-01,A,1\n2024-01-02,B,2\n2024-02-01,A,3');
    const out = applyFilters(ds, { range: [Date.UTC(2024, 0, 1), Date.UTC(2024, 1, 1)], cats: { 1: ['A'] } }, 0);
    expect(out.map((r) => r[2])).toEqual([1]);
  });
});

describe('CSV export', () => {
  it('neutralises formula-looking text so opening the export in Excel cannot run it', () => {
    const ds = csv('name,v\n"=HYPERLINK(""http://x"")",1\nplain,2\nplain,-3');
    const out = toCsv(ds.columns, ds.rows);
    expect(out).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(out).toContain('plain,-3'); // real negative numbers are untouched
  });
  it('round-trips dates as ISO and quotes commas', () => {
    const ds = csv('d,name\n2024-03-05,"Smith, J"');
    expect(toCsv(ds.columns, ds.rows)).toBe('﻿d,name\r\n2024-03-05,"Smith, J"');
  });
});

describe('default aggregation', () => {
  const col = (name: string) => ({ index: 0, name, type: 'number' as const, detected: 'number' as const });
  it('averages per-unit and ratio columns, because a "total price" or "total CPA" across rows means nothing', () => {
    for (const n of ['Unit Price', 'Customer Rating', 'Target CPA', 'CTR', 'Cost per Click']) expect(defaultAgg(col(n)), n).toBe('avg');
  });
  it('sums amounts and counts', () => {
    for (const n of ['Revenue', 'Units', 'Spend', 'Monthly Budget', 'Clicks']) expect(defaultAgg(col(n)), n).toBe('sum');
  });
});

describe('monthly reports (reviewer finding, 2026-12-02)', () => {
  it('draws one point per month with no empty weeks, and does not call the last month partial', () => {
    // Why: drawn per week, a monthly report showed zero sales three weeks in four.
    const rows = Array.from({ length: 12 }, (_, i) => [Date.UTC(2024, i, 1), 100] as Value[]);
    const g = autoGrain(rows[0][0] as number, rows[11][0] as number, dataGrain(rows, 0));
    expect(g).toBe('month');
    const ts = timeSeries(rows, 0, 1, 'sum', g);
    expect(ts.series[0].values).toEqual(Array(12).fill(100));
    expect(ts.partial.some(Boolean)).toBe(false);
  });
});
