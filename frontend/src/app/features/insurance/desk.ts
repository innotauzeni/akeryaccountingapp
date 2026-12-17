import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';
import { printBordereau } from './print';

const iso = (d: Date) => d.toLocaleDateString('en-CA');

/** Policies coming to an end, with reminders. */
@Component({
  selector: 'app-renewals',
  imports: [FormsModule, DecimalPipe],
  template: `
    <div class="mb-2 flex flex-wrap items-center gap-2"><label class="flex items-center gap-2"><span>Ending within</span><input type="number" min="1" max="365" class="input !w-20" name="days" [(ngModel)]="days" (change)="load()" /> days</label>
      @if (canEdit && rows().length) { <button class="btn-light" (click)="remind(false)">Preview reminders</button> <button class="btn" (click)="remind(true)">Send SMS reminders</button> }</div>
    @if (messages().length) { <div class="card mb-3">@for (m of messages(); track m.policyId) { <p class="border-t border-slate-100 py-1 text-sm dark:border-slate-800"><strong>{{ m.number }}</strong> · {{ m.result }} · {{ m.text }}</p> }</div> }
    <div class="card overflow-x-auto !p-0"><table class="w-full text-left"><thead class="text-slate-500"><tr><th class="px-3 py-2">Policy</th><th class="px-3 py-2">Client</th><th class="px-3 py-2">Insured</th><th class="px-3 py-2">Ends</th><th class="px-3 py-2 text-right">Premium</th><th class="px-3 py-2">Reminded</th></tr></thead>
      <tbody>@for (r of rows(); track r.id) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-3 py-2"><button class="cursor-pointer text-[var(--primary)] underline" (click)="open.emit(r.id)">{{ r.number }}</button></td>
        <td class="px-3 py-2">{{ r.client }}<div class="text-xs text-slate-500">{{ r.phone }}</div></td><td class="px-3 py-2">{{ r.insured }}<div class="text-xs text-slate-500">{{ r.insurer }}</div></td>
        <td class="px-3 py-2">{{ r.endOn }}<div class="text-xs" [class.text-red-600]="r.daysLeft <= 7">{{ r.daysLeft < 0 ? 'expired' : r.daysLeft + ' days' }}</div></td><td class="px-3 py-2 text-right tabular-nums">{{ r.premium | number: '1.2-2' }}</td><td class="px-3 py-2 text-xs">{{ r.remindedAt?.slice(0, 10) }}</td></tr> }
      @empty { <tr><td colspan="6" class="px-3 py-8 text-center text-slate-400">Nothing is due for renewal</td></tr> }</tbody></table></div>
  `,
})
export class Renewals implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly open = output<number>();
  readonly canEdit = inject(Session).can('INS.POLICY.EDIT');
  readonly rows = signal<any[]>([]);
  readonly messages = signal<any[]>([]);
  days = 45;

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    try {
      this.rows.set(await firstValueFrom(this.http.get<any[]>('/api/insurance/renewals', { params: { days: this.days } })));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async remind(send: boolean): Promise<void> {
    if (send && !confirm(`Send an SMS to ${this.rows().length} client(s)?`)) return;
    try {
      this.messages.set(await firstValueFrom(this.http.post<any[]>('/api/insurance/renewals/remind', { policyIds: this.rows().map(r => r.id), send })));
      if (send) await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}

/** Claims from report to payment. */
@Component({
  selector: 'app-claims',
  imports: [FormsModule, DecimalPipe],
  template: `
    <div class="mb-2 flex flex-wrap items-center gap-2"><select class="input !w-44" aria-label="Status" name="status" [(ngModel)]="status" (change)="load()"><option value="">All claims</option>@for (s of statuses; track s) { <option [value]="s">{{ s.toLowerCase() }}</option> }</select>
      @if (session.can('INS.CLAIM.CREATE')) { <button class="btn" (click)="startNew()">+ New claim</button> }</div>
    <div class="card overflow-x-auto !p-0"><table class="w-full text-left"><thead class="text-slate-500"><tr><th class="px-3 py-2">Claim</th><th class="px-3 py-2">Client and policy</th><th class="px-3 py-2">What happened</th><th class="px-3 py-2 text-right">Claimed / approved</th><th class="px-3 py-2">Status</th><th></th></tr></thead>
      <tbody>@for (k of rows(); track k.id) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-3 py-2 font-medium">{{ k.number }}<div class="text-xs text-slate-500">{{ k.age }} days old</div></td>
        <td class="px-3 py-2">{{ k.client }}<div class="text-xs text-slate-500">{{ k.policy }} · {{ k.insurer }}</div></td><td class="px-3 py-2">{{ k.description }}<div class="text-xs text-slate-500">{{ k.incidentOn }}</div></td>
        <td class="px-3 py-2 text-right tabular-nums">{{ k.claimed | number: '1.2-2' }}<div class="text-xs text-slate-500">{{ k.approved | number: '1.2-2' }}</div></td>
        <td class="px-3 py-2">{{ k.status.toLowerCase() }}@if (k.received > 0) { <div class="text-xs text-slate-500">got {{ k.received | number: '1.2-2' }}, paid {{ k.paidOut | number: '1.2-2' }}</div> }</td>
        <td class="px-3 py-1.5 text-right">@if (session.can('INS.CLAIM.EDIT')) { <button class="btn-light !py-1" (click)="work(k)">Update</button> }</td></tr> }
      @empty { <tr><td colspan="6" class="px-3 py-8 text-center text-slate-400">No claims</td></tr> }</tbody></table></div>

    @if (adding()) {
      <div class="modal-backdrop"><form class="modal max-w-xl" role="dialog" aria-modal="true" aria-label="New claim" (ngSubmit)="save()">
        <div class="modal-head"><h2 class="mr-auto text-xl font-bold">New claim</h2><button type="button" class="modal-close" aria-label="Close" (click)="adding.set(false)">×</button></div>
        <div class="grid gap-3 px-6 py-5 sm:grid-cols-2">
          <label class="sm:col-span-2"><span class="label">Policy</span><select class="input" name="policy" [(ngModel)]="form.policyId" required>@for (p of policies(); track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }</select></label>
          <label><span class="label">Happened on</span><input type="date" class="input" name="incident" [(ngModel)]="form.incidentOn" required /></label>
          <label><span class="label">Reported on</span><input type="date" class="input" name="reported" [(ngModel)]="form.reportedOn" required /></label>
          <label class="sm:col-span-2"><span class="label">What happened</span><input class="input" name="what" [(ngModel)]="form.description" required maxlength="500" /></label>
          <label><span class="label">Amount claimed</span><input type="number" step="any" min="0" class="input" name="claimed" [(ngModel)]="form.claimed" /></label>
        </div>
        <div class="flex justify-end gap-2 px-6 pb-5"><button type="button" class="btn-light" (click)="adding.set(false)">Cancel</button><button class="btn">Record claim</button></div>
      </form></div>
    }
    @if (current(); as k) {
      <div class="modal-backdrop"><div class="modal max-w-xl" role="dialog" aria-modal="true" aria-label="Claim">
        <div class="modal-head"><div class="mr-auto"><h2 class="text-xl font-bold">{{ k.number }} · {{ k.client }}</h2><p class="text-slate-500">{{ k.insured }}</p></div><button class="modal-close" aria-label="Close" (click)="current.set(null)">×</button></div>
        <div class="space-y-4 overflow-y-auto px-6 py-5">
          <form class="card space-y-2" (ngSubmit)="move()"><h3 class="font-bold">Progress</h3>
            <div class="flex flex-wrap gap-2"><label><span class="label">Now it is</span><select class="input !w-40" name="newstatus" [(ngModel)]="step.status">@for (s of statuses; track s) { <option [value]="s">{{ s.toLowerCase() }}</option> }</select></label>
              <label><span class="label">Approved amount</span><input type="number" step="any" min="0" class="input !w-32" name="approved" [(ngModel)]="step.approved" /></label>
              <label><span class="label">Insurer's claim number</span><input class="input !w-40" name="iref" [(ngModel)]="step.insurerRef" maxlength="60" /></label></div>
            <label class="block"><span class="label">Note (who said what, what is missing)</span><input class="input" name="cnote" [(ngModel)]="step.note" required maxlength="500" /></label>
            <button class="btn" [disabled]="!step.note.trim()">Save progress</button></form>
          <div class="card space-y-2"><h3 class="font-bold">Claim money through your account</h3>
            <p class="text-sm text-slate-500">Received {{ k.received | number: '1.2-2' }} · paid to client {{ k.paidOut | number: '1.2-2' }}. Leave this alone if the insurer pays the client directly.</p>
            <div class="flex flex-wrap items-end gap-2"><label><span class="label">Amount</span><input type="number" step="any" min="0" class="input !w-32" name="money" [(ngModel)]="money.amount" /></label>
              <label><span class="label">Bank or cash</span><select class="input !w-56" name="account" [(ngModel)]="money.accountId">@for (a of accounts(); track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select></label>
              <button class="btn-light" [disabled]="!money.amount || !money.accountId" (click)="pay('received')">Received from insurer</button>
              <button class="btn-light" [disabled]="!money.amount || !money.accountId" (click)="pay('paid')">Paid to client</button></div>
          </div>
        </div>
      </div></div>
    }
  `,
})
export class Claims implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly statuses = ['OPEN', 'SUBMITTED', 'APPROVED', 'PAID', 'REJECTED'];
  readonly rows = signal<any[]>([]);
  readonly policies = signal<{ id: number; name: string }[]>([]);
  readonly accounts = signal<{ id: number; name: string }[]>([]);
  readonly adding = signal(false);
  readonly current = signal<any>(null);
  status = '';
  form: any = {};
  step = { status: 'SUBMITTED', approved: null as number | null, insurerRef: '', note: '' };
  money = { amount: null as number | null, accountId: null as number | null };

  ngOnInit(): void {
    void this.run(async () => {
      await this.load();
      if (this.session.can('INS.POLICY.VIEW')) this.accounts.set((await firstValueFrom(this.http.get<any>('/api/insurance/options'))).accounts);
    });
  }

  async load(): Promise<void> {
    await this.run(async () => this.rows.set(await firstValueFrom(this.http.get<any[]>('/api/insurance/claims/board', { params: { status: this.status } }))));
  }

  startNew(): void {
    void this.run(async () => {
      this.policies.set((await firstValueFrom(this.http.get<any>('/api/insurance/claims/options'))).policies);
      this.form = { policyId: null, incidentOn: iso(new Date()), reportedOn: iso(new Date()), description: '', claimed: null };
      this.adding.set(true);
    });
  }

  save(): void {
    void this.run(async () => {
      await firstValueFrom(this.http.post('/api/insurance/claims', this.form));
      this.adding.set(false);
      await this.load();
    });
  }

  work(k: any): void {
    this.current.set(k);
    this.step = { status: k.status === 'OPEN' ? 'SUBMITTED' : k.status, approved: k.approved, insurerRef: k.insurerRef ?? '', note: '' };
    this.money = { amount: null, accountId: null };
  }

  private async refresh(): Promise<void> {
    await this.load();
    this.current.set(this.rows().find(k => k.id === this.current()?.id) ?? null);
  }

  move(): void {
    void this.run(async () => {
      await firstValueFrom(this.http.post(`/api/insurance/claims/${this.current().id}/status`, this.step));
      this.toast.success('Saved');
      this.step.note = '';
      await this.refresh();
    });
  }

  pay(what: 'received' | 'paid'): void {
    void this.run(async () => {
      await firstValueFrom(this.http.post(`/api/insurance/claims/${this.current().id}/${what}`, this.money));
      this.toast.success('Recorded');
      this.money.amount = null;
      await this.refresh();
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

/** Paying insurers and agents, the reports, and the broker's settings. */
@Component({
  selector: 'app-insurance-office',
  imports: [FormsModule, DecimalPipe],
  template: `
    <div class="card mb-3"><h2 class="mb-1 font-bold">To pay insurers</h2><p class="mb-2 text-sm text-slate-500">Premiums the clients have paid, less your commission, with refunds taken off.</p>
      @for (d of owed()?.due ?? []; track d.insurerId) {
        <div class="flex flex-wrap items-end gap-2 border-t border-slate-100 py-2 dark:border-slate-800"><strong class="mr-auto">{{ d.insurer }}</strong><span class="text-lg font-bold tabular-nums">{{ d.amount | number: '1.2-2' }}</span>
          <button class="btn-light" (click)="bordereau(d.insurerId, d.insurer)">Schedule</button>
          <select class="input !w-52" [attr.aria-label]="'Pay ' + d.insurer + ' from'" [name]="'from' + d.insurerId" [attr.name]="'from' + d.insurerId" [(ngModel)]="payFrom[d.insurerId]"><option [ngValue]="undefined">Paid from…</option>@for (a of accounts(); track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select>
          <button class="btn" [disabled]="!payFrom[d.insurerId]" (click)="remit(d.insurerId)">Record payment</button></div>
      } @empty { <p class="text-slate-400">Nothing waiting.</p> }
      @for (r of owed()?.paid ?? []; track r.id) { <div class="flex gap-2 border-t border-slate-100 py-1 text-sm dark:border-slate-800"><span class="w-24">{{ r.paidOn }}</span><span class="mr-auto">{{ r.insurer }} {{ r.reference }}</span><span class="tabular-nums">{{ r.amount | number: '1.2-2' }}</span></div> }
    </div>
    <div class="card mb-3"><h2 class="mb-1 font-bold">To pay agents</h2>
      @for (g of agents(); track g.agentId) {
        <div class="flex flex-wrap items-end gap-2 border-t border-slate-100 py-2 dark:border-slate-800"><strong class="mr-auto">{{ g.agent }}</strong><span class="font-bold tabular-nums">{{ g.amount | number: '1.2-2' }}</span>
          <select class="input !w-52" [attr.aria-label]="'Pay ' + g.agent + ' from'" [name]="'agent' + g.agentId" [attr.name]="'agent' + g.agentId" [(ngModel)]="agentFrom[g.agentId]"><option [ngValue]="undefined">Paid from…</option>@for (a of accounts(); track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select>
          <button class="btn" [disabled]="!agentFrom[g.agentId]" (click)="payAgent(g.agentId)">Pay</button></div>
      } @empty { <p class="text-slate-400">No agent commission waiting.</p> }
    </div>

    <div class="card mb-3"><h2 class="mb-2 font-bold">Reports</h2>
      <form class="mb-3 flex flex-wrap items-end gap-2" (ngSubmit)="report()"><label><span class="label">From</span><input type="date" class="input" name="from" [(ngModel)]="from" /></label><label><span class="label">To</span><input type="date" class="input" name="to" [(ngModel)]="to" /></label><button class="btn-light">Show</button></form>
      @if (data(); as d) {
        <div class="grid gap-4 md:grid-cols-2">
          @for (t of tables; track t[0]) {
            <div><h3 class="font-semibold">{{ t[1] }}</h3><table class="w-full text-left text-sm"><thead class="text-slate-500"><tr><th></th><th class="text-right">Policies</th><th class="text-right">Premium</th><th class="text-right">Commission</th></tr></thead>
              <tbody>@for (r of d[t[0]]; track r.name) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="py-1">{{ r.name }}</td><td class="text-right">{{ r.policies }}</td><td class="text-right tabular-nums">{{ r.premium | number: '1.2-2' }}</td><td class="text-right tabular-nums">{{ r.commission | number: '1.2-2' }}</td></tr> }</tbody></table></div>
          }
          <div><h3 class="font-semibold">Premiums clients still owe</h3>@for (a of d.ageing; track a.band) { <p class="flex justify-between border-t border-slate-100 py-1 text-sm dark:border-slate-800"><span>{{ a.band }}</span><span class="tabular-nums">{{ a.amount | number: '1.2-2' }}</span></p> } @empty { <p class="text-sm text-slate-400">Nothing owing</p> }</div>
          <div class="md:col-span-2"><h3 class="font-semibold">Claims experience</h3><table class="w-full text-left text-sm"><thead class="text-slate-500"><tr><th>Insurer</th><th class="text-right">Claims</th><th class="text-right">Claimed</th><th class="text-right">Approved</th><th class="text-right">Rejected</th><th class="text-right">Premium</th></tr></thead>
            <tbody>@for (r of d.claims; track r.insurer) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="py-1">{{ r.insurer }}</td><td class="text-right">{{ r.claims }}</td><td class="text-right">{{ r.claimed | number: '1.2-2' }}</td><td class="text-right">{{ r.approved | number: '1.2-2' }}</td><td class="text-right">{{ r.rejected }}</td><td class="text-right">{{ r.premium | number: '1.2-2' }}</td></tr> }</tbody></table></div>
        </div>
      }
    </div>

    <form class="card space-y-2" (ngSubmit)="saveSettings()"><h2 class="font-bold">Levies, grace and wording</h2>
      <div class="flex flex-wrap gap-2"><label><span class="label">Stamp duty %</span><input type="number" step="any" min="0" class="input !w-28" name="duty" [(ngModel)]="settings.stampDutyPct" /></label>
        <label><span class="label">Other levy %</span><input type="number" step="any" min="0" class="input !w-28" name="levy" [(ngModel)]="settings.levyPct" /></label>
        <label><span class="label">Days of grace before lapse</span><input type="number" min="1" max="365" class="input !w-28" name="grace" [(ngModel)]="settings.lapseDays" /></label></div>
      <label class="block"><span class="label">Wording printed on quotations and schedules</span><textarea class="input !h-20" name="wording" [(ngModel)]="settings.note" maxlength="2000"></textarea></label>
      <p class="text-xs text-slate-500">Check the current rates with your accountant: nothing is added until you set them.</p>
      @if (session.can('INS.INSURER.EDIT')) { <button class="btn">Save</button> }
    </form>
  `,
})
export class InsuranceOffice implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly owed = signal<any>(null);
  readonly agents = signal<any[]>([]);
  readonly accounts = signal<{ id: number; name: string }[]>([]);
  readonly data = signal<any>(null);
  readonly tables: [string, string][] = [['byInsurer', 'By insurer'], ['byClass', 'By class'], ['byAgent', 'By agent']];
  payFrom: Record<number, number> = {};
  agentFrom: Record<number, number> = {};
  from = iso(new Date(new Date().getFullYear(), 0, 1));
  to = iso(new Date());
  settings: any = { stampDutyPct: 0, levyPct: 0, lapseDays: 30, note: '' };

  ngOnInit(): void {
    void this.run(async () => {
      this.accounts.set((await firstValueFrom(this.http.get<any>('/api/insurance/options'))).accounts);
      this.settings = await firstValueFrom(this.http.get('/api/insurance/settings'));
      await this.load();
      await this.report();
    });
  }

  private async load(): Promise<void> {
    this.owed.set(await firstValueFrom(this.http.get('/api/insurance/owed')));
    this.agents.set(await firstValueFrom(this.http.get<any[]>('/api/insurance/agents/due')));
  }

  async report(): Promise<void> {
    await this.run(async () => this.data.set(await firstValueFrom(this.http.get('/api/insurance/report', { params: { from: this.from, to: this.to } }))));
  }

  bordereau(insurerId: number, insurer: string): void {
    void this.run(async () => {
      const lines = await firstValueFrom(this.http.get<any[]>('/api/insurance/bordereau', { params: { insurerId } }));
      printBordereau({ name: this.session.me()?.companies.find(c => c.id === this.session.me()?.companyId)?.name ?? '' }, insurer, lines);
    });
  }

  remit(insurerId: number): void {
    void this.run(async () => {
      await firstValueFrom(this.http.post('/api/insurance/remittances', { insurerId, accountId: this.payFrom[insurerId], date: iso(new Date()), reference: null }));
      this.toast.success('Payment recorded');
      await this.load();
    });
  }

  payAgent(id: number): void {
    void this.run(async () => {
      await firstValueFrom(this.http.post(`/api/insurance/agents/${id}/pay`, { accountId: this.agentFrom[id], date: iso(new Date()) }));
      this.toast.success('Paid');
      await this.load();
    });
  }

  async saveSettings(): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.http.put('/api/insurance/settings', this.settings));
      this.toast.success('Saved');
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
