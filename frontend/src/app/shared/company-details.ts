import { Component, computed, inject, input } from '@angular/core';
import { Session } from '../core/session';

/** The company's identity as it appears at the top of anything printed. */
@Component({
  selector: 'app-company-details',
  template: `
    <div>
      @if (showLogo() && settings()['print.showLogo'] === 'true') {
        <img [src]="settings()['brand.logo'] || ''" alt="" class="mb-2 max-h-16" [class.hidden]="!settings()['brand.logo']" />
      }
      <div class="text-2xl font-bold">{{ heading() }}</div>
      @if (company(); as c) {
        <div class="text-xs leading-5">
          @if (heading() !== c.name) { <div>A trading name of {{ c.name }}</div> }
          @if (c.address) { <div class="whitespace-pre-line">{{ c.address }}</div> }
          @if (branch(); as b) { <div>{{ b.name }}@if (b.address && !b.headOffice) {: {{ b.address }}}</div> }
          @if (phone() || email()) { <div>@if (phone()) {Tel: {{ phone() }}} @if (email()) { · {{ email() }}}</div> }
          @if (c.website) { <div>{{ c.website }}</div> }
          @if (c.taxNumber || c.vatNumber || c.bpNumber) { <div>@if (c.taxNumber) {TIN: {{ c.taxNumber }}} @if (c.vatNumber) { · VAT: {{ c.vatNumber }}} @if (c.bpNumber) { · BP: {{ c.bpNumber }}}</div> }
        </div>
      }
      <div class="text-xs whitespace-pre-line">{{ settings()['print.header'] }}</div>
    </div>
  `,
})
export class CompanyDetails {
  private readonly session = inject(Session);
  readonly showLogo = input(true);
  readonly settings = computed(() => this.session.me()?.settings ?? {});
  readonly company = computed(() => this.session.me()?.companies.find(c => c.id === this.session.me()?.companyId));
  readonly branch = computed(() => this.company()?.branches.find(b => b.id === this.session.me()?.branchId));
  readonly heading = computed(() => this.branch()?.tradingName || this.company()?.tradingName || this.company()?.name);
  readonly phone = computed(() => this.branch()?.phone || this.company()?.phone);
  readonly email = computed(() => this.branch()?.email || this.company()?.email);
}
