import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { downloadExcel } from '../../shared/export';
import { Toast } from '../../shared/toast';

const iso = (d: Date) => d.toLocaleDateString('en-CA');
const monday = (d: Date) => new Date(d.getTime() - ((d.getDay() + 6) % 7) * 86400000);

/** Casual labour: who worked on which crop, by the day or by the piece, the week's wages put on the crops, and paid. */
@Component({
  imports: [FormsModule, DecimalPipe, RouterLink],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Farm labour</h1><p class="text-slate-500">Casual workers by the day or by the piece, and their wages</p></div>
      <a class="btn-light" routerLink="/m/agr-workers">Workers</a><a class="btn-light" routerLink="/farm">Crops</a></div>
    <div class="mb-3 flex flex-wrap items-end gap-2">
      <button class="btn-light" (click)="move(-7)">← Week</button><span class="pb-2 font-semibold">{{ from }} to {{ to }}</span><button class="btn-light" (click)="move(7)">Week →</button></div>
    @if (session.can('AGR.LABOUR.CREATE')) {
      <form class="card mb-3 flex flex-wrap items-end gap-2" (ngSubmit)="add()">
        <label><span class="label">Date</span><input type="date" class="input" name="ldate" [(ngModel)]="entry.workDate" required /></label>
        <label><span class="label">Worker</span><select class="input !w-48" name="lworker" [(ngModel)]="entry.workerId" (ngModelChange)="workerChosen()">@for (w of options()?.workers ?? []; track w.id) { <option [ngValue]="w.id">{{ w.name }}</option> }</select></label>
        <label><span class="label">Crop</span><select class="input !w-44" name="lcrop" [(ngModel)]="entry.cropId">@for (c of options()?.crops ?? []; track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
        <label><span class="label">Work</span><select class="input !w-44" name="lkind" [(ngModel)]="entry.kindCode"><option [ngValue]="null">Not stated</option>@for (a of options()?.activities ?? []; track a.id) { <option [value]="a.id">{{ a.name }}</option> }</select></label>
        <label><span class="label">Paid</span><select class="input !w-32" name="lby" [(ngModel)]="by"><option value="days">By the day</option><option value="pieces">By the piece</option></select></label>
        @if (by === 'days') { <label><span class="label">Days</span><input type="number" step="0.5" min="0" max="1" class="input !w-24" name="ldays" [(ngModel)]="entry.days" /></label> }
        @else { <label><span class="label">{{ unit() || 'Pieces' }}</span><input type="number" step="any" min="0" class="input !w-28" name="lpieces" [(ngModel)]="entry.pieces" /></label> }
        <label><span class="label">Rate</span><input type="number" step="any" min="0" class="input !w-28" name="lrate" [(ngModel)]="entry.rate" /></label>
        <button class="btn">Add</button></form>
    }
    <div class="card overflow-x-auto !p-0"><table class="w-full text-left text-sm"><thead class="text-slate-500"><tr><th class="px-3 py-2">Date</th><th class="px-3">Worker</th><th class="px-3">Crop</th><th class="px-3">Work</th><th class="px-3 text-right">Days or pieces</th><th class="px-3 text-right">Rate</th><th class="px-3 text-right">Amount</th><th class="px-3">Status</th><th></th></tr></thead>
      <tbody>@for (e of data()?.entries ?? []; track e.id) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-3 py-2">{{ e.workDate }}</td><td class="px-3">{{ e.worker }}</td><td class="px-3">{{ e.crop }}</td><td class="px-3">{{ e.kind }}</td>
        <td class="px-3 text-right">{{ e.days > 0 ? e.days + ' d' : (e.pieces | number: '1.0-2') + ' ' + (e.pieceUnit ?? '') }}</td><td class="px-3 text-right tabular-nums">{{ e.rate | number: '1.2-2' }}</td><td class="px-3 text-right tabular-nums">{{ e.amount | number: '1.2-2' }}</td>
        <td class="px-3"><span class="badge" [class.badge-green]="e.status !== 'DRAFT'">{{ e.status === 'DRAFT' ? 'to approve' : 'approved' }}</span></td>
        <td class="px-3">@if (e.status === 'DRAFT' && session.can('AGR.LABOUR.EDIT')) { <button class="btn-icon !text-red-600" aria-label="Remove line" (click)="remove(e.id)">×</button> }</td></tr> }
        @empty { <tr><td colspan="9" class="px-3 py-8 text-center text-slate-400">Nothing recorded this week</td></tr> }</tbody></table></div>
    <div class="mt-3 flex flex-wrap items-end gap-2">
      @if (session.can('AGR.LABOUR.EDIT')) { <button class="btn" [disabled]="!hasDraft()" (click)="approve()">Approve and charge to the crops</button> }
    </div>
    <div class="card mt-4"><h2 class="mb-1 font-bold">Wages to pay</h2>
      @if ((data()?.owed ?? []).length) { <div class="overflow-x-auto"><table class="w-full min-w-[560px] text-sm"><thead class="text-slate-500"><tr><th class="py-1 text-left">Worker</th><th class="text-right">Wages</th><th class="text-right">NSSA</th><th class="text-right">PAYE and AIDS levy</th><th class="text-right">To pay</th></tr></thead>
        <tbody>@for (o of data().owed; track o.workerId) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="py-1">{{ o.name }} <span class="text-slate-500">{{ o.phone }}</span></td><td class="text-right tabular-nums">{{ o.amount | number: '1.2-2' }}</td>
          <td class="text-right tabular-nums">{{ deduction(o.workerId)?.nssa | number: '1.2-2' }}</td><td class="text-right tabular-nums">{{ deduction(o.workerId)?.tax | number: '1.2-2' }}</td><td class="text-right font-semibold tabular-nums">{{ deduction(o.workerId)?.net | number: '1.2-2' }}</td></tr> }</tbody></table></div> }
      @else { <p class="text-slate-400">Nothing approved and unpaid.</p> }
      @if (problem()) { <p class="error mt-2">{{ problem() }}</p> }
      @if ((data()?.owed ?? []).length && session.can('AGR.LABOUR.EDIT')) {
        <div class="mt-2 flex flex-wrap items-end gap-2"><strong class="mr-auto">Wages {{ owedTotal() | number: '1.2-2' }} · to pay {{ net() | number: '1.2-2' }}</strong><label><span class="label">Paid from</span><select class="input !w-56" name="lpay" [(ngModel)]="account">@for (a of options()?.accounts ?? []; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select></label><button class="btn" [disabled]="!account || !!problem()" (click)="pay()">Record wages paid</button></div>
      }
      <p class="mt-2 text-xs text-slate-500">For workers marked as employees, NSSA and PAYE come from your payroll tax table (Payroll > Tax Tables) and are worked on everything paid to the worker that month. Tax credits and benefits are not applied. Untick the box on a worker who is not an employee.</p>
    </div>
    <div class="card mt-4"><div class="mb-2 flex flex-wrap items-end gap-2"><h2 class="mr-auto font-bold">PAYE and NSSA on farm wages</h2>
        <label><span class="label">Month paid</span><input type="month" class="input" name="month" [(ngModel)]="month" (change)="returns()" /></label>
        <button class="btn-light" [disabled]="!statutory().length" (click)="exportReturns()">Download Excel</button></div>
      @if (statutory().length) { <div class="overflow-x-auto"><table class="w-full min-w-[700px] text-sm"><thead class="text-slate-500"><tr><th class="py-1 text-left">Worker</th><th class="text-right">Wages</th><th class="text-right">NSSA worker</th><th class="text-right">NSSA employer</th><th class="text-right">PAYE</th><th class="text-right">AIDS levy</th><th class="text-right">Net paid</th></tr></thead>
        <tbody>@for (s of statutory(); track s.name) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="py-1">{{ s.name }}</td><td class="text-right tabular-nums">{{ s.gross | number: '1.2-2' }}</td><td class="text-right tabular-nums">{{ s.nssaEmployee | number: '1.2-2' }}</td><td class="text-right tabular-nums">{{ s.nssaEmployer | number: '1.2-2' }}</td><td class="text-right tabular-nums">{{ s.paye | number: '1.2-2' }}</td><td class="text-right tabular-nums">{{ s.aidsLevy | number: '1.2-2' }}</td><td class="text-right tabular-nums">{{ s.net | number: '1.2-2' }}</td></tr> }</tbody></table></div> }
      @else { <p class="text-slate-400">No farm wages paid in that month.</p> }
    </div>
  `,
})
export class Labour implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly options = signal<any>(null);
  readonly data = signal<any>(null);
  readonly preview = signal<any[]>([]);
  readonly problem = signal<string | null>(null);
  readonly statutory = signal<any[]>([]);
  month = iso(new Date()).slice(0, 7);
  private start = monday(new Date());
  from = '';
  to = '';
  by = 'days';
  account: number | null = null;
  entry: any = { workDate: iso(new Date()), workerId: null, cropId: null, kindCode: null, days: 1, pieces: null, rate: null };

  ngOnInit(): void {
    this.week();
    void this.run(async () => {
      this.options.set(await firstValueFrom(this.http.get<any>('/api/farm/labour/options')));
      this.entry.workerId = this.options().workers[0]?.id ?? null;
      this.entry.cropId = this.options().crops[0]?.id ?? null;
      this.workerChosen();
      await this.load();
    });
  }

  private week(): void {
    this.from = iso(this.start);
    this.to = iso(new Date(this.start.getTime() + 6 * 86400000));
  }

  move(by: number): void {
    this.start = new Date(this.start.getTime() + by * 86400000);
    this.week();
    void this.load();
  }

  unit(): string {
    return this.options()?.workers.find((w: any) => w.id === this.entry.workerId)?.pieceUnit ?? '';
  }

  workerChosen(): void {
    const w = this.options()?.workers.find((x: any) => x.id === this.entry.workerId);
    if (w) this.entry.rate = this.by === 'pieces' ? w.pieceRate : w.dayRate;
  }

  hasDraft(): boolean {
    return (this.data()?.entries ?? []).some((e: any) => e.status === 'DRAFT');
  }

  owedTotal(): number {
    return (this.data()?.owed ?? []).reduce((t: number, o: any) => t + o.amount, 0);
  }

  async load(): Promise<void> {
    await this.run(async () => {
      const params = { from: this.from, to: this.to };
      this.data.set(await firstValueFrom(this.http.get<any>('/api/farm/labour', { params })));
      const p = await firstValueFrom(this.http.get<{ rows: any[]; problem: string | null }>('/api/farm/labour/preview', { params }));
      this.preview.set(p.rows);
      this.problem.set(p.problem);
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
    await this.run(async () => this.statutory.set(await firstValueFrom(this.http.get<any[]>('/api/farm/labour/statutory', { params: { month: this.month } }))));
  }

  exportReturns(): void {
    downloadExcel(`farm-wages-${this.month}`, [{ style: 'head', cells: ['Worker', 'ID number', 'NSSA number', 'Wages', 'NSSA worker', 'NSSA employer', 'PAYE', 'AIDS levy', 'Training levy', 'Net paid'] },
      ...this.statutory().map(s => ({ cells: [s.name, s.idNumber ?? '', s.nssaNumber ?? '', +s.gross, +s.nssaEmployee, +s.nssaEmployer, +s.paye, +s.aidsLevy, +s.trainingLevy, +s.net] }))], [24, 16, 14, 12, 12, 14, 10, 10, 12, 12]);
  }

  add(): void {
    const body = { ...this.entry, days: this.by === 'days' ? this.entry.days : 0, pieces: this.by === 'pieces' ? this.entry.pieces : 0 };
    void this.run(async () => {
      await firstValueFrom(this.http.post('/api/farm/labour', body));
      this.toast.success('Added');
      await this.load();
    });
  }

  remove(id: number): void {
    void this.run(async () => {
      await firstValueFrom(this.http.delete(`/api/farm/labour/${id}`));
      await this.load();
    });
  }

  approve(): void {
    void this.run(async () => {
      const out = await firstValueFrom(this.http.post<{ amount: number }>('/api/farm/labour/approve', { from: this.from, to: this.to }));
      this.toast.success(`Approved: ${out.amount.toFixed(2)} charged to the crops`);
      await this.load();
    });
  }

  pay(): void {
    void this.run(async () => {
      const out = await firstValueFrom(this.http.post<{ amount: number }>('/api/farm/labour/pay', { from: this.from, to: this.to, accountId: this.account }));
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
