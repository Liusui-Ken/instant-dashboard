import { useMemo, useState } from 'react';
import { downloadBlob, slug, toCsv, toXlsx } from '../lib/export';
import { formatCell } from '../lib/format';
import type { Column, Value } from '../lib/types';

const PAGE = 25;

interface Props {
  name: string;
  columns: Column[];
  rows: Value[][];
}

export function DataTable({ name, columns, rows }: Props) {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ col: number; dir: 1 | -1 } | null>(null);
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);

  const view = useMemo(() => {
    const s = q.trim().toLowerCase();
    let out = s ? rows.filter((r) => columns.some((c) => formatCell(r[c.index], c.type).toLowerCase().includes(s))) : rows;
    if (sort) {
      const { col, dir } = sort;
      out = [...out].sort((a, b) => {
        const x = a[col];
        const y = b[col];
        if (x === null) return 1; // blanks last either way
        if (y === null) return -1;
        return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * dir;
      });
    }
    return out;
  }, [rows, columns, q, sort]);

  const pages = Math.max(1, Math.ceil(view.length / PAGE));
  const p = Math.min(page, pages - 1);
  const slice = view.slice(p * PAGE, p * PAGE + PAGE);

  const sortBy = (col: number) => {
    setSort((s) => (s?.col !== col ? { col, dir: 1 } : s.dir === 1 ? { col, dir: -1 } : null));
    setPage(0);
  };

  const exportCsv = () => downloadBlob(new Blob([toCsv(columns, view)], { type: 'text/csv;charset=utf-8' }), `${slug(name)}-filtered.csv`);
  const exportXlsx = async () => {
    setBusy(true);
    try {
      downloadBlob(await toXlsx(columns, view), `${slug(name)}-filtered.xlsx`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card wide">
      <header className="card-head">
        <div className="card-title">
          <h3>Rows</h3>
          <p className="sub">
            {view.length.toLocaleString('en-US')} rows{q ? ' match your search' : ''} · exports include exactly these rows
          </p>
        </div>
        <div className="card-actions">
          <input
            className="search"
            type="search"
            placeholder="Search rows…"
            aria-label="Search rows"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(0);
            }}
          />
          <button className="btn" onClick={exportCsv} disabled={!view.length}>
            CSV
          </button>
          <button className="btn" onClick={exportXlsx} disabled={!view.length || busy}>
            {busy ? 'Saving…' : 'Excel'}
          </button>
        </div>
      </header>
      <div className="grid-wrap">
        <table className="grid">
          <thead>
            <tr>
              {columns.map((c) => (
                <th
                  key={c.index}
                  className={c.type === 'number' ? 'num' : undefined}
                  aria-sort={sort?.col === c.index ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}
                >
                  <button onClick={() => sortBy(c.index)}>
                    {c.name}
                    <span className="sort" aria-hidden="true">
                      {sort?.col === c.index ? (sort.dir === 1 ? '▲' : '▼') : ''}
                    </span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {slice.map((r, i) => (
              <tr key={p * PAGE + i}>
                {columns.map((c) => (
                  <td key={c.index} className={c.type === 'number' ? 'num' : undefined}>
                    {formatCell(r[c.index], c.type)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {slice.length === 0 && <div className="empty">No rows to show.</div>}
      </div>
      <footer className="pager">
        <button className="btn" onClick={() => setPage(p - 1)} disabled={p === 0}>
          Previous
        </button>
        <span>
          Page {p + 1} of {pages}
        </span>
        <button className="btn" onClick={() => setPage(p + 1)} disabled={p >= pages - 1}>
          Next
        </button>
      </footer>
    </section>
  );
}
