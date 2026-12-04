// Vercel Serverless Function — Live Google Sheets CSV Proxy (zero-dependency)
// Fetches all 4 tabs directly from Google Sheets CSV export (preserving all Column A text headers)

const SPREADSHEET_ID = '1Fb0ooGlDMJuxW8knkT4Cdohst0EyavSxG1tZFDlTSMU';

const SHEET_TABS = [
  { name: 'DIT DES 2026', gid: '1714514385' },
  { name: 'SATRES DES 2026', gid: '936438633' },
  { name: 'DIT NOV 2026', gid: '0' },
  { name: 'SATRES NOV 2026', gid: '1152906543' }
];

function parseCsvToRows(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('CDN-Cache-Control', 'no-store');
  res.setHeader('Vercel-CDN-Cache-Control', 'no-store');

  const ts = Date.now();
  const settled = await Promise.allSettled(
    SHEET_TABS.map(async tab => {
      const url = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/export?format=csv&gid=${tab.gid}&_ts=${ts}`;
      const resp = await fetch(url, {
        headers: { 'Cache-Control': 'no-cache' },
        redirect: 'follow'
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${tab.name}`);
      const csvText = await resp.text();
      if (csvText.trim().startsWith('<!DOCTYPE') || csvText.trim().startsWith('<html')) {
        throw new Error(`Received HTML instead of CSV for ${tab.name}`);
      }
      return { name: tab.name, rows: parseCsvToRows(csvText) };
    })
  );

  const sheets = {};
  const errors = [];
  for (let i = 0; i < settled.length; i++) {
    const item = settled[i];
    if (item.status === 'fulfilled') {
      sheets[item.value.name] = item.value.rows;
    } else {
      errors.push({ sheet: SHEET_TABS[i].name, message: String(item.reason && item.reason.message || item.reason) });
    }
  }

  if (Object.keys(sheets).length === 0) {
    res.statusCode = 502;
    res.end(JSON.stringify({ ok: false, error: 'Failed to fetch Google Sheets', errors }));
    return;
  }

  res.statusCode = 200;
  res.end(JSON.stringify({
    ok: true,
    spreadsheetId: SPREADSHEET_ID,
    fetchedAt: new Date().toISOString(),
    sheets,
    errors
  }));
};
