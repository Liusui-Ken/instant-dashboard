import Papa from 'papaparse';
import { cleanHeaders, dateToUtc } from './infer';
import type { RawTable } from './types';

export const MAX_BYTES = 50 * 1024 * 1024;

export interface ParsedFile {
  /** One table per sheet (CSV files have exactly one). */
  tables: RawTable[];
}

function isBlankRow(r: unknown[]): boolean {
  return r.every((v) => v == null || (typeof v === 'string' && v.trim() === ''));
}

const filled = (r: unknown[]) => r.filter((v) => !(v == null || (typeof v === 'string' && v.trim() === ''))).length;

/**
 * A totals line, not a record: "Total", "Subtotal", "Grand total", and the "East Total" /
 * "2024-01 Total" lines Excel's Data → Subtotal and pivot tables write under each group.
 */
const TOTAL_RE = /^(.*\S\s+)?(grand\s*|sub-?\s*)?totals?:?$|(總計|合計|小計|總和):?$/i;

/**
 * Exported reports often start with a title block ("Sales report", "Generated on …") above the
 * real header, and end with a "Total" line. The header is the first row that is about as wide as
 * the data; totals rows are left out so the dashboard doesn't count everything twice.
 */
export function toRawTable(name: string, aoa: unknown[][], notes: string[] = []): RawTable {
  let rows = aoa.filter((r) => !isBlankRow(r));
  if (rows.length === 0) return { name, headers: [], rows: [], notes };
  // A title line fills one or two cells; a header (even one with a few unnamed columns) fills
  // more than half of them.
  const widest = Math.max(...rows.slice(0, 30).map(filled));
  const hdr = rows.slice(0, 15).findIndex((r) => filled(r) > Math.max(1, Math.floor(widest / 2)));
  const title = rows.slice(0, Math.max(hdr, 0)).flat().map(String).join(' ') + ' ' + name;
  if (hdr > 0) {
    notes.push(`Skipped ${hdr} title line${hdr > 1 ? 's' : ''} above the column headers.`);
    rows = rows.slice(hdr);
  }
  // A loop, not Math.max(...rows): spreading 100k+ rows into one call overflows the stack.
  const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
  const headers = cleanHeaders(rows[0], width);
  const kept: unknown[][] = [];
  let totals = 0;
  let repeats = 0;
  let labels = 0;
  const same = (r: unknown[]) => cleanHeaders(r, width).every((h, i) => h === headers[i]);
  // A one-cell line of text in a wide table ("January", "Note: prices exclude tax") is a heading
  // or a remark, not a record; counting it adds a row and turns the date column into text.
  const label = (r: unknown[]) => headers.length >= 3 && filled(r) === 1 && r.some((v) => typeof v === 'string' && v.trim() !== '' && !/^[-+(]?[\d$€£¥]/.test(v.trim()));
  for (const r of rows.slice(1)) {
    if (r.some((v) => typeof v === 'string' && TOTAL_RE.test(v.trim()))) {
      totals++;
      continue;
    }
    // The header pasted again (two exports put one under the other).
    if (filled(r) > 1 && same(r)) {
      repeats++;
      continue;
    }
    if (label(r)) {
      labels++;
      continue;
    }
    const out = r.slice(0, width);
    while (out.length < width) out.push(null);
    kept.push(out);
  }
  if (repeats > 0) notes.push(`Left out ${repeats} repeated header row${repeats > 1 ? 's' : ''} (the column names appearing again inside the data).`);
  if (labels > 0) notes.push(`Left out ${labels} line${labels > 1 ? 's' : ''} with only a heading or note in one cell (such as “January”).`);
  if (totals > 0) notes.push(`Left out ${totals} “Total” row${totals > 1 ? 's' : ''}, so nothing is counted twice. The dashboard calculates its own totals.`);
  return unpivotMonths({ name, headers, rows: kept, notes }, rows[0], title);
}

const MONTH_NAMES = 'january february march april may june july august september october november december'.split(' ');
const THIS_YEAR = new Date().getFullYear();

/** A column heading that names a month: "Jan", "January 2024", "Jan-24", "2024-01", "1月", "2024年1月", or an Excel date. */
export function monthHeading(v: unknown): { month: number; year: number | null } | null {
  if (v instanceof Date && !isNaN(v.getTime())) {
    const d = new Date(dateToUtc(v));
    return { month: d.getUTCMonth(), year: d.getUTCFullYear() };
  }
  if (typeof v !== 'string') return null;
  const t = v.trim().toLowerCase();
  const fixYear = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
  let m = /^([a-z]{3,9})\.?(?:[\s\-/']+(\d{4}|\d{2}))?$/.exec(t);
  if (m) {
    // "Jan", "Sept", "January": a prefix of the full name, at least three letters.
    const name = m[1];
    const i = MONTH_NAMES.findIndex((n) => n.startsWith(name));
    return i === -1 ? null : { month: i, year: m[2] ? fixYear(m[2]) : null };
  }
  m = /^(\d{4})[-/.](\d{1,2})$/.exec(t) ?? /^(\d{4})年(\d{1,2})月$/.exec(t);
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) return { month: Number(m[2]) - 1, year: Number(m[1]) };
  m = /^(\d{1,2})月$/.exec(t);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 12) return { month: Number(m[1]) - 1, year: null };
  return null;
}

const TOTAL_COL = /^(grand\s*)?totals?$|^(sum|ytd|year\s*to\s*date|full\s*year|annual)$|^(總計|合計|小計|全年)$/i;

/**
 * A sheet with one column per month (Region, Jan, Feb, Mar …) is turned into one row per month
 * (Region, Month, Value), so the dashboard can draw the trend instead of showing each month as
 * its own unrelated number. Only when at least three headings are consecutive months with numbers
 * under them; a "Total" column next to them is dropped, since it would count everything twice.
 */
function unpivotMonths(raw: RawTable, headerCells: unknown[], title: string): RawTable {
  const months = raw.headers.map((_, i) => ({ i, m: monthHeading(headerCells[i]) })).filter((x) => x.m !== null) as { i: number; m: { month: number; year: number | null } }[];
  if (months.length < 3 || raw.rows.length === 0) return raw;
  // Consecutive months (a fiscal year may run Jul … Jun, so December can roll over to January).
  for (let k = 1; k < months.length; k++) if (months[k].m.month !== (months[k - 1].m.month + 1) % 12) return raw;
  const cells = raw.rows.flatMap((r) => months.map(({ i }) => r[i])).filter((v) => v != null && String(v).trim() !== '');
  const numeric = cells.filter((v) => typeof v === 'number' || /^[-+(]?[$€£¥]?\s*[\d.,]+\)?%?$/.test(String(v).trim())).length;
  if (cells.length === 0 || numeric / cells.length < 0.8) return raw;

  const notes = raw.notes ?? [];
  let first = months[0].m.year;
  if (first === null) {
    const found = [...new Set(title.match(/(?<!\d)(?:19|20)\d{2}(?!\d)/g) ?? [])];
    first = found.length === 1 ? Number(found[0]) : THIS_YEAR;
    notes.push(found.length === 1 ? `The month columns have no year; ${first} was taken from the title.` : `The month columns have no year, so they are shown as ${first}.`);
  }
  // Each month's date, rolling over into the next year after December.
  let y: number = first;
  const dates = months.map(({ m }, k) => {
    if (m.year !== null) y = m.year;
    else if (k > 0 && m.month < months[k - 1].m.month) y++;
    return `${y}-${String(m.month + 1).padStart(2, '0')}-01`;
  });
  // Excel month headings are dates; name them as months, not "Mon Jan 01 2024 00:00:00 GMT…".
  const heading = (k: number) => (headerCells[months[k].i] instanceof Date ? `${MONTH_NAMES[months[k].m.month].slice(0, 3).replace(/^./, (c) => c.toUpperCase())} ${dates[k].slice(0, 4)}` : raw.headers[months[k].i]);
  const monthIdx = new Set(months.map((x) => x.i));
  const dropped = raw.headers.map((h, i) => (!monthIdx.has(i) && TOTAL_COL.test(h.trim()) ? i : -1)).filter((i) => i >= 0);
  const keep = raw.headers.map((_, i) => i).filter((i) => !monthIdx.has(i) && !dropped.includes(i));
  const rows: unknown[][] = [];
  for (const r of raw.rows) {
    months.forEach(({ i }, k) => {
      if (r[i] == null || String(r[i]).trim() === '') return;
      rows.push([...keep.map((j) => r[j]), dates[k], r[i]]);
    });
  }
  notes.push(
    `This sheet has one column per month (${heading(0)} … ${heading(months.length - 1)}); it is shown as one row per month so the trend can be drawn.` +
      (dropped.length ? ` The ${dropped.map((i) => `“${raw.headers[i]}”`).join(', ')} column was left out, so nothing is counted twice.` : ''),
  );
  const headers = cleanHeaders([...keep.map((j) => raw.headers[j]), 'Month', 'Value'], keep.length + 2);
  return { ...raw, headers, rows, notes };
}

export function parseCsvText(name: string, text: string, notes: string[] = []): RawTable {
  text = text.replace(/^﻿/, '');
  // Excel writes "sep=;" as the first line to say which separator the file uses.
  const sep = text.match(/^sep=(.)\r?\n/);
  if (sep) text = text.slice(sep[0].length);
  const res = Papa.parse<string[]>(text, { skipEmptyLines: 'greedy', delimiter: sep?.[1] ?? '' });
  return { ...toRawTable(name, res.data, notes), decimalComma: res.meta.delimiter === ';' };
}

/** Share of non-ASCII bytes that sit next to another one: high for Chinese, near zero for "Café". */
function pairedHighBytes(b: Uint8Array): number {
  let high = 0;
  let paired = 0;
  for (let i = 0; i < b.length; i++) {
    if (b[i] < 0x80) continue;
    high++;
    if ((i > 0 && b[i - 1] >= 0x80) || (i + 1 < b.length && b[i + 1] >= 0x80)) paired++;
  }
  return high ? paired / high : 0;
}

/**
 * Text files aren't always UTF-8: Excel on Windows saves "CSV" in the computer's own code page
 * (Western European, or Big5 on Traditional Chinese Windows) and "Unicode text" as UTF-16.
 */
export function decodeText(bytes: Uint8Array, notes: string[] = []): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    /* not UTF-8: try the encodings Windows Excel saves CSV in */
  }
  if (pairedHighBytes(bytes) > 0.6) {
    try {
      const text = new TextDecoder('big5', { fatal: true }).decode(bytes);
      notes.push('This file isn’t UTF-8, so it was read as Traditional Chinese (Big5). If letters look wrong, save it from Excel as “CSV UTF-8”.');
      return text;
    } catch {
      /* not Big5 either */
    }
  }
  notes.push('This file isn’t UTF-8, so it was read as Windows Western text. If letters look wrong, save it from Excel as “CSV UTF-8”.');
  return new TextDecoder('windows-1252').decode(bytes);
}

