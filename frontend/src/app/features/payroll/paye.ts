import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';

interface PayeSetting { currencyCode: string; bonusExempt: number; airtimePct: number; furniturePct: number; loanRatePct: number; deductionCap: number;
  creditElderly: number; creditBlind: number; creditPhysical: number; creditMental: number; confirmedBy?: string | null }
interface VehicleRate { engineFrom: number; benefit: number }
interface LiborRate { termMonths: number; ratePct: number }
interface Employee { id: number; code: string; fullName: string; jobTitle: string | null; currencyCode: string; basicSalary: number }
interface PayeSetup { currencies: { id: string; name: string }[]; settings: (PayeSetting & { currencyCode: string })[]; vehicleRates: (VehicleRate & { currencyCode: string })[];
  liborRates: LiborRate[]; taxTables: { currencyCode: string; aidsLevy: number; confirmed: boolean }[]; employees: Employee[] }
interface Calc { bonusTaxable: number; airtimeTaxable: number; furnitureTaxable: number; loanBenefit: number; vehicleBenefit: number; gross: number; nssa: number;
  deductions: number; taxable: number; incomeTax: number; credits: number; taxAfterCredits: number; aidsLevy: number; totalTax: number; bracket: string | null }
interface Row { id?: number; employeeId: number; employeeCode: string; employeeName: string; jobTitle: string | null; nationalId: string | null; currencyCode: string;
  months?: number; grossIncome: number; deductions: number; nssaAmount: number; taxableIncome: number; incomeTax: number; credits: number; aidsLevy: number; totalTax: number;
  usdProportion?: number; interbankRate?: number }
interface Report { rows: Row[]; totals: Record<string, number> }
interface Period { period: string; employees: number; gross: number; tax: number }
type Tab = 'process' | 'month' | 'year' | 'rates';

const blank = () => ({ salary: 0, bonus: 0, accommodation: 0, vehicleEngine: 0, furniture: 0, schoolFees: 0, loan: 0, loanPurpose: 'private', loanInterestPct: 0,
  loanPeriod: 12, loanDays: 30, passage: 0, leavePay: 0, overtime: 0, airtime: 0, otherBenefit: 0, pension: 0, arrears: 0, retirementAnnuity: 0,
  professionalSubs: 0, tradeAssociations: 0, employmentCouncil: 0, nssaApplies: true, elderly: false, blind: false, physical: false, mental: false,
  medicalExpenses: 0, invalidAppliances: 0, medicalAid: 0, usdProportion: 100, interbankRate: 1 });
type FormData = ReturnType<typeof blank>;

