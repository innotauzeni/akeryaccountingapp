/** Reads the statement files banks and Pastel users deal in: CSV, OFX/QFX, QIF and MT940. */

export interface StatementLine { date: string; description: string; reference: string; amount: number }
export type Role = '' | 'date' | 'description' | 'reference' | 'amount' | 'in' | 'out';
export interface Table { headings: string[]; rows: string[][]; roles: Role[] }

const clip = (text: string, max: number) => text.replace(/\s+/g, ' ').trim().slice(0, max);

export function fileKind(name: string, text: string): 'ofx' | 'qif' | 'mt940' | 'csv' {
  if (/<OFX>|<STMTTRN>/i.test(text)) return 'ofx';
  if (/^!Type:/im.test(text) || /\.qif$/i.test(name)) return 'qif';
  if (/^:61:/m.test(text)) return 'mt940';
  return 'csv';
}

/** yyyy-mm-dd, or null when the text is not a date. */
export function parseDate(text: string, monthFirst = false): string | null {
  const t = text.trim();
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  let y: number, m: number, d: number, found: RegExpMatchArray | null;
  if ((found = t.match(/^(\d{4})[-/.]?(\d{2})[-/.]?(\d{2})/))) [y, m, d] = [+found[1], +found[2], +found[3]];
  else if ((found = t.match(/^(\d{1,2})[-/. ]([A-Za-z]{3})[A-Za-z]*[-/. ,]+(\d{2,4})/))) [d, m, y] = [+found[1], months.indexOf(found[2].toLowerCase()) + 1, +found[3]];
  else if ((found = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.'](\d{2,4})/))) {
    [d, m, y] = [+found[1], +found[2], +found[3]];
    if (monthFirst) [d, m] = [m, d];
  } else return null;
  if (y < 100) y += 2000;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date.toISOString().slice(0, 10) : null;
}

/** Handles 1,234.56 · 1.234,56 · (50.00) · 50.00- · 50.00 DR. Returns null for anything else. */
export function parseAmount(text: string): number | null {
  let t = text.trim().replace(/[^\d.,()\-+A-Za-z]/g, '');
  if (!t) return null;
  let sign = 1;
  if (/^\(.*\)$/.test(t) || /(dr|-)$/i.test(t) || t.startsWith('-')) sign = -1;
  t = t.replace(/^(USD|ZWG|ZAR|ZWL|US)/i, '').replace(/(cr|dr)$/i, '').replace(/[()+\-]/g, '');
  if (/,\d{1,2}$/.test(t) && !/\.\d*$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else t = t.replace(/,/g, '');
  return /^\d+(\.\d+)?$/.test(t) ? sign * Number(t) : null;
}

export function parseOfx(text: string): StatementLine[] {
  return text.split(/<STMTTRN>/i).slice(1).map(block => {
    const body = block.split(/<\/STMTTRN>|<\/BANKTRANLIST>/i)[0];
    const tag = (name: string) => (body.match(new RegExp(`<${name}>([^<\\r\\n]*)`, 'i'))?.[1] ?? '').trim()
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    const name = tag('NAME'), memo = tag('MEMO');
    return {
      date: parseDate(tag('DTPOSTED').slice(0, 8)) ?? '',
      description: clip([name, memo === name ? '' : memo].filter(Boolean).join(' ') || tag('TRNTYPE'), 250),
      reference: clip(tag('CHECKNUM') || tag('REFNUM') || tag('FITID'), 100),
      amount: parseAmount(tag('TRNAMT')) ?? 0,
    };
  });
}

export function parseQif(text: string, monthFirst = false): StatementLine[] {
  return text.split(/^\^.*$/m).map(block => {
    const field = (code: string) => (block.match(new RegExp(`^${code}(.*)$`, 'm'))?.[1] ?? '').trim();
    return {
      date: parseDate(field('D').replace(/\s/g, ''), monthFirst) ?? '',
      description: clip([field('P'), field('M')].filter(Boolean).join(' ') || 'Transaction', 250),
      reference: clip(field('N'), 100),
      amount: parseAmount(field('T') || field('U')) ?? 0,
    };
  }).filter(l => l.date || l.amount);
}

export function parseMt940(text: string): StatementLine[] {
  const fields = text.replace(/\r/g, '').split(/\n(?=:\d{2}[A-Z]?:)/);
  const lines: StatementLine[] = [];
  for (const field of fields) {
    // value date, optional entry date, debit/credit (R = reversal), optional funds code, amount, type, reference
    const entry = field.match(/^:61:(\d{6})(?:\d{4})?(RC|RD|C|D)[A-Z]?(\d+,\d*)[A-Z][A-Z0-9]{3}([^\n]*)/);
    if (entry) {
      const [, date, side, amount, reference] = entry;
      lines.push({
        date: parseDate(`20${date}`) ?? '',
        description: 'Transaction',
        reference: clip(reference.split('//')[0].replace('NONREF', ''), 100),
        amount: (side === 'C' || side === 'RD' ? 1 : -1) * Number(amount.replace(',', '.')),
      });
    } else if (field.startsWith(':86:') && lines.length) {
      lines[lines.length - 1].description = clip(field.slice(4).replace(/\?\d{2}/g, ' '), 250) || 'Transaction';
    }
  }
  return lines;
}

function splitCsv(text: string): string[][] {
  text = text.replace(/^﻿/, '');
  const head = text.split('\n').slice(0, 10).join('\n');
  const delimiter = [',', ';', '\t'].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === delimiter) { row.push(cell.trim()); cell = ''; }
    else if (c === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) rows.push([...row, cell.trim()]);
  return rows.filter(r => r.some(v => v));
}

/** The heading row may sit below the bank's own preamble. Columns are guessed and can be corrected. */
export function readCsv(text: string): Table {
  const rows = splitCsv(text);
  const at = Math.max(rows.findIndex(r => r.some(c => /date/i.test(c)) && r.length > 1), 0);
  const headings = rows[at] ?? [];
  const patterns: [Role, RegExp][] = [
    ['date', /date/i], ['in', /^(money in|credit|deposit|paid in|cr)/i], ['out', /^(money out|debit|withdrawal|paid out|dr)/i],
    ['amount', /amount|value$/i], ['description', /desc|narrat|detail|particular|payee|transaction$/i], ['reference', /ref|cheque|check/i],
  ];
  const taken = new Set<Role>();
  const roles = headings.map(h => {
    const role = patterns.find(([r, p]) => !taken.has(r) && p.test(h.trim()) && !/balance/i.test(h))?.[0] ?? '';
    if (role) taken.add(role);
    return role;
  });
  return { headings, rows: rows.slice(at + 1), roles };
}

/** Rows without a date or an amount (totals, balances, footers) are left out and counted. */
export function mapCsv(table: Table, monthFirst = false): { lines: StatementLine[]; skipped: number } {
  const cell = (row: string[], role: Role) => {
    const i = table.roles.indexOf(role);
    return i < 0 ? '' : row[i] ?? '';
  };
  const lines: StatementLine[] = [];
  let skipped = 0;
  for (const row of table.rows) {
    const date = parseDate(cell(row, 'date'), monthFirst);
    const money = table.roles.includes('amount') ? parseAmount(cell(row, 'amount'))
      : Math.abs(parseAmount(cell(row, 'in')) ?? 0) - Math.abs(parseAmount(cell(row, 'out')) ?? 0);
    if (!date || !money) { skipped++; continue; }
    lines.push({
      date, amount: Math.round(money * 10000) / 10000,
      description: clip(cell(row, 'description') || cell(row, 'reference') || 'Transaction', 250),
      reference: clip(cell(row, 'reference'), 100),
    });
  }
  return { lines, skipped };
}
