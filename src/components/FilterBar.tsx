import { DAY } from '../lib/aggregate';
import { formatDate, isoDate } from '../lib/format';
import type { Column, Filters } from '../lib/types';
import { MultiSelect } from './MultiSelect';

export type Preset = 'all' | '30d' | '90d' | '12m' | 'ytd' | 'custom';

export const PRESETS: { id: Preset; label: string }[] = [
  { id: 'all', label: 'All time' },
  { id: '30d', label: 'Last 30 days' },
  { id: '90d', label: 'Last 90 days' },
  { id: '12m', label: 'Last 12 months' },
  { id: 'ytd', label: 'Year to date' },
  { id: 'custom', label: 'Custom range…' },
];

/**
 * Presets count back from the last date *in the data*, not from today:
 * a report exported last year would otherwise show "Last 30 days" as empty.
 */
export function presetRange(p: Preset, extent: [number, number]): [number, number] | null {
  const end = Math.floor(extent[1] / DAY) * DAY + DAY;
  const y = new Date(extent[1]).getUTCFullYear();
  switch (p) {
    case '30d':
      return [end - 30 * DAY, end];
    case '90d':
      return [end - 90 * DAY, end];
    case '12m': {
      // Calendar months, not 365 days: a leap year would otherwise lose its first day.
      const e = new Date(end);
      return [Date.UTC(e.getUTCFullYear() - 1, e.getUTCMonth(), e.getUTCDate()), end];
    }
    case 'ytd':
      return [Date.UTC(y, 0, 1), end];
    default:
      return null;
  }
}

interface Props {
  dateCol: Column | null;
  /** Every date column; with more than one (order date, ship date) the viewer picks which one counts. */
  dateCols: Column[];
  onDateCol: (index: number) => void;
  extent: [number, number] | null;
  preset: Preset;
  onPreset: (p: Preset) => void;
  filters: Filters;
  onFilters: (f: Filters) => void;
  dims: { col: Column; options: string[] }[];
  shown: number;
  total: number;
}

const toInput = (t: number) => isoDate(t).slice(0, 10);
const fromInput = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

export function FilterBar({ dateCol, dateCols, onDateCol, extent, preset, onPreset, filters, onFilters, dims, shown, total }: Props) {
  const active = filters.range !== null || Object.values(filters.cats).some((v) => v.length);
  const range = filters.range;
  return (
    <div className="filters" role="toolbar" aria-label="Filters">
      {/* The column picker stays even when the chosen column has no dates, so it can be switched back. */}
      {dateCol && (extent || dateCols.length > 1) && (
        <div className="date-filter">
          {dateCols.length > 1 && (
            <label className="chip select-chip">
              <span className="chip-label">Dates by</span>
              <select value={dateCol.index} onChange={(e) => onDateCol(Number(e.target.value))} aria-label="Date column">
                {dateCols.map((c) => (
                  <option key={c.index} value={c.index}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {extent ? (
            <label className="chip select-chip">
              <span className="chip-label">{dateCol.name}</span>
              <select value={preset} onChange={(e) => onPreset(e.target.value as Preset)} aria-label="Date range">
                {PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <span className="chip-label">No dates in “{dateCol.name}”</span>
          )}
          {preset === 'custom' && range && extent && (
            <span className="custom-range">
              <input
                type="date"
                aria-label="From"
                value={toInput(range[0])}
                min={toInput(extent[0])}
                max={toInput(range[1] - DAY)}
                onChange={(e) => e.target.value && onFilters({ ...filters, range: [fromInput(e.target.value), range[1]] })}
              />
              <span aria-hidden="true">–</span>
              <input
                type="date"
                aria-label="To"
                value={toInput(range[1] - DAY)}
                min={toInput(range[0])}
                max={toInput(extent[1])}
                onChange={(e) => e.target.value && onFilters({ ...filters, range: [range[0], fromInput(e.target.value) + DAY] })}
              />
            </span>
          )}
        </div>
      )}
      {dims.map(({ col, options }) => (
        <MultiSelect
          key={col.index}
          label={col.name}
          options={options}
          selected={filters.cats[col.index] ?? []}
          onChange={(vals) => onFilters({ ...filters, cats: { ...filters.cats, [col.index]: vals } })}
        />
      ))}
      {active && (
        <button
          className="link"
          onClick={() => {
            onPreset('all');
            onFilters({ range: null, cats: {} });
          }}
        >
          Clear filters
        </button>
      )}
      <span className="row-count" aria-live="polite">
        {shown === total ? `${total.toLocaleString('en-US')} rows` : `${shown.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} rows`}
        {range && dateCol ? ` · ${formatDate(range[0])} – ${formatDate(range[1] - DAY)}` : ''}
      </span>
    </div>
  );
}
