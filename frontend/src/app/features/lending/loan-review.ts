import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, EventEmitter, inject, Input, OnInit, Output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';

/** What the credit officer checks: how the client paid before, loans still open, the documents, the 5 Cs score, the security. Then recommends or sends it back. */
@Component({
  selector: 'app-loan-review',
  imports: [FormsModule, DecimalPipe, RouterLink],
  template: `
    @if (r(); as r) {
      <div class="mb-3 grid gap-3 sm:grid-cols-4">
        <div class="rounded-lg border border-slate-200 p-3 dark:border-slate-700"><div class="text-xs text-slate-500">5 Cs score</div><div class="text-2xl font-bold">{{ r.score.score === null ? 'n/a' : (r.score.score | number: '1.0-1') + '%' }}</div><div class="text-sm">{{ r.score.grade ? 'Grade ' + r.score.grade + ', ' + r.score.risk + ' risk' : 'Not scored' }}</div></div>
        <div class="rounded-lg border border-slate-200 p-3 dark:border-slate-700"><div class="text-xs text-slate-500">Sent to credit</div><div class="font-semibold">{{ r.state.submittedOn ?? 'not yet' }}</div><div class="text-sm text-slate-500">{{ r.state.submittedBy }}</div></div>
        <div class="rounded-lg border border-slate-200 p-3 dark:border-slate-700"><div class="text-xs text-slate-500">Field photographs</div><div class="text-2xl font-bold">{{ r.photos }}</div></div>
        <div class="rounded-lg border border-slate-200 p-3 dark:border-slate-700"><div class="text-xs text-slate-500">Credit decision</div><div class="font-semibold">{{ r.state.creditStatus === 'RECOMMENDED' ? 'Recommended' : r.state.creditStatus === 'RETURNED' ? 'Sent back' : 'Waiting' }}</div><div class="text-sm text-slate-500">{{ r.state.creditBy }} {{ r.state.creditOn }}</div></div>
      </div>
      @if (r.state.creditNote) { <p class="mb-3 rounded bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800">Credit note: {{ r.state.creditNote }}</p> }

      <h3 class="mb-1 font-semibold">What stands out</h3>
      <ul class="mb-4 space-y-1 text-sm">
        @for (i of r.issues; track $index) { <li class="rounded px-3 py-1" [class]="i.level === 'BLOCK' ? 'bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200' : 'bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100'">{{ i.level === 'BLOCK' ? 'Must be put right: ' : 'Note: ' }}{{ i.text }}</li>
        } @empty { <li class="rounded bg-emerald-50 px-3 py-1 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">Nothing stands out.</li> }
      </ul>

      <h3 class="mb-1 font-semibold">How {{ r.loan.client }} has paid before</h3>
      <div class="mb-4 overflow-x-auto"><table class="w-full text-left text-sm"><thead class="grid-head"><tr><th class="p-2">Loan</th><th class="p-2">Status</th><th class="p-2 text-right">Amount</th><th class="p-2">Paid out</th><th class="p-2 text-right">Still owed</th><th class="p-2 text-right">In arrears</th><th class="p-2 text-right">Days late</th><th class="p-2 text-right">Penalties</th></tr></thead>
        <tbody>@for (h of r.history; track h.id) { <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2"><a class="underline" [routerLink]="['/lending/applications', h.id]">{{ h.number }}</a></td><td class="p-2">{{ h.status }}</td><td class="p-2 text-right">{{ h.currency }} {{ h.amount | number: '1.2-2' }}</td><td class="p-2">{{ h.disbursed }}</td>
          <td class="p-2 text-right">{{ h.outstanding | number: '1.2-2' }}</td><td class="p-2 text-right" [class.text-red-600]="h.arrears > 0">{{ h.arrears | number: '1.2-2' }}</td><td class="p-2 text-right">{{ h.daysLate }}</td><td class="p-2 text-right">{{ h.penalties | number: '1.2-2' }}</td></tr>
          } @empty { <tr><td colspan="8" class="p-3 text-slate-400">No earlier loan: a first-time borrower.</td></tr> }</tbody></table></div>
      @if (r.pending.length) {
        <h3 class="mb-1 font-semibold">Other applications still open</h3>
        <ul class="mb-4 text-sm">@for (p of r.pending; track p.id) { <li><a class="underline" [routerLink]="['/lending/applications', p.id]">{{ p.number }}</a>: {{ p.currency }} {{ p.amount | number: '1.2-2' }}, {{ p.status }}</li> }</ul>
      }

      <h3 class="mb-1 font-semibold">Documents</h3>
      <div class="mb-4 space-y-1">
        @for (d of r.documents; track d.itemId) {
          <div class="flex flex-wrap items-center gap-2 text-sm"><label class="flex w-80 items-center gap-2"><input type="checkbox" [name]="'d' + d.itemId" [disabled]="!canReview()" [(ngModel)]="d.received" /> {{ d.name }}</label>
            <input class="input !w-72" [name]="'n' + d.itemId" [disabled]="!canReview()" [(ngModel)]="d.note" placeholder="Note" maxlength="300" /></div>
        }
        @if (canReview()) { <button type="button" class="btn-light mt-2" [disabled]="busy()" (click)="saveDocs()">Save the checklist</button> }
      </div>
      <p class="mb-3 text-sm">Security: {{ r.cover.message }}</p>

      @if (canReview() && r.state.submittedOn && r.state.creditStatus !== 'RECOMMENDED') {
        <div class="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
          <label class="label">Your note (needed for either)</label><input class="input" name="note" [(ngModel)]="note" maxlength="1000" placeholder="Why you recommend it, or what must be put right" />
          <div class="mt-2 flex gap-2"><button type="button" class="btn" [disabled]="busy() || !note.trim()" (click)="recommend()">Recommend for approval</button><button type="button" class="btn-light" [disabled]="busy() || !note.trim()" (click)="back()">Send back to the loan officer</button></div>
          <p class="hint mt-1">It must be someone other than the loan officer who sent the loan to credit.</p>
        </div>
      }
    }
  `,
})
export class LoanReview implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);
  @Input({ required: true }) id!: number;
  @Output() changed = new EventEmitter<void>();
  readonly r = signal<any>(null);
  readonly busy = signal(false);
  note = '';

  ngOnInit(): void {
    void this.act(async () => this.r.set(await firstValueFrom(this.http.get<any>(`/api/lending/applications/${this.id}/credit-review`))));
  }

  canReview(): boolean {
    return this.session.can('LON.CREDIT.EDIT');
  }

  saveDocs(): void {
    void this.act(async () => {
      this.r.set(await firstValueFrom(this.http.put<any>(`/api/lending/applications/${this.id}/credit-docs`, { items: this.r().documents.map((d: any) => ({ itemId: d.itemId, received: !!d.received, note: d.note })) })));
      this.toast.success('Checklist saved');
    });
  }

  recommend(): void {
    void this.act(async () => {
      this.r.set(await firstValueFrom(this.http.post<any>(`/api/lending/applications/${this.id}/credit-review/recommend`, { note: this.note })));
      this.note = '';
      this.toast.success('Recommended: it can now be approved');
      this.changed.emit();
    });
  }

  back(): void {
    void this.act(async () => {
      this.r.set(await firstValueFrom(this.http.post<any>(`/api/lending/applications/${this.id}/credit-review/return`, { note: this.note })));
      this.note = '';
      this.toast.success('Sent back to the loan officer');
      this.changed.emit();
    });
  }

  private async act(work: () => Promise<unknown>): Promise<void> {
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
