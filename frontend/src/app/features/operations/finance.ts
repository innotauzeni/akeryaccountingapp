import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { downloadExcel, downloadPdf, SheetRow } from '../../shared/export';
import { Screen } from './base';

interface Year { id: number; name: string; startDate: string; endDate: string; closed: boolean; closedBy: string | null; result: number; unposted: number }

@Component({
  imports: [DatePipe, DecimalPipe],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Year end</h1><p class="text-slate-500">Closing locks every period of the year. Its profit carries into equity on later reports.</p></div></div>
    <div class="card overflow-x-auto !p-0">
      <table class="w-full text-left">
        <thead class="grid-head text-xs uppercase"><tr><th class="px-4 py-3">Year</th><th class="px-4 py-3">From</th><th class="px-4 py-3">To</th><th class="px-4 py-3 text-right">Profit or loss</th><th class="px-4 py-3">Status</th><th></th></tr></thead>
        <tbody>
          @for (y of years(); track y.id) {
            <tr class="border-t border-slate-100 dark:border-slate-800">
              <td class="px-4 py-2.5 font-medium">{{ y.name }}</td><td class="px-4">{{ y.startDate | date: 'd MMM yyyy' }}</td><td class="px-4">{{ y.endDate | date: 'd MMM yyyy' }}</td>
              <td class="px-4 text-right tabular-nums" [class.text-red-600]="y.result < 0">{{ y.result | number: '1.2-2' }}</td>
              <td class="px-4">@if (y.closed) { <span class="badge badge-green">Closed by {{ y.closedBy }}</span> } @else { <span class="badge badge-amber">Open</span> @if (y.unposted) { <span class="badge badge-red">{{ y.unposted }} unposted</span> } }</td>
              <td class="px-4 py-1.5 text-right">
                @if (!y.closed && can('FIN.YEAREND.POST')) { <button class="btn !py-1" (click)="close(y)">Close year</button> }
                @if (y.closed && can('FIN.YEAREND.REVERSE')) { <button class="btn-light !py-1" (click)="reopen(y)">Reopen</button> }
              </td>
            </tr>
          } @empty { <tr><td colspan="6" class="px-4 py-10 text-center text-slate-400">No fiscal years yet</td></tr> }
        </tbody>
      </table>
    </div>
  `,
})
export class YearEnd extends Screen implements OnInit {
  readonly years = signal<Year[]>([]);

  ngOnInit(): void {
    this.load();
  }

  load(): Promise<void> {
    return this.run(async () => this.years.set(await this.get<Year[]>('/api/year-end')));
  }

  close(y: Year): void {
    if (confirm(`Close ${y.name}? Nothing more can be posted into it.`)) this.send('post', `/api/year-end/${y.id}/close`, {}, 'Year closed');
  }

  reopen(y: Year): void {
    if (confirm(`Reopen ${y.name}?`)) this.send('post', `/api/year-end/${y.id}/reopen`, {}, 'Reopened. Open the periods you need under Fiscal Periods');
  }
}

interface Recurring { id: number; name: string; journal: string; description: string; frequency: string; nextDate: string; endDate: string | null; autoPost: number | boolean; active: number | boolean }

@Component({
  imports: [FormsModule],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Recurring journals</h1><p class="text-slate-500">Rent, accruals and the like: copied from a journal you have already posted</p></div>
      @if (session.me()?.branchId && can('FIN.RECUR.CREATE')) { <button class="btn" [disabled]="busy()" (click)="runDue()">Make the ones due</button> }</div>
    @if (!session.me()?.branchId) { <p class="card mb-4 py-6 text-center text-slate-500">Choose a branch at the top right to add or run them.</p> }
    @else if (can('FIN.RECUR.CREATE')) {
      <form class="card mb-4 flex flex-wrap items-end gap-2" (ngSubmit)="add()">
        <label><span class="label">Name</span><input class="input" name="rname" [(ngModel)]="form.name" required maxlength="100" /></label>
        <label class="min-w-72 flex-1"><span class="label">Copy this journal</span><select class="input" name="journal" [(ngModel)]="form.journalId" required>@for (j of journals(); track j.id) { <option [ngValue]="j.id">{{ j.name }}</option> }</select></label>
        <label><span class="label">Every</span><select class="input !w-32" name="frequency" [(ngModel)]="form.frequency"><option value="WEEKLY">Week</option><option value="MONTHLY">Month</option><option value="QUARTERLY">Quarter</option><option value="YEARLY">Year</option></select></label>
        <label><span class="label">Next on</span><input type="date" class="input !w-auto" name="next" [(ngModel)]="form.nextDate" required /></label>
        <label><span class="label">Until</span><input type="date" class="input !w-auto" name="end" [(ngModel)]="form.endDate" /></label>
        <label class="flex items-center gap-2 pb-2"><input type="checkbox" name="auto" [(ngModel)]="form.autoPost" /> Post them too</label>
        <button class="btn" [disabled]="busy() || !form.journalId">Add</button>
      </form>
    }
    <div class="card overflow-x-auto !p-0">
      <table class="w-full text-left">
        <thead class="grid-head text-xs uppercase"><tr><th class="px-3 py-2">Name</th><th class="px-3 py-2">Copies</th><th class="px-3 py-2">Every</th><th class="px-3 py-2">Next</th><th class="px-3 py-2">Until</th><th class="px-3 py-2">Posting</th><th></th></tr></thead>
        <tbody>
          @for (r of list(); track r.id) {
            <tr class="border-t border-slate-100 dark:border-slate-800" [class.opacity-50]="!r.active">
              <td class="px-3 py-2 font-medium">{{ r.name }}</td><td class="px-3">{{ r.journal }} · {{ r.description }}</td><td class="px-3">{{ r.frequency.toLowerCase() }}</td>
              <td class="px-3"><span class="badge" [class]="r.active && r.nextDate <= today ? 'badge-red' : ''">{{ r.nextDate }}</span></td><td class="px-3">{{ r.endDate }}</td><td class="px-3">{{ r.autoPost ? 'Automatic' : 'Left as draft' }}</td>
              <td class="px-3 py-1.5 text-right">@if (can('FIN.RECUR.EDIT')) { <button class="btn-light !py-1" (click)="toggle(r)">{{ r.active ? 'Stop' : 'Start' }}</button> }</td>
            </tr>
          } @empty { <tr><td colspan="7" class="px-3 py-10 text-center text-slate-400">None yet</td></tr> }
        </tbody>
      </table>
    </div>
  `,
})
export class RecurringJournals extends Screen implements OnInit {
  readonly list = signal<Recurring[]>([]);
  readonly journals = signal<{ id: number; name: string }[]>([]);
  form = { name: '', journalId: null as number | null, frequency: 'MONTHLY', nextDate: this.today, endDate: null as string | null, autoPost: false };

