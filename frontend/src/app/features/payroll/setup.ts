import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';

export interface TaxTable { currencyCode: string; name: string; aidsLevy: number; nssaEmployee: number; nssaEmployer: number; nssaCeiling: number | null; trainingLevy: number; bands: string; confirmedBy?: string | null; source?: string }
export interface PayItem { id: number; name: string; kind: 'EARNING' | 'DEDUCTION'; taxable: boolean; pensionable: boolean }
export interface PayrollSetup { currencies: { id: string; name: string }[]; templates: TaxTable[]; tables: TaxTable[]; items: PayItem[]; costCentres: { id: number; name: string }[] }
interface Band { lower: number; rate: number; deduct: number }

@Component({
  imports: [FormsModule, FormHead],
  template: `
    <div class="mx-auto max-w-4xl space-y-4">
      <app-form-head icon="settings" title="Tax tables &amp; pay items" subtitle="The figures every pay run is worked out from" />
      @if (setup(); as s) {
        <section class="section">
          <h2>Tax tables (monthly)</h2>
          <div class="mb-4 flex flex-wrap items-center gap-2">
            @for (t of s.tables; track t.currencyCode) {
              <button class="btn-light" (click)="edit(t)">{{ t.currencyCode }} · {{ t.name }} <span class="badge ml-1" [class]="t.confirmedBy ? 'badge-green' : 'badge-red'">{{ t.confirmedBy ? 'confirmed' : 'not confirmed' }}</span></button>
            }
            @if (canEdit) { @for (t of s.templates; track t.currencyCode) { <button class="btn-light" (click)="edit(t)">Start from published {{ t.currencyCode }}</button> } }
          </div>
          @if (form(); as f) {
            @if (source()) { <p class="mb-3 rounded-lg bg-amber-50 p-3 text-amber-800 dark:bg-amber-950 dark:text-amber-200">{{ source() }}</p> }
            <form (ngSubmit)="saveTable()">
              <fieldset [disabled]="!canEdit" class="grid gap-3 sm:grid-cols-3">
                <label><span class="label">Currency</span><input class="input" name="currencyCode" [value]="f.currencyCode" disabled /></label>
                <label class="sm:col-span-2"><span class="label">Name</span><input class="input" name="name" [(ngModel)]="f.name" required /></label>
                <label><span class="label">AIDS levy % of PAYE</span><input type="number" step="any" class="input" name="aidsLevy" [(ngModel)]="f.aidsLevy" /></label>
                <label><span class="label">NSSA employee %</span><input type="number" step="any" class="input" name="nssaEmployee" [(ngModel)]="f.nssaEmployee" /></label>
                <label><span class="label">NSSA employer %</span><input type="number" step="any" class="input" name="nssaEmployer" [(ngModel)]="f.nssaEmployer" /></label>
                <label><span class="label">NSSA monthly ceiling (empty = none)</span><input type="number" step="any" class="input" name="nssaCeiling" [(ngModel)]="f.nssaCeiling" /></label>
                <label><span class="label">Training levy (ZIMDEF) % of gross</span><input type="number" step="any" class="input" name="trainingLevy" [(ngModel)]="f.trainingLevy" /></label>
              </fieldset>
              <h3 class="mt-4 mb-1 font-bold">PAYE bands</h3>
              <p class="hint mb-2">Tax = taxable pay × rate − deduct, using the band the pay falls in.</p>
              @for (b of bands; track $index; let i = $index) {
                <div class="mb-1 flex gap-2">
                  <label class="flex-1"><span class="label">Above</span><input type="number" step="any" class="input" [name]="'lower' + i" [attr.name]="'lower' + i" [(ngModel)]="b.lower" [disabled]="!canEdit" /></label>
                  <label class="w-28"><span class="label">Rate %</span><input type="number" step="any" class="input" [name]="'rate' + i" [attr.name]="'rate' + i" [(ngModel)]="b.rate" [disabled]="!canEdit" /></label>
                  <label class="w-36"><span class="label">Deduct</span><input type="number" step="any" class="input" [name]="'deduct' + i" [attr.name]="'deduct' + i" [(ngModel)]="b.deduct" [disabled]="!canEdit" /></label>
                </div>
              }
              @if (canEdit) {
                <button type="button" class="btn-light" (click)="bands.push({ lower: 0, rate: 0, deduct: 0 })">Add band</button>
                <label class="mt-4 flex items-start gap-2 font-medium"><input type="checkbox" class="mt-1" name="confirmed" [(ngModel)]="confirmed" /> I have checked these figures against the current ZIMRA and NSSA publications</label>
                <button class="btn mt-3">Save table</button>
              }
            </form>
          }
        </section>
        <section class="section">
          <h2>Pay items</h2>
          @for (i of s.items; track i.id) {
            <div class="flex gap-3 border-b border-slate-100 py-1.5 dark:border-slate-800"><b class="mr-auto">{{ i.name }}</b><span class="badge" [class]="i.kind === 'EARNING' ? 'badge-green' : 'badge-amber'">{{ i.kind.toLowerCase() }}</span>
              @if (i.kind === 'EARNING') { <span class="text-xs text-slate-500">{{ i.taxable ? 'taxable' : 'not taxed' }} · {{ i.pensionable ? 'NSSA applies' : 'no NSSA' }}</span> }</div>
          } @empty { <p class="text-slate-500">Only basic salary so far. Add allowances and deductions here.</p> }
          @if (canEdit) {
            <form class="mt-3 flex flex-wrap items-end gap-3" (ngSubmit)="addItem()">
              <label><span class="label">Name</span><input class="input" name="itemName" [(ngModel)]="item.name" required /></label>
              <label><span class="label">Kind</span><select class="input" name="kind" [(ngModel)]="item.kind"><option value="EARNING">Earning</option><option value="DEDUCTION">Deduction</option></select></label>
              @if (item.kind === 'EARNING') {
                <label class="flex items-center gap-2 pb-2"><input type="checkbox" name="taxable" [(ngModel)]="item.taxable" /> Taxable</label>
                <label class="flex items-center gap-2 pb-2"><input type="checkbox" name="pensionable" [(ngModel)]="item.pensionable" /> NSSA applies</label>
              }
              <button class="btn-light">Add item</button>
            </form>
          }
        </section>
      }
    </div>
  `,
})
export class PayrollSetupScreen implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);

  readonly canEdit = inject(Session).can('PAY.SETUP.EDIT');
  readonly setup = signal<PayrollSetup | null>(null);
  readonly form = signal<TaxTable | null>(null);
  readonly source = signal('');
  bands: Band[] = [];
  confirmed = false;
  item = { name: '', kind: 'EARNING', taxable: true, pensionable: false };

  ngOnInit(): void {
    this.load();
  }

  edit(t: TaxTable): void {
    this.form.set({ ...t });
    this.source.set(t.source ?? '');
    this.confirmed = false;
    this.bands = t.bands.split(',').map(row => {
      const [lower, rate, deduct] = row.split(':').map(Number);
      return { lower, rate, deduct };
    });
  }

  saveTable(): Promise<void> {
    const bands = this.bands.map(b => `${b.lower}:${b.rate}:${b.deduct}`).join(',');
    return this.run(async () => {
      await firstValueFrom(this.http.put('/api/payroll/tables', { ...this.form(), bands, confirmed: this.confirmed }));
      this.toast.success(this.confirmed ? 'Saved and confirmed' : 'Saved, not yet confirmed');
      this.form.set(null);
    });
  }

  addItem(): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post('/api/payroll/items', this.item));
      this.item = { ...this.item, name: '' };
    });
  }

  private async load(): Promise<void> {
    try {
      this.setup.set(await firstValueFrom(this.http.get<PayrollSetup>('/api/payroll/setup')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
