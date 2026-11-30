import { useRef, useState, type ReactNode } from 'react';
import { EChart, type ChartInstance } from './EChart';
import type { TableData } from '../lib/charts';
import { downloadDataUrl, slug } from '../lib/export';

interface Props {
  title: string;
  subtitle?: string;
  option: object;
  height: number;
  table: TableData;
  wide?: boolean;
  controls?: ReactNode;
  empty?: string | null;
}

export function ChartCard({ title, subtitle, option, height, table, wide, controls, empty }: Props) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const chart = useRef<ChartInstance | null>(null);

  const png = () => {
    const c = chart.current;
    if (!c) return;
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim();
    downloadDataUrl(c.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: bg }), `${slug(title)}.png`);
  };

  return (
    <section className={`card${wide ? ' wide' : ''}`}>
      <header className="card-head">
        <div className="card-title">
          <h3>{title}</h3>
          {subtitle && <p className="sub">{subtitle}</p>}
        </div>
        <div className="card-actions">
          <div className="seg" role="group" aria-label="View">
            <button aria-pressed={view === 'chart'} onClick={() => setView('chart')}>
              Chart
            </button>
            <button aria-pressed={view === 'table'} onClick={() => setView('table')}>
              Table
            </button>
          </div>
          <button className="icon-btn" onClick={png} disabled={view !== 'chart' || !!empty} title="Download as PNG" aria-label="Download chart as PNG">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path d="M12 3v12m0 0-4.5-4.5M12 15l4.5-4.5M4 17v2.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </header>
      {controls && <div className="card-controls">{controls}</div>}
      {empty ? (
        <div className="empty" style={{ height: Math.min(height, 220) }}>
          {empty}
        </div>
      ) : view === 'chart' ? (
        <EChart option={option} height={height} label={`${title}. Switch to Table for the values.`} onInstance={(c) => (chart.current = c)} />
      ) : (
        <div className="mini-table" style={{ maxHeight: Math.max(height, 240) }}>
          <table>
            <thead>
              <tr>
                {table.headers.map((h, i) => (
                  <th key={i} className={i > 0 ? 'num' : undefined}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((c, j) => (
                    <td key={j} className={j > 0 ? 'num' : undefined}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
