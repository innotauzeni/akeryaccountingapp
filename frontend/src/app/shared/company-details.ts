import { Component, computed, inject } from '@angular/core';
import { Session } from '../core/session';

/** The company's identity as it appears at the top of anything printed. */
@Component({
  selector: 'app-company-details',
  template: `
    <div>
      @if (settings()['print.showLogo'] === 'true') {
        <img [src]="settings()['brand.logo'] || ''" alt="" class="mb-2 max-h-16" [class.hidden]="!settings()['brand.logo']" />
      }
      <div class="text-2xl font-bold">{{ company()?.name }}</div>
      @if (company(); as c) {
        <div class="text-xs leading-5">
          @if (c.address) { <div class="whitespace-pre-line">{{ c.address }}</div> }
          @if (branch(); as b) { <div>{{ b.name }}@if (b.address && !b.headOffice) {: {{ b.address }}}</div> }
          @if (c.phone || c.email) { <div>@if (c.phone) {Tel: {{ c.phone }}} @if (c.email) { · {{ c.email }}}</div> }
          @if (c.website) { <div>{{ c.website }}</div> }
          @if (c.taxNumber || c.vatNumber) { <div>@if (c.taxNumber) {TIN: {{ c.taxNumber }}} @if (c.vatNumber) { · VAT: {{ c.vatNumber }}}</div> }
        </div>
      }
      <div class="text-xs whitespace-pre-line">{{ settings()['print.header'] }}</div>
    </div>
  `,
})
export class CompanyDetails {
  private readonly session = inject(Session);
  readonly settings = computed(() => this.session.me()?.settings ?? {});
  readonly company = computed(() => this.session.me()?.companies.find(c => c.id === this.session.me()?.companyId));
  readonly branch = computed(() => this.company()?.branches.find(b => b.id === this.session.me()?.branchId));
}
