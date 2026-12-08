import { WarehousePicker } from '../../shared/warehouse-picker';
import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';
import { Till } from './receipt';

interface Shift { currency: string; id: number; till: string; status: string; openedAt: string; openedBy: string; closedAt: string | null; openingFloat: number; sales: number; expected: number | null; counted: number | null; difference: number | null; note: string | null }

/** Setting up tills, and the history of every shift and cash-up. */
@Component({
  imports: [WarehousePicker, FormsModule, DecimalPipe, RouterLink],
  template: `
    <div class="page-head">
      <div class="mr-auto"><h1 class="text-2xl font-bold">Tills & cash-up</h1><p class="text-slate-500">One till for each drawer. Cash goes to the account you choose.</p></div>
      <a class="btn-light" routerLink="/pos">Open the selling screen →</a>
    </div>
    @if (session.can('POS.TILL.CREATE') || form.id) {
      <form class="card mb-4 flex flex-wrap items-end gap-3" (ngSubmit)="save()">
        <label><span class="label">Till name</span><input class="input" name="name" [(ngModel)]="form.name" required maxlength="60" placeholder="Front counter" /></label>
        <label class="min-w-60"><span class="label">{{ base() }} cash account</span><select class="input" name="account" [(ngModel)]="form.cashAccountId" required>@for (a of accounts(); track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select></label>
        @for (c of others(); track c) {
          <label class="min-w-60"><span class="label">{{ c }} cash account</span><select class="input" [name]="'account' + c" [attr.name]="'account' + c" [(ngModel)]="form.other[c]"><option [ngValue]="undefined">Not accepted</option>@for (a of accounts(); track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select></label>
        }
        <app-warehouse-picker label="Sells from" [(value)]="form.warehouseId" />
        <label class="flex items-center gap-2 pb-2"><input type="checkbox" name="inclusive" [(ngModel)]="form.pricesIncludeTax" /> Product prices include tax</label>
        @if (form.id) { <label class="flex items-center gap-2 pb-2"><input type="checkbox" name="active" [(ngModel)]="form.active" /> Active</label><button type="button" class="btn-light" (click)="reset()">Cancel</button> }
        <button class="btn" [disabled]="!form.cashAccountId">{{ form.id ? 'Save' : 'Add till' }}</button>
      </form>
    }
    <div class="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      @for (t of tills(); track t.id) {
        <div class="card flex items-center gap-2"><div class="mr-auto"><div class="font-bold">{{ t.name }}</div><span class="badge" [class]="t.shiftId ? 'badge-green' : ''">{{ t.shiftId ? 'Open' : t.active ? 'Closed' : 'Switched off' }}</span></div>
          @if (session.can('POS.TILL.EDIT')) { <button class="btn-light" (click)="edit(t)">Edit</button> }</div>
      }
    </div>
    <h2 class="mb-2 font-bold">Shifts</h2>
    <div class="card overflow-x-auto !p-0">
      <table class="w-full text-left">
        <thead class="grid-head text-xs uppercase"><tr><th class="px-3 py-2">Till</th><th class="px-3 py-2">Currency</th><th class="px-3 py-2">Opened</th><th class="px-3 py-2">By</th><th class="px-3 py-2">Closed</th><th class="px-3 py-2 text-right">Sales</th><th class="px-3 py-2 text-right">Expected cash</th><th class="px-3 py-2 text-right">Counted</th><th class="px-3 py-2 text-right">Difference</th><th class="px-3 py-2">Note</th></tr></thead>
        <tbody class="tabular-nums">
          @for (s of shifts(); track s.id + s.currency) {
            <tr class="border-t border-slate-100 dark:border-slate-800">
              <td class="px-3 py-2">{{ s.till }}</td><td class="px-3 py-2">{{ s.currency }}</td><td class="px-3 py-2 whitespace-nowrap">{{ s.openedAt.slice(0, 16) }}</td><td class="px-3 py-2">{{ s.openedBy }}</td>
              <td class="px-3 py-2 whitespace-nowrap">@if (s.closedAt) { {{ s.closedAt.slice(0, 16) }} } @else { <span class="badge badge-green">Open</span> }</td>
              <td class="px-3 py-2 text-right">{{ s.sales | number: '1.2-2' }}</td><td class="px-3 py-2 text-right">{{ s.expected | number: '1.2-2' }}</td><td class="px-3 py-2 text-right">{{ s.counted | number: '1.2-2' }}</td>
              <td class="px-3 py-2 text-right" [class.text-red-600]="(s.difference ?? 0) < 0" [class.text-emerald-600]="(s.difference ?? 0) > 0">{{ s.difference | number: '1.2-2' }}</td><td class="px-3 py-2">{{ s.note }}</td>
            </tr>
          } @empty { <tr><td colspan="10" class="px-4 py-10 text-center text-slate-400">No shifts yet</td></tr> }
        </tbody>
      </table>
    </div>
    <p class="mt-2 text-xs text-slate-400">Times are in UTC. Another currency is offered at the till once it has a cash account here and an exchange rate.</p>
  `,
})
export class Tills implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly tills = signal<Till[]>([]);
  readonly accounts = signal<{ id: number; name: string }[]>([]);
  readonly shifts = signal<Shift[]>([]);
  readonly base = signal('');
  readonly others = signal<string[]>([]);
  form = this.blank();

  ngOnInit(): void {
    this.load();
  }

  private blank() {
    return { id: 0, name: '', cashAccountId: null as number | null, pricesIncludeTax: true, active: true, other: {} as Record<string, number | undefined>, warehouseId: null as number | null | undefined };
  }

  reset(): void {
    this.form = this.blank();
  }

  private load(): Promise<void> {
    return this.run(async () => {
      const found = await firstValueFrom(this.http.get<{ tills: Till[]; accounts: { id: number; name: string }[]; baseCurrency: string; currencies: string[] }>('/api/pos/tills'));
      this.base.set(found.baseCurrency);
      this.others.set(found.currencies);
      this.tills.set(found.tills);
      this.accounts.set(found.accounts);
      this.shifts.set(await firstValueFrom(this.http.get<Shift[]>('/api/pos/shifts')));
    });
  }

  edit(t: Till): void {
    this.form = { id: t.id, name: t.name, cashAccountId: t.cashAccountId, pricesIncludeTax: t.pricesIncludeTax, active: t.active, warehouseId: t.warehouseId, other: Object.fromEntries(t.otherCash.map(c => [c.currencyCode, c.accountId])) };
  }

  save(): Promise<void> {
    return this.run(async () => {
      const { id, other, ...rest } = this.form;
      const body = { ...rest, otherCash: Object.entries(other).filter(([, a]) => a).map(([currencyCode, accountId]) => ({ currencyCode, accountId })) };
      await firstValueFrom(id ? this.http.put(`/api/pos/tills/${id}`, body) : this.http.post('/api/pos/tills', body));
      this.toast.success('Saved');
      this.reset();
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
