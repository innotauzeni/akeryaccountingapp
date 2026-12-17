import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';
import { ActivatedRoute } from '@angular/router';
import { Claims, InsuranceOffice, Renewals } from './desk';
import { PolicyDetail } from './policy-detail';

interface Policy { id: number; number: string; client: string; insurer: string; classCode: string; insured: string; premium: number; frequency: string; commissionPct: number; endOn: string; nextPremiumOn: string | null; status: string; renewalDue: number | boolean; owing: number }
interface Options { agents: { id: number; name: string }[]; classes: { id: string; name: string }[]; insurers: { id: number; name: string; commissionPct: number }[]; clients: { id: number; name: string }[]; accounts: { id: number; name: string }[] }

const today = () => new Date().toLocaleDateString('en-CA');
const nextYear = () => { const d = new Date(); d.setFullYear(d.getFullYear() + 1); return d.toLocaleDateString('en-CA'); };

/** Policies sold, premiums billed, renewals, and what is owed to the insurers. */
@Component({
  imports: [FormsModule, DecimalPipe, RouterLink, Claims, InsuranceOffice, Renewals, PolicyDetail],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Insurance</h1><p class="text-slate-500">Policies, premiums, renewals and paying the insurers</p></div>
      <a class="btn-light" routerLink="/m/insurers">Insurers</a> <a class="btn-light" routerLink="/m/insurance-agents">Agents</a>
      @if (session.can('INS.POLICY.EDIT')) { <button class="btn-light" (click)="lapse()">Lapse unpaid</button> }
      @if (session.can('INS.POLICY.EDIT')) { <button class="btn-light" (click)="raise()" [disabled]="busy()">Bill premiums due</button> }
      @if (session.can('INS.POLICY.CREATE')) { <button class="btn" (click)="startNew()">+ New policy</button> }</div>
    <div class="mb-3 flex flex-wrap gap-2" role="tablist">
      @for (t of tabs; track t[0]) { <button [class]="tab() === t[0] ? 'btn' : 'btn-light'" (click)="tab.set(t[0])">{{ t[1] }}</button> }
    </div>
    @if (tab() === 'renewals') { <app-renewals (open)="opened.set($event)" /> }
    @if (tab() === 'claims') { <app-claims /> }
    @if (tab() === 'office') { <app-insurance-office /> }

    @if (tab() === 'policies') {
      <form class="mb-3 flex gap-2" (ngSubmit)="load()"><input class="input" name="q" [(ngModel)]="q" placeholder="Policy, client, what is insured, or the insurer's number" aria-label="Search" /><button class="btn-light">Search</button></form>
      <div class="card overflow-x-auto !p-0"><table class="w-full text-left">
        <thead class="text-slate-500"><tr><th class="px-3 py-2">Policy</th><th class="px-3 py-2">Client</th><th class="px-3 py-2">Insured</th><th class="px-3 py-2 text-right">Premium</th><th class="px-3 py-2">Ends</th><th class="px-3 py-2 text-right">Client owes</th><th class="px-3 py-2">Status</th><th></th></tr></thead>
        <tbody>
          @for (p of policies(); track p.id) {
            <tr class="border-t border-slate-100 dark:border-slate-800">
              <td class="px-3 py-2 font-medium"><button class="cursor-pointer text-[var(--primary)] underline" (click)="opened.set(p.id)">{{ p.number }}</button><div class="text-xs text-slate-500">{{ p.insurer }}</div></td><td class="px-3 py-2">{{ p.client }}</td>
              <td class="px-3 py-2">{{ p.insured }}<div class="text-xs text-slate-500">{{ className(p.classCode) }}</div></td>
              <td class="px-3 py-2 text-right tabular-nums">{{ p.premium | number: '1.2-2' }}<div class="text-xs text-slate-500">{{ p.frequency.toLowerCase() }} · {{ p.commissionPct | number: '1.0-2' }}%</div></td>
              <td class="px-3 py-2 whitespace-nowrap">{{ p.endOn }}@if (p.renewalDue) { <div><span class="badge badge-amber">renewal due</span></div> }</td>
              <td class="px-3 py-2 text-right tabular-nums" [class.text-red-600]="p.owing > 0">{{ p.owing | number: '1.2-2' }}</td>
              <td class="px-3 py-2">{{ p.status.toLowerCase() }}@if (p.nextPremiumOn) { <div class="text-xs text-slate-500">next {{ p.nextPremiumOn }}</div> }</td>
              <td class="px-3 py-1.5 text-right whitespace-nowrap">
                @if (session.can('INS.POLICY.EDIT') && (p.status === 'ACTIVE' || p.status === 'LAPSED')) { <button class="btn-light !py-1" (click)="renew(p)">Renew</button> }
                @if (p.status === 'QUOTE' && session.can('INS.POLICY.CREATE')) { <button class="btn-light !py-1" (click)="another(p)">Quote another insurer</button> }
                <button class="btn-light !py-1" (click)="opened.set(p.id)">Open</button>
              </td>
            </tr>
          } @empty { <tr><td colspan="8" class="px-3 py-10 text-center text-slate-400">No policies yet. Add your insurers first, then a policy.</td></tr> }
        </tbody>
      </table></div>
    }

    @if (opened(); as id) { <app-policy-detail [policyId]="id" (closed)="closeDetail()" /> }
    @if (adding()) {
      <div class="modal-backdrop"><form class="modal max-w-2xl" role="dialog" aria-modal="true" aria-label="New policy" (ngSubmit)="save()">
        <div class="modal-head"><h2 class="mr-auto text-xl font-bold">{{ form.quoteGroup ? 'Another quotation' : 'New policy or quotation' }}</h2><button type="button" class="modal-close" aria-label="Close" (click)="adding.set(false)">×</button></div>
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
          <label><span class="label">Excess</span><input class="input" name="excess" [(ngModel)]="form.excess" maxlength="200" placeholder="10% of claim, minimum 100" /></label>
          <label><span class="label">Agent (optional)</span><select class="input" name="agent" [(ngModel)]="form.agentId"><option [ngValue]="null">Direct</option>@for (a of options()?.agents ?? []; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select></label>
          <label class="sm:col-span-2"><span class="label">Cover and conditions (risk details, what is included)</span><textarea class="input" name="details" [(ngModel)]="form.details" maxlength="1000"></textarea></label>
          <label class="flex items-center gap-2 sm:col-span-2"><input type="checkbox" name="quote" [(ngModel)]="form.quote" /> Quotation only: the client has not accepted yet</label>
        </div>
        <div class="flex justify-end gap-2 px-6 pb-5"><button type="button" class="btn-light" (click)="adding.set(false)">Cancel</button><button class="btn" [disabled]="busy()">{{ form.quote ? 'Save quotation' : 'Save policy' }}</button></div>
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
  readonly tabs: ['policies' | 'renewals' | 'claims' | 'office', string][] = [['policies', 'Policies and quotations'], ['renewals', 'Renewals'], ['claims', 'Claims'], ['office', 'Money and reports']];
  readonly tab = signal<'policies' | 'renewals' | 'claims' | 'office'>('policies');
  readonly opened = signal<number | null>(null);
  private readonly route = inject(ActivatedRoute);
  readonly adding = signal(false);
  readonly busy = signal(false);
  q = '';
  form: any = {};

  ngOnInit(): void {
    if (this.route.snapshot.data['tab']) this.tab.set(this.route.snapshot.data['tab']);
    void this.run(async () => {
      this.options.set(await firstValueFrom(this.http.get<Options>('/api/insurance/options')));
      await this.load();
    });
  }

  async load(): Promise<void> {
    await this.run(async () => {
      this.policies.set(await firstValueFrom(this.http.get<Policy[]>('/api/insurance/policies', { params: { q: this.q } })));
    });
  }

  className(code: string): string {
    return this.options()?.classes.find(c => c.id === code)?.name ?? code;
  }

  startNew(): void {
    this.form = { clientId: null, insurerId: null, classCode: '', insured: '', insurerRef: '', sumInsured: null, premium: null, frequency: 'MONTHLY', commissionPct: null, startOn: today(), endOn: nextYear(), excess: '', details: '', agentId: null, quote: false, quoteGroup: null };
    this.adding.set(true);
  }

  chose(insurerId: number): void {
    this.form.commissionPct = this.options()?.insurers.find(i => i.id === insurerId)?.commissionPct ?? this.form.commissionPct;
  }

  async save(): Promise<void> {
    this.busy.set(true);
    await this.run(async () => {
      const made = await firstValueFrom(this.http.post<{ id: number }>('/api/insurance/policies', this.form));
      this.toast.success(this.form.quote ? 'Quotation saved' : 'Policy saved. Bill premiums due when you are ready.');
      if (this.form.quote) this.opened.set(made.id);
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

  /** A second insurer's price for the same risk, to compare. */
  another(p: Policy & { quoteGroup?: string; clientId?: number }): void {
    void this.run(async () => {
      const d = await firstValueFrom(this.http.get<any>(`/api/insurance/policies/${p.id}/detail`));
      const q = d.policy;
      this.form = { clientId: q.clientId, insurerId: null, classCode: q.classCode, insured: q.insured, insurerRef: '', sumInsured: q.sumInsured, premium: null, frequency: q.frequency, commissionPct: null,
        startOn: q.startOn, endOn: q.endOn, excess: q.excess ?? '', details: q.details ?? '', agentId: null, quote: true, quoteGroup: q.quoteGroup };
      this.adding.set(true);
    });
  }

  lapse(): void {
    if (!confirm('Mark policies with premiums unpaid beyond the days of grace as lapsed?')) return;
    void this.run(async () => {
      const out = await firstValueFrom(this.http.post<{ lapsed: number }>('/api/insurance/lapse', {}));
      this.toast.success(out.lapsed ? `${out.lapsed} policy(ies) lapsed` : 'Nothing to lapse');
      await this.load();
    });
  }

  closeDetail(): void {
    this.opened.set(null);
    void this.load();
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
