import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';
import { Options } from './portfolio';
import { downloadExcel } from '../../shared/export';

const iso = (d: Date) => d.toLocaleDateString('en-CA');
const monday = (d: Date) => new Date(d.getTime() - ((d.getDay() + 6) % 7) * 86400000);

/** The week's hours for a job, one line per worker; approving them puts the wages on the job; then pay them. */
@Component({
  imports: [FormsModule, DecimalPipe, RouterLink],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Timesheets</h1><p class="text-slate-500">Hours by job and week, approval and wages</p></div>
      <a class="btn-light" routerLink="/m/con-workers">Site workers</a></div>
    <div class="mb-3 flex flex-wrap items-end gap-2">
      <label><span class="label">Job</span><select class="input !w-72" name="job" [(ngModel)]="jobId" (change)="load()">@for (p of options()?.projects ?? []; track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }</select></label>
      <button class="btn-light" (click)="move(-7)">← Week</button><span class="pb-2 font-semibold">{{ days()[0] }} to {{ days()[6] }}</span><button class="btn-light" (click)="move(7)">Week →</button>
    </div>
    <div class="card overflow-x-auto !p-0"><table class="w-full min-w-[860px] text-left text-sm">
      <thead class="text-slate-500"><tr><th class="px-2 py-2">Worker</th>@for (d of days(); track d; let i = $index) { <th class="px-1 text-center">{{ names[i] }}<div class="text-xs">{{ d.slice(8) }}</div></th> }<th class="px-2 text-right">Hours</th><th class="px-2 text-right">Overtime</th><th class="px-2 text-right">Cost</th></tr></thead>
      <tbody>@for (w of options()?.workers ?? []; track w.id) {
        <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-2 py-1 font-medium">{{ w.name }}</td>
          @for (d of days(); track d; let i = $index) {
            <td class="px-0.5"><input type="number" min="0" max="24" step="0.5" class="input !w-16 !px-1 !py-1 text-center" [class.bg-emerald-50]="locked(w.id, d)" [disabled]="locked(w.id, d)" [attr.aria-label]="w.name + ' hours ' + d" [name]="'h' + w.id + '_' + i" [attr.name]="'h' + w.id + '_' + i" [(ngModel)]="hours[w.id + ':' + d]" />
              <input type="number" min="0" max="24" step="0.5" class="input mt-0.5 !w-16 !px-1 !py-0.5 text-center text-xs" placeholder="OT" [disabled]="locked(w.id, d)" [attr.aria-label]="w.name + ' overtime ' + d" [name]="'o' + w.id + '_' + i" [attr.name]="'o' + w.id + '_' + i" [(ngModel)]="overtime[w.id + ':' + d]" /></td>
          }
          <td class="px-2 text-right">{{ sum(w.id, hours) }}</td><td class="px-2 text-right">{{ sum(w.id, overtime) }}</td><td class="px-2 text-right tabular-nums">{{ cost(w.id) | number: '1.2-2' }}</td></tr>
      } @empty { <tr><td colspan="11" class="px-3 py-8 text-center text-slate-400">Add your site workers first.</td></tr> }</tbody>
    </table></div>
    <div class="mt-3 flex flex-wrap gap-2">
      @if (session.can('CON.SITE.CREATE')) { <button class="btn" [disabled]="!jobId" (click)="save()">Save the week</button> }
      @if (session.can('CON.SITE.EDIT')) { <button class="btn-light" [disabled]="!jobId" (click)="approve()">Approve and charge to the job</button> }
    </div>

    <div class="card mt-4"><h2 class="mb-1 font-bold">Wages to pay this week (all jobs)</h2>
      @if (wages().length) { <div class="overflow-x-auto"><table class="w-full min-w-[620px] text-sm"><thead class="text-slate-500"><tr><th class="py-1 text-left">Worker</th><th class="text-right">Hours</th><th class="text-right">Wages</th><th class="text-right">NSSA</th><th class="text-right">PAYE and AIDS levy</th><th class="text-right">To pay</th></tr></thead>
        <tbody>@for (w of wages(); track w.workerId) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="py-1">{{ w.name }} <span class="text-slate-500">{{ w.phone }}</span></td><td class="text-right">{{ w.hours }}@if (w.overtime > 0) { + {{ w.overtime }} OT }</td><td class="text-right tabular-nums">{{ w.amount | number: '1.2-2' }}</td>
          <td class="text-right tabular-nums">{{ deduction(w.workerId)?.nssa | number: '1.2-2' }}</td><td class="text-right tabular-nums">{{ deduction(w.workerId)?.tax | number: '1.2-2' }}</td><td class="text-right font-semibold tabular-nums">{{ deduction(w.workerId)?.net | number: '1.2-2' }}</td></tr> }</tbody></table></div> }
      @else { <p class="text-slate-400">Nothing approved and unpaid.</p> }
      @if (problem()) { <p class="error mt-2">{{ problem() }}</p> }
      @if (wages().length && session.can('CON.SITE.EDIT')) {
        <div class="mt-2 flex flex-wrap items-end gap-2"><strong class="mr-auto">Wages {{ total() | number: '1.2-2' }} · to pay {{ net() | number: '1.2-2' }}</strong><label><span class="label">Paid from</span><select class="input !w-56" name="from" [(ngModel)]="account">@for (a of options()?.accounts ?? []; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select></label><button class="btn" [disabled]="!account || !!problem()" (click)="pay()">Record wages paid</button></div>
      }
    </div>

    <div class="card mt-4"><div class="mb-2 flex flex-wrap items-end gap-2"><h2 class="mr-auto font-bold">PAYE and NSSA on site wages</h2>
        <label><span class="label">Month paid</span><input type="month" class="input" name="month" [(ngModel)]="month" (change)="returns()" /></label>
        <button class="btn-light" [disabled]="!statutory().length" (click)="exportReturns()">Download Excel</button></div>
      @if (statutory().length) { <div class="overflow-x-auto"><table class="w-full min-w-[700px] text-sm"><thead class="text-slate-500"><tr><th class="py-1 text-left">Worker</th><th class="text-right">Wages</th><th class="text-right">NSSA worker</th><th class="text-right">NSSA employer</th><th class="text-right">PAYE</th><th class="text-right">AIDS levy</th><th class="text-right">Net paid</th></tr></thead>
        <tbody>@for (s of statutory(); track s.name) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="py-1">{{ s.name }}</td><td class="text-right tabular-nums">{{ s.gross | number: '1.2-2' }}</td><td class="text-right tabular-nums">{{ s.nssaEmployee | number: '1.2-2' }}</td><td class="text-right tabular-nums">{{ s.nssaEmployer | number: '1.2-2' }}</td><td class="text-right tabular-nums">{{ s.paye | number: '1.2-2' }}</td><td class="text-right tabular-nums">{{ s.aidsLevy | number: '1.2-2' }}</td><td class="text-right tabular-nums">{{ s.net | number: '1.2-2' }}</td></tr> }</tbody></table></div> }
      @else { <p class="text-slate-400">No site wages paid in that month.</p> }
    </div>
  `,
})
export class Timesheets implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly options = signal<Options | null>(null);
  readonly days = signal<string[]>([]);
  readonly wages = signal<any[]>([]);
  readonly preview = signal<any[]>([]);
  readonly problem = signal<string | null>(null);
  readonly statutory = signal<any[]>([]);
  month = iso(new Date()).slice(0, 7);
  readonly names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  private readonly approved = signal<Set<string>>(new Set());
  private start = monday(new Date());
  jobId: number | null = null;
  account: number | null = null;
  hours: Record<string, number | null> = {};
  overtime: Record<string, number | null> = {};

  ngOnInit(): void {
    this.week();
    void this.run(async () => {
      this.options.set(await firstValueFrom(this.http.get<Options>('/api/construction/options')));
      this.jobId = this.options()!.projects.find(p => p.status === 'ACTIVE')?.id ?? this.options()!.projects[0]?.id ?? null;
      await this.load();
    });
  }

  private week(): void {
    this.days.set(Array.from({ length: 7 }, (_, i) => iso(new Date(this.start.getTime() + i * 86400000))));
  }

  move(by: number): void {
    this.start = new Date(this.start.getTime() + by * 86400000);
    this.week();
    void this.load();
  }

  async load(): Promise<void> {
    await this.run(async () => {
      this.hours = {};
      this.overtime = {};
      const done = new Set<string>();
      if (this.jobId) {
        const out = await firstValueFrom(this.http.get<any>(`/api/construction/${this.jobId}/timesheet`, { params: { from: this.days()[0] } }));
        for (const c of out.cells) {
          const key = `${c.workerId}:${c.workDate}`;
          this.hours[key] = c.hours;
          this.overtime[key] = c.overtime || null;
          if (c.status === 'APPROVED') done.add(key);
        }
      }
      this.approved.set(done);
      const params = { from: this.days()[0], to: this.days()[6] };
      const preview = await firstValueFrom(this.http.get<{ rows: any[]; problem: string | null }>('/api/construction/wages/preview', { params }));
      this.preview.set(preview.rows);
      this.problem.set(preview.problem);
      this.wages.set(await firstValueFrom(this.http.get<any[]>('/api/construction/wages', { params })));
      await this.returns();
    });
  }

  deduction(worker: number): any {
    return this.preview().find(p => p.workerId === worker);
  }

  net(): number {
    return this.preview().reduce((t, p) => t + (p.net ?? 0), 0);
  }

  async returns(): Promise<void> {
    await this.run(async () => this.statutory.set(await firstValueFrom(this.http.get<any[]>('/api/construction/wages/statutory', { params: { month: this.month } }))));
  }

  exportReturns(): void {
    downloadExcel(`site-wages-${this.month}`, [{ style: 'head', cells: ['Worker', 'ID number', 'NSSA number', 'Wages', 'NSSA worker', 'NSSA employer', 'PAYE', 'AIDS levy', 'Training levy', 'Net paid'] },
      ...this.statutory().map(s => ({ cells: [s.name, s.idNumber ?? '', s.nssaNumber ?? '', +s.gross, +s.nssaEmployee, +s.nssaEmployer, +s.paye, +s.aidsLevy, +s.trainingLevy, +s.net] }))], [24, 16, 14, 12, 12, 14, 10, 10, 12, 12]);
  }

  locked(worker: number, day: string): boolean {
    return this.approved().has(`${worker}:${day}`);
  }

  sum(worker: number, of: Record<string, number | null>): number {
    return this.days().reduce((t, d) => t + (+(of[`${worker}:${d}`] ?? 0)), 0);
  }

  cost(worker: number): number {
    const rate = this.options()?.workers.find(w => w.id === worker)?.hourRate ?? 0;
    return this.sum(worker, this.hours) * rate + this.sum(worker, this.overtime) * rate * 1.5;
  }

  total(): number {
    return this.wages().reduce((t, w) => t + w.amount, 0);
  }

  private cells() {
    const out: any[] = [];
    for (const w of this.options()?.workers ?? []) for (const d of this.days()) {
      const key = `${w.id}:${d}`;
      if (!this.approved().has(key) && (this.hours[key] != null || this.overtime[key] != null)) out.push({ workerId: w.id, workDate: d, hours: this.hours[key] ?? 0, overtime: this.overtime[key] ?? 0 });
    }
    return out;
  }

  save(): void {
    void this.run(async () => {
      await firstValueFrom(this.http.put(`/api/construction/${this.jobId}/timesheet`, { cells: this.cells() }));
      this.toast.success('Week saved');
      await this.load();
    });
  }

  approve(): void {
    void this.run(async () => {
      await firstValueFrom(this.http.put(`/api/construction/${this.jobId}/timesheet`, { cells: this.cells() }));
      const out = await firstValueFrom(this.http.post<{ cost: number }>(`/api/construction/${this.jobId}/timesheet/approve`, { from: this.days()[0], to: this.days()[6] }));
      this.toast.success(`Approved: ${out.cost.toFixed(2)} charged to the job`);
      await this.load();
    });
  }

  pay(): void {
    void this.run(async () => {
      const out = await firstValueFrom(this.http.post<{ amount: number }>('/api/construction/wages/pay', { from: this.days()[0], to: this.days()[6], accountId: this.account }));
      this.toast.success(`Recorded ${out.amount.toFixed(2)} of wages paid`);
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
