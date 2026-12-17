import { Session } from '../../core/session';
import { money, SheetData } from '../inventory/sheet';

export interface Till { id: number; name: string; branchId: number; cashAccountId: number; pricesIncludeTax: boolean; active: boolean; shiftId: number | null; openedBy: string | null; otherCash: { currencyCode: string; accountId: number }[]; warehouseId: number | null }

/** The till slip, printed with the company's "Till receipt" design. */
export function receipt(s: any, session: Session): SheetData {
  const me = session.me();
  const company = me?.companies.find(c => c.id === me.companyId);
  const fiscal = s.fiscal?.qrUrl ? s.fiscal : null;
  return {
    type: 'till-receipt',
    title: fiscal ? 'Fiscal tax invoice' : company?.vatNumber ? 'Tax invoice' : 'Receipt',
    number: s.number,
    party: ['Customer', s.customer],
    partyDetails: s.tin ? [`TIN: ${s.tin}`] : [],
    facts: [['Date', s.date], ['Currency', s.currency], ['Served by', s.cashier], ['Status', s.voided ? 'VOIDED' : !fiscal && s.fiscalExpected ? 'NOT YET FISCALISED' : '']],
    headings: ['Item', 'Qty', 'Price', 'Amount'],
    notes: [
      ...(s.changeAs ?? []).map((x: any) => `Change ${money(x.amount)} given as ${x.method}${x.code ? ' ' + x.code : ''}${x.reference ? ' to ' + x.reference : ''}`),
      ...(s.saved ?? []).map((x: any) => `You saved ${money(x.saved)} with ${x.name}`),
      ...(s.pointsEarned > 0 ? [`Loyalty points earned: ${s.pointsEarned}`] : []),
      ...s.payments.filter((p: any) => p.reference).map((p: any) => `${p.method} ref ${p.reference}`),
    ].join('. ') || null,
    rows: s.lines.map((l: any) => [l.hsCode ? `${l.description} (HS ${l.hsCode})` : l.description, l.quantity, money(l.unitPrice), money(s.taxInclusive ? l.net + l.tax : l.net)]),
    totals: [
      ['Tax', money(s.taxTotal)],
      ...s.payments.map((p: any) => [p.method, money(p.method === 'Cash' ? p.amount + s.changeGiven : p.amount)] as [string, string]),
      ...(s.changeGiven ? [['Change', money(s.changeGiven)] as [string, string]] : []),
      [`Total ${s.currency}`, money(s.total)],
    ],
    fiscal: fiscal ?? undefined,
  };
}
