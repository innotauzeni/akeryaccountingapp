import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { HasPermission } from '../../core/access';
import { message, Session } from '../../core/session';
import { downloadCsv } from '../../shared/csv';
import { Details, DetailsPopup } from '../../shared/details';
import { Icon } from '../../shared/icon';
import { Pager } from '../../shared/pager';
import { Toast } from '../../shared/toast';

interface Row { id: number; createdAt: string; userName: string | null; userEmail: string; action: string; entity: string; entityId: string; changes: string[]; ipAddress: string; isp: string | null; location: string | null; locationSource: string | null; deviceType: string | null; device: string | null }

const EVENTS = ['CREATE', 'UPDATE', 'SAVE', 'DELETE', 'SUBMIT', 'APPROVE', 'REJECT', 'POST', 'REVERSE', 'LOCK', 'UNLOCK', 'OPEN', 'CLOSE', 'FISCALISE', 'RECONCILE', 'RESET_PASSWORD', 'CHANGE_PASSWORD', 'END_SESSION', 'SIGN_IN_AS'];
const RECORDS = ['Account', 'ApprovalRule', 'Branch', 'BranchAccess', 'Company', 'CUSTOMER', 'Depreciation', 'EmailConfig', 'ExchangeRate', 'FiscalDevice', 'FixedAsset', 'Journal', 'NumberSequence', 'PAYMENT', 'Period', 'Product', 'PURCHASE_BILL', 'RECEIPT', 'Role', 'SALES_INVOICE', 'Setting', 'SUPPLIER', 'TaxCode', 'User'];

