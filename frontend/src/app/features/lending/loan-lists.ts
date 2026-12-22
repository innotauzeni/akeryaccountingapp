import { DecimalPipe } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Pager } from '../../shared/pager';
import { Toast } from '../../shared/toast';
import { BADGE } from './common';

const SCREENS = {
  applications: { title: 'Loan applications', subtitle: 'Requests for loans, from pending to closed', url: '/api/lending/applications', statuses: ['', 'PENDING', 'SUBMITTED', 'APPROVED', 'REJECTED', 'DISBURSED', 'CLOSED'], status: '' },
  disbursements: { title: 'Disbursements', subtitle: 'Approved loans waiting to be paid out, and those already paid', url: '/api/lending/applications', statuses: ['APPROVED', 'DISBURSED', 'CLOSED', 'APPROVED,DISBURSED,CLOSED'], status: 'APPROVED' },
  repayments: { title: 'Repayments', subtitle: 'Money received. To record one, open the loan from the list of running loans', url: '/api/lending/repayments', statuses: [], status: '' },
};

/** Applications, disbursements and repayments are lists that lead to the loan itself. */
@Component({
  imports: [FormsModule, FormHead, Icon, Pager, DecimalPipe, RouterLink],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="cash" [title]="screen.title" [subtitle]="screen.subtitle" />
      <section class="section">
        <div class="mb-3 flex flex-wrap items-center gap-3">
          <input class="input max-w-sm" placeholder="Search number or client…" name="q" [(ngModel)]="q" (ngModelChange)="page.set(0); load()" aria-label="Search" />
          @if (screen.statuses.length) {
            <select class="input !w-auto" name="status" [(ngModel)]="status" (change)="page.set(0); load()" aria-label="Status">
              @for (s of screen.statuses; track s) { <option [value]="s">{{ s.includes(',') || !s ? 'All' : s }}</option> }
            </select>
          }
          <span class="mr-auto"></span>
          @if (kind === 'applications' && canCreate) { <a class="btn" routerLink="/lending/applications/new"><app-icon name="plus" /> New application</a> }
          @if (kind === 'repayments') { <a class="btn" routerLink="/lending/portfolio">Running loans</a> }
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left">
            <thead class="grid-head"><tr>
              @if (kind === 'repayments') { <th class="p-3">Receipt</th><th class="p-3">Date</th> }
              <th class="p-3">Loan</th><th class="p-3">Client</th>
              @if (kind !== 'repayments') { <th class="p-3">Product</th> }
              <th class="p-3 text-right">Amount</th>
              @if (kind === 'repayments') { <th class="p-3 text-right">Principal</th><th class="p-3 text-right">Interest</th><th class="p-3 text-right">Penalty</th> }
              @if (kind === 'disbursements') { <th class="p-3">Paid out</th><th class="p-3">Stage</th> }
              <th class="p-3">Status</th><th class="p-3"></th></tr></thead>
            <tbody>
              @for (r of rows(); track r.id) {
                <tr class="cursor-pointer border-b border-slate-100 dark:border-slate-800" (click)="open(r)">
                  @if (kind === 'repayments') { <td class="p-3 font-medium">{{ r.receipt }}</td><td class="p-3">{{ r.date }}</td> }
                  <td class="p-3 font-medium">{{ r.number }}</td><td class="p-3">{{ r.client }}</td>
                  @if (kind !== 'repayments') { <td class="p-3">{{ r.product }}</td> }
                  <td class="p-3 text-right">{{ r.currencyCode }} {{ r.amount | number: '1.2-2' }}</td>
                  @if (kind === 'repayments') { <td class="p-3 text-right">{{ r.principal | number: '1.2-2' }}</td><td class="p-3 text-right">{{ r.interest | number: '1.2-2' }}</td><td class="p-3 text-right">{{ r.penalty | number: '1.2-2' }}</td> }
                  @if (kind === 'disbursements') { <td class="p-3">{{ r.disbursedDate }}</td><td class="p-3">@if (r.status === 'APPROVED') { <span class="badge" [class.badge-green]="stages()[r.id] === 'READY_TO_PAY'" [class.badge-amber]="stages()[r.id] !== 'READY_TO_PAY'">{{ stageText(stages()[r.id]) }}</span> }</td> }
                  <td class="p-3"><span class="badge" [class]="badge[r.status]">{{ r.status }}</span></td>
                  <td class="p-3 text-right"><button class="action" aria-label="View"><app-icon name="eye" /></button></td>
                </tr>
              } @empty { <tr><td class="p-3 text-slate-500" colspan="10">Nothing here.</td></tr> }
            </tbody>
          </table>
        </div>
        <div class="mt-3"><app-pager [total]="total()" [page]="page()" (pageChange)="page.set($event); load()" [size]="size()" (sizeChange)="size.set($event); load()" /></div>
      </section>
    </div>
  `,
})
export class LoanLists implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly router = inject(Router);

  readonly kind = inject(ActivatedRoute).snapshot.data['list'] as keyof typeof SCREENS;
  readonly screen = SCREENS[this.kind];
  readonly canCreate = inject(Session).can('LON.APPLICATION.CREATE');
  readonly badge = BADGE;
  readonly rows = signal<any[]>([]);
  readonly stages = signal<Record<number, string>>({});

  stageText(s: string | undefined): string {
    return s === 'READY_TO_PAY' ? 'Signed: ready to pay out' : s === 'AWAITING_SIGNATURE' ? 'Disbursement pending: awaiting signature' : 'Agreement to send';
  }
  readonly total = signal(0);
  readonly page = signal(0);
  readonly size = signal(20);
  q = '';
  status = this.screen.status;

  ngOnInit(): void {
    this.load();
  }

  open(row: any): void {
    this.router.navigate(['/lending/applications', row.applicationId ?? row.id]);
  }

  async load(): Promise<void> {
    try {
      const params = new HttpParams().set('q', this.q).set('f_status', this.status).set('page', this.page()).set('size', this.size());
      const result = await firstValueFrom(this.http.get<{ items: any[]; total: number }>(this.screen.url, { params }));
      this.rows.set(result.items);
      this.total.set(result.total);
      if (this.kind === 'disbursements') this.stages.set(await firstValueFrom(this.http.get<Record<number, string>>('/api/lending/agreements/stages')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
