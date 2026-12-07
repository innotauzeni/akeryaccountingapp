import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Pager } from '../../shared/pager';
import { Toast } from '../../shared/toast';
import { BADGE } from './common';

interface Client { id: number; code: string; fullName: string; phone: string | null; email: string | null; nationalId: string | null; city: string | null; status: string }

@Component({
  imports: [FormsModule, FormHead, Icon, Pager, RouterLink],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="users" title="Client onboarding" subtitle="Board loan clients with KYC, guarantors and collateral" />
      <div class="flex flex-wrap gap-3">
        <input class="input max-w-xl flex-1" placeholder="Search name, code, phone, email or ID…" name="q" [(ngModel)]="q" (ngModelChange)="page.set(0); load()" aria-label="Search" />
        <select class="input !w-auto" name="status" [(ngModel)]="status" (change)="page.set(0); load()" aria-label="Status">
          <option value="">All statuses</option><option value="PENDING">Pending</option><option value="APPROVED">Approved</option><option value="REJECTED">Rejected</option><option value="BLOCKED">Blocked</option>
        </select>
        @if (canCreate) { <a class="btn ml-auto" routerLink="/lending/clients/new"><app-icon name="plus" /> New loan client</a> }
      </div>
      @if (!rows().length && loaded()) {
        <section class="section py-14 text-center">
          <app-icon name="users" class="!h-16 !w-16 text-slate-300" />
          <h2 class="!border-0 !pb-0 mt-3">No loan clients</h2>
          <p class="mb-4 text-slate-500">Loan clients are kept apart from your trade customers.</p>
          @if (canCreate) { <a class="btn" routerLink="/lending/clients/new"><app-icon name="plus" /> Create first client</a> }
        </section>
      } @else {
        <section class="section overflow-x-auto">
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-3">Code</th><th class="p-3">Name</th><th class="p-3">National ID</th><th class="p-3">Phone</th><th class="p-3">City</th><th class="p-3">Status</th><th class="p-3"></th></tr></thead>
            <tbody>
              @for (c of rows(); track c.id) {
                <tr class="cursor-pointer border-b border-slate-100 dark:border-slate-800" (click)="open(c.id)">
                  <td class="p-3">{{ c.code }}</td><td class="p-3 font-medium">{{ c.fullName }}</td><td class="p-3">{{ c.nationalId }}</td><td class="p-3">{{ c.phone }}</td><td class="p-3">{{ c.city }}</td>
                  <td class="p-3"><span class="badge" [class]="badge[c.status]">{{ c.status }}</span></td>
                  <td class="p-3 text-right"><button class="action" aria-label="View"><app-icon name="eye" /></button></td>
                </tr>
              }
            </tbody>
          </table>
          <div class="mt-3"><app-pager [total]="total()" [page]="page()" (pageChange)="page.set($event); load()" [size]="size()" (sizeChange)="size.set($event); load()" /></div>
        </section>
      }
    </div>
  `,
})
export class LoanClients implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly router = inject(Router);

  readonly canCreate = inject(Session).can('LON.CLIENT.CREATE');
  readonly badge = BADGE;
  readonly rows = signal<Client[]>([]);
  readonly total = signal(0);
  readonly page = signal(0);
  readonly size = signal(20);
  readonly loaded = signal(false);
  q = '';
  status = '';

  ngOnInit(): void {
    this.load();
  }

  open(id: number): void {
    this.router.navigate(['/lending/clients', id]);
  }

  async load(): Promise<void> {
    try {
      const params = new HttpParams().set('q', this.q).set('f_status', this.status).set('page', this.page()).set('size', this.size());
      const result = await firstValueFrom(this.http.get<{ items: Client[]; total: number }>('/api/lending/clients', { params }));
      this.rows.set(result.items);
      this.total.set(result.total);
      this.loaded.set(true);
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
