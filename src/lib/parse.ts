import Papa from 'papaparse';
import { cleanHeaders, dateToUtc, parseDate, parseNumber } from './infer';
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
 * A totals line, not a record: "Total", "Subtotal", "Grand total" anywhere in the row, and the
 * "East Total" / "2024-01 Total" lines Excel's Data → Subtotal and pivot tables write under each
 * group. Those carry only numbers besides the label; a product called "Colgate Total" or a note
 * about "the order total" sits next to dates and names, so that row is a record.
 */
const TOTAL_EXACT = /^(grand\s*|sub-?\s*)?totals?:?$|^(總計|合計|小計|總和):?$/i;
const TOTAL_GROUP = /^.*\S\s+totals?:?$|^.+(總計|合計|小計):?$/i;
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
/** Filled in: a number, or text that isn't blank. */
const isFilled = (v: unknown) => v != null && String(v).trim() !== '';
const isNumberish = (v: unknown) => typeof v === 'number' || (isText(v) && parseNumber(v) !== null);
function isTotalRow(r: unknown[]): boolean {
  if (r.some((v) => isText(v) && TOTAL_EXACT.test(v.trim()))) return true;
  const label = r.findIndex((v) => isText(v) && TOTAL_GROUP.test(v.trim()));
  return label !== -1 && r.every((v, i) => i === label || !isFilled(v) || isNumberish(v));
}

/** "Note: …", "* prices exclude tax", "Source: …": a remark under or inside the data. */
const NOTE_RE = /^(notes?|nb|n\.b\.|source|remarks?|comments?)\b|^\*/i;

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
  const titleRows = rows.slice(0, Math.max(hdr, 0));
  if (hdr > 0) {
    notes.push(`Skipped ${hdr} title line${hdr > 1 ? 's' : ''} above the column headers.`);
    rows = rows.slice(hdr);
  }
  // A loop, not Math.max(...rows): spreading 100k+ rows into one call overflows the stack.
  const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
  const headers = cleanHeaders(rows[0], width);
  const body: unknown[][] = [];
  let totals = 0;
  let repeats = 0;
  const same = (r: unknown[]) => cleanHeaders(r, width).every((h, i) => h === headers[i]);
  for (const r of rows.slice(1)) {
    if (isTotalRow(r)) {
      totals++;
      continue;
    }
    // The header pasted again (two exports put one under the other).
    if (filled(r) > 1 && same(r)) {
      repeats++;
      continue;
    }
    const out = r.slice(0, width);
    while (out.length < width) out.push(null);
    body.push(out);
  }
  // A one-cell line is a heading or a remark ("January", "Note: prices exclude tax") when it is a
  // note, or when its text doesn't fit a column that otherwise holds dates or numbers. A contact
  // with only a name, or an order number with nothing else, is a real record and stays.
  const typed = headers.map((_, j) => {
    const vals = body.filter((r) => filled(r) > 1).slice(0, 2000).map((r) => r[j]).filter(isText);
    return vals.length > 0 && vals.filter((v) => parseDate(v) !== null || parseNumber(v) !== null).length / vals.length >= 0.8;
  });
  const isLabel = (r: unknown[]) => {
    if (headers.length < 3 || filled(r) !== 1) return false;
    const j = r.findIndex(isText);
    if (j === -1) return false;
    const v = (r[j] as string).trim();
    return NOTE_RE.test(v) || (typed[j] && parseDate(v) === null && parseNumber(v) === null);
  };
  const kept = body.filter((r) => !isLabel(r));
  const labels = body.length - kept.length;
  if (repeats > 0) notes.push(`Left out ${repeats} repeated header row${repeats > 1 ? 's' : ''} (the column names appearing again inside the data).`);
  if (labels > 0) notes.push(`Left out ${labels} line${labels > 1 ? 's' : ''} with only a heading or note in one cell (such as “January”).`);
  if (totals > 0) notes.push(`Left out ${totals} “Total” row${totals > 1 ? 's' : ''}, so nothing is counted twice. The dashboard calculates its own totals.`);
  return unpivotMonths({ name, headers, rows: kept, notes }, rows[0], titleRows, name);
}

const MONTH_NAMES = 'january february march april may june july august september october november december'.split(' ');
const THIS_YEAR = new Date().getFullYear();
/** "Jan-99" is 1999, "Jan-24" is 2024: two-digit years up to ten years ahead are this century. */
const fullYear = (y: string) => (y.length === 4 ? Number(y) : Number(y) <= (THIS_YEAR % 100) + 10 ? 2000 + Number(y) : 1900 + Number(y));
const plausibleYear = (y: number) => y >= 1990 && y <= THIS_YEAR + 1;

