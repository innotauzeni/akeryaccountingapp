/** The hire agreement as a page of its own, opened in a new window for printing or saving as PDF. */
export function printAgreement(d: any): void {
  const b = d.booking;
  const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const money = (v: unknown) => Number(v ?? 0).toFixed(2);
  const row = (k: string, v: unknown) => `<tr><td class="k">${esc(k)}</td><td>${esc(v)}</td></tr>`;
  const signature = (moment: string, title: string) => {
    const s = d.signatures.find((x: any) => x.moment === moment);
    // only a picture the server accepted as a PNG is put on the page
    const img = s && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(s.image) ? `<img src="${s.image}" alt="signature">` : '';
    return `<div class="sig"><div class="box">${img}</div><div>${esc(title)}${s ? `: ${esc(s.name)}, ${esc(s.at.slice(0, 16))} UTC` : ''}</div></div>`;
  };
  const quote = b.status === 'QUOTE';
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(b.number)}</title><style>
    body{font:12px/1.45 "Segoe UI",Arial,sans-serif;color:#111;margin:24px;max-width:760px} h1{font-size:19px;margin:0} h2{font-size:13px;margin:14px 0 4px;border-bottom:2px solid #0b1f4d;padding-bottom:2px}
    table{width:100%;border-collapse:collapse} td{padding:2px 4px;vertical-align:top} td.k{width:190px;color:#555} .two{display:grid;grid-template-columns:1fr 1fr;gap:18px}
    .terms{white-space:pre-wrap;font-size:11px} .sigs{display:grid;grid-template-columns:1fr 1fr 1fr;gap:16px;margin-top:22px} .sig .box{height:64px;border-bottom:1px solid #000} .sig img{max-height:62px;max-width:100%}
    @media print{body{margin:0} button{display:none}}</style></head><body>
    <button onclick="print()" style="float:right;padding:8px 14px">Print or save as PDF</button>
    <h1>${esc(d.company.name)}</h1><div>${esc([d.company.address, d.company.phone, d.company.email].filter(Boolean).join(' · '))}</div>
    <h1 style="margin-top:12px">${quote ? 'Quotation for car hire' : 'Car rental agreement'} ${esc(b.number)}</h1>
    ${quote && b.quoteUntil ? `<div>Valid until ${esc(b.quoteUntil)}. The car is held only when you confirm.</div>` : ''}
    <div class="two"><div><h2>Hirer</h2><table>${row('Name', b.customer)}${row('Phone', b.customerPhone)}${row('Address', b.customerAddress)}</table>
      <h2>Driver</h2><table>${row('Name', b.driverName)}${row('Phone', b.driverPhone)}${row('ID / passport', b.idNumber)}${row('Licence', `${b.licenceNo}, valid to ${b.licenceExpiry}`)}${b.secondDriver ? row('Second driver', b.secondDriver) : ''}${row('Minimum age', d.minAge)}</table></div>
    <div><h2>Car</h2><table>${row('Registration', b.regNumber)}${row('Model', `${b.car} ${b.colour ?? ''}`)}${row('Goes out', `${b.pickupOn}${b.pickupPlace ? ', ' + b.pickupPlace : ''}`)}${row('Due back', `${b.returnDue}${b.returnPlace ? ', ' + b.returnPlace : ''}`)}${b.returnedOn ? row('Returned', b.returnedOn) : ''}
      ${b.odoOut != null ? row('Out: km / fuel', `${b.odoOut} km, ${b.fuelOut}/8`) : ''}${b.odoIn != null ? row('In: km / fuel', `${b.odoIn} km, ${b.fuelIn}/8`) : ''}</table></div></div>
    <h2>Charges</h2><table>
      ${row('Per day', money(b.daily) + (b.rateName ? ` (${b.rateName})` : ''))}${b.weekly ? row('Per week', money(b.weekly)) : ''}
      ${row('Kilometres', b.freeKm ? `${b.freeKm} a day free, then ${money(b.extraKm)} each` : 'Unlimited')}${row('Fuel', `Return as given; ${money(b.fuelEighth)} for each eighth of a tank missing`)}
      ${d.extras.map((x: any) => row(x.name, `${money(x.amount)}${x.perDay ? ' per day' : ''}`)).join('')}
      ${row('Deposit', money(b.depositDue))}${row('Excess payable after an accident or theft', money(b.excess))}</table>
    ${b.damageNotes ? `<h2>Damage noted</h2><div>${esc(b.damageNotes)}</div>` : ''}
    <h2>Terms</h2><div class="terms">${esc(d.terms)}</div>
    ${quote ? '' : `<div class="sigs">${signature('OUT', 'Hirer at hand-over')}${signature('IN', 'Hirer at return')}<div class="sig"><div class="box"></div><div>For ${esc(d.company.name)}</div></div></div>`}
    </body></html>`;
  const w = window.open('', '_blank');
  if (!w) throw new Error('Allow pop-ups for this site to print the agreement');
  w.document.write(html);
  w.document.close();
}
