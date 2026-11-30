import type { Kpi } from '../lib/aggregate';
import { formatFull, formatNumber, formatPercent } from '../lib/format';

/** For these, a rise is bad news, so the delta is colored the other way round. */
const UP_IS_BAD = /cost|spend|expense|refund|return|churn|cancel|defect|complaint/i;

export function KpiRow({ kpis, compareLabel }: { kpis: Kpi[]; compareLabel: string | null }) {
  return (
    <div className="kpis">
      {kpis.map((k) => {
        const good = k.delta === null ? null : (k.delta >= 0) !== UP_IS_BAD.test(k.label);
        return (
          <div className="kpi" key={k.label}>
            <div className="kpi-label">{k.label}</div>
            <div className="kpi-value" title={formatFull(k.value)}>
              {formatNumber(k.value)}
            </div>
            {k.delta !== null && compareLabel && (
              <div className={`kpi-delta ${good ? 'good' : 'bad'}`}>
                <span aria-hidden="true">{k.delta >= 0 ? '▲' : '▼'}</span> {formatPercent(k.delta)}
                <span className="kpi-vs"> {compareLabel}</span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
