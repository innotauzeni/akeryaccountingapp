import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';

interface Addon { addonId: number; name: string; price: number; quantity: number }
interface Client { tenantId: number; organisation: string; enabled: boolean; planId: number | null; plan: string | null; status: string; billingCycle: string; startedOn: string | null; priceOverride: number | null; discountPercent: number; notes: string | null; monthly: number; users: number; branches: number; lastActivity: string | null; owed: number; addons: Addon[] }
interface Overview { month: string; mrr: number; arr: number; payingClients: number; averagePerClient: number; byStatus: Record<string, number>; byPlan: Record<string, number>; newClients: number; lostClients: number; billed: number; collected: number; owed: number; overdue: number; costs: number; profitExpected: number; profitCash: number; breakEvenClients: number | null; clients: Client[] }
interface Plan { id: number; code: string; name: string; monthlyPrice: number; setupFee: number; includedUsers: number; includedBranches: number; includedStorageGb: number; storagePricePerGb: number; description: string | null; active: boolean }
interface AddonDef { id: number; code: string; name: string; monthlyPrice: number; description: string | null; active: boolean }
interface Invoice { id: number; number: string; tenantId: number; organisation: string; kind: string; period: string | null; description: string; amount: number; paidAmount: number; balance: number; status: string; issuedOn: string; dueOn: string; paidOn: string | null; overdue: boolean }
interface Cost { id: number; category: string; description: string; amount: number; costDate: string; recurring: boolean; endsOn: string | null }

const B = '/api/platform/billing';
const STATUSES = ['TRIAL', 'ACTIVE', 'PAST_DUE', 'SUSPENDED', 'CANCELLED'];

