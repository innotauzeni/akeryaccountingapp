import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { Sheet, SheetData, money } from '../inventory/sheet';
import { today } from '../inventory/stock-documents';

export interface Lease {
  id: number; number: string; unit: string; customer: string; startDate: string; endDate: string | null; rent: number; currencyCode: string; frequency: string;
  escalationPercent: number; depositRequired: number; depositHeld: number; status: string; notes: string | null; arrears: number; billed: number;
}
interface View {
  lease: Lease;
  charges: { periodStart: string; periodEnd: string; amount: number; invoice: string; status: string; outstanding: number }[];
  deposits: { date: string; kind: string; amount: number; note: string | null; createdBy: string }[];
  extras: { description: string; amount: number }[];
  readings: { readOn: string; meter: string; quantity: number; measure: string | null; amount: number; invoice: string | null }[];
}
interface Options { accounts: { id: number; name: string }[]; tenants: { id: number; name: string }[]; taxes: { id: number; name: string }[] }
interface Unit { id: number; code: string; currencyCode: string; askingRent: number; occupant: string | null; propertyId: number }

@Component({
  imports: [FormsModule, FormHead, Icon, DecimalPipe, RouterLink, Sheet],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="receipt" title="Leases" subtitle="Who rents what, the deposit you hold and what they owe" />
      <section class="section">
        <div class="mb-3 flex flex-wrap items-center gap-3">
          <input class="input mr-auto max-w-sm" placeholder="Search lease, unit or tenant…" name="q" [(ngModel)]="q" aria-label="Search" />
          @if (canCreate) { <button class="btn" (click)="start()"><app-icon name="plus" /> New lease</button> }
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-3">Lease</th><th class="p-3">Unit</th><th class="p-3">Tenant</th><th class="p-3 text-right">Rent</th><th class="p-3 text-right">Deposit held</th><th class="p-3 text-right">Owing</th><th class="p-3">Status</th><th class="p-3"></th></tr></thead>
            <tbody>
              @for (l of shown(); track l.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-3 font-medium">{{ l.number }}</td><td class="p-3">{{ l.unit }}</td><td class="p-3">{{ l.customer }}</td>
                  <td class="p-3 text-right">{{ l.currencyCode }} {{ l.rent | number: '1.2-2' }} <span class="text-xs text-slate-400">{{ l.frequency.toLowerCase() }}</span></td>
                  <td class="p-3 text-right">{{ l.depositHeld | number: '1.2-2' }}</td><td class="p-3 text-right" [class.text-red-600]="l.arrears">{{ l.arrears | number: '1.2-2' }}</td>
                  <td class="p-3"><span class="badge" [class.badge-green]="l.status === 'ACTIVE'">{{ l.status }}</span></td>
                  <td class="p-3 text-right"><button class="action" (click)="open(l.id)" aria-label="View"><app-icon name="eye" /></button></td>
                </tr>
              } @empty { <tr><td colspan="8" class="p-3 text-slate-500">No leases yet.</td></tr> }
            </tbody>
          </table>
        </div>
      </section>
    </div>

    @if (view(); as v) {
      <div class="modal-backdrop">
        <div class="modal max-w-4xl" role="dialog" aria-modal="true">
          <div class="modal-head">
            <span class="modal-icon"><app-icon name="home" /></span>
            <div class="mr-auto"><h2 class="text-lg font-bold">{{ v.lease.number }} · {{ v.lease.customer }}</h2>
              <p class="text-sm text-white/80">{{ v.lease.unit }} from {{ v.lease.startDate }} @if (v.lease.endDate) { to {{ v.lease.endDate }} } · {{ v.lease.status }}</p></div>
            <button class="modal-close" (click)="view.set(null)" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="overflow-auto p-6">
            <p class="font-semibold">{{ v.lease.currencyCode }} {{ v.lease.rent | number: '1.2-2' }} {{ v.lease.frequency.toLowerCase() }}@if (v.lease.escalationPercent) {, rising {{ v.lease.escalationPercent }}% each year}
              · deposit held {{ v.lease.depositHeld | number: '1.2-2' }} of {{ v.lease.depositRequired | number: '1.2-2' }} · owing {{ v.lease.arrears | number: '1.2-2' }}</p>
            @if (v.lease.notes) { <p class="text-slate-500">{{ v.lease.notes }}</p> }

            @if (canPost) {
              <form class="mt-4 grid items-end gap-2 rounded-xl bg-slate-100 p-3 md:grid-cols-5 dark:bg-slate-800" (ngSubmit)="deposit(v)">
                <label><span class="label">Deposit</span><select class="input" name="kind" [(ngModel)]="move.kind"><option value="RECEIVE">Receive</option><option value="REFUND">Refund</option><option value="DEDUCT">Keep (damage, arrears)</option></select></label>
                <label><span class="label">Date</span><input type="date" class="input" name="date" [(ngModel)]="move.date" /></label>
                <label><span class="label">Amount</span><input type="number" step="any" min="0" class="input" name="amount" [(ngModel)]="move.amount" required /></label>
                @if (move.kind !== 'DEDUCT') {
                  <label><span class="label">Account</span><select class="input" name="accountId" [(ngModel)]="move.accountId">@for (a of options()?.accounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select></label>
                } @else { <label><span class="label">Reason</span><input class="input" name="note" [(ngModel)]="move.note" /></label> }
                <button class="btn">Post</button>
              </form>
            }
            @for (d of v.deposits; track $index) {
              <div class="flex gap-3 border-b border-slate-100 py-1.5 text-xs dark:border-slate-800"><span>{{ d.date }}</span><span class="mr-auto">{{ d.kind === 'RECEIVE' ? 'Received' : d.kind === 'REFUND' ? 'Refunded' : 'Kept' }} {{ d.note }} · {{ d.createdBy }}</span><b>{{ d.amount | number: '1.2-2' }}</b></div>
            }

            <h3 class="mt-5 mb-2 font-bold">Charged with the rent</h3>
            @for (x of extra; track $index) {
              <div class="mb-1 flex gap-2">
                <input class="input" [name]="'xd' + $index" [attr.name]="'xd' + $index" [(ngModel)]="x.description" placeholder="Service charge, refuse, security…" maxlength="120" [disabled]="!canCreate" />
                <input type="number" min="0" step="any" class="input !w-32" [name]="'xa' + $index" [attr.name]="'xa' + $index" [(ngModel)]="x.amount" [disabled]="!canCreate" />
                @if (canCreate) { <button type="button" class="btn-light" (click)="extra.splice($index, 1)" aria-label="Remove">×</button> }
              </div>
            } @empty { <p class="text-xs text-slate-500">Nothing extra: only the rent is billed.</p> }
            @if (canCreate) {
              <div class="mt-1 flex gap-2"><button type="button" class="btn-light" (click)="extra.push({ description: '', amount: null })">Add a charge</button><button type="button" class="btn-light" (click)="saveExtras(v)">Save charges</button></div>
            }

            @if (v.readings.length) {
              <h3 class="mt-5 mb-2 font-bold">Utilities</h3>
              <table class="w-full text-left">
                <thead class="grid-head"><tr><th class="p-2">Date</th><th class="p-2">Meter</th><th class="p-2 text-right">Used</th><th class="p-2 text-right">Amount</th><th class="p-2">Invoice</th></tr></thead>
                <tbody>@for (r of v.readings; track $index) { <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ r.readOn }}</td><td class="p-2">{{ r.meter }}</td><td class="p-2 text-right">{{ r.quantity | number: '1.0-3' }} {{ r.measure }}</td><td class="p-2 text-right">{{ r.amount | number: '1.2-2' }}</td><td class="p-2">{{ r.invoice ?? 'not billed' }}</td></tr> }</tbody>
              </table>
            }

            <h3 class="mt-5 mb-2 font-bold">Rent billed</h3>
            <table class="w-full text-left">
              <thead class="grid-head"><tr><th class="p-2">Period</th><th class="p-2">Invoice</th><th class="p-2 text-right">Amount</th><th class="p-2 text-right">Owing</th><th class="p-2">Status</th></tr></thead>
              <tbody>
                @for (c of v.charges; track c.periodStart) {
                  <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ c.periodStart }} to {{ c.periodEnd }}</td><td class="p-2">{{ c.invoice }}</td><td class="p-2 text-right">{{ c.amount | number: '1.2-2' }}</td>
                    <td class="p-2 text-right">{{ c.status === 'POSTED' ? (c.outstanding | number: '1.2-2') : '' }}</td><td class="p-2">{{ c.status }}</td></tr>
                } @empty { <tr><td colspan="5" class="p-2 text-slate-500">Nothing billed yet.</td></tr> }
              </tbody>
            </table>
            <div class="mt-4 flex flex-wrap justify-end gap-2">
              <button class="btn-light mr-auto" (click)="paper(v)">Print statement</button>
              <a class="btn-light" routerLink="/rentals/billing">Bill rent</a>
              @if (canCreate && v.lease.status === 'ACTIVE') { <button class="btn-light" (click)="extend(v)">Extend lease</button> }
              @if (canEnd && v.lease.status === 'ACTIVE') { <button class="btn-light" (click)="end(v)">End lease</button> }
            </div>
          </div>
        </div>
      </div>
    }

    @if (editing() && options(); as o) {
      <div class="modal-backdrop">
        <form class="modal max-w-3xl" (ngSubmit)="save()" role="dialog" aria-modal="true">
          <div class="modal-head">
            <span class="modal-icon"><app-icon name="home" /></span>
            <div class="mr-auto"><h2 class="text-lg font-bold">New lease</h2><p class="text-sm text-white/80">The rent is billed from the start date</p></div>
            <button type="button" class="modal-close" (click)="editing.set(false)" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="grid gap-4 overflow-y-auto p-6 sm:grid-cols-3">
            <label><span class="label">Vacant unit *</span><select class="input" name="unitId" [(ngModel)]="form.unitId" (ngModelChange)="unitChosen()" required>@for (u of vacant(); track u.id) { <option [ngValue]="u.id">{{ u.code }}</option> }</select></label>
            <label class="sm:col-span-2"><span class="label">Tenant (a customer) *</span><select class="input" name="customerId" [(ngModel)]="form.customerId" required>@for (t of o.tenants; track t.id) { <option [ngValue]="t.id">{{ t.name }}</option> }</select></label>
            <label><span class="label">Starts *</span><input type="date" class="input" name="startDate" [(ngModel)]="form.startDate" required /></label>
            <label><span class="label">Ends (empty = open)</span><input type="date" class="input" name="endDate" [(ngModel)]="form.endDate" /></label>
            <label><span class="label">Billed</span><select class="input" name="frequency" [(ngModel)]="form.frequency"><option value="MONTHLY">Monthly</option><option value="QUARTERLY">Quarterly</option><option value="ANNUAL">Yearly</option></select></label>
            <label><span class="label">Rent per period *</span><input type="number" min="0" step="any" class="input" name="rent" [(ngModel)]="form.rent" required /></label>
            <label><span class="label">Yearly increase %</span><input type="number" min="0" max="100" step="any" class="input" name="escalationPercent" [(ngModel)]="form.escalationPercent" /></label>
            <label><span class="label">Deposit required</span><input type="number" min="0" step="any" class="input" name="depositRequired" [(ngModel)]="form.depositRequired" /></label>
            <label><span class="label">Tax on rent</span><select class="input" name="taxCodeId" [(ngModel)]="form.taxCodeId"><option [ngValue]="null">None</option>@for (t of o.taxes; track t.id) { <option [ngValue]="t.id">{{ t.name }}</option> }</select></label>
            <label class="sm:col-span-2"><span class="label">Notes</span><input class="input" name="notes" [(ngModel)]="form.notes" maxlength="500" /></label>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn-light" (click)="editing.set(false)">Cancel</button>
            <button class="btn">Create lease</button>
          </div>
        </form>
      </div>
    }
    @if (sheet(); as s) { <app-sheet [data]="s" (closed)="sheet.set(null)" /> }
  `,
})
export class Leases implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);
  private readonly route = inject(ActivatedRoute);

  readonly canCreate = this.session.can('REN.LEASE.CREATE');
  readonly canPost = this.session.can('REN.LEASE.POST');
  readonly canEnd = this.session.can('REN.LEASE.REVERSE');
  readonly rows = signal<Lease[]>([]);
  readonly view = signal<View | null>(null);
  readonly editing = signal(false);
  readonly options = signal<Options | null>(null);
  readonly vacant = signal<Unit[]>([]);
  readonly sheet = signal<SheetData | null>(null);
  q = '';
  extra: { description: string; amount: number | null }[] = [];
  form = this.blank();
  move = { kind: 'RECEIVE', date: today(), amount: null as number | null, accountId: null as number | null, note: '' };

  async ngOnInit(): Promise<void> {
    await this.load();
    const unit = Number(this.route.snapshot.queryParamMap.get('unit'));
    try {
      this.options.set(await firstValueFrom(this.http.get<Options>('/api/rentals/options')));
      if (unit && this.canCreate) await this.start(unit);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  shown(): Lease[] {
    const q = this.q.toLowerCase();
    return this.rows().filter(l => `${l.number} ${l.unit} ${l.customer}`.toLowerCase().includes(q));
  }

  async start(unit = 0): Promise<void> {
    try {
      const data = await firstValueFrom(this.http.get<{ properties: { id: number; code: string }[]; units: Unit[] }>('/api/rentals/properties'));
      this.vacant.set(data.units.filter(u => !u.occupant).map(u => ({ ...u, code: `${data.properties.find(p => p.id === u.propertyId)?.code} ${u.code}` })));
      this.form = this.blank();
      if (unit) {
        this.form.unitId = unit;
        this.unitChosen();
      }
      this.editing.set(true);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  unitChosen(): void {
    const unit = this.vacant().find(u => u.id === this.form.unitId);
    if (unit) {
      this.form.rent = unit.askingRent;
      this.form.depositRequired = unit.askingRent;
    }
  }

  async open(id: number): Promise<void> {
    try {
      const v = await firstValueFrom(this.http.get<View>(`/api/rentals/leases/${id}`));
      this.extra = v.extras.map(x => ({ ...x }));
      this.view.set(v);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  save(): Promise<void> {
    return this.run(async () => {
      const { id } = await firstValueFrom(this.http.post<{ id: number }>('/api/rentals/leases', { ...this.form, endDate: this.form.endDate || null }));
      this.editing.set(false);
      this.toast.success('Lease created');
      await this.open(id);
    });
  }

  deposit(v: View): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/rentals/leases/${v.lease.id}/deposit`, this.move));
      this.move = { ...this.move, amount: null, note: '' };
      this.toast.success('Posted');
      await this.open(v.lease.id);
    });
  }

  end(v: View): Promise<void> | void {
    const date = prompt('Last day of the lease (yyyy-mm-dd)', today());
    if (!date) return;
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/rentals/leases/${v.lease.id}/end`, { date }));
      await this.open(v.lease.id);
    });
  }

  saveExtras(v: View): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.put(`/api/rentals/leases/${v.lease.id}/extras`, { charges: this.extra.filter(x => x.description.trim() && x.amount) }));
      this.toast.success('Charges saved: they are added to every rent invoice from now on');
      await this.open(v.lease.id);
    });
  }

  extend(v: View): Promise<void> | void {
    const endDate = prompt('New end date (yyyy-mm-dd)', v.lease.endDate ?? '');
    if (!endDate) return;
    const rent = prompt('New rent per period (leave empty to keep ' + v.lease.rent + ')', '');
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/rentals/leases/${v.lease.id}/extend`, { endDate, rent: rent ? Number(rent) : null }));
      this.toast.success('Lease extended');
      await this.open(v.lease.id);
    });
  }

  paper(v: View): void {
    const l = v.lease;
    this.sheet.set({
      title: 'Rent statement', number: l.number, party: ['Tenant', l.customer],
      facts: [['Unit', l.unit], ['As at', today()], ['Deposit held', `${l.currencyCode} ${money(l.depositHeld)}`]],
      headings: ['Period', 'Invoice', 'Amount', 'Owing'],
      rows: v.charges.filter(c => c.status === 'POSTED').reverse().map(c => [`${c.periodStart} to ${c.periodEnd}`, c.invoice, money(c.amount), money(c.outstanding)]),
      totals: [['Total owing', `${l.currencyCode} ${money(l.arrears)}`]],
    });
  }

  private blank() {
    return { unitId: null as number | null, customerId: null as number | null, startDate: today(), endDate: null as string | null, rent: null as number | null,
      frequency: 'MONTHLY', escalationPercent: 0, taxCodeId: null as number | null, depositRequired: 0 as number, notes: '' };
  }

  private async load(): Promise<void> {
    try {
      this.rows.set(await firstValueFrom(this.http.get<Lease[]>('/api/rentals/leases')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
