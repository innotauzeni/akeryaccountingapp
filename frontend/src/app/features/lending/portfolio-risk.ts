import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { today } from '../ledger/journals';

interface Group { id: number | null; name: string; loans: number; principal: number; arrears: number; par1: number; par30: number; par60: number; par90: number }
interface Bucket { bucket: string; loans: number; principal: number; arrears: number; rate: number; provision: number }
interface Summary { asOf: string; total: Group; buckets: Bucket[]; byBranch: Group[]; byOfficer: Group[]; byProduct: Group[]; byGroup: Group[] }
interface Line { id: number; number: string; client: string; phone: string | null; branch: string; officer: string; product: string; currencyCode: string; principal: number; arrears: number; days: number; bucket: string; lastNote: string | null; promiseDate: string | null; followUps: number; restructured: boolean }
interface Page { items: Line[]; total: number; page: number; size: number }
interface Note { id: number; user: string; note: string; promiseDate: string | null; promiseAmount: number | null; createdAt: string }
interface Provision { branchId: number; branch: string; principal: number; required: number; allowance: number; adjustment: number }
interface Officer { id: number; name: string }

const LABELS: Record<string, string> = { CURRENT: 'Not late', '1-30': '1 to 30 days', '31-60': '31 to 60 days', '61-90': '61 to 90 days', '90+': 'Over 90 days' };

