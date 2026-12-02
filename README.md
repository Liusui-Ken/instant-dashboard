# Instant Dashboard

**Drop a CSV or Excel file and get an interactive dashboard in seconds: KPI cards, trend and breakdown charts, filters, a chart builder and clean exports.** Everything runs in the browser, so the file is never uploaded anywhere.

**[▶ Live demo](https://liusui-ken.github.io/instant-dashboard/)** · open with sample data: [sales](https://liusui-ken.github.io/instant-dashboard/?demo=sales) · [marketing](https://liusui-ken.github.io/instant-dashboard/?demo=marketing)

![Dashboard, light mode](docs/screenshot-light.png)

## What it does

- **Reads real-world spreadsheets.** CSV, TSV, XLSX, XLS and ODS, including multi-sheet workbooks. It handles `$1,234.50`, `12%`, `(300)` accounting negatives, `31/01/2024` vs `01/31/2024`, month names, blank and duplicate headers, and zip codes with leading zeros.
- **Detects column types on its own** (date, number, category, text), with a Columns panel to override any of them. Cells it couldn't read are counted and shown.
- **Reads files the way people actually export them**, and says what it did: skips a title block above the header, leaves out "Total" rows so nothing is counted twice, reads Shopify-style timestamps, 12-hour times, month-only values ("2024-01", "Jan-24"), European numbers and dates ("1.234,50", "05.03.2024"), and CSVs saved by Windows Excel (Western, Big5, UTF-16). When day and month can't be told apart, it picks the reading that keeps the dates together, says so, and lets you flip it.
- **Month-by-month sheets** (Region, Jan, Feb, Mar … Total) are shown as one row per month, so you get a trend line. Total, quarter and budget columns are left out so nothing is counted twice; a Year column dates each row; a profit-and-loss sheet (Revenue, Units, Margin % by month) gets one column per measure.
- **Two date columns** (order date and ship date): pick which one the dashboard uses.
- **Builds the dashboard for you.** It picks headline measures (revenue before cost, averages for prices and ratings), a trend over time at a sensible granularity, and breakdowns by the most useful categories.
- **One filter row drives everything.** Date presets (last 30/90 days, last 12 months, year to date, custom) and searchable multi-select filters for each category. KPI cards compare against the previous period of the same length, and only when the data fully covers that period. When a file ends mid-week or mid-month, that period is drawn dashed and labelled partial, so an unfinished month never looks like a sales drop.
- **Chart builder.** Group by any date or category, choose a measure and aggregation (total, average, min, max, count), split by a second category, and pick day/week/month/quarter/year.
- **Open from a link.** Paste a Google Sheets link (shared with "Anyone with the link" or published as CSV) or a direct .csv/.xlsx link. The page address then ends in `?src=<link>`: bookmark it and the dashboard loads the latest data every time it opens, with a Reload button. The browser downloads the link itself; nothing passes through a server.
- **Exports.** Filtered rows to CSV (protected against spreadsheet formula injection) or to Excel with real date cells. Any chart to PNG.
- **Accessible and responsive.** Every chart has a table view. The color palette is checked for color-blind safety. Light and dark mode, keyboard focus states, and it works on phones.

| Dark mode | Mobile |
|---|---|
| ![Dark mode](docs/screenshot-dark.png) | ![Mobile](docs/screenshot-mobile.png) |

## Try it

- Open the live demo and click a sample, or drop your own file.
- Demo links: `?demo=sales` (4,834 orders, CSV) and `?demo=marketing` (2-sheet Excel workbook).

## Run locally

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # 39 unit tests
npm run build      # static site in dist/ (deploy anywhere, e.g. GitHub Pages)
```

Sample data is generated deterministically by `node scripts/make-samples.mjs`.

## Tech

React 19 + TypeScript, Vite, Apache ECharts, Papa Parse, SheetJS, Vitest.

```
src/lib/infer.ts      number/date parsing, type detection
src/lib/aggregate.ts  filters, group-by with "Other" folding, time series, KPIs
src/lib/export.ts     CSV/Excel export
src/lib/charts.ts     chart options, theme tokens, table views
src/components/       UI
```

The data logic is plain TypeScript with no UI dependencies, so it is fully unit-tested. Each test names the business reason behind it, for example "a month with no sales shows as zero" or "the average of 'Other' is a true average, not an average of averages".

## Customizing for your business

This is a template I adapt for clients: your branding, fixed KPIs and targets, connections to Google Sheets, a database or an API, scheduled email reports, and user log-in.
