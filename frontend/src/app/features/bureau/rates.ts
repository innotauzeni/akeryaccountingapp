import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';
import { Options, Rate } from './common';

@Component({
  imports: [FormsModule, FormHead, DecimalPipe],
  template: `
    <div class="mx-auto max-w-4xl space-y-4">
      <app-form-head icon="chart" title="Rate board" subtitle="Rates must be set each day before dealing. Every change is kept" />
      @if (options(); as o) {
        <section class="section overflow-x-auto">
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-3">Currency</th><th class="p-3 text-right">We buy</th><th class="p-3 text-right">We sell</th><th class="p-3">Quoted as</th><th class="p-3">Set on</th><th class="p-3"></th></tr></thead>
            <tbody>
              @for (r of o.rates; track r.currencyCode) {
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-3 font-bold">{{ r.currencyCode }}</td><td class="p-3 text-right">{{ r.buyRate | number: '1.2-6' }}</td><td class="p-3 text-right">{{ r.sellRate | number: '1.2-6' }}</td>
                  <td class="p-3">{{ r.inverted ? r.currencyCode + ' to ' + o.baseCurrency + ' 1' : o.baseCurrency + ' to ' + r.currencyCode + ' 1' }}</td>
                  <td class="p-3">{{ r.rateDate }} @if (!r.today) { <span class="badge badge-red ml-1">Out of date</span> }</td>
                  <td class="p-3 text-right">@if (canEdit) { <button class="btn-light" (click)="edit(r)">Update</button> }</td>
                </tr>
              } @empty { <tr><td colspan="6" class="p-3 text-slate-500">No rates yet.</td></tr> }
            </tbody>
          </table>
        </section>
        @if (canEdit) {
          <form class="section" (ngSubmit)="save()">
            <h2>Set a rate</h2>
            <div class="grid gap-4 md:grid-cols-3">
              <label><span class="label">Currency</span>
                <select class="input" name="currencyCode" [(ngModel)]="form.currencyCode" required>
                  @for (c of o.currencies; track c.id) { @if (c.id !== o.baseCurrency) { <option [value]="c.id">{{ c.name }}</option> } }
                </select></label>
              <label class="md:col-span-2"><span class="label">Quoted as</span>
                <select class="input" name="inverted" [(ngModel)]="form.inverted">
                  <option [ngValue]="false">{{ o.baseCurrency }} for 1 {{ form.currencyCode || 'unit' }}</option>
                  <option [ngValue]="true">{{ form.currencyCode || 'units' }} for 1 {{ o.baseCurrency }}</option>
                </select></label>
              <label><span class="label">We buy at</span><input type="number" step="any" min="0" class="input" name="buyRate" [(ngModel)]="form.buyRate" required /></label>
              <label><span class="label">We sell at</span><input type="number" step="any" min="0" class="input" name="sellRate" [(ngModel)]="form.sellRate" required /></label>
              <div class="flex items-end"><button class="btn w-full">Save rate</button></div>
            </div>
          </form>
          <form class="section" (ngSubmit)="threshold()">
            <h2>Customer identification</h2>
            <div class="flex flex-wrap items-end gap-3">
              <label><span class="label">Require name and ID from ({{ o.baseCurrency }}, 0 = never)</span><input type="number" min="0" step="any" class="input" name="idFrom" [(ngModel)]="idFrom" /></label>
              <button class="btn-light">Save</button>
            </div>
            <p class="hint">Use the amount your regulator requires.</p>
          </form>
        }
      }
    </div>
  `,
})
export class BureauRates implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);

  readonly canEdit = inject(Session).can('BDC.RATE.EDIT');
  readonly options = signal<Options | null>(null);
  form = { currencyCode: '', inverted: false, buyRate: null as number | null, sellRate: null as number | null };
  idFrom = 0;

  ngOnInit(): void {
    this.load();
  }

  edit(r: Rate): void {
    this.form = { currencyCode: r.currencyCode, inverted: r.inverted, buyRate: r.buyRate, sellRate: r.sellRate };
  }

  save(): Promise<void> {
    return this.run(() => firstValueFrom(this.http.post('/api/bureau/rates', this.form)));
  }

  threshold(): Promise<void> {
    return this.run(() => firstValueFrom(this.http.put('/api/bureau/settings', { idRequiredFrom: this.idFrom || 0 })));
  }

  private async load(): Promise<void> {
    try {
      const options = await firstValueFrom(this.http.get<Options>('/api/bureau/options'));
      this.options.set(options);
      this.idFrom = options.idRequiredFrom;
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
      this.toast.success('Saved');
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
