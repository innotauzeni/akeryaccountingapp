import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';

const now = () => new Date().toLocaleString('sv-SE').slice(0, 16).replace(' ', 'T');

/** A loan officer's day: what is due to be collected, calls to make, and a record of what was done with each client. Managers see how each officer is doing. */
@Component({
  imports: [DecimalPipe, FormHead, FormsModule, RouterLink],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="cash" title="My work and activities" subtitle="Instalments to collect, follow-ups, and what you did with each client" />

      @if (can('LON.PORTFOLIO.VIEW')) {
        <section class="section overflow-x-auto">
          <div class="mb-2 flex flex-wrap items-end gap-3"><h2 class="mr-auto font-semibold">How each loan officer is doing</h2>
            <label><span class="label">From</span><input type="date" class="input" name="from" [(ngModel)]="from" (ngModelChange)="loadSummary()" /></label>
            <label><span class="label">To</span><input type="date" class="input" name="to" [(ngModel)]="to" (ngModelChange)="loadSummary()" /></label></div>
          <table class="w-full text-left text-sm"><thead class="grid-head"><tr><th class="p-2">Officer</th><th class="p-2 text-right">Loans running</th><th class="p-2 text-right">Money out</th><th class="p-2 text-right">In arrears</th><th class="p-2 text-right">Arrears not called on in 7 days</th>
            <th class="p-2 text-right">In the pipeline</th><th class="p-2 text-right">Activities</th><th class="p-2">Last activity</th><th class="p-2 text-right">Tasks open</th><th class="p-2 text-right">Tasks late</th></tr></thead>
            <tbody>@for (s of summary(); track s.officerId) { <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2"><button type="button" class="underline" (click)="viewOf(s.officerId)">{{ s.officer }}</button></td>
              <td class="p-2 text-right">{{ s.running }}</td><td class="p-2 text-right tabular-nums">{{ s.outstanding | number: '1.2-2' }}</td><td class="p-2 text-right">{{ s.inArrears }}</td><td class="p-2 text-right" [class.text-red-600]="s.untouched > 0" [class.font-bold]="s.untouched > 0">{{ s.untouched }}</td>
              <td class="p-2 text-right">{{ s.inPipeline }}</td><td class="p-2 text-right">{{ s.activities }}</td><td class="p-2">{{ s.lastActivity ?? 'never' }}</td><td class="p-2 text-right">{{ s.openTasks }}</td><td class="p-2 text-right" [class.text-red-600]="s.overdueTasks > 0">{{ s.overdueTasks }}</td></tr>
              } @empty { <tr><td colspan="10" class="p-4 text-center text-slate-400">No officers yet.</td></tr> }</tbody></table>
        </section>
      }

      <section class="section">
        <h2 class="mb-2 font-semibold">{{ officerId === null ? 'My tasks' : 'Tasks of ' + officerName() }} <span class="ml-2 text-sm font-normal text-slate-500">{{ t()?.dueToday ?? 0 }} due today · {{ t()?.overdue ?? 0 }} late</span></h2>
        <div class="space-y-1">
          @for (k of t()?.tasks ?? []; track k.id) {
            <div class="flex flex-wrap items-center gap-2 rounded border border-slate-100 p-2 text-sm dark:border-slate-800">
              <span class="w-24 tabular-nums" [class.text-red-600]="k.daysLate > 0">{{ k.dueOn }}@if (k.daysLate > 0) { <span class="block text-xs">{{ k.daysLate }} days late</span> }</span>
              <span class="min-w-0 flex-1">{{ k.title }}@if (k.loan) { <a class="ml-1 underline" [routerLink]="['/lending/applications', k.applicationId]">{{ k.loan }}</a> }</span>
              @if (can('LON.ACTIVITY.EDIT')) { <input class="input !w-56" [name]="'dn' + k.id" [(ngModel)]="notes[k.id]" placeholder="What happened" maxlength="500" /><button class="btn-light" (click)="done(k)">Done</button> }
            </div>
          } @empty { <p class="text-sm text-slate-400">Nothing to do.</p> }
        </div>
        @if (can('LON.ACTIVITY.CREATE')) {
          <form class="mt-3 flex flex-wrap items-end gap-2" (ngSubmit)="addTask()">
            <label class="min-w-64 flex-1"><span class="label">Add a task</span><input class="input" name="tt" [(ngModel)]="task.title" maxlength="250" placeholder="Visit the client's shop" required /></label>
            <label><span class="label">Due</span><input type="date" class="input" name="td" [(ngModel)]="task.dueOn" required /></label>
            <label><span class="label">Loan (optional)</span><select class="input !w-60" name="tl" [(ngModel)]="task.applicationId"><option [ngValue]="null">None</option>@for (l of loans(); track l.id) { <option [ngValue]="l.id">{{ l.number }} {{ l.client }}</option> }</select></label>
            <button class="btn" [disabled]="busy()">Add</button>
          </form>
        }
      </section>

      @if (can('LON.ACTIVITY.CREATE')) {
        <section class="section">
          <h2 class="mb-2 font-semibold">Record what you did</h2>
          <form class="grid gap-3 sm:grid-cols-4" (ngSubmit)="addActivity()">
            <label class="sm:col-span-2"><span class="label">Client's loan</span><select class="input" name="al" [(ngModel)]="act.applicationId" required><option [ngValue]="null">Choose</option>@for (l of loans(); track l.id) { <option [ngValue]="l.id">{{ l.number }} {{ l.client }} ({{ l.status }})</option> }</select></label>
            <label><span class="label">What you did</span><select class="input" name="ak" [(ngModel)]="act.kind">@for (k of kinds(); track k.id) { <option [value]="k.name">{{ k.name }}</option> }</select></label>
            <label><span class="label">When</span><input type="datetime-local" class="input" name="aw" [(ngModel)]="act.occurredAt" /></label>
            <label class="sm:col-span-4"><span class="label">What happened</span><input class="input" name="ao" [(ngModel)]="act.outcome" maxlength="1000" placeholder="Called; client will pay on the 25th when salary comes" /></label>
            <label><span class="label">Client promised to pay on</span><input type="date" class="input" name="ap" [(ngModel)]="act.promiseDate" /></label>
            <label><span class="label">Promised amount</span><input type="number" step="any" min="0" class="input" name="aa" [(ngModel)]="act.promiseAmount" /></label>
            <label><span class="label">Follow up on (makes a task)</span><input type="date" class="input" name="af" [(ngModel)]="act.followUpOn" /></label>
            <div class="self-end"><button class="btn" [disabled]="busy() || !act.applicationId">Record it</button></div>
          </form>
        </section>
      }

      <section class="section overflow-x-auto">
        <h2 class="mb-2 font-semibold">Recent activities</h2>
        <table class="w-full text-left text-sm"><thead class="grid-head"><tr><th class="p-2">When</th><th class="p-2">Officer</th><th class="p-2">Client</th><th class="p-2">Loan</th><th class="p-2">What</th><th class="p-2">What happened</th><th class="p-2">Promise</th></tr></thead>
          <tbody>@for (a of acts(); track a.id) { <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ a.occurredAt }}</td><td class="p-2">{{ a.officer }}</td><td class="p-2">{{ a.client }}</td><td class="p-2">@if (a.applicationId) { <a class="underline" [routerLink]="['/lending/applications', a.applicationId]">{{ a.loan }}</a> }</td>
            <td class="p-2">{{ a.kind }}</td><td class="p-2">{{ a.outcome }}</td><td class="p-2">@if (a.promiseDate) { {{ a.promiseAmount === null ? '' : (a.promiseAmount | number: '1.2-2') }} by {{ a.promiseDate }} }</td></tr>
            } @empty { <tr><td colspan="7" class="p-4 text-center text-slate-400">No activity recorded yet.</td></tr> }</tbody></table>
      </section>
    </div>
  `,
})
export class MyWork implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);
  readonly t = signal<any>(null);
  readonly acts = signal<any[]>([]);
  readonly summary = signal<any[]>([]);
  readonly loans = signal<any[]>([]);
  readonly kinds = signal<{ id: number; name: string }[]>([]);
  readonly busy = signal(false);
  officerId: number | null = null;
  from = new Date(Date.now() - 30 * 86400000).toLocaleDateString('en-CA');
  to = new Date().toLocaleDateString('en-CA');
  notes: Record<number, string> = {};
  task: any = { title: '', dueOn: new Date().toLocaleDateString('en-CA'), applicationId: null };
  act: any = { applicationId: null, kind: '', occurredAt: now(), outcome: '', promiseDate: '', promiseAmount: null, followUpOn: '' };

  async ngOnInit(): Promise<void> {
    try {
      this.kinds.set(await firstValueFrom(this.http.get<any[]>('/api/lending/lists/activity/options')));
      this.act.kind = this.kinds()[0]?.name ?? '';
      this.loans.set((await firstValueFrom(this.http.get<any>('/api/lending/applications?size=200'))).items.filter((l: any) => ['DISBURSED', 'APPROVED', 'PENDING', 'SUBMITTED'].includes(l.status)));
      await this.loadAll();
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  can(p: string): boolean {
    return this.session.can(p);
  }

  officerName(): string {
    return this.summary().find(s => s.officerId === this.officerId)?.officer ?? 'the officer';
  }

  async loadAll(): Promise<void> {
    await Promise.all([this.loadTasks(), this.loadActs(), this.loadSummary()]);
  }

  async loadTasks(): Promise<void> {
    this.t.set(await firstValueFrom(this.http.get<any>('/api/lending/tasks' + (this.officerId === null ? '' : `?officerId=${this.officerId}`))));
  }

  async loadActs(): Promise<void> {
    this.acts.set((await firstValueFrom(this.http.get<any>('/api/lending/activities?size=100' + (this.officerId === null ? '' : `&officerId=${this.officerId}`)))).items);
  }

  async loadSummary(): Promise<void> {
    this.summary.set(await firstValueFrom(this.http.get<any[]>(`/api/lending/activities/summary?from=${this.from}&to=${this.to}`)));
  }

  viewOf(id: number): void {
    this.officerId = id;
    void this.loadTasks();
    void this.loadActs();
  }

  async done(k: any): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.http.post(`/api/lending/tasks/${k.id}/done`, { note: this.notes[k.id] ?? null }));
      await this.loadAll();
    });
  }

  async addTask(): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.http.post('/api/lending/tasks', { ...this.task }));
      this.task = { ...this.task, title: '', applicationId: null };
      await this.loadAll();
      this.toast.success('Task added');
    });
  }

  async addActivity(): Promise<void> {
    await this.run(async () => {
      const a = this.act;
      await firstValueFrom(this.http.post('/api/lending/activities', { ...a, occurredAt: a.occurredAt || null, promiseDate: a.promiseDate || null, followUpOn: a.followUpOn || null, promiseAmount: a.promiseAmount || null }));
      this.act = { ...a, applicationId: null, outcome: '', promiseDate: '', promiseAmount: null, followUpOn: '', occurredAt: now() };
      await this.loadAll();
      this.toast.success('Recorded');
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
