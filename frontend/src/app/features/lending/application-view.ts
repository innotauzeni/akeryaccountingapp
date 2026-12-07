import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';
import { Sheet, SheetData, money } from '../inventory/sheet';
import { today } from '../inventory/stock-documents';
import { BADGE, LendingOptions } from './common';

interface Row { id: number; no: number; due: string; principal: number; interest: number; principalPaid: number; interestPaid: number; interestWaived: number; penaltyCharged: number; penaltyPaid: number }
interface Receipt { id: number; receipt: string; date: string; amount: number; principal: number; interest: number; penalty: number; reference: string | null; status: string }
interface View {
  application: any; schedule: Row[]; repayments: Receipt[]; needsApproval: boolean;
  position: { principal: number; interest: number; penalty: number; arrears: number; daysInArrears: number; settlement: number; nextDue: string | null } | null;
}

/** A loan from application to the last repayment. */
@Component({
  imports: [FormsModule, FormHead, DecimalPipe, RouterLink, Sheet],
  template: `
    @if (view(); as v) {
      <div class="mx-auto max-w-5xl space-y-4">
        <app-form-head icon="cash" [title]="v.application.number" [subtitle]="v.application.client + ' · ' + v.application.product" back="/lending/applications" backLabel="Back to applications" />
        <section class="section flex flex-wrap items-center gap-3">
          <span class="badge" [class]="badge[v.application.status]">{{ v.application.status }}</span>
          <span class="mr-auto font-semibold">{{ v.application.currencyCode }} {{ v.application.amount | number: '1.2-2' }} · fee {{ v.application.feeAmount | number: '1.2-2' }} ·
            {{ v.application.interestRate }}% {{ words(v.application.rateFrequency) }}, {{ words(v.application.method) }}</span>
          <button class="btn-light" (click)="paper(v)">Print schedule</button>
          @if (['PENDING', 'REJECTED'].includes(v.application.status)) {
            @if (can('LON.APPLICATION.DELETE')) { <button class="btn-light" (click)="remove(v)">Delete</button> }
            @if (can('LON.APPLICATION.EDIT')) { <a class="btn-light" [routerLink]="['/lending/applications', v.application.id, 'edit']">Edit</a> }
          }
          @if (v.application.status === 'PENDING') {
            @if (v.needsApproval) {
              @if (can('LON.APPLICATION.SUBMIT')) { <button class="btn" (click)="post('submit', {}, 'Sent for approval')">Submit for approval</button> }
            } @else if (can('LON.APPLICATION.APPROVE')) {
              <button class="btn-light" (click)="reject()">Reject</button><button class="btn" (click)="post('approve', {}, 'Approved')">Approve</button>
            }
          }
          @if (v.application.status === 'APPROVED' && can('LON.DISBURSE.POST')) { <button class="btn" (click)="begin('disburse', v)">Disburse</button> }
          @if (v.application.status === 'DISBURSED' && can('LON.REPAYMENT.CREATE')) {
            <button class="btn-light" (click)="begin('settle', v)">Settle early</button>
            <button class="btn" (click)="begin('repay', v)">Record repayment</button>
          }
        </section>

        @if (action(); as a) {
          <section class="section">
            <h2>{{ a === 'disburse' ? 'Pay out the loan' : a === 'repay' ? 'Record a repayment' : 'Settle early' }}</h2>
            <div class="grid gap-4 md:grid-cols-4">
              <label><span class="label">Date</span><input type="date" class="input" name="date" [(ngModel)]="move.date" /></label>
              <label class="md:col-span-2"><span class="label">Bank or cash account *</span>
                <select class="input" name="accountId" [(ngModel)]="move.accountId">@for (x of options()?.accounts; track x.id) { <option [ngValue]="x.id">{{ x.name }}</option> }</select></label>
              @if (v.application.currencyCode !== options()?.baseCurrency) {
                <label><span class="label">Exchange rate</span><input type="number" step="any" class="input" name="exchangeRate" [(ngModel)]="move.exchangeRate" placeholder="From rates" /></label>
              }
              @if (a !== 'disburse') {
                <label><span class="label">Amount received</span><input type="number" step="any" min="0" class="input" name="amount" [(ngModel)]="move.amount" [disabled]="a === 'settle'" /></label>
                <label><span class="label">Reference</span><input class="input" name="reference" [(ngModel)]="move.reference" maxlength="60" /></label>
              }
            </div>
            <p class="hint">
              @if (a === 'disburse') { The client receives {{ v.application.currencyCode }} {{ v.application.amount - v.application.feeAmount | number: '1.2-2' }} after the processing fee. }
              @else if (a === 'repay') { Pays the oldest instalment first: penalty, then interest, then principal. Part payments are fine. }
              @else { Today's settlement figure. Interest not yet due is forgiven. }
            </p>
            <div class="mt-4 flex gap-2"><button class="btn" [disabled]="busy()" (click)="confirmMove()">Post</button><button class="btn-light" (click)="action.set(null)">Cancel</button></div>
          </section>
        }

        @if (v.position; as p) {
          <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div class="card"><div class="text-xl font-bold">{{ p.principal | number: '1.2-2' }}</div><div class="text-slate-500">Principal owed</div></div>
            <div class="card"><div class="text-xl font-bold">{{ p.interest | number: '1.2-2' }}</div><div class="text-slate-500">Interest to come</div></div>
            <div class="card"><div class="text-xl font-bold">{{ p.penalty | number: '1.2-2' }}</div><div class="text-slate-500">Penalties</div></div>
            <div class="card"><div class="text-xl font-bold" [class.text-red-600]="p.arrears">{{ p.arrears | number: '1.2-2' }}</div>
              <div class="text-slate-500">In arrears @if (p.daysInArrears) { · {{ p.daysInArrears }} days }</div></div>
          </div>
        }

        <section class="section overflow-x-auto">
          <h2>Repayment schedule</h2>
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-2">#</th><th class="p-2">Due</th><th class="p-2 text-right">Principal</th><th class="p-2 text-right">Interest</th><th class="p-2 text-right">Penalty</th><th class="p-2 text-right">Paid</th><th class="p-2 text-right">Still due</th></tr></thead>
            <tbody>
              @for (r of v.schedule; track r.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800" [class.text-slate-400]="owing(r) === 0">
                  <td class="p-2">{{ r.no }}</td><td class="p-2">{{ r.due }}</td><td class="p-2 text-right">{{ r.principal | number: '1.2-2' }}</td>
                  <td class="p-2 text-right">{{ r.interest | number: '1.2-2' }} @if (r.interestWaived) { <span class="text-xs">({{ r.interestWaived | number: '1.2-2' }} forgiven)</span> }</td>
                  <td class="p-2 text-right">{{ r.penaltyCharged | number: '1.2-2' }}</td>
                  <td class="p-2 text-right">{{ r.principalPaid + r.interestPaid + r.penaltyPaid | number: '1.2-2' }}</td>
                  <td class="p-2 text-right font-medium">{{ owing(r) | number: '1.2-2' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </section>

        @if (v.repayments.length) {
          <section class="section overflow-x-auto">
            <h2>Repayments</h2>
            <table class="w-full text-left">
              <thead class="grid-head"><tr><th class="p-2">Receipt</th><th class="p-2">Date</th><th class="p-2 text-right">Amount</th><th class="p-2 text-right">Principal</th><th class="p-2 text-right">Interest</th><th class="p-2 text-right">Penalty</th><th class="p-2">Status</th><th class="p-2"></th></tr></thead>
              <tbody>
                @for (r of v.repayments; track r.id) {
                  <tr class="border-b border-slate-100 dark:border-slate-800">
                    <td class="p-2 font-medium">{{ r.receipt }}</td><td class="p-2">{{ r.date }}</td><td class="p-2 text-right">{{ r.amount | number: '1.2-2' }}</td>
                    <td class="p-2 text-right">{{ r.principal | number: '1.2-2' }}</td><td class="p-2 text-right">{{ r.interest | number: '1.2-2' }}</td><td class="p-2 text-right">{{ r.penalty | number: '1.2-2' }}</td>
                    <td class="p-2"><span class="badge" [class]="badge[r.status]">{{ r.status }}</span></td>
                    <td class="p-2 text-right"><button class="btn-light" (click)="receiptSheet(v, r)">Receipt</button></td>
                  </tr>
                }
              </tbody>
            </table>
            @if (can('LON.REPAYMENT.REVERSE') && hasPosted(v)) { <button class="btn-light mt-3" (click)="reverse('reverse-repayment', 'Reverse the latest repayment?')">Reverse latest repayment</button> }
          </section>
        }
        @if (v.application.status === 'DISBURSED' && !hasPosted(v) && can('LON.DISBURSE.REVERSE')) {
          <button class="btn-light" (click)="reverse('cancel-disbursement', 'Cancel the disbursement?')">Cancel disbursement</button>
        }
      </div>
    }
    @if (sheet(); as s) { <app-sheet [data]="s" (closed)="sheet.set(null)" /> }
  `,
})
export class ApplicationView implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly router = inject(Router);
  private readonly session = inject(Session);
  private readonly id = Number(inject(ActivatedRoute).snapshot.paramMap.get('id'));

  readonly badge = BADGE;
  readonly view = signal<View | null>(null);
  readonly options = signal<LendingOptions | null>(null);
  readonly action = signal<'disburse' | 'repay' | 'settle' | null>(null);
  readonly busy = signal(false);
  readonly sheet = signal<SheetData | null>(null);
  move = { date: today(), accountId: null as number | null, exchangeRate: null as number | null, amount: null as number | null, reference: '' };

  async ngOnInit(): Promise<void> {
    await this.load();
    try {
      this.options.set(await firstValueFrom(this.http.get<LendingOptions>('/api/lending/options')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  can(permission: string): boolean {
    return this.session.can(permission);
  }

  words(code: string): string {
    return code.replace('PER_ANNUM', 'a year').replace('PER_', 'a ').toLowerCase().replace('reducing', 'reducing balance');
  }

  owing(r: Row): number {
    return Math.round((r.principal - r.principalPaid + r.interest - r.interestPaid - r.interestWaived + r.penaltyCharged - r.penaltyPaid) * 100) / 100;
  }

  hasPosted(v: View): boolean {
    return v.repayments.some(r => r.status === 'POSTED');
  }

  begin(action: 'disburse' | 'repay' | 'settle', v: View): void {
    const next = v.schedule.find(r => this.owing(r) > 0);
    this.move = { date: today(), accountId: null, exchangeRate: null, reference: '',
      amount: action === 'settle' ? v.position!.settlement : action === 'repay' && next ? this.owing(next) : null };
    this.action.set(action);
  }

  confirmMove(): Promise<void> {
    const a = this.action()!;
    return a === 'disburse' ? this.post('disburse', this.move, 'Loan paid out') : this.post('repayments', { ...this.move, settle: a === 'settle' }, 'Repayment recorded');
  }

  reject(): Promise<void> | void {
    const note = prompt('Why is it rejected?');
    if (note !== null) return this.post('reject', { note }, 'Rejected');
  }

  post(path: string, body: object, done: string): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/lending/applications/${this.id}/${path}`, body));
      this.action.set(null);
      this.toast.success(done);
    });
  }

  reverse(path: string, question: string): Promise<void> | void {
    if (confirm(question)) return this.post(path, { date: today() }, 'Done');
  }

  remove(v: View): Promise<void> | void {
    if (!confirm(`Delete ${v.application.number}?`)) return;
    return this.run(async () => {
      await firstValueFrom(this.http.delete(`/api/lending/applications/${this.id}`));
      await this.router.navigateByUrl('/lending/applications');
    }, false);
  }

  paper(v: View): void {
    const a = v.application;
    this.sheet.set({
      title: 'Loan schedule', number: a.number, party: ['Borrower', a.client],
      facts: [['Product', a.product], ['Amount', `${a.currencyCode} ${money(a.amount)}`], ['Interest', `${a.interestRate}% ${this.words(a.rateFrequency)}, ${this.words(a.method)}`], ['Disbursed', a.disbursedDate ?? '']],
      headings: ['Due', 'Principal', 'Interest', 'Payment'],
      rows: v.schedule.map(r => [r.due, money(r.principal), money(r.interest), money(r.principal + r.interest)]),
      totals: [['Total to repay', `${a.currencyCode} ${money(v.schedule.reduce((n, r) => n + r.principal + r.interest, 0))}`]],
      notes: a.penaltyRate ? 'Penalties apply to instalments paid late.' : null, signature: 'Borrower',
    });
  }

  receiptSheet(v: View, r: Receipt): void {
    const a = v.application;
    this.sheet.set({
      title: 'Repayment receipt', number: r.receipt, party: ['Received from', a.client],
      facts: [['Date', r.date], ['Loan', a.number], ['Reference', r.reference ?? ''], ['Status', r.status === 'CANCELLED' ? 'CANCELLED' : '']],
      headings: ['Applied to', 'Amount'], rows: [['Principal', money(r.principal)], ['Interest', money(r.interest)], ['Penalty', money(r.penalty)]],
      totals: [['Total received', `${a.currencyCode} ${money(r.amount)}`]], signature: 'Received by',
    });
  }

  private async load(): Promise<void> {
    try {
      this.view.set(await firstValueFrom(this.http.get<View>(`/api/lending/applications/${this.id}`)));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  private async run(work: () => Promise<unknown>, reload = true): Promise<void> {
    this.busy.set(true);
    try {
      await work();
      if (reload) await this.load();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
