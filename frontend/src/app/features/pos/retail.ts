import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';

interface Setting { loyaltyEnabled: boolean; earnRate: number; pointValue: number; minRedeem: number; scalePrefix: string | null }

/** The shop's loyalty rules and weighing-scale barcodes. */
@Component({
  imports: [FormsModule, RouterLink],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Retail settings</h1><p class="text-slate-500">Loyalty points and the weighing scale</p></div>
      <a class="btn-light" routerLink="/m/pos-promotions">Promotions</a> <a class="btn-light" routerLink="/m/loyalty-members">Members</a> <a class="btn-light" routerLink="/m/gift-vouchers">Vouchers</a></div>
    @if (form(); as f) {
      <form class="card max-w-2xl space-y-4" (ngSubmit)="save()">
        <label class="flex items-center gap-2"><input type="checkbox" name="loyalty" [(ngModel)]="f.loyaltyEnabled" /> <strong>Loyalty points</strong></label>
        @if (f.loyaltyEnabled) {
          <div class="grid gap-3 sm:grid-cols-3">
            <label><span class="label">Points per 1 spent</span><input type="number" step="any" min="0" class="input" name="earn" [(ngModel)]="f.earnRate" required /></label>
            <label><span class="label">One point is worth</span><input type="number" step="any" min="0" class="input" name="worth" [(ngModel)]="f.pointValue" required /></label>
            <label><span class="label">Use points from</span><input type="number" step="any" min="0" class="input" name="minimum" [(ngModel)]="f.minRedeem" required /></label>
          </div>
          <p class="text-sm text-slate-500">Spending 100 earns {{ 100 * f.earnRate }} points, worth {{ 100 * f.earnRate * f.pointValue }}. That is what the offer costs you.</p>
        }
        <label class="block"><span class="label">Weighing-scale barcodes start with (20 to 29, empty if you have no scale)</span><input class="input !w-24" name="scale" [(ngModel)]="f.scalePrefix" maxlength="2" /></label>
        <p class="text-sm text-slate-500">The label is: these 2 digits, 5 digits for the item (its barcode or code), 5 digits for the weight in grams, 1 check digit.</p>
        @if (session.can('POS.RETAIL.EDIT')) { <button class="btn">Save</button> }
      </form>
    }
  `,
})
export class RetailSettings implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly form = signal<Setting | null>(null);

  ngOnInit(): void {
    firstValueFrom(this.http.get<Setting>('/api/pos/retail')).then(s => this.form.set(s)).catch(e => this.toast.error(message(e)));
  }

  async save(): Promise<void> {
    try {
      const f = this.form()!;
      await firstValueFrom(this.http.put('/api/pos/retail', { ...f, scalePrefix: f.scalePrefix || '' }));
      this.toast.success('Saved');
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
