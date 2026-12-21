import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';

export interface FarmOptions {
  crops: { id: string; name: string }[]; activities: { id: string; name: string }[]; grades: { id: string; name: string }[]; units: { id: string; name: string }[];
  fields: { id: number; name: string; areaHa: number }[]; products: { id: number; name: string }[]; accounts: { id: number; name: string }[];
  customers: { id: number; name: string }[]; taxes: { id: number; name: string }[];
}
export const CROP_STATUS: Record<string, string> = { PLANNED: 'Planned', GROWING: 'Growing', HARVESTED: 'Harvested', CLOSED: 'Closed' };

/** Every crop of the season at a glance: area, what has been spent against the budget, what has come off the land. */
@Component({
  imports: [FormsModule, DecimalPipe, RouterLink],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Crops and costs</h1><p class="text-slate-500">Each crop in each field, season by season</p></div>
      @if (session.can('AGR.REPORT.VIEW')) { <a class="btn-light" routerLink="/farm/reports">Reports</a> }
      @if (session.can('AGR.LABOUR.VIEW')) { <a class="btn-light" routerLink="/farm/labour">Labour</a> }
      @if (session.can('AGR.LIVESTOCK.VIEW')) { <a class="btn-light" routerLink="/farm/livestock">Livestock</a> }
      @if (session.can('AGR.CROP.CREATE')) { <button class="btn" (click)="startNew()">+ New crop</button> }</div>
    <div class="mb-3 grid gap-3 sm:grid-cols-4">
      <div class="card"><div class="text-slate-500">Hectares under crop</div><div class="text-2xl font-bold">{{ summary()?.hectares | number: '1.0-1' }}</div></div>
      <div class="card"><div class="text-slate-500">Livestock</div><div class="text-2xl font-bold">{{ summary()?.animals | number: '1.0-0' }}</div></div>
      <div class="card"><div class="text-slate-500">Rain since 1 October (mm)</div><div class="text-2xl font-bold">{{ summary()?.rainSeason | number: '1.0-1' }}</div></div>
      <div class="card !border-red-300"><div class="text-slate-500">Need attention</div><div class="text-2xl font-bold">{{ attention() }}</div></div>
    </div>
    @if (coming().length) {
      <div class="card mb-3"><h2 class="mb-1 font-bold">Planned work: late or due in two weeks</h2>
        @for (t of coming(); track t.id) { <div class="flex gap-2 border-t border-slate-100 py-1 text-sm dark:border-slate-800"><span class="w-28" [class.text-red-600]="t.days < 0">{{ t.dueOn }}</span><span class="mr-auto"><a class="underline" [routerLink]="['/farm', t.cropId]">{{ t.code }}</a>: {{ t.kind }} {{ t.note }}</span><span [class.text-red-600]="t.days < 0">{{ t.days < 0 ? -t.days + ' days late' : t.days === 0 ? 'today' : 'in ' + t.days + ' days' }}</span></div> }
      </div>
    }
    <div class="mb-3 flex flex-wrap gap-2">
      <select class="input !w-44" name="season" [(ngModel)]="season" aria-label="Season"><option value="">All seasons</option>@for (s of summary()?.seasons ?? []; track s) { <option [value]="s">{{ s }}</option> }</select>
      <select class="input !w-44" name="status" [(ngModel)]="status" aria-label="Status"><option value="">All statuses</option>@for (s of statusKeys; track s) { <option [value]="s">{{ labels[s] }}</option> }</select>
    </div>
    <div class="grid gap-3 lg:grid-cols-2">
      @for (k of shown(); track k.id) {
        <a class="card block transition hover:shadow-md" [routerLink]="['/farm', k.id]" [class.!border-red-300]="k.health === 'OVER' || k.waitUntil">
          <div class="flex flex-wrap items-start gap-2"><div class="mr-auto"><div class="text-lg font-bold">{{ k.code }} · {{ k.crop }}@if (k.variety) { <span class="font-normal text-slate-500"> {{ k.variety }}</span> }</div>
            <div class="text-sm text-slate-500">{{ k.season }} · {{ k.areaHa | number: '1.0-2' }} ha@if (k.field) { · {{ k.field }} }</div></div>
            <span class="badge" [class.badge-green]="k.status === 'GROWING'">{{ labels[k.status] }}</span>
            @if (k.waitUntil) { <span class="badge badge-amber">Do not harvest before {{ k.waitUntil }}</span> }
            @if (k.health === 'OVER') { <span class="badge badge-red">Over budget</span> } @if (k.health === 'WATCH') { <span class="badge badge-amber">Near budget</span> }</div>
          <div class="mt-2 flex items-center gap-2"><div class="h-2.5 flex-1 rounded-full bg-slate-100 dark:bg-slate-800"><div class="h-2.5 rounded-full" [style.width.%]="bar(k)" [style.background]="k.health === 'OVER' ? '#ef4444' : '#16a34a'"></div></div><span class="text-sm font-semibold">{{ k.spent | number: '1.0-0' }} of {{ k.budget | number: '1.0-0' }}</span></div>
          <div class="mt-2 grid grid-cols-3 gap-2 text-sm"><div><div class="text-slate-500">Cost per hectare</div><div class="font-semibold tabular-nums">{{ k.costPerHa | number: '1.0-0' }}</div></div>
            <div><div class="text-slate-500">Harvested</div><div class="font-semibold tabular-nums">{{ k.harvested | number: '1.0-1' }} {{ k.unit }}</div></div>
            <div><div class="text-slate-500">Expected</div><div class="font-semibold tabular-nums">{{ k.expectedTotal | number: '1.0-0' }} {{ k.unit }}</div></div></div>
        </a>
      } @empty { <p class="card col-span-full py-10 text-center text-slate-500">No crops yet. Add your fields, then a crop for the season.</p> }
    </div>

    @if (adding()) {
      <div class="modal-backdrop"><form class="modal max-w-3xl" role="dialog" aria-modal="true" aria-label="New crop" (ngSubmit)="save()">
        <div class="modal-head"><h2 class="mr-auto text-xl font-bold">New crop</h2><button type="button" class="modal-close" aria-label="Close" (click)="adding.set(false)">×</button></div>
        <div class="grid gap-3 overflow-y-auto px-6 py-5 sm:grid-cols-3">
          <label><span class="label">Code</span><input class="input" name="code" [(ngModel)]="form.code" required maxlength="20" placeholder="M-2627-A" /></label>
          <label><span class="label">Crop (add more under Farm Lists)</span><select class="input" name="cropCode" [(ngModel)]="form.cropCode">@for (c of options()?.crops ?? []; track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select></label>
          <label><span class="label">Variety</span><input class="input" name="variety" [(ngModel)]="form.variety" /></label>
          <label><span class="label">Season</span><input class="input" name="cropseason" [(ngModel)]="form.season" required placeholder="2026/27" /></label>
          <label><span class="label">Field</span><select class="input" name="fieldId" [(ngModel)]="form.fieldId" (ngModelChange)="fieldChosen($event)"><option [ngValue]="null">Not set</option>@for (f of options()?.fields ?? []; track f.id) { <option [ngValue]="f.id">{{ f.name }}</option> }</select></label>
          <label><span class="label">Hectares planted</span><input type="number" step="any" min="0" class="input" name="areaHa" [(ngModel)]="form.areaHa" required /></label>
          <label><span class="label">Planting date</span><input type="date" class="input" name="plantedOn" [(ngModel)]="form.plantedOn" /></label>
          <label><span class="label">Expected harvest</span><input type="date" class="input" name="expectedHarvest" [(ngModel)]="form.expectedHarvest" /></label>
          <label><span class="label">Unit of produce</span><select class="input" name="unit" [(ngModel)]="form.unit">@for (u of options()?.units ?? []; track u.id) { <option [value]="u.name">{{ u.name }}</option> }</select></label>
          <label><span class="label">Expected yield per hectare</span><input type="number" step="any" min="0" class="input" name="expectedYield" [(ngModel)]="form.expectedYield" /></label>
          <label><span class="label">Expected price per unit</span><input type="number" step="any" min="0" class="input" name="expectedPrice" [(ngModel)]="form.expectedPrice" /></label>
          <label><span class="label">Start from an earlier crop</span><select class="input" name="copyFromId" [(ngModel)]="form.copyFromId"><option [ngValue]="null">Start empty</option>@for (k of crops(); track k.id) { <option [ngValue]="k.id">{{ k.code }} {{ k.crop }} {{ k.season }}</option> }</select></label>
          <label><span class="label">Budget: seed, fertiliser, chemicals</span><input type="number" step="any" min="0" class="input" name="budgetInputs" [(ngModel)]="form.budgetInputs" /></label>
          <label><span class="label">Budget: labour</span><input type="number" step="any" min="0" class="input" name="budgetLabour" [(ngModel)]="form.budgetLabour" /></label>
          <label><span class="label">Budget: other (fuel, transport, hire)</span><input type="number" step="any" min="0" class="input" name="budgetOther" [(ngModel)]="form.budgetOther" /></label>
        </div>
        <div class="flex justify-end gap-2 px-6 pb-5"><button type="button" class="btn-light" (click)="adding.set(false)">Cancel</button><button class="btn">Create</button></div>
      </form></div>
    }
  `,
})
export class Crops implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly router = inject(Router);
  readonly session = inject(Session);
  readonly crops = signal<any[]>([]);
  readonly options = signal<FarmOptions | null>(null);
  readonly summary = signal<any>(null);
  readonly coming = signal<any[]>([]);
  readonly adding = signal(false);
  readonly labels = CROP_STATUS;
  readonly statusKeys = Object.keys(CROP_STATUS);
  season = '';
  status = '';
  form: any = {};

  ngOnInit(): void {
    void this.run(async () => {
      this.options.set(await firstValueFrom(this.http.get<FarmOptions>('/api/farm/options')));
      this.summary.set(await firstValueFrom(this.http.get<any>('/api/farm/summary')));
      this.crops.set(await firstValueFrom(this.http.get<any[]>('/api/farm')));
      this.coming.set(await firstValueFrom(this.http.get<any[]>('/api/farm/tasks/coming')));
    });
  }

  shown(): any[] {
    return this.crops().filter(k => (!this.season || k.season === this.season) && (!this.status || k.status === this.status));
  }

  attention(): number {
    return this.crops().filter(k => ['PLANNED', 'GROWING'].includes(k.status) && (k.health !== 'OK' || k.waitUntil)).length;
  }

  bar(k: any): number {
    return k.budget > 0 ? Math.min(100, (k.spent * 100) / k.budget) : k.spent > 0 ? 100 : 0;
  }

  startNew(): void {
    const year = new Date().getFullYear();
    this.form = { code: '', cropCode: this.options()?.crops[0]?.id, variety: '', season: `${year}/${String(year + 1).slice(2)}`, fieldId: null, areaHa: null, plantedOn: null, expectedHarvest: null,
      unit: this.options()?.units[0]?.name ?? 'kg', expectedYield: null, expectedPrice: null, budgetInputs: null, budgetLabour: null, budgetOther: null, copyFromId: null };
    this.adding.set(true);
  }

  fieldChosen(id: number | null): void {
    if (!this.form) return;
    const f = this.options()?.fields.find(x => x.id === id);
    if (f && !this.form.areaHa) this.form.areaHa = f.areaHa;
  }

  save(): void {
    void this.run(async () => {
      const made = await firstValueFrom(this.http.post<{ id: number }>('/api/farm', this.form));
      await this.router.navigate(['/farm', made.id]);
    });
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