/** A column heading that names a month: "Jan", "January 2024", "Jan-24", "2024-01", "1月", "2024年1月", or an Excel date. */
export function monthHeading(v: unknown): { month: number; year: number | null } | null {
  if (v instanceof Date && !isNaN(v.getTime())) {
    const d = new Date(dateToUtc(v));
    return { month: d.getUTCMonth(), year: d.getUTCFullYear() };
  }
  if (typeof v !== 'string') return null;
  const t = v.trim().toLowerCase();
  let m = /^([a-z]{3,9})\.?(?:[\s\-/']+(\d{4}|\d{2}))?$/.exec(t);
  if (m) {
    // "Jan", "Sept", "January": a prefix of the full name, at least three letters.
    const name = m[1];
    const i = MONTH_NAMES.findIndex((n) => n.startsWith(name));
    return i === -1 ? null : { month: i, year: m[2] ? fullYear(m[2]) : null };
  }
  m = /^(\d{4})[-/.](\d{1,2})$/.exec(t) ?? /^(\d{4})年(\d{1,2})月$/.exec(t);
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) return { month: Number(m[2]) - 1, year: Number(m[1]) };
  m = /^(\d{1,2})月$/.exec(t);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 12) return { month: Number(m[1]) - 1, year: null };
  return null;
}

/** Years written as years, not as part of a date ("Generated 2025-01-03" is not a report year). */
const yearsIn = (text: string) => [...new Set((text.match(/(?<![\d\-/.])(?:19|20)\d{2}(?![\d]|[-/.]\d)/g) ?? []).map(Number).filter(plausibleYear))];
/** Column headings that hold identifiers, which stay with each row even when they are numbers. */
const ID_COL = /(^|\b|_)(id|no\.?|nbr|num|number|code|sku|zip|postal|phone|ref)$|#|^(store|branch|shop|location|site)$/i;
const YEAR_COL = /^(year|yr|fiscal\s*year|fy|年|年度)$/i;
/** Row labels that name a measure, as in a profit-and-loss sheet (Revenue / Units / Margin % by month). */
const METRIC_RE = /revenue|sales|income|units|qty|quantity|orders|profit|cost|margin|expenses?|spend|budget|customers|visits|sessions|clicks|conversions|rate|%|營收|銷售|數量|成本|毛利|費用/i;

/**
 * A sheet with one column per month (Region, Jan, Feb, Mar …) is turned into one row per month
 * (Region, Month, Value), so the dashboard can draw the trend instead of showing each month as
 * its own unrelated number. Only when at least three headings are consecutive months with numbers
 * under them. Other number columns (a "2024 Total", "Q1", "Annual Budget") are left out: copied
 * onto every month row they would be counted twelve times. A "Year" column dates each row.
 */
