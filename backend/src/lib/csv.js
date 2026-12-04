// RFC 4180 CSV writer/parser. Zero dependencies.
// Writer also neutralises spreadsheet formula injection (OWASP "CSV injection").

function escapeCell(value) {
  if (value === null || value === undefined) return '';
  let s = value instanceof Date ? value.toISOString() : String(value);
  // Cells starting with = + - @ (or tab/CR) are executed as formulas by Excel/Sheets.
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * @param {Array<object>} rows
 * @param {Array<{key: string|function, header: string}>} columns
 */
function toCSV(rows, columns) {
  const head = columns.map((c) => escapeCell(c.header)).join(',');
  const body = rows.map((r) =>
    columns.map((c) => escapeCell(typeof c.key === 'function' ? c.key(r) : r[c.key])).join(',')
  );
  return [head, ...body].join('\r\n') + '\r\n';
}

/** Parse CSV text into an array of objects keyed by (trimmed) header names. */
function parseCSV(text) {
  const rows = [];
  let row = [], cell = '', inQuotes = false;
  const src = String(text).replace(/^﻿/, ''); // strip BOM
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }

  const nonEmpty = rows.filter((r) => r.some((c) => c.trim() !== ''));
  if (!nonEmpty.length) return [];
  const headers = nonEmpty[0].map((h) => h.trim());
  return nonEmpty.slice(1).map((r) =>
    Object.fromEntries(headers.map((h, idx) => [h, (r[idx] ?? '').trim()]))
  );
}

module.exports = { toCSV, parseCSV, escapeCell };
