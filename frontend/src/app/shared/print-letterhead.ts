import { Component, computed, inject, input } from '@angular/core';
import { Session } from '../core/session';

export interface InvoiceBank { currencyCode: string; bankName: string; bankBranch: string | null; accountName: string; accountNumber: string | null; swiftCode: string | null }

/** Appears only on paper: the company's name, logo and details, or its bank details, terms and footer. */
@Component({
  selector: 'app-letterhead',
  template: `
    @if (part() === 'head') {
      <div class="mb-4 hidden items-start justify-between border-b-2 border-slate-800 pb-3 print:flex">
        <div>
          <div class="text-2xl font-bold">{{ company() }}</div>
          <div class="text-sm whitespace-pre-line">{{ settings()['print.header'] }}</div>
        </div>
        @if (settings()['print.showLogo'] === 'true' && settings()['brand.logo']) { <img [src]="settings()['brand.logo']" alt="" class="max-h-20" /> }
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
  readonly company = computed(() => this.session.me()?.companies.find(c => c.id === this.session.me()?.companyId)?.name);
}
