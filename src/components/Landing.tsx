import { useRef, useState } from 'react';

export interface Sample {
  file: string;
  title: string;
  detail: string;
  kind: 'CSV' | 'Excel';
}

export const SAMPLES: Sample[] = [
  { file: 'sales-2024-2025.csv', title: 'Online store sales', detail: '4,834 orders · 2 years · 12 columns', kind: 'CSV' },
  { file: 'marketing-campaigns.xlsx', title: 'Marketing campaigns', detail: 'Daily ad performance · 2 sheets', kind: 'Excel' },
];

interface Props {
  onFile: (f: File) => void;
  onLink: (link: string) => void;
  onSample: (s: Sample) => void;
  busy: boolean;
  error: string | null;
}

export function Landing({ onFile, onLink, onSample, busy, error }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [link, setLink] = useState('');

  return (
    <main className="landing">
      <section className="hero">
        <h1>Drop a spreadsheet. Get a dashboard.</h1>
        <p className="lead">
          CSV or Excel in, charts, filters and clean exports out — in seconds. Your file is read on your own device and is never
          uploaded anywhere.
        </p>
      </section>

      <div
        className={`drop${over ? ' over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const f = e.dataTransfer.files[0];
          if (f) onFile(f);
        }}
      >
        <svg viewBox="0 0 24 24" width="32" height="32" aria-hidden="true">
          <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <p className="drop-title">{busy ? 'Reading your file…' : 'Drag a file here'}</p>
        <p className="sub">.csv · .xlsx · .xls · .ods — up to 50 MB</p>
        <button className="btn primary" onClick={() => input.current?.click()} disabled={busy}>
          Choose a file
        </button>
        <input
          ref={input}
          type="file"
          hidden
          accept=".csv,.tsv,.txt,.xlsx,.xls,.xlsm,.ods"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onFile(f);
            e.target.value = '';
          }}
        />
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>

      <form
        className="link-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (link.trim()) onLink(link.trim());
        }}
      >
        <label htmlFor="link">Or open a link</label>
        <div className="link-row">
          <input id="link" type="url" placeholder="Google Sheet, or a link to a .csv / .xlsx file" value={link} onChange={(e) => setLink(e.target.value)} />
          <button className="btn" type="submit" disabled={busy || !link.trim()}>
            Open
          </button>
        </div>
        <p className="sub">Bookmark the dashboard once it opens: it loads the latest data from the link every time.</p>
      </form>

      <section className="samples" aria-labelledby="samples-h">
        <h2 id="samples-h">No file handy? Try a sample</h2>
        <div className="sample-grid">
          {SAMPLES.map((s) => (
            <button key={s.file} className="sample" onClick={() => onSample(s)} disabled={busy}>
              <span className="badge">{s.kind}</span>
              <strong>{s.title}</strong>
              <span className="sub">{s.detail}</span>
            </button>
          ))}
        </div>
      </section>

      <ul className="features">
        <li>
          <strong>Understands messy data</strong>
          <span>Finds dates, numbers and categories on its own — “$1,234”, “12%”, “31/01/2024” all just work.</span>
        </li>
        <li>
          <strong>Filters that drive everything</strong>
          <span>Pick a date range or any category; every number, chart and table updates together.</span>
        </li>
        <li>
          <strong>Build your own view</strong>
          <span>Group, split and aggregate any column, by day, week, month or year.</span>
        </li>
        <li>
          <strong>Take it with you</strong>
          <span>Export the filtered rows to CSV or Excel, and any chart to PNG.</span>
        </li>
      </ul>
    </main>
  );
}