@Component({
  imports: [FormsModule, FormHead, DecimalPipe, NgTemplateOutlet],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <div class="print:hidden"><app-form-head icon="cash" title="PAYE processing" subtitle="Work out each employee's PAYE for the month, then read it back as the monthly and yearly summaries" /></div>
      <div class="flex flex-wrap gap-2 print:hidden">
        @for (t of tabs; track t.id) { <button class="btn-light" [class.font-bold]="tab() === t.id" (click)="open(t.id)">{{ t.label }}</button> }
      </div>

      @if (setup(); as s) {
        @if (tab() === 'process') {
          <section class="section print:hidden">
            <div class="flex flex-wrap items-end gap-3">
              <label><span class="label">Pay date</span><input type="date" class="input" name="payDate" [ngModel]="payDate()" (ngModelChange)="setDate($event)" /></label>
              <label><span class="label">Currency</span><select class="input" name="cur" [ngModel]="currency()" (ngModelChange)="currency.set($event); loadMonth()">@for (c of s.currencies; track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select></label>
              <span class="pb-2 text-slate-500">Month {{ period() }}</span>
              @if (canCreate) { <button class="btn-light" (click)="carry()">Carry last month forward</button> }
            </div>
            <p class="hint mt-2">Carrying forward copies each employee's figures from the latest earlier month, takes the salary from the employee record and does not repeat bonuses.</p>
          </section>
          @if (!editing()) {
            <section class="section print:hidden">
              <h2>Employees</h2>
              <table class="w-full text-left">
                <thead><tr><th>Code</th><th>Name</th><th class="text-right">Basic salary</th><th class="text-right">PAYE this month</th><th></th></tr></thead>
                <tbody>
                  @for (e of s.employees; track e.id) {
                    <tr class="border-t border-slate-100 dark:border-slate-800">
                      <td>{{ e.code }}</td><td>{{ e.fullName }}</td><td class="text-right">{{ e.basicSalary | number: '1.2-2' }}</td>
                      <td class="text-right">@if (done(e.id); as d) { {{ d.totalTax | number: '1.2-2' }} } @else { <span class="badge badge-red">not processed</span> }</td>
                      <td class="space-x-2 text-right">
                        @if (canCreate) { <button class="btn-light" (click)="edit(e)">{{ done(e.id) ? 'Change' : 'Process' }}</button> }
                        @if (done(e.id); as d) { <button class="btn-light" (click)="payslip(d.id!)">Payslip</button> }
                      </td>
                    </tr>
                  } @empty { <tr><td colspan="5" class="py-3 text-slate-500">No employees yet. Add them under Employees.</td></tr> }
                </tbody>
              </table>
            </section>
          } @else {
            <div class="grid gap-4 lg:grid-cols-3 print:hidden">
              <form class="space-y-4 lg:col-span-2" (ngSubmit)="save()">
                <section class="section">
                  <h2>{{ editing()!.fullName }} <span class="text-slate-500">· {{ period() }} · {{ currency() }}</span></h2>
                  <h3 class="mb-1 mt-2 font-bold">Pay and benefits</h3>
                  <div class="grid gap-3 sm:grid-cols-3">
                    @for (n of earnings; track n.k) { <label><span class="label">{{ n.label }}</span><input type="number" step="any" class="input" [name]="n.k" [(ngModel)]="$any(f)[n.k]" (ngModelChange)="recalc()" /></label> }
                    <label><span class="label">Company car engine (cc)</span><input type="number" class="input" name="vehicleEngine" [(ngModel)]="f.vehicleEngine" (ngModelChange)="recalc()" /></label>
                  </div>
                  <h3 class="mb-1 mt-4 font-bold">Loan from the employer</h3>
                  <div class="grid gap-3 sm:grid-cols-5">
                    <label><span class="label">Loan amount</span><input type="number" step="any" class="input" name="loan" [(ngModel)]="f.loan" (ngModelChange)="recalc()" /></label>
                    <label><span class="label">Purpose</span><select class="input" name="loanPurpose" [(ngModel)]="f.loanPurpose" (ngModelChange)="recalc()"><option value="private">Private</option><option value="business">Business</option></select></label>
                    <label><span class="label">Interest % charged</span><input type="number" step="any" class="input" name="loanInterestPct" [(ngModel)]="f.loanInterestPct" (ngModelChange)="recalc()" /></label>
                    <label><span class="label">Term (months)</span><input type="number" class="input" name="loanPeriod" [(ngModel)]="f.loanPeriod" (ngModelChange)="recalc()" /></label>
                    <label><span class="label">Days outstanding</span><input type="number" class="input" name="loanDays" [(ngModel)]="f.loanDays" (ngModelChange)="recalc()" /></label>
                  </div>
                  <h3 class="mb-1 mt-4 font-bold">Deductions</h3>
                  <div class="grid gap-3 sm:grid-cols-3">
                    @for (n of deductionFields; track n.k) { <label><span class="label">{{ n.label }}</span><input type="number" step="any" class="input" [name]="n.k" [(ngModel)]="$any(f)[n.k]" (ngModelChange)="recalc()" /></label> }
                    <label class="flex items-center gap-2 pt-6"><input type="checkbox" name="nssaApplies" [(ngModel)]="f.nssaApplies" (ngModelChange)="recalc()" /> Pays NSSA</label>
                  </div>
                  <h3 class="mb-1 mt-4 font-bold">Tax credits</h3>
                  <div class="grid gap-3 sm:grid-cols-4">
                    <label class="flex items-center gap-2"><input type="checkbox" name="elderly" [(ngModel)]="f.elderly" (ngModelChange)="recalc()" /> Elderly</label>
                    <label class="flex items-center gap-2"><input type="checkbox" name="blind" [(ngModel)]="f.blind" (ngModelChange)="recalc()" /> Blind</label>
                    <label class="flex items-center gap-2"><input type="checkbox" name="physical" [(ngModel)]="f.physical" (ngModelChange)="recalc()" /> Physically disabled</label>
                    <label class="flex items-center gap-2"><input type="checkbox" name="mental" [(ngModel)]="f.mental" (ngModelChange)="recalc()" /> Mentally disabled</label>
                    <label><span class="label">Medical expenses credit</span><input type="number" step="any" class="input" name="medicalExpenses" [(ngModel)]="f.medicalExpenses" (ngModelChange)="recalc()" /></label>
                    <label><span class="label">Medical aid credit</span><input type="number" step="any" class="input" name="medicalAid" [(ngModel)]="f.medicalAid" (ngModelChange)="recalc()" /></label>
                    <label><span class="label">Invalid appliances credit</span><input type="number" step="any" class="input" name="invalidAppliances" [(ngModel)]="f.invalidAppliances" (ngModelChange)="recalc()" /></label>
                  </div>
                  <h3 class="mb-1 mt-4 font-bold">Paid in two currencies</h3>
                  <div class="grid gap-3 sm:grid-cols-3">
                    <label><span class="label">Share paid in USD %</span><input type="number" step="any" class="input" name="usdProportion" [(ngModel)]="f.usdProportion" /></label>
                    <label><span class="label">Interbank rate (to the local currency)</span><input type="number" step="any" class="input" name="interbankRate" [(ngModel)]="f.interbankRate" /></label>
                  </div>
                </section>
                <div class="flex gap-2"><button class="btn">Save PAYE</button><button type="button" class="btn-light" (click)="editing.set(null)">Cancel</button></div>
              </form>
              <aside class="section h-fit lg:sticky lg:top-4">
                <h2>Working</h2>
                @if (calc(); as c) {
                  <dl class="space-y-1">
                    @for (r of sheet(c); track r.k) { <div class="flex justify-between" [class.font-bold]="r.bold"><dt>{{ r.k }}</dt><dd>{{ r.v | number: '1.2-2' }}</dd></div> }
                  </dl>
                  @if (c.bracket) { <p class="hint mt-2">Band: {{ c.bracket }}</p> }
                } @else { <p class="text-slate-500">{{ calcError() || 'Enter the figures to see the tax.' }}</p> }
              </aside>
            </div>
          }
        }

        @if (tab() === 'month') {
          <section class="section">
            <div class="mb-3 flex flex-wrap items-end gap-3 print:hidden">
              <label><span class="label">Month</span><select class="input" name="pm" [ngModel]="viewPeriod()" (ngModelChange)="loadMonthReport($event)">@for (p of periods(); track p.period) { <option [value]="p.period">{{ p.period }} · {{ p.employees }} employees</option> }</select></label>
              <button class="btn-light" (click)="print()">Print</button>
            </div>
            <h2>PAYE summary for {{ viewPeriod() }}</h2>
            <ng-container *ngTemplateOutlet="table" />
          </section>
        }
        @if (tab() === 'year') {
          <section class="section">
            <div class="mb-3 flex flex-wrap items-end gap-3 print:hidden">
              <label><span class="label">Year</span><input type="number" class="input" name="yr" [ngModel]="year()" (ngModelChange)="loadYear($event)" /></label>
              <button class="btn-light" (click)="print()">Print</button>
            </div>
            <h2>PAYE for the year {{ year() }}, by employee</h2>
            <ng-container *ngTemplateOutlet="table" />
          </section>
        }
        @if (tab() === 'rates') { <ng-container *ngTemplateOutlet="rates" /> }
      }

      @if (slip(); as p) {
        <section class="section">
          <div class="mb-3 flex justify-end gap-2 print:hidden"><button class="btn-light" (click)="print()">Print</button><button class="btn-light" (click)="slip.set(null)">Close</button></div>
          <h2 class="text-center text-lg font-bold">{{ p['companyName'] }} · PAYE payslip</h2>
          <p class="text-center text-slate-500">{{ p['period'] }} · paid {{ p['payDate'] }}</p>
          <p class="mt-3"><b>{{ p['employeeName'] }}</b> · {{ p['employeeCode'] }} {{ p['jobTitle'] ? '· ' + p['jobTitle'] : '' }}</p>
          <dl class="mt-3 grid gap-1 sm:grid-cols-2">
            @for (r of slipRows(p); track r.k) { <div class="flex justify-between border-b border-slate-100 py-1 dark:border-slate-800" [class.font-bold]="r.bold"><dt>{{ r.k }}</dt><dd>{{ r.v | number: '1.2-2' }}</dd></div> }
          </dl>
          @if (p['bracket']) { <p class="hint mt-2">Tax band: {{ p['bracket'] }}</p> }
        </section>
      }
    </div>

    <ng-template #table>
      @if (report(); as r) {
        <div class="overflow-x-auto"><table class="w-full text-left">
          <thead><tr><th>Employee</th><th>Cur</th>@if (tab() === 'year') { <th class="text-right">Months</th> }<th class="text-right">Gross</th><th class="text-right">Deductions</th><th class="text-right">Taxable</th><th class="text-right">Tax</th><th class="text-right">Credits</th><th class="text-right">AIDS levy</th><th class="text-right">PAYE due</th></tr></thead>
          <tbody>
            @for (x of r.rows; track x.employeeId) {
              <tr class="border-t border-slate-100 dark:border-slate-800"><td>{{ x.employeeName }}<div class="text-xs text-slate-500">{{ x.employeeCode }}</div></td><td>{{ x.currencyCode }}</td>
                @if (tab() === 'year') { <td class="text-right">{{ x.months }}</td> }
                <td class="text-right">{{ x.grossIncome | number: '1.2-2' }}</td><td class="text-right">{{ x.deductions | number: '1.2-2' }}</td><td class="text-right">{{ x.taxableIncome | number: '1.2-2' }}</td>
                <td class="text-right">{{ x.incomeTax | number: '1.2-2' }}</td><td class="text-right">{{ x.credits | number: '1.2-2' }}</td><td class="text-right">{{ x.aidsLevy | number: '1.2-2' }}</td><td class="text-right font-bold">{{ x.totalTax | number: '1.2-2' }}</td></tr>
            } @empty { <tr><td colspan="10" class="py-3 text-slate-500">Nothing processed for this {{ tab() === 'year' ? 'year' : 'month' }}.</td></tr> }
          </tbody>
          <tfoot><tr class="border-t-2 font-bold"><td>Total</td><td></td>@if (tab() === 'year') { <td></td> }<td class="text-right">{{ r.totals['grossIncome'] | number: '1.2-2' }}</td><td class="text-right">{{ r.totals['deductions'] | number: '1.2-2' }}</td><td class="text-right">{{ r.totals['taxableIncome'] | number: '1.2-2' }}</td><td class="text-right">{{ r.totals['incomeTax'] | number: '1.2-2' }}</td><td class="text-right">{{ r.totals['credits'] | number: '1.2-2' }}</td><td class="text-right">{{ r.totals['aidsLevy'] | number: '1.2-2' }}</td><td class="text-right">{{ r.totals['totalTax'] | number: '1.2-2' }}</td></tr></tfoot>
        </table></div>
      }
    </ng-template>

    <ng-template #rates>
      @if (setup(); as s) {
        <section class="section">
          <h2>PAYE rates</h2>
          <p class="hint mb-3">The tax bands, AIDS levy and NSSA rate are kept under Tax Tables &amp; Pay Items. These are the rates for benefits, deductions and credits. Nothing is calculated for a currency until its rates are confirmed.</p>
          <label class="mb-3 block max-w-xs"><span class="label">Currency</span><select class="input" name="rc" [ngModel]="rateCur()" (ngModelChange)="pickRates($event)">@for (c of s.currencies; track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select></label>
          @if (rate(); as r) {
            <form (ngSubmit)="saveRates()">
              <fieldset [disabled]="!canSetup" class="grid gap-3 sm:grid-cols-3">
                <label><span class="label">Bonus exempt from tax (up to)</span><input type="number" step="any" class="input" name="bonusExempt" [(ngModel)]="r.bonusExempt" /></label>
                <label><span class="label">Airtime taxed at %</span><input type="number" step="any" class="input" name="airtimePct" [(ngModel)]="r.airtimePct" /></label>
                <label><span class="label">Furniture benefit %</span><input type="number" step="any" class="input" name="furniturePct" [(ngModel)]="r.furniturePct" /></label>
                <label><span class="label">Official loan rate %</span><input type="number" step="any" class="input" name="loanRatePct" [(ngModel)]="r.loanRatePct" /></label>
                <label><span class="label">Pension + NSSA cap (0 = none)</span><input type="number" step="any" class="input" name="deductionCap" [(ngModel)]="r.deductionCap" /></label>
                <span></span>
                <label><span class="label">Elderly credit</span><input type="number" step="any" class="input" name="creditElderly" [(ngModel)]="r.creditElderly" /></label>
                <label><span class="label">Blind credit</span><input type="number" step="any" class="input" name="creditBlind" [(ngModel)]="r.creditBlind" /></label>
                <label><span class="label">Physically disabled credit</span><input type="number" step="any" class="input" name="creditPhysical" [(ngModel)]="r.creditPhysical" /></label>
                <label><span class="label">Mentally disabled credit</span><input type="number" step="any" class="input" name="creditMental" [(ngModel)]="r.creditMental" /></label>
              </fieldset>
              @if (canSetup) {
                <label class="mt-3 flex items-start gap-2 font-medium"><input type="checkbox" class="mt-1" name="confirmed" [(ngModel)]="confirmed" /> I have checked these rates against the current ZIMRA guidance.</label>
                <button class="btn mt-3">Save rates</button>
              }
            </form>
          }
        </section>
        <section class="section">
          <h2>Company car benefit</h2>
          <p class="hint mb-2">The monthly taxable benefit for an engine size and above, in {{ rateCur() }}. The largest engine size not above the car's is used.</p>
          @for (v of vehicles; track $index) {
            <div class="mb-1 flex gap-2"><label class="flex-1"><span class="label">Engine from (cc)</span><input type="number" class="input" [name]="'ef' + $index" [(ngModel)]="v.engineFrom" [disabled]="!canSetup" /></label>
              <label class="flex-1"><span class="label">Benefit</span><input type="number" step="any" class="input" [name]="'eb' + $index" [(ngModel)]="v.benefit" [disabled]="!canSetup" /></label></div>
          }
          @if (canSetup) { <button type="button" class="btn-light" (click)="vehicles.push({ engineFrom: 0, benefit: 0 })">Add size</button> <button type="button" class="btn" (click)="saveVehicles()">Save car benefits</button> }
        </section>
        <section class="section">
          <h2>Interbank (LIBOR) rates</h2>
          <p class="hint mb-2">Added to the official loan rate for private loans, by loan term: 1, 3, 6 or 12 months.</p>
          @for (l of libors; track $index) {
            <div class="mb-1 flex gap-2"><label class="flex-1"><span class="label">Term (months)</span><input type="number" class="input" [name]="'lt' + $index" [(ngModel)]="l.termMonths" [disabled]="!canSetup" /></label>
              <label class="flex-1"><span class="label">Rate %</span><input type="number" step="any" class="input" [name]="'lr' + $index" [(ngModel)]="l.ratePct" [disabled]="!canSetup" /></label></div>
          }
          @if (canSetup) { <button type="button" class="btn-light" (click)="libors.push({ termMonths: 1, ratePct: 0 })">Add term</button> <button type="button" class="btn" (click)="saveLibors()">Save interbank rates</button> }
        </section>
      }
    </ng-template>
  `,
})
export class Paye implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);
  readonly canCreate = this.session.can('PAY.PAYE.CREATE');
  readonly canSetup = this.session.can('PAY.SETUP.EDIT');
  readonly tabs: { id: Tab; label: string }[] = [{ id: 'process', label: 'Process PAYE' }, { id: 'month', label: 'Monthly summary' }, { id: 'year', label: 'Yearly summary' }, { id: 'rates', label: 'PAYE rates' }];
  readonly earnings = [
    { k: 'salary', label: 'Salary' }, { k: 'bonus', label: 'Bonus' }, { k: 'accommodation', label: 'Accommodation' }, { k: 'furniture', label: 'Furniture (value)' },
    { k: 'schoolFees', label: 'School fees' }, { k: 'passage', label: 'Passage' }, { k: 'leavePay', label: 'Leave pay' }, { k: 'overtime', label: 'Overtime' },
    { k: 'airtime', label: 'Airtime (value)' }, { k: 'otherBenefit', label: 'Other benefit' }];
  readonly deductionFields = [
    { k: 'pension', label: 'Pension' }, { k: 'arrears', label: 'Pension arrears' }, { k: 'retirementAnnuity', label: 'Retirement annuity fund' },
    { k: 'professionalSubs', label: 'Professional subscriptions' }, { k: 'tradeAssociations', label: 'Trade associations' }, { k: 'employmentCouncil', label: 'National employment council' }];

  readonly tab = signal<Tab>('process');
  readonly setup = signal<PayeSetup | null>(null);
  readonly payDate = signal(new Date().toISOString().slice(0, 10));
  readonly currency = signal('USD');
  readonly processed = signal<Row[]>([]);
  readonly editing = signal<Employee | null>(null);
  readonly calc = signal<Calc | null>(null);
  readonly calcError = signal('');
  readonly periods = signal<Period[]>([]);
  readonly viewPeriod = signal('');
  readonly year = signal(new Date().getFullYear());
  readonly report = signal<Report | null>(null);
  readonly slip = signal<Record<string, any> | null>(null);
  readonly rateCur = signal('USD');
  readonly rate = signal<PayeSetting | null>(null);
  f: FormData = blank();
  vehicles: VehicleRate[] = [];
  libors: LiborRate[] = [];
  confirmed = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  period = () => this.payDate().slice(0, 7);
  done = (employeeId: number): Row | undefined => this.processed().find(r => r.employeeId === employeeId);

  ngOnInit(): void {
    this.load();
  }

  open(t: Tab): void {
    this.tab.set(t);
    this.slip.set(null);
    if (t === 'month') { this.loadPeriods(); }
    if (t === 'year') { this.loadYear(this.year()); }
    if (t === 'rates') { this.pickRates(this.rateCur()); }
  }

  setDate(d: string): void {
    this.payDate.set(d);
    this.loadMonth();
  }

  async loadMonth(): Promise<void> {
    try {
      const r = await firstValueFrom(this.http.get<Report>('/api/payroll/paye/report', { params: { period: this.period() } }));
      this.processed.set(r.rows.filter(x => x.currencyCode === this.currency()));
    } catch (e) { this.toast.error(message(e)); }
  }

  edit(e: Employee): void {
    this.editing.set(e);
    this.slip.set(null);
    this.calc.set(null);
    this.calcError.set('');
    this.f = { ...blank(), salary: e.basicSalary };
    const saved = this.done(e.id);
    if (saved) {
      firstValueFrom(this.http.get<Record<string, any>>(`/api/payroll/paye/employee/${e.id}`, { params: { period: this.period() } })).then(r => {
        this.f = { ...blank(), ...Object.fromEntries(Object.entries(r).filter(([k]) => k in blank())), arrears: r['arrearsContribution'] ?? 0, employmentCouncil: r['employmentCouncil'] ?? 0 } as FormData;
        this.recalc();
      });
    } else { this.recalc(); }
  }

  recalc(): void {
    if (this.timer) { clearTimeout(this.timer); }
    this.timer = setTimeout(async () => {
      try {
        this.calc.set(await firstValueFrom(this.http.post<Calc>('/api/payroll/paye/calculate', this.body())));
        this.calcError.set('');
      } catch (e) {
        this.calc.set(null);
        this.calcError.set(message(e));
      }
    }, 250);
  }

  async save(): Promise<void> {
    try {
      await firstValueFrom(this.http.post('/api/payroll/paye/records', this.body()));
      this.toast.success('PAYE saved');
      this.editing.set(null);
      await this.loadMonth();
    } catch (e) { this.toast.error(message(e)); }
  }

  async carry(): Promise<void> {
    try {
      const r = await firstValueFrom(this.http.post<{ created: number; from: string }>('/api/payroll/paye/generate', { payDate: this.payDate(), currencyCode: this.currency() }));
      this.toast.success(`${r.created} employee(s) carried forward from ${r.from}`);
      await this.loadMonth();
    } catch (e) { this.toast.error(message(e)); }
  }

  async payslip(id: number): Promise<void> {
    try { this.slip.set(await firstValueFrom(this.http.get<Record<string, any>>(`/api/payroll/paye/records/${id}`))); } catch (e) { this.toast.error(message(e)); }
  }

  async loadPeriods(): Promise<void> {
    try {
      const p = await firstValueFrom(this.http.get<Period[]>('/api/payroll/paye/periods'));
      this.periods.set(p);
      await this.loadMonthReport(this.viewPeriod() || p[0]?.period || '');
    } catch (e) { this.toast.error(message(e)); }
  }

  async loadMonthReport(period: string): Promise<void> {
    this.viewPeriod.set(period);
    if (!period) { this.report.set({ rows: [], totals: {} }); return; }
    try { this.report.set(await firstValueFrom(this.http.get<Report>('/api/payroll/paye/report', { params: { period } }))); } catch (e) { this.toast.error(message(e)); }
  }

  async loadYear(y: number): Promise<void> {
    this.year.set(y);
    try { this.report.set(await firstValueFrom(this.http.get<Report>('/api/payroll/paye/report', { params: { year: y } }))); } catch (e) { this.toast.error(message(e)); }
  }

  pickRates(cur: string): void {
    this.rateCur.set(cur);
    const s = this.setup();
    const found = s?.settings.find(x => x.currencyCode === cur);
    this.rate.set(found ? { ...found } : { currencyCode: cur, bonusExempt: 0, airtimePct: 100, furniturePct: 0, loanRatePct: 0, deductionCap: 0, creditElderly: 0, creditBlind: 0, creditPhysical: 0, creditMental: 0 });
    this.vehicles = (s?.vehicleRates ?? []).filter(v => v.currencyCode === cur).map(v => ({ engineFrom: v.engineFrom, benefit: v.benefit }));
    this.libors = (s?.liborRates ?? []).map(l => ({ ...l }));
    this.confirmed = false;
  }

  async saveRates(): Promise<void> {
    try {
      await firstValueFrom(this.http.put('/api/payroll/paye/settings', { ...this.rate(), currencyCode: this.rateCur(), confirmed: this.confirmed }));
      this.toast.success(this.confirmed ? 'Saved and confirmed' : 'Saved, not yet confirmed');
      await this.load();
      this.pickRates(this.rateCur());
    } catch (e) { this.toast.error(message(e)); }
  }

  async saveVehicles(): Promise<void> {
    try {
      await firstValueFrom(this.http.put('/api/payroll/paye/vehicle-rates', { currencyCode: this.rateCur(), rates: this.vehicles }));
      this.toast.success('Car benefits saved');
      await this.load();
      this.pickRates(this.rateCur());
    } catch (e) { this.toast.error(message(e)); }
  }

  async saveLibors(): Promise<void> {
    try {
      await firstValueFrom(this.http.put('/api/payroll/paye/libor', this.libors));
      this.toast.success('Interbank rates saved');
      await this.load();
      this.pickRates(this.rateCur());
    } catch (e) { this.toast.error(message(e)); }
  }

  print(): void {
    window.print();
  }

  sheet(c: Calc): { k: string; v: number; bold?: boolean }[] {
    return [
      { k: 'Salary', v: this.f.salary }, { k: 'Taxable bonus', v: c.bonusTaxable }, { k: 'Airtime benefit', v: c.airtimeTaxable }, { k: 'Furniture benefit', v: c.furnitureTaxable },
      { k: 'Loan benefit', v: c.loanBenefit }, { k: 'Company car benefit', v: c.vehicleBenefit }, { k: 'Gross income', v: c.gross, bold: true },
      { k: 'NSSA', v: c.nssa }, { k: 'Total deductions', v: c.deductions }, { k: 'Taxable income', v: c.taxable, bold: true },
      { k: 'Income tax', v: c.incomeTax }, { k: 'Credits', v: c.credits }, { k: 'AIDS levy', v: c.aidsLevy }, { k: 'PAYE due', v: c.totalTax, bold: true }];
  }

  slipRows(p: Record<string, any>): { k: string; v: number; bold?: boolean }[] {
    return [
      { k: 'Salary', v: p['salary'] }, { k: 'Bonus', v: p['bonus'] }, { k: 'Gross income (with benefits)', v: p['grossIncome'], bold: true },
      { k: 'NSSA', v: p['nssaAmount'] }, { k: 'Total deductions', v: p['deductions'] }, { k: 'Taxable income', v: p['taxableIncome'], bold: true },
      { k: 'Income tax', v: p['incomeTax'] }, { k: 'Credits', v: p['credits'] }, { k: 'AIDS levy', v: p['aidsLevy'] }, { k: 'PAYE due', v: p['totalTax'], bold: true }];
  }

  private body(): Record<string, unknown> {
    return { ...this.f, employeeId: this.editing()?.id, payDate: this.payDate(), currencyCode: this.currency() };
  }

  private async load(): Promise<void> {
    try {
      const s = await firstValueFrom(this.http.get<PayeSetup>('/api/payroll/paye/setup'));
      this.setup.set(s);
      if (!s.currencies.some(c => c.id === this.currency())) { this.currency.set(s.currencies[0]?.id ?? 'USD'); this.rateCur.set(this.currency()); }
      await this.loadMonth();
    } catch (e) { this.toast.error(message(e)); }
  }
}
