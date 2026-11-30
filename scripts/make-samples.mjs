// Generates the demo files in public/samples. Deterministic (seeded), so rebuilding gives the same data.
// Run: node scripts/make-samples.mjs
import { writeFileSync } from 'node:fs';
import * as XLSX from 'xlsx';

let seed = 20241;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = (arr, weights) => {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rand() * total;
  for (let i = 0; i < arr.length; i++) if ((r -= weights[i]) < 0) return arr[i];
  return arr[arr.length - 1];
};
const gauss = () => (rand() + rand() + rand() - 1.5) / 1.5;
const iso = (d) => d.toISOString().slice(0, 10);

// ---------- Sales (CSV) ----------
const catalog = {
  Electronics: [['Wireless Earbuds', 79], ['Smart Watch', 199], ['Bluetooth Speaker', 59], ['USB-C Hub', 39]],
  Home: [['Ceramic Mug Set', 24], ['Linen Throw', 49], ['Desk Lamp', 35], ['Air Purifier', 149]],
  Apparel: [['Rain Jacket', 89], ['Merino T-Shirt', 45], ['Running Socks', 14], ['Canvas Sneakers', 65]],
  Sports: [['Yoga Mat', 32], ['Water Bottle', 19], ['Resistance Bands', 22], ['Trail Backpack', 95]],
  Beauty: [['Face Serum', 38], ['Lip Balm Trio', 12], ['Hair Oil', 27], ['Sunscreen SPF 50', 18]],
};
const cats = Object.keys(catalog);
const regions = ['North America', 'Europe', 'Asia Pacific', 'Latin America'];
const channels = ['Online', 'Retail', 'Wholesale'];
const margin = { Electronics: 0.32, Home: 0.45, Apparel: 0.52, Sports: 0.48, Beauty: 0.61 };

const rows = [['Order Date', 'Order ID', 'Region', 'Channel', 'Category', 'Product', 'Units', 'Unit Price', 'Revenue', 'Cost', 'Profit', 'Customer Rating']];
const start = Date.UTC(2024, 0, 1);
const days = 731; // 2024-01-01 .. 2025-12-31
let id = 10001;
for (let d = 0; d < days; d++) {
  const date = new Date(start + d * 86400000);
  const m = date.getUTCMonth();
  const growth = 1 + (d / days) * 0.35;
  const season = 1 + 0.12 * Math.cos(((m - 6) / 12) * 2 * Math.PI) + (m === 10 ? 0.35 : 0) + (m === 11 ? 0.6 : 0);
  const weekend = [0, 6].includes(date.getUTCDay()) ? 1.15 : 1;
  const orders = Math.max(1, Math.round(5 * growth * season * weekend + gauss() * 2));
  for (let o = 0; o < orders; o++) {
    const region = pick(regions, [42, 30, 20, 8]);
    const channel = pick(channels, [58, 34, 8]);
    const cat = pick(cats, [30, 22, 20, 16, 12]);
    const [product, list] = catalog[cat][Math.floor(rand() * 4)];
    const units = channel === 'Wholesale' ? 6 + Math.floor(rand() * 18) : 1 + Math.floor(rand() * rand() * 5);
    const discount = channel === 'Wholesale' ? 0.8 : rand() < 0.15 ? 0.9 : 1;
    const price = Math.round(list * discount * 100) / 100;
    const revenue = Math.round(price * units * 100) / 100;
    const cost = Math.round(revenue * (1 - margin[cat] + gauss() * 0.04) * 100) / 100;
    const rating = Math.min(5, Math.max(1, Math.round((4.2 + gauss() * 1.1 - (cat === 'Electronics' ? 0.2 : 0)) * 10) / 10));
    rows.push([iso(date), `ORD-${id++}`, region, channel, cat, product, units, price, revenue, cost, Math.round((revenue - cost) * 100) / 100, rating]);
  }
}
const esc = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
writeFileSync('public/samples/sales-2024-2025.csv', rows.map((r) => r.map(esc).join(',')).join('\n') + '\n');
console.log('sales rows', rows.length - 1);

// ---------- Marketing campaigns (Excel, two sheets) ----------
const campaigns = [
  ['Spring Launch', 'Paid Social'], ['Brand Search', 'Search'], ['Newsletter Weekly', 'Email'],
  ['Creator Collab', 'Influencer'], ['Retargeting', 'Display'], ['Holiday Push', 'Paid Social'],
];
const daily = [['Date', 'Campaign', 'Channel', 'Spend', 'Impressions', 'Clicks', 'Conversions', 'Revenue']];
for (let d = 0; d < 180; d++) {
  const local = new Date(2025, 6, 1 + d); // Jul 1 - Dec 27, 2025, written as Excel dates
  for (const [name, ch] of campaigns) {
    if (name === 'Holiday Push' && d < 120) continue;
    if (name === 'Spring Launch' && d > 60) continue;
    const base = { 'Paid Social': 420, Search: 300, Email: 40, Influencer: 250, Display: 160 }[ch];
    const spend = Math.round(base * (1 + gauss() * 0.25) * (name === 'Holiday Push' ? 2.2 : 1) * 100) / 100;
    const ctr = { 'Paid Social': 0.011, Search: 0.05, Email: 0.03, Influencer: 0.018, Display: 0.004 }[ch];
    // Search and email buy fewer, more expensive impressions than social/display.
    const perDollar = { Search: 40, Email: 0 }[ch] ?? 140;
    const impressions = Math.round((ch === 'Email' ? 6000 : spend * perDollar) * (1 + gauss() * 0.2));
    const clicks = Math.round(impressions * ctr * (1 + gauss() * 0.2));
    const conversions = Math.round(clicks * ({ Search: 0.04, Email: 0.035 }[ch] ?? 0.022) * (1 + gauss() * 0.3));
    daily.push([local, name, ch, spend, impressions, clicks, conversions, Math.round(conversions * (58 + gauss() * 12) * 100) / 100]);
  }
}
const budget = [['Campaign', 'Owner', 'Monthly Budget', 'Target CPA'],
  ['Spring Launch', 'Maya', 12000, 25], ['Brand Search', 'Leo', 9000, 15], ['Newsletter Weekly', 'Maya', 1200, 5],
  ['Creator Collab', 'Ana', 7500, 30], ['Retargeting', 'Leo', 5000, 20], ['Holiday Push', 'Ana', 25000, 28]];
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(daily, { cellDates: true, dateNF: 'yyyy-mm-dd' }), 'Daily Performance');
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(budget), 'Budgets');
writeFileSync('public/samples/marketing-campaigns.xlsx', XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
console.log('marketing rows', daily.length - 1);
