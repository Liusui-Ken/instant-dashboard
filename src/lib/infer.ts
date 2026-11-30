import type { ColType, Column, Dataset, RawTable, Value } from './types';

const NUM_RE = /^[-+]?(\d+(\.\d+)?|\.\d+)(e[-+]?\d+)?$/i;

/** Parses "1,234.50", "$99", "12%", "(300)" (accounting negative). Rejects "1,5" and zero-padded codes like "00123". */
export function parseNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (v == null || typeof v === 'boolean' || v instanceof Date) return null;
  let s = String(v).trim();
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[$€£¥₩₹%\s]/g, '').replace(/,(?=\d{3}(\D|$))/g, '');
  if (!NUM_RE.test(s)) return null;
  // Zip codes, product codes: keep as text so the leading zero survives.
  if (/^[-+]?0\d/.test(s)) return null;
  const n = Number(s);
  return neg ? -n : n;
}

export type DateOrder = 'mdy' | 'dmy';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function utc(y: number, m: number, d: number, h = 0, mi = 0, s = 0): number | null {
  if (m < 1 || m > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return null;
  const t = Date.UTC(y, m - 1, d, h, mi, s);
  // Reject 2024-02-31 rolling over into March.
  if (new Date(t).getUTCDate() !== d) return null;
  return t;
}

/** Spreadsheet libraries hand us Dates built from local time; keep the wall-clock date the user typed. */
export function dateToUtc(d: Date): number {
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());
}

export function parseDate(v: unknown, order: DateOrder = 'mdy'): number | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : dateToUtc(v);
  if (typeof v !== 'string') return null;
  const s = v.trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?Z?)?$/);
  if (m) return utc(+m[1], +m[2], +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (m) {
    const [a, b] = [+m[1], +m[2]];
    const [mo, d] = order === 'mdy' ? [a, b] : [b, a];
    return utc(+m[3], mo, d, +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
  }
  // "Jan 5, 2024", "5 January 2024", "January 2024"
  m = s.match(/^([a-z]{3,9})\.?\s+(?:(\d{1,2}),?\s+)?(\d{4})$/i);
  if (m) {
    const mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1;
    return mo ? utc(+m[3], mo, +(m[2] ?? 1)) : null;
  }
  m = s.match(/^(\d{1,2})\s+([a-z]{3,9})\.?,?\s+(\d{4})$/i);
  if (m) {
    const mo = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
    return mo ? utc(+m[3], mo, +m[1]) : null;
  }
  return null;
}

/** "05/03/2024" is ambiguous; if any value in the column has a first part over 12 the column is day-first. */
export function detectDateOrder(values: unknown[]): DateOrder {
  for (const v of values) {
    if (typeof v !== 'string') continue;
    const m = v.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-]\d{4}/);
    if (m && +m[1] > 12) return 'dmy';
  }
  return 'mdy';
}

function isEmpty(v: unknown): boolean {
  return v == null || (typeof v === 'string' && v.trim() === '');
}

const THRESHOLD = 0.95;

export function inferType(values: unknown[]): ColType {
  const filled = values.filter((v) => !isEmpty(v));
  if (filled.length === 0) return 'text';
  const sample = filled.length > 2000 ? filled.slice(0, 2000) : filled;
  const order = detectDateOrder(sample);
  const dates = sample.filter((v) => parseDate(v, order) !== null).length;
  if (dates / sample.length >= THRESHOLD) return 'date';
  const nums = sample.filter((v) => parseNumber(v) !== null).length;
  if (nums / sample.length >= THRESHOLD) return 'number';
  const distinct = new Set(filled.map((v) => String(v).trim())).size;
  const avgLen = sample.reduce<number>((n, v) => n + String(v).length, 0) / sample.length;
  // Unique-per-row values (IDs, notes) are text; repeated labels are categories you can filter and group by.
  if ((distinct <= 50 || distinct <= filled.length * 0.2) && avgLen <= 40 && distinct < filled.length) return 'category';
  return 'text';
}

export function convertColumn(values: unknown[], type: ColType): Value[] {
  if (type === 'number') return values.map(parseNumber);
  if (type === 'date') {
    const order = detectDateOrder(values);
    return values.map((v) => parseDate(v, order));
  }
  return values.map((v) => {
    if (isEmpty(v)) return null;
    if (v instanceof Date) return new Date(dateToUtc(v)).toISOString().slice(0, 10);
    return String(v).trim();
  });
}

export function cleanHeaders(headers: unknown[], width: number): string[] {
  const seen = new Map<string, number>();
  const out: string[] = [];
  for (let i = 0; i < width; i++) {
    let name = isEmpty(headers[i]) ? `Column ${i + 1}` : String(headers[i]).trim();
    const n = seen.get(name.toLowerCase()) ?? 0;
    seen.set(name.toLowerCase(), n + 1);
    if (n > 0) name = `${name} (${n + 1})`;
    out.push(name);
  }
  return out;
}

function columnValues(raw: RawTable, i: number): unknown[] {
  return raw.rows.map((r) => r[i]);
}

export function buildDataset(raw: RawTable, overrides: Record<number, ColType> = {}): Dataset {
  const cols: Column[] = [];
  const converted: Value[][] = [];
  raw.headers.forEach((name, i) => {
    const values = columnValues(raw, i);
    const detected = inferType(values);
    const type = overrides[i] ?? detected;
    cols.push({ index: i, name, type, detected });
    converted.push(convertColumn(values, type));
  });
  const rows: Value[][] = raw.rows.map((_, r) => converted.map((c) => c[r]));
  return { name: raw.name, columns: cols, rows, raw };
}

export function setColumnType(ds: Dataset, index: number, type: ColType): Dataset {
  const values = convertColumn(columnValues(ds.raw, index), type);
  const columns = ds.columns.map((c) => (c.index === index ? { ...c, type } : c));
  const rows = ds.rows.map((row, r) => {
    const next = row.slice();
    next[index] = values[r];
    return next;
  });
  return { ...ds, columns, rows };
}
