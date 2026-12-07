import { DecimalPipe } from '@angular/common';
import { Component, input, output } from '@angular/core';
import { Icon } from '../../shared/icon';

export interface TransferDetail {
  transfer: { id: number; number: string; date: string; fromBranchId: number; fromBranch: string; toBranchId: number; toBranch: string; reason: string; currencyCode: string | null; amount: number | null; value: number; status: string; receivedDate: string | null };
  lines: { id: number; product: string; quantity: number; value: number; received: number | null }[];
  entries: { journal: string; date: string; branch: string; account: string; debit: number; credit: number }[];
}

/** One transfer: what moved, and what it did to the ledger. */
@Component({
  selector: 'app-transfer-view',
  imports: [Icon, DecimalPipe],
  template: `
    @if (detail(); as d) {
      <div class="modal-backdrop">
        <div class="modal max-w-4xl" role="dialog" aria-modal="true">
          <div class="modal-head">
            <span class="modal-icon"><app-icon name="truck" /></span>
            <div class="mr-auto"><h2 class="text-lg font-bold">{{ d.transfer.number }}</h2>
              <p class="text-sm text-white/80">{{ d.transfer.fromBranch }} → {{ d.transfer.toBranch }} · sent {{ d.transfer.date }}
                @if (d.transfer.receivedDate) { · received {{ d.transfer.receivedDate }} } @else if (d.transfer.status === 'SENT') { · in transit } @else { · cancelled }</p></div>
            <button class="modal-close" (click)="closed.emit()" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="overflow-auto p-6">
            <p class="mb-3">{{ d.transfer.reason }} · <b>{{ d.transfer.currencyCode }} {{ (d.transfer.amount ?? d.transfer.value) | number: '1.2-2' }}</b></p>
            @if (d.lines.length) {
              <table class="w-full text-left">
                <thead class="grid-head"><tr><th class="p-2">Product</th><th class="p-2 text-right">Sent</th><th class="p-2 text-right">Received</th><th class="p-2 text-right">Value</th></tr></thead>
                <tbody>
                  @for (l of d.lines; track l.id) {
                    <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ l.product }}</td><td class="p-2 text-right">{{ l.quantity | number }}</td>
                      <td class="p-2 text-right" [class.text-red-600]="l.received !== null && l.received < l.quantity">{{ l.received === null ? '—' : (l.received | number) }}</td>
                      <td class="p-2 text-right">{{ l.value | number: '1.2-2' }}</td></tr>
                  }
                </tbody>
              </table>
            }
            @if (!receiving()) {
              <h3 class="mt-5 mb-2 font-bold">Ledger entries</h3>
              <table class="w-full text-left text-xs">
                <thead class="grid-head"><tr><th class="p-2">Journal</th><th class="p-2">Date</th><th class="p-2">Branch</th><th class="p-2">Account</th><th class="p-2 text-right">Debit</th><th class="p-2 text-right">Credit</th></tr></thead>
                <tbody>
                  @for (e of d.entries; track $index) {
                    <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ e.journal }}</td><td class="p-2">{{ e.date }}</td><td class="p-2">{{ e.branch }}</td><td class="p-2">{{ e.account }}</td>
                      <td class="p-2 text-right">{{ e.debit ? (e.debit | number: '1.2-2') : '' }}</td><td class="p-2 text-right">{{ e.credit ? (e.credit | number: '1.2-2') : '' }}</td></tr>
                  } @empty { <tr><td class="p-2 text-slate-500" colspan="6">No ledger entries.</td></tr> }
                </tbody>
              </table>
            }
            <ng-content />
          </div>
        </div>
      </div>
    }
  `,
})
export class TransferView {
  readonly detail = input.required<TransferDetail>();
  readonly receiving = input(false);
  readonly closed = output<void>();
}
