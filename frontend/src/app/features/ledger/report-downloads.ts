import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { today } from './journals';

interface Job { id: number; kind: string; title: string; status: 'QUEUED' | 'RUNNING' | 'DONE' | 'FAILED'; rows: number; bytes: number; error: string | null; createdAt: string; finishedAt: string | null }

const KINDS = [
  { slug: 'invoices', name: 'Sales invoices' }, { slug: 'credit-notes', name: 'Credit notes' },
  { slug: 'customer-debit-notes', name: 'Customer debit notes' }, { slug: 'bills', name: 'Supplier bills' }, { slug: 'debit-notes', name: 'Debit notes' },
];

/** Big reports are made in the background: ask, carry on working, and fetch the file here. */
@Component({
  imports: [FormsModule, DatePipe, DecimalPipe, Icon],
  template: `
    <div class="mb-4">
      <h1 class="text-2xl font-bold">Report downloads</h1>
      <p class="text-slate-500">Large reports are prepared in the background. Your files are kept for 7 days.</p>
    </div>

    <div class="card mb-4 flex flex-wrap items-end gap-2">
      <label><span class="label">Documents</span>
        <select class="input !w-56" [(ngModel)]="documentKind">@for (k of kinds; track k.slug) { <option [value]="k.slug">{{ k.name }}</option> }</select></label>
      <label><span class="label">From</span><input type="date" class="input !w-auto" [(ngModel)]="from" /></label>
      <label><span class="label">To</span><input type="date" class="input !w-auto" [(ngModel)]="to" /></label>
      <button class="btn" (click)="ask('documents')">Prepare list of documents</button>
      <button class="btn-light" (click)="ask('general-ledger')">Prepare general ledger</button>
    </div>

    <div class="card overflow-x-auto !p-0">
      <table class="w-full text-left">
        <thead class="grid-head text-xs uppercase"><tr><th class="px-3 py-2">Report</th><th class="px-3 py-2">Asked</th><th class="px-3 py-2">Status</th><th class="px-3 py-2 text-right">Rows</th><th class="px-3 py-2 text-right">Size</th><th class="px-3 py-2"></th></tr></thead>
        <tbody>
          @for (j of jobs(); track j.id) {
            <tr class="border-t border-slate-100 dark:border-slate-800">
              <td class="px-3 py-2">{{ j.title }}</td>
              <td class="px-3 py-2 whitespace-nowrap">{{ j.createdAt | date: 'dd MMM yyyy HH:mm' }}</td>
              <td class="px-3 py-2">
                @switch (j.status) {
                  @case ('DONE') { <span class="text-emerald-600">Ready</span> }
                  @case ('FAILED') { <span class="text-red-600" [title]="j.error ?? ''">Failed{{ j.error ? ': ' + j.error : '' }}</span> }
                  @default { <span class="text-amber-600">Being prepared…</span> }
                }
              </td>
              <td class="px-3 py-2 text-right tabular-nums">{{ j.status === 'DONE' ? (j.rows | number) : '' }}</td>
              <td class="px-3 py-2 text-right tabular-nums">{{ j.status === 'DONE' ? size(j.bytes) : '' }}</td>
              <td class="px-3 py-2 text-right whitespace-nowrap">
                @if (j.status === 'DONE') { <button class="btn-light" (click)="download(j)"><app-icon name="download" /> Download</button> }
                <button class="btn-light ml-1" (click)="remove(j)">Delete</button>
              </td>
            </tr>
          } @empty { <tr><td colspan="6" class="px-3 py-12 text-center text-slate-400">Nothing yet</td></tr> }
        </tbody>
      </table>
    </div>
  `,
})
export class ReportDownloads implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly jobs = signal<Job[]>([]);
  readonly kinds = KINDS;
  documentKind = 'invoices';
  from = `${today().slice(0, 4)}-01-01`;
  to = today();
  private timer: ReturnType<typeof setInterval> | undefined;

  ngOnInit(): void {
    this.refresh();
    this.timer = setInterval(() => { if (this.jobs().some(j => j.status === 'QUEUED' || j.status === 'RUNNING')) this.refresh(); }, 3000);
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }

  async refresh(): Promise<void> {
    try {
      this.jobs.set(await firstValueFrom(this.http.get<Job[]>('/api/report-jobs')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async ask(kind: 'documents' | 'general-ledger'): Promise<void> {
    try {
      await firstValueFrom(this.http.post('/api/report-jobs', { kind, from: this.from, to: this.to, documentKind: kind === 'documents' ? this.documentKind : null }));
      await this.refresh();
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async download(j: Job): Promise<void> {
    try {
      const blob = await firstValueFrom(this.http.get(`/api/report-jobs/${j.id}/download`, { responseType: 'blob' }));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${j.title.replace(/[^A-Za-z0-9._-]+/g, '-')}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async remove(j: Job): Promise<void> {
    try {
      await firstValueFrom(this.http.delete(`/api/report-jobs/${j.id}`));
      await this.refresh();
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  size(bytes: number): string {
    return bytes > 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
}
