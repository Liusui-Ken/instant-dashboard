// Files the way customers actually export them. Each case was a real failure before it was
// fixed: the dashboard either showed a wrong number with no warning, or lost the date axis.
import { describe, expect, it } from 'vitest';
import { aggregate, defaultAgg, pickMeasures } from './aggregate';
import { presetRange } from '../components/FilterBar';
import { buildDataset, parseDate, setColumnType } from './infer';
import { decodeText, parseCsvText, parseFile, toRawTable } from './parse';

const open = (text: string) => {
  const raw = parseCsvText('t.csv', text);
  return { raw, ds: buildDataset(raw) };
};
const sum = (text: string, col: string) => {
  const { ds } = open(text);
  const c = ds.columns.find((x) => x.name === col)!;
  return aggregate(ds.rows.map((r) => r[c.index]), 'sum');
};
const enc = (s: string) => [...new TextEncoder().encode(s)];

describe('report layouts', () => {
  it('leaves out a "Total" row, because counting it would double every KPI', () => {
    const text = 'Date,Region,Revenue\n2024-01-05,North,100\n2024-01-06,South,200\n2024-01-07,North,300\nTotal,,600';
    expect(sum(text, 'Revenue')).toBe(600);
    const { raw, ds } = open(text);
    // The totals label in the date column must not stop it being a date (that hid the trend chart).
    expect(ds.columns[0].type).toBe('date');
    expect(raw.notes?.join(' ')).toMatch(/Left out 1 “Total” row/);
  });
  it('leaves out Subtotal / Grand total lines too', () => {
    expect(sum('Region,Revenue\nNorth,100\nSubtotal,100\nSouth,200\nGrand Total,300', 'Revenue')).toBe(300);
  });
  it('finds the header under a title block, instead of using the title as column names', () => {
    const { raw, ds } = open('Monthly Sales Report\nGenerated 2024-02-01\n\nDate,Region,Revenue\n2024-01-05,North,100\n2024-01-06,South,200');
    expect(ds.columns.map((c) => c.name)).toEqual(['Date', 'Region', 'Revenue']);
    expect(raw.notes?.join(' ')).toMatch(/Skipped 2 title lines/);
  });
  it('keeps a header that has an unnamed column (it is not a title line)', () => {
    const { ds } = open('Date,,Revenue\n2024-01-05,x,100\n2024-01-06,y,200');
    expect(ds.columns.map((c) => c.name)).toEqual(['Date', 'Column 2', 'Revenue']);
    expect(ds.rows.length).toBe(2);
  });
  it('honours the "sep=;" line Excel writes, instead of making it the header', () => {
    expect(sum('sep=;\nDate;Revenue\n2024-01-05;100\n2024-01-06;200', 'Revenue')).toBe(300);
  });
});

