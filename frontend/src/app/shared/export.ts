/** Real Excel (with live formulas) and PDF downloads. */

export type Cell = string | number | null | { f: string; v: number };
export interface SheetRow { cells: Cell[]; style?: 'title' | 'head' | 'bold' }

export const column = (index: number): string => String.fromCharCode(65 + index);

function save(name: string, data: BlobPart, type: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([data], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

const xml = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function sheetXml(rows: SheetRow[], widths: number[]): string {
  const body = rows.map((row, r) => {
    const cells = row.cells.map((cell, c) => {
      if (cell === null || cell === '') return '';
      const ref = `${column(c)}${r + 1}`;
      const style = row.style === 'title' ? 4 : row.style === 'head' ? 3 : typeof cell === 'string' ? (row.style ? 1 : 0) : (row.style ? 5 : 2);
      // Text is stored as text, so a description starting with "=" is never run as a formula.
      if (typeof cell === 'string') return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(cell)}</t></is></c>`;
      if (typeof cell === 'number') return `<c r="${ref}" s="${style}"><v>${cell}</v></c>`;
      return `<c r="${ref}" s="${style}"><f>${xml(cell.f)}</f><v>${cell.v}</v></c>`;
    }).join('');
    return `<row r="${r + 1}">${cells}</row>`;
  }).join('');
  const cols = widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  return `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${cols}</cols><sheetData>${body}</sheetData>`
    + `<pageSetup orientation="landscape" paperSize="9"/></worksheet>`;
}

const STYLES = '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
  + '<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font>'
  + '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font></fonts>'
  + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
  + '<fill><patternFill patternType="solid"><fgColor rgb="FF0B2A66"/></patternFill></fill></fills>'
  + '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="6">'
  + '<xf/><xf fontId="1" applyFont="1"/><xf numFmtId="4" applyNumberFormat="1"/><xf fontId="2" fillId="2" applyFont="1" applyFill="1"/>'
  + '<xf fontId="3" applyFont="1"/><xf numFmtId="4" fontId="1" applyNumberFormat="1" applyFont="1"/></cellXfs></styleSheet>';

const CRC = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});

/** A zip with its files stored as they are, which is all a spreadsheet needs. */
function zip(files: [string, string][]): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder(), parts: Uint8Array[] = [], directory: Uint8Array[] = [];
  let offset = 0;
  const record = (size: number, fill: (v: DataView) => void) => {
    const bytes = new Uint8Array(size);
    fill(new DataView(bytes.buffer));
    return bytes;
  };
  for (const [name, text] of files) {
    const path = encoder.encode(name), data = encoder.encode(text);
    const crc = (data.reduce((c, b) => CRC[(c ^ b) & 255] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;
    const shared = (v: DataView, at: number) => {
      v.setUint16(at, 20, true);
      v.setUint32(at + 10, crc, true);
      v.setUint32(at + 14, data.length, true);
      v.setUint32(at + 18, data.length, true);
      v.setUint16(at + 22, path.length, true);
    };
    parts.push(record(30, v => { v.setUint32(0, 0x04034b50, true); shared(v, 4); }), path, data);
    const at = offset;
    directory.push(record(46, v => { v.setUint32(0, 0x02014b50, true); v.setUint16(4, 20, true); shared(v, 6); v.setUint32(42, at, true); }), path);
    offset += 30 + path.length + data.length;
  }
  const size = directory.reduce((t, d) => t + d.length, 0);
  const end = record(22, v => {
    v.setUint32(0, 0x06054b50, true);
    v.setUint16(8, files.length, true);
    v.setUint16(10, files.length, true);
    v.setUint32(12, size, true);
    v.setUint32(16, offset, true);
  });
  const all = [...parts, ...directory, end];
  const out = new Uint8Array(all.reduce((t, p) => t + p.length, 0));
  all.reduce((at, p) => (out.set(p, at), at + p.length), 0);
  return out;
}

export function downloadExcel(name: string, rows: SheetRow[], widths: number[]): void {
  const ns = 'http://schemas.openxmlformats.org';
  const type = 'application/vnd.openxmlformats-officedocument';
  const rels = (target: [string, string][]) => `<Relationships xmlns="${ns}/package/2006/relationships">`
    + target.map(([kind, path], i) => `<Relationship Id="rId${i + 1}" Type="${ns}/officeDocument/2006/relationships/${kind}" Target="${path}"/>`).join('')
    + '</Relationships>';
  save(`${name}.xlsx`, zip([
    ['[Content_Types].xml', `<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`
      + `<Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.spreadsheetml.sheet.main+xml"/>`
      + `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}.spreadsheetml.worksheet+xml"/>`
      + `<Override PartName="/xl/styles.xml" ContentType="${type}.spreadsheetml.styles+xml"/></Types>`],
    ['_rels/.rels', rels([['officeDocument', 'xl/workbook.xml']])],
    ['xl/workbook.xml', `<workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships">`
      + '<sheets><sheet name="Report" sheetId="1" r:id="rId1"/></sheets><calcPr fullCalcOnLoad="1"/></workbook>'],
    ['xl/_rels/workbook.xml.rels', rels([['worksheet', 'worksheets/sheet1.xml'], ['styles', 'styles.xml']])],
    ['xl/styles.xml', STYLES],
    ['xl/worksheets/sheet1.xml', sheetXml(rows, widths)],
  ]), `${type}.spreadsheetml.sheet`);
}

/** The same rows as a PDF; rows of style "title" become the heading above the table. */
export async function downloadPdf(name: string, rows: SheetRow[]): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const head = rows.findIndex(r => r.style === 'head');
  const titles = rows.slice(0, Math.max(head, 0)).filter(r => r.cells.some(c => c));
  const body = rows.slice(head + 1);
  const columns = rows[head].cells.length;
  const doc = new jsPDF({ orientation: columns > 4 ? 'landscape' : 'portrait' });
  let y = 14;
  titles.forEach((r, i) => {
    doc.setFontSize(i ? 10 : 15);
    doc.text(String(r.cells[0]), 14, y);
    y += i ? 5 : 7;
  });
  const money = (n: number) => n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const text = (c: Cell) => c === null ? '' : typeof c === 'string' ? c : money(typeof c === 'number' ? c : c.v);
  const numeric = new Set(body.flatMap(r => r.cells.map((c, i) => c !== null && typeof c !== 'string' ? i : -1)));
  autoTable(doc, {
    startY: y,
    head: [rows[head].cells.map(text)],
    body: body.map(r => Array.from({ length: columns }, (_, i) => text(r.cells[i] ?? null))),
    styles: { fontSize: 8, cellPadding: 1.5 },
    headStyles: { fillColor: [11, 42, 102] },
    didParseCell: data => {
      if (numeric.has(data.column.index)) data.cell.styles.halign = 'right';
      if (data.section === 'body' && body[data.row.index]?.style) data.cell.styles.fontStyle = 'bold';
    },
  });
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFontSize(8);
    doc.text(`Page ${p} of ${pages}`, doc.internal.pageSize.getWidth() - 14, doc.internal.pageSize.getHeight() - 6, { align: 'right' });
  }
  doc.save(`${name}.pdf`);
}