export async function parseFile(file: File): Promise<ParsedFile> {
  if (file.size > MAX_BYTES) throw new Error(`That file is ${(file.size / 1048576).toFixed(0)} MB. The limit is 50 MB.`);
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'csv' || ext === 'tsv' || ext === 'txt') {
    const notes: string[] = [];
    const text = decodeText(new Uint8Array(await file.arrayBuffer()), notes);
    return { tables: [parseCsvText(file.name, text, notes)] };
  }
  if (ext === 'xlsx' || ext === 'xls' || ext === 'xlsm' || ext === 'ods') {
    const XLSX = await import('xlsx');
    // sheetStubs keeps formula cells that have no saved result, so they can be reported below.
    const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true, sheetStubs: true });
    const tables = wb.SheetNames.map((sheet) => {
      const ws = wb.Sheets[sheet];
      // A category typed once and merged down over its rows ("East" over 10 rows) belongs to every
      // one of them; otherwise all but the first read as "(blank)". Only merges down one column:
      // a title merged across the top must stay a one-cell title line.
      let unmerged = 0;
      for (const m of ws['!merges'] ?? []) {
        if (m.s.c !== m.e.c || m.s.r === m.e.r) continue;
        const top = ws[XLSX.utils.encode_cell(m.s)];
        if (!top) continue;
        for (let r = m.s.r + 1; r <= m.e.r; r++) {
          ws[XLSX.utils.encode_cell({ r, c: m.s.c })] = { ...top };
          unmerged++;
        }
      }
      const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null });
      // Formulas saved without their results (common in files written by other programs) read as
      // empty cells; say so, or a whole Revenue column quietly disappears.
      const cols = new Set<string>();
      for (const [ref, cell] of Object.entries(ws)) {
        if (!ref.startsWith('!') && cell?.f && (cell.v === undefined || cell.t === 'z')) cols.add(XLSX.utils.encode_col(XLSX.utils.decode_cell(ref).c));
      }
      const notes = cols.size
        ? [`Column ${[...cols].join(', ')} has formulas saved without their results, so those cells look empty here. Open the file in Excel, save it, and open it again.`]
        : [];
      if (unmerged) notes.push(`Filled ${unmerged} merged cell${unmerged > 1 ? 's' : ''} with the value they were merged with, so every row keeps its category.`);
      return toRawTable(wb.SheetNames.length > 1 ? `${file.name} · ${sheet}` : file.name, aoa, notes);
    }).filter((t) => t.headers.length > 0 && t.rows.length > 0);
    return { tables };
  }
  throw new Error('Please choose a .csv, .tsv, .xlsx, .xls or .ods file.');
}
