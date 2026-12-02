import type { ColType, Column, Dataset, RawTable, Value } from './types';

const NUM_RE = /^[-+]?(\d+(\.\d+)?|\.\d+)(e[-+]?\d+)?$/i;
const CODES = 'usd|eur|gbp|jpy|twd|ntd|cny|rmb|hkd|aud|cad|chf|sgd|inr|krw|myr|thb|php|idr|vnd|nzd|zar|brl|mxn|sek|nok|dkk|pln';
const CURRENCY_PREFIX = new RegExp(`^(?:(?:us|nt|hk|a|au|c|ca|nz|s|r|mx)\\$|(?:${CODES})\\b\\s*)`, 'i');
const CURRENCY_SUFFIX = new RegExp(`\\s*\\b(?:${CODES})$`, 'i');
/** Cells that mean "no value" in a number column; they shouldn't turn the column into text. */
const PLACEHOLDER = /^(n\/?a|#n\/a|na|none|null|nil|tbd|unknown|\?)$/i;

/**
 * Parses "1,234.50", "$99", "12%", "(300)" (accounting negative). Rejects "1,5" and zero-padded
 * codes like "00123". With `decimalComma` (European files) it reads "1.234,50" and "12,5" instead.
 */
export function parseNumber(v: unknown, decimalComma = false): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (v == null || typeof v === 'boolean' || v instanceof Date) return null;
  let s = String(v).trim().replace(/−/g, '-');
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  // "NT$1,200", "US$ 99", "USD 1,200", "1.200 EUR": a currency code is not part of the number.
  s = s.replace(CURRENCY_PREFIX, '').replace(CURRENCY_SUFFIX, '');
  s = s.replace(/[$€£¥₩₹%\s]/g, '');
  // Excel's Accounting format writes zero as a dash ("$ -").
  if (/^[-–—]$/.test(s)) return 0;
  // Indian grouping: 1,23,456.00
  if (!decimalComma && /^-?\d{1,2}(,\d{2})+,\d{3}(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  s = decimalComma ? s.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.') : s.replace(/,(?=\d{3}(\D|$))/g, '');
  if (!NUM_RE.test(s)) return null;
  // Zip codes, product codes: keep as text so the leading zero survives.
  if (/^[-+]?0\d/.test(s)) return null;
  const n = Number(s);
  return neg ? -n : n;
}

/**
 * Whether a column writes numbers the European way. "12,5" or "1.234,50" proves it, "12.5" or
 * "1,234.50" disproves it; a column of "1.234" and "999" proves neither, so the file decides
 * (semicolon-separated files come from European spreadsheets).
 */
export function detectDecimalComma(values: unknown[], fileHint = false): boolean {
  let eu = 0;
  let us = 0;
  for (const v of values) {
    if (typeof v !== 'string') continue;
    const s = v.replace(/[^\d.,-]/g, '');
    if (/\d,\d{1,2}$|\d,\d{4,}$|\.\d{3},\d/.test(s)) eu++;
    else if (/\d\.\d{1,2}$|\d\.\d{4,}$|,\d{3}\.\d/.test(s)) us++;
  }
  if (eu > 0 && us === 0) return true;
  return us > 0 ? false : fileHint;
}

export type DateOrder = 'mdy' | 'dmy';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const month = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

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

/** "Fri, " in front of a date carries nothing the date doesn't. */
const WEEKDAY = /^(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+/i;
/**
 * A trailing time: "14:30", "2:30 PM", "10:23:45.123Z", "10:23:45 -0500" (Shopify), "+08:00".
 * The clock time is kept as written: a store's report is about its own days, so an order at
 * 23:00 in New York stays on that day rather than moving to the next one in UTC.
 */
const TIME = /^(.*?)[\sT,]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(?:([ap])\.?m\.?)?\s*(?:Z|UTC|GMT|[+-]\d{2}:?\d{2})?$/i;

export function parseDate(v: unknown, order: DateOrder = 'mdy'): number | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : dateToUtc(v);
  if (typeof v !== 'string') return null;
  // Traditional Chinese Excel: "2024/1/5 下午 03:20:00".
  let s = v
    .trim()
    .replace(WEEKDAY, '')
    .replace(/\s*(上午|下午)\s*(\d{1,2}:\d{2}(?::\d{2})?)$/, (_, ap: string, t: string) => ` ${t} ${ap === '下午' ? 'PM' : 'AM'}`);
  let [h, mi, sec] = [0, 0, 0];
  const t = s.match(TIME);
  if (t) {
    s = t[1].trim();
    [h, mi, sec] = [+t[2], +t[3], +(t[4] ?? 0)];
    if (t[5]) {
      if (h < 1 || h > 12) return null;
      h = (h % 12) + (t[5].toLowerCase() === 'p' ? 12 : 0);
    }
  }
  const at = (y: number, mo: number, d: number) => utc(y, mo, d, h, mi, sec);
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return at(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})$/);
  if (m) {
    const [a, b] = [+m[1], +m[3]];
    // Dots are only ever day-first: 05.03.2024 is 5 March wherever people write it that way.
    const [mo, d] = order === 'mdy' && m[2] !== '.' ? [a, b] : [b, a];
    return at(year(m[4]), mo, d);
  }
  if (t) return null; // the formats below have no day, so a time after them means it isn't a date
  // "2024-01": a monthly report
  m = s.match(/^(\d{4})[-/](\d{1,2})$/);
  if (m) return utc(+m[1], +m[2], 1);
  // "Jan 5, 2024", "January 2024", "Jan-2024"
  m = s.match(/^([a-z]{3,9})\.?[\s-]+(?:(\d{1,2})(?:st|nd|rd|th)?,?\s+)?(\d{4})$/i);
  if (m) return month(m[1]) ? utc(+m[3], month(m[1]), +(m[2] ?? 1)) : null;
  // "5 January 2024", "05-Jan-2024"
  m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3,9})\.?,?[\s-]+(\d{4}|\d{2})$/i);
  if (m) return month(m[2]) ? utc(year(m[3]), month(m[2]), +m[1]) : null;
  // "Jan-24", "Jan '24": Excel's month-year format
  m = s.match(/^([a-z]{3,9})(?:-|\s?')(\d{2})$/i);
  if (m) return month(m[1]) ? utc(2000 + +m[2], month(m[1]), 1) : null;
  return null;
}

/** "24" is 2024 (Excel's own rule: 00–29 → 2000s, 30–99 → 1900s). */
const year = (y: string) => (y.length === 4 ? +y : +y < 30 ? 2000 + +y : 1900 + +y);

/** Time between the earliest and latest date when read one way round. */
function spread(values: unknown[], order: DateOrder): number {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of values) {
    const t = parseDate(v, order);
    if (t === null) continue;
    if (t < lo) lo = t;
    if (t > hi) hi = t;
  }
  return hi - lo;
}

