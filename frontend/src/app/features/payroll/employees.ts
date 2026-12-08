import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { today } from '../inventory/stock-documents';
import { PayrollSetup } from './setup';

interface Employee { id: number; code: string; fullName: string; jobTitle: string | null; currencyCode: string; basicSalary: number; startDate: string; endDate: string | null; [key: string]: any }
interface Data { employees: Employee[]; items: { employeeId: number; itemId: number; amount: number }[] }

@Component({
  imports: [FormsModule, FormHead, Icon, DecimalPipe],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="users" title="Employees" subtitle="Who is paid, how much, and into which account" />
      <section class="section overflow-x-auto">
        <div class="mb-3 flex flex-wrap gap-3">
          <input class="input mr-auto max-w-sm" placeholder="Search name or code…" name="q" [(ngModel)]="q" aria-label="Search" />
          @if (canCreate) { <button class="btn" (click)="open(null)"><app-icon name="plus" /> New employee</button> }
        </div>
        <table class="w-full text-left">
          <thead class="grid-head"><tr><th class="p-2">Code</th><th class="p-2">Name</th><th class="p-2">Job</th><th class="p-2 text-right">Basic salary</th><th class="p-2">Since</th><th class="p-2">Until</th><th class="p-2"></th></tr></thead>
          <tbody>
            @for (e of shown(); track e.id) {
              <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ e.code }}</td><td class="p-2 font-medium">{{ e.fullName }}</td><td class="p-2">{{ e.jobTitle }}</td>
                <td class="p-2 text-right">{{ e.currencyCode }} {{ e.basicSalary | number: '1.2-2' }}</td><td class="p-2">{{ e.startDate }}</td><td class="p-2">{{ e.endDate }}</td>
                <td class="p-2 text-right">@if (canEdit) { <button class="action" (click)="open(e)" aria-label="Edit"><app-icon name="pencil" /></button> }</td></tr>
            } @empty { <tr><td colspan="7" class="p-3 text-slate-500">No employees yet.</td></tr> }
          </tbody>
        </table>
      </section>
    </div>

    @if (editing() && setup(); as s) {
      <div class="modal-backdrop">
        <form class="modal max-w-4xl" (ngSubmit)="save()" role="dialog" aria-modal="true">
          <div class="modal-head">
            <span class="modal-icon"><app-icon name="user" /></span>
            <div class="mr-auto"><h2 class="text-lg font-bold">{{ id ? 'Edit employee' : 'New employee' }}</h2><p class="text-sm text-white/80">Allowances and deductions repeat every month</p></div>
            <button type="button" class="modal-close" (click)="editing.set(false)" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="grid gap-3 overflow-y-auto p-6 sm:grid-cols-3">
            <label class="sm:col-span-2"><span class="label">Full name *</span><input class="input" name="fullName" [(ngModel)]="form['fullName']" required /></label>
            <label><span class="label">Job title</span><input class="input" name="jobTitle" [(ngModel)]="form['jobTitle']" /></label>
            <label><span class="label">National ID</span><input class="input" name="nationalId" [(ngModel)]="form['nationalId']" /></label>
            <label><span class="label">NSSA number</span><input class="input" name="nssaNumber" [(ngModel)]="form['nssaNumber']" /></label>
            <label><span class="label">Email</span><input type="email" class="input" name="email" [(ngModel)]="form['email']" /></label>
            <label><span class="label">Paid in</span><select class="input" name="currencyCode" [(ngModel)]="form['currencyCode']">@for (c of s.currencies; track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select></label>
            <label><span class="label">Basic salary per month *</span><input type="number" min="0" step="any" class="input" name="basicSalary" [(ngModel)]="form['basicSalary']" required /></label>
            <label><span class="label">Tax credit per month</span><input type="number" min="0" step="any" class="input" name="taxCredit" [(ngModel)]="form['taxCredit']" />
              <span class="hint">e.g. elderly, blind or disabled credit</span></label>
            <label><span class="label">Bank</span><input class="input" name="bankName" [(ngModel)]="form['bankName']" /></label>
            <label><span class="label">Account number</span><input class="input" name="bankAccount" [(ngModel)]="form['bankAccount']" /></label>
            <label><span class="label">Cost centre</span><select class="input" name="costCentreId" [(ngModel)]="form['costCentreId']"><option [ngValue]="null">None</option>@for (k of s.costCentres; track k.id) { <option [ngValue]="k.id">{{ k.name }}</option> }</select></label>
            <label><span class="label">Started *</span><input type="date" class="input" name="startDate" [(ngModel)]="form['startDate']" required /></label>
            <label><span class="label">Left on</span><input type="date" class="input" name="endDate" [(ngModel)]="form['endDate']" /></label>
            @if (s.items.length) {
              <h3 class="mt-2 font-bold sm:col-span-3">Every month</h3>
              @for (i of s.items; track i.id) {
                <label><span class="label">{{ i.name }} ({{ i.kind.toLowerCase() }})</span><input type="number" min="0" step="any" class="input" [name]="'item' + i.id" [attr.name]="'item' + i.id" [(ngModel)]="amounts[i.id]" /></label>
              }
            }
          </div>
          <div class="modal-foot"><button type="button" class="btn-light" (click)="editing.set(false)">Cancel</button><button class="btn">Save employee</button></div>
        </form>
      </div>
    }
  `,
})
export class Employees implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);

  readonly canCreate = this.session.can('PAY.EMPLOYEE.CREATE');
  readonly canEdit = this.session.can('PAY.EMPLOYEE.EDIT');
  readonly data = signal<Data | null>(null);
  readonly setup = signal<PayrollSetup | null>(null);
  readonly editing = signal(false);
  q = '';
  id = 0;
  form: Record<string, any> = {};
  amounts: Record<number, number | null> = {};

  async ngOnInit(): Promise<void> {
    await this.load();
    try {
      this.setup.set(await firstValueFrom(this.http.get<PayrollSetup>('/api/payroll/setup')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  shown(): Employee[] {
    const q = this.q.toLowerCase();
    return (this.data()?.employees ?? []).filter(e => `${e.code} ${e.fullName}`.toLowerCase().includes(q));
  }

  open(e: Employee | null): void {
    this.id = e?.id ?? 0;
    this.form = e ? { ...e } : { currencyCode: 'USD', startDate: today(), costCentreId: null, taxCredit: 0 };
    this.amounts = Object.fromEntries((this.data()?.items ?? []).filter(i => i.employeeId === e?.id).map(i => [i.itemId, i.amount]));
    this.editing.set(true);
  }

  async save(): Promise<void> {
    const body: Record<string, any> = Object.fromEntries(Object.entries(this.form).map(([k, v]) => [k, v === '' ? null : v]));
    body['items'] = Object.entries(this.amounts).filter(([, amount]) => amount).map(([itemId, amount]) => ({ itemId: Number(itemId), amount }));
    try {
      await firstValueFrom(this.id ? this.http.put(`/api/payroll/employees/${this.id}`, body) : this.http.post('/api/payroll/employees', body));
      this.editing.set(false);
      this.toast.success('Saved');
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  private async load(): Promise<void> {
    try {
      this.data.set(await firstValueFrom(this.http.get<Data>('/api/payroll/employees')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
