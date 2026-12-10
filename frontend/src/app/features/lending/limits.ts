import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';

interface Limit { restructureFloorDays?: number | null; restructureProbationDays?: number | null; groupBlockDays?: number | null; branchId: number; name: string; maxLoan: number | null; maxPortfolio: number | null; maxClientExposure: number | null; maxClientLoans: number | null; maxReschedules: number | null; outstanding?: number; loans?: number }
interface Defaults { restructureFloorDays: number | null; restructureProbationDays: number | null; groupBlockDays: number | null; maxLoan: number | null; maxPortfolio: number | null; maxClientExposure: number | null; maxClientLoans: number | null; maxReschedules: number | null }
interface Waiting { id: number; number: string; client: string; amount: number; currencyCode: string; branchId: number; decisionNote: string | null }

/** What each branch may lend on its own. Anything beyond goes to head office. */
@Component({
  imports: [FormsModule, DecimalPipe, RouterLink],
  template: `
    <div class="mx-auto max-w-7xl space-y-4">
      <div class="page-head">
        <div class="mr-auto"><h1 class="text-2xl font-bold">Lending limits</h1>
          <p class="text-slate-500">What a branch may approve and pay out on its own. A blank limit means no limit. Amounts are in the company's own currency.</p></div>
      </div>

      @if (waiting().length) {
        <section class="section overflow-x-auto">
          <h2>Waiting for head office ({{ waiting().length }})</h2>
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-2">Loan</th><th class="p-2">Client</th><th class="p-2 text-right">Amount</th><th class="p-2">Why it was referred</th><th class="p-2"></th></tr></thead>
            <tbody>
              @for (w of waiting(); track w.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-2"><a [routerLink]="['/lending/applications', w.id]" class="text-[var(--primary)]">{{ w.number }}</a></td><td class="p-2">{{ w.client }}</td>
                  <td class="p-2 text-right tabular-nums">{{ w.currencyCode }} {{ w.amount | number: '1.2-2' }}</td><td class="p-2 text-xs">{{ w.decisionNote }}</td>
                  <td class="p-2 whitespace-nowrap">@if (canDecide) { <button class="btn-light" (click)="decide(w, 'reject')">Reject</button> <button class="btn ml-1" (click)="decide(w, 'approve')">Approve</button> }</td>
                </tr>
              }
            </tbody>
          </table>
          @if (canDecide && branchChosen) { <p class="hint mt-2">Choose "All branches" at the top right to decide loans from other branches.</p> }
        </section>
      }

      <section class="section overflow-x-auto">
        <table class="w-full text-left tabular-nums">
          <thead class="grid-head"><tr><th class="p-2">Branch</th><th class="p-2 text-right">Most for one loan</th><th class="p-2 text-right">Most the branch may have lent</th><th class="p-2 text-right">Most one client may owe</th><th class="p-2 text-right">Most running loans for a client</th><th class="p-2 text-right">Most reschedules of a loan</th><th class="p-2 text-right">Lent now</th><th class="p-2"></th></tr></thead>
          <tbody>
            @for (r of rows(); track r.branchId) {
              <tr class="border-b border-slate-100 dark:border-slate-800" [class.bg-slate-50]="r.branchId === 0">
                <td class="p-2 font-medium">{{ r.name }}@if (r.branchId === 0) { <div class="text-xs font-normal text-slate-500">Used by any branch that sets none</div> }</td>
                <td class="p-2"><input type="number" min="0" step="any" class="input !w-32 text-right" [name]="'a' + r.branchId" [(ngModel)]="r.maxLoan" [disabled]="!canEdit" /></td>
                <td class="p-2"><input type="number" min="0" step="any" class="input !w-36 text-right" [name]="'b' + r.branchId" [(ngModel)]="r.maxPortfolio" [disabled]="!canEdit" /></td>
                <td class="p-2"><input type="number" min="0" step="any" class="input !w-36 text-right" [name]="'c' + r.branchId" [(ngModel)]="r.maxClientExposure" [disabled]="!canEdit" /></td>
                <td class="p-2"><input type="number" min="0" step="1" class="input !w-20 text-right" [name]="'d' + r.branchId" [(ngModel)]="r.maxClientLoans" [disabled]="!canEdit" /></td>
                <td class="p-2"><input type="number" min="0" step="1" class="input !w-20 text-right" [name]="'e' + r.branchId" [(ngModel)]="r.maxReschedules" [disabled]="!canEdit" [placeholder]="r.branchId === 0 ? '2' : ''" /></td>
                <td class="p-2 text-right">@if (r.branchId) { {{ r.outstanding | number: '1.2-2' }}<div class="text-xs text-slate-500">{{ r.loans }} loans</div> }</td>
                <td class="p-2">@if (canEdit) { <button class="btn-light" [disabled]="busy()" (click)="save(r)">Save</button> }</td>
              </tr>
            }
          </tbody>
        </table>
        @if (rows()[0]; as d) {
          <div class="mt-4 grid gap-4 border-t border-slate-200 pt-4 md:grid-cols-3 dark:border-slate-700">
            <label><span class="label">A rescheduled loan is graded at least this many days late</span><input type="number" min="0" max="365" class="input" name="floor" [(ngModel)]="d.restructureFloorDays" [disabled]="!canEdit" placeholder="31" /></label>
            <label><span class="label">for this many days after the reschedule</span><input type="number" min="0" max="1000" class="input" name="probation" [(ngModel)]="d.restructureProbationDays" [disabled]="!canEdit" placeholder="90" /></label>
            <label><span class="label">Members of a group may not borrow while a loan of the group is more than this many days late</span><input type="number" min="0" max="365" class="input" name="block" [(ngModel)]="d.groupBlockDays" [disabled]="!canEdit" placeholder="No rule" /></label>
          </div>
          <p class="hint mt-1">Set with the "All branches" line above and saved with its Save button. A grade of 0 days switches the grading off; it keeps a rescheduled loan in the risk reports and the allowance until it has paid well for a while.</p>
        }
        <p class="hint mt-3">A branch's own limit wins; where it sets none, the company's default applies. When a loan is beyond a limit, the branch cannot approve or pay it out until head office approves it. A loan with no reschedules allowed can never be rescheduled.</p>
      </section>
    </div>
  `,
})
export class Limits implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);
  readonly canEdit = this.session.can('LON.LIMIT.EDIT');
  readonly canDecide = this.session.can('LON.LIMIT.APPROVE');
  readonly branchChosen = !!this.session.me()?.branchId;
  readonly rows = signal<Limit[]>([]);
  readonly waiting = signal<Waiting[]>([]);
  readonly busy = signal(false);

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  async load(): Promise<void> {
    try {
      const r = await firstValueFrom(this.http.get<{ defaults: Defaults; branches: Limit[] }>('/api/lending/limits'));
      this.rows.set([{ branchId: 0, name: 'All branches (company default)', ...r.defaults }, ...r.branches]);
      const w = await firstValueFrom(this.http.get<{ items: Waiting[] }>('/api/lending/applications', { params: { f_status: 'REFERRED', size: 50 } }));
      this.waiting.set(w.items);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async save(r: Limit): Promise<void> {
    this.busy.set(true);
    try {
      const n = (v: number | null) => v === null || v === undefined || (v as unknown) === '' ? null : v;
      await firstValueFrom(this.http.put('/api/lending/limits', { branchId: r.branchId, maxLoan: n(r.maxLoan), maxPortfolio: n(r.maxPortfolio), maxClientExposure: n(r.maxClientExposure), maxClientLoans: n(r.maxClientLoans), maxReschedules: n(r.maxReschedules),
        restructureFloorDays: n(r.restructureFloorDays ?? null), restructureProbationDays: n(r.restructureProbationDays ?? null), groupBlockDays: n(r.groupBlockDays ?? null) }));
      this.toast.success('Saved');
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }

  async decide(w: Waiting, decision: 'approve' | 'reject'): Promise<void> {
    const note = prompt(decision === 'approve' ? 'Note for the branch (optional)' : 'Why is it rejected?');
    if (note === null) return;
    try {
      await firstValueFrom(this.http.post(`/api/lending/applications/${w.id}/head-office/${decision}`, { note }));
      this.toast.success(decision === 'approve' ? 'Approved' : 'Rejected');
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