/**
 * "05/03/2024" is ambiguous. One value with a first part over 12 makes the column day-first;
 * one with a second part over 12 makes it month-first. When no value decides (`sure` is false),
 * the reading that keeps the dates closer together wins: a day-first sales log from 1 Jan to
 * 12 Mar read month-first would scatter over the whole year, only ever on days 1 to 12.
 */
export function dateOrderOf(values: unknown[]): { order: DateOrder; sure: boolean } {
  let slashed = false;
  const firsts = new Set<number>();
  const seconds = new Set<number>();
  for (const v of values) {
    if (typeof v !== 'string') continue;
    const m = v.trim().replace(WEEKDAY, '').match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})\b/);
    if (!m) continue;
    slashed = true;
    firsts.add(+m[1]);
    seconds.add(+m[2]);
    if (+m[1] > 12) return { order: 'dmy', sure: true };
    if (+m[2] > 12) return { order: 'mdy', sure: true };
  }
  if (!slashed) return { order: 'mdy', sure: true };
  // A monthly report dated on the 1st: "1/1/2024 … 12/1/2024" (US) or "01/01/2024 … 01/12/2024".
  // The part that never moves from 1 is the day.
  if (seconds.size === 1 && seconds.has(1) && firsts.size > 1) return { order: 'mdy', sure: false };
  if (firsts.size === 1 && firsts.has(1) && seconds.size > 1) return { order: 'dmy', sure: false };
  return { order: spread(values, 'dmy') < spread(values, 'mdy') ? 'dmy' : 'mdy', sure: false };
}

