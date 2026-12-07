import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';
import { today } from '../inventory/stock-documents';
import { CHOICES, LendingOptions, Product, Terms } from './common';

interface Client { id: number; code: string; fullName: string; nationalId: string }
interface Preview { fee: number; schedule: { no: number; due: string; principal: number; interest: number }[] }

@Component({
  imports: [FormsModule, FormHead, DecimalPipe, RouterLink],
  template: `
    <div class="mx-auto max-w-5xl space-y-4">
      <app-form-head icon="cash" [title]="id ? 'Edit application' : 'New application'" subtitle="Who is borrowing, how much and on what terms"
        back="/lending/applications" backLabel="Back to applications" />
      <form class="space-y-4" (ngSubmit)="save()" (change)="schedule()">
        @if (error()) { <div class="error" role="alert">{{ error() }}</div> }
        <section class="section">
          <h2><span class="mr-2 text-[var(--primary)]">01</span> Application details</h2>
          <div class="grid gap-4 md:grid-cols-3">
            <div><span class="label">Status</span><span class="badge badge-amber">PENDING</span></div>
            <div class="relative">
              <label><span class="label">Client *</span>
                <input class="input" name="clientSearch" [(ngModel)]="clientText" (ngModelChange)="findClients()" (focus)="findClients()" placeholder="Search approved clients…" autocomplete="off" /></label>
              @if (matches(); as m) {
                <ul class="card absolute z-10 mt-1 max-h-60 w-full overflow-auto !p-1">
                  @for (c of m; track c.id) { <li><button type="button" class="menu-item" (click)="choose(c)">{{ c.fullName }} <span class="text-slate-400">{{ c.code }} {{ c.nationalId }}</span></button></li> }
                  @empty { <li class="p-2 text-slate-500">No approved client matches. <a class="font-medium text-[var(--primary)]" routerLink="/lending/clients/new">Onboard one</a></li> }
                </ul>
              }
            </div>
            <label><span class="label">Product *</span>
              <select class="input" name="productId" [(ngModel)]="form.productId" (ngModelChange)="productChosen()">
                <option [ngValue]="null">Select loan product</option>
                @for (p of products(); track p.id) { <option [ngValue]="p.id">{{ p.name }} ({{ p.currencyCode }})</option> }
              </select></label>
            <label><span class="label">Loan amount *</span><input type="number" min="0" step="any" class="input" name="amount" [(ngModel)]="form.amount" />
              @if (product(); as p) { @if (p.minAmount || p.maxAmount) { <span class="hint">{{ p.minAmount ?? 0 | number }} to {{ p.maxAmount | number }}</span> } }</label>
            <label><span class="label">Processing fee type</span>
              <select class="input" name="feeType" [(ngModel)]="terms.feeType">@for (c of choices.feeType; track c[0]) { <option [value]="c[0]">{{ c[1] }}</option> }</select></label>
            <label><span class="label">Processing fee {{ terms.feeType === 'PERCENT' ? '%' : 'amount' }}</span><input type="number" min="0" step="any" class="input" name="feeValue" [(ngModel)]="terms.feeValue" />
              <span class="hint">Taken from the money paid out. Resolved fee: <b>{{ form.currencyCode }} {{ preview()?.fee ?? 0 | number: '1.2-2' }}</b></span></label>
            <label><span class="label">Currency</span><input class="input" name="currencyCode" [value]="form.currencyCode" disabled /></label>
            <label class="md:col-span-2"><span class="label">Purpose</span><input class="input" name="purpose" [(ngModel)]="form.purpose" maxlength="250" /></label>
            <label class="md:col-span-3"><span class="label">Notes</span><textarea class="input" rows="3" name="notes" [(ngModel)]="form.notes" maxlength="500"></textarea></label>
          </div>
        </section>

        <section class="section">
          <h2><span class="mr-2 text-[var(--primary)]">02</span> Terms &amp; schedule</h2>
          <p class="mb-4 text-slate-500">These come from the product and can be changed for this application. Flat interest is charged on the original amount and shared evenly; reducing balance gives equal payments with interest on what is still owed. Due dates on a non-working day or holiday move to the next working day.</p>
          <div class="grid gap-4 md:grid-cols-3">
            <label><span class="label">Interest rate (%)</span><input type="number" min="0" step="any" class="input" name="interestRate" [(ngModel)]="terms.interestRate" /></label>
            <label><span class="label">Interest rate frequency</span><select class="input" name="rateFrequency" [(ngModel)]="terms.rateFrequency">@for (c of choices.rateFrequency; track c[0]) { <option [value]="c[0]">{{ c[1] }}</option> }</select></label>
            <label><span class="label">Interest method</span><select class="input" name="method" [(ngModel)]="terms.method">@for (c of choices.method; track c[0]) { <option [value]="c[0]">{{ c[1] }}</option> }</select></label>
            <label><span class="label">Repayment frequency</span><select class="input" name="repaymentFrequency" [(ngModel)]="terms.repaymentFrequency">@for (c of choices.repaymentFrequency; track c[0]) { <option [value]="c[0]">{{ c[1] }}</option> }</select></label>
            <label><span class="label">Number of instalments *</span><input type="number" min="1" max="600" class="input" name="instalments" [(ngModel)]="terms.instalments" /></label>
            <label><span class="label">First due date *</span><input type="date" class="input" name="firstDueDate" [(ngModel)]="form.firstDueDate" /></label>
            <label><span class="label">Penalty type</span><select class="input" name="penaltyType" [(ngModel)]="terms.penaltyType">@for (c of choices.penaltyType; track c[0]) { <option [value]="c[0]">{{ c[1] }}</option> }</select></label>
            <label><span class="label">Penalty {{ terms.penaltyType === 'PERCENT' ? 'rate %' : 'amount' }}</span><input type="number" min="0" step="any" class="input" name="penaltyRate" [(ngModel)]="terms.penaltyRate" /></label>
            <label><span class="label">Penalty base</span><select class="input" name="penaltyBase" [(ngModel)]="terms.penaltyBase" [disabled]="terms.penaltyType === 'FIXED'">@for (c of choices.penaltyBase; track c[0]) { <option [value]="c[0]">{{ c[1] }}</option> }</select></label>
            <label><span class="label">Penalty frequency</span><select class="input" name="penaltyFrequency" [(ngModel)]="terms.penaltyFrequency">@for (c of choices.penaltyFrequency; track c[0]) { <option [value]="c[0]">{{ c[1] }}</option> }</select>
              <span class="hint">How often it is charged while an instalment stays unpaid.</span></label>
            <label><span class="label">Penalty grace (days)</span><input type="number" min="0" max="365" class="input" name="graceDays" [(ngModel)]="terms.graceDays" />
              <span class="hint">Working days after the due date before penalties start.</span></label>
          </div>
          <h3 class="mt-6 mb-2 text-base font-bold">Repayment schedule</h3>
          @if (preview(); as p) {
            <div class="max-h-80 overflow-auto">
              <table class="w-full text-left">
                <thead class="grid-head"><tr><th class="p-2">#</th><th class="p-2">Due</th><th class="p-2 text-right">Principal</th><th class="p-2 text-right">Interest</th><th class="p-2 text-right">Payment</th></tr></thead>
                <tbody>
                  @for (r of p.schedule; track r.no) {
                    <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ r.no }}</td><td class="p-2">{{ r.due }}</td><td class="p-2 text-right">{{ r.principal | number: '1.2-2' }}</td>
                      <td class="p-2 text-right">{{ r.interest | number: '1.2-2' }}</td><td class="p-2 text-right">{{ r.principal + r.interest | number: '1.2-2' }}</td></tr>
                  }
                </tbody>
              </table>
            </div>
            <p class="mt-2 text-right font-bold">Total interest {{ totalInterest() | number: '1.2-2' }} · total to repay {{ (form.amount ?? 0) + totalInterest() | number: '1.2-2' }}</p>
          } @else { <p class="text-slate-500">Enter the client, product, amount, instalments and first due date to see the schedule.</p> }
        </section>
        <div class="flex gap-2"><button class="btn" [disabled]="busy()">Save application</button><a class="btn-light" routerLink="/lending/applications">Cancel</a></div>
      </form>
    </div>
  `,
})
export class ApplicationForm implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly choices = CHOICES;
  readonly products = signal<Product[]>([]);
  readonly matches = signal<Client[] | null>(null);
  readonly preview = signal<Preview | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  id = 0;
  clientText = '';
  form = { clientId: null as number | null, productId: null as number | null, amount: null as number | null, currencyCode: '', purpose: '', notes: '', firstDueDate: nextMonth() };
  terms: Terms = { feeType: 'FIXED', feeValue: 0, interestRate: 0, rateFrequency: 'PER_ANNUM', method: 'FLAT', repaymentFrequency: 'MONTHLY', instalments: 1,
    penaltyType: 'PERCENT', penaltyRate: 0, penaltyBase: 'OVERDUE_PRINCIPAL', penaltyFrequency: 'MONTHLY', graceDays: 0 };

  async ngOnInit(): Promise<void> {
    this.id = Number(this.route.snapshot.paramMap.get('id')) || 0;
    try {
      const [products, options] = await Promise.all([
        firstValueFrom(this.http.get<{ items: Product[] }>('/api/lending/products', { params: { size: 200 } })),
        firstValueFrom(this.http.get<LendingOptions>('/api/lending/options')),
      ]);
      this.products.set(products.items.filter(p => p.active));
      this.form.currencyCode = options.baseCurrency;
      if (this.id) {
        const { application: a } = await firstValueFrom(this.http.get<{ application: any }>(`/api/lending/applications/${this.id}`));
        this.form = { clientId: a.clientId, productId: a.productId, amount: a.amount, currencyCode: a.currencyCode, purpose: a.purpose ?? '', notes: a.notes ?? '', firstDueDate: a.firstDueDate };
        this.terms = Object.fromEntries(Object.keys(this.terms).map(k => [k, a[k]])) as unknown as Terms;
        this.clientText = a.client;
        await this.schedule();
      } else {
        const client = Number(this.route.snapshot.queryParamMap.get('client'));
        if (client) {
          const file = await firstValueFrom(this.http.get<{ client: Client }>(`/api/lending/clients/${client}`));
          this.choose(file.client);
        }
      }
    } catch (e) {
      this.error.set(message(e));
    }
  }

  product(): Product | undefined {
    return this.products().find(p => p.id === this.form.productId);
  }

  totalInterest(): number {
    return this.preview()?.schedule.reduce((n, r) => n + r.interest, 0) ?? 0;
  }

  async findClients(): Promise<void> {
    this.form.clientId = null;
    try {
      const result = await firstValueFrom(this.http.get<{ items: Client[] }>('/api/lending/clients', { params: { q: this.clientText, f_status: 'APPROVED', size: 10 } }));
      this.matches.set(result.items);
    } catch (e) {
      this.error.set(message(e));
    }
  }

  choose(c: Client): void {
    this.form.clientId = c.id;
    this.clientText = c.fullName;
    this.matches.set(null);
    this.schedule();
  }

  productChosen(): void {
    const p = this.product();
    if (!p) return;
    this.terms = Object.fromEntries(Object.keys(this.terms).map(k => [k, p[k as keyof Terms]])) as unknown as Terms;
    this.form.currencyCode = p.currencyCode;
  }

  async schedule(): Promise<void> {
    if (!this.form.clientId || !this.form.productId || !this.form.amount || !this.terms.instalments || !this.form.firstDueDate) {
      this.preview.set(null);
      return;
    }
    try {
      this.preview.set(await firstValueFrom(this.http.post<Preview>('/api/lending/applications/preview', this.body())));
      this.error.set('');
    } catch (e) {
      this.preview.set(null);
      this.error.set(message(e));
    }
  }

  async save(): Promise<void> {
    if (!this.form.clientId || !this.form.productId || !this.form.amount) {
      this.error.set('Choose a client from the list, a product and an amount');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    this.busy.set(true);
    try {
      const saved = await firstValueFrom(this.id
        ? this.http.put(`/api/lending/applications/${this.id}`, this.body())
        : this.http.post<{ id: number }>('/api/lending/applications', this.body()));
      this.toast.success('Application saved');
      await this.router.navigate(['/lending/applications', this.id || (saved as { id: number }).id]);
    } catch (e) {
      this.error.set(message(e));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      this.busy.set(false);
    }
  }

  private body() {
    return { ...this.form, terms: this.terms };
  }
}

function nextMonth(): string {
  const d = new Date(today() + 'T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString().slice(0, 10);
}