describe('dates exported by real tools', () => {
  const jan5 = (h = 0, m = 0, s = 0) => Date.UTC(2024, 0, 5, h, m, s);
  it('reads Shopify / ISO times with a UTC offset, keeping the store’s own clock time', () => {
    // Converting to UTC would move evening orders to the next day in the daily chart.
    expect(parseDate('2024-01-05 22:23:45 -0500')).toBe(jan5(22, 23, 45));
    expect(parseDate('2024-01-05T10:23:45+08:00')).toBe(jan5(10, 23, 45));
    expect(parseDate('2024-01-05T10:23:45.123Z')).toBe(jan5(10, 23, 45));
  });
  it('reads 12-hour times, where 12 AM is midnight and 12 PM is noon', () => {
    expect(parseDate('1/5/2024 2:30 PM')).toBe(jan5(14, 30));
    expect(parseDate('1/5/2024 12:00 AM')).toBe(jan5(0));
    expect(parseDate('1/5/2024 12:15 pm')).toBe(jan5(12, 15));
    expect(parseDate('1/5/2024 13:00 PM')).toBeNull();
  });
  it('reads month-only values from monthly reports as the 1st of that month', () => {
    const jan1 = Date.UTC(2024, 0, 1);
    for (const v of ['2024-01', 'Jan-24', 'Jan-2024', 'January 2024', "Jan '24"]) expect(parseDate(v), v).toBe(jan1);
  });
  it('reads "05-Jan-2024" and "Fri, Jan 5, 2024"', () => {
    expect(parseDate('05-Jan-2024')).toBe(jan5());
    expect(parseDate('Fri, Jan 5, 2024')).toBe(jan5());
  });
  it('reads dotted dates as day-first: 05.03.2024 is 5 March, not May 3', () => {
    expect(parseDate('05.03.2024')).toBe(Date.UTC(2024, 2, 5));
  });
  it('when day/month is ambiguous, picks the reading that keeps the dates together, says so, and lets the user flip it', () => {
    // A daily log from 1 Jan to 12 Mar, written day-first. Read month-first it would scatter over
    // the whole year on days 1 to 12 only, and every chart would be wrong.
    const days = Array.from({ length: 36 }, (_, i) => `${String((i % 12) + 1).padStart(2, '0')}/0${Math.floor(i / 12) + 1}/2024,1`);
    const { ds } = open('Date,v\n' + days.join('\n'));
    expect(ds.columns[0].orderUnsure).toBe(true);
    expect(ds.columns[0].dateOrder).toBe('dmy');
    expect(ds.rows[0][0]).toBe(Date.UTC(2024, 0, 1));
    expect(ds.rows[35][0]).toBe(Date.UTC(2024, 2, 12));
    const flipped = setColumnType(ds, 0, 'date', 'mdy');
    expect(flipped.rows[35][0]).toBe(Date.UTC(2024, 11, 3));
    // The same shape written month-first stays month-first.
    const us = Array.from({ length: 36 }, (_, i) => `0${Math.floor(i / 12) + 1}/${String((i % 12) + 1).padStart(2, '0')}/2024,1`);
    expect(open('Date,v\n' + us.join('\n')).ds.columns[0].dateOrder).toBe('mdy');
    // A single date proves nothing either way: keep the US reading.
    expect(open('Date,v\n05/03/2024,1').ds.columns[0].dateOrder).toBe('mdy');
    // One value like 31/01 settles it, so there is nothing to ask.
    expect(open('Date,v\n05/03/2024,1\n31/01/2024,2').ds.columns[0].orderUnsure).toBe(false);
  });
});

describe('European numbers', () => {
  it('reads "1.234,50" as one thousand two hundred, not as text', () => {
    expect(sum('Datum;Umsatz\n05.01.2024;1.234,50\n06.01.2024;999,00', 'Umsatz')).toBe(2233.5);
  });
  it('reads "1.234" as 1234 in a semicolon file, where it would otherwise silently become 1.234', () => {
    expect(sum('Datum;Umsatz\n05.01.2024;1.234\n06.01.2024;2.500\n07.01.2024;999', 'Umsatz')).toBe(4733);
  });
  it('still reads "1.5" as one and a half in a semicolon file that writes decimals with dots', () => {
    expect(sum('Date;Price\n2024-01-05;1.5\n2024-01-06;2.25', 'Price')).toBe(3.75);
  });
  it('reads a typographic minus (−50) as negative', () => {
    expect(sum('v\n−50\n100', 'v')).toBe(50);
  });
});

describe('text encodings Excel saves CSV in', () => {
  it('reads Windows Western CSV so "Café" is not garbled', () => {
    const bytes = new Uint8Array([...enc('Name\nCaf'), 0xe9, ...enc(' Bleu\n')]);
    const notes: string[] = [];
    expect(decodeText(bytes, notes)).toBe('Name\nCafé Bleu\n');
    expect(notes[0]).toMatch(/Windows Western/);
  });
  it('reads Traditional Chinese (Big5) CSV from Excel on Taiwanese Windows', () => {
    const bytes = new Uint8Array([0xa4, 0xe9, 0xb4, 0xc1, 0x2c, 0xaa, 0xf7, 0xc3, 0x42, 0x0a]);
    expect(decodeText(bytes)).toBe('日期,金額\n');
  });
  it('reads Excel’s "Unicode Text" (UTF-16)', () => {
    const body = 'a\tb\n1\t2\n';
    const bytes = new Uint8Array([0xff, 0xfe, ...[...body].flatMap((c) => [c.charCodeAt(0), 0])]);
    expect(decodeText(bytes)).toBe(body);
  });
  it('leaves UTF-8 alone and adds no note', () => {
    const notes: string[] = [];
    expect(decodeText(new TextEncoder().encode('日期,Café\n'), notes)).toBe('日期,Café\n');
    expect(notes).toEqual([]);
  });
});

