import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { Sheet, SheetData, money } from '../inventory/sheet';
import { today } from '../inventory/stock-documents';
import { PayItem, PayrollSetup } from './setup';

interface Run { id: number; number: string; month: string; payDate: string; currencyCode: string; gross: number; net: number; paye: number; employerCost: number; status: string }
interface Slip { id: number; code: string; employee: string; jobTitle: string | null; nationalId: string | null; nssaNumber: string | null; bankName: string | null; bankAccount: string | null; gross: number; taxable: number; nssaEmployee: number; paye: number; aidsLevy: number; otherDeductions: number; net: number; nssaEmployer: number; trainingLevy: number }
interface View { run: Run; payslips: Slip[]; lines: { payslipId: number; name: string; kind: string; amount: number }[]; needsApproval: boolean }

const BADGE: Record<string, string> = { SUBMITTED: 'badge-amber', APPROVED: 'badge-green', POSTED: 'badge-green', PAID: 'badge-green', REJECTED: 'badge-red', CANCELLED: 'badge-red' };

@Component({
  imports: [FormsModule, FormHead, Icon, DecimalPipe, Sheet],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="cash" title="Pay runs" subtitle="Work out the month, check it, post it, pay it" />
      @if (!session.me()?.branchId) { <div class="error">Select a branch at the top to run payroll.</div> }
      @if (canCreate && session.me()?.branchId) {
        <form class="section flex flex-wrap items-end gap-3" (ngSubmit)="create()">
          <label><span class="label">Month</span><input type="month" class="input" name="month" [(ngModel)]="form.month" required /></label>
          <label><span class="label">Pay date</span><input type="date" class="input" name="payDate" [(ngModel)]="form.payDate" required /></label>
          <label><span class="label">Currency</span><select class="input" name="currencyCode" [(ngModel)]="form.currencyCode">@for (c of setup()?.currencies; track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select></label>
          <button class="btn" [disabled]="busy()">Work out pay</button>
        </form>
      }
      <section class="section overflow-x-auto">
        <table class="w-full text-left">
          <thead class="grid-head"><tr><th class="p-2">Number</th><th class="p-2">Month</th><th class="p-2 text-right">Gross</th><th class="p-2 text-right">PAYE + levy</th><th class="p-2 text-right">Net pay</th><th class="p-2 text-right">Cost to company</th><th class="p-2">Status</th><th class="p-2"></th></tr></thead>
          <tbody>
            @for (r of runs(); track r.id) {
              <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2 font-medium">{{ r.number }}</td><td class="p-2">{{ r.month }}</td><td class="p-2 text-right">{{ r.currencyCode }} {{ r.gross | number: '1.2-2' }}</td><td class="p-2 text-right">{{ r.paye | number: '1.2-2' }}</td><td class="p-2 text-right">{{ r.net | number: '1.2-2' }}</td><td class="p-2 text-right">{{ r.employerCost | number: '1.2-2' }}</td>
                <td class="p-2"><span class="badge" [class]="badge[r.status]">{{ r.status }}</span></td><td class="p-2 text-right"><button class="action" (click)="open(r.id)" aria-label="View"><app-icon name="eye" /></button></td></tr>
            } @empty { <tr><td colspan="8" class="p-3 text-slate-500">No pay runs yet.</td></tr> }
          </tbody>
        </table>
      </section>
    </div>

    @if (view(); as v) {
      <div class="modal-backdrop">
        <div class="modal max-w-6xl" role="dialog" aria-modal="true">
          <div class="modal-head">
            <span class="modal-icon"><app-icon name="cash" /></span>
            <div class="mr-auto"><h2 class="text-lg font-bold">{{ v.run.number }} · {{ v.run.month }}</h2><p class="text-sm text-white/80">{{ v.run.currencyCode }} · {{ v.payslips.length }} employees · {{ v.run.status }}</p></div>
            <button class="modal-close" (click)="view.set(null)" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="overflow-auto p-4">
            <table class="w-full text-left text-xs">
              <thead class="grid-head"><tr><th class="p-2">Employee</th><th class="p-2 text-right">Gross</th><th class="p-2 text-right">NSSA</th><th class="p-2 text-right">Taxable</th><th class="p-2 text-right">PAYE</th><th class="p-2 text-right">AIDS levy</th><th class="p-2 text-right">Other</th><th class="p-2 text-right">Net</th><th class="p-2"></th></tr></thead>
              <tbody>
                @for (s of v.payslips; track s.id) {
                  <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2 font-medium">{{ s.employee }}</td><td class="p-2 text-right">{{ s.gross | number: '1.2-2' }}</td><td class="p-2 text-right">{{ s.nssaEmployee | number: '1.2-2' }}</td><td class="p-2 text-right">{{ s.taxable | number: '1.2-2' }}</td><td class="p-2 text-right">{{ s.paye | number: '1.2-2' }}</td><td class="p-2 text-right">{{ s.aidsLevy | number: '1.2-2' }}</td><td class="p-2 text-right">{{ s.otherDeductions | number: '1.2-2' }}</td>
                    <td class="p-2 text-right font-bold" [class.text-red-600]="s.net < 0">{{ s.net | number: '1.2-2' }}</td>
                    <td class="p-2 text-right whitespace-nowrap">@if (v.run.status === 'DRAFT' && canCreate && setup()?.items?.length) { <button class="btn-light" (click)="adjusting = s.id">Adjust</button> } <button class="btn-light" (click)="payslip(v, s)">Payslip</button></td></tr>
                  @if (adjusting === s.id && v.run.status === 'DRAFT') {
                    <tr><td colspan="9" class="bg-slate-100 p-2 dark:bg-slate-800">
                      <form class="flex flex-wrap items-end gap-2" (ngSubmit)="adjust(v, s)">
                        <label><span class="label">Item for this month</span><select class="input" name="itemId" [(ngModel)]="extra.itemId" required>@for (i of setup()?.items; track i.id) { <option [ngValue]="i.id">{{ i.name }}</option> }</select></label>
                        <label><span class="label">Amount (0 removes it)</span><input type="number" min="0" step="any" class="input" name="amount" [(ngModel)]="extra.amount" required /></label>
                        <button class="btn">Apply</button><button type="button" class="btn-light" (click)="adjusting = 0">Done</button>
                      </form>
                    </td></tr>
                  }
                }
              </tbody>
            </table>
            @if (paying()) {
              <form class="mt-3 flex flex-wrap items-end gap-2" (ngSubmit)="pay(v)">
                <label><span class="label">Paid on</span><input type="date" class="input" name="paidOn" [(ngModel)]="payment.date" /></label>
                <label><span class="label">From account</span><select class="input" name="accountId" [(ngModel)]="payment.accountId" required>@for (a of accounts(); track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select></label>
                <button class="btn">Record payment</button>
              </form>
            }
            <div class="mt-4 flex flex-wrap justify-end gap-2">
              <button class="btn-light mr-auto" (click)="download(v)"><app-icon name="download" /> Bank and tax schedule</button>
              @if ((v.run.status === 'DRAFT' || v.run.status === 'REJECTED') && can('DELETE')) { <button class="btn-light" (click)="remove(v)">Delete</button> }
              @if ((v.run.status === 'DRAFT' || v.run.status === 'REJECTED') && v.needsApproval && can('SUBMIT')) { <button class="btn" (click)="act(v, 'submit', 'Sent for approval')">Submit for approval</button> }
              @if ((v.run.status === 'APPROVED' || (v.run.status === 'DRAFT' && !v.needsApproval)) && can('POST')) { <button class="btn" (click)="act(v, 'post', 'Posted to the ledger')">Post</button> }
              @if (v.run.status === 'POSTED' && can('POST')) { <button class="btn" (click)="paying.set(true)">Pay salaries</button> }
              @if ((v.run.status === 'POSTED' || v.run.status === 'PAID') && can('REVERSE')) { <button class="btn-light" (click)="cancel(v)">Cancel run</button> }
            </div>
          </div>
        </div>
      </div>
    }
    @if (sheet(); as s) { <app-sheet [data]="s" (closed)="sheet.set(null)" /> }
  `,
})
export class PayRuns implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);

  readonly badge = BADGE;
  readonly canCreate = this.session.can('PAY.RUN.CREATE');
  readonly runs = signal<Run[]>([]);
  readonly accounts = signal<{ id: number; name: string }[]>([]);
  readonly setup = signal<PayrollSetup | null>(null);
  readonly view = signal<View | null>(null);
  readonly paying = signal(false);
  readonly busy = signal(false);
  readonly sheet = signal<SheetData | null>(null);
  adjusting = 0;
  form = { month: today().slice(0, 7), payDate: today(), currencyCode: 'USD' };
  extra = { itemId: null as number | null, amount: null as number | null };
  payment = { date: today(), accountId: null as number | null };

  async ngOnInit(): Promise<void> {
    await this.load();
    try {
      this.setup.set(await firstValueFrom(this.http.get<PayrollSetup>('/api/payroll/setup')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  can(action: string): boolean {
    return this.session.can('PAY.RUN.' + action);
  }

  async open(id: number): Promise<void> {
    try {
      const view = await firstValueFrom(this.http.get<View>(`/api/payroll/runs/${id}`));
      this.paying.set(false);
      this.view.set(view);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  create(): Promise<void> {
    return this.run(async () => {
      const { id } = await firstValueFrom(this.http.post<{ id: number }>('/api/payroll/runs', this.form));
      await this.open(id);
    });
  }

  adjust(v: View, s: Slip): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/payroll/runs/${v.run.id}/payslips/${s.id}/items`, this.extra));
      this.extra.amount = null;
      await this.open(v.run.id);
    });
  }

  act(v: View, action: string, done: string, body: object = {}): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/payroll/runs/${v.run.id}/${action}`, body));
      this.toast.success(done);
      await this.open(v.run.id);
    });
  }

  pay(v: View): Promise<void> {
    return this.act(v, 'pay', 'Salaries paid', this.payment);
  }

  cancel(v: View): Promise<void> | void {
    if (confirm(`Cancel ${v.run.number}? Its postings are reversed.`)) return this.act(v, 'cancel', 'Cancelled', { date: today() });
  }

  remove(v: View): Promise<void> | void {
    if (!confirm(`Delete ${v.run.number}?`)) return;
    return this.run(async () => {
      await firstValueFrom(this.http.delete(`/api/payroll/runs/${v.run.id}`));
      this.view.set(null);
    });
  }

  payslip(v: View, s: Slip): void {
    const mine = v.lines.filter(l => (l as any).payslipId === s.id);
    const c = v.run.currencyCode;
    this.sheet.set({
      title: 'Payslip', number: `${v.run.number} · ${v.run.month}`, party: ['Employee', s.employee],
      partyDetails: [s.code, s.jobTitle, s.nationalId && 'ID: ' + s.nationalId, s.nssaNumber && 'NSSA: ' + s.nssaNumber].filter(Boolean) as string[],
      facts: [['Pay date', v.run.payDate], ['Currency', c], ['Bank', [s.bankName, s.bankAccount].filter(Boolean).join(' ')], ['Status', v.run.status === 'DRAFT' ? 'DRAFT' : '']],
      headings: ['Description', 'Earnings', 'Deductions'],
      rows: [...mine.map(l => [l.name, l.kind === 'EARNING' ? money(l.amount) : '', l.kind === 'DEDUCTION' ? money(l.amount) : '']),
        ['NSSA', '', money(s.nssaEmployee)], ['PAYE', '', money(s.paye)], ['AIDS levy', '', money(s.aidsLevy)]],
      totals: [['Gross pay', money(s.gross)], ['Total deductions', money(s.gross - s.net)], [`Net pay ${c}`, money(s.net)]],
      notes: `Taxable pay ${money(s.taxable)}. Employer also pays NSSA ${money(s.nssaEmployer)}.`,
      noFooter: true,
    });
  }

  download(v: View): void {
    // A leading apostrophe stops a spreadsheet running text that looks like a formula.
    const cell = (x: unknown) => `"${(typeof x === 'string' ? x.replace(/^[=+\-@]/, "'$&") : String(x ?? '')).replace(/"/g, '""')}"`;
    const lines = [['Code', 'Employee', 'National ID', 'NSSA number', 'Bank', 'Account', 'Gross', 'Taxable', 'PAYE', 'AIDS levy', 'NSSA employee', 'NSSA employer', 'ZIMDEF', 'Net pay'],
      ...v.payslips.map(s => [s.code, s.employee, s.nationalId, s.nssaNumber, s.bankName, s.bankAccount, s.gross, s.taxable, s.paye, s.aidsLevy, s.nssaEmployee, s.nssaEmployer, s.trainingLevy, s.net])];
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([lines.map(l => l.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
    link.download = `payroll-${v.run.month}-${v.run.currencyCode}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  private async load(): Promise<void> {
    try {
      const data = await firstValueFrom(this.http.get<{ runs: Run[]; accounts: { id: number; name: string }[] }>('/api/payroll/runs'));
      this.runs.set(data.runs);
      this.accounts.set(data.accounts);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    try {
      await work();
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
