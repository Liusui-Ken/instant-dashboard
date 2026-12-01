// Opening data from a link instead of a file, so a bookmarked dashboard (?src=...) always shows
// the latest data. The browser downloads the link directly; nothing goes through a server of ours.
import { MAX_BYTES, parseCsvText, parseFile } from './parse';
import type { RawTable } from './types';

/**
 * Turns the link people copy into one that downloads the data.
 * Google Sheets: the "Share" link (…/edit#gid=123) becomes a CSV export of that tab, and a
 * "Publish to web" link (…/pubhtml) becomes its CSV version. Anything else is used as it is.
 * Throws for anything that isn't an http(s) link.
 */
export function toDownloadUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error('That doesn’t look like a link. It should start with https://');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Only https:// links can be opened.');
  if (url.hostname === 'docs.google.com' && url.pathname.startsWith('/spreadsheets/')) {
    const published = url.pathname.match(/^\/spreadsheets\/d\/e\/([^/]+)\/pub(?:html)?/);
    if (published) {
      const out = new URL(`https://docs.google.com/spreadsheets/d/e/${published[1]}/pub`);
      const gid = url.searchParams.get('gid');
      if (gid) out.searchParams.set('gid', gid);
      out.searchParams.set('single', 'true');
      out.searchParams.set('output', 'csv');
      return out.toString();
    }
    const id = url.pathname.match(/^\/spreadsheets\/d\/([^/]+)/)?.[1];
    if (id) {
      const gid = url.hash.match(/gid=(\d+)/)?.[1] ?? url.searchParams.get('gid') ?? '0';
      return `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${gid}`;
    }
  }
  return url.toString();
}

/** A readable name for the header bar: the file name in the link, or the site. */
export function nameFromUrl(link: string): string {
  const url = new URL(link);
  if (url.hostname === 'docs.google.com') return 'Google Sheet';
  const last = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() ?? '');
  return /\.\w{2,4}$/.test(last) ? last : url.hostname;
}

const EXCEL = /\.(xlsx|xls|xlsm|ods)$/i;

export async function fetchTables(link: string, fetcher: typeof fetch = fetch): Promise<RawTable[]> {
  const url = toDownloadUrl(link);
  let res: Response;
  try {
    res = await fetcher(url, { cache: 'no-store' });
  } catch {
    throw new Error(
      'The browser couldn’t download that link. The site has to allow direct downloads: a Google Sheet shared with “Anyone with the link” or published to the web as CSV works, as does a direct link to a .csv or .xlsx file.',
    );
  }
  if (!res.ok) {
    throw new Error(
      res.status === 401 || res.status === 403
        ? 'That link needs a sign-in. Share the sheet with “Anyone with the link” (viewer), or publish it to the web as CSV.'
        : `That link answered “${res.status}”. Check that it still exists.`,
    );
  }
  const type = res.headers.get('content-type') ?? '';
  const name = nameFromUrl(url);
  const size = Number(res.headers.get('content-length') ?? 0);
  if (size > MAX_BYTES) throw new Error(`That file is ${(size / 1048576).toFixed(0)} MB. The limit is 50 MB.`);
  if (EXCEL.test(name) || /spreadsheetml|ms-excel|opendocument\.spreadsheet/.test(type)) {
    const blob = await res.blob();
    const ext = EXCEL.test(name) ? '' : '.xlsx';
    return (await parseFile(new File([blob], name + ext))).tables;
  }
  const text = await res.text();
  // A sign-in page or a "file preview" page comes back as HTML with status 200.
  if (/text\/html/.test(type) || /^\s*<(!doctype|html)/i.test(text)) {
    throw new Error(
      'That link opens a web page, not the data. For Google Sheets: Share → “Anyone with the link”, or File → Share → Publish to web → CSV. For other sites, use the direct download link.',
    );
  }
  return [parseCsvText(name, text)];
}
