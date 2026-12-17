import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';

interface Choice { id: number | string; name: string }
interface Check { kind: string; label: string; count: number; amounts: { currency: string; amount: number }[]; route: string }
interface Cost { id: number; kind: 'fuel' | 'service' | 'expense'; what: string; date: string; amount: number; currencyCode: string; source: string; accountId: number | null; supplierId: number | null }
interface Vehicle { id: number; code: string; regNumber: string; purchaseCost: number | null; purchaseDate: string | null; assetId: number | null }
interface Carrier { id: number; number: string; carrier: string; carrierCost: number; currencyCode: string; carrierBill: string | null; carrierPartyId: number | null }
interface Claim { id: number; job: string; claimKindName: string; amount: number | null; currencyCode: string | null; status: string; creditNote: string | null }
interface Profit { vehicle: string; income: number; expenses: number; profit: number; costs: { account: string; amount: number }[] }

/** What Fleet and Logistics have recorded that has not reached the accounts yet, with the buttons to put it there, and the profit of each vehicle as the ledger shows it. */
@Component({
  imports: [FormsModule, FormHead, Icon, DecimalPipe, RouterLink],
  template: `
    <div class="mx-auto max-w-7xl space-y-4">
      <app-form-head icon="book" title="Fleet, Logistics and the books" subtitle="Everything recorded here that has not reached the accounts yet, and what each vehicle earns and costs according to the ledger" />

      <section class="section">
        <h2>Books check</h2>
        @for (c of checks(); track c.kind) {
          <div class="flex flex-wrap items-center gap-3 border-b border-slate-100 py-2 dark:border-slate-800">
            <span class="badge badge-amber">{{ c.count }}</span><b class="mr-auto">{{ c.label }}</b>
            @for (a of c.amounts; track a.currency) { <span>{{ a.currency }} {{ a.amount | number: '1.2-2' }}</span> }
            <a class="btn-light" [routerLink]="c.route">Open</a>
          </div>
        } @empty { <p class="text-emerald-700">Everything recorded in Fleet and Logistics has reached the accounts.</p> }
      </section>

      @if (costs().length) {
        <section class="section overflow-x-auto">
          <h2>Costs to put in the books</h2>
          <p class="mb-2 text-sm text-slate-500">Choose where each was paid from, or the supplier who is owed (that makes a draft supplier bill for your accountant to post). It is charged to the vehicle's cost centre.</p>
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-2">Date</th><th class="p-2">What</th><th class="p-2 text-right">Amount</th><th class="p-2">How</th><th class="p-2">Paid from or supplier</th><th class="p-2"></th></tr></thead>
            <tbody>
              @for (k of costs(); track k.kind + k.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-2">{{ k.date }}</td><td class="p-2">{{ k.what }}</td><td class="p-2 text-right">{{ k.currencyCode }} {{ k.amount | number: '1.2-2' }}</td>
                  <td class="p-2"><select class="input !w-36" [name]="'s' + k.kind + k.id" [attr.name]="'s' + k.kind + k.id" [(ngModel)]="k.source"><option value="PAID">Paid from</option><option value="BILL">On a supplier bill</option></select></td>
                  <td class="p-2">
                    @if (k.source === 'PAID') { <select class="input" [name]="'a' + k.kind + k.id" [attr.name]="'a' + k.kind + k.id" [(ngModel)]="k.accountId"><option [ngValue]="null">Choose an account</option>@for (a of accounts(); track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select> }
                    @else { <select class="input" [name]="'u' + k.kind + k.id" [attr.name]="'u' + k.kind + k.id" [(ngModel)]="k.supplierId"><option [ngValue]="null">Choose a supplier</option>@for (a of suppliers(); track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select> }
                  </td>
                  <td class="p-2 text-right"><button class="btn" [disabled]="!(k.source === 'PAID' ? k.accountId : k.supplierId)" (click)="postCost(k)">Post</button></td>
                </tr>
              }
            </tbody>
          </table>
        </section>
      }

      @if (carriers().length) {
        <section class="section">
          <h2>Hired-in carriers to be billed</h2>
          @for (j of carriers(); track j.id) {
            <div class="flex flex-wrap items-center gap-3 border-b border-slate-100 py-2 dark:border-slate-800"><b class="w-44">{{ j.number }}</b><span class="mr-auto">{{ j.carrier }} charges {{ j.currencyCode }} {{ j.carrierCost | number: '1.2-2' }}</span>
              <button class="btn" (click)="carrierBill(j)">Raise the carrier's bill</button></div>
          }
        </section>
      }

      @if (claims().length) {
        <section class="section">
          <h2>Claims</h2>
          @for (k of claims(); track k.id) {
            <div class="flex flex-wrap items-center gap-3 border-b border-slate-100 py-2 dark:border-slate-800"><b class="w-44">{{ k.job }}</b><span>{{ k.claimKindName }}</span><span class="mr-auto">{{ k.currencyCode }} {{ k.amount | number: '1.2-2' }} · {{ k.status.toLowerCase() }}</span>
              @if (k.creditNote) { <span class="badge badge-green">credit note {{ k.creditNote }}</span> } @else { <button class="btn" (click)="creditNote(k)">Raise a credit note</button> }</div>
          }
        </section>
      }

      @if (toRegister().length) {
        <section class="section">
          <h2>Vehicles to register as assets</h2>
          <p class="mb-2 text-sm text-slate-500">A vehicle on the asset register is depreciated every month, and the depreciation is charged to that vehicle's own cost centre.</p>
          <div class="mb-2 grid gap-2 md:grid-cols-4">
            <label><span class="label">Accumulated depreciation account</span><select class="input" name="acc" [(ngModel)]="acc"><option [ngValue]="null">Choose</option>@for (a of assetAccounts(); track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select></label>
            <label><span class="label">Depreciation expense account</span><select class="input" name="exp" [(ngModel)]="exp"><option [ngValue]="null">Choose</option>@for (a of expenseAccounts(); track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select></label>
            <label><span class="label">Useful life (months)</span><input type="number" min="1" class="input" name="life" [(ngModel)]="life" /></label>
            <label><span class="label">Value left at the end</span><input type="number" min="0" class="input" name="residual" [(ngModel)]="residual" /></label>
          </div>
          @for (v of toRegister(); track v.id) {
            <div class="flex items-center gap-3 border-b border-slate-100 py-2 dark:border-slate-800"><b class="w-48">{{ v.code }} {{ v.regNumber }}</b><span class="mr-auto text-slate-500">bought {{ v.purchaseDate }} for {{ v.purchaseCost | number: '1.2-2' }}</span>
              <button class="btn" [disabled]="!acc || !exp || !life" (click)="register(v)">Register</button></div>
          }
        </section>
      }

      <section class="section overflow-x-auto">
        <div class="mb-3 flex flex-wrap items-end gap-3 print:hidden">
          <h2 class="mr-auto !mb-0">Profit by vehicle, from the ledger</h2>
          <label><span class="label">From</span><input type="date" class="input" name="from" [(ngModel)]="from" (change)="loadProfit()" /></label>
          <label><span class="label">To</span><input type="date" class="input" name="to" [(ngModel)]="to" (change)="loadProfit()" /></label>
          <button class="btn-light" (click)="print()"><app-icon name="print" /> Print</button>
        </div>
        <table class="w-full text-left">
          <thead class="grid-head"><tr><th class="p-2">Vehicle</th><th class="p-2 text-right">Income</th><th class="p-2 text-right">Costs</th><th class="p-2 text-right">Profit</th><th class="p-2">What the costs are</th></tr></thead>
          <tbody>
            @for (p of profit(); track p.vehicle) {
              <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2 font-medium">{{ p.vehicle }}</td><td class="p-2 text-right">{{ p.income | number: '1.2-2' }}</td><td class="p-2 text-right">{{ p.expenses | number: '1.2-2' }}</td>
                <td class="p-2 text-right font-semibold" [class.text-red-600]="p.profit < 0" [class.text-emerald-600]="p.profit > 0">{{ p.profit | number: '1.2-2' }}</td>
                <td class="p-2 text-xs text-slate-500">@for (c of p.costs; track c.account) { {{ c.account }} {{ c.amount | number: '1.0-2' }}; }</td></tr>
            }
          </tbody>
        </table>
        <p class="hint mt-2">Read from the posted journals by each vehicle's cost centre: freight invoices, fuel, repairs, road costs, supplier bills and depreciation. Amounts are in the company's base currency. Costs not yet posted are not here: see the books check above.</p>
      </section>
    </div>
  `,
})
export class TransportBooks implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);
  readonly checks = signal<Check[]>([]);
  readonly costs = signal<Cost[]>([]);
  readonly carriers = signal<Carrier[]>([]);
  readonly claims = signal<Claim[]>([]);
  readonly toRegister = signal<Vehicle[]>([]);
  readonly profit = signal<Profit[]>([]);
  readonly accounts = signal<Choice[]>([]);
  readonly suppliers = signal<Choice[]>([]);
  readonly assetAccounts = signal<Choice[]>([]);
  readonly expenseAccounts = signal<Choice[]>([]);
  acc: number | string | null = null;
  exp: number | string | null = null;
  life: number | null = 60;
  residual = 0;
  from = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toLocaleDateString('en-CA');
  to = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).toLocaleDateString('en-CA');

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  private async get<T>(url: string, params: Record<string, string> = {}): Promise<T | null> {
    try {
      return await firstValueFrom(this.http.get<T>(url, { params }));
    } catch {
      return null;
    }
  }

  async load(): Promise<void> {
    try {
      this.checks.set((await this.get<Check[]>('/api/transport/books-check')) ?? []);
      // A business may have only one of Fleet and Logistics: ask only the one it has.
      const fleet = this.session.can('FLT.FUEL.VIEW'), transport = this.session.can('TRN.JOB.VIEW');
      const o = await this.get<{ accounts: Choice[]; suppliers: Choice[]; assetAccounts: Choice[]; expenseAccounts: Choice[] }>(fleet ? '/api/fleet/options' : '/api/logistics/options');
      if (o) {
        this.accounts.set(o.accounts);
        this.suppliers.set(o.suppliers);
        this.assetAccounts.set(o.assetAccounts ?? []);
        this.expenseAccounts.set(o.expenseAccounts ?? []);
        this.acc = o.assetAccounts?.find(a => /depreciation/i.test(a.name))?.id ?? null;
        this.exp = o.expenseAccounts?.find(a => /depreciation/i.test(a.name))?.id ?? null;
      }
      const costs: Cost[] = [];
      const fuel = !fleet ? null : await this.get<{ items: { id: number; vehicle: string; fillDate: string; litres: number; amount: number; currencyCode: string; posted: boolean }[] }>('/api/fleet/fuel', { size: '200' });
      fuel?.items.filter(f => !f.posted).forEach(f => costs.push({ id: f.id, kind: 'fuel', what: `Fuel, ${f.vehicle}, ${f.litres} L`, date: f.fillDate, amount: f.amount, currencyCode: f.currencyCode, source: 'PAID', accountId: null, supplierId: null }));
      const service = !fleet ? null : await this.get<{ items: { id: number; vehicle: string; serviceDate: string; kindName: string; description: string; cost: number; currencyCode: string; posted: boolean }[] }>('/api/fleet/services', { size: '200' });
      service?.items.filter(s => !s.posted && s.cost > 0).forEach(s => costs.push({ id: s.id, kind: 'service', what: `${s.kindName}, ${s.vehicle}: ${s.description}`, date: s.serviceDate, amount: s.cost, currencyCode: s.currencyCode, source: 'PAID', accountId: null, supplierId: null }));
      const exp = !transport ? null : await this.get<{ items: { id: number; spentOn: string; trip: string | null; job: string | null; vehicle: string | null; expenseTypeName: string; amount: number; currencyCode: string; posted: boolean }[] }>('/api/logistics/expenses', { size: '200' });
      exp?.items.filter(e => !e.posted).forEach(e => costs.push({ id: e.id, kind: 'expense', what: `${e.expenseTypeName} ${e.trip ?? e.job ?? e.vehicle ?? ''}`, date: e.spentOn, amount: e.amount, currencyCode: e.currencyCode, source: 'PAID', accountId: null, supplierId: null }));
      this.costs.set(costs);
      const jobs = !transport ? null : await this.get<{ items: Carrier[] }>('/api/logistics/jobs', { size: '200' });
      this.carriers.set((jobs?.items ?? []).filter(j => j.carrierPartyId && j.carrierCost && !j.carrierBill));
      const claims = !transport ? null : await this.get<{ items: Claim[] }>('/api/logistics/claims', { size: '200' });
      this.claims.set((claims?.items ?? []).filter(k => k.amount && k.status !== 'REJECTED'));
      const vehicles = !fleet ? null : await this.get<{ items: Vehicle[] }>('/api/fleet/vehicles', { size: '200' });
      this.toRegister.set((vehicles?.items ?? []).filter(v => !v.assetId && v.purchaseCost && v.purchaseDate));
      await this.loadProfit();
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async loadProfit(): Promise<void> {
    this.profit.set((await this.get<Profit[]>('/api/transport/profitability', { from: this.from, to: this.to })) ?? []);
  }

  private async act(work: () => Promise<unknown>, ok: string): Promise<void> {
    try {
      await work();
      this.toast.success(ok);
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  postCost(k: Cost): Promise<void> {
    const url = k.kind === 'fuel' ? `/api/fleet/fuel/${k.id}/post` : k.kind === 'service' ? `/api/fleet/services/${k.id}/post` : `/api/logistics/expenses/${k.id}/post`;
    return this.act(() => firstValueFrom(this.http.post(url, k.source === 'PAID' ? { paidFromAccountId: k.accountId } : { supplierId: k.supplierId })), k.source === 'PAID' ? 'Posted to the books' : 'A draft supplier bill was made: post it under Supplier bills');
  }

  carrierBill(j: Carrier): Promise<void> {
    return this.act(() => firstValueFrom(this.http.post(`/api/logistics/jobs/${j.id}/carrier-bill`, {})), 'A draft supplier bill was made: post it under Supplier bills');
  }

  creditNote(k: Claim): Promise<void> {
    return this.act(() => firstValueFrom(this.http.post(`/api/logistics/claims/${k.id}/credit-note`, {})), 'A draft credit note was made: post it under Credit notes');
  }

  register(v: Vehicle): Promise<void> {
    return this.act(() => firstValueFrom(this.http.post(`/api/fleet/vehicles/${v.id}/asset`, { accumulatedAccountId: this.acc, expenseAccountId: this.exp, usefulLifeMonths: this.life, residualValue: this.residual || 0 })), `${v.regNumber} is on the asset register`);
  }

  print(): void {
    window.print();
  }
}
