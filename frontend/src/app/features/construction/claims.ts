import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';
import { Toast } from '../../shared/toast';

/** Every progress claim and retention release, and what is still owed on each. */
@Component({
  imports: [DecimalPipe, RouterLink],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Claims and certificates</h1><p class="text-slate-500">What has been claimed from clients, and what they still owe</p></div>
      <a class="btn-light" routerLink="/construction">Projects</a></div>
    <div class="card overflow-x-auto !p-0"><table class="w-full text-left"><thead class="text-slate-500"><tr><th class="px-3 py-2">Date</th><th class="px-3 py-2">Job</th><th class="px-3 py-2">Claim</th><th class="px-3 py-2">Invoice</th><th class="px-3 py-2 text-right">Claimed</th><th class="px-3 py-2 text-right">Retention</th><th class="px-3 py-2 text-right">Owing</th></tr></thead>
      <tbody>@for (k of rows(); track k.id) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-3 py-2">{{ k.claimDate }}</td><td class="px-3 py-2"><a class="underline" [routerLink]="['/construction', k.projectId]">{{ k.code }} {{ k.name }}</a><div class="text-xs text-slate-500">{{ k.client }}</div></td>
        <td class="px-3 py-2">{{ k.kind === 'RETENTION' ? 'Retention release' : 'Progress claim ' + k.number }}</td><td class="px-3 py-2">{{ k.invoiceId ? (k.invoice ?? 'draft') : 'brought forward' }} <span class="text-xs text-slate-500">{{ k.status?.toLowerCase() }}</span></td>
        <td class="px-3 py-2 text-right tabular-nums">{{ k.thisClaim | number: '1.2-2' }}</td><td class="px-3 py-2 text-right tabular-nums">{{ k.retention | number: '1.2-2' }}</td><td class="px-3 py-2 text-right tabular-nums" [class.text-red-600]="k.status === 'POSTED' && k.owing > 0">{{ k.status === 'POSTED' ? (k.owing | number: '1.2-2') : '' }}</td></tr> }
      @empty { <tr><td colspan="7" class="px-3 py-8 text-center text-slate-400">No claims yet</td></tr> }</tbody></table></div>
  `,
})
export class ClaimsList implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly rows = signal<any[]>([]);

  ngOnInit(): void {
    firstValueFrom(this.http.get<any[]>('/api/construction/claims')).then(r => this.rows.set(r)).catch(e => this.toast.error(message(e)));
  }
}
