import Papa from 'papaparse';
import { cleanHeaders } from './infer';
import type { RawTable } from './types';

export const MAX_BYTES = 50 * 1024 * 1024;

export interface ParsedFile {
  /** One table per sheet (CSV files have exactly one). */
  tables: RawTable[];
}

function isBlankRow(r: unknown[]): boolean {
  return r.every((v) => v == null || (typeof v === 'string' && v.trim() === ''));
}

/** First row is the header; ragged rows are padded so every row has one cell per header. */
export function toRawTable(name: string, aoa: unknown[][]): RawTable {
  const rows = aoa.filter((r) => !isBlankRow(r));
  if (rows.length === 0) return { name, headers: [], rows: [] };
  const width = Math.max(...rows.map((r) => r.length));
  const headers = cleanHeaders(rows[0], width);
  const body = rows.slice(1).map((r) => {
    const out = r.slice(0, width);
    while (out.length < width) out.push(null);
    return out;
  });
  return { name, headers, rows: body };
}

export function parseCsvText(name: string, text: string): RawTable {
  const res = Papa.parse<string[]>(text.replace(/^﻿/, ''), { skipEmptyLines: 'greedy' });
  return toRawTable(name, res.data);
}

export async function parseFile(file: File): Promise<ParsedFile> {
  if (file.size > MAX_BYTES) throw new Error(`That file is ${(file.size / 1048576).toFixed(0)} MB. The limit is 50 MB.`);
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'csv' || ext === 'tsv' || ext === 'txt') {
    return { tables: [parseCsvText(file.name, await file.text())] };
  }
  if (ext === 'xlsx' || ext === 'xls' || ext === 'xlsm' || ext === 'ods') {
    const XLSX = await import('xlsx');
    const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true });
    const tables = wb.SheetNames.map((sheet) => {
      const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheet], { header: 1, raw: true, defval: null });
      return toRawTable(wb.SheetNames.length > 1 ? `${file.name} · ${sheet}` : file.name, aoa);
    }).filter((t) => t.headers.length > 0 && t.rows.length > 0);
    return { tables };
  }
  throw new Error('Please choose a .csv, .tsv, .xlsx, .xls or .ods file.');
}