describe('big files', () => {
  it('opens a 300,000-row export, because the page promises files up to 50 MB', () => {
    // Before: reading the row widths all at once overflowed the call stack at ~120k rows and the
    // page showed nothing.
    let text = 'Date,Region,Revenue\n';
    for (let i = 0; i < 300_000; i++) text += `2024-01-${String(1 + (i % 28)).padStart(2, '0')},R${i % 4},1\n`;
    expect(sum(text, 'Revenue')).toBe(300_000);
  }, 60_000);
});

describe('Excel quirks', () => {
  it('says so when formula cells were saved without their results, instead of showing them as empty', async () => {
    // Why: files written by other programs often keep only the formula (=C3*D3). The column then looks
    // empty and quietly disappears from the dashboard, and the customer wonders where their revenue went.
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.aoa_to_sheet([['Date', 'Units', 'Price', 'Revenue'], ['2024-07-01', 2, 10, null], ['2024-07-02', 3, 10, null]]);
    ws.D2 = { t: 'n', f: 'B2*C2' };
    ws.D3 = { t: 'n', f: 'B3*C3' };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sales');
    const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    const { tables } = await parseFile(new File([bytes], 'export.xlsx'));
    expect(tables[0].notes?.join(' ')).toMatch(/column D.*formula.*without (their )?results/i);
  });
});

describe('reviewer findings, 2026-12-02', () => {
  it('leaves out Excel Subtotal and pivot-table total lines, so revenue is not doubled', () => {
    // Why: Data → Subtotal writes "East Total" under every group. Counting those doubles the total.
    const csv = 'Region,Date,Revenue\nEast,2024-01-05,100\nEast,2024-01-06,200\nEast Total,,300\nWest,2024-01-05,50\nWest,2024-01-07,150\nWest Total,,200\nGrand Total,,500\n';
    expect(sum(csv, 'Revenue')).toBe(500);
    const { ds } = open('Month,Revenue\n2024-01,100\n2024-01 Total,100\n2024-02,200\n2024-02 Total,200\n');
    expect(ds.columns[0].type).toBe('date');
  });

  it('gives every row of a merged category cell its category', async () => {
    // Why: "East" typed once and merged down 3 rows must count as 3 East rows, not 1 East + 2 blank.
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.aoa_to_sheet([['Region', 'Revenue'], ['East', 100], [null, 200], [null, 300], ['West', 50]]);
    ws['!merges'] = [{ s: { r: 1, c: 0 }, e: { r: 3, c: 0 } }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sales');
    const { tables } = await parseFile(new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], 'report.xlsx'));
    expect(tables[0].rows.map((r) => r[0])).toEqual(['East', 'East', 'East', 'West']);
  });

  it('reads monthly reports dated on the 1st with month and day the right way round', () => {
    // Why: read the other way, a year of monthly sales becomes twelve days in January.
    const us = open('Date,Revenue\n' + Array.from({ length: 12 }, (_, i) => `${i + 1}/1/2024,${100 + i}`).join('\n')).ds;
    expect(us.columns[0].dateOrder).toBe('mdy');
    const uk = open('Date,Revenue\n' + Array.from({ length: 12 }, (_, i) => `01/${String(i + 1).padStart(2, '0')}/2024,${100 + i}`).join('\n')).ds;
    expect(uk.columns[0].dateOrder).toBe('dmy');
  });

  it('reads two-digit years and Traditional Chinese Excel times as dates', () => {
    // Why: otherwise the Date column turns into text and there is no trend chart, with no warning.
    expect(parseDate('1/5/24')).toBe(Date.UTC(2024, 0, 5));
    expect(parseDate('5-Jan-24')).toBe(Date.UTC(2024, 0, 5));
    expect(parseDate('2024/1/5 下午 03:20:00')).toBe(Date.UTC(2024, 0, 5, 15, 20));
    expect(open('Date,Revenue\n1/5/24,100\n1/6/24,200\n1/7/24,300\n').ds.columns[0].type).toBe('date');
  });

  it('keeps a Revenue column a number column with currency codes, accounting dashes, N/A and Indian grouping', () => {
    // Why: one unreadable cell style silently turned Revenue into a category and the headline number changed.
    expect(sum('Item,Revenue\na,"NT$1,200"\nb,US$ 300\nc,"USD 1,000"\nd,"$ -   "\ne,N/A\nf,"₹1,23,456.00"\n', 'Revenue')).toBe(1200 + 300 + 1000 + 0 + 123456);
  });

  it('says so when a column is mostly numbers but not counted', () => {
    const { ds } = open('Item,Revenue\na,100\nb,200\nc,300\nd,400\ne,500\nf,abc\n');
    expect(ds.columns[1].unreadNumbers).toMatchObject({ unread: 1, of: 6, example: 'abc' });
  });

  it('does not turn a product code into a number because it starts with letters', () => {
    expect(open('Code,Units\nABC123,1\nXYZ999,2\nABC123,3\n').ds.columns[0].type).not.toBe('number');
  });
});