export function detectDateOrder(values: unknown[]): DateOrder {
  return dateOrderOf(values).order;
}

function isEmpty(v: unknown): boolean {
  return v == null || (typeof v === 'string' && v.trim() === '');
}

const THRESHOLD = 0.95;

export function inferType(values: unknown[], decimalCommaHint = false): ColType {
  const filled = values.filter((v) => !isEmpty(v));
  if (filled.length === 0) return 'text';
  const sample = filled.length > 2000 ? filled.slice(0, 2000) : filled;
  // "N/A" in a column of prices is a missing price, not a sign the column is text.
  const real = sample.filter((v) => !(typeof v === 'string' && PLACEHOLDER.test(v.trim())));
  if (real.length && real.length < sample.length) return inferType(real, decimalCommaHint);
  const order = detectDateOrder(sample);
  const dates = sample.filter((v) => parseDate(v, order) !== null).length;
  if (dates / sample.length >= THRESHOLD) return 'date';
  const dc = detectDecimalComma(sample, decimalCommaHint);
  const nums = sample.filter((v) => parseNumber(v, dc) !== null).length;
  if (nums / sample.length >= THRESHOLD) return 'number';
  const distinct = new Set(filled.map((v) => String(v).trim())).size;
  const avgLen = sample.reduce<number>((n, v) => n + String(v).length, 0) / sample.length;
  // Unique-per-row values (IDs, notes) are text; repeated labels are categories you can filter and group by.
  if ((distinct <= 50 || distinct <= filled.length * 0.2) && avgLen <= 40 && distinct < filled.length) return 'category';
  return 'text';
}

export function convertColumn(values: unknown[], type: ColType, decimalCommaHint = false, order?: DateOrder): Value[] {
  if (type === 'number') {
    const dc = detectDecimalComma(values, decimalCommaHint);
    return values.map((v) => parseNumber(v, dc));
  }
  if (type === 'date') {
    const o = order ?? detectDateOrder(values);
    return values.map((v) => parseDate(v, o));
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

function describe(raw: RawTable, index: number, type: ColType, detected: ColType, order?: DateOrder): { col: Column; values: Value[] } {
  const values = columnValues(raw, index);
  const col: Column = { index, name: raw.headers[index], type, detected };
  if (type === 'category' || type === 'text') {
    // Mostly numbers but not quite enough to be read as a number column: say so, or a Revenue
    // column quietly turns into a category and the headline number switches to something else.
    const filled = values.filter((v) => !isEmpty(v) && !(typeof v === 'string' && PLACEHOLDER.test(v.trim())));
    const dc = detectDecimalComma(filled, raw.decimalComma);
    const bad = filled.filter((v) => parseNumber(v, dc) === null);
    if (filled.length >= 5 && bad.length && bad.length <= filled.length * 0.4) col.unreadNumbers = { unread: bad.length, of: filled.length, example: String(bad[0]).trim().slice(0, 30) };
  }
  if (type === 'date') {
    const found = dateOrderOf(values);
    col.dateOrder = order ?? found.order;
    col.orderUnsure = !found.sure;
  }
  return { col, values: convertColumn(values, type, raw.decimalComma, col.dateOrder) };
}

export function buildDataset(raw: RawTable, overrides: Record<number, ColType> = {}): Dataset {
  const cols: Column[] = [];
  const converted: Value[][] = [];
  raw.headers.forEach((_, i) => {
    const detected = inferType(columnValues(raw, i), raw.decimalComma);
    const { col, values } = describe(raw, i, overrides[i] ?? detected, detected);
    cols.push(col);
    converted.push(values);
  });
  const rows: Value[][] = raw.rows.map((_, r) => converted.map((c) => c[r]));
  return { name: raw.name, columns: cols, rows, raw };
}

/** Re-reads one column from the original cells, as another type or with day and month swapped. */
export function setColumnType(ds: Dataset, index: number, type: ColType, order?: DateOrder): Dataset {
  const { col, values } = describe(ds.raw, index, type, ds.columns[index].detected, order);
  const columns = ds.columns.map((c) => (c.index === index ? col : c));
  const rows = ds.rows.map((row, r) => {
    const next = row.slice();
    next[index] = values[r];
    return next;
  });
  return { ...ds, columns, rows };
}
