import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { column, downloadExcel, downloadPdf, SheetRow } from '../../shared/export';
import { Icon } from '../../shared/icon';
import { Screen } from '../operations/base';

interface Summary { side: 'OUTPUT' | 'INPUT'; code: string; name: string; rate: number; net: number; tax: number }
interface Detail { side: string; code: string; rate: number; document: string; number: string; date: string; party: string; vatNumber: string; net: number; tax: number }
interface Result { from: string; to: string; summary: Summary[]; documents: Detail[]; truncated: boolean; ledgerOutput: number; ledgerInput: number }

const KINDS: Record<string, string> = {
  SALES_INVOICE: 'Invoice', SALES_CREDIT: 'Credit note', SALES_DEBIT: 'Debit note', PURCHASE_BILL: 'Bill', PURCHASE_DEBIT: 'Supplier debit note',
  CASH_RECEIVE: 'Receive Money', CASH_SPEND: 'Spend Money',
};

/** Last month, which is the period most returns are for. */
function lastMonth(): [string, string] {
  const now = new Date();
  const from = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 1, 1));
  const to = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 0));
  return [from.toISOString().slice(0, 10), to.toISOString().slice(0, 10)];
}

@Component({
  imports: [FormsModule, DecimalPipe, DatePipe, Icon],
  template: `
    <div class="mb-4 flex flex-wrap items-end gap-2">
      <div class="mr-auto">
        <h1 class="text-2xl font-bold">VAT return</h1>
        <p class="text-slate-500">VAT charged on sales less VAT paid on purchases, for the period · amounts in {{ currency() }}</p>
      </div>
      <div class="flex flex-wrap items-end gap-2 print:hidden">
        <label><span class="label">From</span><input type="date" class="input !w-auto" [(ngModel)]="from" (change)="load()" /></label>
        <label><span class="label">To</span><input type="date" class="input !w-auto" [(ngModel)]="to" (change)="load()" /></label>
        @if (can('RPT.VAT.EXPORT')) {
          <button class="btn-light" (click)="excel()"><app-icon name="download" /> Excel</button>
          <button class="btn-light" (click)="pdf()"><app-icon name="download" /> PDF</button>
        }
      </div>
    </div>

    @if (data(); as r) {
      <div class="mb-4 grid gap-3 sm:grid-cols-3">
        <div class="card"><p class="text-slate-500">Output VAT (on sales)</p><p class="text-2xl font-bold tabular-nums">{{ output() | number: '1.2-2' }}</p></div>
        <div class="card"><p class="text-slate-500">Input VAT (on purchases)</p><p class="text-2xl font-bold tabular-nums">{{ input() | number: '1.2-2' }}</p></div>
        <div class="card" [class.!border-red-400]="payable() > 0"><p class="text-slate-500">{{ payable() >= 0 ? 'VAT to pay' : 'VAT to claim back' }}</p>
          <p class="text-2xl font-bold tabular-nums">{{ (payable() < 0 ? -payable() : payable()) | number: '1.2-2' }}</p></div>
      </div>

      @for (side of sides; track side[0]) {
        <div class="card mb-4 overflow-x-auto !p-0">
          <table class="w-full text-left tabular-nums">
            <thead class="grid-head text-xs uppercase"><tr><th class="px-4 py-3">{{ side[1] }}</th><th class="px-4 py-3 text-right">Rate</th><th class="px-4 py-3 text-right">Value excluding VAT</th><th class="px-4 py-3 text-right">VAT</th></tr></thead>
            <tbody>
              @for (s of rows(side[0]); track s.code) {
                <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-4 py-2">{{ s.code }} {{ s.name }}</td><td class="px-4 py-2 text-right">{{ s.rate | number: '1.0-2' }}%</td>
                  <td class="px-4 py-2 text-right">{{ s.net | number: '1.2-2' }}</td><td class="px-4 py-2 text-right">{{ s.tax | number: '1.2-2' }}</td></tr>
              } @empty { <tr><td colspan="4" class="px-4 py-6 text-center text-slate-400">Nothing with a tax code in this period</td></tr> }
              <tr class="border-t border-slate-200 font-bold dark:border-slate-700"><td class="px-4 py-2" colspan="2">Total</td>
                <td class="px-4 py-2 text-right">{{ total(side[0], 'net') | number: '1.2-2' }}</td><td class="px-4 py-2 text-right">{{ total(side[0], 'tax') | number: '1.2-2' }}</td></tr>
            </tbody>
          </table>
        </div>
      }

      <div class="card mb-4 space-y-1" [class.!border-amber-400]="gap() !== 0">
        <p class="font-semibold">Check against the ledger</p>
        <p>The VAT accounts moved by <span class="tabular-nums">{{ r.ledgerOutput | number: '1.2-2' }}</span> (output) and <span class="tabular-nums">{{ r.ledgerInput | number: '1.2-2' }}</span> (input).
          @if (gap() === 0) { <span class="text-emerald-600">They agree with this return.</span> }
          @else { <span class="text-amber-600">They differ from this return by {{ gap() | number: '1.2-2' }}. Usual causes: a journal posted straight to a VAT account, cash-book entries made before tax was recorded per line, or a document dated outside the period.</span> }
        </p>
        <p class="text-sm text-slate-500">Documents without a tax code are not in this return. Sales are by invoice date; check your VAT category and the date rules ZIMRA applies to you.</p>
      </div>

      <details class="card !p-0">
        <summary class="cursor-pointer px-4 py-3 font-semibold">Documents in the return ({{ r.documents.length }}{{ r.truncated ? '+' : '' }})</summary>
        <div class="overflow-x-auto">
          <table class="w-full text-left tabular-nums">
            <thead class="grid-head text-xs uppercase"><tr><th class="px-4 py-2">Date</th><th class="px-4 py-2">Document</th><th class="px-4 py-2">Number</th><th class="px-4 py-2">Name</th><th class="px-4 py-2">VAT number</th><th class="px-4 py-2 text-right">Value</th><th class="px-4 py-2 text-right">VAT</th></tr></thead>
            <tbody>
              @for (d of r.documents; track $index) {
                <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-4 py-1.5">{{ d.date | date: 'dd MMM yyyy' }}</td><td class="px-4 py-1.5">{{ kind(d.document) }}</td><td class="px-4 py-1.5">{{ d.number }}</td>
                  <td class="px-4 py-1.5">{{ d.party }}</td><td class="px-4 py-1.5">{{ d.vatNumber }}</td><td class="px-4 py-1.5 text-right">{{ d.net | number: '1.2-2' }}</td><td class="px-4 py-1.5 text-right">{{ d.tax | number: '1.2-2' }}</td></tr>
              }
            </tbody>
          </table>
          @if (r.truncated) { <p class="p-3 text-amber-600">Only the first 5,000 documents are listed. The totals above include all of them.</p> }
        </div>
      </details>
    }
  `,
})
export class VatReturn extends Screen implements OnInit {
  readonly sides: [string, string][] = [['OUTPUT', 'Output VAT: sales'], ['INPUT', 'Input VAT: purchases']];
  readonly data = signal<Result | null>(null);
  readonly currency = computed(() => this.session.me()?.companies.find(c => c.id === this.session.me()?.companyId)?.baseCurrency);
  readonly output = computed(() => this.total('OUTPUT', 'tax'));
  readonly input = computed(() => this.total('INPUT', 'tax'));
  readonly payable = computed(() => Math.round((this.output() - this.input()) * 100) / 100);
  from = lastMonth()[0];
  to = lastMonth()[1];