describe('minor reviewer findings, 2026-12-02', () => {
  it('leaves out month headings, one-cell notes and a header pasted twice, so the date column stays a date', () => {
    // Why: one "January" line or a second header row turned Date into text (no trend chart) and added rows.
    const text = 'Date,Region,Revenue\nJanuary\n2024-01-05,North,100\n2024-01-06,South,200\nDate,Region,Revenue\nFebruary\n2024-02-05,North,300\nNote: prices exclude tax\n';
    const { raw, ds } = open(text);
    expect(ds.columns[0].type).toBe('date');
    expect(ds.rows).toHaveLength(3);
    expect(sum(text, 'Revenue')).toBe(600);
    expect(raw.notes?.join(' ')).toMatch(/repeated header/);
    // …but a real row with one number in it is kept: dropping it would lose money.
    expect(open('Date,Region,Revenue\n2024-01-05,North,100\n,,250\n').ds.rows).toHaveLength(2);
  });

  it('does not add up store numbers and other ID columns as if they were money', () => {
    // Why: "Store #" 101+102+… appeared as a headline number next to Revenue.
    const { ds } = open('Store #,storeId,Store No,# Orders,Revenue\n101,7,3,5,100\n102,8,4,6,200\n101,7,3,2,50\n');
    expect(pickMeasures(ds).map((c) => c.name)).toEqual(['Revenue', '# Orders']);
  });

  it('shows a fixed-price Amount column as a headline number, and notices values that change after row 500', () => {
    // Why: a $9.99 subscription export had no Amount card, so the dashboard showed only row counts.
    const fixed = open('Date,Plan,Amount\n' + Array.from({ length: 20 }, (_, i) => `2024-01-${String(i + 1).padStart(2, '0')},Basic,9.99`).join('\n')).ds;
    expect(pickMeasures(fixed).map((c) => c.name)).toEqual(['Amount']);
    const late = open('Date,Seats\n' + Array.from({ length: 600 }, (_, i) => `2024-01-01,${i < 550 ? 1 : 3}`).join('\n')).ds;
    expect(pickMeasures(late).map((c) => c.name)).toEqual(['Seats']);
    // A column that never changes and is not called revenue/amount is still left out (a version or flag).
    expect(pickMeasures(open('Item,Version,Units\na,2,1\nb,2,4\n').ds).map((c) => c.name)).toEqual(['Units']);
  });

  it('adds up line totals, postage and mileage, and decides a margin by its values', () => {
    // Why: "Total Price" and "Postage" were averaged, so the card showed a typical order, not the total.
    const c = (name: string) => ({ index: 0, name, type: 'number' as const, detected: 'number' as const });
    for (const n of ['Total Price', 'Postage', 'Mileage', 'Price Total']) expect(defaultAgg(c(n)), n).toBe('sum');
    for (const n of ['Average order total', 'Age', 'Margin %', 'Unit Price']) expect(defaultAgg(c(n)), n).toBe('avg');
    expect(defaultAgg(c('Gross Margin'), open('Gross Margin\n1250.00\n980.50\n').ds)).toBe('sum');
    expect(defaultAgg(c('Gross Margin'), open('Gross Margin\n35%\n41%\n').ds)).toBe('avg');
  });

  it('"Last 12 months" covers whole calendar months, including 29 February', () => {
    // Why: 365 days dropped 1 January from a leap year's "last 12 months".
    const r = presetRange('12m', [Date.UTC(2024, 0, 1), Date.UTC(2024, 11, 31)])!;
    expect(r[0]).toBe(Date.UTC(2024, 0, 1));
    expect(r[1]).toBe(Date.UTC(2025, 0, 1));
  });
});