  ngOnInit(): void {
    this.load();
  }

  load(): Promise<void> {
    return this.run(async () => {
      const found = await this.get<{ recurring: Recurring[]; journals: { id: number; name: string }[] }>('/api/recurring-journals');
      this.list.set(found.recurring);
      this.journals.set(found.journals);
    });
  }

  async add(): Promise<void> {
    if (await this.send('post', '/api/recurring-journals', this.form)) this.form.name = '';
  }

  toggle(r: Recurring): void {
    this.send('post', `/api/recurring-journals/${r.id}/toggle`, {});
  }

  runDue(): Promise<void> {
    return this.run(async () => {
      const r = await new Promise<{ made: number; posted: number }>((resolve, reject) =>
        this.http.post<{ made: number; posted: number }>('/api/recurring-journals/run', {}).subscribe({ next: resolve, error: reject }));
      this.toast.success(r.made ? `${r.made} journal(s) made, ${r.posted} posted` : 'Nothing is due');
      await this.load();
    });
  }
}

interface Flow { activity: string; code: string; name: string; amount: number }

@Component({
  imports: [FormsModule, DecimalPipe],
  template: `
    <div class="mx-auto max-w-4xl">
      <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Cash flow</h1><p class="text-slate-500">Where cash came from and where it went</p></div>
        <label><span class="label">From</span><input type="date" class="input !w-auto" name="from" [(ngModel)]="from" (change)="load()" /></label>
        <label><span class="label">To</span><input type="date" class="input !w-auto" name="to" [(ngModel)]="to" (change)="load()" /></label>
        @if (can('RPT.CASHFLOW.EXPORT')) { <button class="btn-light self-end" (click)="excel()">Excel</button><button class="btn-light self-end" (click)="pdf()">PDF</button> }
      </div>
      <div class="mb-4 grid gap-3 sm:grid-cols-3">
        <div class="card"><div class="text-slate-500">Cash at the start</div><div class="text-2xl font-bold">{{ opening() | number: '1.2-2' }}</div></div>
        <div class="card"><div class="text-slate-500">Change</div><div class="text-2xl font-bold" [class.text-red-600]="closing() < opening()" [class.text-emerald-600]="closing() > opening()">{{ closing() - opening() | number: '1.2-2' }}</div></div>
        <div class="card"><div class="text-slate-500">Cash at the end</div><div class="text-2xl font-bold">{{ closing() | number: '1.2-2' }}</div></div>
      </div>
      @for (g of groups(); track g.title) {
        <section class="card mb-3 !p-0">
          <h2 class="grid-head rounded-t-xl px-4 py-2 font-bold">{{ g.title }} activities</h2>
          <table class="w-full"><tbody class="tabular-nums">
            @for (r of g.rows; track r.code) { <tr class="border-b border-slate-100 dark:border-slate-800"><td class="px-4 py-1.5">{{ r.code }} {{ r.name }}</td><td class="px-4 text-right" [class.text-red-600]="r.amount < 0">{{ r.amount | number: '1.2-2' }}</td></tr> }
            <tr class="font-bold"><td class="px-4 py-2">Net from {{ g.title.toLowerCase() }}</td><td class="px-4 text-right">{{ g.total | number: '1.2-2' }}</td></tr>
          </tbody></table>
        </section>
      } @empty { <p class="card py-10 text-center text-slate-400">No cash moved in these dates</p> }
    </div>
  `,
})
export class CashFlow extends Screen implements OnInit {
  readonly rows = signal<Flow[]>([]);
  readonly opening = signal(0);
  readonly closing = signal(0);
  readonly groups = computed(() => ['Operating', 'Investing', 'Financing'].map(title => {
    const rows = this.rows().filter(r => r.activity === title);
    return { title, rows, total: rows.reduce((t, r) => t + r.amount, 0) };
  }).filter(g => g.rows.length));
  from = `${this.today.slice(0, 4)}-01-01`;
  to = this.today;

