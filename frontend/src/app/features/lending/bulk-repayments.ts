import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';
import { Toast } from '../../shared/toast';
import { today } from '../ledger/journals';
import { LendingOptions } from './common';

interface Result { loanNumber: string; ok: boolean; receipt?: string; error?: string }

/** A branch's day of collections: one line for each loan, recorded one by one so a wrong number does not hold up the rest. */
@Component({
  imports: [FormsModule, RouterLink],
  template: `
    <div class="mx-auto max-w-4xl space-y-4">
      <div class="page-head">
        <div class="mr-auto"><h1 class="text-2xl font-bold">Repayments from a sheet</h1>
          <p class="text-slate-500">Paste the day's collections for the branch you are working in</p></div>
        <a routerLink="/lending/repayments" class="btn-light">← Repayments</a>
      </div>
      <section class="section">
        <div class="grid gap-4 md:grid-cols-3">
          <label><span class="label">Date received</span><input type="date" class="input" name="date" [(ngModel)]="date" /></label>
          <label class="md:col-span-2"><span class="label">Paid into *</span>
            <select class="input" name="account" [(ngModel)]="accountId">@for (x of options()?.accounts; track x.id) { <option [ngValue]="x.id">{{ x.name }}</option> }</select></label>
        </div>
        <label class="mt-4 block"><span class="label">One loan on each line: loan number, amount, reference (optional)</span>
          <textarea class="input font-mono" rows="10" name="sheet" [(ngModel)]="text" placeholder="LA/HO/2026/00012, 150.00, Receipt 4471&#10;LA/HO/2026/00031, 80, Receipt 4472"></textarea></label>
        <p class="hint mt-1">{{ lines().length }} line{{ lines().length === 1 ? '' : 's' }}. Each repayment settles the oldest instalment first, as when recorded one at a time. Up to 500 lines.</p>
        <button class="btn mt-3" [disabled]="busy() || !lines().length || !accountId" (click)="send()">Record these repayments</button>
      </section>
      @if (results(); as r) {
        <section class="section">
          <h2>{{ recorded() }} recorded, {{ r.length - recorded() }} refused</h2>
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-2">Loan</th><th class="p-2">Result</th></tr></thead>
            <tbody>@for (x of r; track $index) { <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ x.loanNumber }}</td>
              <td class="p-2" [class.text-red-600]="!x.ok" [class.text-emerald-600]="x.ok">{{ x.ok ? 'Receipt ' + x.receipt : x.error }}</td></tr> }</tbody>
          </table>
        </section>
      }
    </div>
  `,
})
export class BulkRepayments implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly options = signal<LendingOptions | null>(null);
  readonly results = signal<Result[] | null>(null);
  readonly busy = signal(false);
  date = today();
  accountId: number | null = null;
  text = '';

  async ngOnInit(): Promise<void> {
    try {
      this.options.set(await firstValueFrom(this.http.get<LendingOptions>('/api/lending/options')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  lines(): { loanNumber: string; amount: number; reference: string | null }[] {
    return this.text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
      const [loanNumber, amount, ...rest] = l.split(/[,;\t]/).map(x => x.trim());
      return { loanNumber, amount: Number(amount?.replace(/\s/g, '')), reference: rest.join(', ') || null };
    });
  }

  recorded(): number {
    return this.results()?.filter(r => r.ok).length ?? 0;
  }

  async send(): Promise<void> {
    this.busy.set(true);
    try {
      const r = await firstValueFrom(this.http.post<{ results: Result[] }>('/api/lending/repayments/bulk', { accountId: this.accountId, date: this.date, rows: this.lines() }));
      this.results.set(r.results);
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