describe('one column per month ("wide" sheets)', () => {
  it('turns Region, Jan, Feb, Mar… into one row per month, so there is a trend, and leaves the Total column out', () => {
    // Why: each month showed up as its own unrelated number card and there was no trend chart;
    // keeping "Total" would have counted every month twice.
    const text = '2024 Sales by region\nRegion,Jan,Feb,Mar,Total\nNorth,100,110,120,330\nSouth,200,,220,420\n';
    const { raw, ds } = open(text);
    expect(raw.headers).toEqual(['Region', 'Month', 'Value']);
    expect(ds.rows).toHaveLength(5); // South has no February figure: no made-up zero row
    expect(ds.columns[1].type).toBe('date');
    expect(ds.rows[0][1]).toBe(Date.UTC(2024, 0, 1));
    expect(sum(text, 'Value')).toBe(750);
    expect(raw.notes?.join(' ')).toMatch(/2024 was taken from the title/);
    expect(raw.notes?.join(' ')).toMatch(/“Total” column was left out/);
  });

  it('reads years from the headings and rolls a July–June year over into January', () => {
    const named = open('Item,Jan-24,Feb-24,Mar-24\na,1,2,3\n').ds;
    expect(named.rows.map((r) => r[1])).toEqual([Date.UTC(2024, 0, 1), Date.UTC(2024, 1, 1), Date.UTC(2024, 2, 1)]);
    const fiscal = open('FY 2023 budget\nDept,Jul,Aug,Sep,Oct,Nov,Dec,Jan,Feb\nOps,1,1,1,1,1,1,1,1\n').ds;
    expect(fiscal.rows.map((r) => new Date(r[1] as number).toISOString().slice(0, 7))).toEqual(['2023-07', '2023-08', '2023-09', '2023-10', '2023-11', '2023-12', '2024-01', '2024-02']);
    const chinese = open('門市,2024年1月,2024年2月,2024年3月\n台北,5,6,7\n').ds;
    expect(chinese.rows.map((r) => r[1])).toEqual([Date.UTC(2024, 0, 1), Date.UTC(2024, 1, 1), Date.UTC(2024, 2, 1)]);
  });

  it('reads month headings that Excel stored as dates', () => {
    const raw = toRawTable('x.xlsx', [['Region', new Date(2024, 0, 1), new Date(2024, 1, 1), new Date(2024, 2, 1)], ['North', 1, 2, 3]]);
    expect(raw.headers).toEqual(['Region', 'Month', 'Value']);
    expect(raw.rows.map((r) => r[1])).toEqual(['2024-01-01', '2024-02-01', '2024-03-01']);
    // …and names them as months in the note, not as a raw date-time.
    expect(raw.notes?.join(' ')).toMatch(/Jan 2024 … Mar 2024/);
  });

  it('leaves normal sheets alone: two month columns, months out of order, or names under the months', () => {
    // Why: reshaping a file that isn't month-by-month would scramble it.
    expect(open('Region,Jan,Feb\nNorth,1,2\n').raw.headers).toEqual(['Region', 'Jan', 'Feb']);
    expect(open('Region,Jan,Mar,May\nNorth,1,2,3\n').raw.headers).toEqual(['Region', 'Jan', 'Mar', 'May']);
    expect(open('Shift,Jan,Feb,Mar\nMorning,Ann,Bob,Cy\nEvening,Dee,Ed,Flo\n').raw.headers).toEqual(['Shift', 'Jan', 'Feb', 'Mar']);
    expect(open('Date,Region,Revenue\n2024-01-05,North,100\n').raw.headers).toEqual(['Date', 'Region', 'Revenue']);
  });
});
