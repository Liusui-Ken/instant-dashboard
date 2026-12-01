import { useEffect, useMemo, useRef } from 'react';
import { aggregate, categoryKey } from '../lib/aggregate';
import { formatCell, formatNumber } from '../lib/format';
import type { ColType, Dataset } from '../lib/types';

const TYPES: { id: ColType; label: string }[] = [
  { id: 'number', label: 'Number' },
  { id: 'date', label: 'Date' },
  { id: 'category', label: 'Category' },
  { id: 'text', label: 'Text' },
];

interface Props {
  ds: Dataset;
  onType: (index: number, type: ColType, order?: 'mdy' | 'dmy') => void;
  onClose: () => void;
}

export function ColumnsPanel({ ds, onType, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const stats = useMemo(
    () =>
      ds.columns.map((c) => {
        const vals = ds.rows.map((r) => r[c.index]);
        const blanks = vals.filter((v) => v === null).length;
        if (c.type === 'number') {
          return `${formatNumber(aggregate(vals, 'min'))} to ${formatNumber(aggregate(vals, 'max'))}`;
        }
        if (c.type === 'date') {
          const lo = aggregate(vals, 'min');
          const hi = aggregate(vals, 'max');
          return lo === null || hi === null ? 'no valid dates' : `${formatCell(lo, 'date')} to ${formatCell(hi, 'date')}`;
        }
        const distinct = new Set(vals.filter((v) => v !== null).map(categoryKey)).size;
        return `${distinct.toLocaleString('en-US')} distinct${blanks ? ` · ${blanks.toLocaleString('en-US')} blank` : ''}`;
      }),
    [ds],
  );

  const unreadable = (i: number) => {
    const raw = ds.raw.rows.filter((r) => r[i] != null && String(r[i]).trim() !== '').length;
    const ok = ds.rows.filter((r) => r[i] !== null).length;
    return raw - ok;
  };

  return (
    <dialog ref={ref} className="panel" onClose={onClose} onClick={(e) => e.target === ref.current && ref.current.close()}>
      <div className="panel-body">
        <header className="panel-head">
          <div>
            <h2>Columns</h2>
            <p className="sub">Types are detected automatically. Change one if it looks wrong — charts update instantly.</p>
          </div>
          <button className="icon-btn" onClick={() => ref.current?.close()} aria-label="Close">
            ✕
          </button>
        </header>
        <ul className="col-list">
          {ds.columns.map((c, i) => {
            const bad = c.type === 'number' || c.type === 'date' ? unreadable(c.index) : 0;
            return (
              <li key={c.index}>
                <div className="col-name">
                  <strong>{c.name}</strong>
                  <span className="sub">
                    {stats[i]}
                    {bad > 0 && <span className="warn"> · {bad.toLocaleString('en-US')} cells could not be read as {c.type}</span>}
                  </span>
                </div>
                {c.type === 'date' && c.orderUnsure && (
                  <select value={c.dateOrder} onChange={(e) => onType(c.index, 'date', e.target.value as 'mdy' | 'dmy')} aria-label={`Date order of ${c.name}`}>
                    <option value="mdy">Month/day</option>
                    <option value="dmy">Day/month</option>
                  </select>
                )}
                <select value={c.type} onChange={(e) => onType(c.index, e.target.value as ColType)} aria-label={`Type of ${c.name}`}>
                  {TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                      {t.id === c.detected ? ' (detected)' : ''}
                    </option>
                  ))}
                </select>
              </li>
            );
          })}
        </ul>
      </div>
    </dialog>
  );
}
