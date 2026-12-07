import { DecimalPipe } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { today } from './stock-documents';
import { TransferDetail, TransferView } from './transfer-view';
import { TRANSFER_BADGE, TRANSFER_STATUS } from './transfers';

interface Row { type: string; id: number; number: string; date: string; from: string; to: string; value: number; status: string; receivedDate: string | null; journals: string | null }
interface Report { rows: Row[]; total: number; inTransit: number }

@Component({
  imports: [FormsModule, FormHead, Icon, DecimalPipe, TransferView],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="chart" title="Transfer report" subtitle="Everything moved between branches, and between your own bank and cash accounts" />
      <section class="section flex flex-wrap items-end gap-3 print:hidden">
        <label><span class="label">From</span><input type="date" class="input" name="from" [(ngModel)]="from" (change)="load()" /></label>
        <label><span class="label">To</span><input type="date" class="input" name="to" [(ngModel)]="to" (change)="load()" /></label>
        <label class="mr-auto"><span class="label">Type</span>
          <select class="input" name="type" [(ngModel)]="type" (change)="load()">
            <option value="">All</option><option>Branch stock</option><option>Branch money</option><option>Internal (bank/cash)</option>
          </select></label>
        @if (canExport) { <button class="btn-light" (click)="download()"><app-icon name="download" /> CSV</button> }
        <button class="btn-light" (click)="print()"><app-icon name="print" /> Print</button>
      </section>
      @if (report(); as r) {
        <div class="grid grid-cols-3 gap-3">
          <div class="card"><div class="text-2xl font-bold">{{ r.rows.length }}</div><div class="text-slate-500">Transfers</div></div>
          <div class="card"><div class="text-2xl font-bold">{{ r.total | number: '1.2-2' }}</div><div class="text-slate-500">Value moved</div></div>
          <div class="card"><div class="text-2xl font-bold" [class.text-amber-600]="r.inTransit">{{ r.inTransit | number: '1.2-2' }}</div><div class="text-slate-500">Still in transit</div></div>
        </div>
        <section class="section overflow-x-auto">
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-2">Date</th><th class="p-2">Type</th><th class="p-2">Number</th><th class="p-2">From</th><th class="p-2">To</th><th class="p-2 text-right">Value</th><th class="p-2">Status</th><th class="p-2">Journals</th><th class="p-2 print:hidden"></th></tr></thead>
            <tbody>
              @for (row of r.rows; track row.type + row.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-2 whitespace-nowrap">{{ row.date }}</td><td class="p-2">{{ row.type }}</td><td class="p-2 font-medium">{{ row.number }}</td><td class="p-2">{{ row.from }}</td><td class="p-2">{{ row.to }}</td>
                  <td class="p-2 text-right">{{ row.value | number: '1.2-2' }}</td>
                  <td class="p-2"><span class="badge" [class]="badge[row.status]">{{ label[row.status] ?? row.status }}</span></td>
                  <td class="p-2 text-xs">{{ row.journals }}</td>
                  <td class="p-2 print:hidden">@if (row.type !== 'Internal (bank/cash)') { <button class="action" (click)="open(row)" aria-label="Ledger entries"><app-icon name="eye" /></button> }</td>
                </tr>
              } @empty { <tr><td class="p-3 text-slate-500" colspan="9">No transfers in this period.</td></tr> }
            </tbody>
          </table>
        </section>
      }
    </div>
    @if (detail(); as d) { <app-transfer-view [detail]="d" (closed)="detail.set(null)" /> }
  `,
})
export class TransferReport implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);

  readonly canExport = inject(Session).can('RPT.TRANSFER.EXPORT');
  readonly badge = TRANSFER_BADGE;
  readonly label = TRANSFER_STATUS;
  readonly report = signal<Report | null>(null);
  readonly detail = signal<TransferDetail | null>(null);
  from = today().slice(0, 4) + '-01-01';
  to = today();
  type = '';

  ngOnInit(): void {
    this.load();
  }

  async load(): Promise<void> {
    try {
      const params = new HttpParams().set('from', this.from).set('to', this.to).set('type', this.type);
      this.report.set(await firstValueFrom(this.http.get<Report>('/api/reports/transfers', { params })));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async open(row: Row): Promise<void> {
    try {
      const type = row.type === 'Branch money' ? 'money' : 'stock';
      this.detail.set(await firstValueFrom(this.http.get<TransferDetail>(`/api/transfers/${type}/${row.id}`)));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  download(): void {
    // A leading apostrophe stops a spreadsheet running text that looks like a formula.
    const cell = (v: unknown) => `"${String(v ?? '').replace(/^[=+@-]/, "'$&").replace(/"/g, '""')}"`;
    const lines = [['Date', 'Type', 'Number', 'From', 'To', 'Value', 'Status', 'Received', 'Journals'],
      ...this.report()!.rows.map(r => [r.date, r.type, r.number, r.from, r.to, r.value, this.label[r.status] ?? r.status, r.receivedDate, r.journals])];
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([lines.map(l => l.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
    link.download = `transfers-${this.from}-to-${this.to}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  print(): void {
    window.print();
  }
}