@Component({
  imports: [FormsModule, DatePipe, DetailsPopup, Icon, Pager, HasPermission],
  template: `
    <div class="page-head">
      <div class="mr-auto">
        <h1 class="text-2xl font-bold">Audit trail</h1>
        <p class="text-slate-500">Every create, change, approval and posting, with who did it and from where</p>
      </div>
      <input class="input !w-64" placeholder="Search user, record, IP" aria-label="Search audit" [(ngModel)]="query" (ngModelChange)="search()" />
      <select class="input !w-44" aria-label="Event" [(ngModel)]="event" (ngModelChange)="apply()">
        <option value="">All events</option>@for (e of events; track e) { <option [value]="e">{{ words(e) }}</option> }
      </select>
      <select class="input !w-48" aria-label="Record" [(ngModel)]="record" (ngModelChange)="apply()">
        <option value="">All records</option>@for (r of records; track r) { <option [value]="r">{{ words(r) }}</option> }
      </select>
      <label><span class="label">From</span><input type="date" class="input !w-auto" [(ngModel)]="from" (change)="apply()" /></label>
      <label><span class="label">To</span><input type="date" class="input !w-auto" [(ngModel)]="to" (change)="apply()" /></label>
      <button *hasPermission="'LOG.AUDIT.EXPORT'" class="btn-light" (click)="export()"><app-icon name="download" /> Export</button>
    </div>

    <div class="card overflow-x-auto !p-0">
      <table class="w-full text-left">
        <thead class="grid-head text-xs uppercase"><tr><th class="px-4 py-3">When / who</th><th class="px-4 py-3">Record</th><th class="px-4 py-3">Event</th><th class="px-4 py-3">Changes</th><th class="px-4 py-3">IP / network</th><th class="px-4 py-3">Location</th><th class="px-4 py-3">Device</th><th></th></tr></thead>
        <tbody>
          @for (r of rows(); track r.id) {
            <tr class="border-t border-slate-100 align-top even:bg-slate-50 dark:border-slate-800 dark:even:bg-slate-800/30">
              <td class="px-4 py-3 whitespace-nowrap"><div class="font-semibold">{{ r.userName ?? r.userEmail }}</div><div class="text-xs text-slate-400">{{ r.userName ? r.userEmail : '' }}</div><div class="text-xs text-slate-500">{{ r.createdAt | date: 'dd MMM yyyy HH:mm' }}</div></td>
              <td class="px-4 py-3 whitespace-nowrap"><span class="font-semibold">{{ words(r.entity) }}</span> <span class="text-slate-400">#{{ r.entityId }}</span></td>
              <td class="px-4 py-3"><span class="badge whitespace-nowrap" [class]="colour(r.action)">{{ words(r.action) }}</span></td>
              <td class="max-w-md px-4 py-3 text-xs text-slate-500">@for (c of r.changes; track $index) { <div class="break-all">{{ c }}</div> }</td>
              <td class="px-4 py-3 text-xs"><div>{{ r.ipAddress }}</div><div class="text-slate-400">{{ r.isp }}</div></td>
              <td class="px-4 py-3 text-xs"><div>{{ r.location ?? '—' }}</div><div class="text-slate-400">{{ r.locationSource === 'ip' ? 'Approximate (from IP)' : r.locationSource === 'browser' ? 'From the browser' : '' }}</div></td>
              <td class="px-4 py-3 text-xs"><div>{{ r.deviceType }}</div><div class="text-slate-400">{{ r.device }}</div></td>
              <td class="px-3 py-2"><button class="action" title="View details" aria-label="View details" (click)="open(r)"><app-icon name="eye" /></button></td>
            </tr>
          } @empty { <tr><td colspan="8" class="px-4 py-12 text-center text-slate-400">No records match</td></tr> }
        </tbody>
      </table>
      <app-pager class="block border-t border-slate-200 p-3 dark:border-slate-800" [total]="total()" [page]="page()" (pageChange)="page.set($event); load()" [size]="size()" (sizeChange)="size.set($event); load()" />
    </div>
    @if (detail(); as d) { <app-details [data]="d" (closed)="detail.set(null)" /> }
  `,
})
export class AuditTrail implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly events = EVENTS;
  readonly records = RECORDS;
  readonly rows = signal<Row[]>([]);
  readonly total = signal(0);
  readonly page = signal(0);
  readonly size = signal(inject(Session).pageSize);
  readonly detail = signal<Details | null>(null);
  query = '';
  event = '';
  record = '';
  from = '';
  to = '';
  private timer?: ReturnType<typeof setTimeout>;

  ngOnInit(): void {
    this.load();
  }

  search(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.apply(), 300);
  }

  apply(): void {
    this.page.set(0);
    this.load();
  }

  words(code: string): string {
    const spaced = code.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
    return spaced.charAt(0).toUpperCase() + spaced.slice(1);
  }

  colour(action: string): string {
    return ['CREATE', 'APPROVE', 'POST'].includes(action) ? 'badge-green' : ['DELETE', 'REJECT', 'REVERSE'].includes(action) ? 'badge-red' : 'badge-amber';
  }

  private fetch(page: number, size: number) {
    return firstValueFrom(this.http.get<{ items: Row[]; total: number }>('/api/audit', {
      params: { page, size, q: this.query, f_action: this.event, f_entity: this.record, from: this.from, to: this.to },
    }));
  }

  async load(): Promise<void> {
    await this.run(async () => {
      const found = await this.fetch(this.page(), this.size());
      this.rows.set(found.items);
      this.total.set(found.total);
    });
  }

  async open(r: Row): Promise<void> {
    await this.run(async () => this.detail.set(await firstValueFrom(this.http.get<Details>(`/api/audit/${r.id}`))));
  }

  async export(): Promise<void> {
    await this.run(async () => {
      const all: Row[] = [];
      for (let page = 0; page < 25; page++) {
        const found = await this.fetch(page, 200);
        all.push(...found.items);
        if (all.length >= found.total) break;
      }
      downloadCsv('audit-trail.csv', [['When', 'User', 'Record', 'Id', 'Event', 'Changes', 'IP', 'Location', 'Device'],
        ...all.map(r => [r.createdAt, r.userEmail, r.entity, r.entityId, r.action, r.changes.join('; '), r.ipAddress, r.location ?? '', r.device ?? ''])]);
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
