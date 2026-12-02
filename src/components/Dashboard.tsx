import { useMemo, useState } from 'react';
import {
  applyFilters,
  autoGrain,
  dataGrain,
  categoryKey,
  dateExtent,
  defaultAgg,
  groupBy,
  kpi,
  pickDateColumn,
  pickDimensions,
  pickMeasures,
  previousRange,
  timeSeries,
  type Kpi,
} from '../lib/aggregate';
import { barHeight, barOption, barsToSeries, barTable, partialNote, timeOption, timeTable, type ChartTokens } from '../lib/charts';
import { AGG_LABEL } from '../lib/format';
import type { Dataset, Filters } from '../lib/types';
import { Builder } from './Builder';
import { ChartCard } from './ChartCard';
import { DataTable } from './DataTable';
import { FilterBar, presetRange, type Preset } from './FilterBar';
import { KpiRow } from './KpiRow';

const MAX_FILTER_OPTIONS = 200;
/** "Average Price", but not "Average Average" or "Average Avg. order". */
const avgLabel = (name: string) => (/^(avg|average|mean)\b/i.test(name) ? name : `Average ${name}`);

interface Props {
  ds: Dataset;
  tokens: ChartTokens;
}

export function Dashboard({ ds, tokens }: Props) {
  const [filterSel, setFilters] = useState<Filters>({ range: null, cats: {} });
  const [preset, setPreset] = useState<Preset>('all');

  const dateCols = useMemo(() => ds.columns.filter((c) => c.type === 'date'), [ds]);
  const [dateIdx, setDateIdx] = useState<number | null>(null);
  const dateCol = useMemo(() => dateCols.find((c) => c.index === dateIdx) ?? pickDateColumn(ds), [ds, dateCols, dateIdx]);
  const onDateCol = (i: number) => {
    // A range picked for order dates means something else for ship dates: start again from all time.
    setDateIdx(i);
    setPreset('all');
    setFilters((f) => ({ ...f, range: null }));
  };
  const measures = useMemo(() => pickMeasures(ds, 3), [ds]);
  const breakdowns = useMemo(() => pickDimensions(ds, 2), [ds]);
  const filterDims = useMemo(
    () =>
      pickDimensions(ds, 4).map((col) => ({
        col,
        options: [...new Set(ds.rows.map((r) => categoryKey(r[col.index])))]
          .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
          .slice(0, MAX_FILTER_OPTIONS),
      })),
    [ds],
  );
  const extent = useMemo(() => (dateCol ? dateExtent(ds.rows, dateCol.index) : null), [ds, dateCol]);

  // After a column type change, ignore filters on columns that can no longer be filtered that way.
  const filters: Filters = useMemo(() => {
    const keep = new Set(filterDims.map((d) => d.col.index));
    const cats = Object.fromEntries(Object.entries(filterSel.cats).filter(([k]) => keep.has(Number(k))));
    return { range: dateCol ? filterSel.range : null, cats };
  }, [filterSel, filterDims, dateCol]);

  const onPreset = (p: Preset) => {
    setPreset(p);
    if (!extent) return;
    if (p === 'custom') {
      setFilters((f) => ({ ...f, range: f.range ?? presetRange('90d', extent) }));
    } else {
      setFilters((f) => ({ ...f, range: presetRange(p, extent) }));
    }
  };

  const di = dateCol?.index ?? null;
  const rows = useMemo(() => applyFilters(ds, filters, di), [ds, filters, di]);
  const prevRows = useMemo(() => {
    if (!filters.range || di === null) return null;
    const prev = previousRange(filters.range, extent);
    return prev ? applyFilters(ds, { ...filters, range: prev }, di) : null;
  }, [ds, filters, di, extent]);

  const kpis: Kpi[] = useMemo(
    () => [
      ...measures.map((m) => {
        const agg = defaultAgg(m, ds);
        return kpi(agg === 'avg' ? avgLabel(m.name) : m.name, rows, prevRows, m.index, agg);
      }),
      kpi('Rows', rows, prevRows, null, 'count'),
    ],
    [measures, rows, prevRows, ds],
  );

  const primary = measures[0] ?? null;
  const pAgg = primary ? defaultAgg(primary, ds) : 'count';
  const pLabel = primary ? (pAgg === 'avg' ? avgLabel(primary.name) : primary.name) : 'Rows';

  const trend = useMemo(() => {
    if (!dateCol || rows.length === 0) return null;
    const ext = dateExtent(rows, dateCol.index);
    if (!ext) return null;
    const grain = autoGrain(ext[0], ext[1], dataGrain(rows, dateCol.index));
    const ts = timeSeries(rows, dateCol.index, primary?.index ?? null, pAgg, grain);
    return {
      grain,
      option: timeOption({ ts, grain, kind: 'line', keys: [], stacked: false, measureLabel: pLabel, t: tokens }),
      table: timeTable(ts, grain, pLabel),
      note: partialNote(ts, grain, 'line'),
    };
  }, [rows, dateCol, primary, pAgg, pLabel, tokens]);

  const bars = useMemo(
    () =>
      breakdowns.map((dim) => {
        const data = barsToSeries(groupBy(rows, dim.index, primary?.index ?? null, pAgg, 10));
        return {
          dim,
          height: barHeight(data.categories.length, false),
          option: barOption({ ...data, keys: [], stacked: false, measureLabel: pLabel, t: tokens }),
          table: barTable(data.categories, data.series, dim.name, pLabel),
        };
      }),
    [breakdowns, rows, primary, pAgg, pLabel, tokens],
  );

  const empty = rows.length === 0 ? 'No rows match these filters.' : null;
  const compareLabel = prevRows && prevRows.length ? 'vs previous period' : null;

  return (
    <main className="dash">
      <FilterBar
        dateCol={dateCol}
        dateCols={dateCols}
        onDateCol={onDateCol}
        extent={extent}
        preset={dateCol ? preset : 'all'}
        onPreset={onPreset}
        filters={filters}
        onFilters={setFilters}
        dims={filterDims}
        shown={rows.length}
        total={ds.rows.length}
      />
      <KpiRow kpis={kpis} compareLabel={compareLabel} />
      <div className="cards">
        {dateCol && (
          <ChartCard
            wide
            title={`${pLabel} over time`}
            subtitle={trend ? `${AGG_LABEL[pAgg]} per ${trend.grain} · ${dateCol.name}${trend.note ? ` · ${trend.note}` : ''}` : undefined}
            option={trend?.option ?? {}}
            table={trend?.table ?? { headers: [], rows: [] }}
            height={300}
            empty={empty}
          />
        )}
        {bars.map((b) => (
          <ChartCard
            key={b.dim.index}
            title={`${pLabel} by ${b.dim.name}`}
            subtitle={`${AGG_LABEL[pAgg]} · top 10`}
            option={b.option}
            table={b.table}
            height={b.height}
            empty={empty}
          />
        ))}
        <Builder
          key={ds.name}
          ds={ds}
          rows={rows}
          tokens={tokens}
          initial={{ x: dateCol?.index ?? breakdowns[0]?.index ?? null, measure: primary?.index ?? null, split: (dateCol ? breakdowns[0] : breakdowns[1])?.index ?? null }}
        />
        <DataTable name={ds.name} columns={ds.columns} rows={rows} />
      </div>
    </main>
  );
}
