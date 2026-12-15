import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';

interface Trip {
  id: number; number: string; vehicleId: number; vehicle: string; capacityKg: number | null; driverId: number; driver: string; status: string; plannedStart: string | null; startedAt: string | null;
  endedAt: string | null; startOdometer: number | null; endOdometer: number | null; distance: number | null; advanceAmount: number | null; advanceCurrency: string | null; notes: string | null; jobs: number; loadKg: number; expenses: number;
}
interface TripJob { id: number; number: string; customer: string; origin: string; destination: string; cargo: string; weightKg: number | null; status: string; price: number | null; extras: number; currencyCode: string; deliveryDue: string | null }
interface Detail {
  trip: Trip; jobs: TripJob[]; expenses: { id: number; spentOn: string; expenseType: string; amount: number; currencyCode: string; note: string | null }[];
  expenseTotals: { currency: string; amount: number }[]; income: { currency: string; amount: number }[]; settlement?: { currency: string; advance: number; spent: number; balance: number };
}
interface Choice { id: number | string; name: string }

/** A trip is one run of a vehicle and driver that carries several jobs. Plan the jobs on it, start it once, record the road expenses and settle the driver's advance. */
@Component({
  imports: [FormsModule, FormHead, Icon, DecimalPipe],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="truck" title="Trips" subtitle="Several jobs on one vehicle: plan, start, deliver, settle the driver" />
      <section class="section">
        <div class="mb-3 flex flex-wrap items-center gap-3">
          <input class="input mr-auto max-w-sm" placeholder="Search trip, vehicle, driver…" name="q" [(ngModel)]="q" (ngModelChange)="load()" aria-label="Search" />
          <select class="input !w-auto" name="status" [(ngModel)]="status" (ngModelChange)="load()" aria-label="Status">
            <option value="">All statuses</option><option value="PLANNED">Planned</option><option value="ON_ROAD">On the road</option><option value="COMPLETED">Completed</option><option value="CANCELLED">Cancelled</option>
          </select>
          @if (canCreate) { <button class="btn" (click)="start()"><app-icon name="plus" /> New trip</button> }
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-3">Trip</th><th class="p-3">Vehicle</th><th class="p-3">Driver</th><th class="p-3">Start</th><th class="p-3 text-right">Jobs</th><th class="p-3 text-right">Load (kg)</th><th class="p-3">Status</th><th class="p-3"></th></tr></thead>
            <tbody>
              @for (t of rows(); track t.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-3 font-medium">{{ t.number }}</td><td class="p-3">{{ t.vehicle }}</td><td class="p-3">{{ t.driver }}</td><td class="p-3">{{ t.startedAt ?? t.plannedStart }}</td>
                  <td class="p-3 text-right">{{ t.jobs }}</td><td class="p-3 text-right">{{ t.loadKg }}@if (t.capacityKg) { <span class="text-xs text-slate-400"> / {{ t.capacityKg }}</span> }</td>
                  <td class="p-3"><span class="badge" [class.badge-green]="t.status === 'COMPLETED'" [class.badge-amber]="t.status === 'PLANNED' || t.status === 'ON_ROAD'" [class.badge-red]="t.status === 'CANCELLED'">{{ label(t.status) }}</span></td>
                  <td class="p-3 text-right"><button class="action" (click)="open(t.id)" aria-label="View"><app-icon name="eye" /></button></td>
                </tr>
              } @empty { <tr><td colspan="8" class="p-3 text-slate-500">No trips yet.</td></tr> }
            </tbody>
          </table>
        </div>
      </section>
    </div>

    @if (view(); as v) {
      <div class="modal-backdrop">
        <div class="modal max-w-5xl" role="dialog" aria-modal="true">
          <div class="modal-head">
            <span class="modal-icon"><app-icon name="truck" /></span>
            <div class="mr-auto"><h2 class="text-lg font-bold">{{ v.trip.number }} · {{ label(v.trip.status) }}</h2><p class="text-sm text-white/80">{{ v.trip.vehicle }} · {{ v.trip.driver }}</p></div>
            <button class="modal-close" (click)="view.set(null)" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="overflow-auto p-6">
            <p class="text-sm text-slate-600 dark:text-slate-300">Load {{ v.trip.loadKg }} kg@if (v.trip.capacityKg) { of {{ v.trip.capacityKg }} kg }
              @if (v.trip.startOdometer !== null) { · started at {{ v.trip.startOdometer }} km }@if (v.trip.distance !== null) { · {{ v.trip.distance }} km driven }</p>

            @if (canEdit) {
              <div class="mt-3 flex flex-wrap gap-2">
                @if (v.trip.status === 'PLANNED') { <button class="btn" (click)="startTrip(v.trip)">Start the trip</button><button class="btn-light" (click)="cancel(v.trip)">Cancel trip</button> }
                @if (v.trip.status === 'ON_ROAD') { <button class="btn" (click)="complete(v.trip)">Complete the trip</button> }
              </div>
            }

            <h3 class="mt-5 mb-2 font-bold">Jobs on this trip</h3>
            @if (v.trip.status === 'PLANNED' && canEdit) {
              <div class="mb-2 flex gap-2">
                <select class="input" name="addJob" [(ngModel)]="addJobId"><option [ngValue]="null">Add a booked job…</option>@for (j of free(); track j.id) { <option [ngValue]="j.id">{{ j.name }}</option> }</select>
                <button class="btn-light" [disabled]="!addJobId" (click)="addJob(v.trip)">Add</button>
              </div>
            }
            <table class="w-full text-left">
              <thead class="grid-head"><tr><th class="p-2">Job</th><th class="p-2">Customer</th><th class="p-2">Route</th><th class="p-2">Cargo</th><th class="p-2 text-right">Kg</th><th class="p-2">Status</th><th class="p-2 text-right">Value</th><th class="p-2"></th></tr></thead>
              <tbody>
                @for (j of v.jobs; track j.id) {
                  <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2 font-medium">{{ j.number }}</td><td class="p-2">{{ j.customer }}</td><td class="p-2">{{ j.origin }} to {{ j.destination }}</td><td class="p-2">{{ j.cargo }}</td>
                    <td class="p-2 text-right">{{ j.weightKg }}</td><td class="p-2">{{ label(j.status) }}</td><td class="p-2 text-right">{{ j.currencyCode }} {{ (j.price ?? 0) + j.extras | number: '1.2-2' }}</td>
                    <td class="p-2 text-right">@if (v.trip.status === 'PLANNED' && canEdit) { <button class="text-red-600" (click)="removeJob(v.trip, j.id)" aria-label="Remove">×</button> }</td></tr>
                } @empty { <tr><td colspan="8" class="p-2 text-slate-500">No jobs planned yet.</td></tr> }
              </tbody>
            </table>

            <h3 class="mt-5 mb-2 font-bold">Settlement</h3>
            @if (v.settlement; as s) {
              <p>Advance given <b>{{ s.currency }} {{ s.advance | number: '1.2-2' }}</b>, spent on the road <b>{{ s.spent | number: '1.2-2' }}</b>:
                @if (s.balance >= 0) { the driver returns <b>{{ s.balance | number: '1.2-2' }}</b> } @else { the driver is owed <b>{{ -s.balance | number: '1.2-2' }}</b> }</p>
            } @else { <p class="text-slate-500">No advance was given to the driver.</p> }
            @for (e of v.expenses; track e.id) {
              <div class="flex gap-3 border-b border-slate-100 py-1.5 text-sm dark:border-slate-800"><span>{{ e.spentOn }}</span><span class="w-40 font-medium">{{ e.expenseType }}</span><span class="mr-auto text-slate-500">{{ e.note }}</span><b>{{ e.currencyCode }} {{ e.amount | number: '1.2-2' }}</b></div>
            }
            @if (canExpense && v.trip.status !== 'CANCELLED') {
              <form class="mt-3 grid items-end gap-2 rounded-xl bg-slate-100 p-3 sm:grid-cols-5 dark:bg-slate-800" (ngSubmit)="expense(v.trip)">
                <label><span class="label">Expense *</span><select class="input" name="expenseType" [(ngModel)]="exp.expenseType" required>@for (c of expenseTypes(); track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select></label>
                <label><span class="label">Amount *</span><input type="number" min="0" step="any" class="input" name="amount" [(ngModel)]="exp.amount" required /></label>
                <label><span class="label">Currency</span><select class="input" name="currencyCode" [(ngModel)]="exp.currencyCode">@for (c of currencies(); track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select></label>
                <label><span class="label">Note</span><input class="input" name="note" [(ngModel)]="exp.note" maxlength="250" /></label>
                <button class="btn">Add expense</button>
              </form>
            }
            @if (v.income.length) {
              <p class="mt-4 text-sm text-slate-600 dark:text-slate-300">Income from the jobs: @for (i of v.income; track i.currency) { <b class="mr-3">{{ i.currency }} {{ i.amount | number: '1.2-2' }}</b> }
                · expenses: @for (i of v.expenseTotals; track i.currency) { <b class="mr-3">{{ i.currency }} {{ i.amount | number: '1.2-2' }}</b> }</p>
            }
          </div>
        </div>
      </div>
    }

    @if (editing()) {
      <div class="modal-backdrop">
        <form class="modal max-w-3xl" (ngSubmit)="save()" role="dialog" aria-modal="true">
          <div class="modal-head">
            <span class="modal-icon"><app-icon name="truck" /></span>
            <div class="mr-auto"><h2 class="text-lg font-bold">New trip</h2><p class="text-sm text-white/80">Choose the vehicle and driver, then the jobs that go with them</p></div>
            <button type="button" class="modal-close" (click)="editing.set(false)" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="grid gap-4 overflow-y-auto p-6 sm:grid-cols-3">
            <label><span class="label">Vehicle *</span><select class="input" name="vehicleId" [(ngModel)]="form.vehicleId" required>@for (c of vehicles(); track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
            <label><span class="label">Driver *</span><select class="input" name="driverId" [(ngModel)]="form.driverId" required>@for (c of drivers(); track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
            <label><span class="label">Leaves on</span><input type="date" class="input" name="plannedStart" [(ngModel)]="form.plannedStart" /></label>
            <label><span class="label">Advance given to the driver</span><input type="number" min="0" step="any" class="input" name="advanceAmount" [(ngModel)]="form.advanceAmount" /></label>
            <label><span class="label">Advance currency</span><select class="input" name="advanceCurrency" [(ngModel)]="form.advanceCurrency">@for (c of currencies(); track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select></label>
            <label><span class="label">Notes</span><input class="input" name="notes" [(ngModel)]="form.notes" maxlength="300" /></label>
            <div class="sm:col-span-3">
              <span class="label">Jobs to carry (booked, not yet on a trip)</span>
              @for (j of free(); track j.id) { <label class="flex items-center gap-2 py-0.5"><input type="checkbox" [name]="'job' + j.id" [attr.name]="'job' + j.id" [checked]="picked.has(j.id)" (change)="toggle(j.id)" /> {{ j.name }}</label> }
              @if (!free().length) { <p class="text-sm text-slate-500">There are no booked jobs waiting for a vehicle.</p> }
            </div>
          </div>
          <div class="modal-foot"><button type="button" class="btn-light" (click)="editing.set(false)">Cancel</button><button class="btn">Plan trip</button></div>
        </form>
      </div>
    }
  `,
})
export class Trips implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);

  readonly canCreate = this.session.can('TRN.TRIP.CREATE');
  readonly canEdit = this.session.can('TRN.TRIP.EDIT');
  readonly canExpense = this.session.can('TRN.EXPENSE.CREATE');
  readonly rows = signal<Trip[]>([]);
  readonly view = signal<Detail | null>(null);
  readonly editing = signal(false);
  readonly vehicles = signal<Choice[]>([]);
  readonly drivers = signal<Choice[]>([]);
  readonly currencies = signal<Choice[]>([]);
  readonly expenseTypes = signal<Choice[]>([]);
  readonly free = signal<{ id: number; name: string }[]>([]);
  q = '';
  status = '';
  addJobId: number | null = null;
  picked = new Set<number>();
  form = { vehicleId: null as number | null, driverId: null as number | null, plannedStart: null as string | null, advanceAmount: null as number | null, advanceCurrency: 'USD', notes: '' };
  exp = { expenseType: '', amount: null as number | null, currencyCode: 'USD', note: '' };

  async ngOnInit(): Promise<void> {
    await this.load();
    try {
      const o = await firstValueFrom(this.http.get<{ vehicles: Choice[]; drivers: Choice[]; currencies: Choice[]; expenseTypes: Choice[]; baseCurrency: string }>('/api/logistics/options'));
      this.vehicles.set(o.vehicles);
      this.drivers.set(o.drivers);
      this.currencies.set(o.currencies);
      this.expenseTypes.set(o.expenseTypes);
      this.form.advanceCurrency = o.baseCurrency;
      this.exp.currencyCode = o.baseCurrency;
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  label(s: string): string {
    return s === 'ON_ROAD' || s === 'DISPATCHED' ? 'On the road' : s.charAt(0) + s.slice(1).toLowerCase();
  }

  async load(): Promise<void> {
    try {
      const params: Record<string, string> = { size: '100' };
      if (this.q) params['q'] = this.q;
      if (this.status) params['status'] = this.status;
      this.rows.set((await firstValueFrom(this.http.get<{ items: Trip[] }>('/api/logistics/trips', { params }))).items);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  private async loadFree(): Promise<void> {
    const jobs = (await firstValueFrom(this.http.get<{ items: { id: number; number: string; origin: string; destination: string; weightKg: number | null; status: string; tripId: number | null; carrierPartyId: number | null }[] }>('/api/logistics/jobs', { params: { status: 'BOOKED', size: '200' } }))).items;
    this.free.set(jobs.filter(j => !j.tripId && !j.carrierPartyId).map(j => ({ id: j.id, name: `${j.number}: ${j.origin} to ${j.destination}${j.weightKg ? ', ' + j.weightKg + ' kg' : ''}` })));
  }

  async start(): Promise<void> {
    try {
      await this.loadFree();
    } catch (e) {
      this.toast.error(message(e));
    }
    this.picked = new Set();
    this.form = { ...this.form, vehicleId: null, driverId: null, plannedStart: null, advanceAmount: null, notes: '' };
    this.editing.set(true);
  }

  toggle(id: number): void {
    if (this.picked.has(id)) this.picked.delete(id); else this.picked.add(id);
  }

  async open(id: number): Promise<void> {
    try {
      this.view.set(await firstValueFrom(this.http.get<Detail>(`/api/logistics/trips/${id}`)));
      if (this.view()!.trip.status === 'PLANNED') await this.loadFree();
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  save(): Promise<void> {
    return this.run(async () => {
      const made = await firstValueFrom(this.http.post<{ id: number; number: string }>('/api/logistics/trips', { ...this.form, plannedStart: this.form.plannedStart || null, advanceAmount: this.form.advanceAmount || null, jobIds: [...this.picked] }));
      this.toast.success(`Planned ${made.number}`);
      this.editing.set(false);
      await this.open(made.id);
    });
  }

  addJob(t: Trip): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/logistics/trips/${t.id}/jobs`, { jobId: this.addJobId }));
      this.addJobId = null;
      await this.open(t.id);
    });
  }

  removeJob(t: Trip, jobId: number): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.delete(`/api/logistics/trips/${t.id}/jobs/${jobId}`));
      await this.open(t.id);
    });
  }

  startTrip(t: Trip): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/logistics/trips/${t.id}/start`, {}));
      this.toast.success('The trip is on the road: every job on it is now out for delivery');
      await this.open(t.id);
    });
  }

  complete(t: Trip): Promise<void> | void {
    const end = prompt('Odometer at the end of the trip (km), or leave empty', '');
    if (end === null) return;
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/logistics/trips/${t.id}/complete`, { endOdometer: end ? Number(end) : null, note: null }));
      this.toast.success('Trip completed');
      await this.open(t.id);
    });
  }

  cancel(t: Trip): Promise<void> | void {
    const note = prompt('Why is the trip cancelled?', '');
    if (!note) return;
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/logistics/trips/${t.id}/cancel`, { note }));
      await this.open(t.id);
    });
  }

  expense(t: Trip): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post('/api/logistics/expenses', { tripId: t.id, ...this.exp, spentOn: new Date().toLocaleDateString('en-CA'), note: this.exp.note || null }));
      this.exp = { ...this.exp, amount: null, note: '' };
      await this.open(t.id);
    });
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
