import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';

const today = () => new Date().toLocaleDateString('en-CA');

/** Animals and groups of animals, what is due, and what has happened to each. */
@Component({
  imports: [FormsModule, DecimalPipe, RouterLink],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Livestock</h1><p class="text-slate-500">Animals by tag, or groups with a count</p></div>
      <a class="btn-light" routerLink="/farm">Crops</a>
      @if (session.can('AGR.LIVESTOCK.CREATE')) { <button class="btn" (click)="startNew()">+ Add animal or group</button> }</div>
    <div class="mb-3 grid gap-3 sm:grid-cols-4">
      @for (s of summary()?.bySpecies ?? []; track s.species) { <div class="card"><div class="text-slate-500">{{ s.species }}</div><div class="text-2xl font-bold">{{ s.animals | number: '1.0-0' }}</div></div> }
      <div class="card" [class.!border-red-300]="(summary()?.due ?? []).length"><div class="text-slate-500">Due in 30 days</div><div class="text-2xl font-bold">{{ (summary()?.due ?? []).length }}</div></div>
    </div>
    @if ((summary()?.due ?? []).length) {
      <div class="card mb-3"><h2 class="mb-1 font-bold">Coming up</h2>
        @for (d of summary().due; track d.id) { <div class="flex gap-2 border-t border-slate-100 py-1 text-sm dark:border-slate-800"><span class="w-28" [class.text-red-600]="d.days < 0">{{ d.dueOn }}</span><span class="mr-auto"><button class="underline" (click)="open(d.animalId)">{{ d.tag }}</button>: {{ d.what }}</span><span [class.text-red-600]="d.days < 0">{{ d.days < 0 ? -d.days + ' days overdue' : d.days === 0 ? 'today' : 'in ' + d.days + ' days' }}</span></div> }
      </div>
    }
    <div class="mb-3 flex flex-wrap gap-2">
      <select class="input !w-48" name="fspecies" [(ngModel)]="species" (change)="load()" aria-label="Kind"><option value="">All kinds</option>@for (s of options()?.species ?? []; track s.id) { <option [value]="s.id">{{ s.name }}</option> }</select>
      <select class="input !w-40" name="fstatus" [(ngModel)]="status" (change)="load()" aria-label="Status"><option value="">All</option><option value="ACTIVE">On the farm</option><option value="SOLD">Sold</option><option value="DIED">Died</option></select>
    </div>
    <div class="card overflow-x-auto !p-0"><table class="w-full text-left text-sm"><thead class="text-slate-500"><tr><th class="px-3 py-2">Tag or group</th><th class="px-3">Kind</th><th class="px-3 text-right">Number</th><th class="px-3 text-right">Last weight</th><th class="px-3">Next due</th><th class="px-3">Status</th><th></th></tr></thead>
      <tbody>@for (a of rows(); track a.id) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-3 py-2 font-medium">{{ a.tag }}<div class="text-xs text-slate-500">{{ a.breed }} {{ a.field }}</div></td><td class="px-3">{{ a.species }}</td><td class="px-3 text-right">{{ a.quantity }}</td>
        <td class="px-3 text-right">{{ a.weightKg ? (a.weightKg | number: '1.0-1') + ' kg' : '' }}</td><td class="px-3">{{ a.nextDue }}</td><td class="px-3"><span class="badge" [class.badge-green]="a.status === 'ACTIVE'">{{ a.status === 'ACTIVE' ? 'on the farm' : a.status.toLowerCase() }}</span></td>
        <td class="px-3"><button class="btn-light !py-1" (click)="open(a.id)">Open</button></td></tr> }
        @empty { <tr><td colspan="7" class="px-3 py-8 text-center text-slate-400">No animals yet</td></tr> }</tbody></table></div>

    @if (adding()) {
      <div class="modal-backdrop"><form class="modal max-w-2xl" role="dialog" aria-modal="true" aria-label="Add animal or group" (ngSubmit)="save()">
        <div class="modal-head"><h2 class="mr-auto text-xl font-bold">Add animal or group</h2><button type="button" class="modal-close" aria-label="Close" (click)="adding.set(false)">×</button></div>
        <div class="grid gap-3 overflow-y-auto px-6 py-5 sm:grid-cols-2">
          <label><span class="label">Tag or group name</span><input class="input" name="tag" [(ngModel)]="form.tag" required maxlength="40" placeholder="ZW-0142 or Layers house 2" /></label>
          <label><span class="label">Kind (add more under Farm Lists)</span><select class="input" name="species" [(ngModel)]="form.speciesCode">@for (s of options()?.species ?? []; track s.id) { <option [value]="s.id">{{ s.name }}</option> }</select></label>
          <label><span class="label">Breed</span><input class="input" name="breed" [(ngModel)]="form.breed" /></label>
          <label><span class="label">Number (1 for one animal)</span><input type="number" min="1" class="input" name="count" [(ngModel)]="form.quantity" required /></label>
          <label><span class="label">Sex</span><select class="input" name="sex" [(ngModel)]="form.sex"><option [ngValue]="null">Not set</option><option value="FEMALE">Female</option><option value="MALE">Male</option><option value="MIXED">Mixed</option></select></label>
          <label><span class="label">Born or hatched</span><input type="date" class="input" name="born" [(ngModel)]="form.bornOn" /></label>
          <label><span class="label">Kept in field</span><select class="input" name="fld" [(ngModel)]="form.fieldId"><option [ngValue]="null">Not set</option>@for (f of options()?.fields ?? []; track f.id) { <option [ngValue]="f.id">{{ f.name }}</option> }</select></label>
          <label><span class="label">Where from</span><input class="input" name="source" [(ngModel)]="form.source" /></label>
        </div>
        <div class="flex justify-end gap-2 px-6 pb-5"><button type="button" class="btn-light" (click)="adding.set(false)">Cancel</button><button class="btn">Save</button></div>
      </form></div>
    }

    @if (record(); as a) {
      <div class="modal-backdrop"><div class="modal max-w-4xl" role="dialog" aria-modal="true" aria-label="Animal record">
        <div class="modal-head"><h2 class="mr-auto text-xl font-bold">{{ a.tag }} · {{ a.species }} ({{ a.quantity }})@if (a.dam) { <span class="text-base font-normal"> · dam {{ a.dam }}</span> }</h2><button type="button" class="modal-close" aria-label="Close" (click)="record.set(null)">×</button></div>
        <div class="overflow-y-auto px-6 py-5">
          <div class="mb-3 grid gap-2 text-sm sm:grid-cols-4">
            <div class="card !p-2"><div class="text-slate-500">Losses</div><div class="font-bold">{{ a.performance.deaths }} ({{ a.performance.mortalityPct }}%)</div></div>
            @if (a.performance.dailyGainG !== undefined && a.performance.dailyGainG !== null) { <div class="card !p-2"><div class="text-slate-500">Weight gain</div><div class="font-bold">{{ a.performance.gainKg }} kg, {{ a.performance.dailyGainG }} g a day</div></div> }
            @if (a.performance.layingRatePct) { <div class="card !p-2"><div class="text-slate-500">Laying rate, last 7 days</div><div class="font-bold">{{ a.performance.layingRatePct }}%</div></div> }
            @if (a.performance.milk30) { <div class="card !p-2"><div class="text-slate-500">Milk, last 30 days</div><div class="font-bold">{{ a.performance.milk30 }} litres</div></div> }
            <div class="card !p-2"><div class="text-slate-500">Feed and health cost</div><div class="font-bold">{{ a.performance.healthAndFeedCost | number: '1.2-2' }}</div></div>
            @if (a.offspring.length) { <div class="card !p-2 sm:col-span-2"><div class="text-slate-500">Offspring</div><div class="font-bold">@for (o of a.offspring; track o.id) { <button class="underline" (click)="open(o.id)">{{ o.tag }}</button> }</div></div> }
          </div>
          @if (session.can('AGR.LIVESTOCK.EDIT') && a.status === 'ACTIVE') {
            <form class="mb-3 flex flex-wrap items-end gap-2" (ngSubmit)="addEvent()">
              <label><span class="label">Date</span><input type="date" class="input !w-40" name="edate" [(ngModel)]="event.date" required /></label>
              <label><span class="label">What happened</span><select class="input !w-44" name="ekind" [(ngModel)]="event.kindCode" (ngModelChange)="kindChosen()">@for (k of options()?.events ?? []; track k.id) { <option [value]="k.id">{{ k.name }}</option> }</select></label>
              @if (event.kindCode === 'BIRTH' && a.quantity === 1) { <label><span class="label">Offspring tag</span><input class="input !w-32" name="eoff" [(ngModel)]="event.offspringTag" placeholder="ZW-0188" /></label>
                <label><span class="label">Sex</span><select class="input !w-28" name="eoffsex" [(ngModel)]="event.offspringSex"><option [ngValue]="null">Not set</option><option value="FEMALE">Female</option><option value="MALE">Male</option></select></label> }
              <label><span class="label">Weight (kg)</span><input type="number" step="any" min="0" class="input !w-24" name="eweight" [(ngModel)]="event.weightKg" /></label>
              <label><span class="label">How many</span><input type="number" min="0" class="input !w-24" name="eqty" [(ngModel)]="event.quantity" /></label>
              <label><span class="label">Drug or feed from stock</span><select class="input !w-44" name="eproduct" [(ngModel)]="event.productId"><option [ngValue]="null">None</option>@for (p of options()?.products ?? []; track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }</select></label>
              @if (event.productId) { <label><span class="label">Quantity used</span><input type="number" step="any" min="0" class="input !w-24" name="epq" [(ngModel)]="event.productQuantity" /></label> }
              <label><span class="label">Next due</span><input type="date" class="input !w-40" name="enext" [(ngModel)]="event.nextDue" /></label>
              <label class="flex-1"><span class="label">Note</span><input class="input" name="enotes" [(ngModel)]="event.notes" /></label>
              <button class="btn">Add</button></form>
            <form class="mb-3 flex flex-wrap items-end gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700" (ngSubmit)="sell()"><strong class="mr-2 self-center">Sell</strong>
              <label><span class="label">Date</span><input type="date" class="input !w-40" name="sdate" [(ngModel)]="sale.date" required /></label>
              <label><span class="label">How many</span><input type="number" min="1" [max]="a.quantity" class="input !w-24" name="sqty" [(ngModel)]="sale.quantity" required /></label>
              <label><span class="label">Price each</span><input type="number" step="any" min="0" class="input !w-28" name="sprice" [(ngModel)]="sale.pricePerHead" required /></label>
              <label><span class="label">Customer</span><select class="input !w-48" name="scust" [(ngModel)]="sale.customerId">@for (c of options()?.customers ?? []; track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
              <button class="btn-light">Make the invoice</button></form>
          }
          <table class="w-full text-left text-sm"><thead class="text-slate-500"><tr><th class="py-1">Date</th><th>What</th><th class="text-right">Weight</th><th class="text-right">No.</th><th class="text-right">Cost</th><th>Due</th><th>Note</th></tr></thead>
            <tbody>@for (e of a.events; track e.id) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="py-1">{{ e.eventDate }}</td><td>{{ e.kind }}@if (e.product) { <span class="text-slate-500"> ({{ e.product }})</span> }</td><td class="text-right">{{ e.weightKg ?? '' }}</td><td class="text-right">{{ e.quantity || '' }}</td><td class="text-right tabular-nums">{{ e.amount ? (e.amount | number: '1.2-2') : '' }}</td><td>{{ e.nextDue }}</td><td>{{ e.notes }}</td></tr> }
              @empty { <tr><td colspan="7" class="py-6 text-center text-slate-400">Nothing recorded yet</td></tr> }</tbody></table>
        </div></div></div>
    }
  `,
})
export class Livestock implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly rows = signal<any[]>([]);
  readonly summary = signal<any>(null);
  readonly options = signal<any>(null);
  readonly adding = signal(false);
  readonly record = signal<any>(null);
  species = '';
  status = 'ACTIVE';
  form: any = {};
  event: any = this.blankEvent();
  /** Days of pregnancy, offered as the date to expect the birth; the date can be changed. */
  private readonly gestation: Record<string, number> = { CATTLE: 283, GOATS: 150, SHEEP: 150, PIGS: 114, RABBITS: 31 };
  sale: any = { date: today(), quantity: 1, pricePerHead: null, customerId: null };

  ngOnInit(): void {
    void this.run(async () => {
      this.options.set(await firstValueFrom(this.http.get<any>('/api/farm/livestock/options')));
      await this.load();
    });
  }

  private blankEvent() {
    return { date: today(), kindCode: 'WEIGHT', weightKg: null, quantity: null, productId: null, productQuantity: null, nextDue: null, notes: '', offspringTag: null, offspringSex: null };
  }

  async load(): Promise<void> {
    await this.run(async () => {
      this.summary.set(await firstValueFrom(this.http.get<any>('/api/farm/livestock/summary')));
      this.rows.set((await firstValueFrom(this.http.get<{ items: any[] }>('/api/farm/livestock', { params: { size: 200, status: this.status, species: this.species } }))).items);
    });
  }

  startNew(): void {
    this.form = { tag: '', speciesCode: this.options()?.species[0]?.id, breed: '', sex: null, bornOn: null, quantity: 1, fieldId: null, acquiredOn: null, source: '', notes: '' };
    this.adding.set(true);
  }

  save(): void {
    void this.run(async () => {
      await firstValueFrom(this.http.post('/api/farm/livestock', this.form));
      this.adding.set(false);
      this.toast.success('Saved');
      await this.load();
    });
  }

  open(id: number): void {
    void this.run(async () => {
      this.record.set(await firstValueFrom(this.http.get<any>(`/api/farm/livestock/${id}`)));
      this.sale = { date: today(), quantity: 1, pricePerHead: null, customerId: this.options()?.customers[0]?.id ?? null };
    });
  }

  kindChosen(): void {
    const a = this.record();
    const days = this.gestation[a?.speciesCode];
    if (this.event.kindCode === 'SERVICE' && days) {
      this.event.nextDue = new Date(Date.parse(this.event.date) + days * 86400000).toLocaleDateString('en-CA');
      this.event.notes = this.event.notes || 'Expected birth';
    }
  }

  addEvent(): void {
    const a = this.record();
    void this.run(async () => {
      await firstValueFrom(this.http.post(`/api/farm/livestock/${a.id}/events`, this.event));
      this.toast.success('Recorded');
      this.event = { ...this.blankEvent(), kindCode: this.event.kindCode };
      this.record.set(await firstValueFrom(this.http.get<any>(`/api/farm/livestock/${a.id}`)));
      await this.load();
    });
  }

  sell(): void {
    const a = this.record();
    void this.run(async () => {
      await firstValueFrom(this.http.post(`/api/farm/livestock/${a.id}/sell`, this.sale));
      this.toast.success('Draft invoice made: check and post it under Sales');
      this.record.set(await firstValueFrom(this.http.get<any>(`/api/farm/livestock/${a.id}`)));
      await this.load();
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