  ngOnInit(): void {
    void this.run(() => this.load());
  }

  async load(): Promise<void> {
    if (!this.from || !this.to) return;
    this.data.set(await this.get<Result>(`/api/reports/vat?from=${this.from}&to=${this.to}`));
  }

  rows(side: string): Summary[] {
    return this.data()?.summary.filter(s => s.side === side) ?? [];
  }

  total(side: string, field: 'net' | 'tax'): number {
    return Math.round(this.rows(side).reduce((t, s) => t + s[field], 0) * 100) / 100;
  }

  gap(): number {
    const r = this.data();
    return r ? Math.round(((r.ledgerOutput - this.output()) - (r.ledgerInput - this.input())) * 100) / 100 : 0;
  }

  kind(type: string): string {
    return KINDS[type] ?? type;
  }

  excel(): void {
    downloadExcel(`vat-return-${this.from}-to-${this.to}`, this.sheet(true), [44, 10, 18, 16, 16, 16]);
  }

  pdf(): void {
    void downloadPdf(`vat-return-${this.from}-to-${this.to}`, this.sheet(false));
  }

  private sheet(formulas: boolean): SheetRow[] {
    const rows: SheetRow[] = [
      { cells: [`VAT return, ${this.from} to ${this.to} (${this.currency()})`], style: 'title' },
      { cells: [] },
      { cells: ['', 'Rate %', 'Value excluding VAT', 'VAT'], style: 'head' },
    ];
    const totals: Record<string, number> = {};
    for (const [side, title] of this.sides) {
      rows.push({ cells: [title], style: 'bold' });
      const first = rows.length + 1;
      for (const s of this.rows(side)) rows.push({ cells: [`${s.code} ${s.name}`, s.rate, s.net, s.tax] });
      const last = rows.length, at = rows.length + 1;
      totals[side] = at;
      rows.push({
        cells: [`Total ${side === 'OUTPUT' ? 'output' : 'input'} VAT`, null,
          formulas && last >= first ? { f: `SUM(C${first}:C${last})`, v: this.total(side, 'net') } : this.total(side, 'net'),
          formulas && last >= first ? { f: `SUM(D${first}:D${last})`, v: this.total(side, 'tax') } : this.total(side, 'tax')], style: 'bold',
      });
    }
    rows.push({
      cells: [this.payable() >= 0 ? 'VAT to pay' : 'VAT to claim back', null, null,
        formulas ? { f: `D${totals['OUTPUT']}-D${totals['INPUT']}`, v: this.payable() } : this.payable()], style: 'bold',
    });
    rows.push({ cells: [] });
    rows.push({ cells: ['Documents in the return'], style: 'bold' });
    rows.push({ cells: ['Date / document / number / name / VAT number', 'Rate %', 'Value', 'VAT'], style: 'bold' });
    for (const d of this.data()?.documents ?? []) {
      rows.push({ cells: [`${d.date} ${this.kind(d.document)} ${d.number} ${d.party} ${d.vatNumber}`.trim(), d.rate, d.net, d.tax] });
    }
    void column;
    return rows;
  }
}
