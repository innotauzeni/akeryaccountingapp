import { Letterhead } from '../../shared/print-letterhead';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { HasPermission } from '../../core/access';
import { message, Session } from '../../core/session';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';

interface Row { id: number; journalNumber: string | null; journalDate: string; description: string; reference: string; currencyCode: string; total: number; baseTotal: number; status: string }
interface Line { accountId: number | null; description: string; debit: number | null; credit: number | null; costCentreId: number | null }
interface Detail { journal: Row; exchangeRate: number; needsApproval: boolean; createdBy: string; postedBy: string | null; lines: Line[]; history: { level: number; user: string; action: string; comment: string; at: string }[] }
interface Options { baseCurrency: string; currencies: { id: string; name: string }[]; accounts: { id: number; name: string }[]; costCentres: { id: number; name: string }[] }
interface Form { id?: number; journalDate: string; currencyCode: string; exchangeRate: number | null; description: string; reference: string; lines: Line[] }

export const BADGES: Record<string, string> = {
  POSTED: 'badge-green', APPROVED: 'badge-green', SUBMITTED: 'badge-amber', REJECTED: 'badge-red', REVERSED: 'badge-red', DRAFT: '',
};

export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

@Component({
  imports: [Letterhead, FormsModule, DecimalPipe, DatePipe, HasPermission, Icon],
  template: `
    <app-letterhead />
    @if (!form()) {
      <div class="mb-4 flex flex-wrap items-end gap-2">
        <div class="mr-auto">
          <h1 class="text-2xl font-bold">Journals</h1>
          <p class="text-slate-500">General journal entries of the selected {{ session.me()?.branchId ? 'branch' : 'company' }}</p>
        </div>
        @if (session.me()?.branchId) {
          <button *hasPermission="'FIN.JOURNAL.CREATE'" class="btn" [disabled]="!options()" (click)="create()"><app-icon name="plus" /> New journal</button>
        } @else {
          <span class="badge badge-amber">Select a branch to add journals</span>
        }
      </div>
      <div class="card !p-0">
        <div class="flex flex-wrap items-end gap-2 border-b border-slate-200 p-3 dark:border-slate-800">
          <input class="input min-w-60 flex-1" placeholder="Search number, description, reference" aria-label="Search journals" [ngModel]="query" (ngModelChange)="search($event)" />
          <select class="input !w-auto" aria-label="Status" [(ngModel)]="status" (ngModelChange)="load(0)">
            <option value="">Status: all</option>
            @for (s of statuses; track s) { <option [value]="s">{{ s }}</option> }
          </select>
          <label><span class="label">From</span><input type="date" class="input !w-auto" [(ngModel)]="from" (ngModelChange)="load(0)" /></label>
          <label><span class="label">To</span><input type="date" class="input !w-auto" [(ngModel)]="to" (ngModelChange)="load(0)" /></label>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left">
            <thead class="grid-head text-xs uppercase">
              <tr><th class="px-4 py-3">Number</th><th class="px-4 py-3">Date</th><th class="px-4 py-3">Description</th><th class="px-4 py-3">Currency</th><th class="px-4 py-3 text-right">Amount</th><th class="px-4 py-3">Status</th></tr>
            </thead>
            <tbody>
              @for (j of rows(); track j.id) {
                <tr class="cursor-pointer border-t border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40" (click)="open(j.id)">
                  <td class="px-4 py-2.5 font-medium whitespace-nowrap"><button class="cursor-pointer">{{ j.journalNumber ?? 'Draft ' + j.id }}</button></td>
                  <td class="px-4 py-2.5 whitespace-nowrap">{{ j.journalDate | date: 'dd MMM yyyy' }}</td>
                  <td class="max-w-md truncate px-4 py-2.5">{{ j.description }}</td>
                  <td class="px-4 py-2.5">{{ j.currencyCode }}</td>
                  <td class="px-4 py-2.5 text-right tabular-nums">{{ j.total | number: '1.2-2' }}</td>
                  <td class="px-4 py-2.5"><span class="badge" [class]="badges[j.status]">{{ j.status }}</span></td>
                </tr>
              } @empty {
                <tr><td colspan="6" class="px-4 py-12 text-center text-slate-400">No journals found</td></tr>
              }
            </tbody>
          </table>
        </div>
        <div class="flex items-center gap-3 border-t border-slate-200 p-3 text-slate-500 dark:border-slate-800">
          <span class="mr-auto">{{ total() }} journals</span>
          <button class="btn-light" [disabled]="page() === 0" (click)="load(page() - 1)">Previous</button>
          <button class="btn-light" [disabled]="(page() + 1) * session.pageSize >= total()" (click)="load(page() + 1)">Next</button>
        </div>
      </div>
    } @else {
      <div class="mb-4 flex flex-wrap items-center gap-2">
        <button class="btn-light print:hidden" (click)="close()">← Back</button>
        <h1 class="text-2xl font-bold">{{ detail() ? (detail()!.journal.journalNumber ?? 'Draft ' + detail()!.journal.id) : 'New journal' }}</h1>
        @if (detail(); as d) { <span class="badge" [class]="badges[d.journal.status]">{{ d.journal.status }}</span> }
        @if (detail(); as d) {
          <div class="ml-auto flex flex-wrap gap-2 print:hidden">
            <button *hasPermission="'FIN.JOURNAL.PRINT'" class="btn-light" (click)="print()"><app-icon name="print" /> Print</button>
            @if (editable()) {
              <button *hasPermission="'FIN.JOURNAL.DELETE'" class="btn-light !text-red-600" (click)="remove()"><app-icon name="trash" /> Delete</button>
              @if (d.needsApproval) {
                <button *hasPermission="'FIN.JOURNAL.SUBMIT'" class="btn" (click)="act('submit', 'Sent for approval')">Submit for approval</button>
              }
            }
            @if (d.journal.status === 'SUBMITTED' || d.journal.status === 'APPROVED') {
              <button *hasPermission="'FIN.JOURNAL.SUBMIT'" class="btn-light" (click)="act('withdraw', 'Back to draft')">Withdraw</button>
            }
            @if (d.journal.status === 'APPROVED' || (d.journal.status === 'DRAFT' && !d.needsApproval)) {
              <button *hasPermission="'FIN.JOURNAL.POST'" class="btn" (click)="act('post', 'Posted')">Post</button>
            }
            @if (d.journal.status === 'POSTED') {
              <button *hasPermission="'FIN.JOURNAL.REVERSE'" class="btn-light" (click)="reverse()">Reverse</button>
            }
          </div>
        }
      </div>

      @if (form(); as f) {
        <form (ngSubmit)="save()" class="space-y-4">
          <fieldset class="card grid gap-3 md:grid-cols-5" [disabled]="!editable()">
            <label><span class="label">Date</span><input type="date" class="input" name="journalDate" [(ngModel)]="f.journalDate" required /></label>
            <label><span class="label">Currency</span>
              <select class="input" name="currencyCode" [(ngModel)]="f.currencyCode" (ngModelChange)="f.exchangeRate = null">
                @for (c of options()?.currencies; track c.id) { <option [value]="c.id">{{ c.name }}</option> }
              </select></label>
            <label><span class="label">Rate to {{ options()?.baseCurrency }}</span>
              <input type="number" step="any" class="input" name="exchangeRate" [(ngModel)]="f.exchangeRate" [disabled]="f.currencyCode === options()?.baseCurrency" placeholder="Rate on the date" /></label>
            <label class="md:col-span-2"><span class="label">Reference</span><input class="input" name="reference" [(ngModel)]="f.reference" maxlength="60" /></label>
            <label class="md:col-span-5"><span class="label">Description</span><input class="input" name="description" [(ngModel)]="f.description" required maxlength="250" /></label>
          </fieldset>

          <fieldset class="card overflow-x-auto !p-0" [disabled]="!editable()">
            <table class="w-full min-w-[46rem] text-left">
              <thead class="grid-head text-xs uppercase">
                <tr><th class="px-3 py-3 w-1/3">Account</th><th class="px-3 py-3">Line description</th>@if (options()?.costCentres?.length) { <th class="w-44 px-3 py-3">Cost centre</th> }<th class="px-3 py-3 w-40 text-right">Debit</th><th class="px-3 py-3 w-40 text-right">Credit</th><th class="w-12"></th></tr>
              </thead>
              <tbody>
                @for (l of f.lines; track l; let i = $index) {
                  <tr class="border-t border-slate-100 dark:border-slate-800">
                    <td class="px-3 py-1.5"><select class="input" [name]="'account' + i" [attr.name]="'account' + i" [(ngModel)]="l.accountId" required>
                      <option [ngValue]="null">Choose account…</option>
                      @for (a of options()?.accounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }
                    </select></td>
                    <td class="px-3 py-1.5"><input class="input" [name]="'text' + i" [(ngModel)]="l.description" maxlength="250" /></td>
                    @if (options()?.costCentres?.length) {
                    <td class="px-2 py-1.5"><select class="input min-w-36" [name]="'centre' + i" [attr.name]="'centre' + i" [(ngModel)]="l.costCentreId">
                      <option [ngValue]="null">—</option>
                      @for (k of options()?.costCentres; track k.id) { <option [ngValue]="k.id">{{ k.name }}</option> }
                    </select></td>
                    }
                    <td class="px-3 py-1.5"><input type="number" min="0" step="any" class="input text-right" [name]="'debit' + i" [attr.name]="'debit' + i" [ngModel]="l.debit" (ngModelChange)="amount(l, 'debit', $event)" /></td>
                    <td class="px-3 py-1.5"><input type="number" min="0" step="any" class="input text-right" [name]="'credit' + i" [attr.name]="'credit' + i" [ngModel]="l.credit" (ngModelChange)="amount(l, 'credit', $event)" /></td>
                    <td>@if (editable() && f.lines.length > 2) { <button type="button" class="btn-icon" aria-label="Remove line" (click)="f.lines.splice(i, 1)"><app-icon name="x" /></button> }</td>
                  </tr>
                }
              </tbody>
              <tfoot class="border-t-2 border-slate-200 font-semibold dark:border-slate-700">
                <tr>
                  <td class="px-3 py-3" [attr.colspan]="options()?.costCentres?.length ? 3 : 2">
                    @if (editable()) { <button type="button" class="btn-light font-normal" (click)="f.lines.push(blank())"><app-icon name="plus" /> Add line</button> }
                  </td>
                  <td class="px-3 text-right tabular-nums">{{ sum('debit') | number: '1.2-2' }}</td>
                  <td class="px-3 text-right tabular-nums">{{ sum('credit') | number: '1.2-2' }}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </fieldset>

          @if (editable()) {
            <div class="flex items-center gap-3 print:hidden">
              <button class="btn" [disabled]="busy() || difference() !== 0 || sum('debit') === 0">Save draft</button>
              @if (difference() !== 0) { <span class="badge badge-red">Out of balance by {{ difference() | number: '1.2-2' }}</span> }
              @else if (sum('debit') > 0) { <span class="badge badge-green">Balanced</span> }
            </div>
          }
        </form>
      }

      @if (detail(); as d) {
        <div class="card mt-4 text-slate-500">
          <p>Created by {{ d.createdBy }}@if (d.postedBy) {, posted by {{ d.postedBy }}}. Base currency total {{ d.journal.baseTotal | number: '1.2-2' }} {{ options()?.baseCurrency }}.</p>
          @for (h of d.history; track h.at) {
            <p class="mt-1">Level {{ h.level }}: <span class="badge" [class]="badges[h.action]">{{ h.action }}</span> by {{ h.user }} on {{ h.at | date: 'dd MMM yyyy, HH:mm' }} {{ h.comment ? '· ' + h.comment : '' }}</p>
          }
        </div>
      }
    }
    <app-letterhead part="foot" />
  `,
})
export class Journals implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly route = inject(ActivatedRoute);
  private readonly destroy = inject(DestroyRef);
  readonly session = inject(Session);

  readonly badges = BADGES;
  readonly statuses = ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'POSTED', 'REVERSED'];
  readonly rows = signal<Row[]>([]);
  readonly total = signal(0);
  readonly page = signal(0);
  readonly options = signal<Options | null>(null);
  readonly detail = signal<Detail | null>(null);
  readonly form = signal<Form | null>(null);
  readonly busy = signal(false);
  readonly editable = computed(() => {
    const d = this.detail();
    return d
      ? (d.journal.status === 'DRAFT' || d.journal.status === 'REJECTED') && this.session.can('FIN.JOURNAL.EDIT')
      : this.session.can('FIN.JOURNAL.CREATE');
  });

  query = '';
  status = '';
  from = '';
  to = '';
  private timer?: ReturnType<typeof setTimeout>;

  ngOnInit(): void {
    this.run(async () => this.options.set(await firstValueFrom(this.http.get<Options>('/api/ledger/options'))));
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe(p => {
      const id = p.get('id');
      this.query = p.get('q') ?? '';
      this.form.set(null);
      this.load(0);
      if (id) this.open(Number(id));
    });
  }

  search(value: string): void {
    this.query = value;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.load(0), 300);
  }

  async load(page: number): Promise<void> {
    await this.run(async () => {
      const result = await firstValueFrom(this.http.get<{ items: Row[]; total: number }>('/api/journals', {
        params: { page, size: this.session.pageSize, q: this.query, f_status: this.status, dateFrom: this.from, dateTo: this.to },
      }));
      this.rows.set(result.items);
      this.total.set(result.total);
      this.page.set(page);
    });
  }

  blank(): Line {
    return { accountId: null, description: '', debit: null, credit: null, costCentreId: null };
  }

  create(): void {
    this.detail.set(null);
    this.form.set({
      journalDate: today(), currencyCode: this.options()!.baseCurrency, exchangeRate: null, description: '', reference: '',
      lines: [this.blank(), this.blank()],
    });
  }

  async open(id: number): Promise<void> {
    await this.run(async () => {
      const d = await firstValueFrom(this.http.get<Detail>(`/api/journals/${id}`));
      this.detail.set(d);
      this.form.set({
        id, journalDate: d.journal.journalDate, currencyCode: d.journal.currencyCode, exchangeRate: d.exchangeRate,
        description: d.journal.description, reference: d.journal.reference,
        lines: d.lines.map(l => ({ accountId: l.accountId, description: l.description, debit: l.debit || null, credit: l.credit || null, costCentreId: l.costCentreId })),
      });
    });
  }

  close(): void {
    this.form.set(null);
    this.detail.set(null);
    this.load(this.page());
  }

  /** A line is either a debit or a credit. */
  amount(line: Line, side: 'debit' | 'credit', value: number | null): void {
    line[side] = value;
    if (value) line[side === 'debit' ? 'credit' : 'debit'] = null;
  }

  sum(side: 'debit' | 'credit'): number {
    return (this.form()?.lines ?? []).reduce((t, l) => t + Math.round((l[side] ?? 0) * 10000), 0) / 10000;
  }

  difference(): number {
    return Math.round((this.sum('debit') - this.sum('credit')) * 10000) / 10000;
  }

  async save(): Promise<void> {
    const { id, ...body } = this.form()!;
    this.busy.set(true);
    await this.run(async () => {
      let saved = id;
      if (id) await firstValueFrom(this.http.put(`/api/journals/${id}`, body));
      else saved = (await firstValueFrom(this.http.post<{ id: number }>('/api/journals', body))).id;
      this.toast.success('Saved');
      await this.open(saved!);
    });
    this.busy.set(false);
  }

  async act(action: string, done: string): Promise<void> {
    const id = this.detail()!.journal.id;
    await this.run(async () => {
      await firstValueFrom(this.http.post(`/api/journals/${id}/${action}`, {}));
      this.toast.success(done);
      await this.open(id);
    });
  }

  async reverse(): Promise<void> {
    const date = prompt('Date of the reversal (yyyy-mm-dd)', today());
    if (!date) return;
    await this.run(async () => {
      const created = await firstValueFrom(this.http.post<{ id: number }>(`/api/journals/${this.detail()!.journal.id}/reverse`, { date }));
      this.toast.success('Reversal created. Check it, then post it.');
      await this.open(created.id);
    });
  }

  async remove(): Promise<void> {
    if (!confirm('Delete this draft?')) return;
    await this.run(async () => {
      await firstValueFrom(this.http.delete(`/api/journals/${this.detail()!.journal.id}`));
      this.close();
    });
  }

  print(): void {
    window.print();
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
