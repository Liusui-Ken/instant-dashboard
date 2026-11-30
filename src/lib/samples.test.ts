import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { buildDataset } from './infer';
import { pickDateColumn, pickDimensions, pickMeasures } from './aggregate';
import { parseCsvText, toRawTable } from './parse';

// The demo files are the first thing a prospective client clicks. If detection picks
// the wrong columns there, the dashboard looks broken in the one place it must not.
describe('bundled demo files', () => {
  it('sales CSV: dates, filterable categories, money measures; Order ID is not a category', () => {
    const ds = buildDataset(parseCsvText('sales.csv', readFileSync('public/samples/sales-2024-2025.csv', 'utf8')));
    const type = (n: string) => ds.columns.find((c) => c.name === n)!.type;
    expect(type('Order Date')).toBe('date');
    expect(type('Order ID')).toBe('text');
    expect(type('Region')).toBe('category');
    expect(type('Product')).toBe('category');
    expect(pickDateColumn(ds)!.name).toBe('Order Date');
    expect(pickMeasures(ds).map((c) => c.name)).toEqual(['Revenue', 'Profit', 'Units']);
    expect(pickDimensions(ds).map((c) => c.name)).toEqual(['Region', 'Channel']);
  });
  it('marketing workbook: both sheets load and Excel dates keep their calendar day', () => {
    const wb = XLSX.read(readFileSync('public/samples/marketing-campaigns.xlsx'), { cellDates: true });
    expect(wb.SheetNames).toEqual(['Daily Performance', 'Budgets']);
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Daily Performance'], { header: 1, raw: true, defval: null });
    const ds = buildDataset(toRawTable('m', aoa));
    expect(ds.columns[0].type).toBe('date');
    expect(ds.rows[0][0]).toBe(Date.UTC(2025, 6, 1));
  });
});

describe('Excel export', () => {
  it('writes real Excel dates on the same calendar day, and numbers as numbers', async () => {
    const { toXlsx } = await import('./export');
    const ds = buildDataset(parseCsvText('t.csv', 'Day,Amount\n2024-03-05,12.5\n2024-12-31,-3'));
    const blob = await toXlsx(ds.columns, ds.rows);
    const wb = XLSX.read(new Uint8Array(await blob.arrayBuffer()), { cellDates: true });
    const ws = wb.Sheets.Data;
    expect(ws.A2.t).toBe('d'); // a date cell, so the client can filter/sort it in Excel
    const back = buildDataset(toRawTable('x', XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null })));
    expect(back.rows).toEqual(ds.rows);
  });
});
