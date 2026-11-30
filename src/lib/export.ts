import type { Column, Value } from './types';
import { isoDate } from './format';

/**
 * Text that starts with = + - @ is run as a formula when the CSV is opened in Excel
 * ("CSV injection"). Prefix it with a quote so a cell like "=HYPERLINK(...)" stays text.
 */
function safeText(s: string): string {
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

function csvField(s: string): string {
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(columns: Column[], rows: Value[][]): string {
  const lines = [columns.map((c) => csvField(c.name)).join(',')];
  for (const row of rows) {
    lines.push(
      columns
        .map((c) => {
          const v = row[c.index];
          if (v === null) return '';
          if (c.type === 'date' && typeof v === 'number') return isoDate(v);
          if (typeof v === 'number') return String(v);
          return csvField(safeText(v));
        })
        .join(','),
    );
  }
  // BOM so Excel opens UTF-8 (accents, CJK) correctly.
  return '﻿' + lines.join('\r\n');
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export async function toXlsx(columns: Column[], rows: Value[][]): Promise<Blob> {
  const XLSX = await import('xlsx');
  const aoa: unknown[][] = [columns.map((c) => c.name)];
  for (const row of rows) {
    aoa.push(
      columns.map((c) => {
        const v = row[c.index];
        if (c.type === 'date' && typeof v === 'number') {
          const d = new Date(v);
          // SheetJS writes Dates from local wall-clock time; rebuild it from the UTC parts we store.
          return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds());
        }
        return v;
      }),
    );
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true, dateNF: 'yyyy-mm-dd' });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export function slug(name: string): string {
  return name.replace(/\.[^.]+$/, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'data';
}
