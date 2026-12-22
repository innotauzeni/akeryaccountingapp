import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';

/** Money clients paid before it was due: held in a separate account, and moved onto the loan when each instalment falls due. */
@Component({
  imports: [DecimalPipe, FormHead, RouterLink],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="cash" title="Advance payments" subtitle="Money paid before its due date, held until it falls due" />
      <section class="section flex flex-wrap items-center gap-3">
        <div><div class="text-xs text-slate-500">Held for clients now</div><div class="text-2xl font-bold tabular-nums">{{ held() | number: '1.2-2' }}</div></div>
        <p class="mr-auto max-w-xl text-sm text-slate-500">This money is a debt to the clients, not income. It is moved onto each loan on the day an instalment falls due, by itself every hour. You can move what is due now with the button.</p>
        @if (can('LON.ADVANCE.CREATE')) { <button class="btn" [disabled]="busy()" (click)="release()">Move what is due now</button> }
      </section>
      <section class="section overflow-x-auto">
        <table class="w-full text-left text-sm"><thead class="grid-head"><tr><th class="p-2">Received</th><th class="p-2">Loan</th><th class="p-2">Client</th><th class="p-2">Receipt</th><th class="p-2 text-right">Paid</th><th class="p-2 text-right">Charge</th><th class="p-2 text-right">Still held</th><th class="p-2">Next instalment due</th><th class="p-2">Status</th></tr></thead>
          <tbody>@for (a of rows(); track a.id) { <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ a.receivedOn }}</td><td class="p-2"><a class="underline" [routerLink]="['/lending/applications', a.applicationId]">{{ a.number }}</a></td><td class="p-2">{{ a.client }}</td><td class="p-2">{{ a.receipt }}</td>
            <td class="p-2 text-right tabular-nums">{{ a.currencyCode }} {{ a.received | number: '1.2-2' }}</td><td class="p-2 text-right tabular-nums">{{ a.fee | number: '1.2-2' }}</td><td class="p-2 text-right font-medium tabular-nums">{{ a.remaining | number: '1.2-2' }}</td><td class="p-2">{{ a.nextDue }}</td>
            <td class="p-2"><span class="badge" [class.badge-green]="a.status === 'RELEASED'" [class.badge-amber]="a.status === 'HELD'">{{ a.status === 'HELD' ? 'held' : a.status === 'RELEASED' ? 'moved onto the loan' : 'refunded' }}</span></td></tr> }
            @empty { <tr><td colspan="9" class="p-6 text-center text-slate-400">Nothing has been paid ahead of time.</td></tr> }</tbody></table>
      </section>
    </div>
  `,
})
export class Advances implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);
  readonly rows = signal<any[]>([]);
  readonly busy = signal(false);

  ngOnInit(): void {
    void this.load();
  }

  can(p: string): boolean {
    return this.session.can(p);
  }

  held(): number {
    return this.rows().filter(r => r.status === 'HELD').reduce((t, r) => t + r.remaining, 0);
  }

  async load(): Promise<void> {
    try {
      this.rows.set(await firstValueFrom(this.http.get<any[]>('/api/lending/advances')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async release(): Promise<void> {
    this.busy.set(true);
    try {
      const out = await firstValueFrom(this.http.post<{ loans: number; moved: number }>('/api/lending/advances/release', {}));
      this.toast.success(out.loans ? `${out.moved.toFixed(2)} moved onto ${out.loans} loan(s)` : 'Nothing is due yet');
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