function unpivotMonths(raw: RawTable, headerCells: unknown[], titleRows: unknown[][], fileName: string): RawTable {
  const months = raw.headers.map((_, i) => ({ i, m: monthHeading(headerCells[i]) })).filter((x) => x.m !== null) as { i: number; m: { month: number; year: number | null } }[];
  if (months.length < 3 || raw.rows.length === 0) return raw;
  // Consecutive months (a fiscal year may run Jul … Jun, so December can roll over to January).
  for (let k = 1; k < months.length; k++) if (months[k].m.month !== (months[k - 1].m.month + 1) % 12) return raw;
  const cells = raw.rows.flatMap((r) => months.map(({ i }) => r[i])).filter(isFilled);
  if (cells.length === 0 || cells.filter(isNumberish).length / cells.length < 0.8) return raw;

  const notes = raw.notes ?? [];
  const monthIdx = new Set(months.map((x) => x.i));
  const others = raw.headers.map((_, i) => i).filter((i) => !monthIdx.has(i));
  const yearCol = others.find((i) => YEAR_COL.test(raw.headers[i].trim()) && raw.rows.every((r) => !isFilled(r[i]) || plausibleYear(Number(r[i]))));
  const numberCol = (i: number) => {
    const vals = raw.rows.map((r) => r[i]).filter(isFilled);
    return vals.length > 0 && vals.filter(isNumberish).length / vals.length >= 0.8;
  };
  const dropped = others.filter((i) => i !== yearCol && numberCol(i) && !ID_COL.test(raw.headers[i].trim()));
  const keep = others.filter((i) => i !== yearCol && !dropped.includes(i));

  // Years written over the month columns, one per group ("2023" over Oct–Dec, "2024" over Jan–Mar).
  const band = titleRows.length ? titleRows[titleRows.length - 1] : [];
  const bandYear = (i: number) => {
    for (let j = i; j >= 0; j--) {
      const t = String(band[j] ?? '').trim();
      if (/^\d{4}$/.test(t) && plausibleYear(Number(t))) return Number(t);
    }
    return null;
  };
  const useBand = months[0].m.year === null && yearCol === undefined && bandYear(months[0].i) !== null;

  // The year of the first month, when neither the headings nor a Year column say.
  let first = months[0].m.year ?? THIS_YEAR;
  const wraps = months.some((x, k) => k > 0 && x.m.month < months[k - 1].m.month);
  if (months[0].m.year === null && yearCol === undefined) {
    const titleText = titleRows.flat().map(String).join(' ');
    // "FY2024-25" / "FY 2024/25" names both years, so it starts in the first one.
    const fy = /\bFY\s*'?(\d{4}|\d{2})(?:\s*[-/–]\s*(\d{4}|\d{2}))?\b/i.exec(titleText + ' ' + fileName);
    const sources: [string, string][] = [
      [titleText, 'the title'],
      [others.map((i) => raw.headers[i]).join(' '), 'the column names'],
      [fileName, 'the file name'],
    ];
    const found = yearsIn(sources.map((s) => s[0]).join(' '));
    const from = sources.find(([t]) => yearsIn(t).length > 0)?.[1] ?? 'the title';
    if (useBand) {
      notes.push('The years were taken from the row above the month columns.');
    } else if (fy && plausibleYear(fullYear(fy[1]))) {
      // Most fiscal years are named after the year they end in (FY2024 = Jul 2023 – Jun 2024).
      first = fullYear(fy[1]) - (wraps && !fy[2] ? 1 : 0);
      notes.push(`The month columns have no year; ${fy[0].trim()} was read as ${wraps ? `${first}–${first + 1}` : first}.`);
    } else if (found.length === 1) {
      first = found[0];
      notes.push(`The month columns have no year; ${first} was taken from ${from}.`);
    } else {
      notes.push(`The month columns have no year, so they are shown as ${first}.`);
    }
  }
  // Each month's year: from its heading, the band above, or counting on from the first one.
  const yearsFrom = (start: number) => {
    let y = start;
    return months.map(({ i, m }, k) => {
      if (m.year !== null) y = m.year;
      else if (useBand) y = bandYear(i) ?? y;
      else if (k > 0 && m.month < months[k - 1].m.month) y++;
      return y;
    });
  };
  const dateOf = (y: number, k: number) => `${y}-${String(months[k].m.month + 1).padStart(2, '0')}-01`;
  const fixed = yearsFrom(first);

  // Excel month headings are dates; name them as months, not "Mon Jan 01 2024 00:00:00 GMT…".
  const heading = (k: number) => (headerCells[months[k].i] instanceof Date ? `${MONTH_NAMES[months[k].m.month].slice(0, 3).replace(/^./, (c) => c.toUpperCase())} ${fixed[k]}` : raw.headers[months[k].i]);
  const many = dropped.length > 1;
  const leftOut = dropped.length
    ? ` ${dropped.map((i) => `“${raw.headers[i]}”`).join(', ')} ${many ? 'were' : 'was'} left out: ${many ? 'they are' : 'it is'} not one figure per month, and copied onto every month ${many ? 'they' : 'it'} would be counted again and again.`
    : '';

  // A profit-and-loss layout: each row is a different measure (Revenue, Units sold, Margin %).
  // Adding those together means nothing, so each becomes its own column, one row per month.
  const labelCol = keep.length === 1 ? keep[0] : undefined;
  const labels = labelCol === undefined ? [] : raw.rows.map((r) => String(r[labelCol] ?? '').trim());
  if (labelCol !== undefined && yearCol === undefined && new Set(labels).size === labels.length && labels.filter((l) => METRIC_RE.test(l)).length >= 2) {
    const rows = months.map((_, k) => [dateOf(fixed[k], k), ...raw.rows.map((r) => r[months[k].i])]);
    notes.push(`This sheet lists one measure per row and one column per month (${heading(0)} … ${heading(months.length - 1)}); it is shown with one column per measure and one row per month.` + leftOut);
    return { ...raw, headers: cleanHeaders(['Month', ...labels], labels.length + 1), rows, notes };
  }

  const rows: unknown[][] = [];
  for (const r of raw.rows) {
    const ys = yearCol === undefined ? fixed : yearsFrom(Number(r[yearCol]));
    months.forEach(({ i }, k) => {
      if (!isFilled(r[i])) return;
      rows.push([...keep.map((j) => r[j]), dateOf(ys[k], k), r[i]]);
    });
  }
  notes.push(
    `This sheet has one column per month (${heading(0)} … ${heading(months.length - 1)}); it is shown as one row per month so the trend can be drawn.` +
      (yearCol !== undefined ? ` Each row’s year comes from “${raw.headers[yearCol]}”.` : '') +
      leftOut,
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
