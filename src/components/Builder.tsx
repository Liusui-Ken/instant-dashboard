import { useMemo, useState } from 'react';
import { autoGrain, crossTab, dataGrain, dateExtent, defaultAgg, groupBy, timeSeries, topKeys } from '../lib/aggregate';
import { barHeight, barOption, barsToSeries, barTable, partialNote, timeOption, timeTable, type ChartTokens } from '../lib/charts';
import { AGG_LABEL } from '../lib/format';
import type { Agg, Column, Dataset, Grain, Value } from '../lib/types';
import { ChartCard } from './ChartCard';

interface Props {
  ds: Dataset;
  rows: Value[][];
  tokens: ChartTokens;
  initial: { x: number | null; measure: number | null; split: number | null };
}

const SERIES_CAP = 7; // 7 colored series + "Other" in gray; never generate a 9th hue.

export function Builder({ ds, rows, tokens, initial }: Props) {
  const xCols = ds.columns.filter((c) => c.type === 'date' || c.type === 'category');
  const numCols = ds.columns.filter((c) => c.type === 'number');
  const catCols = ds.columns.filter((c) => c.type === 'category');

  const [xSel, setX] = useState<number | null>(initial.x ?? xCols[0]?.index ?? null);
  const [measureSel, setMeasure] = useState<number | null>(initial.measure);
  const [aggSel, setAgg] = useState<Agg>(initial.measure === null ? 'count' : defaultAgg(ds.columns[initial.measure], ds));
  const [splitSel, setSplit] = useState<number | null>(initial.split);
  const [kind, setKind] = useState<'line' | 'bar'>('line');
  const [grainSel, setGrainSel] = useState<Grain | 'auto'>('auto');

  // A column type change can remove the column a control points at: fall back instead of crashing.
  const valid = (i: number | null, cols: Column[]) => i !== null && cols.some((c) => c.index === i);
  const x = valid(xSel, xCols) ? xSel : (xCols[0]?.index ?? null);
  const measure = valid(measureSel, numCols) ? measureSel : null;
  const agg: Agg = measure === null ? 'count' : aggSel === 'count' ? defaultAgg(ds.columns[measure], ds) : aggSel;
  const split = valid(splitSel, catCols) && splitSel !== x ? splitSel : null;

  const xCol = x === null ? null : ds.columns[x];
  const isTime = xCol?.type === 'date';
  const measureLabel = measure === null ? 'Rows' : `${AGG_LABEL[agg]} ${ds.columns[measure].name}`;
  const stacked = split !== null && (agg === 'sum' || agg === 'count'); // stacking averages would add them up — meaningless
  const keys = useMemo(() => (split === null ? [] : topKeys(ds, split, SERIES_CAP)), [ds, split]);

  const view = useMemo(() => {
    if (!xCol || rows.length === 0) return null;
    const sp = split === null ? undefined : { col: split, keys };
    if (isTime) {
      const ext = dateExtent(rows, xCol.index);
      const grain = grainSel === 'auto' && ext ? autoGrain(ext[0], ext[1], dataGrain(rows, xCol.index)) : (grainSel as Grain);
      const ts = timeSeries(rows, xCol.index, measure, agg, grain, sp);
      return {
        option: timeOption({ ts, grain, kind, keys, stacked: stacked && kind === 'bar', measureLabel, t: tokens }),
        table: timeTable(ts, grain, measureLabel),
        note: partialNote(ts, grain, kind),
        height: 320,
        grain,
      };
    }
    const data = sp ? crossTab(rows, xCol.index, measure, agg, sp, 12) : barsToSeries(groupBy(rows, xCol.index, measure, agg, 12));
    return {
      option: barOption({ ...data, keys, stacked, measureLabel, t: tokens }),
      table: barTable(data.categories, data.series, xCol.name, measureLabel),
      height: barHeight(data.categories.length, !!sp),
      grain: null,
    };
  }, [xCol, rows, split, keys, isTime, grainSel, measure, agg, kind, stacked, measureLabel, tokens]);

  if (xCols.length === 0) return null;

  const controls = (
    <>
      <label className="field">
        <span>Group by</span>
        <select value={x ?? ''} onChange={(e) => setX(Number(e.target.value))}>
          {xCols.map((c) => (
            <option key={c.index} value={c.index}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Value</span>
        <select
          value={measure ?? ''}
          onChange={(e) => {
            const m = e.target.value === '' ? null : Number(e.target.value);
            setMeasure(m);
            setAgg(m === null ? 'count' : defaultAgg(ds.columns[m], ds));
          }}
        >
          <option value="">Count of rows</option>
          {numCols.map((c) => (
            <option key={c.index} value={c.index}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      {measure !== null && (
        <label className="field">
          <span>As</span>
          <select value={agg} onChange={(e) => setAgg(e.target.value as Agg)}>
            <option value="sum">Total</option>
            <option value="avg">Average</option>
            <option value="min">Minimum</option>
            <option value="max">Maximum</option>
          </select>
        </label>
      )}
      <label className="field">
        <span>Split by</span>
        <select value={split ?? ''} onChange={(e) => setSplit(e.target.value === '' ? null : Number(e.target.value))}>
          <option value="">None</option>
          {catCols
            .filter((c) => c.index !== x)
            .map((c) => (
              <option key={c.index} value={c.index}>
                {c.name}
              </option>
            ))}
        </select>
      </label>
      {isTime && (
        <>
          <label className="field">
            <span>Every</span>
            <select value={grainSel} onChange={(e) => setGrainSel(e.target.value as Grain | 'auto')}>
              <option value="auto">Auto{view?.grain ? ` (${view.grain})` : ''}</option>
              <option value="day">Day</option>
              <option value="week">Week</option>
              <option value="month">Month</option>
              <option value="quarter">Quarter</option>
              <option value="year">Year</option>
            </select>
          </label>
          <div className="seg" role="group" aria-label="Chart type">
            <button aria-pressed={kind === 'line'} onClick={() => setKind('line')}>
              Line
            </button>
            <button aria-pressed={kind === 'bar'} onClick={() => setKind('bar')}>
              Columns
            </button>
          </div>
        </>
      )}
    </>
  );

  return (
    <ChartCard
      wide
      title="Build your own chart"
      subtitle={xCol ? `${measureLabel} by ${xCol.name}${split !== null ? `, split by ${ds.columns[split].name}` : ''}${view && 'note' in view && view.note ? ` · ${view.note}` : ''}` : undefined}
      controls={controls}
      option={view?.option ?? {}}
      table={view?.table ?? { headers: [], rows: [] }}
      height={view?.height ?? 320}
      empty={view ? null : 'No rows match the current filters.'}
    />
  );
}
