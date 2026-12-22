import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';

/** The loan officer's pipeline, as lenders keep it on paper: loans pending assessment, credit review, approval, offer letter, signature and disbursement. */
@Component({
  imports: [DecimalPipe, FormHead, FormsModule, RouterLink],
  template: `
    <div class="mx-auto max-w-7xl space-y-4">
      <app-form-head icon="cash" [title]="only.length ? 'Credit review queue' : 'Loan pipeline'" [subtitle]="only.length ? 'Loans the loan officers have sent to credit' : 'Where each loan is, from the field visit to the money going out'" />
      <section class="section flex flex-wrap items-end gap-3 print:hidden">
        <div><div class="text-xs text-slate-500">Week beginning</div><div class="font-semibold">{{ data()?.weekBeginning }}</div></div>
        <label><span class="label">Show</span>
          <select class="input !w-60" name="scope" [ngModel]="scope" (ngModelChange)="pick($event)">
            <option value="mine">My loans</option><option value="all">Everyone's loans</option>
            @for (o of officers(); track o.id) { <option [value]="'o' + o.id">{{ o.name }}'s loans</option> }
          </select></label>
        <button class="btn-light ml-auto" (click)="print()">Print</button>
      </section>
      <div class="grid gap-2 sm:grid-cols-4 lg:grid-cols-7">
        @for (s of data()?.stages ?? []; track s.key) {
          <button type="button" class="rounded-lg border p-3 text-left" [class]="s.count ? 'border-blue-300 bg-blue-50 dark:border-blue-800 dark:bg-blue-950' : 'border-slate-200 dark:border-slate-700'" (click)="jump(s.key)">
            <div class="text-xs text-slate-500">{{ s.label }}</div><div class="text-2xl font-bold">{{ s.count }}</div><div class="text-xs tabular-nums">{{ s.total | number: '1.0-0' }}</div></button>
        }
      </div>
      @for (s of data()?.stages ?? []; track s.key) {
        <section class="section overflow-x-auto" [id]="'stage-' + s.key">
          <h2 class="mb-2 font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">Loans {{ s.label.toLowerCase() }} <span class="ml-2 text-sm normal-case text-slate-500">{{ s.count }} · {{ s.total | number: '1.2-2' }}</span></h2>
          @if (s.rows.length) {
            <table class="w-full text-left text-sm"><thead class="grid-head"><tr><th class="p-2">Client</th><th class="p-2">Project</th><th class="p-2">Place</th><th class="p-2">Loan type</th><th class="p-2">Security</th><th class="p-2">Guarantor</th>
              <th class="p-2 text-right">Amount applied</th><th class="p-2 text-right">Recommended</th><th class="p-2">Submitted</th><th class="p-2 text-right">Days</th><th class="p-2">5 Cs</th><th class="p-2">Officer</th><th class="p-2 print:hidden">Still interested</th></tr></thead>
              <tbody>@for (r of s.rows; track r.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2"><a class="underline" [routerLink]="['/lending/applications', r.id]">{{ r.client }}</a><div class="text-xs text-slate-500">{{ r.number }}</div>
                    @if (r.creditStatus === 'RETURNED' && s.key === 'ASSESSMENT') { <div class="text-xs text-red-600">Sent back by credit</div> }</td>
                  <td class="p-2">{{ r.project }}</td><td class="p-2">{{ r.place }}</td><td class="p-2">{{ r.loanType }}</td><td class="p-2">{{ r.security }}</td><td class="p-2">{{ r.guarantor }}</td>
                  <td class="p-2 text-right tabular-nums">{{ r.currency }} {{ r.amountApplied | number: '1.2-2' }}</td><td class="p-2 text-right tabular-nums">{{ r.recommended === null ? '' : (r.recommended | number: '1.2-2') }}</td>
                  <td class="p-2">{{ r.submitted }}</td><td class="p-2 text-right" [class.text-red-600]="r.days > 14 && s.key !== 'RUNNING'">{{ r.days }}</td><td class="p-2">{{ r.grade ? r.grade + ' (' + (r.score | number: '1.0-0') + '%)' : '' }}</td><td class="p-2">{{ r.officer }}</td>
                  <td class="p-2 print:hidden"><input type="checkbox" [checked]="r.stillInterested" [disabled]="!can('LON.APPLICATION.EDIT')" (change)="interested(r, $event)" /></td></tr> }</tbody>
              <tfoot><tr class="font-semibold"><td class="p-2" colspan="6">Total</td><td class="p-2 text-right tabular-nums">{{ s.total | number: '1.2-2' }}</td><td colspan="6"></td></tr></tfoot></table>
          } @else { <p class="text-sm text-slate-400">None.</p> }
        </section>
      }
    </div>
  `,
})
export class LoanPipeline implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);
  readonly only: string[] = inject(ActivatedRoute).snapshot.data['only'] ?? [];
  readonly data = signal<any>(null);
  readonly officers = signal<{ id: number; name: string }[]>([]);
  scope = 'mine';

  async ngOnInit(): Promise<void> {
    try {
      if (this.can('LON.PORTFOLIO.VIEW')) {
        this.officers.set(await firstValueFrom(this.http.get<any[]>('/api/lending/risk/officers')));
        this.scope = 'all';
      }
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  can(p: string): boolean {
    return this.session.can(p);
  }

  pick(v: string): void {
    this.scope = v;
    void this.load();
  }

  async load(): Promise<void> {
    const q = this.scope === 'mine' ? 'mine=true' : this.scope.startsWith('o') ? `officerId=${this.scope.slice(1)}` : '';
    try {
      const d = await firstValueFrom(this.http.get<any>(`/api/lending/pipeline?${q}`));
      if (this.only.length) d.stages = d.stages.filter((s: any) => this.only.includes(s.key));
      this.data.set(d);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  jump(key: string): void {
    document.getElementById('stage-' + key)?.scrollIntoView({ behavior: 'smooth' });
  }

  print(): void {
    window.print();
  }

  async interested(r: any, e: Event): Promise<void> {
    const value = (e.target as HTMLInputElement).checked;
    try {
      await firstValueFrom(this.http.put(`/api/lending/applications/${r.id}/interested?value=${value}`, {}));
      r.stillInterested = value;
    } catch (err) {
      (e.target as HTMLInputElement).checked = !value;
      this.toast.error(message(err));
    }
  }
}
