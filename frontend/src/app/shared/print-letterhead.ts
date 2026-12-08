import { Component, computed, inject, input } from '@angular/core';
import { Session } from '../core/session';
import { CompanyDetails } from './company-details';

export interface InvoiceBank { currencyCode: string; bankName: string; bankBranch: string | null; accountName: string; accountNumber: string | null; swiftCode: string | null }

/** Appears only on paper: the company's name, logo and details, or its bank details, terms and footer. */
@Component({
  selector: 'app-letterhead',
  imports: [CompanyDetails],
  template: `
    @if (part() === 'head') {
      <div class="mb-4 hidden items-end justify-between gap-6 border-b-2 border-slate-800 pb-3 print:flex">
        <app-company-details />
        <div class="text-right text-xs">Printed {{ printed }}<br />by {{ by() }}</div>
      </div>
    } @else {
      <div class="mt-6 hidden space-y-3 border-t border-slate-400 pt-3 text-sm print:block">
        @if (invoice() && banks().length) {
          <div><strong>Bank details</strong>
            @for (b of banks(); track $index) {
              <div>{{ b.currencyCode }}: {{ b.bankName }}@if (b.bankBranch) {, {{ b.bankBranch }}} · {{ b.accountName }} · {{ b.accountNumber }}@if (b.swiftCode) { · SWIFT {{ b.swiftCode }}}</div>
            }
          </div>
        } @else if (invoice() && settings()['print.bankDetails']) { <div><strong>Bank details</strong><div class="whitespace-pre-line">{{ settings()['print.bankDetails'] }}</div></div> }
        @if (invoice() && settings()['print.terms']) { <div><strong>Terms</strong><div class="whitespace-pre-line">{{ settings()['print.terms'] }}</div></div> }
        <div class="text-center">{{ settings()['print.footer'] }}</div>
      </div>
    }
  `,
})
export class Letterhead {
  private readonly session = inject(Session);
  readonly part = input<'head' | 'foot'>('head');
  readonly invoice = input(false);
  readonly banks = input<InvoiceBank[]>([]);
  readonly settings = computed(() => this.session.me()?.settings ?? {});
  readonly by = computed(() => this.session.me()?.fullName);
  readonly printed = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}
