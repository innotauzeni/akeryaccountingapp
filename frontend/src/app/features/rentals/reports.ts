import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';

type Row = Record<string, string | number | null>;

/** Three views of the portfolio: who is in and what is empty, who owes rent, and what each property earned and cost. */
@Component({
  imports: [FormsModule, FormHead, Icon, DecimalPipe],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="chart" title="Rental reports" subtitle="Occupancy, rent arrears and how each property is performing" />
      <div class="flex flex-wrap items-end gap-2 print:hidden">
        @for (t of tabs; track t.key) { <button [class]="tab() === t.key ? 'btn' : 'btn-light'" (click)="show(t.key)">{{ t.label }}</button> }
        @if (tab() === 'performance') {
          <label class="ml-4"><span class="label">From</span><input type="date" class="input" name="from" [(ngModel)]="from" (change)="load()" /></label>
          <label><span class="label">To</span><input type="date" class="input" name="to" [(ngModel)]="to" (change)="load()" /></label>
        }
        <button class="btn-light ml-auto" (click)="print()"><app-icon name="print" /> Print</button>
      </div>
      <section class="section overflow-x-auto">
        <table class="w-full text-left">
          <thead class="grid-head"><tr>@for (c of columns(); track c.key) { <th class="p-2" [class.text-right]="c.money">{{ c.label }}</th> }</tr></thead>
          <tbody>
            @for (r of rows(); track $index) {
              <tr class="border-b border-slate-100 dark:border-slate-800">
                @for (c of columns(); track c.key) {
                  <td class="p-2" [class.text-right]="c.money" [class.text-red-600]="c.red && r[c.key]">
                    @if (c.money) { {{ r[c.key] | number: '1.2-2' }} } @else { {{ r[c.key] }} }
                  </td>
                }
              </tr>
            } @empty { <tr><td [attr.colspan]="columns().length" class="p-3 text-slate-500">Nothing to show.</td></tr> }
          </tbody>
        </table>
      </section>
    </div>
  `,
})
export class RentalReports implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);

  readonly tabs = [{ key: 'occupancy', label: 'Occupancy' }, { key: 'arrears', label: 'Arrears' }, { key: 'performance', label: 'Property performance' }];
  readonly tab = signal('occupancy');
  readonly rows = signal<Row[]>([]);
  from = `${new Date().getFullYear()}-01-01`;
  to = new Date().toLocaleDateString('en-CA');

  columns(): { key: string; label: string; money?: boolean; red?: boolean }[] {
    switch (this.tab()) {
      case 'arrears':
        return [{ key: 'tenant', label: 'Tenant' }, { key: 'unit', label: 'Unit' }, { key: 'currency', label: 'Currency' }, { key: 'owing', label: 'Owing', money: true, red: true }, { key: 'daysLate', label: 'Days late' },
          { key: 'notDue', label: 'Not due yet', money: true }, { key: 'late30', label: '1 to 30 days', money: true }, { key: 'late60', label: '31 to 60 days', money: true }, { key: 'over60', label: 'Over 60 days', money: true, red: true }];
      case 'performance':
        return [{ key: 'property', label: 'Property' }, { key: 'currency', label: 'Currency' }, { key: 'billed', label: 'Billed', money: true }, { key: 'collected', label: 'Collected', money: true },
          { key: 'repairs', label: 'Repairs', money: true }, { key: 'net', label: 'Collected less repairs', money: true }, { key: 'owing', label: 'Owing now', money: true, red: true }];
      default:
        return [{ key: 'property', label: 'Property' }, { key: 'currency', label: 'Currency' }, { key: 'units', label: 'Units' }, { key: 'occupied', label: 'Let' }, { key: 'vacant', label: 'Vacant' },
          { key: 'occupancy', label: 'Occupancy %' }, { key: 'rentContracted', label: 'Rent contracted', money: true }, { key: 'rentLostToVacancy', label: 'Asking rent of vacant units', money: true, red: true }];
    }
  }

  ngOnInit(): void {
    void this.load();
  }

  show(key: string): void {
    this.tab.set(key);
    void this.load();
  }

  async load(): Promise<void> {
    const params: Record<string, string> = this.tab() === 'performance' ? { from: this.from, to: this.to } : {};
    try {
      this.rows.set(await firstValueFrom(this.http.get<Row[]>(`/api/rentals/reports/${this.tab()}`, { params })));
    } catch (e) {
      this.rows.set([]);
      this.toast.error(message(e));
    }
  }

  print(): void {
    window.print();
  }
}
