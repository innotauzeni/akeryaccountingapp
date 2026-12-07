import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';
import { Options } from './common';

interface Movement { date: string; branch: string; kind: string; currencyCode: string; quantity: number; expected: number | null; note: string | null; createdBy: string }

@Component({
  imports: [FormsModule, FormHead, DecimalPipe],
  template: `
    <div class="mx-auto max-w-5xl space-y-4">
      <app-form-head icon="cash" title="Tills &amp; cash-up" subtitle="One till per currency in each branch: fund it, and count it at the end of the day" />
      @if (options(); as o) {
        @if (!session.me()?.branchId) { <div class="error">Select a branch at the top.</div> }
        <section class="section">
          <h2>Tills</h2>
          @for (t of o.tills; track t.currencyCode) {
            <div class="flex flex-wrap items-center gap-3 border-b border-slate-100 py-2 dark:border-slate-800">
              <b class="w-14">{{ t.currencyCode }}</b><span class="mr-auto text-slate-500">{{ t.account }}</span><b>{{ t.quantity | number: '1.2-2' }}</b>
            </div>
          } @empty { <p class="text-slate-500">No tills for this branch.</p> }
          @if (canEdit && session.me()?.branchId) {
            <form class="mt-3 flex flex-wrap items-end gap-2" (ngSubmit)="addTill()">
              <label><span class="label">Currency</span><select class="input" name="currency" [(ngModel)]="till.currencyCode" required>@for (c of o.currencies; track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select></label>
              <label class="min-w-64"><span class="label">Cash account for this till</span><select class="input" name="account" [(ngModel)]="till.accountId" required>@for (a of o.accounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select></label>
              <button class="btn-light">Add till</button>
            </form>
            <p class="hint">Register a cash account for each currency under Bank Accounts first. A foreign till starts empty.</p>
          }
        </section>
        @if (canCreate && o.tills.length) {
          <div class="grid gap-4 md:grid-cols-2">
            <form class="section" (ngSubmit)="moveFloat()">
              <h2>Move float</h2>
              <div class="grid gap-3 sm:grid-cols-2">
                <label><span class="label">Direction</span><select class="input" name="kind" [(ngModel)]="float.kind"><option value="IN">Into the till</option><option value="OUT">Out of the till</option></select></label>
                <label><span class="label">Currency</span><select class="input" name="floatCurrency" [(ngModel)]="float.currencyCode" required>@for (t of o.tills; track t.currencyCode) { <option [value]="t.currencyCode">{{ t.currencyCode }}</option> }</select></label>
                <label><span class="label">Amount</span><input type="number" step="any" min="0" class="input" name="quantity" [(ngModel)]="float.quantity" required /></label>
                @if (float.kind === 'IN' && float.currencyCode !== o.baseCurrency) {
                  <label><span class="label">Cost per unit in {{ o.baseCurrency }}</span><input type="number" step="any" min="0" class="input" name="rate" [(ngModel)]="float.rate" required /></label>
                }
                <label class="sm:col-span-2"><span class="label">{{ float.kind === 'IN' ? 'From' : 'To' }} account</span><select class="input" name="other" [(ngModel)]="float.otherAccountId" required>@for (a of o.accounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select></label>
              </div>
              <button class="btn mt-4">Post float</button>
            </form>
            <form class="section" (ngSubmit)="cashUp()">
              <h2>Cash-up</h2>
              <div class="grid gap-3 sm:grid-cols-2">
                <label><span class="label">Currency</span><select class="input" name="countCurrency" [(ngModel)]="count.currencyCode" required>@for (t of o.tills; track t.currencyCode) { <option [value]="t.currencyCode">{{ t.currencyCode }}</option> }</select></label>
                <label><span class="label">Money counted</span><input type="number" step="any" min="0" class="input" name="counted" [(ngModel)]="count.counted" required /></label>
                <label class="sm:col-span-2"><span class="label">Note</span><input class="input" name="note" [(ngModel)]="count.note" maxlength="250" /></label>
              </div>
              <button class="btn mt-4">Record count</button>
              <p class="hint">A difference is posted to Till differences and the till is set to what you counted.</p>
              @if (result(); as r) { <p class="mt-2 font-bold" [class.text-red-600]="r.difference < 0">Expected {{ r.expected | number: '1.2-2' }}, difference {{ r.difference | number: '1.2-2' }}</p> }
            </form>
          </div>
        }
        <section class="section overflow-x-auto">
          <h2>History</h2>
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-2">Date</th><th class="p-2">Branch</th><th class="p-2">Action</th><th class="p-2 text-right">Amount</th><th class="p-2 text-right">Expected</th><th class="p-2">By</th><th class="p-2">Note</th></tr></thead>
            <tbody>
              @for (m of movements(); track $index) {
                <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ m.date }}</td><td class="p-2">{{ m.branch }}</td><td class="p-2">{{ m.kind === 'IN' ? 'Float in' : m.kind === 'OUT' ? 'Float out' : 'Count' }}</td>
                  <td class="p-2 text-right">{{ m.currencyCode }} {{ m.quantity | number: '1.2-2' }}</td><td class="p-2 text-right" [class.text-red-600]="m.expected !== null && m.expected !== m.quantity">{{ m.expected === null ? '' : (m.expected | number: '1.2-2') }}</td>
                  <td class="p-2 text-xs">{{ m.createdBy }}</td><td class="p-2">{{ m.note }}</td></tr>
              } @empty { <tr><td colspan="7" class="p-3 text-slate-500">Nothing yet.</td></tr> }
            </tbody>
          </table>
        </section>
      }
    </div>
  `,
})
export class Tills implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);

  readonly canEdit = this.session.can('BDC.TILL.EDIT');
  readonly canCreate = this.session.can('BDC.TILL.CREATE');
  readonly options = signal<Options | null>(null);
  readonly movements = signal<Movement[]>([]);
  readonly result = signal<{ expected: number; difference: number } | null>(null);
  till = { currencyCode: '', accountId: null as number | null };
  float = { kind: 'IN', currencyCode: '', quantity: null as number | null, otherAccountId: null as number | null, rate: null as number | null };
  count = { currencyCode: '', counted: null as number | null, note: '' };

  ngOnInit(): void {
    this.load();
  }

  addTill(): Promise<void> {
    return this.run(() => firstValueFrom(this.http.post('/api/bureau/tills', this.till)));
  }

  moveFloat(): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post('/api/bureau/float', this.float));
      this.float.quantity = null;
    });
  }

  cashUp(): Promise<void> {
    return this.run(async () => {
      this.result.set(await firstValueFrom(this.http.post<{ expected: number; difference: number }>('/api/bureau/cash-up', this.count)));
      this.count.counted = null;
    });
  }

  private async load(): Promise<void> {
    try {
      this.options.set(await firstValueFrom(this.http.get<Options>('/api/bureau/options')));
      this.movements.set(await firstValueFrom(this.http.get<Movement[]>('/api/bureau/movements')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
      this.toast.success('Done');
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
