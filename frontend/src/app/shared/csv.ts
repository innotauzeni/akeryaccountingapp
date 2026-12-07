/** Splits CSV text, including quoted cells that contain commas or line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell.replace(/\r$/, '')]);
  return rows.filter(r => r.some(v => v.trim()));
}

/** Rows keyed by the heading row, ignoring the case of headings. */
export function csvRecords(text: string): ((name: string) => string | null)[] {
  const [head = [], ...rows] = parseCsv(text);
  const headings = head.map(h => h.trim().toLowerCase());
  return rows.map(r => (name: string) => r[headings.indexOf(name.toLowerCase())]?.trim() || null);
}

export function downloadCsv(name: string, rows: unknown[][]): void {
  // A leading apostrophe stops spreadsheets running text as a formula.
  const cell = (v: unknown) =>
    `"${(typeof v === 'string' ? v.replace(/^[=+\-@\t\r]/, "'$&") : String(v ?? '')).replace(/"/g, '""')}"`;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(['﻿' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}