/** How the loan book is doing across all branches: who is behind, who is looking after them, and what to set aside. */
@Component({
  imports: [Icon, DecimalPipe, DatePipe, FormsModule, RouterLink],
  template: `
    <div class="mx-auto max-w-7xl space-y-4">
      <div class="page-head">
        <app-icon name="chart" class="!h-8 !w-8 text-indigo-500" />
        <div class="mr-auto">
          <h1 class="text-2xl font-bold">Portfolio risk</h1>
          <p class="text-slate-500">Where every loan stands across the branches{{ summary() ? ' · as of ' + summary()!.asOf : '' }}</p>
        </div>
        @if (canCollect) { <a routerLink="/lending/repayments/bulk" class="btn-light">Repayments from a sheet</a> }
        <button class="btn-light" [disabled]="busy()" (click)="refresh()">Refresh now</button>
      </div>

      @if (summary(); as s) {
        <div class="grid grid-cols-2 gap-3 md:grid-cols-5">
          <div class="card"><div class="text-xl font-bold">{{ s.total.loans | number }}</div><div class="text-xs text-slate-500">Running loans</div></div>
          <div class="card"><div class="text-xl font-bold">{{ s.total.principal | number: '1.2-2' }}</div><div class="text-xs text-slate-500">Principal owed</div></div>
          <div class="card"><div class="text-xl font-bold" [class.text-red-600]="s.total.arrears">{{ s.total.arrears | number: '1.2-2' }}</div><div class="text-xs text-slate-500">In arrears</div></div>
          <div class="card"><div class="text-xl font-bold" [class.text-red-600]="par(s.total, 30) > 5">{{ par(s.total, 30) | number: '1.1-1' }}%</div><div class="text-xs text-slate-500">Portfolio at risk, over 30 days</div></div>
          <div class="card"><div class="text-xl font-bold" [class.text-red-600]="par(s.total, 90) > 2">{{ par(s.total, 90) | number: '1.1-1' }}%</div><div class="text-xs text-slate-500">Portfolio at risk, over 90 days</div></div>
        </div>

        <section class="section overflow-x-auto">
          <h2>By days late, and what to set aside</h2>
          <table class="w-full text-left tabular-nums">
            <thead class="grid-head"><tr><th class="p-2">Days late</th><th class="p-2 text-right">Loans</th><th class="p-2 text-right">Principal owed</th><th class="p-2 text-right">Arrears</th><th class="p-2 text-right">Set aside %</th><th class="p-2 text-right">Allowance needed</th></tr></thead>
            <tbody>
              @for (b of s.buckets; track b.bucket) {
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-2"><button class="text-[var(--primary)] hover:underline" (click)="pick(b.bucket)">{{ label(b.bucket) }}</button></td>
                  <td class="p-2 text-right">{{ b.loans | number }}</td><td class="p-2 text-right">{{ b.principal | number: '1.2-2' }}</td><td class="p-2 text-right">{{ b.arrears | number: '1.2-2' }}</td>
                  <td class="p-2 text-right">@if (canSet) { <input type="number" min="0" max="100" step="any" class="input !w-20 text-right" [(ngModel)]="rates[b.bucket]" [name]="'r' + b.bucket" aria-label="Percent" /> } @else { {{ b.rate }} }</td>
                  <td class="p-2 text-right">{{ b.provision | number: '1.2-2' }}</td>
                </tr>
              }
            </tbody>
          </table>
          @if (canSet) { <button class="btn-light mt-3" [disabled]="busy()" (click)="saveRates()">Save these percentages</button> }
        </section>

        <section class="section overflow-x-auto">
          <div class="mb-2 flex flex-wrap gap-2">
            @for (t of tabs; track t[0]) { <button [class]="tab() === t[0] ? 'btn' : 'btn-light'" (click)="tab.set(t[0])">{{ t[1] }}</button> }
          </div>
          <table class="w-full text-left tabular-nums">
            <thead class="grid-head"><tr><th class="p-2">Name</th><th class="p-2 text-right">Loans</th><th class="p-2 text-right">Principal owed</th><th class="p-2 text-right">Arrears</th><th class="p-2 text-right">PAR 1</th><th class="p-2 text-right">PAR 30</th><th class="p-2 text-right">PAR 60</th><th class="p-2 text-right">PAR 90</th></tr></thead>
            <tbody>
              @for (g of group(); track g.name) {
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-2"><button class="text-[var(--primary)] hover:underline" (click)="focus(g)">{{ g.name }}</button></td>
                  <td class="p-2 text-right">{{ g.loans | number }}</td><td class="p-2 text-right">{{ g.principal | number: '1.2-2' }}</td><td class="p-2 text-right">{{ g.arrears | number: '1.2-2' }}</td>
                  <td class="p-2 text-right">{{ par(g, 1) | number: '1.1-1' }}%</td>
                  <td class="p-2 text-right" [class.text-red-600]="par(g, 30) > 5">{{ par(g, 30) | number: '1.1-1' }}%</td>
                  <td class="p-2 text-right">{{ par(g, 60) | number: '1.1-1' }}%</td>
                  <td class="p-2 text-right" [class.text-red-600]="par(g, 90) > 2">{{ par(g, 90) | number: '1.1-1' }}%</td>
                </tr>
              }
            </tbody>
          </table>
          <p class="hint mt-2">PAR 30 is the share of principal on loans more than 30 days behind. Click a name to see its loans.</p>
        </section>

        @if (canAssign) {
          <section class="section">
            <h2>Hand over an officer's loans</h2>
            <p class="mb-2 text-xs text-slate-500">When an officer leaves or a branch is reorganised, move every running and waiting loan to someone else in one step.</p>
            <div class="flex flex-wrap items-end gap-2">
              <label><span class="label">From</span>
                <select class="input !w-48" [(ngModel)]="handFrom" name="handFrom"><option [ngValue]="null">Choose</option>@for (o of officers(); track o.id) { <option [ngValue]="o.id">{{ o.name }}</option> }</select></label>
              <label><span class="label">To</span>
                <select class="input !w-48" [(ngModel)]="handTo" name="handTo"><option [ngValue]="null">Choose</option>@for (o of officers(); track o.id) { <option [ngValue]="o.id">{{ o.name }}</option> }</select></label>
              <button class="btn" type="button" [disabled]="!handFrom || !handTo || handFrom === handTo" (click)="handOver()">Move all their loans</button>
            </div>
          </section>
        }

        <section class="section overflow-x-auto">
          <h2>Loans behind on payments</h2>
          <div class="mb-3 flex flex-wrap items-end gap-2">
            <label><span class="label">Days late</span>
              <select class="input !w-40" [(ngModel)]="bucket" name="bucket" (ngModelChange)="reload()"><option value="">Any</option>@for (b of s.buckets; track b.bucket) { <option [value]="b.bucket">{{ label(b.bucket) }}</option> }</select></label>
            <label><span class="label">Officer</span>
              <select class="input !w-48" [(ngModel)]="officerId" name="officerFilter" (ngModelChange)="reload()"><option [ngValue]="null">Anyone</option>@for (o of officers(); track o.id) { <option [ngValue]="o.id">{{ o.name }}</option> }</select></label>
            <label><span class="label">Search</span><input class="input !w-56" [(ngModel)]="q" name="q" placeholder="Loan number or client" (keyup.enter)="reload()" /></label>
            <label class="flex items-center gap-2 pb-2"><input type="checkbox" [(ngModel)]="everyone" name="everyone" (ngModelChange)="reload()" /> Include loans not late</label>
            @if (branchId) { <button class="btn-light" (click)="branchId = null; reload()">Clear branch filter</button> }
          </div>
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-2">Loan</th><th class="p-2">Client</th><th class="p-2">Branch</th><th class="p-2">Officer</th><th class="p-2 text-right">Principal owed</th><th class="p-2 text-right">Arrears</th><th class="p-2 text-right">Days</th><th class="p-2">Last follow-up</th><th class="p-2"></th></tr></thead>
            <tbody>
              @for (l of loans()?.items; track l.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-2 font-medium"><a [routerLink]="['/lending/applications', l.id]" class="text-[var(--primary)]">{{ l.number }}</a></td>
                  <td class="p-2">{{ l.client }}@if (l.phone) { <div class="text-xs text-slate-500">{{ l.phone }}</div> }</td>
                  <td class="p-2">{{ l.branch }}</td>
                  <td class="p-2">@if (canAssign) { <select class="input !w-40 !py-1" [ngModel]="officerIdOf(l)" [name]="'o' + l.id" (ngModelChange)="assign(l, $event)"><option [ngValue]="null" disabled>Not assigned</option>@for (o of officers(); track o.id) { <option [ngValue]="o.id">{{ o.name }}</option> }</select> } @else { {{ l.officer }} }</td>
                  <td class="p-2 text-right tabular-nums">{{ l.currencyCode }} {{ l.principal | number: '1.2-2' }}</td>
                  <td class="p-2 text-right tabular-nums" [class.text-red-600]="l.arrears">{{ l.arrears | number: '1.2-2' }}</td>
                  <td class="p-2 text-right">{{ l.days || '' }}@if (l.restructured) { <div class="text-xs text-amber-700">rescheduled</div> }</td>
                  <td class="p-2 text-xs">{{ l.lastNote }}@if (l.promiseDate) { <div class="text-amber-700">Promised {{ l.promiseDate }}</div> }</td>
                  <td class="p-2 whitespace-nowrap"><button class="btn-light" (click)="notes(l)">Notes @if (l.followUps) { ({{ l.followUps }}) }</button></td>
                </tr>
                @if (open() === l.id) {
                  <tr><td colspan="9" class="bg-slate-50 p-3 dark:bg-slate-900">
                    @for (n of history(); track n.id) { <p class="mb-1"><b>{{ n.user }}</b> <span class="text-xs text-slate-500">{{ n.createdAt | date: 'dd MMM yyyy HH:mm' }}</span> {{ n.note }}@if (n.promiseDate) { <span class="text-amber-700"> · promised {{ n.promiseAmount | number: '1.2-2' }} by {{ n.promiseDate }}</span> }</p> } @empty { <p class="text-slate-500">No follow-up yet.</p> }
                    @if (canNote) {
                      <div class="mt-2 flex flex-wrap items-end gap-2">
                        <label class="grow"><span class="label">Note</span><input class="input" [(ngModel)]="note.note" name="note" maxlength="500" placeholder="What was said or done" /></label>
                        <label><span class="label">Promised date</span><input type="date" class="input !w-auto" [(ngModel)]="note.promiseDate" name="pd" /></label>
                        <label><span class="label">Promised amount</span><input type="number" step="any" min="0" class="input !w-32" [(ngModel)]="note.promiseAmount" name="pa" /></label>
                        <button class="btn" [disabled]="busy() || !note.note.trim()" (click)="addNote(l)">Add</button>
                      </div>
                    }
                  </td></tr>
                }
              } @empty { <tr><td class="p-3 text-slate-500" colspan="9">Nothing here.</td></tr> }
            </tbody>
          </table>
          @if (loans(); as p) {
            <div class="mt-3 flex items-center gap-2 text-slate-500">
              <span>{{ p.total | number }} loans</span>
              <button class="btn-light" [disabled]="p.page === 0" (click)="go(p.page - 1)">Previous</button>
              <button class="btn-light" [disabled]="(p.page + 1) * p.size >= p.total" (click)="go(p.page + 1)">Next</button>
            </div>
          }
        </section>

        @if (cover(); as i) {
          <section class="section overflow-x-auto">
            <h2>Credit insurance</h2>
            <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
              <div class="card"><div class="text-xl font-bold">{{ i.collected | number: '1.2-2' }}</div><div class="text-xs text-slate-500">Premiums kept from loans</div></div>
              <div class="card"><div class="text-xl font-bold">{{ i.held | number: '1.2-2' }}</div><div class="text-xs text-slate-500">Held for the insurer</div></div>
            </div>
            @if (canSet) {
              <div class="mt-3 flex flex-wrap items-end gap-2">
                <label><span class="label">Send to the insurer</span><input type="number" step="any" min="0" class="input !w-32" name="ramt" [(ngModel)]="remit.amount" /></label>
                <label><span class="label">From</span><select class="input !w-56" name="racc" [(ngModel)]="remit.accountId">@for (x of accountsList(); track x.id) { <option [ngValue]="x.id">{{ x.name }}</option> }</select></label>
                <button class="btn" [disabled]="busy() || !remit.amount || !remit.accountId" (click)="sendPremiums()">Send</button>
              </div>
            }
            @if (i.claims.length) {
              <table class="mt-3 w-full text-left tabular-nums">
                <thead class="grid-head"><tr><th class="p-2">Loan</th><th class="p-2">Client</th><th class="p-2">Claimed on</th><th class="p-2 text-right">Claim</th><th class="p-2">Status</th><th class="p-2"></th></tr></thead>
                <tbody>@for (c of i.claims; track c.id) {
                  <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2"><a [routerLink]="['/lending/applications', c.applicationId]" class="text-[var(--primary)]">{{ c.number }}</a></td><td class="p-2">{{ c.client }}</td><td class="p-2">{{ c.claimedOn }}</td>
                    <td class="p-2 text-right">{{ c.amount | number: '1.2-2' }}</td><td class="p-2">{{ c.status === 'PAID' ? 'Paid ' + (c.paidAmount | number: '1.2-2') : 'Waiting for the insurer' }}</td>
                    <td class="p-2">@if (canSet && c.status === 'CLAIMED') { <button class="btn-light" (click)="insurerPaid(c)">Insurer paid</button> }</td></tr> }</tbody>
              </table>
            }
          </section>
        }

        <section class="section overflow-x-auto">
          <h2>Allowance for loan losses</h2>
          <p class="hint mb-2">What each branch should hold against its loans (the percentages above), what it holds now, and the difference to post.</p>
          <table class="w-full text-left tabular-nums">
            <thead class="grid-head"><tr><th class="p-2">Branch</th><th class="p-2 text-right">Principal owed</th><th class="p-2 text-right">Should hold</th><th class="p-2 text-right">Holds now</th><th class="p-2 text-right">To post</th></tr></thead>
            <tbody>
              @for (p of provision(); track p.branchId) {
                <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ p.branch }}</td><td class="p-2 text-right">{{ p.principal | number: '1.2-2' }}</td>
                  <td class="p-2 text-right">{{ p.required | number: '1.2-2' }}</td><td class="p-2 text-right">{{ p.allowance | number: '1.2-2' }}</td>
                  <td class="p-2 text-right font-medium" [class.text-red-600]="p.adjustment > 0" [class.text-emerald-600]="p.adjustment < 0">{{ p.adjustment | number: '1.2-2' }}</td></tr>
              } @empty { <tr><td class="p-3 text-slate-500" colspan="5">No loans.</td></tr> }
            </tbody>
          </table>
          @if (canSet) {
            <div class="mt-3 flex items-end gap-2">
              <label><span class="label">Date</span><input type="date" class="input !w-auto" [(ngModel)]="provisionDate" name="pdate" /></label>
              <button class="btn" [disabled]="busy()" (click)="post()">Post the allowance</button>
            </div>
            <p class="hint mt-2">One journal for each branch that needs a change: a cost to loan loss expense when it rises, released the other way when it falls.</p>
          }
        </section>

        <section class="section overflow-x-auto">
          <h2>Interest earned, not yet received</h2>
          <p class="hint mb-2">Without a run, interest is counted as income only when a client pays. A run counts what each loan has earned by the date as income, and holds it as <b>interest receivable</b> until the client pays. Loans more than the set number of days late (Settings → Lending) earn no more.</p>
          @if (receivable(); as r) {
            <table class="w-full text-left tabular-nums">
              <thead class="grid-head"><tr><th class="p-2">Branch</th><th class="p-2 text-right">Loans</th><th class="p-2 text-right">Interest receivable</th></tr></thead>
              <tbody>
                @for (b of r.byBranch; track b.branchId) { <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ b.branch }}</td><td class="p-2 text-right">{{ b.loans }}</td><td class="p-2 text-right">{{ b.receivable | number: '1.2-2' }}</td></tr> }
                @empty { <tr><td class="p-3 text-slate-500" colspan="3">None yet. Interest is counted when it is received until a run is posted.</td></tr> }
              </tbody>
            </table>
          }
          @if (canSet) {
            <div class="mt-3 flex flex-wrap items-end gap-2">
              <label><span class="label">Earned up to</span><input type="date" class="input !w-auto" [(ngModel)]="accrualDate" name="adate" /></label>
              <button class="btn-light" [disabled]="busy()" (click)="previewAccrual()">Show what it would add</button>
              <button class="btn" [disabled]="busy()" (click)="postAccrual()">Post the interest earned</button>
            </div>
            @if (accrualPreview() !== null) { <p class="mt-2">This run would add <b>{{ accrualPreview() | number: '1.2-2' }}</b> to interest income.</p> }
            <p class="hint mt-2">One journal for each branch. Running it again for the same date adds nothing, so it is safe to repeat.</p>
          }
          @if (receivable(); as r) {
            @if (r.runs.length) {
              <h3 class="mt-3 font-bold">Recent runs</h3>
              @for (x of r.runs; track $index) { <div class="flex gap-3 border-b border-slate-100 py-1 dark:border-slate-800"><span>{{ x.runDate }}</span><span class="mr-auto">{{ x.branch }} · {{ x.loans }} loans</span><b>{{ x.amount | number: '1.2-2' }}</b></div> }
            }
          }
        </section>
      }
    </div>
  `,
})
export class PortfolioRisk implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);

  readonly canSet = this.session.can('LON.RISK.POST');
  readonly canCollect = this.session.can('LON.REPAYMENT.CREATE');
  readonly canNote = this.session.can('LON.RISK.CREATE');
  readonly canAssign = this.session.can('LON.APPLICATION.EDIT');
  readonly summary = signal<Summary | null>(null);
  readonly loans = signal<Page | null>(null);
  readonly provision = signal<Provision[]>([]);
  readonly officers = signal<Officer[]>([]);
  readonly cover = signal<{ held: number; collected: number; claims: { id: number; applicationId: number; number: string; client: string; claimedOn: string; amount: number; status: string; paidAmount: number | null }[] } | null>(null);
  readonly accountsList = signal<{ id: number; name: string }[]>([]);
  remit = { amount: null as number | null, accountId: null as number | null };
  readonly history = signal<Note[]>([]);
  readonly open = signal<number | null>(null);
  readonly busy = signal(false);
  readonly tab = signal<'byBranch' | 'byOfficer' | 'byProduct' | 'byGroup'>('byBranch');
  readonly tabs: ['byBranch' | 'byOfficer' | 'byProduct' | 'byGroup', string][] = [['byBranch', 'By branch'], ['byOfficer', 'By officer'], ['byProduct', 'By product'], ['byGroup', 'By group']];
  rates: Record<string, number> = {};
  bucket = '';
  officerId: number | null = null;
  branchId: number | null = null;
  q = '';
  everyone = false;
  page = 0;
  provisionDate = today();
  accrualDate = today();
  readonly receivable = signal<{ byBranch: { branchId: number; branch: string; loans: number; receivable: number }[]; runs: { runDate: string; branch: string; loans: number; amount: number }[] } | null>(null);
  readonly accrualPreview = signal<number | null>(null);
  note = { note: '', promiseDate: null as string | null, promiseAmount: null as number | null };
  private readonly names = new Map<number, string>();

  async ngOnInit(): Promise<void> {
    await this.run(async () => {
      this.officers.set(await firstValueFrom(this.http.get<Officer[]>('/api/lending/risk/officers')));
      this.officers().forEach(o => this.names.set(o.id, o.name));
      await this.load();
    });
  }

  label(bucket: string): string {
    return LABELS[bucket] ?? bucket;
  }

  par(g: Group, days: 1 | 30 | 60 | 90): number {
    const at = days === 1 ? g.par1 : days === 30 ? g.par30 : days === 60 ? g.par60 : g.par90;
    return g.principal ? (at / g.principal) * 100 : 0;
  }

  group(): Group[] {
    return this.summary()?.[this.tab()] ?? [];
  }

  officerIdOf(l: Line): number | null {
    return [...this.names.entries()].find(([, n]) => n === l.officer)?.[0] ?? null;
  }

  async load(): Promise<void> {
    const s = await firstValueFrom(this.http.get<Summary>('/api/lending/risk/summary'));
    this.summary.set(s);
    this.rates = Object.fromEntries(s.buckets.map(b => [b.bucket, b.rate]));
    this.cover.set(await firstValueFrom(this.http.get('/api/lending/insurance')) as never);
    if (this.canSet && !this.accountsList().length) this.accountsList.set((await firstValueFrom(this.http.get<{ accounts: { id: number; name: string }[] }>('/api/lending/options'))).accounts);
    const prov = await firstValueFrom(this.http.get<{ branches: Provision[] }>('/api/lending/risk/provision'));
    this.provision.set(prov.branches);
    this.receivable.set(await firstValueFrom(this.http.get('/api/lending/interest-receivable')) as never);
    await this.fetch();
  }

  async fetch(): Promise<void> {
    let params = new HttpParams().set('arrearsOnly', !this.everyone).set('page', this.page).set('size', 25);
    if (this.bucket) params = params.set('bucket', this.bucket);
    if (this.officerId) params = params.set('officerId', this.officerId);
    if (this.branchId) params = params.set('branchId', this.branchId);
    if (this.q.trim()) params = params.set('q', this.q.trim());
    this.loans.set(await firstValueFrom(this.http.get<Page>('/api/lending/risk/loans', { params })));
  }

  reload(): Promise<void> {
    this.page = 0;
    return this.run(() => this.fetch());
  }

  go(page: number): Promise<void> {
    this.page = page;
    return this.run(() => this.fetch());
  }

  pick(bucket: string): Promise<void> {
    this.bucket = bucket;
    return this.reload();
  }

  focus(g: Group): Promise<void> | void {
    if (g.id == null) return;
    if (this.tab() === 'byBranch') this.branchId = g.id;
    else if (this.tab() === 'byOfficer') this.officerId = g.id || null;
    else this.q = '';
    return this.reload();
  }

  refresh(): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post('/api/lending/risk/refresh', {}));
      await this.load();
      this.toast.success('Brought up to date');
    });
  }

  saveRates(): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.put('/api/lending/risk/provision-rates', { rates: Object.entries(this.rates).map(([bucket, rate]) => ({ bucket, rate })) }));
      await this.load();
      this.toast.success('Saved');
    });
  }

  post(): Promise<void> | void {
    if (!confirm('Post the allowance for loan losses as of ' + this.provisionDate + '?')) return;
    return this.run(async () => {
      const r = await firstValueFrom(this.http.post<{ journals: number }>('/api/lending/risk/provision', { date: this.provisionDate }));
      await this.load();
      this.toast.success(r.journals ? `${r.journals} journal${r.journals === 1 ? '' : 's'} posted` : 'Nothing to change');
    });
  }

  previewAccrual(): Promise<void> | void {
    return this.run(async () => {
      const r = await firstValueFrom(this.http.get<{ total: number }>('/api/lending/interest-accrual', { params: { date: this.accrualDate } }));
      this.accrualPreview.set(r.total);
    });
  }

  postAccrual(): Promise<void> | void {
    if (!confirm('Post the interest earned up to ' + this.accrualDate + '?')) return;
    return this.run(async () => {
      const r = await firstValueFrom(this.http.post<{ journals: number; amount: number }>('/api/lending/interest-accrual', { date: this.accrualDate }));
      this.accrualPreview.set(null);
      await this.load();
      this.toast.success(r.journals ? `${r.journals} journal${r.journals === 1 ? '' : 's'} posted` : 'Nothing new has been earned');
    });
  }

  sendPremiums(): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post('/api/lending/insurance/remit', { accountId: this.remit.accountId, date: today(), amount: this.remit.amount }));
      this.remit.amount = null;
      await this.load();
      this.toast.success('Sent');
    });
  }

  insurerPaid(c: { id: number; amount: number }): Promise<void> | void {
    const paid = prompt('How much did the insurer pay? (' + c.amount + ' was claimed)', String(c.amount));
    if (paid === null || !this.accountsList().length) return;
    return this.run(async () => {
      await firstValueFrom(this.http.post('/api/lending/insurance/claims/' + c.id + '/paid', { accountId: this.remit.accountId ?? this.accountsList()[0].id, date: today(), amount: Number(paid) }));
      await this.load();
      this.toast.success('Recorded');
    });
  }

  handFrom: number | null = null;
  handTo: number | null = null;

  async handOver(): Promise<void> {
    if (!confirm('Move every running and waiting loan from ' + this.names.get(this.handFrom!) + ' to ' + this.names.get(this.handTo!) + '?')) return;
    try {
      const r = await firstValueFrom(this.http.post<{ moved: number }>('/api/lending/risk/reassign', { fromOfficerId: this.handFrom, toOfficerId: this.handTo }));
      this.toast.success(r.moved + ' loans moved');
      this.handFrom = null;
      this.handTo = null;
      await this.reload();
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  assign(l: Line, officerId: number | null): Promise<void> | void {
    if (!officerId) return;
    return this.run(async () => {
      await firstValueFrom(this.http.put(`/api/lending/applications/${l.id}/officer`, { officerId }));
      await this.fetch();
    });
  }

  async notes(l: Line): Promise<void> {
    if (this.open() === l.id) {
      this.open.set(null);
      return;
    }
    await this.run(async () => {
      this.history.set(await firstValueFrom(this.http.get<Note[]>(`/api/lending/applications/${l.id}/followups`)));
      this.note = { note: '', promiseDate: null, promiseAmount: null };
      this.open.set(l.id);
    });
  }

  addNote(l: Line): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/lending/applications/${l.id}/followups`, this.note));
      this.history.set(await firstValueFrom(this.http.get<Note[]>(`/api/lending/applications/${l.id}/followups`)));
      this.note = { note: '', promiseDate: null, promiseAmount: null };
      await this.fetch();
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
