import type { ColType, Grain, Value } from './types';

const full = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

export function formatNumber(n: number | null): string {
  if (n === null) return '—';
  return Math.abs(n) >= 10_000 ? compact.format(n) : full.format(n);
}

export function formatFull(n: number | null): string {
  return n === null ? '—' : full.format(n);
}

export function formatPercent(n: number): string {
  const s = (Math.abs(n) * 100).toFixed(Math.abs(n) < 0.1 ? 1 : 0);
  return `${n >= 0 ? '+' : '−'}${s}%`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDate(t: number, grain: Grain = 'day'): string {
  const d = new Date(t);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  switch (grain) {
    case 'year':
      return String(y);
    case 'quarter':
      return `Q${Math.floor(m / 3) + 1} ${y}`;
    case 'month':
      return `${MONTHS[m]} ${y}`;
    case 'week':
      return `Week of ${MONTHS[m]} ${d.getUTCDate()}, ${y}`;
    default:
      return `${MONTHS[m]} ${d.getUTCDate()}, ${y}`;
  }
}

/** Short axis label. */
export function formatAxisDate(t: number, grain: Grain): string {
  const d = new Date(t);
  const m = MONTHS[d.getUTCMonth()];
  if (grain === 'day' || grain === 'week') return `${m} ${d.getUTCDate()}`;
  if (grain === 'month') return `${m} ${String(d.getUTCFullYear()).slice(2)}`;
  return formatDate(t, grain);
}

export function isoDate(t: number): string {
  const s = new Date(t).toISOString();
  return s.endsWith('T00:00:00.000Z') ? s.slice(0, 10) : s.slice(0, 19).replace('T', ' ');
}

export function formatCell(v: Value, type: ColType): string {
  if (v === null) return '';
  if (type === 'date' && typeof v === 'number') return isoDate(v);
  if (type === 'number' && typeof v === 'number') return full.format(v);
  return String(v);
}

export const AGG_LABEL: Record<string, string> = {
  sum: 'Total',
  avg: 'Average',
  count: 'Count',
  min: 'Min',
  max: 'Max',
};
