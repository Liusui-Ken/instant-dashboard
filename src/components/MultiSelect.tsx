import { useEffect, useId, useMemo, useRef, useState } from 'react';

interface Props {
  label: string;
  options: string[];
  selected: string[];
  onChange: (next: string[]) => void;
}

/** A filter chip that opens a searchable checklist. Empty selection means "All". */
export function MultiSelect({ label, options, selected, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? options.filter((o) => o.toLowerCase().includes(s)) : options;
  }, [options, q]);

  const set = new Set(selected);
  const summary = selected.length === 0 ? 'All' : selected.length === 1 ? selected[0] : `${selected.length} selected`;

  const toggle = (o: string) => onChange(set.has(o) ? selected.filter((x) => x !== o) : [...selected, o]);

  return (
    <div className="ms" ref={root}>
      <button className={`chip${selected.length ? ' active' : ''}`} aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}>
        <span className="chip-label">{label}</span>
        <span className="chip-value">{summary}</span>
        <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
          <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </button>
      {open && (
        <div className="pop" id={id} role="dialog" aria-label={`Filter ${label}`}>
          {options.length > 8 && <input className="pop-search" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />}
          <div className="pop-list">
            {shown.map((o) => (
              <label key={o} className="pop-item">
                <input type="checkbox" checked={set.has(o)} onChange={() => toggle(o)} />
                <span>{o}</span>
              </label>
            ))}
            {shown.length === 0 && <div className="pop-none">No matches</div>}
          </div>
          <div className="pop-foot">
            <button className="link" onClick={() => onChange([])} disabled={!selected.length}>
              Clear
            </button>
            <button className="link" onClick={() => onChange(options.slice())}>
              Select all
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
