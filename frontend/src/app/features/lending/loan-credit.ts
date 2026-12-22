import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, EventEmitter, inject, Input, OnInit, Output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';
import { LoanActivity } from './loan-activity';
import { LoanField } from './loan-field';
import { LoanReview } from './loan-review';

type Tab = 'cover' | 'appraisal' | 'field' | 'review' | 'agreement' | 'activity';
const today = () => new Date().toLocaleDateString('en-CA');

/**
 * The credit file of one loan: what the pledged security would fetch, the five Cs scored by the loan officer and checked on the ground by the field officer,
 * and the agreement that is sent and signed before the money is paid out through the channel the client asked for.
 */
@Component({
  selector: 'app-loan-credit',
  imports: [FormsModule, DecimalPipe, RouterLink, LoanField, LoanReview, LoanActivity],
  template: `
    <section class="section">
      <div class="mb-3 flex flex-wrap items-center gap-2" role="tablist">
        @for (t of tabs; track t[0]) { <button type="button" [class]="tab() === t[0] ? 'btn' : 'btn-light'" (click)="show(t[0])">{{ t[1] }}</button> }
        @if (stage()) { <span class="ml-auto badge" [class]="stageClass()">{{ stageText() }}</span> }
      </div>

      @if (tab() === 'cover') {
        @if (cover(); as c) {
          <div class="mb-3 rounded-lg border px-4 py-3" [class.border-emerald-400]="c.verdict === 'COVERED'" [class.border-red-300]="c.verdict === 'SHORT'" [class.border-slate-300]="c.verdict === 'NONE'">
            <div class="font-semibold">{{ c.verdict === 'COVERED' ? 'The security covers the loan' : c.verdict === 'SHORT' ? 'The security is not enough' : 'No security pledged' }}</div>
            <p class="text-sm">{{ c.message }}</p>
          </div>
          <div class="mb-3 grid gap-3 sm:grid-cols-5">
            <div class="card"><div class="text-xs text-slate-500">Market value</div><div class="text-lg font-bold tabular-nums">{{ c.marketValue | number: '1.2-2' }}</div></div>
            <div class="card"><div class="text-xs text-slate-500">If sold (after discounts)</div><div class="text-lg font-bold tabular-nums">{{ c.recoverable | number: '1.2-2' }}</div></div>
            <div class="card"><div class="text-xs text-slate-500">To be repaid</div><div class="text-lg font-bold tabular-nums">{{ c.repayable | number: '1.2-2' }}</div></div>
            <div class="card"><div class="text-xs text-slate-500">Cover ({{ c.requiredPct | number: '1.0-0' }}% wanted)</div><div class="text-lg font-bold" [class.text-red-600]="c.verdict === 'SHORT'">{{ c.coveragePct | number: '1.0-1' }}%</div></div>
            <div class="card"><div class="text-xs text-slate-500">Short by</div><div class="text-lg font-bold tabular-nums">{{ c.shortfall | number: '1.2-2' }}</div></div>
          </div>
        }
        <h3 class="mb-1 font-semibold">The client's security: tick what is pledged to this loan</h3>
        <div class="overflow-x-auto"><table class="w-full text-left text-sm"><thead class="text-slate-500"><tr><th class="p-2"></th><th class="p-2">What</th><th class="p-2 text-right">Value</th><th class="p-2 text-right">Discount</th><th class="p-2 text-right">If sold</th><th class="p-2">Owner</th><th class="p-2">Valued</th></tr></thead>
          <tbody>@for (x of own(); track x.id) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="p-2"><input type="checkbox" [checked]="chosen().has(x.id)" [disabled]="!editable()" [attr.aria-label]="'Pledge ' + x.description" (change)="toggle(x.id)" /></td>
            <td class="p-2">{{ x.description }}<div class="text-xs text-slate-500">{{ x.collateralType }} {{ x.reference }} {{ x.conditionNote }}</div></td><td class="p-2 text-right tabular-nums">{{ x.currencyCode }} {{ x.value | number: '1.2-2' }}</td>
            <td class="p-2 text-right">{{ x.discountPct | number: '1.0-1' }}%</td><td class="p-2 text-right font-medium tabular-nums">{{ x.recoverable | number: '1.2-2' }}</td><td class="p-2">{{ x.ownerName }}</td><td class="p-2">{{ x.valuedOn }}</td></tr> }
            @empty { <tr><td colspan="7" class="p-4 text-center text-slate-400">The client has no security on file yet. Add it below.</td></tr> }</tbody></table></div>
        @if (editable() && can('LON.APPLICATION.EDIT')) { <button class="btn mt-2" [disabled]="busy()" (click)="pledge()">Save what is pledged</button> }
        @if (can('LON.CLIENT.EDIT') && editable()) {
          <details class="mt-4"><summary class="cursor-pointer font-semibold">Add security for this client</summary>
            <form class="mt-2 grid gap-3 sm:grid-cols-4" (ngSubmit)="addSecurity()">
              <label><span class="label">Kind</span><select class="input" name="ctype" [(ngModel)]="sec.collateralType" (ngModelChange)="usual($event)">@for (t of types(); track t.id) { <option [value]="t.id">{{ t.name }}</option> }</select></label>
              <label class="sm:col-span-2"><span class="label">Description (make, model, size…)</span><input class="input" name="cdesc" [(ngModel)]="sec.description" required maxlength="250" /></label>
              <label><span class="label">Registration or serial</span><input class="input" name="cref" [(ngModel)]="sec.reference" maxlength="80" /></label>
              <label><span class="label">Market value ({{ currency() }})</span><input type="number" step="any" min="0" class="input" name="cvalue" [(ngModel)]="sec.value" required /></label>
              <label><span class="label">Discount % for a forced sale</span><input type="number" step="any" min="0" max="100" class="input" name="cdisc" [(ngModel)]="sec.discountPct" /></label>
              <label><span class="label">Owner</span><input class="input" name="cowner" [(ngModel)]="sec.ownerName" maxlength="150" /></label>
              <label><span class="label">Condition</span><input class="input" name="ccond" [(ngModel)]="sec.conditionNote" maxlength="200" /></label>
              <div class="sm:col-span-4"><button class="btn-light">Add and pledge it</button><span class="hint ml-2">The discount starts at the usual one for that kind and can be changed. Recoverable value is market value less the discount.</span></div>
            </form></details>
        }
        <h3 class="mb-1 mt-4 font-semibold">Guarantors</h3>
        @for (g of guarantors(); track g.id) { <div class="flex flex-wrap items-center gap-2 border-t border-slate-100 py-1 text-sm dark:border-slate-800"><span class="mr-auto">{{ g.firstName }} {{ g.surname }} · {{ g.phone }} · {{ g.address }}</span>
          <span class="badge" [class.badge-green]="g.verified" [class.badge-amber]="!g.verified">{{ g.verified ? 'checked ' + g.verifiedOn + ' (' + g.verifyMethod + ')' : 'not checked' }}</span></div> }
        @empty { <p class="text-sm text-slate-500">No guarantor on file.</p> }
        @if (guarantors().length) { <a class="mt-1 inline-block text-sm underline" [routerLink]="['/lending/clients', clientId]">Check guarantors in the client file</a> }
      }

      @if (tab() === 'appraisal') {
        @if (ap(); as a) {
          <div class="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 px-4 py-3 dark:border-slate-700">
            <div class="text-3xl font-bold">{{ weighted() === null ? 'n/a' : (weighted() | number: '1.0-1') + '%' }}</div>
            <div class="mr-auto"><div class="font-semibold">{{ gradeOf()?.grade ? 'Grade ' + gradeOf()?.grade + ': ' + gradeOf()?.risk + ' risk' : 'Not scored yet' }}</div>
              <div class="text-sm" [class.text-red-600]="gradeOf()?.decision === 'DECLINE'">{{ gradeOf()?.decision === 'DECLINE' ? 'Below the lowest score the lender will consider.' : gradeOf() ? 'Within the range the lender considers.' : 'Score the five Cs to see the grade.' }}</div></div>
            <div class="text-sm text-slate-500">Prepared by {{ a.appraisal?.preparedBy ?? '—' }}@if (a.appraisal?.recommendedBy) { · recommended by {{ a.appraisal.recommendedBy }} }</div>
          </div>
          <form (ngSubmit)="saveAppraisal()" class="space-y-4">
            <fieldset class="grid gap-3 sm:grid-cols-4" [disabled]="!editable() || !can('LON.APPLICATION.EDIT')"><legend class="mb-1 font-semibold">The client's figures (per month)</legend>
              <label class="sm:col-span-2"><span class="label">Type of business</span><input class="input" name="biz" [(ngModel)]="f.businessType" /></label>
              <label><span class="label">Years in business</span><input type="number" step="any" min="0" class="input" name="yrs" [(ngModel)]="f.yearsInBusiness" /></label>
              <label><span class="label">Months assessed</span><input class="input" name="mon" [(ngModel)]="f.monthsAssessed" placeholder="July, August, September" maxlength="100" /></label>
              <label><span class="label">Date of business visit</span><input type="date" class="input" name="bvo" [(ngModel)]="f.businessVisitOn" /></label>
              <label><span class="label">Date of home visit</span><input type="date" class="input" name="hvo" [(ngModel)]="f.homeVisitOn" /></label>
              <label class="flex items-center gap-2 self-end"><input type="checkbox" name="bv" [(ngModel)]="f.businessVerified" /> Business seen</label>
              <label class="flex items-center gap-2 self-end"><input type="checkbox" name="hv" [(ngModel)]="f.homeVerified" /> Home seen</label>
              <label><span class="label">Monthly sales</span><input type="number" step="any" min="0" class="input" name="sales" [(ngModel)]="f.monthlySales" /></label>
              <label><span class="label">Less: purchases</span><input type="number" step="any" min="0" class="input" name="purch" [(ngModel)]="f.purchases" /></label>
              <label><span class="label">Less: operating costs</span><input type="number" step="any" min="0" class="input" name="opc" [(ngModel)]="f.operatingCosts" /></label>
              <label><span class="label">Other income (salary, rent)</span><input type="number" step="any" min="0" class="input" name="oth" [(ngModel)]="f.otherIncome" /></label>
              <label><span class="label">Household expenses</span><input type="number" step="any" min="0" class="input" name="hh" [(ngModel)]="f.householdExpenses" /></label>
              <label><span class="label">Other loan instalments</span><input type="number" step="any" min="0" class="input" name="oi" [(ngModel)]="f.otherInstalments" /></label>
              <div class="sm:col-span-2 self-end text-sm">Gross profit <b>{{ a.metrics.grossProfit | number: '1.2-2' }}</b> · net business profit <b>{{ a.metrics.netProfit | number: '1.2-2' }}</b> · surplus <b>{{ a.metrics.surplus | number: '1.2-2' }}</b></div>
              <div class="sm:col-span-4 font-medium">Balance sheet</div>
              <label><span class="label">Cash kept</span><input type="number" step="any" min="0" class="input" name="b1" [(ngModel)]="f.bsCash" /></label>
              <label><span class="label">Bank and mobile money</span><input type="number" step="any" min="0" class="input" name="b2" [(ngModel)]="f.bsBank" /></label>
              <label><span class="label">Business debtors</span><input type="number" step="any" min="0" class="input" name="b3" [(ngModel)]="f.bsBusinessDebtors" /></label>
              <label><span class="label">Other debtors</span><input type="number" step="any" min="0" class="input" name="b4" [(ngModel)]="f.bsOtherDebtors" /></label>
              <label><span class="label">Stock</span><input type="number" step="any" min="0" class="input" name="b5" [(ngModel)]="f.bsStock" /></label>
              <label><span class="label">Business fixed assets</span><input type="number" step="any" min="0" class="input" name="b6" [(ngModel)]="f.bsBusinessFixed" /></label>
              <label><span class="label">Household fixed assets</span><input type="number" step="any" min="0" class="input" name="b7" [(ngModel)]="f.bsHouseholdFixed" /></label>
              <span></span>
              <label><span class="label">Business creditors</span><input type="number" step="any" min="0" class="input" name="b8" [(ngModel)]="f.bsBusinessCreditors" /></label>
              <label><span class="label">Other creditors</span><input type="number" step="any" min="0" class="input" name="b9" [(ngModel)]="f.bsOtherCreditors" /></label>
              <label><span class="label">Long term liabilities</span><input type="number" step="any" min="0" class="input" name="b10" [(ngModel)]="f.bsLongTerm" /></label>
              <div class="self-end text-sm">Assets <b>{{ a.metrics.totalAssets | number: '1.2-2' }}</b> · capital <b>{{ a.metrics.capital | number: '1.2-2' }}</b></div>
              <label><span class="label">Guarantor's monthly net income</span><input type="number" step="any" min="0" class="input" name="gi" [(ngModel)]="f.guarantorIncome" /></label>
              <label><span class="label">Guarantor's monthly debt payments</span><input type="number" step="any" min="0" class="input" name="gd" [(ngModel)]="f.guarantorDebt" /></label>
              <label class="sm:col-span-2"><span class="label">What is the business's competitive advantage?</span><input class="input" name="adv" [(ngModel)]="f.competitiveAdvantage" maxlength="500" /></label>
              <label class="sm:col-span-4"><span class="label">Where the figures came from</span><input class="input" name="capn" [(ngModel)]="f.capacityNote" maxlength="1000" /></label>
            </fieldset>

            @for (sec of sections; track sec.key) {
              <fieldset class="rounded-lg border border-slate-200 p-3 dark:border-slate-700" [disabled]="!editable() || !can('LON.APPLICATION.EDIT')">
                <legend class="px-1 font-semibold">{{ sec.title }} <span class="ml-2 rounded bg-slate-100 px-2 py-0.5 text-sm dark:bg-slate-800">{{ secScore(sec.key) === null ? 'not complete' : (secScore(sec.key) | number: '1.0-1') + '%' }}</span></legend>
                <p class="mb-2 text-sm text-slate-500">{{ sec.help }}</p>
                @if (ratios(sec.key).length) {
                  <div class="mb-3 flex flex-wrap gap-x-6 gap-y-1 rounded bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/60">
                    @for (r of ratios(sec.key); track r[0]) { <span>{{ r[0] }} <b>{{ r[1] }}</b></span> }
                  </div>
                }
                @if (sec.key === 'CHARACTER') {
                  <div class="mb-3 grid gap-3 sm:grid-cols-3">
                    <label><span class="label">Credit bureau report</span><input class="input" name="bur" [(ngModel)]="f.bureauReport" placeholder="FCB: good" maxlength="300" /></label>
                    <label><span class="label">Credit register</span><input class="input" name="reg" [(ngModel)]="f.creditRegister" placeholder="Nil" maxlength="300" /></label>
                    <label><span class="label">Trade references</span><input class="input" name="ref" [(ngModel)]="f.tradeReferences" maxlength="500" /></label>
                    <label class="sm:col-span-3"><span class="label">People called: name, number and what they said (customers, employees, family, suppliers, guarantor)</span><input class="input" name="rc" [(ngModel)]="f.referencesCalled" maxlength="1000" /></label>
                    <label><span class="label">Rejected guarantors (names)</span><input class="input" name="rg" [(ngModel)]="f.rejectedGuarantors" maxlength="300" /></label>
                    <label><span class="label">Referred by (client)</span><input class="input" name="rb" [(ngModel)]="f.referredBy" maxlength="150" /></label>
                    <label><span class="label">Last landlord or supplier (if recently changed)</span><input class="input" name="ll" [(ngModel)]="f.lastLandlord" maxlength="300" /></label>
                  </div>
                }
                <div class="space-y-3">
                  @for (k of criteriaOf(sec.key); track k.id) {
                    @if (k.heading) { <div class="pt-1 text-sm font-semibold text-slate-600 dark:text-slate-300">{{ k.heading }}</div> }
                    <div class="rounded border border-slate-100 p-2 dark:border-slate-800">
                      <div class="flex flex-wrap items-start gap-3">
                        <div class="min-w-0 flex-1"><b>{{ k.code }}</b> {{ k.question }} <span class="text-xs text-slate-500">(weight {{ k.weight | number: '1.0-1' }}%)</span></div>
                        @if (k.auto !== null) {
                          <span class="rounded bg-blue-50 px-2 py-1 text-sm text-blue-800 dark:bg-blue-950 dark:text-blue-200">Worked out from the figures: <b>{{ k.auto }}</b></span>
                        } @else {
                          <select class="input w-44" [name]="'r' + k.id" [ngModel]="rate[k.id] ?? null" (ngModelChange)="rate[k.id] = $event">
                            <option [ngValue]="null">Not rated</option>
                            <option [ngValue]="5">5 Strong</option><option [ngValue]="4">4 Strong</option><option [ngValue]="3">3 Meets requirements</option><option [ngValue]="2">2 Weak</option><option [ngValue]="1">1 Weak</option>
                          </select>
                        }
                      </div>
                      <div class="mt-1 grid gap-2 text-xs text-slate-600 sm:grid-cols-3 dark:text-slate-400">
                        <div><b class="text-green-700 dark:text-green-400">Strong (4 or 5)</b> {{ k.strongText }}</div>
                        <div><b class="text-amber-700 dark:text-amber-400">Meets (3)</b> {{ k.meetsText }}</div>
                        <div><b class="text-red-700 dark:text-red-400">Weak (1 or 2)</b> {{ k.weakText }}</div>
                      </div>
                    </div>
                  }
                </div>
                @if (sec.key === 'COLLATERAL') {
                  <p class="mt-2 text-sm">{{ a.cover.message }}</p>
                  <label class="mt-2 block"><span class="label">Field officer's notes</span><input class="input" name="fn" [(ngModel)]="f.fieldNote" maxlength="1000" /></label>
                  <label class="mt-2 block"><span class="label">Location of the visit (GPS or landmark)</span><input class="input" name="gps" [(ngModel)]="f.locationGps" maxlength="60" /></label>
                }
              </fieldset>
            }
            <fieldset class="grid gap-3 sm:grid-cols-3" [disabled]="!editable() || !can('LON.APPLICATION.EDIT')"><legend class="mb-1 font-semibold">Who looks after the loan</legend>
              <label><span class="label">Loan officer</span><select class="input" name="lo" [(ngModel)]="officer" [disabled]="true"><option [ngValue]="null">Not set</option>@for (o of officers(); track o.id) { <option [ngValue]="o.id">{{ o.name }}</option> }</select></label>
              <label><span class="label">Field officer</span><select class="input" name="fo" [ngModel]="fieldOfficer" (ngModelChange)="setFieldOfficer($event)"><option [ngValue]="null">Not set</option>@for (o of officers(); track o.id) { <option [ngValue]="o.id">{{ o.name }}</option> }</select></label>
            </fieldset>
            @if (editable() && can('LON.APPLICATION.EDIT')) { <div><button class="btn" [disabled]="busy()">Save the appraisal</button><span class="hint ml-2">Saving also works out the ratings that come from the figures.</span></div> }
          </form>
          <div class="mt-4 rounded-lg border border-slate-200 p-3 dark:border-slate-700"><h3 class="mb-1 font-semibold">Recommendation</h3>
            @if (a.appraisal?.recommendedBy) { <p class="text-sm">Recommended by <b>{{ a.appraisal.recommendedBy }}</b> on {{ a.appraisal.recommendedOn }}: {{ a.appraisal.recommendedAmount | number: '1.2-2' }} over {{ a.appraisal.recommendedTenor }} instalments. {{ a.appraisal.recommendation }}</p> }
            @if (editable() && can('LON.APPLICATION.EDIT') && a.appraisal) {
              <form class="mt-2 grid gap-3 sm:grid-cols-4" (ngSubmit)="recommend()"><label><span class="label">Amount to lend</span><input type="number" step="any" min="0" class="input" name="ra" [(ngModel)]="rec.amount" required /></label>
                <label><span class="label">Instalments</span><input type="number" min="1" class="input" name="rt" [(ngModel)]="rec.tenor" required /></label>
                <label class="sm:col-span-2"><span class="label">Recommendation</span><input class="input" name="rn" [(ngModel)]="rec.note" required maxlength="1000" /></label>
                <div class="sm:col-span-4"><button class="btn-light" [disabled]="busy()">Put my name to the appraisal</button><span class="hint ml-2">It must be someone other than the loan officer who prepared it, usually the field officer or a supervisor.</span></div></form>
            }
          </div>
        }
      }

      @if (tab() === 'field') { <app-loan-field [id]="id" [editable]="editable()" /> }
      @if (tab() === 'review') { <app-loan-review [id]="id" (changed)="changed.emit()" /> }
      @if (tab() === 'activity') { <app-loan-activity [id]="id" /> }

      @if (tab() === 'agreement') {
        @if (ag(); as g) {
          <div class="mb-4 grid gap-3 sm:grid-cols-3">
            <div class="card"><div class="text-xs text-slate-500">1. Approved</div><div class="font-semibold">{{ status === 'PENDING' ? 'Waiting for approval' : 'Yes' }}</div></div>
            <div class="card"><div class="text-xs text-slate-500">2. Agreement sent to the client</div><div class="font-semibold">{{ g.agreement ? 'Sent ' + g.agreement.sentOn + ' (' + g.agreement.sentVia + ')' : 'Not yet' }}</div></div>
            <div class="card"><div class="text-xs text-slate-500">3. Signed</div><div class="font-semibold">{{ g.agreement?.status === 'SIGNED' ? 'Signed ' + g.agreement.signedOn + ' by ' + g.agreement.signedBy : 'Not yet' }}</div></div>
          </div>
          @if (g.required && g.agreement?.status !== 'SIGNED' && status === 'APPROVED') { <p class="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-800">Disbursement is pending: the money is paid out only after the agreement is signed.</p> }
          <h3 class="mb-1 font-semibold">How the client wants to be paid</h3>
          <form class="mb-4 grid gap-3 sm:grid-cols-3" (ngSubmit)="savePayout()"><label><span class="label">Channel</span><select class="input" name="pm" [(ngModel)]="payout.paymentMethodId">@for (m of methods(); track m.id) { <option [ngValue]="m.id">{{ m.name }}</option> }</select></label>
            <label class="sm:col-span-2"><span class="label">Where to send it (EcoCash number, bank account, Mukuru name and ID)</span><input class="input" name="pd" [(ngModel)]="payout.details" maxlength="300" /></label>
            @if (can('LON.DISBURSE.POST') || can('LON.APPLICATION.EDIT')) { <div class="sm:col-span-3"><button class="btn-light" [disabled]="busy() || !payout.paymentMethodId">Save the channel</button></div> }</form>
          @if (g.unverifiedGuarantors > 0) { <p class="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-800">{{ g.unverifiedGuarantors }} of {{ g.guarantors }} guarantor(s) have not been checked. Check each one in the client file before the agreement goes out.</p> }
          <div class="mb-3 flex flex-wrap gap-2"><button class="btn-light" (click)="printAgreement()">Print the agreement</button>
            @if (status === 'APPROVED' && can('LON.DISBURSE.POST')) { <label class="flex items-center gap-1 text-sm"><input type="checkbox" name="inf" [(ngModel)]="send.inform" /> SMS the client</label>
              <input class="input !w-44" name="via" [(ngModel)]="send.via" placeholder="How: in person, WhatsApp…" aria-label="How it was sent" />
              <button class="btn" [disabled]="busy()" (click)="sendAgreement()">{{ g.agreement ? 'Send again' : 'Send to the client' }}</button> }
            @if (g.agreement?.hasCopy) { <button class="btn-light" (click)="openCopy()">Open the signed copy</button> }</div>
          @if (status === 'APPROVED' && g.agreement && g.agreement.status !== 'SIGNED' && can('LON.DISBURSE.POST')) {
            <form class="grid gap-3 sm:grid-cols-4 rounded-lg border border-slate-200 p-3 dark:border-slate-700" (ngSubmit)="recordSigned()"><strong class="sm:col-span-4">The client has signed</strong>
              <label><span class="label">Date signed</span><input type="date" class="input" name="sd" [(ngModel)]="signed.signedOn" required /></label>
              <label><span class="label">Signed by</span><input class="input" name="sb" [(ngModel)]="signed.signedBy" required /></label>
              <label><span class="label">Witness</span><input class="input" name="sw" [(ngModel)]="signed.witness" /></label>
              <label><span class="label">Scanned copy (PDF, JPG, PNG)</span><input type="file" class="input" name="sf" accept=".pdf,image/*" (change)="pick($event)" /></label>
              <div class="sm:col-span-4"><button class="btn" [disabled]="busy()">Record the signing</button></div></form>
          }
          @if (status === 'APPROVED' && g.agreement?.status === 'SIGNED') { <p class="mt-3 rounded-lg border border-emerald-400 px-3 py-2">Signed. The money can now be paid out through {{ g.payout?.method }}: use <b>Disburse</b> at the top.</p> }
        }
      }
    </section>
  `,
})
export class LoanCredit implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);
  @Input({ required: true }) id!: number;
  @Input({ required: true }) clientId!: number;
  @Input({ required: true }) status!: string;
  @Output() changed = new EventEmitter<void>();

  readonly tabs: [Tab, string][] = [['cover', 'Security and cover'], ['appraisal', '5 Cs appraisal'], ['field', 'Field photos'], ['review', 'Credit review'], ['agreement', 'Agreement and payout'], ['activity', 'Activity']];
  readonly tab = signal<Tab>('cover');
  readonly cover = signal<any>(null);
  readonly own = signal<any[]>([]);
  readonly guarantors = signal<any[]>([]);
  readonly chosen = signal<Set<number>>(new Set());
  readonly types = signal<{ id: string; name: string; discountPct: number }[]>([]);
  readonly ap = signal<any>(null);
  readonly ag = signal<any>(null);
  readonly officers = signal<{ id: number; name: string }[]>([]);
  readonly methods = signal<{ id: number; name: string }[]>([]);
  readonly busy = signal(false);
  readonly currency = signal('USD');
  f: any = {};
  rec = { amount: null as number | null, tenor: null as number | null, note: '' };
  officer: number | null = null;
  fieldOfficer: number | null = null;
  payout: { paymentMethodId: number | null; details: string } = { paymentMethodId: null, details: '' };
  send = { via: '', inform: true };
  signed = { signedOn: today(), signedBy: '', witness: '' };
  file: File | null = null;
  sec: any = { collateralType: '', description: '', reference: '', value: null, discountPct: null, ownerName: '', conditionNote: '' };

  async ngOnInit(): Promise<void> {
    await this.run(async () => {
      this.types.set(await firstValueFrom(this.http.get<any[]>('/api/lending/collateral-types/options')));
      this.sec.collateralType = this.types()[0]?.id ?? '';
      this.sec.discountPct = this.types()[0]?.discountPct ?? null;
      this.officers.set(await firstValueFrom(this.http.get<any[]>('/api/lending/risk/officers')));
      this.methods.set((await firstValueFrom(this.http.get<any>('/api/lending/options'))).paymentMethods);
      await this.loadCover();
    });
  }

  can(p: string): boolean {
    return this.session.can(p);
  }

  editable(): boolean {
    return !['DISBURSED', 'CLOSED', 'WRITTEN_OFF'].includes(this.status);
  }

  stage(): string {
    return this.ag()?.stage ?? '';
  }

  stageText(): string {
    return ({ APPROVED_NO_AGREEMENT: 'Approved: agreement not sent', AWAITING_SIGNATURE: 'Disbursement pending: awaiting signature', READY_TO_PAY: 'Signed: ready to pay out' } as Record<string, string>)[this.stage()] ?? '';
  }

  stageClass(): string {
    return this.stage() === 'READY_TO_PAY' ? 'badge-green' : 'badge-amber';
  }

  async show(t: Tab): Promise<void> {
    this.tab.set(t);
    await this.run(async () => (t === 'cover' ? this.loadCover() : t === 'appraisal' ? this.loadAppraisal() : t === 'agreement' ? this.loadAgreement() : undefined));
  }

  private async loadCover(): Promise<void> {
    const file = await firstValueFrom(this.http.get<any>(`/api/lending/clients/${this.clientId}`));
    this.own.set(file.collateral);
    this.guarantors.set(file.guarantors);
    this.cover.set(await firstValueFrom(this.http.get<any>(`/api/lending/applications/${this.id}/cover`)));
    this.currency.set(this.cover().currency);
    this.chosen.set(new Set<number>(this.cover().items.map((i: any) => i.id)));
    if (['APPROVED', 'DISBURSED'].includes(this.status)) await this.loadAgreement();
  }

  toggle(id: number): void {
    const s = new Set(this.chosen());
    if (s.has(id)) s.delete(id); else s.add(id);
    this.chosen.set(s);
  }

  pledge(): void {
    void this.run(async () => {
      this.cover.set(await firstValueFrom(this.http.put<any>(`/api/lending/applications/${this.id}/pledges`, { collateralIds: [...this.chosen()] })));
      this.toast.success('Saved');
    });
  }

  usual(name: string): void {
    this.sec.discountPct = this.types().find(t => t.id === name)?.discountPct ?? null;
  }

  addSecurity(): void {
    void this.run(async () => {
      await firstValueFrom(this.http.post(`/api/lending/clients/${this.clientId}/collateral`, { ...this.sec, currencyCode: this.currency() }));
      const file = await firstValueFrom(this.http.get<any>(`/api/lending/clients/${this.clientId}`));
      const added = file.collateral.at(-1);
      this.own.set(file.collateral);
      this.chosen.set(new Set([...this.chosen(), added.id]));
      this.cover.set(await firstValueFrom(this.http.put<any>(`/api/lending/applications/${this.id}/pledges`, { collateralIds: [...this.chosen()] })));
      this.sec = { ...this.sec, description: '', reference: '', value: null, ownerName: '', conditionNote: '' };
      this.toast.success('Added and pledged');
    });
  }

  // ---- the appraisal

  private async loadAppraisal(): Promise<void> {
    const a = await firstValueFrom(this.http.get<any>(`/api/lending/applications/${this.id}/appraisal`));
    this.ap.set(a);
    this.f = { ...(a.appraisal ?? {}) };
    this.rate = Object.fromEntries(a.criteria.map((k: any) => [k.id, k.rating]));
    this.officer = a.officerId;
    this.fieldOfficer = a.fieldOfficerId;
    this.rec = { amount: a.appraisal?.recommendedAmount ?? a.loan.amount, tenor: a.appraisal?.recommendedTenor ?? a.loan.instalments, note: '' };
  }

  readonly sections = [
    { key: 'CAPACITY', title: '1. Capacity and cash flow', help: 'Measures the client\'s ability to repay: does the business generate enough cash to repay the loan?' },
    { key: 'CHARACTER', title: '2. Character and commitment', help: 'The personal integrity of the client and the guarantor: will the client repay even in bad times?' },
    { key: 'CONDITIONS', title: '3. Competition and conditions', help: 'Is the business sound, and will the loan make it more competitive?' },
    { key: 'CAPITAL', title: '4. Capital and cash', help: 'How much the client has put into the business: enough to do everything to stop it failing?' },
    { key: 'COLLATERAL', title: '5. Collateral', help: 'Is there another way to be repaid if the main source fails?' },
  ];
  rate: Record<number, number | null> = {};

  criteriaOf(section: string): any[] {
    return (this.ap()?.criteria ?? []).filter((k: any) => k.section === section);
  }

  private effective(k: any): number | null {
    return k.auto ?? this.rate[k.id] ?? null;
  }

  /** The C's score as a percent, from the ratings on the screen: each rating out of 5, weighted inside the C. Null until every criterion is rated. */
  secScore(section: string): number | null {
    const list = this.criteriaOf(section);
    let total = 0, weights = 0;
    for (const k of list) {
      const r = this.effective(k);
      if (r === null) return null;
      total += r * k.weight;
      weights += k.weight;
    }
    return list.length && weights ? Math.round((total / weights / 5) * 10000) / 100 : null;
  }

  private pct(v: any): string {
    return v === null || v === undefined ? 'n/a' : (+v).toFixed(1) + '%';
  }

  /** The ratios that go with each C, worked out by the server from the figures when the appraisal is saved. */
  ratios(section: string): [string, string][] {
    const m = this.ap()?.metrics;
    if (!m) return [];
    const money = (v: any) => (+v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    switch (section) {
      case 'CAPACITY': return [['Monthly instalment', money(m.monthlyInstalment)], ['Monthly surplus', money(m.surplus)], ['Instalment as % of surplus', this.pct(m.coveragePct)], ['Without other income', this.pct(m.coverageWithoutOtherIncomePct)]];
      case 'CONDITIONS': return [['Gross profit margin', this.pct(m.grossMarginPct)], ['Stock turnover', this.pct(m.stockTurnoverPct)], ['Cost of the loan per month', this.pct(m.loanCostPerMonthPct)], ['Return on the loan', m.returnOnLoan === null ? 'n/a' : String(m.returnOnLoan)]];
      case 'CAPITAL': return [['Loan as % of capital', this.pct(m.loanToCapitalPct)], ['Surplus to household expenses', m.surplusToHousehold === null ? 'n/a' : m.surplusToHousehold + ' times']];
      case 'COLLATERAL': return [['Security recovers, % of the loan', this.pct(m.securityCoverOfLoanPct)], ['Instalment as % of guarantor income', this.pct(m.guarantorCoveragePct)]];
      default: return [];
    }
  }

  weighted(): number | null {
    const a = this.ap();
    if (!a) return null;
    let total = 0, weights = 0;
    for (const w of a.scorecard) {
      const s = this.secScore(w.criterion);
      if (s === null) return null;
      total += s * w.weight;
      weights += w.weight;
    }
    return weights ? Math.round((total * 100) / weights) / 100 : null;
  }

  gradeOf(): { grade: string; risk: string; decision: string } | null {
    const w = this.weighted();
    return w === null ? null : this.ap().grades.find((g: any) => g.minScore <= w) ?? null;
  }

  saveAppraisal(): void {
    void this.run(async () => {
      const keys = ['businessType', 'yearsInBusiness', 'monthlySales', 'purchases', 'operatingCosts', 'otherIncome', 'householdExpenses', 'otherInstalments', 'capacityNote', 'bureauReport', 'creditRegister', 'tradeReferences',
        'monthsAssessed', 'businessVisitOn', 'homeVisitOn', 'competitiveAdvantage', 'bsCash', 'bsBank', 'bsBusinessDebtors', 'bsOtherDebtors', 'bsStock', 'bsBusinessFixed', 'bsHouseholdFixed', 'bsBusinessCreditors', 'bsOtherCreditors',
        'bsLongTerm', 'guarantorIncome', 'guarantorDebt', 'rejectedGuarantors', 'referredBy', 'lastLandlord', 'referencesCalled', 'businessVerified', 'homeVerified', 'fieldNote', 'locationGps'];
      const body: any = {};
      for (const k of keys) body[k] = this.f[k] ?? null;
      const ratings: Record<number, number | null> = {};
      for (const k of this.ap().criteria) if (k.auto === null) ratings[k.id] = this.rate[k.id] ?? null;
      body.ratings = ratings;
      this.ap.set(await firstValueFrom(this.http.put<any>(`/api/lending/applications/${this.id}/appraisal`, body)));
      this.f = { ...(this.ap().appraisal ?? {}) };
      this.rate = Object.fromEntries(this.ap().criteria.map((k: any) => [k.id, k.rating]));
      this.toast.success('Appraisal saved');
    });
  }

  setFieldOfficer(id: number | null): void {
    this.fieldOfficer = id;
    if (id) void this.run(async () => { await firstValueFrom(this.http.put(`/api/lending/applications/${this.id}/field-officer`, { officerId: id })); this.toast.success('Field officer set'); });
  }

  recommend(): void {
    void this.run(async () => {
      this.ap.set(await firstValueFrom(this.http.post<any>(`/api/lending/applications/${this.id}/appraisal/recommend`, { amount: this.rec.amount, tenor: this.rec.tenor, note: this.rec.note })));
      this.toast.success('Recommendation recorded');
    });
  }

  // ---- the agreement and the payout channel

  private async loadAgreement(): Promise<void> {
    this.ag.set(await firstValueFrom(this.http.get<any>(`/api/lending/applications/${this.id}/agreement`)));
    const p = this.ag().payout;
    this.payout = { paymentMethodId: p.methodId ?? this.methods()[0]?.id ?? null, details: p.details ?? '' };
    this.signed.signedBy = this.signed.signedBy || '';
  }

  savePayout(): void {
    void this.run(async () => {
      await firstValueFrom(this.http.put(`/api/lending/applications/${this.id}/payout`, this.payout));
      await this.loadAgreement();
      this.toast.success('Channel saved');
      this.changed.emit();
    });
  }

  sendAgreement(): void {
    void this.run(async () => {
      this.ag.set(await firstValueFrom(this.http.post<any>(`/api/lending/applications/${this.id}/agreement/send`, this.send)));
      this.toast.success('Agreement sent: disbursement is pending the signature');
      this.changed.emit();
    });
  }

  pick(e: Event): void {
    this.file = (e.target as HTMLInputElement).files?.[0] ?? null;
  }

  recordSigned(): void {
    void this.run(async () => {
      const form = new FormData();
      form.set('signedOn', this.signed.signedOn);
      form.set('signedBy', this.signed.signedBy);
      if (this.signed.witness) form.set('witness', this.signed.witness);
      if (this.file) form.set('file', this.file);
      this.ag.set(await firstValueFrom(this.http.post<any>(`/api/lending/applications/${this.id}/agreement/signed`, form)));
      this.toast.success('Signing recorded: the money can be paid out');
      this.changed.emit();
    });
  }

  printAgreement(): void {
    void this.run(async () => {
      const html = await firstValueFrom(this.http.get(`/api/lending/applications/${this.id}/agreement/document`, { responseType: 'text' }));
      const w = window.open('', '_blank');
      if (!w) throw new Error('Allow pop-ups for this site to print');
      w.document.write(html);
      w.document.close();
    });
  }

  openCopy(): void {
    void this.run(async () => {
      const blob = await firstValueFrom(this.http.get(`/api/lending/applications/${this.id}/agreement/signed-copy`, { responseType: 'blob' }));
      window.open(URL.createObjectURL(blob), '_blank');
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
