import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Pager } from '../../shared/pager';
import { Toast } from '../../shared/toast';
import { today } from '../ledger/journals';

interface Run { id: number; monthEnd: string; total: number; status: string; createdBy: string }

@Component({
  imports: [FormsModule, DatePipe, DecimalPipe, Pager],
  template: `
    <div class="page-head">
      <div class="mr-auto">
        <h1 class="text-2xl font-bold">Depreciation</h1>
        <p class="text-slate-500">Charges every month not yet charged, up to the month you choose, for assets of this branch.</p>
      </div>
      @if (!session.me()?.branchId) { <span class="badge badge-amber">Select a branch</span> }
      @else if (session.can('FAS.DEPRECIATION.CREATE')) {
        <input type="month" class="input !w-auto" aria-label="Month" [(ngModel)]="month" />
        <button class="btn" (click)="run()">Run depreciation</button>
      }
    </div>
    <div class="card !p-0">
      <table class="w-full text-left">
        <thead class="grid-head text-xs uppercase"><tr><th class="px-4 py-3">Month ending</th><th class="px-4 py-3 text-right">Amount</th><th class="px-4 py-3">Run by</th><th class="px-4 py-3">Status</th><th></th></tr></thead>
        <tbody>
          @for (r of visible(); track r.id) {
            <tr class="border-t border-slate-100 dark:border-slate-800">
              <td class="px-4 py-2.5">{{ r.monthEnd | date: 'dd MMM yyyy' }}</td><td class="px-4 py-2.5 text-right tabular-nums">{{ r.total | number: '1.2-2' }}</td>
              <td class="px-4 py-2.5">{{ r.createdBy }}</td><td class="px-4 py-2.5"><span class="badge" [class.badge-green]="r.status === 'POSTED'">{{ r.status }}</span></td>
              <td class="px-3 text-right">@if (r.id === latest() && session.can('FAS.DEPRECIATION.REVERSE')) { <button class="btn-light" (click)="reverse(r)">Reverse</button> }</td>
            </tr>
          } @empty { <tr><td colspan="5" class="px-4 py-10 text-center text-slate-400">No depreciation has been run</td></tr> }
        </tbody>
      </table>
      <app-pager class="block border-t border-slate-200 p-3 dark:border-slate-800" [total]="runs().length" [(page)]="page" [(size)]="size" />
    </div>
  `,
})
export class Depreciation implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly runs = signal<Run[]>([]);
  readonly page = signal(0);
  readonly size = signal(inject(Session).pageSize);
  month = today().slice(0, 7);

  ngOnInit(): void {
    this.load();
  }

  visible(): Run[] {
    return this.runs().slice(this.page() * this.size(), (this.page() + 1) * this.size());
  }

  latest(): number | undefined {
    return this.runs().find(r => r.status === 'POSTED')?.id;
  }

  async load(): Promise<void> {
    await this.attempt(async () => this.runs.set(await firstValueFrom(this.http.get<Run[]>('/api/depreciation'))));
  }

  async run(): Promise<void> {
    await this.attempt(async () => {
      const result = await firstValueFrom(this.http.post<{ total: number; assets: number }>('/api/depreciation', { month: this.month }));
      this.toast.success(`${result.assets} assets charged, ${result.total}`);
      await this.load();
    });
  }

  async reverse(r: Run): Promise<void> {
    if (!confirm('Reverse this depreciation run?')) return;
    await this.attempt(async () => {
      await firstValueFrom(this.http.post(`/api/depreciation/${r.id}/reverse`, {}));
      await this.load();
    });
  }

  private async attempt(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
