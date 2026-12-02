import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readTokens } from './lib/charts';
import { buildDataset, setColumnType } from './lib/infer';
import { parseCsvText, parseFile } from './lib/parse';
import { fetchTables } from './lib/remote';
import type { ColType, Dataset, RawTable } from './lib/types';
import { ColumnsPanel } from './components/ColumnsPanel';
import { Dashboard } from './components/Dashboard';
import { Landing, SAMPLES, type Sample } from './components/Landing';

type Theme = 'system' | 'light' | 'dark';

function loadTheme(): Theme {
  try {
    const t = localStorage.getItem('theme');
    return t === 'light' || t === 'dark' ? t : 'system';
  } catch {
    return 'system';
  }
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const [osDark, setOsDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  const [tables, setTables] = useState<RawTable[]>([]);
  const [sheet, setSheet] = useState(0);
  const [ds, setDs] = useState<Dataset | null>(null);
  /** Bumped on every file, link, reload or sheet opened: next month's file often has the same name
   *  (orders_export.csv), and must not inherit this month's date window. */
  const [loadId, setLoadId] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showCols, setShowCols] = useState(false);
  const [notesHidden, setNotesHidden] = useState(false);
  /** The link the data came from, if any: shown as a Reload button and kept in the address bar. */
  const [source, setSource] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (theme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
    try {
      if (theme === 'system') localStorage.removeItem('theme');
      else localStorage.setItem('theme', theme);
    } catch {
      /* storage unavailable: theme just isn't remembered */
    }
  }, [theme]);

  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const on = () => setOsDark(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  const dark = theme === 'dark' || (theme === 'system' && osDark);
  // Charts paint on canvas, so they need the resolved colors; re-read them whenever the theme flips.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const tokens = useMemo(() => readTokens(), [dark, theme]);

  const open = useCallback((ts: RawTable[]) => {
    if (ts.length === 0 || ts[0].rows.length === 0) throw new Error('That file has no data rows. The first row should be column headers.');
    setTables(ts);
    setSheet(0);
    setDs(buildDataset(ts[0]));
    setLoadId((n) => n + 1);
    setNotesHidden(false);
    setError(null);
    window.scrollTo(0, 0);
  }, []);

  const run = useCallback(async (job: () => Promise<RawTable[]>) => {
    setBusy(true);
    setError(null);
    try {
      open(await job());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read that file.');
    } finally {
      setBusy(false);
    }
  }, [open]);

  const setAddress = (params: string) => history.replaceState(null, '', location.pathname + params);
  const onFile = (f: File) =>
    run(async () => {
      const t = (await parseFile(f)).tables;
      setSource(null);
      setAddress('');
      return t;
    });
  // A bookmarked ?src=<link> reopens the dashboard with whatever the link holds today.
  const onLink = (link: string) =>
    run(async () => {
      const t = await fetchTables(link);
      setSource(link);
      setAddress(`?src=${encodeURIComponent(link)}`);
      return t;
    });
  const onSample = (s: Sample) =>
    run(async () => {
      const res = await fetch(`${import.meta.env.BASE_URL}samples/${s.file}`);
      if (!res.ok) throw new Error('Could not load the sample file.');
      if (s.file.endsWith('.csv')) return [parseCsvText(s.file, await res.text())];
      return (await parseFile(new File([await res.blob()], s.file))).tables;
    });

  // Shareable demo links: ?demo=sales or ?demo=marketing opens a sample straight away.
  const demoOpened = useRef(false);
  useEffect(() => {
    if (demoOpened.current) return;
    demoOpened.current = true;
    const params = new URLSearchParams(location.search);
    const src = params.get('src');
    if (src) return void onLink(src);
    const id = params.get('demo');
    const s = id ? SAMPLES.find((x) => x.file.startsWith(id)) : undefined;
    if (s) onSample(s);
  });

  const onType = (index: number, type: ColType, order?: 'mdy' | 'dmy') => setDs((d) => (d ? setColumnType(d, index, type, order) : d));

  // Tell people what was decided for them while reading, so a surprising number can be traced.
  const notes = ds
    ? [
        ...(tables[sheet]?.notes ?? []),
        ...ds.columns
          .filter((c) => c.type === 'date' && c.orderUnsure)
          .map((c) => `“${c.name}” dates like 05/03 could be May 3 or 5 March; they are read as ${c.dateOrder === 'dmy' ? 'day/month' : 'month/day (US)'}. Change it under Columns if that’s wrong.`),
        ...ds.columns
          .filter((c) => c.unreadNumbers)
          .map((c) => `“${c.name}” looks like numbers, but ${c.unreadNumbers!.unread} of ${c.unreadNumbers!.of} cells aren’t (for example “${c.unreadNumbers!.example}”), so it isn’t added up. Under Columns, set it to Number to count it; those cells will be left empty.`),
      ]
    : [];

  const nextTheme: Record<Theme, Theme> = { system: dark ? 'light' : 'dark', light: 'dark', dark: 'light' };

  return (
    <div className="app">
      <header className="top">
        <button className="brand" onClick={() => setDs(null)} aria-label="Instant Dashboard home">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <rect x="3" y="12" width="4" height="9" rx="1.5" fill="var(--s1)" />
            <rect x="10" y="7" width="4" height="14" rx="1.5" fill="var(--s3)" />
            <rect x="17" y="3" width="4" height="18" rx="1.5" fill="var(--s2)" />
          </svg>
          <span>Instant Dashboard</span>
        </button>
        {ds && (
          <div className="file-info">
            <span className="file-name" title={ds.name}>
              {tables.length > 1 ? ds.name.split(' · ')[0] : ds.name}
            </span>
            {tables.length > 1 && (
              <select
                aria-label="Sheet"
                value={sheet}
                onChange={(e) => {
                  const i = Number(e.target.value);
                  setSheet(i);
                  setDs(buildDataset(tables[i]));
                  setLoadId((n) => n + 1);
                  setNotesHidden(false);
                }}
              >
                {tables.map((t, i) => (
                  <option key={i} value={i}>
                    {t.name.split(' · ').pop()}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
        <div className="top-actions">
          {ds && (
            <>
              {source && (
                <button className="btn" onClick={() => onLink(source)} disabled={busy} title="Load the latest data from the link">
                  Reload
                </button>
              )}
              <button className="btn" onClick={() => setShowCols(true)}>
                Columns
              </button>
              <button className="btn" onClick={() => fileInput.current?.click()} disabled={busy}>
                {busy ? 'Reading…' : 'Open file'}
              </button>
              <input
                ref={fileInput}
                type="file"
                hidden
                accept=".csv,.tsv,.txt,.xlsx,.xls,.xlsm,.ods"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onFile(f);
                  e.target.value = '';
                }}
              />
            </>
          )}
          <button className="icon-btn" onClick={() => setTheme(nextTheme[theme])} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} title={dark ? 'Light mode' : 'Dark mode'}>
            {dark ? (
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" strokeWidth="1.8" />
                <path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
              </svg>
            )}
          </button>
        </div>
      </header>

      {error && ds && (
        <div className="banner error" role="alert">
          {error}
          <button className="link" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}

      {notes.length > 0 && !notesHidden && (
        <div className="banner info" role="status">
          <ul>
            {notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          <button className="link" onClick={() => setNotesHidden(true)}>
            Dismiss
          </button>
        </div>
      )}

      {ds ? <Dashboard key={loadId} ds={ds} tokens={tokens} /> : <Landing onFile={onFile} onLink={onLink} onSample={onSample} busy={busy} error={error} />}

      {ds && showCols && <ColumnsPanel ds={ds} onType={onType} onClose={() => setShowCols(false)} />}

      <footer className="foot">Runs entirely in your browser · nothing you open here is uploaded</footer>
    </div>
  );
}
