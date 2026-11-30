export type ColType = 'number' | 'date' | 'category' | 'text';

/** A converted cell. Dates are stored as UTC milliseconds. */
export type Value = number | string | null;

export interface Column {
  index: number;
  name: string;
  type: ColType;
  /** What auto-detection chose; `type` may be a user override. */
  detected: ColType;
}

/** Cells exactly as they came out of the file (string, number, Date, boolean, null). */
export interface RawTable {
  name: string;
  headers: string[];
  rows: unknown[][];
}

export interface Dataset {
  name: string;
  columns: Column[];
  rows: Value[][];
  raw: RawTable;
}

export type Agg = 'sum' | 'avg' | 'count' | 'min' | 'max';

export type Grain = 'day' | 'week' | 'month' | 'quarter' | 'year';

export interface Filters {
  /** Inclusive start, exclusive end, UTC ms. null = all time. */
  range: [number, number] | null;
  /** Column index -> selected values. Missing or empty = no filter on that column. */
  cats: Record<number, string[]>;
}
