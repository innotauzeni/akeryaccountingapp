import { Component, inject, input, output } from '@angular/core';
import { Session } from '../../core/session';
import { Icon } from '../../shared/icon';
import { CompanyDetails } from '../../shared/company-details';

export interface SheetData {
  title: string;
  number: string;
  /** Who it is addressed to, e.g. ["Supplier", "Maker Ltd"]. */
  party: [string, string];
  /** Address and tax numbers under the name. */
  partyDetails?: string[];
  /** Blocks under the totals, such as bank details and terms. */
  blocks?: [string, string][];
  facts: [string, string][];
  headings: string[];
  rows: (string | number)[][];
  totals: [string, string][];
  notes?: string | null;
  signature?: string;
  /** Internal documents such as payslips leave off the customer footer. */
  noFooter?: boolean;
}

/** A document laid out for paper, shown over the screen. Printing prints only this. */
@Component({
  selector: 'app-sheet',
  imports: [Icon, CompanyDetails],
  template: `
    <div class="sheet-backdrop modal-backdrop !items-start overflow-auto">
      <div class="w-full max-w-3xl">
        <div class="mb-3 flex justify-end gap-2 print:hidden">
          <button class="btn" (click)="print()"><app-icon name="print" /> Print or save as PDF</button>
          <button class="btn-light" (click)="closed.emit()">Close</button>
        </div>
        <article class="sheet rounded-lg bg-white p-10 text-slate-900 shadow-2xl">
          <header class="flex items-start justify-between gap-6 border-b-4 border-[var(--primary)] pb-4">
            <app-company-details />
            <div class="text-right">
              <div class="text-2xl font-bold tracking-wide uppercase">{{ data().title }}</div>
              <div class="font-semibold">{{ data().number }}</div>
            </div>
          </header>
          <div class="mt-4 flex justify-between gap-6">
            <div><div class="text-xs text-slate-500 uppercase">{{ data().party[0] }}</div><div class="text-lg font-semibold">{{ data().party[1] }}</div>
              @for (line of data().partyDetails; track $index) { <div class="text-sm">{{ line }}</div> }</div>
            <dl class="text-right text-sm">
              @for (f of data().facts; track f[0]) { @if (f[1]) { <div><dt class="inline text-slate-500">{{ f[0] }}: </dt><dd class="inline font-medium">{{ f[1] }}</dd></div> } }
            </dl>
          </div>
          <table class="mt-6 w-full text-sm">
            <thead><tr class="border-b-2 border-slate-800">@for (h of data().headings; track h; let first = $first) { <th class="py-2" [class]="first ? 'text-left' : 'text-right'">{{ h }}</th> }</tr></thead>
            <tbody>
              @for (row of data().rows; track $index) {
                <tr class="border-b border-slate-200">@for (cell of row; track $index; let first = $first) { <td class="py-2" [class]="first ? 'text-left' : 'text-right'">{{ cell }}</td> }</tr>
              }
            </tbody>
          </table>
          @if (data().totals.length) {
            <div class="mt-4 ml-auto w-64 text-sm">
              @for (t of data().totals; track t[0]; let last = $last) {
                <div class="flex justify-between py-0.5" [class]="last ? 'border-t-2 border-slate-800 text-base font-bold' : ''"><span>{{ t[0] }}</span><span>{{ t[1] }}</span></div>
              }
            </div>
          }
          @if (data().notes) { <p class="mt-4 text-sm whitespace-pre-line">{{ data().notes }}</p> }
          @for (b of data().blocks; track b[0]) { <div class="mt-4 text-sm"><strong>{{ b[0] }}</strong><div class="whitespace-pre-line">{{ b[1] }}</div></div> }
          @if (data().signature) {
            <div class="mt-14 flex gap-10 text-sm"><div class="flex-1 border-t border-slate-800 pt-1">{{ data().signature }}: name and signature</div><div class="w-40 border-t border-slate-800 pt-1">Date</div></div>
          }
          @if (!data().noFooter) { <footer class="mt-8 text-center text-xs text-slate-500">{{ settings()['print.footer'] }}</footer> }
        </article>
      </div>
    </div>
  `,
})
export class Sheet {
  private readonly session = inject(Session);
  readonly data = input.required<SheetData>();
  readonly closed = output<void>();

  settings(): Record<string, string> {
    return this.session.me()?.settings ?? {};
  }

  print(): void {
    window.print();
  }
}

export const money = (n: number): string => n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
