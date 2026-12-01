import { describe, expect, it } from 'vitest';
import { fetchTables, nameFromUrl, toDownloadUrl } from './remote';

const fake = (body: string, init: ResponseInit = {}) => (async () => new Response(body, init)) as unknown as typeof fetch;

describe('turning the link people copy into one that downloads data', () => {
  it('turns a Google Sheets share link into a CSV export of the same tab', () => {
    // Why: people paste the link from the address bar or the Share box. Fetching that gives a web
    // page, not the data, and the tab they were looking at (gid) must be the one that loads.
    expect(toDownloadUrl('https://docs.google.com/spreadsheets/d/AbC_123/edit#gid=456')).toBe(
      'https://docs.google.com/spreadsheets/d/AbC_123/export?format=csv&gid=456',
    );
    expect(toDownloadUrl('https://docs.google.com/spreadsheets/d/AbC_123/edit?usp=sharing')).toBe(
      'https://docs.google.com/spreadsheets/d/AbC_123/export?format=csv&gid=0',
    );
  });
  it('turns a "Publish to web" page link into its CSV version', () => {
    expect(toDownloadUrl('https://docs.google.com/spreadsheets/d/e/2PACX-xyz/pubhtml?gid=7')).toBe(
      'https://docs.google.com/spreadsheets/d/e/2PACX-xyz/pub?gid=7&single=true&output=csv',
    );
  });
  it('leaves a direct file link alone and refuses anything that is not a web link', () => {
    expect(toDownloadUrl('https://example.com/data/sales.csv')).toBe('https://example.com/data/sales.csv');
    expect(() => toDownloadUrl('javascript:alert(1)')).toThrow(/https/);
    expect(() => toDownloadUrl('sales.csv')).toThrow(/link/);
  });
  it('names the data after the file in the link', () => {
    expect(nameFromUrl('https://example.com/exports/sales%202025.csv')).toBe('sales 2025.csv');
    expect(nameFromUrl('https://docs.google.com/spreadsheets/d/x/export?format=csv')).toBe('Google Sheet');
  });
});

describe('downloading', () => {
  it('reads a CSV link into a table', async () => {
    const [t] = await fetchTables('https://example.com/s.csv', fake('date,amount\n2025-01-01,5', { headers: { 'content-type': 'text/csv' } }));
    expect(t.headers).toEqual(['date', 'amount']);
    expect(t.rows).toHaveLength(1);
  });
  it('says so when the link is a web page instead of data, rather than charting the page', async () => {
    // Why: a private Google Sheet answers with a sign-in page and status 200. Read as CSV, that
    // becomes a "dashboard" of HTML fragments.
    const page = fake('<!DOCTYPE html><html><body>Sign in</body></html>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
    await expect(fetchTables('https://docs.google.com/spreadsheets/d/x/edit', page)).rejects.toThrow(/web page/);
  });
  it('explains a sign-in wall and a missing file in plain words', async () => {
    await expect(fetchTables('https://example.com/s.csv', fake('', { status: 403 }))).rejects.toThrow(/Anyone with the link/);
    await expect(fetchTables('https://example.com/s.csv', fake('', { status: 404 }))).rejects.toThrow(/404/);
    const offline = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    await expect(fetchTables('https://example.com/s.csv', offline)).rejects.toThrow(/direct downloads/);
  });
});
