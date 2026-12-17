const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const money = (v: unknown) => Number(v ?? 0).toFixed(2);

/** The priced bill of quantities as a quotation for the client (cost rates are never printed). */
export function printQuote(d: any, company: string): void {
  const j = d.job;
  const sections = [...new Set(d.boq.map((b: any) => b.section ?? ''))] as string[];
  const body = sections.map(s => {
    const items = d.boq.filter((b: any) => (b.section ?? '') === s);
    return `${s ? `<tr><th colspan="5">${esc(s)}</th></tr>` : ''}${items.map((b: any) => `<tr><td>${esc(b.description)}</td><td>${esc(b.unit)}</td><td class="n">${esc(b.quantity)}</td><td class="n">${money(b.rate)}</td><td class="n">${money(b.quantity * b.rate)}</td></tr>`).join('')}
      <tr><td colspan="4" class="n"><i>Sub-total</i></td><td class="n"><i>${money(items.reduce((t: number, b: any) => t + b.quantity * b.rate, 0))}</i></td></tr>`;
  }).join('');
  const w = window.open('', '_blank');
  if (!w) throw new Error('Allow pop-ups for this site to print');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Quotation ${esc(j.code)}</title><style>
    body{font:12px/1.45 "Segoe UI",Arial,sans-serif;color:#111;margin:24px;max-width:780px} h1{font-size:19px;margin:0 0 4px} table{width:100%;border-collapse:collapse;margin-top:12px}
    td,th{padding:4px 6px;border-bottom:1px solid #ddd;text-align:left} th{background:#eef2fb} .n{text-align:right} @media print{body{margin:0} button{display:none}}</style></head><body>
    <button onclick="print()" style="float:right;padding:8px 14px">Print or save as PDF</button><h1>${esc(company)}</h1>
    <h1>Quotation: ${esc(j.name)}</h1><div>For ${esc(j.client)} · ${esc(j.site)} · ${esc(j.type)}</div>
    <table><tr><th>Description</th><th>Unit</th><th class="n">Quantity</th><th class="n">Rate</th><th class="n">Amount</th></tr>${body}
    <tr><th colspan="4" class="n">Total before tax</th><th class="n">${money(j.boqValue)}</th></tr></table>
    <p>Retention of ${esc(j.retentionPct)}% is held from each progress payment. Changes to the work are priced as variations and agreed in writing.</p>
    <p style="margin-top:40px">Signed for ${esc(company)}: ______________________ &nbsp; Accepted by client: ______________________</p></body></html>`);
  w.document.close();
}
