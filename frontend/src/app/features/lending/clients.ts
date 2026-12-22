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
import { csvRecords, downloadCsv } from '../../shared/csv';
import { BADGE } from './common';

const HEADINGS = ['FirstName', 'MiddleName', 'LastName', 'Nickname', 'NationalId', 'DateOfBirth', 'Phone', 'Email', 'Address', 'City', 'Country', 'Employer', 'MonthlyIncome'];

interface Client { id: number; code: string; fullName: string; nickname: string | null; phone: string | null; email: string | null; nationalId: string | null; city: string | null; status: string }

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
        @if (canCreate) {
          <button type="button" class="btn-light ml-auto" (click)="template()">Import template</button>
          <label class="btn-light">Import clients<input type="file" accept=".csv" class="sr-only" aria-label="Import loan clients file" (change)="importFile($event)" /></label>
          <a class="btn" routerLink="/lending/clients/new"><app-icon name="plus" /> New loan client</a>
        }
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
                  <td class="p-3">{{ c.code }}</td><td class="p-3 font-medium">{{ c.fullName }}@if (c.nickname) { <span class="text-slate-500"> ({{ c.nickname }})</span> }</td><td class="p-3">{{ c.nationalId }}</td><td class="p-3">{{ c.phone }}</td><td class="p-3">{{ c.city }}</td>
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

  template(): void {
    downloadCsv('loan_clients_import_template.csv', [HEADINGS]);
  }

  async importFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const records = csvRecords(await file.text());
      if (!records.length) throw new Error('The file has headings but no rows');
      const rows = records.map(v => ({
        firstName: v('FirstName') || null, middleName: v('MiddleName') || null, lastName: v('LastName') || null, nickname: v('Nickname') || null, fullName: v('FullName') || null, nationalId: v('NationalId') || null, dateOfBirth: v('DateOfBirth') || null, phone: v('Phone') || null, email: v('Email') || null,
        address: v('Address') || null, city: v('City') || null, country: v('Country') || null, employer: v('Employer') || null,
        monthlyIncome: v('MonthlyIncome') ? Number(v('MonthlyIncome')!.replace(/,/g, '')) : null,
      }));
      if (rows.some(r => Number.isNaN(r.monthlyIncome))) throw new Error('A monthly income is not a number');
      const r = await firstValueFrom(this.http.post<{ created: number }>('/api/lending/clients/import', rows));
      this.toast.success(`${r.created} clients imported as pending: add their documents and approve them`);
      this.page.set(0);
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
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
