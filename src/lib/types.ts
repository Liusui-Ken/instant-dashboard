export type ColType = 'number' | 'date' | 'category' | 'text';

/** A converted cell. Dates are stored as UTC milliseconds. */
export type Value = number | string | null;

export interface Column {
  index: number;
  name: string;
  type: ColType;
  /** What auto-detection chose; `type` may be a user override. */
  detected: ColType;
  /** Date columns only: how "05/03/2024" is read. */
  dateOrder?: 'mdy' | 'dmy';
  /** Date columns only: nothing in the column proves which way round day and month are. */
  orderUnsure?: boolean;
}

/** Cells exactly as they came out of the file (string, number, Date, boolean, null). */
export interface RawTable {
  name: string;
  headers: string[];
  rows: unknown[][];
  /** What was done while reading (title lines skipped, totals rows left out, encoding guessed). */
  notes?: string[];
  /** A semicolon-separated file: European spreadsheets, where "1.234" means one thousand two hundred. */
  decimalComma?: boolean;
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
