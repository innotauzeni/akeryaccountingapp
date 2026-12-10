import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';
import { today } from '../ledger/journals';

interface Deposit { id: number; number: string; date: string; customer: string; partyId: number; currencyCode: string; amount: number; applied: number; remaining: number; reference: string | null; status: string }
interface Application { id: number; date: string; amount: number; status: string; invoice: string }
interface Open { documentId: number; number: string; outstanding: number; reduces: boolean }
interface Options { customers: { id: number; name: string }[]; accounts: { id: number; name: string }[]; currencies?: string[] }

/** Money a customer pays before there is an invoice, and its use against invoices. */
@Component({
  imports: [FormsModule, DecimalPipe],
  template: `
    <div class="mx-auto max-w-5xl space-y-4">
      <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Customer deposits</h1>
        <p class="text-slate-500">Money received before an invoice. It is held as a liability until you apply it to the customer's invoices.</p></div></div>
      @if (canCreate) {
        <section class="section">
          <h2>Receive a deposit</h2>
          <div class="grid gap-4 md:grid-cols-4">
            <label class="md:col-span-2"><span class="label">Customer *</span><select class="input" name="cust" [(ngModel)]="form.partyId">@for (c of options()?.customers; track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
            <label><span class="label">Date</span><input type="date" class="input" name="d" [(ngModel)]="form.depositDate" /></label>
            <label><span class="label">Currency</span><input class="input uppercase" name="cur" maxlength="3" [(ngModel)]="form.currencyCode" /></label>
            <label class="md:col-span-2"><span class="label">Paid into *</span><select class="input" name="bank" [(ngModel)]="form.bankAccountId">@for (a of options()?.accounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select></label>
            <label><span class="label">Amount *</span><input type="number" step="any" min="0" class="input" name="amt" [(ngModel)]="form.amount" /></label>
            <label><span class="label">Reference</span><input class="input" name="ref" maxlength="60" [(ngModel)]="form.reference" /></label>
          </div>
          <button class="btn mt-3" [disabled]="busy() || !form.partyId || !form.bankAccountId || !form.amount" (click)="receive()">Receive the deposit</button>
        </section>
      }
      <section class="section overflow-x-auto">
        <table class="w-full text-left tabular-nums">
          <thead class="grid-head"><tr><th class="p-2">Number</th><th class="p-2">Date</th><th class="p-2">Customer</th><th class="p-2 text-right">Amount</th><th class="p-2 text-right">Used</th><th class="p-2 text-right">Left</th><th class="p-2">Status</th><th class="p-2"></th></tr></thead>
          <tbody>
            @for (d of deposits(); track d.id) {
              <tr class="border-b border-slate-100 dark:border-slate-800">
                <td class="p-2">{{ d.number }}</td><td class="p-2">{{ d.date }}</td><td class="p-2">{{ d.customer }}</td>
                <td class="p-2 text-right">{{ d.currencyCode }} {{ d.amount | number: '1.2-2' }}</td><td class="p-2 text-right">{{ d.applied | number: '1.2-2' }}</td><td class="p-2 text-right font-medium">{{ d.remaining | number: '1.2-2' }}</td>
                <td class="p-2">{{ d.status === 'CANCELLED' ? 'Cancelled' : d.remaining > 0 ? 'Held' : 'Used' }}</td>
                <td class="p-2 whitespace-nowrap"><button class="btn-light" (click)="open(d)">{{ openId() === d.id ? 'Close' : 'Open' }}</button></td>
              </tr>
              @if (openId() === d.id) {
                <tr><td colspan="8" class="bg-slate-50 p-3 dark:bg-slate-900">
                  @for (a of applications(); track a.id) {
                    <p class="mb-1">{{ a.date }} · {{ a.invoice }} · {{ a.amount | number: '1.2-2' }} {{ a.status === 'REVERSED' ? '(undone)' : '' }}
                      @if (a.status === 'APPLIED' && canReverse) { <button class="btn-light ml-2" (click)="undo(a, d)">Undo</button> }</p>
                  } @empty { <p class="text-slate-500">Not used yet.</p> }
                  @if (canCreate && d.status === 'POSTED' && d.remaining > 0) {
                    <h3 class="mt-3 font-semibold">Apply to invoices</h3>
                    @for (o of invoices(); track o.documentId) {
                      <div class="mb-1 flex items-center gap-2"><span class="w-56">{{ o.number }} · owed {{ o.outstanding | number: '1.2-2' }}</span>
                        <input type="number" step="any" min="0" class="input !w-32" [name]="'a' + o.documentId" [ngModel]="parts()[o.documentId]" (ngModelChange)="set(o.documentId, $event)" /></div>
                    } @empty { <p class="text-slate-500">This customer has no open invoices in {{ d.currencyCode }}.</p> }
                    @if (invoices().length) { <button class="btn mt-2" [disabled]="busy() || !total()" (click)="apply(d)">Apply {{ total() | number: '1.2-2' }} of {{ d.remaining | number: '1.2-2' }}</button> }
                  }
                  @if (canReverse && d.status === 'POSTED' && d.applied === 0) { <button class="btn-light mt-3" (click)="cancel(d)">Cancel this deposit</button> }
                </td></tr>
              }
            } @empty { <tr><td colspan="8" class="p-4 text-center text-slate-500">No deposits yet.</td></tr> }
          </tbody>
        </table>
      </section>
    </div>
  `,
})
export class Deposits implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);
  readonly canCreate = this.session.can('AR.DEPOSIT.CREATE');
  readonly canReverse = this.session.can('AR.DEPOSIT.REVERSE');
  readonly deposits = signal<Deposit[]>([]);
  readonly options = signal<Options | null>(null);
  readonly openId = signal<number | null>(null);
  readonly applications = signal<Application[]>([]);
  readonly invoices = signal<Open[]>([]);
  readonly parts = signal<Record<number, number>>({});
  readonly busy = signal(false);
  form = { partyId: null as number | null, depositDate: today(), currencyCode: 'USD', bankAccountId: null as number | null, amount: null as number | null, reference: '' };

  async ngOnInit(): Promise<void> {
    await this.run(async () => {
      this.options.set(await firstValueFrom(this.http.get<Options>('/api/trade-options')));
      this.form.currencyCode = this.session.me()?.companies.find(c => c.id === this.session.me()?.companyId)?.baseCurrency ?? 'USD';
      await this.load();
    });
  }

  total(): number {
    return Object.values(this.parts()).reduce((n, v) => n + (Number(v) || 0), 0);
  }

  set(id: number, value: number): void {
    this.parts.update(p => ({ ...p, [id]: value }));
  }

  async load(): Promise<void> {
    this.deposits.set(await firstValueFrom(this.http.get<Deposit[]>('/api/deposits')));
  }

  receive(): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post('/api/deposits', this.form));
      this.form.amount = null;
      this.form.reference = '';
      await this.load();
      this.toast.success('Deposit received');
    });
  }

  async open(d: Deposit): Promise<void> {
    if (this.openId() === d.id) {
      this.openId.set(null);
      return;
    }
    await this.run(async () => {
      this.parts.set({});
      this.applications.set((await firstValueFrom(this.http.get<{ applications: Application[] }>(`/api/deposits/${d.id}`))).applications);
      this.invoices.set((await firstValueFrom(this.http.get<Open[]>('/api/payments/receipts/open', { params: { partyId: d.partyId, currency: d.currencyCode } })).catch(() => [] as Open[])).filter(o => !o.reduces));
      this.openId.set(d.id);
    });
  }

  apply(d: Deposit): Promise<void> {
    const allocations = Object.entries(this.parts()).filter(([, v]) => Number(v) > 0).map(([id, amount]) => ({ documentId: Number(id), amount: Number(amount) }));
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/deposits/${d.id}/apply`, { date: today(), allocations }));
      await this.load();
      this.openId.set(null);
      this.toast.success('Applied');
    });
  }

  undo(a: Application, d: Deposit): Promise<void> | void {
    if (!confirm('Undo this? The invoice becomes open again and the money goes back to being a deposit.')) return;
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/deposit-applications/${a.id}/reverse`, { date: today() }));
      await this.load();
      this.openId.set(null);
    });
  }

  cancel(d: Deposit): Promise<void> | void {
    if (!confirm('Cancel this deposit? The money goes back out of the bank account in the books.')) return;
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/deposits/${d.id}/cancel`, { date: today() }));
      await this.load();
      this.openId.set(null);
    });
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
