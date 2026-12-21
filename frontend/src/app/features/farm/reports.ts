import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';
import { downloadExcel } from '../../shared/export';
import { Toast } from '../../shared/toast';

/** One season's crops side by side: what each cost, what it yielded, what it earned, per hectare and in total. */
@Component({
  imports: [FormsModule, DecimalPipe, RouterLink],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Farm reports</h1><p class="text-slate-500">Cost, yield and margin by crop</p></div>
      <a class="btn-light" routerLink="/farm">Crops</a><button class="btn-light" [disabled]="!shown().length" (click)="excel()">Download Excel</button></div>
    <div class="mb-3 flex flex-wrap gap-2"><select class="input !w-44" name="season" [(ngModel)]="season" aria-label="Season"><option value="">All seasons</option>@for (s of seasons(); track s) { <option [value]="s">{{ s }}</option> }</select></div>
    <div class="card overflow-x-auto !p-0"><table class="w-full min-w-[1000px] text-left text-sm"><thead class="text-slate-500"><tr><th class="px-3 py-2">Crop</th><th class="px-3">Season</th><th class="px-3 text-right">Hectares</th><th class="px-3 text-right">Inputs</th><th class="px-3 text-right">Labour</th><th class="px-3 text-right">Other</th>
      <th class="px-3 text-right">Total cost</th><th class="px-3 text-right">Cost per ha</th><th class="px-3 text-right">Harvested</th><th class="px-3 text-right">Yield per ha</th><th class="px-3 text-right">Harvest value</th><th class="px-3 text-right">Sold</th><th class="px-3 text-right">Margin</th><th class="px-3 text-right">Margin per ha</th></tr></thead>
      <tbody>@for (k of shown(); track k.id) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-3 py-2"><a class="underline" [routerLink]="['/farm', k.id]">{{ k.code }}</a> {{ k.crop }}</td><td class="px-3">{{ k.season }}</td><td class="px-3 text-right">{{ k.areaHa | number: '1.0-2' }}</td>
        <td class="px-3 text-right tabular-nums">{{ k.spentInputs | number: '1.0-0' }}</td><td class="px-3 text-right tabular-nums">{{ k.spentLabour | number: '1.0-0' }}</td><td class="px-3 text-right tabular-nums">{{ k.spentOther | number: '1.0-0' }}</td><td class="px-3 text-right font-semibold tabular-nums">{{ k.spent | number: '1.0-0' }}</td>
        <td class="px-3 text-right tabular-nums">{{ k.costPerHa | number: '1.0-0' }}</td><td class="px-3 text-right tabular-nums">{{ k.harvested | number: '1.0-0' }} {{ k.unit }}</td><td class="px-3 text-right tabular-nums">{{ k.yieldPerHa | number: '1.0-0' }}</td>
        <td class="px-3 text-right tabular-nums">{{ k.harvestValue | number: '1.0-0' }}</td><td class="px-3 text-right tabular-nums">{{ k.sold | number: '1.0-0' }}</td><td class="px-3 text-right font-semibold tabular-nums" [class.text-red-600]="k.margin < 0">{{ k.margin | number: '1.0-0' }}</td>
        <td class="px-3 text-right tabular-nums" [class.text-red-600]="k.margin < 0">{{ perHa(k) | number: '1.0-0' }}</td></tr> }
        @empty { <tr><td colspan="14" class="px-3 py-8 text-center text-slate-400">No crops</td></tr> }
        @if (shown().length) { <tr class="border-t-2 border-slate-300 font-bold dark:border-slate-600"><td class="px-3 py-2" colspan="2">Total</td><td class="px-3 text-right">{{ sum('areaHa') | number: '1.0-2' }}</td><td class="px-3 text-right tabular-nums">{{ sum('spentInputs') | number: '1.0-0' }}</td><td class="px-3 text-right tabular-nums">{{ sum('spentLabour') | number: '1.0-0' }}</td>
          <td class="px-3 text-right tabular-nums">{{ sum('spentOther') | number: '1.0-0' }}</td><td class="px-3 text-right tabular-nums">{{ sum('spent') | number: '1.0-0' }}</td><td class="px-3 text-right tabular-nums">{{ sum('areaHa') ? (sum('spent') / sum('areaHa') | number: '1.0-0') : '' }}</td><td colspan="2"></td>
          <td class="px-3 text-right tabular-nums">{{ sum('harvestValue') | number: '1.0-0' }}</td><td class="px-3 text-right tabular-nums">{{ sum('sold') | number: '1.0-0' }}</td><td class="px-3 text-right tabular-nums" [class.text-red-600]="sum('margin') < 0">{{ sum('margin') | number: '1.0-0' }}</td><td class="px-3 text-right tabular-nums">{{ sum('areaHa') ? (sum('margin') / sum('areaHa') | number: '1.0-0') : '' }}</td></tr> }
      </tbody></table></div>
    <p class="mt-2 text-xs text-slate-500">Margin is the value of what was harvested less what the crop cost. Crops of different kinds are in different units, so yields are compared only within the same crop.</p>
  `,
})
export class Reports implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly crops = signal<any[]>([]);
  readonly seasons = signal<string[]>([]);
  season = '';

  ngOnInit(): void {
    firstValueFrom(this.http.get<any[]>('/api/farm')).then(rows => {
      this.crops.set(rows);
      this.seasons.set([...new Set(rows.map(r => r.season as string))].sort().reverse());
      this.season = this.seasons()[0] ?? '';
    }).catch(e => this.toast.error(message(e)));
  }

  shown(): any[] {
    return this.crops().filter(k => !this.season || k.season === this.season);
  }

  sum(key: string): number {
    return this.shown().reduce((t, k) => t + (+k[key] || 0), 0);
  }

  perHa(k: any): number {
    return k.areaHa ? k.margin / k.areaHa : 0;
  }

  excel(): void {
    downloadExcel(`farm-${this.season || 'all'}`, [{ style: 'head', cells: ['Crop', 'Season', 'Hectares', 'Inputs', 'Labour', 'Other', 'Total cost', 'Cost per ha', 'Harvested', 'Unit', 'Yield per ha', 'Harvest value', 'Sold', 'Margin', 'Margin per ha'] },
      ...this.shown().map(k => ({ cells: [`${k.code} ${k.crop}`, k.season, +k.areaHa, +k.spentInputs, +k.spentLabour, +k.spentOther, +k.spent, +k.costPerHa, +k.harvested, k.unit, +k.yieldPerHa, +k.harvestValue, +k.sold, +k.margin, +this.perHa(k).toFixed(2)] }))],
      [26, 10, 10, 12, 12, 12, 12, 12, 12, 8, 12, 14, 12, 12, 12]);
  }
}
