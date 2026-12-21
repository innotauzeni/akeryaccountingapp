import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';

/** The money held with the provider to sell from: what is left, what was added, what has been earned. */
@Component({
  imports: [FormsModule, DecimalPipe, RouterLink],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Provider float</h1><p class="text-slate-500">Money held with your vending provider to sell from</p></div>
      @if (session.can('BIL.VEND.VIEW')) { <a class="btn-light" routerLink="/bills">Sell</a> }</div>
    @if (data(); as d) {
      <div class="mb-3 grid gap-3 sm:grid-cols-4">
        <div class="card"><div class="text-slate-500">Float left</div><div class="text-2xl font-bold" [class.text-red-600]="d.balance < 20">{{ d.balance | number: '1.2-2' }}</div></div>
        <div class="card"><div class="text-slate-500">Put in so far</div><div class="text-2xl font-bold">{{ d.toppedUp | number: '1.2-2' }}</div></div>
        <div class="card"><div class="text-slate-500">Sold from it</div><div class="text-2xl font-bold">{{ d.used | number: '1.2-2' }}</div></div>
        <div class="card"><div class="text-slate-500">Earned (fees and commission)</div><div class="text-2xl font-bold text-emerald-700">{{ d.earned | number: '1.2-2' }}</div></div>
      </div>
      @if (session.can('BIL.FLOAT.CREATE')) {
        <form class="card mb-3 flex flex-wrap items-end gap-2" (ngSubmit)="add()">
          <label><span class="label">Date</span><input type="date" class="input" name="fdate" [(ngModel)]="form.date" required /></label>
          <label><span class="label">Amount sent to the provider</span><input type="number" step="0.01" min="0" class="input !w-40" name="famount" [(ngModel)]="form.amount" required /></label>
          <label><span class="label">Paid from</span><select class="input !w-56" name="ffrom" [(ngModel)]="form.paidFromAccountId">@for (a of d.accounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select></label>
          <label class="flex-1"><span class="label">Their reference</span><input class="input" name="fref" [(ngModel)]="form.reference" /></label><button class="btn">Add to the float</button></form>
        <p class="mb-3 text-sm text-slate-500">Record the money when you send it to the provider. It moves from the bank to the float, and each sale takes from the float.</p>
      }
      <div class="card overflow-x-auto !p-0"><table class="w-full text-left text-sm"><thead class="text-slate-500"><tr><th class="px-3 py-2">Date</th><th class="px-3 text-right">Amount</th><th class="px-3">Paid from</th><th class="px-3">Reference</th><th class="px-3">By</th></tr></thead>
        <tbody>@for (t of d.topUps; track t.id) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-3 py-2">{{ t.topUpDate }}</td><td class="px-3 text-right tabular-nums">{{ t.amount | number: '1.2-2' }}</td><td class="px-3">{{ t.account }}</td><td class="px-3">{{ t.reference }}</td><td class="px-3">{{ t.createdBy }}</td></tr> }
          @empty { <tr><td colspan="5" class="px-3 py-8 text-center text-slate-400">No money added yet</td></tr> }</tbody></table></div>
    }
  `,
})
export class Float implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly data = signal<any>(null);
  form: any = { date: new Date().toLocaleDateString('en-CA'), amount: null, paidFromAccountId: null, reference: '' };

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    await this.run(async () => {
      this.data.set(await firstValueFrom(this.http.get<any>('/api/bills/float')));
      this.form.paidFromAccountId ??= this.data().accounts[0]?.id ?? null;
    });
  }

  add(): void {
    void this.run(async () => {
      await firstValueFrom(this.http.post('/api/bills/float', this.form));
      this.toast.success('Added to the float');
      this.form = { ...this.form, amount: null, reference: '' };
      await this.load();
    });
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
