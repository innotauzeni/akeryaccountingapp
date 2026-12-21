const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** A till slip for a bill or token that went through. */
export function printReceipt(t: any, company: string, tokens: string[]): void {
  const w = window.open('', '_blank');
  if (!w) throw new Error('Allow pop-ups for this site to print');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Receipt ${esc(t.number)}</title><style>
    body{font:13px/1.5 "Segoe UI",Arial,sans-serif;color:#111;margin:20px auto;max-width:340px} h1{font-size:17px;margin:0;text-align:center} .c{text-align:center} hr{border:0;border-top:1px dashed #888}
    .token{font:700 20px/1.3 Consolas,monospace;letter-spacing:2px;text-align:center;margin:8px 0} table{width:100%} td:last-child{text-align:right} @media print{button{display:none}}</style></head><body>
    <button onclick="print()" style="float:right;padding:6px 12px">Print</button><h1>${esc(company)}</h1><div class="c">${esc(t.serviceName)}</div><hr>
    <table><tr><td>Receipt</td><td>${esc(t.number)}</td></tr><tr><td>Date</td><td>${esc(String(t.createdAt).slice(0, 16))}</td></tr><tr><td>Account</td><td>${esc(t.account)}</td></tr>
    ${t.customerName ? `<tr><td>Name</td><td>${esc(t.customerName)}</td></tr>` : ''}<tr><td>Amount</td><td>${esc(t.currency)} ${Number(t.amount).toFixed(2)}</td></tr>
    ${Number(t.fee) > 0 ? `<tr><td>Fee</td><td>${esc(t.currency)} ${Number(t.fee).toFixed(2)}</td></tr><tr><td><b>Paid</b></td><td><b>${esc(t.currency)} ${(Number(t.amount) + Number(t.fee)).toFixed(2)}</b></td></tr>` : ''}
    ${t.units ? `<tr><td>Units</td><td>${esc(t.units)} kWh</td></tr>` : ''}${t.receiptNumber ? `<tr><td>Provider receipt</td><td>${esc(t.receiptNumber)}</td></tr>` : ''}</table>
    ${tokens.length ? `<hr><div class="c">Token${tokens.length > 1 ? 's' : ''}</div>${tokens.map(k => `<div class="token">${esc(k)}</div>`).join('')}` : ''}
    ${t.voucher ? `<hr><div class="c">Voucher</div><div class="token">${esc(t.voucher)}</div>` : ''}
    <hr><div class="c">Thank you. Keep this slip.</div></body></html>`);
  w.document.close();
}
