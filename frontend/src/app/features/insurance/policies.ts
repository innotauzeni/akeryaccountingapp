import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';

interface Policy { id: number; number: string; client: string; insurer: string; classCode: string; insured: string; premium: number; frequency: string; commissionPct: number; endOn: string; nextPremiumOn: string | null; status: string; renewalDue: number | boolean; owing: number }
interface Options { classes: { id: string; name: string }[]; insurers: { id: number; name: string; commissionPct: number }[]; clients: { id: number; name: string }[]; accounts: { id: number; name: string }[] }
interface Owed { due: { insurerId: number; insurer: string; premiums: number; amount: number }[]; paid: { id: number; insurer: string; paidOn: string; amount: number; reference: string | null }[] }

const today = () => new Date().toLocaleDateString('en-CA');
const nextYear = () => { const d = new Date(); d.setFullYear(d.getFullYear() + 1); return d.toLocaleDateString('en-CA'); };

/** Policies sold, premiums billed, renewals, and what is owed to the insurers. */
@Component({
  imports: [FormsModule, DecimalPipe, RouterLink],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Insurance</h1><p class="text-slate-500">Policies, premiums, renewals and paying the insurers</p></div>
      <a class="btn-light" routerLink="/m/insurers">Insurers</a>
      @if (session.can('INS.POLICY.EDIT')) { <button class="btn-light" (click)="raise()" [disabled]="busy()">Bill premiums due</button> }
      @if (session.can('INS.POLICY.CREATE')) { <button class="btn" (click)="startNew()">+ New policy</button> }</div>
    <div class="mb-3 flex gap-2" role="tablist">
      <button [class]="tab() === 'policies' ? 'btn' : 'btn-light'" (click)="tab.set('policies')">Policies</button>
      <button [class]="tab() === 'insurers' ? 'btn' : 'btn-light'" (click)="tab.set('insurers')">Owed to insurers</button>
    </div>

    @if (tab() === 'policies') {
      <form class="mb-3 flex gap-2" (ngSubmit)="load()"><input class="input" name="q" [(ngModel)]="q" placeholder="Policy, client, what is insured, or the insurer's number" aria-label="Search" /><button class="btn-light">Search</button></form>
      <div class="card overflow-x-auto !p-0"><table class="w-full text-left">
        <thead class="text-slate-500"><tr><th class="px-3 py-2">Policy</th><th class="px-3 py-2">Client</th><th class="px-3 py-2">Insured</th><th class="px-3 py-2 text-right">Premium</th><th class="px-3 py-2">Ends</th><th class="px-3 py-2 text-right">Client owes</th><th class="px-3 py-2">Status</th><th></th></tr></thead>
        <tbody>
          @for (p of policies(); track p.id) {
            <tr class="border-t border-slate-100 dark:border-slate-800">
              <td class="px-3 py-2 font-medium">{{ p.number }}<div class="text-xs text-slate-500">{{ p.insurer }}</div></td><td class="px-3 py-2">{{ p.client }}</td>
              <td class="px-3 py-2">{{ p.insured }}<div class="text-xs text-slate-500">{{ className(p.classCode) }}</div></td>
              <td class="px-3 py-2 text-right tabular-nums">{{ p.premium | number: '1.2-2' }}<div class="text-xs text-slate-500">{{ p.frequency.toLowerCase() }} · {{ p.commissionPct | number: '1.0-2' }}%</div></td>
              <td class="px-3 py-2 whitespace-nowrap">{{ p.endOn }}@if (p.renewalDue) { <div><span class="badge badge-amber">renewal due</span></div> }</td>
              <td class="px-3 py-2 text-right tabular-nums" [class.text-red-600]="p.owing > 0">{{ p.owing | number: '1.2-2' }}</td>
              <td class="px-3 py-2">{{ p.status.toLowerCase() }}@if (p.nextPremiumOn) { <div class="text-xs text-slate-500">next {{ p.nextPremiumOn }}</div> }</td>
              <td class="px-3 py-1.5 text-right whitespace-nowrap">
                @if (session.can('INS.POLICY.EDIT') && p.status !== 'CANCELLED') { <button class="btn-light !py-1" (click)="renew(p)">Renew</button> <button class="btn-light !py-1 !text-red-600" (click)="cancel(p)">Cancel</button> }
              </td>
            </tr>
          } @empty { <tr><td colspan="8" class="px-3 py-10 text-center text-slate-400">No policies yet. Add your insurers first, then a policy.</td></tr> }
        </tbody>
      </table></div>
    } @else {
      <div class="card mb-3"><h2 class="mb-2 font-bold">To pay over</h2>
        <p class="mb-2 text-sm text-slate-500">Only premiums the clients have paid in full are listed. Commission stays with you.</p>
        @for (d of owed()?.due ?? []; track d.insurerId) {
          <div class="flex flex-wrap items-end gap-2 border-t border-slate-100 py-2 dark:border-slate-800"><div class="mr-auto"><strong>{{ d.insurer }}</strong> <span class="text-slate-500">{{ d.premiums }} premium(s)</span></div>
            <span class="text-lg font-bold tabular-nums">{{ d.amount | number: '1.2-2' }}</span>
            <select class="input !w-56" [attr.aria-label]="'Pay ' + d.insurer + ' from'" [(ngModel)]="payFrom[d.insurerId]" [name]="'from' + d.insurerId" [attr.name]="'from' + d.insurerId"><option [ngValue]="undefined">Paid from…</option>@for (a of options()?.accounts ?? []; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select>
            <input class="input !w-40" placeholder="Reference" aria-label="Reference" [(ngModel)]="payRef[d.insurerId]" [name]="'ref' + d.insurerId" [attr.name]="'ref' + d.insurerId" />
            <button class="btn" [disabled]="!payFrom[d.insurerId]" (click)="pay(d.insurerId)">Record payment</button></div>
        } @empty { <p class="text-slate-400">Nothing is waiting to be paid over.</p> }
      </div>
      <div class="card"><h2 class="mb-2 font-bold">Paid</h2>
        @for (r of owed()?.paid ?? []; track r.id) { <div class="flex gap-2 border-t border-slate-100 py-1 dark:border-slate-800"><span class="w-28">{{ r.paidOn }}</span><span class="mr-auto">{{ r.insurer }} {{ r.reference }}</span><span class="tabular-nums">{{ r.amount | number: '1.2-2' }}</span></div> }
        @empty { <p class="text-slate-400">No payments yet</p> }
      </div>
    }

    @if (adding()) {
      <div class="modal-backdrop"><form class="modal max-w-2xl" role="dialog" aria-modal="true" aria-label="New policy" (ngSubmit)="save()">
        <div class="modal-head"><h2 class="mr-auto text-xl font-bold">New policy</h2><button type="button" class="modal-close" aria-label="Close" (click)="adding.set(false)">×</button></div>
        <div class="grid gap-3 overflow-y-auto px-6 py-5 sm:grid-cols-2">
          <label><span class="label">Client</span><select class="input" name="client" [(ngModel)]="form.clientId" required>@for (c of options()?.clients ?? []; track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
          <label><span class="label">Insurer</span><select class="input" name="insurer" [(ngModel)]="form.insurerId" (ngModelChange)="chose($event)" required>@for (i of options()?.insurers ?? []; track i.id) { <option [ngValue]="i.id">{{ i.name }}</option> }</select></label>
          <label><span class="label">Class (add more under Insurance Lists)</span><select class="input" name="class" [(ngModel)]="form.classCode" required>@for (c of options()?.classes ?? []; track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select></label>
          <label><span class="label">Insurer's policy number</span><input class="input" name="ref" [(ngModel)]="form.insurerRef" maxlength="60" /></label>
          <label class="sm:col-span-2"><span class="label">What is insured</span><input class="input" name="insured" [(ngModel)]="form.insured" required maxlength="300" placeholder="Toyota Hilux AFG 1234, or house at 12 Borrowdale Road" /></label>
          <label><span class="label">Sum insured</span><input type="number" min="0" step="any" class="input" name="sum" [(ngModel)]="form.sumInsured" /></label>
          <label><span class="label">Premium each time</span><input type="number" min="0" step="any" class="input" name="premium" [(ngModel)]="form.premium" required /></label>
          <label><span class="label">Paid</span><select class="input" name="frequency" [(ngModel)]="form.frequency"><option value="MONTHLY">Monthly</option><option value="QUARTERLY">Quarterly</option><option value="ANNUAL">Yearly</option><option value="ONCE">Once</option></select></label>
          <label><span class="label">Your commission %</span><input type="number" min="0" max="100" step="any" class="input" name="commission" [(ngModel)]="form.commissionPct" /></label>
          <label><span class="label">Cover starts</span><input type="date" class="input" name="start" [(ngModel)]="form.startOn" required /></label>
          <label><span class="label">Cover ends</span><input type="date" class="input" name="end" [(ngModel)]="form.endOn" required /></label>
        </div>
        <div class="flex justify-end gap-2 px-6 pb-5"><button type="button" class="btn-light" (click)="adding.set(false)">Cancel</button><button class="btn" [disabled]="busy()">Save policy</button></div>
      </form></div>
    }
  `,
})
export class Policies implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly policies = signal<Policy[]>([]);
  readonly options = signal<Options | null>(null);
  readonly owed = signal<Owed | null>(null);
  readonly tab = signal<'policies' | 'insurers'>('policies');
  readonly adding = signal(false);
  readonly busy = signal(false);
  q = '';
  form: any = {};
  payFrom: Record<number, number> = {};
  payRef: Record<number, string> = {};

  ngOnInit(): void {
    void this.run(async () => {
      this.options.set(await firstValueFrom(this.http.get<Options>('/api/insurance/options')));
      await this.load();
    });
  }

  async load(): Promise<void> {
    await this.run(async () => {
      this.policies.set(await firstValueFrom(this.http.get<Policy[]>('/api/insurance/policies', { params: { q: this.q } })));
      this.owed.set(await firstValueFrom(this.http.get<Owed>('/api/insurance/owed')));
    });
  }

  className(code: string): string {
    return this.options()?.classes.find(c => c.id === code)?.name ?? code;
  }

  startNew(): void {
    this.form = { clientId: null, insurerId: null, classCode: '', insured: '', insurerRef: '', sumInsured: null, premium: null, frequency: 'MONTHLY', commissionPct: null, startOn: today(), endOn: nextYear() };
    this.adding.set(true);
  }

  chose(insurerId: number): void {
    this.form.commissionPct = this.options()?.insurers.find(i => i.id === insurerId)?.commissionPct ?? this.form.commissionPct;
  }

  async save(): Promise<void> {
    this.busy.set(true);
    await this.run(async () => {
      await firstValueFrom(this.http.post('/api/insurance/policies', this.form));
      this.toast.success('Policy saved. Bill premiums due when you are ready.');
      this.adding.set(false);
      await this.load();
    });
    this.busy.set(false);
  }

  async raise(): Promise<void> {
    this.busy.set(true);
    await this.run(async () => {
      const out = await firstValueFrom(this.http.post<{ invoices: number }>('/api/insurance/premiums', {}));
      this.toast.success(out.invoices ? `${out.invoices} premium invoice(s) made` : 'Nothing is due today');
      await this.load();
    });
    this.busy.set(false);
  }

  renew(p: Policy): void {
    const answer = prompt(`Renew ${p.number} for another year. Premium:`, String(p.premium));
    if (answer === null) return;
    void this.run(async () => { await firstValueFrom(this.http.post(`/api/insurance/policies/${p.id}/renew`, { premium: Number(answer) })); this.toast.success('Renewed'); await this.load(); });
  }

  cancel(p: Policy): void {
    if (!confirm(`Cancel policy ${p.number}? No more premiums will be billed.`)) return;
    void this.run(async () => { await firstValueFrom(this.http.post(`/api/insurance/policies/${p.id}/cancel`, {})); await this.load(); });
  }

  pay(insurerId: number): void {
    void this.run(async () => {
      await firstValueFrom(this.http.post('/api/insurance/remittances', { insurerId, accountId: this.payFrom[insurerId], date: today(), reference: this.payRef[insurerId] ?? null }));
      this.toast.success('Payment recorded');
      await this.load();
    });
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
