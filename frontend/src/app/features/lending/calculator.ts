import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';
import { Compare, Effective, LoanWorkings, WorkRow, WorkStep } from './loan-workings';

interface Result {
  currency: string; method: string; amount: number; fee: number; insurance: number; netPayout: number; totalInterest: number; totalRepayable: number; costOfCredit: number;
  firstInstalment: number; effective: Effective; schedule: WorkRow[]; workings: WorkStep[]; rules: WorkStep[]; comparison: Compare[];
}
interface Product { id: number; name: string; currencyCode: string; interestRate: number; rateFrequency: string; method: string; repaymentFrequency: number | string; instalments: number; feeType: string; feeValue: number; minAmount: number; penaltyType: string; penaltyRate: number; penaltyBase: string; penaltyFrequency: string; graceDays: number }

/** A loan calculator for officers and clients: any loan under flat and reducing balance, with every formula shown. Nothing is saved. */
@Component({
  imports: [FormsModule, FormHead, DecimalPipe, LoanWorkings],
  template: `
    <div class="mx-auto max-w-5xl space-y-4">
      <app-form-head icon="cash" title="Loan calculator" subtitle="Work out any loan and see every formula, under flat and under reducing balance. Nothing is saved." />
      <form class="section" (ngSubmit)="run()">
        @if (products().length) {
          <label class="mb-3 block"><span class="label">Start from a loan product (optional)</span>
            <select class="input !w-72" name="product" [ngModel]="0" (ngModelChange)="usePreset($event)"><option [ngValue]="0">My own figures</option>@for (p of products(); track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }</select></label>
        }
        <div class="grid gap-3 md:grid-cols-4">
          <label><span class="label">Loan amount</span><input type="number" step="0.01" min="0.01" class="input" name="amount" [(ngModel)]="f.amount" required /></label>
          <label><span class="label">Method</span><select class="input" name="method" [(ngModel)]="f.method"><option value="REDUCING">Reducing balance</option><option value="FLAT">Flat</option></select></label>
          <label><span class="label">Interest rate %</span><input type="number" step="any" min="0" class="input" name="rate" [(ngModel)]="f.interestRate" required /></label>
          <label><span class="label">Rate is</span><select class="input" name="rf" [(ngModel)]="f.rateFrequency"><option value="PER_MONTH">per month</option><option value="PER_ANNUM">per year</option><option value="PER_WEEK">per week</option><option value="PER_DAY">per day</option></select></label>
          <label><span class="label">Repaid</span><select class="input" name="rep" [(ngModel)]="f.repaymentFrequency"><option value="MONTHLY">Monthly</option><option value="FORTNIGHTLY">Every two weeks</option><option value="WEEKLY">Weekly</option><option value="DAILY">Every working day</option></select></label>
          <label><span class="label">Number of instalments</span><input type="number" min="1" max="600" class="input" name="n" [(ngModel)]="f.instalments" required /></label>
          <label><span class="label">First due date (optional)</span><input type="date" class="input" name="first" [(ngModel)]="f.firstDueDate" /></label>
          <label><span class="label">Currency (optional)</span><input class="input" name="cur" [(ngModel)]="f.currencyCode" maxlength="3" placeholder="company currency" /></label>
          <label><span class="label">Processing fee</span>
            <div class="flex gap-2"><select class="input !w-28" name="ft" [(ngModel)]="f.feeType"><option value="PERCENT">%</option><option value="FIXED">amount</option></select><input type="number" step="any" min="0" class="input" name="fv" [(ngModel)]="f.feeValue" /></div></label>
          <label><span class="label">Insurance premium %</span><input type="number" step="any" min="0" max="100" class="input" name="ins" [(ngModel)]="f.insurancePercent" /></label>
          <label><span class="label">Penalty</span>
            <div class="flex gap-2"><input type="number" step="any" min="0" class="input" name="pr" [(ngModel)]="f.penaltyRate" /><select class="input !w-28" name="pt" [(ngModel)]="f.penaltyType"><option value="PERCENT">%</option><option value="FIXED">fixed</option></select></div></label>
          <label><span class="label">Penalty charged</span><select class="input" name="pf" [(ngModel)]="f.penaltyFrequency"><option value="ONCE">once</option><option value="DAILY">each day late</option><option value="WEEKLY">each week late</option><option value="MONTHLY">each month late</option></select></label>
          <label><span class="label">Penalty on</span><select class="input" name="pb" [(ngModel)]="f.penaltyBase"><option value="OVERDUE_PRINCIPAL">unpaid principal</option><option value="OVERDUE_INSTALMENT">unpaid instalment</option><option value="OUTSTANDING_LOAN">whole loan owed</option></select></label>
          <label><span class="label">Grace working days</span><input type="number" min="0" max="365" class="input" name="gr" [(ngModel)]="f.graceDays" /></label>
        </div>
        <div class="mt-3"><button class="btn" [disabled]="busy()">Calculate</button></div>
      </form>

      @if (r(); as x) {
        <section class="section grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div class="card"><div class="text-xs text-slate-500">First instalment</div><div class="mt-1 text-2xl font-bold tabular-nums">{{ x.firstInstalment | number: '1.2-2' }}</div><div class="text-xs text-slate-500">{{ x.currency }}, {{ x.method === 'FLAT' ? 'flat' : 'reducing balance' }}</div></div>
          <div class="card"><div class="text-xs text-slate-500">Total interest</div><div class="mt-1 text-2xl font-bold tabular-nums">{{ x.totalInterest | number: '1.2-2' }}</div><div class="text-xs text-slate-500">Cost of credit with fees {{ x.costOfCredit | number: '1.2-2' }}</div></div>
          <div class="card"><div class="text-xs text-slate-500">Total to repay</div><div class="mt-1 text-2xl font-bold tabular-nums">{{ x.totalRepayable | number: '1.2-2' }}</div><div class="text-xs text-slate-500">Paid out {{ x.netPayout | number: '1.2-2' }}</div></div>
          <div class="card"><div class="text-xs text-slate-500">True cost for a year</div><div class="mt-1 text-2xl font-bold tabular-nums">{{ x.effective.effectiveYear ?? '' }}{{ x.effective.effectiveYear === undefined ? '' : '%' }}</div><div class="text-xs text-slate-500">Rate that matches the instalments to the money paid out</div></div>
        </section>
        <app-loan-workings [workings]="x.workings" [rules]="x.rules" [comparison]="x.comparison" [schedule]="x.schedule" [method]="x.method" />
      }
    </div>
  `,
})
export class Calculator implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly r = signal<Result | null>(null);
  readonly busy = signal(false);
  readonly products = signal<Product[]>([]);
  f = { amount: 1000 as number | null, method: 'REDUCING', interestRate: 5 as number | null, rateFrequency: 'PER_MONTH', repaymentFrequency: 'MONTHLY', instalments: 6 as number | null, firstDueDate: '', currencyCode: '',
    feeType: 'PERCENT', feeValue: 0 as number | null, insurancePercent: 0 as number | null, penaltyType: 'PERCENT', penaltyRate: 0 as number | null, penaltyBase: 'OVERDUE_PRINCIPAL', penaltyFrequency: 'ONCE', graceDays: 0 as number | null };

  async ngOnInit(): Promise<void> {
    try {
      const p = await firstValueFrom(this.http.get<{ items: Product[] }>('/api/lending/products'));
      this.products.set(p.items ?? []);
    } catch {
      // the calculator works without a product list
    }
    await this.run();
  }

  usePreset(id: number): void {
    const p = this.products().find(x => x.id === id);
    if (!p) return;
    Object.assign(this.f, { method: p.method, interestRate: p.interestRate, rateFrequency: p.rateFrequency, repaymentFrequency: p.repaymentFrequency, instalments: p.instalments, currencyCode: p.currencyCode,
      feeType: p.feeType, feeValue: p.feeValue, penaltyType: p.penaltyType, penaltyRate: p.penaltyRate, penaltyBase: p.penaltyBase, penaltyFrequency: p.penaltyFrequency, graceDays: p.graceDays });
    if (p.minAmount) this.f.amount = p.minAmount;
    this.run();
  }

  async run(): Promise<void> {
    this.busy.set(true);
    try {
      const body = { ...this.f, firstDueDate: this.f.firstDueDate || null, currencyCode: this.f.currencyCode.trim() || null };
      this.r.set(await firstValueFrom(this.http.post<Result>('/api/lending/calculator', body)));
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
