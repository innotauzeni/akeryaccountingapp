import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';

export interface Options {
  types: { id: string; name: string }[]; trades: { id: string; name: string }[]; clients: { id: number; name: string }[]; suppliers: { id: number; name: string }[];
  products: { id: number; name: string }[]; workers: { id: number; name: string; hourRate: number }[]; accounts: { id: number; name: string }[]; taxes: { id: number; name: string }[];
  projects: { id: number; name: string; status: string }[];
}
export const STATUS: Record<string, string> = { PLANNED: 'Tender', ACTIVE: 'On site', ON_HOLD: 'On hold', DONE: 'Completed', CANCELLED: 'Lost or cancelled' };

/** Every job at a glance: progress, money spent against budget, and which need attention. */
@Component({
  imports: [FormsModule, DecimalPipe, RouterLink],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Construction projects</h1><p class="text-slate-500">Tenders and jobs: progress, cost and money</p></div>
      @if (session.can('CON.SITE.VIEW')) { <a class="btn-light" routerLink="/construction/timesheets">Timesheets</a> }
      @if (session.can('CON.PROJECT.CREATE')) { <button class="btn" (click)="startNew()">+ New project or tender</button> }</div>
    <div class="mb-3 grid gap-3 sm:grid-cols-4">
      <div class="card"><div class="text-slate-500">On site</div><div class="text-2xl font-bold">{{ count('ACTIVE') }}</div></div>
      <div class="card"><div class="text-slate-500">Tenders out</div><div class="text-2xl font-bold">{{ count('PLANNED') }}</div></div>
      <div class="card"><div class="text-slate-500">Contract value on site</div><div class="text-2xl font-bold">{{ total('revisedContract') | number: '1.0-0' }}</div></div>
      <div class="card !border-red-300"><div class="text-slate-500">Need attention</div><div class="text-2xl font-bold">{{ attention() }}</div></div>
    </div>
    <div class="mb-3 flex flex-wrap gap-2">
      <select class="input !w-48" name="status" [(ngModel)]="status" aria-label="Status"><option value="">All statuses</option>@for (s of statusKeys; track s) { <option [value]="s">{{ labels[s] }}</option> }</select>
      <select class="input !w-56" name="type" [(ngModel)]="type" aria-label="Type of project"><option value="">All types</option>@for (t of options()?.types ?? []; track t.id) { <option [value]="t.id">{{ t.name }}</option> }</select>
    </div>
    <div class="grid gap-3 lg:grid-cols-2">
      @for (j of shown(); track j.id) {
        <a class="card block transition hover:shadow-md" [routerLink]="['/construction', j.id]" [class.!border-red-300]="j.health === 'OVER' || j.late">
          <div class="flex flex-wrap items-start gap-2"><div class="mr-auto"><div class="text-lg font-bold">{{ j.code }} · {{ j.name }}</div><div class="text-sm text-slate-500">{{ j.client }} · {{ j.type }}@if (j.site) { · {{ j.site }} }</div></div>
            <span class="badge" [class.badge-green]="j.status === 'ACTIVE'">{{ labels[j.status] }}</span>
            @if (j.late) { <span class="badge badge-red">Past end date</span> } @if (j.health === 'OVER') { <span class="badge badge-red">Over budget</span> } @if (j.health === 'WATCH') { <span class="badge badge-amber">Spending ahead of work</span> }</div>
          <div class="mt-2 flex items-center gap-2"><div class="h-2.5 flex-1 rounded-full bg-slate-100 dark:bg-slate-800"><div class="h-2.5 rounded-full bg-emerald-500" [style.width.%]="j.progress"></div></div><span class="text-sm font-semibold">{{ j.progress }}%</span></div>
          <div class="mt-2 grid grid-cols-3 gap-2 text-sm"><div><div class="text-slate-500">Contract</div><div class="font-semibold tabular-nums">{{ j.revisedContract | number: '1.0-0' }}</div></div>
            <div><div class="text-slate-500">Spent of budget</div><div class="font-semibold tabular-nums">{{ j.spent | number: '1.0-0' }} / {{ j.budget | number: '1.0-0' }}</div></div>
            <div><div class="text-slate-500">Certified</div><div class="font-semibold tabular-nums">{{ j.certified | number: '1.0-0' }}</div></div></div>
        </a>
      } @empty { <p class="card col-span-full py-10 text-center text-slate-500">No projects yet. Add a tender or a job.</p> }
    </div>

    @if (adding()) {
      <div class="modal-backdrop"><form class="modal max-w-2xl" role="dialog" aria-modal="true" aria-label="New project" (ngSubmit)="save()">
        <div class="modal-head"><h2 class="mr-auto text-xl font-bold">New project or tender</h2><button type="button" class="modal-close" aria-label="Close" (click)="adding.set(false)">×</button></div>
        <div class="grid gap-3 overflow-y-auto px-6 py-5 sm:grid-cols-2">
          <label><span class="label">Job code</span><input class="input" name="code" [(ngModel)]="form.code" required maxlength="20" placeholder="J-014" /></label>
          <label><span class="label">Name</span><input class="input" name="jobname" [(ngModel)]="form.name" required maxlength="150" /></label>
          <label><span class="label">Client</span><select class="input" name="client" [(ngModel)]="form.clientId">@for (c of options()?.clients ?? []; track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
          <label><span class="label">Type (add more under Construction Lists)</span><select class="input" name="jobtype" [(ngModel)]="form.typeCode">@for (t of options()?.types ?? []; track t.id) { <option [value]="t.id">{{ t.name }}</option> }</select></label>
          <label><span class="label">Site</span><input class="input" name="site" [(ngModel)]="form.site" maxlength="200" /></label>
          <label><span class="label">Site manager</span><input class="input" name="manager" [(ngModel)]="form.manager" maxlength="150" /></label>
          <label><span class="label">Stage</span><select class="input" name="stage" [(ngModel)]="form.status"><option value="PLANNED">Tender</option><option value="ACTIVE">On site</option></select></label>
          <label><span class="label">Contract sum (empty = from the bill of quantities)</span><input type="number" step="any" min="0" class="input" name="value" [(ngModel)]="form.contractValue" /></label>
          <label><span class="label">Start</span><input type="date" class="input" name="start" [(ngModel)]="form.startDate" /></label>
          <label><span class="label">Planned finish</span><input type="date" class="input" name="end" [(ngModel)]="form.endDate" /></label>
          <label><span class="label">Retention %</span><input type="number" step="any" min="0" max="50" class="input" name="retention" [(ngModel)]="form.retentionPct" /></label>
        </div>
        <div class="flex justify-end gap-2 px-6 pb-5"><button type="button" class="btn-light" (click)="adding.set(false)">Cancel</button><button class="btn">Create</button></div>
      </form></div>
    }
  `,
})
export class Portfolio implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly router = inject(Router);
  readonly session = inject(Session);
  readonly jobs = signal<any[]>([]);
  readonly options = signal<Options | null>(null);
  readonly adding = signal(false);
  readonly labels = STATUS;
  readonly statusKeys = Object.keys(STATUS);
  status = '';
  type = '';
  form: any = {};

  ngOnInit(): void {
    void this.run(async () => {
      this.options.set(await firstValueFrom(this.http.get<Options>('/api/construction/options')));
      this.jobs.set(await firstValueFrom(this.http.get<any[]>('/api/construction')));
    });
  }

  shown(): any[] {
    return this.jobs().filter(j => (!this.status || j.status === this.status) && (!this.type || j.typeCode === this.type));
  }

  count(status: string): number {
    return this.jobs().filter(j => j.status === status).length;
  }

  total(key: string): number {
    return this.jobs().filter(j => j.status === 'ACTIVE').reduce((t, j) => t + j[key], 0);
  }

  attention(): number {
    return this.jobs().filter(j => j.status === 'ACTIVE' && (j.late || j.health !== 'OK')).length;
  }

  startNew(): void {
    this.form = { code: '', name: '', clientId: null, typeCode: this.options()?.types[0]?.id, site: '', manager: '', status: 'PLANNED', contractValue: null, startDate: null, endDate: null, retentionPct: 5 };
    this.adding.set(true);
  }

  save(): void {
    void this.run(async () => {
      const made = await firstValueFrom(this.http.post<{ id: number }>('/api/construction', this.form));
      await this.router.navigate(['/construction', made.id]);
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
