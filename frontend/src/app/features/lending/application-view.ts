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
import { LoanCredit } from './loan-credit';
import { LoanJourney } from './loan-journey';
import { Compare, Effective, LoanWorkings, WorkRow, WorkStep } from './loan-workings';

interface Row { id: number; no: number; due: string; principal: number; interest: number; principalPaid: number; interestPaid: number; interestWaived: number; penaltyCharged: number; penaltyPaid: number }
interface Receipt { id: number; receipt: string; date: string; amount: number; principal: number; interest: number; penalty: number; reference: string | null; status: string; paymentMethod: string | null }
interface View {
  application: any; advanceHeld: number; agreementStatus: string | null; policy: { advancePolicy: string; earlyFeePct: number; requireAgreement: boolean }; officers: { payoutMethodId: number | null; payoutDetails: string | null };
  payout: { paymentMethod: string | null; reference: string | null; paidTo: string | null }; schedule: Row[]; repayments: Receipt[]; needsApproval: boolean; reschedules: number; groupId: number | null; referral: string | null;
  position: { principal: number; interest: number; penalty: number; arrears: number; daysInArrears: number; settlement: number; nextDue: string | null } | null;
}

/** A loan from application to the last repayment. */
@Component({
  imports: [FormsModule, FormHead, DecimalPipe, RouterLink, Sheet, LoanWorkings, LoanCredit, LoanJourney],
  template: `
    @if (view(); as v) {
      <div class="mx-auto max-w-5xl space-y-4">
        <app-form-head icon="cash" [title]="v.application.number" [subtitle]="v.application.client + ' · ' + v.application.product" back="/lending/applications" backLabel="Back to applications" />
        <section class="section flex flex-wrap items-center gap-3">
          <span class="badge" [class]="badge[v.application.status]">{{ v.application.status === 'APPROVED' && v.policy.requireAgreement ? (v.agreementStatus === 'SIGNED' ? 'APPROVED: SIGNED, READY TO PAY' : v.agreementStatus ? 'DISBURSEMENT PENDING: AWAITING SIGNATURE' : 'APPROVED: AGREEMENT TO SEND') : v.application.status }}</span>
          @if (v.payout?.paymentMethod) { <span class="text-sm text-slate-500">Paid out by {{ v.payout.paymentMethod }}{{ v.payout.reference ? ', reference ' + v.payout.reference : '' }}{{ v.payout.paidTo ? ', to ' + v.payout.paidTo : '' }}</span> }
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
            @if (v.policy.advancePolicy !== 'HOLD') { <button class="btn-light" (click)="begin('settle', v)">Settle early</button> }
            <button class="btn" (click)="begin('repay', v)">Record repayment</button>
          }
          @if (v.application.status === 'DISBURSED' && can('LON.RISK.POST')) {
            <button class="btn-light" (click)="writeOff()">Write off</button>
            <button class="btn-light" (click)="claim()">Insurance claim</button>
          }
          @if (v.application.status === 'APPROVED' && can('LON.DISBURSE.POST') && can('LON.REPAYMENT.CREATE')) { <button class="btn-light" (click)="openTopUp()">Pay out and settle an earlier loan</button> }
          @if (v.application.status === 'WRITTEN_OFF' && can('LON.RISK.POST')) { <button class="btn" (click)="begin('recover', v)">Record recovery</button> }
          @if (['PENDING', 'APPROVED'].includes(v.application.status) && can('LON.APPLICATION.SUBMIT')) { <button class="btn-light" (click)="refer()">Refer to head office</button> }
          @if (v.application.status === 'REFERRED' && can('LON.LIMIT.APPROVE')) {
            <button class="btn-light" (click)="headOffice('reject')">Head office rejects</button><button class="btn" (click)="headOffice('approve')">Head office approves</button>
          }
          @if (v.application.status === 'DISBURSED' && can('LON.APPLICATION.POST')) {
            <button class="btn-light" (click)="openPanel('reschedule')">Reschedule</button>
            <button class="btn-light" (click)="waive()">Waive penalties</button>
            @if (v.reschedules) { <button class="btn-light" (click)="undoReschedule()">Undo last reschedule</button> }
          }
          @if (['PENDING', 'SUBMITTED', 'REFERRED', 'APPROVED', 'DISBURSED'].includes(v.application.status) && can('LON.LIMIT.APPROVE')) { <button class="btn-light" (click)="openPanel('transfer')">Move to another branch</button> }
        </section>
        @if (v.referral) { <p class="section text-amber-800">Waiting for head office: {{ v.referral }}</p> }
        <app-loan-journey [id]="v.application.id" [status]="v.application.status" [stamp]="v" (changed)="reload()" />
        <app-loan-credit [id]="v.application.id" [clientId]="v.application.clientId" [status]="v.application.status" (changed)="reload()" />
        @if (can('LON.GROUP.VIEW') && groups().length && can('LON.APPLICATION.EDIT')) {
          <section class="section flex flex-wrap items-center gap-2">
            <span class="label !mb-0">Borrower group</span>
            <select class="input !w-64" name="group" [ngModel]="v.groupId" (ngModelChange)="setGroup($event)"><option [ngValue]="null">None</option>@for (g of groups(); track g.id) { <option [ngValue]="g.id">{{ g.name }}</option> }</select>
            <span class="hint">The borrower must be a member of the group.</span>
          </section>
        }
        @if (panel() === 'reschedule') {
          <section class="section">
            <h2>Reschedule what is still owed</h2>
            <div class="grid gap-4 md:grid-cols-4">
              <label><span class="label">New instalments</span><input type="number" min="1" max="600" class="input" name="rn" [(ngModel)]="resched.instalments" /></label>
              <label><span class="label">First due date</span><input type="date" class="input" name="rd" [(ngModel)]="resched.firstDueDate" /></label>
              <label><span class="label">New interest rate % (blank keeps it)</span><input type="number" step="any" min="0" class="input" name="rr" [(ngModel)]="resched.interestRate" /></label>
              <label><span class="label">Repayments</span>
                <select class="input" name="rf" [(ngModel)]="resched.repaymentFrequency"><option [ngValue]="null">As before</option><option value="WEEKLY">Weekly</option><option value="FORTNIGHTLY">Every two weeks</option><option value="MONTHLY">Monthly</option></select></label>
              <label class="md:col-span-3"><span class="label">Why *</span><input class="input" name="rw" [(ngModel)]="resched.reason" maxlength="250" /></label>
              <label class="flex items-center gap-2 pt-6"><input type="checkbox" name="rp" [(ngModel)]="resched.waivePenalties" /> Waive the penalties owing</label>
            </div>
            <p class="hint">The principal still owed is spread over the new instalments. Interest already due, and penalties unless waived, go on the first one. The old instalments are closed and can be brought back with <b>Undo last reschedule</b> until a repayment is taken. The number of reschedules a loan may have is set under Lending limits.</p>
            <div class="mt-4 flex flex-wrap gap-2"><button class="btn-light" [disabled]="busy() || !resched.firstDueDate" (click)="previewReschedule()">Show the calculation</button><button class="btn" [disabled]="busy() || !resched.reason.trim() || !resched.firstDueDate" (click)="submitReschedule()">Reschedule</button><button class="btn-light" (click)="panel.set(null)">Cancel</button></div>
          </section>
        }
        @if (look(); as l) {
          <section class="section">
            <h2>What is rescheduled</h2>
            <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div class="card"><div class="text-xs text-slate-500">Principal still owed (spread over the new instalments)</div><div class="mt-1 text-xl font-bold tabular-nums">{{ l.principal | number: '1.2-2' }}</div></div>
              <div class="card"><div class="text-xs text-slate-500">Interest already due, put on the first instalment</div><div class="mt-1 text-xl font-bold tabular-nums">{{ l.carriedInterest | number: '1.2-2' }}</div></div>
              <div class="card"><div class="text-xs text-slate-500">Penalties: {{ l.penalty | number: '1.2-2' }} owing, {{ l.waivedPenalty | number: '1.2-2' }} waived</div><div class="mt-1 text-xl font-bold tabular-nums">{{ l.carriedPenalty | number: '1.2-2' }}</div></div>
              <div class="card"><div class="text-xs text-slate-500">First new instalment, with all that is carried</div><div class="mt-1 text-xl font-bold tabular-nums">{{ l.firstInstalmentWithCarried | number: '1.2-2' }}</div></div>
            </div>
            <p class="hint">The new interest on the rescheduled principal is {{ l.newInterest | number: '1.2-2' }} ({{ l.instalments }} instalments at {{ l.rate }}%, {{ l.method === 'FLAT' ? 'flat' : 'reducing balance' }}).</p>
          </section>
          <app-loan-workings [workings]="l.workings" [rules]="l.rules" [comparison]="l.comparison" [schedule]="l.schedule" [method]="l.method" />
        }

        @if (panel() === 'topup') {
          <section class="section">
            <h2>Pay out and settle an earlier loan</h2>
            @if (refinance().length) {
              <div class="grid gap-4 md:grid-cols-3">
                <label><span class="label">Earlier loan to settle *</span><select class="input" name="old" [(ngModel)]="topup.oldId">@for (o of refinance(); track o.id) { <option [ngValue]="o.id">{{ o.number }} · owes {{ o.settlement | number: '1.2-2' }}</option> }</select></label>
                <label><span class="label">Bank or cash account *</span><select class="input" name="topacc" [(ngModel)]="topup.accountId">@for (x of options()?.accounts; track x.id) { <option [ngValue]="x.id">{{ x.name }}</option> }</select></label>
                <label><span class="label">Date</span><input type="date" class="input" name="topdate" [(ngModel)]="topup.date" /></label>
              </div>
              <p class="hint">The earlier loan is settled early from the new loan's money; the client receives the rest, less the fee and any insurance premium.</p>
              <div class="mt-4 flex gap-2"><button class="btn" [disabled]="busy() || !topup.oldId || !topup.accountId" (click)="submitTopUp()">Settle and pay out</button><button class="btn-light" (click)="panel.set(null)">Cancel</button></div>
            } @else { <p class="text-slate-500">This client has no running loan in this branch in the same currency.</p><button class="btn-light mt-2" (click)="panel.set(null)">Close</button> }
          </section>
        }
        @if (panel() === 'transfer') {
          <section class="section">
            <h2>Move to another branch</h2>
            <div class="grid gap-4 md:grid-cols-4">
              <label><span class="label">Branch *</span><select class="input" name="tb" [(ngModel)]="move2.branchId">@for (b of otherBranches(v.application.branchId); track b.id) { <option [ngValue]="b.id">{{ b.name }}</option> }</select></label>
              <label><span class="label">Date</span><input type="date" class="input" name="td" [(ngModel)]="move2.date" /></label>
              <label class="md:col-span-2"><span class="label">Note</span><input class="input" name="tn" [(ngModel)]="move2.note" maxlength="250" /></label>
            </div>
            <p class="hint">Use the all-branches view. The loan and what is owed on it move in the books; the two branches settle through the inter-branch clearing account.</p>
            <div class="mt-4 flex gap-2"><button class="btn" [disabled]="busy() || !move2.branchId" (click)="submitTransfer()">Move</button><button class="btn-light" (click)="panel.set(null)">Cancel</button></div>
          </section>
        }

        @if (action(); as a) {
          <section class="section">
            <h2>{{ a === 'disburse' ? 'Pay out the loan' : a === 'repay' ? 'Record a repayment' : a === 'recover' ? 'Record money recovered' : 'Settle early' }}</h2>
            <div class="grid gap-4 md:grid-cols-4">
              <label><span class="label">Date</span><input type="date" class="input" name="date" [(ngModel)]="move.date" /></label>
              @if (a !== 'recover' && options()?.paymentMethods?.length) {
                <label><span class="label">Payment method</span>
                  <select class="input" name="paymentMethodId" [ngModel]="move.paymentMethodId" (ngModelChange)="chooseMethod($event)"><option [ngValue]="null">Choose…</option>@for (m of options()?.paymentMethods; track m.id) { <option [ngValue]="m.id">{{ m.name }}</option> }</select></label>
              }
              <label class="md:col-span-2"><span class="label">Bank or cash account *</span>
                <select class="input" name="accountId" [(ngModel)]="move.accountId">@for (x of options()?.accounts; track x.id) { <option [ngValue]="x.id">{{ x.name }}</option> }</select></label>
              @if (v.application.currencyCode !== options()?.baseCurrency) {
                <label><span class="label">Exchange rate</span><input type="number" step="any" class="input" name="exchangeRate" [(ngModel)]="move.exchangeRate" placeholder="From rates" /></label>
              }
              @if (a === 'disburse') {
                <label><span class="label">Reference</span><input class="input" name="reference" [(ngModel)]="move.reference" maxlength="60" placeholder="EcoCash or transfer reference" /></label>
                <label><span class="label">Paid to</span><input class="input" name="paidTo" [(ngModel)]="move.paidTo" maxlength="100" placeholder="EcoCash number or account" /></label>
              }
              @if (a !== 'disburse') {
                <label><span class="label">Amount received</span><input type="number" step="any" min="0" class="input" name="amount" [(ngModel)]="move.amount" [disabled]="a === 'settle'" /></label>
                <label><span class="label">Reference</span><input class="input" name="reference" [(ngModel)]="move.reference" maxlength="60" /></label>
              }
            </div>
            <p class="hint">
              @if (a === 'disburse') { The client receives {{ v.application.currencyCode }} {{ v.application.amount - v.application.feeAmount | number: '1.2-2' }} after the processing fee. }
              @else if (a === 'repay' && v.policy.advancePolicy === 'HOLD') { What is due now is applied to the oldest instalment first: penalty, then interest, then principal. Money paid before an instalment is due is kept in a holding account and moved onto the loan on its due date@if (v.policy.earlyFeePct > 0) { ; a charge of {{ v.policy.earlyFeePct }}% is taken on the part that is more than the next instalment }. }
              @else if (a === 'repay') { Pays the oldest instalment first: penalty, then interest, then principal. Part payments are fine. }
              @else if (a === 'recover') { Money received from the client after the loan was written off. It is recorded as income, not as a repayment. }
              @else { Today's settlement figure. Interest not yet due is forgiven. }
            </p>
            <div class="mt-4 flex gap-2"><button class="btn" [disabled]="busy()" (click)="confirmMove()">Post</button><button class="btn-light" (click)="action.set(null)">Cancel</button></div>
          </section>
        }

        @if (v.advanceHeld > 0) { <p class="section text-sky-800">{{ v.application.currencyCode }} {{ v.advanceHeld | number: '1.2-2' }} paid ahead of time is held for this loan. It is moved onto the instalments as they fall due.</p> }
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
              <thead class="grid-head"><tr><th class="p-2">Receipt</th><th class="p-2">Date</th><th class="p-2">Method</th><th class="p-2 text-right">Amount</th><th class="p-2 text-right">Principal</th><th class="p-2 text-right">Interest</th><th class="p-2 text-right">Penalty</th><th class="p-2">Status</th><th class="p-2"></th></tr></thead>
              <tbody>
                @for (r of v.repayments; track r.id) {
                  <tr class="border-b border-slate-100 dark:border-slate-800">
                    <td class="p-2 font-medium">{{ r.receipt }}</td><td class="p-2">{{ r.date }}</td><td class="p-2">{{ r.paymentMethod }}</td><td class="p-2 text-right">{{ r.amount | number: '1.2-2' }}</td>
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
  readonly action = signal<'disburse' | 'repay' | 'settle' | 'recover' | null>(null);
  readonly busy = signal(false);
  readonly sheet = signal<SheetData | null>(null);
  readonly panel = signal<'reschedule' | 'transfer' | 'topup' | null>(null);
  readonly refinance = signal<{ id: number; number: string; principal: number; settlement: number }[]>([]);
  topup = { oldId: null as number | null, accountId: null as number | null, date: today() };
  readonly groups = signal<{ id: number; name: string }[]>([]);
  readonly look = signal<{ method: string; principal: number; carriedInterest: number; penalty: number; waivedPenalty: number; carriedPenalty: number; rate: number; instalments: number; newInterest: number; firstInstalmentWithCarried: number; schedule: WorkRow[]; workings: WorkStep[]; rules: WorkStep[]; comparison: Compare[]; effective: Effective } | null>(null);
  resched = { instalments: 6, firstDueDate: '', interestRate: null as number | null, repaymentFrequency: null as string | null, waivePenalties: false, reason: '' };
  move2 = { branchId: null as number | null, date: today(), note: '' };
  move = { date: today(), accountId: null as number | null, paymentMethodId: null as number | null, paidTo: '', exchangeRate: null as number | null, amount: null as number | null, reference: '' };

  async ngOnInit(): Promise<void> {
    await this.load();
    if (this.can('LON.GROUP.VIEW')) {
      try {
        this.groups.set(await firstValueFrom(this.http.get<{ id: number; name: string }[]>('/api/lending/groups')));
      } catch { /* the group list is optional */ }
    }
    try {
      this.options.set(await firstValueFrom(this.http.get<LendingOptions>('/api/lending/options')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  otherBranches(current: number): { id: number; name: string }[] {
    const me = this.session.me();
    return me?.companies.find(c => c.id === me.companyId)?.branches.filter(b => b.id !== current) ?? [];
  }

  async openTopUp(): Promise<void> {
    await this.run(async () => {
      this.refinance.set(await firstValueFrom(this.http.get<{ id: number; number: string; principal: number; settlement: number }[]>(`/api/lending/applications/${this.id}/refinanceable`)));
      this.topup = { oldId: this.refinance()[0]?.id ?? null, accountId: null, date: today() };
      this.action.set(null);
      this.panel.set('topup');
    }, false);
  }

  submitTopUp(): Promise<void> {
    return this.post('top-up', this.topup, 'Earlier loan settled and the new loan paid out');
  }

  claim(): Promise<void> | void {
    const note = prompt('The insurer covers this loan (for example the borrower has died). What happened?');
    if (note !== null) return this.post('insurance-claim', { date: today(), note }, 'Claim recorded');
  }

  openPanel(which: 'reschedule' | 'transfer'): void {
    this.action.set(null);
    this.look.set(null);
    this.panel.set(which);
  }

  refer(): Promise<void> | void {
    const note = prompt('Anything head office should know about this loan?');
    if (note !== null) return this.post('refer', { note }, 'Sent to head office');
  }

  headOffice(decision: 'approve' | 'reject'): Promise<void> | void {
    const note = prompt(decision === 'approve' ? 'Note for the branch (optional)' : 'Why is it rejected?');
    if (note !== null) return this.post('head-office/' + decision, { note }, decision === 'approve' ? 'Approved by head office' : 'Rejected by head office');
  }

  waive(): Promise<void> | void {
    const note = prompt('Waive every penalty owing on this loan? Why?');
    if (note !== null) return this.post('waive-penalties', { note }, 'Penalties waived');
  }

  undoReschedule(): Promise<void> | void {
    if (confirm('Put the schedule back as it was before the last reschedule?')) return this.post('undo-reschedule', {}, 'Reschedule undone');
  }

  async previewReschedule(): Promise<void> {
    this.busy.set(true);
    try {
      const { reason: _reason, ...body } = this.resched;
      this.look.set(await firstValueFrom(this.http.post<NonNullable<ReturnType<typeof this.look>>>(`/api/lending/applications/${this.view()?.application.id}/reschedule/preview`, body)));
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }

  submitReschedule(): Promise<void> {
    return this.post('reschedule', this.resched, 'Rescheduled');
  }

  submitTransfer(): Promise<void> {
    return this.post('transfer', this.move2, 'Loan moved');
  }

  setGroup(groupId: number | null): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.put(`/api/lending/applications/${this.id}/group`, { groupId }));
      this.toast.success('Saved');
    });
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

  begin(action: 'disburse' | 'repay' | 'settle' | 'recover', v: View): void {
    const next = v.schedule.find(r => this.owing(r) > 0);
    this.move = { date: today(), accountId: null, paymentMethodId: null, paidTo: '', exchangeRate: null, reference: '',
      amount: action === 'settle' ? v.position!.settlement : action === 'repay' && next ? this.owing(next) : null };
    if (action === 'disburse' && v.officers.payoutMethodId) {
      // the channel the client asked for
      this.chooseMethod(v.officers.payoutMethodId);
      this.move.paidTo = v.officers.payoutDetails ?? '';
    }
    if (action === 'recover') this.move.amount = null;
    this.action.set(action);
  }

  /** Choosing a payment method fills in the account it usually goes through, which can still be changed. */
  chooseMethod(id: number | null): void {
    this.move.paymentMethodId = id;
    const account = this.options()?.paymentMethods.find(m => m.id === id)?.accountId;
    if (account) this.move.accountId = account;
  }

  confirmMove(): Promise<void> {
    const a = this.action()!;
    if (a === 'recover') return this.post('recovery', this.move, 'Recovery recorded');
    if (a === 'disburse') return this.post('disburse', this.move, 'Loan paid out');
    if (a === 'repay') return this.repay();
    return this.post('repayments', { ...this.move, settle: true }, 'Repayment recorded');
  }

  /** A payment can be applied now, held until it falls due, or both: say which. */
  private repay(): Promise<void> {
    return this.run(async () => {
      const out = await firstValueFrom(this.http.post<Record<string, string>>(`/api/lending/applications/${this.id}/repayments`, { ...this.move, settle: false }));
      this.action.set(null);
      const held = Number(out['held'] ?? 0), fee = Number(out['fee'] ?? 0);
      this.toast.success(held > 0 ? `Recorded. ${held.toFixed(2)} paid ahead of time is held until it falls due${fee > 0 ? `; a charge of ${fee.toFixed(2)} was taken` : ''}` : 'Repayment recorded');
    });
  }

  reload(): Promise<void> {
    return this.load();
  }

  writeOff(): Promise<void> | void {
    const part = prompt('How much of the principal to write off? Leave blank to write off all that is owed. The loss is taken against the allowance.');
    if (part === null) return;
    const note = prompt('Why?');
    if (note !== null) return this.post('write-off', { date: today(), note, amount: part.trim() ? Number(part) : null }, 'Written off');
  }

  reject(): Promise<void> | void {
    const note = prompt('Why is it rejected?');
    if (note !== null) return this.post('reject', { note }, 'Rejected');
  }

  post(path: string, body: object, done: string): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/lending/applications/${this.id}/${path}`, body));
      this.action.set(null);
      this.panel.set(null);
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
      facts: [['Date', r.date], ['Loan', a.number], ['Paid by', r.paymentMethod ?? ''], ['Reference', r.reference ?? ''], ['Status', r.status === 'CANCELLED' ? 'CANCELLED' : '']],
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
