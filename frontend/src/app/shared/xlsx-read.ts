/** Reads the first sheet of an .xlsx file as rows of text. A workbook is a zip of XML files. */
export async function readXlsx(file: Blob): Promise<string[][]> {
  const buffer = await file.arrayBuffer();
  const view = new DataView(buffer);
  let end = buffer.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('This is not an Excel (.xlsx) file');

  const entries = new Map<string, { method: number; size: number; offset: number }>();
  let at = view.getUint32(end + 16, true);
  for (let i = 0; i < view.getUint16(end + 10, true); i++) {
    const length = view.getUint16(at + 28, true);
    entries.set(new TextDecoder().decode(new Uint8Array(buffer, at + 46, length)),
      { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), offset: view.getUint32(at + 42, true) });
    at += 46 + length + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }

  const xml = async (name: string): Promise<Document | null> => {
    const entry = entries.get(name);
    if (!entry) return null;
    const start = entry.offset + 30 + view.getUint16(entry.offset + 26, true) + view.getUint16(entry.offset + 28, true);
    const data = new Blob([new Uint8Array(buffer, start, entry.size)]);
    const stream = entry.method ? data.stream().pipeThrough(new DecompressionStream('deflate-raw')) : data.stream();
    return new DOMParser().parseFromString(await new Response(stream).text(), 'application/xml');
  };
  const all = (node: Document | Element, tag: string) => Array.from(node.getElementsByTagName(tag));

  const strings = await xml('xl/sharedStrings.xml');
  const shared = strings ? all(strings, 'si').map(si => all(si, 't').map(t => t.textContent).join('')) : [];
  const first = [...entries.keys()].filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))[0];
  const sheet = first ? await xml(first) : null;
  if (!sheet) throw new Error('The workbook has no sheet');

  const rows: string[][] = [];
  for (const row of all(sheet, 'row')) {
    const cells: string[] = [];
    for (const cell of all(row, 'c')) {
      const letters = cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0];
      const index = letters ? [...letters].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1 : cells.length;
      const type = cell.getAttribute('t');
      const value = all(cell, 'v')[0]?.textContent ?? '';
      cells[index] = type === 's' ? shared[Number(value)] ?? '' : type === 'inlineStr' ? all(cell, 't').map(t => t.textContent).join('') : value;
    }
    rows.push(Array.from(cells, c => (c ?? '').trim()));
  }
  return rows.filter(r => r.some(c => c));
}
