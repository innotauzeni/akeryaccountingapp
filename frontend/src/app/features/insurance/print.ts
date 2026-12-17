/** Insurance papers as pages of their own, opened in a new window for printing or saving as PDF. */
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const money = (v: unknown) => Number(v ?? 0).toFixed(2);

function page(company: any, title: string, body: string): void {
  const w = window.open('', '_blank');
  if (!w) throw new Error('Allow pop-ups for this site to print');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    body{font:12px/1.45 "Segoe UI",Arial,sans-serif;color:#111;margin:24px;max-width:820px} h1{font-size:19px;margin:0} h2{font-size:13px;margin:14px 0 4px;border-bottom:2px solid #0b1f4d}
    table{width:100%;border-collapse:collapse} td,th{padding:3px 6px;vertical-align:top;text-align:left} th{border-bottom:1px solid #000} td.k{width:190px;color:#555} .n{text-align:right}
    @media print{body{margin:0} button{display:none}}</style></head><body><button onclick="print()" style="float:right;padding:8px 14px">Print or save as PDF</button>
    <h1>${esc(company.name)}</h1><div>${esc([company.address, company.phone, company.email].filter(Boolean).join(' · '))}</div><h1 style="margin-top:12px">${esc(title)}</h1>${body}</body></html>`);
  w.document.close();
}

const rows = (pairs: [string, unknown][]) => `<table>${pairs.filter(p => p[1] !== null && p[1] !== undefined && p[1] !== '').map(([k, v]) => `<tr><td class="k">${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>`;

/** The quotations side by side, cheapest first. */
export function printQuotation(d: any): void {
  const p = d.policy, quotes = d.quotes.length ? d.quotes : [p];
  const line = (label: string, value: (q: any) => unknown) => `<tr><td class="k">${label}</td>${quotes.map((q: any) => `<td>${esc(value(q))}</td>`).join('')}</tr>`;
  page(d.company, 'Insurance quotation', `<p>Prepared for <b>${esc(p.client)}</b>. Cover for: <b>${esc(p.insured)}</b> (${esc(p.className)}).</p>
    <table><tr><th></th>${quotes.map((q: any) => `<th>${esc(q.insurer)}</th>`).join('')}</tr>
    ${line('Sum insured', q => q.sumInsured === null ? '' : money(q.sumInsured))}${line('Premium', q => `${money(q.premium)} ${q.frequency.toLowerCase()}`)}${line('Excess', q => q.excess)}${line('Cover and conditions', q => q.details)}
    ${line('Cover from', q => `${q.startOn} to ${q.endOn}`)}${line('Valid until', q => q.quoteUntil)}</table>
    <p>Stamp duty and levies are added to the premium where they apply. Cover starts only when you accept a quotation and the premium is paid.</p>${d.note ? `<p>${esc(d.note)}</p>` : ''}`);
}

export function printSchedule(d: any): void {
  const p = d.policy;
  page(d.company, `Policy schedule ${p.number}`, `<h2>Insured</h2>${rows([['Name', p.client], ['Phone', p.clientPhone], ['Address', p.clientAddress]])}
    <h2>Cover</h2>${rows([['Insurer', p.insurer], ["Insurer's policy number", p.insurerRef], ['Class', p.className], ['What is insured', p.insured], ['Cover and conditions', p.details],
      ['Sum insured', p.sumInsured === null ? '' : money(p.sumInsured)], ['Excess', p.excess], ['Period of cover', `${p.startOn} to ${p.endOn}`]])}
    <h2>Premium</h2>${rows([['Premium', `${money(p.premium)} ${p.frequency.toLowerCase()}`], ['Stamp duty and levies', Number(d.levies) ? money(d.levies) : ''], ['Payable each time', money(Number(p.premium) + Number(d.levies))], ['Next due', p.nextPremiumOn]])}
    ${d.note ? `<p>${esc(d.note)}</p>` : ''}<p style="margin-top:40px">Signed for ${esc(d.company.name)}: ______________________</p>`);
}

export function printRenewal(d: any): void {
  const p = d.policy;
  page(d.company, 'Renewal notice', `<p>Dear ${esc(p.client)},</p><p>Your ${esc(p.className)} insurance <b>${esc(p.number)}</b> with ${esc(p.insurer)} for <b>${esc(p.insured)}</b> expires on <b>${esc(p.endOn)}</b>.</p>
    ${rows([['Sum insured', p.sumInsured === null ? '' : money(p.sumInsured)], ['Current premium', `${money(p.premium)} ${p.frequency.toLowerCase()}`], ['Excess', p.excess]])}
    <p>Please confirm that you wish to renew, and tell us of any change in what is insured. Without renewal you will have no cover after the date above.</p>`);
}

export function printBordereau(company: any, insurer: string, lines: any[]): void {
  const total = lines.reduce((t, l) => t + l.net, 0);
  page(company, `Premium schedule for ${insurer}`, `<table><tr><th>Policy</th><th>Their number</th><th>Client</th><th>Period</th><th>Kind</th><th class="n">Premium</th><th class="n">Levies</th><th class="n">Commission</th><th class="n">Due to you</th></tr>
    ${lines.map(l => `<tr><td>${esc(l.policy)}</td><td>${esc(l.insurerRef)}</td><td>${esc(l.client)}</td><td>${esc(l.periodFrom)}</td><td>${esc(l.kind.toLowerCase())}</td><td class="n">${money(l.premium)}</td><td class="n">${money(l.levies)}</td><td class="n">${money(l.commission)}</td><td class="n">${money(l.net)}</td></tr>`).join('')}
    <tr><th colspan="8">Total</th><th class="n">${money(total)}</th></tr></table>`);
}