  ngOnInit(): void {
    this.load();
  }

  load(): Promise<void> {
    return this.run(async () => {
      const found = await this.get<{ opening: number; closing: number; rows: Flow[] }>(`/api/reports/cash-flow?from=${this.from}&to=${this.to}`);
      this.rows.set(found.rows);
      this.opening.set(found.opening);
      this.closing.set(found.closing);
    });
  }

  private sheet(): SheetRow[] {
    const out: SheetRow[] = [{ cells: [`Cash flow, ${this.from} to ${this.to}`], style: 'title' }, { cells: ['Account', 'Amount'], style: 'head' }, { cells: ['Cash at the start', this.opening()], style: 'bold' }];
    const totals: number[] = [3];
    for (const g of this.groups()) {
      out.push({ cells: [`${g.title} activities`], style: 'bold' });
      const first = out.length + 1;
      for (const r of g.rows) out.push({ cells: [`${r.code} ${r.name}`, r.amount] });
      out.push({ cells: [`Net from ${g.title.toLowerCase()}`, { f: `SUM(B${first}:B${out.length})`, v: g.total }], style: 'bold' });
      totals.push(out.length);
    }
    out.push({ cells: ['Cash at the end', { f: totals.map(n => `B${n}`).join('+'), v: this.closing() }], style: 'bold' });
    return out;
  }

  excel(): void {
    downloadExcel('cash-flow', this.sheet(), [50, 18]);
  }

  pdf(): void {
    this.run(() => downloadPdf('cash-flow', this.sheet()));
  }
}