/** What the owner of the platform charges and earns, and whether it pays. */
@Component({
  imports: [FormsModule, DecimalPipe],
  template: `
    <div class="mx-auto max-w-7xl space-y-4">
      <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Subscriptions and revenue</h1>
        <p class="text-slate-500">What each organisation pays, what is owed to you, what the platform costs, and whether the business pays. All amounts in USD.</p></div>
        <label><span class="label">Month</span><input type="month" class="input !w-auto" [(ngModel)]="month" name="m" (change)="refresh()" /></label></div>
      <div class="flex flex-wrap gap-2">@for (t of tabs; track t[0]) { <button [class]="tab() === t[0] ? 'btn' : 'btn-light'" (click)="tab.set(t[0])">{{ t[1] }}</button> }</div>

      @if (tab() === 'overview' && o(); as v) {
        <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div class="card"><div class="text-2xl font-bold">{{ v.mrr | number: '1.2-2' }}</div><div class="text-xs text-slate-500">Monthly recurring revenue</div></div>
          <div class="card"><div class="text-2xl font-bold">{{ v.payingClients }}</div><div class="text-xs text-slate-500">Paying clients · average {{ v.averagePerClient | number: '1.2-2' }}</div></div>
          <div class="card"><div class="text-2xl font-bold" [class.text-red-600]="v.overdue > 0">{{ v.owed | number: '1.2-2' }}</div><div class="text-xs text-slate-500">Owed to you · {{ v.overdue | number: '1.2-2' }} overdue</div></div>
          <div class="card"><div class="text-2xl font-bold">{{ v.collected | number: '1.2-2' }}</div><div class="text-xs text-slate-500">Collected in {{ v.month }} · billed {{ v.billed | number: '1.2-2' }}</div></div>
          <div class="card"><div class="text-2xl font-bold">{{ v.costs | number: '1.2-2' }}</div><div class="text-xs text-slate-500">Cost of running it</div></div>
          <div class="card"><div class="text-2xl font-bold" [class.text-red-600]="v.profitExpected < 0" [class.text-emerald-600]="v.profitExpected > 0">{{ v.profitExpected | number: '1.2-2' }}</div><div class="text-xs text-slate-500">Profit a month, expected (revenue less costs)</div></div>
          <div class="card"><div class="text-2xl font-bold" [class.text-red-600]="v.profitCash < 0">{{ v.profitCash | number: '1.2-2' }}</div><div class="text-xs text-slate-500">Profit in cash this month (collected less costs)</div></div>
          <div class="card"><div class="text-2xl font-bold">{{ v.breakEvenClients ?? '–' }}</div><div class="text-xs text-slate-500">Clients needed to cover the costs</div></div>
        </div>
        <section class="section">
          <p>Clients: @for (s of statuses(v); track s[0]) { <span class="mr-4"><b>{{ s[1] }}</b> {{ s[0].toLowerCase().replace('_', ' ') }}</span> } · <b>{{ v.newClients }}</b> new and <b>{{ v.lostClients }}</b> lost in {{ v.month }} · a year of this revenue is <b>{{ v.arr | number: '1.0-0' }}</b></p>
          @if (plansOf(v).length) { <p class="mt-2">By plan: @for (p of plansOf(v); track p[0]) { <span class="mr-4">{{ p[0] }} <b>{{ p[1] | number: '1.2-2' }}</b></span> }</p> }
          <p class="hint mt-2">To make your own income, costs must be covered first: add every cost under <b>Costs</b> (servers, backups, email, internet, your support time) and the screen tells you how many clients you need.</p>
        </section>
      }

      @if (tab() === 'clients' && o(); as v) {
        <section class="section overflow-x-auto">
          <div class="mb-3 flex flex-wrap items-center gap-2">
            <button class="btn" [disabled]="busy()" (click)="generate()">Bill {{ month }}</button>
            <label class="flex items-center gap-1">Suspend those overdue by more than <input type="number" min="0" class="input !w-16" name="grace" [(ngModel)]="grace" /> days</label>
            <button class="btn-light" [disabled]="busy()" (click)="suspend()">Suspend</button>
          </div>
          <table class="w-full text-left tabular-nums">
            <thead class="grid-head"><tr><th class="p-2">Organisation</th><th class="p-2">Plan</th><th class="p-2">Status</th><th class="p-2 text-right">Per month</th><th class="p-2 text-right">Users</th><th class="p-2 text-right">Branches</th><th class="p-2 text-right">Storage GB</th><th class="p-2 text-right">Per extra GB</th><th class="p-2">Last sign-in</th><th class="p-2 text-right">Owed</th><th class="p-2"></th></tr></thead>
            <tbody>
              @for (c of v.clients; track c.tenantId) {
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-2 font-medium">{{ c.organisation }}</td><td class="p-2">{{ c.plan ?? '' }}</td>
                  <td class="p-2" [class.text-red-600]="c.status === 'SUSPENDED' || c.status === 'PAST_DUE'" [class.text-emerald-600]="c.status === 'ACTIVE'">{{ c.status.toLowerCase().replace('_', ' ') }}</td>
                  <td class="p-2 text-right">{{ c.monthly | number: '1.2-2' }}</td><td class="p-2 text-right">{{ c.users }}</td><td class="p-2 text-right">{{ c.branches }}</td>
                  <td class="p-2 text-xs">{{ c.lastActivity?.slice(0, 10) }}</td><td class="p-2 text-right">{{ c.owed | number: '1.2-2' }}</td>
                  <td class="p-2"><button class="btn-light" (click)="edit(c)">Subscription</button></td></tr>
                @if (editing()?.tenantId === c.tenantId) {
                  <tr><td colspan="9" class="bg-slate-50 p-3 dark:bg-slate-900">
                    <div class="grid gap-3 md:grid-cols-4">
                      <label><span class="label">Plan</span><select class="input" name="plan" [(ngModel)]="form.planId"><option [ngValue]="null">None</option>@for (p of plans(); track p.id) { <option [ngValue]="p.id">{{ p.name }} · {{ p.monthlyPrice }}</option> }</select></label>
                      <label><span class="label">Status</span><select class="input" name="status" [(ngModel)]="form.status">@for (s of allStatuses; track s) { <option [value]="s">{{ s.toLowerCase().replace('_', ' ') }}</option> }</select></label>
                      <label><span class="label">Billed</span><select class="input" name="cycle" [(ngModel)]="form.billingCycle"><option value="MONTHLY">Monthly</option><option value="ANNUAL">Once a year, in advance</option></select></label>
                      <label><span class="label">Started on</span><input type="date" class="input" name="start" [(ngModel)]="form.startedOn" /></label>
                      <label><span class="label">Discount %</span><input type="number" min="0" max="100" step="any" class="input" name="disc" [(ngModel)]="form.discountPercent" /></label>
                      <label><span class="label">Fixed price instead (optional)</span><input type="number" min="0" step="any" class="input" name="ovr" [(ngModel)]="form.priceOverride" /></label>
                      <label class="md:col-span-2"><span class="label">Notes</span><input class="input" name="notes" maxlength="300" [(ngModel)]="form.notes" /></label>
                    </div>
                    <p class="label mt-3">Add-ons</p>
                    <div class="flex flex-wrap gap-3">
                      @for (a of addons(); track a.id) {
                        <label class="flex items-center gap-1"><input type="number" min="0" class="input !w-16" [name]="'ad' + a.id" [ngModel]="qty()[a.id] ?? 0" (ngModelChange)="setQty(a.id, $event)" /> {{ a.name }} ({{ a.monthlyPrice }})</label>
                      }
                    </div>
                    <div class="mt-3 flex gap-2"><button class="btn" [disabled]="busy()" (click)="save(c)">Save</button><button class="btn-light" (click)="editing.set(null)">Cancel</button>
                      <button class="btn-light" (click)="setupFee(c)">Invoice a set-up fee</button></div>
                  </td></tr>
                }
              }
            </tbody>
          </table>
        </section>
      }

      @if (tab() === 'invoices') {
        <section class="section overflow-x-auto">
          <table class="w-full text-left tabular-nums">
            <thead class="grid-head"><tr><th class="p-2">Number</th><th class="p-2">Organisation</th><th class="p-2">For</th><th class="p-2 text-right">Amount</th><th class="p-2 text-right">Owed</th><th class="p-2">Due</th><th class="p-2">Status</th><th class="p-2"></th></tr></thead>
            <tbody>
              @for (i of invoices(); track i.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-2">{{ i.number }}</td><td class="p-2">{{ i.organisation }}</td><td class="p-2 text-xs">{{ i.description }}</td>
                  <td class="p-2 text-right">{{ i.amount | number: '1.2-2' }}</td><td class="p-2 text-right">{{ i.balance | number: '1.2-2' }}</td>
                  <td class="p-2" [class.text-red-600]="i.overdue">{{ i.dueOn }}</td><td class="p-2">{{ i.status.toLowerCase() }}</td>
                  <td class="p-2 whitespace-nowrap">@if (i.status === 'OPEN') { <button class="btn-light" (click)="pay(i)">Record payment</button> @if (i.paidAmount === 0) { <button class="btn-light ml-1" (click)="voidIt(i)">Void</button> } }</td></tr>
              } @empty { <tr><td colspan="8" class="p-4 text-center text-slate-500">No invoices yet. Subscribe an organisation, then bill the month under Clients.</td></tr> }
            </tbody>
          </table>
        </section>
      }

      @if (tab() === 'plans') {
        <section class="section overflow-x-auto">
          <p class="hint mb-2">These are starting points. Test them on real prospects before you fix them.</p>
          <table class="w-full text-left tabular-nums">
            <thead class="grid-head"><tr><th class="p-2">Plan</th><th class="p-2 text-right">Per month</th><th class="p-2 text-right">Set-up</th><th class="p-2 text-right">Users</th><th class="p-2 text-right">Branches</th><th class="p-2">What it includes</th><th class="p-2"></th></tr></thead>
            <tbody>
              @for (p of plans(); track p.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2 font-medium">{{ p.name }}</td>
                  <td class="p-2"><input type="number" min="0" step="any" class="input !w-24 text-right" [name]="'pp' + p.id" [(ngModel)]="p.monthlyPrice" /></td>
                  <td class="p-2"><input type="number" min="0" step="any" class="input !w-24 text-right" [name]="'ps' + p.id" [(ngModel)]="p.setupFee" /></td>
                  <td class="p-2"><input type="number" min="0" class="input !w-16 text-right" [name]="'pu' + p.id" [(ngModel)]="p.includedUsers" /></td>
                  <td class="p-2"><input type="number" min="0" class="input !w-16 text-right" [name]="'pb' + p.id" [(ngModel)]="p.includedBranches" /></td>
                  <td class="p-2"><input type="number" min="0" step="any" class="input !w-20 text-right" [name]="'pg' + p.id" [(ngModel)]="p.includedStorageGb" /></td>
                  <td class="p-2"><input type="number" min="0" step="any" class="input !w-20 text-right" [name]="'pe' + p.id" [(ngModel)]="p.storagePricePerGb" /></td>
                  <td class="p-2"><input class="input" [name]="'pd' + p.id" maxlength="300" [(ngModel)]="p.description" /></td>
                  <td class="p-2"><button class="btn-light" (click)="savePlan(p)">Save</button></td></tr>
              }
            </tbody>
          </table>
          <h2 class="mt-4">Add-ons</h2>
          <table class="w-full text-left tabular-nums">
            <thead class="grid-head"><tr><th class="p-2">Add-on</th><th class="p-2 text-right">Per month</th><th class="p-2">What it is</th><th class="p-2"></th></tr></thead>
            <tbody>
              @for (a of addons(); track a.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2 font-medium">{{ a.name }}</td>
                  <td class="p-2"><input type="number" min="0" step="any" class="input !w-24 text-right" [name]="'ap' + a.id" [(ngModel)]="a.monthlyPrice" /></td>
                  <td class="p-2"><input class="input" [name]="'ad2' + a.id" maxlength="300" [(ngModel)]="a.description" /></td>
                  <td class="p-2"><button class="btn-light" (click)="saveAddon(a)">Save</button></td></tr>
              }
            </tbody>
          </table>
        </section>
      }

      @if (tab() === 'costs') {
        <section class="section">
          <div class="flex flex-wrap items-end gap-2">
            <label><span class="label">What</span><input class="input !w-56" name="cd" maxlength="150" placeholder="Server, backups, email, support time…" [(ngModel)]="cost.description" /></label>
            <label><span class="label">Kind</span><input class="input !w-32" name="cc" maxlength="30" placeholder="Servers" [(ngModel)]="cost.category" /></label>
            <label><span class="label">Amount (USD)</span><input type="number" min="0" step="any" class="input !w-28" name="ca" [(ngModel)]="cost.amount" /></label>
            <label><span class="label">From</span><input type="date" class="input !w-auto" name="cf" [(ngModel)]="cost.costDate" /></label>
            <label class="flex items-center gap-1 pb-2"><input type="checkbox" name="cr" [(ngModel)]="cost.recurring" /> Every month</label>
            <button class="btn" [disabled]="busy() || !cost.description || !cost.amount" (click)="addCost()">Add</button>
          </div>
        </section>
        <section class="section overflow-x-auto">
          <table class="w-full text-left tabular-nums">
            <thead class="grid-head"><tr><th class="p-2">What</th><th class="p-2">Kind</th><th class="p-2">From</th><th class="p-2 text-right">Amount</th><th class="p-2">Repeats</th><th class="p-2"></th></tr></thead>
            <tbody>
              @for (c of costs(); track c.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ c.description }}</td><td class="p-2">{{ c.category }}</td><td class="p-2">{{ c.costDate }}</td>
                  <td class="p-2 text-right">{{ c.amount | number: '1.2-2' }}</td><td class="p-2">{{ c.recurring ? 'every month' : 'once' }}</td><td class="p-2"><button class="btn-light" (click)="removeCost(c)">Delete</button></td></tr>
              } @empty { <tr><td colspan="6" class="p-4 text-center text-slate-500">No costs yet.</td></tr> }
            </tbody>
          </table>
        </section>
      }
    </div>
  `,
})
export class PlatformBilling implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly canEdit = inject(Session).can('PLT.BILLING.EDIT');
  readonly tabs: [string, string][] = [['overview', 'Overview'], ['clients', 'Clients'], ['invoices', 'Invoices'], ['plans', 'Plans and add-ons'], ['costs', 'Costs']];
  readonly allStatuses = STATUSES;
  readonly tab = signal('overview');
  readonly o = signal<Overview | null>(null);
  readonly plans = signal<Plan[]>([]);
  readonly addons = signal<AddonDef[]>([]);
  readonly invoices = signal<Invoice[]>([]);
  readonly costs = signal<Cost[]>([]);
  readonly editing = signal<Client | null>(null);
  readonly qty = signal<Record<number, number>>({});
  readonly busy = signal(false);
  month = new Date().toISOString().slice(0, 7);
  grace = 14;
  form = { planId: null as number | null, status: 'TRIAL', billingCycle: 'MONTHLY', startedOn: '' as string | null, discountPercent: 0, priceOverride: null as number | null, notes: '' as string | null };
  cost = { category: 'Servers', description: '', amount: null as number | null, costDate: new Date().toISOString().slice(0, 10), recurring: true };

  async ngOnInit(): Promise<void> {
    await this.refresh();
  }

  statuses(v: Overview): [string, number][] {
    return Object.entries(v.byStatus);
  }

  plansOf(v: Overview): [string, number][] {
    return Object.entries(v.byPlan);
  }

  async refresh(): Promise<void> {
    await this.run(async () => {
      this.o.set(await firstValueFrom(this.http.get<Overview>(`${B}/overview`, { params: { month: this.month } })));
      const p = await firstValueFrom(this.http.get<{ plans: Plan[]; addons: AddonDef[] }>(`${B}/plans`));
      this.plans.set(p.plans);
      this.addons.set(p.addons);
      this.invoices.set(await firstValueFrom(this.http.get<Invoice[]>(`${B}/invoices`)));
      this.costs.set(await firstValueFrom(this.http.get<Cost[]>(`${B}/costs`)));
    });
  }

  edit(c: Client): void {
    if (this.editing()?.tenantId === c.tenantId) {
      this.editing.set(null);
      return;
    }
    this.form = { planId: c.planId, status: c.status, billingCycle: c.billingCycle, startedOn: c.startedOn, discountPercent: c.discountPercent, priceOverride: c.priceOverride, notes: c.notes };
    this.qty.set(Object.fromEntries(c.addons.map(a => [a.addonId, a.quantity])));
    this.editing.set(c);
  }

  setQty(id: number, value: number): void {
    this.qty.update(q => ({ ...q, [id]: Number(value) || 0 }));
  }

  save(c: Client): Promise<void> {
    return this.run(async () => {
      const addons = Object.entries(this.qty()).filter(([, q]) => q > 0).map(([addonId, quantity]) => ({ addonId: Number(addonId), quantity }));
      await firstValueFrom(this.http.put(`${B}/subscriptions/${c.tenantId}`, { ...this.form, startedOn: this.form.startedOn || null, addons }));
      this.editing.set(null);
      await this.refresh();
      this.toast.success('Saved');
    });
  }

  generate(): Promise<void> {
    return this.run(async () => {
      const r = await firstValueFrom(this.http.post<{ invoices: number; total: number }>(`${B}/invoices/generate`, { month: this.month }));
      await this.refresh();
      this.toast.success(r.invoices ? `${r.invoices} invoice${r.invoices === 1 ? '' : 's'} made, ${r.total} in all` : 'Nothing new to bill');
    });
  }

  suspend(): Promise<void> | void {
    if (!confirm(`Suspend every organisation more than ${this.grace} days overdue? They cannot sign in until you reopen them.`)) return;
    return this.run(async () => {
      const r = await firstValueFrom(this.http.post<{ suspended: string[] }>(`${B}/subscriptions/suspend-overdue`, { graceDays: this.grace }));
      await this.refresh();
      this.toast.success(r.suspended.length ? `Suspended: ${r.suspended.join(', ')}` : 'Nobody to suspend');
    });
  }

  setupFee(c: Client): Promise<void> | void {
    const plan = this.plans().find(p => p.id === c.planId);
    const amount = prompt('Set-up and training fee (USD)', String(plan?.setupFee ?? ''));
    if (!amount) return;
    return this.run(async () => {
      await firstValueFrom(this.http.post(`${B}/invoices`, { tenantId: c.tenantId, kind: 'SETUP', description: 'Set-up and training', amount: Number(amount) }));
      await this.refresh();
      this.toast.success('Invoice made');
    });
  }

  pay(i: Invoice): Promise<void> | void {
    const amount = prompt(`How much was paid on ${i.number}? (${i.balance} is owed)`, String(i.balance));
    if (!amount) return;
    const method = prompt('How (cash, bank transfer, EcoCash…)', 'Bank transfer') ?? '';
    return this.run(async () => {
      await firstValueFrom(this.http.post(`${B}/invoices/${i.id}/pay`, { paidOn: new Date().toISOString().slice(0, 10), amount: Number(amount), method }));
      await this.refresh();
      this.toast.success('Payment recorded');
    });
  }

  voidIt(i: Invoice): Promise<void> | void {
    if (!confirm(`Void ${i.number}?`)) return;
    return this.run(async () => {
      await firstValueFrom(this.http.post(`${B}/invoices/${i.id}/void`, {}));
      await this.refresh();
    });
  }

  savePlan(p: Plan): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.put(`${B}/plans/${p.id}`, p));
      await this.refresh();
      this.toast.success('Saved');
    });
  }

  saveAddon(a: AddonDef): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.put(`${B}/addons/${a.id}`, a));
      await this.refresh();
      this.toast.success('Saved');
    });
  }

  addCost(): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`${B}/costs`, this.cost));
      this.cost.description = '';
      this.cost.amount = null;
      await this.refresh();
    });
  }

  removeCost(c: Cost): Promise<void> | void {
    if (!confirm(`Delete ${c.description}?`)) return;
    return this.run(async () => {
      await firstValueFrom(this.http.delete(`${B}/costs/${c.id}`));
      await this.refresh();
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
