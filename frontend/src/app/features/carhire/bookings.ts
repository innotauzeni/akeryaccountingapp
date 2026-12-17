import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';
import { BookingDetail } from './booking-detail';
import { CarCalendar, CarFines, CarOffice } from './desk';

interface Booking {
  id: number; number: string; status: string; regNumber: string; car: string; customer: string; driverName: string; pickupOn: string; returnDue: string; returnedOn: string | null;
  depositDue: number; depositHeld: number; odoOut: number | null; overdue: number | boolean; invoiceId: number | null; invoiceNumber: string | null; invoiceStatus: string | null; invoiceTotal: number | null; invoiceOwing: number | null;
}
interface Options {
  extras: { id: string; name: string }[]; cars: { id: number; name: string; daily: number; deposit: number; odometer: number | null }[];
  customers: { id: number; name: string }[]; accounts: { id: number; name: string }[]; taxes: { id: number; name: string }[];
}
type Mode = 'new' | 'out' | 'in' | 'deposit' | 'refund';

const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

/** Hiring cars out: book, take the deposit, hand over, take back, invoice. */
@Component({
  imports: [FormsModule, DecimalPipe, RouterLink, BookingDetail, CarCalendar, CarFines, CarOffice],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Car rental</h1><p class="text-slate-500">Bookings, hand-overs, returns and deposits</p></div>
      <a class="btn-light" routerLink="/m/car-rates">Cars and rates</a>
      @if (session.can('CAR.PRICE.VIEW')) { <a class="btn-light" routerLink="/m/car-price-rules">Season and company rates</a> }
      <button class="btn-light" (click)="startSearch()">Find a free car</button>
      @if (session.can('CAR.BOOKING.CREATE')) { <button class="btn" (click)="startNew()">+ New booking</button> }</div>
    <div class="mb-3 grid gap-3 sm:grid-cols-4">
      <div class="card"><div class="text-slate-500">Out now</div><div class="text-2xl font-bold">{{ count('OUT') }}</div></div>
      <div class="card"><div class="text-slate-500">Booked</div><div class="text-2xl font-bold">{{ count('BOOKED') }}</div></div>
      <div class="card !border-red-300"><div class="text-slate-500">Overdue</div><div class="text-2xl font-bold">{{ overdue() }}</div></div>
      <div class="card"><div class="text-slate-500">Deposits held</div><div class="text-2xl font-bold">{{ held() | number: '1.2-2' }}</div></div>
    </div>
    <div class="mb-3 flex flex-wrap gap-2">
      @for (t of tabs; track t[0]) { <button [class]="tab() === t[0] ? 'btn' : 'btn-light'" (click)="tab.set(t[0])">{{ t[1] }}</button> }
    </div>
    @if (tab() === 'calendar') { <app-car-calendar (open)="opened.set($event)" /> }
    @if (tab() === 'fines') { <app-car-fines /> }
    @if (tab() === 'office') { <app-car-office /> }
    @if (tab() === 'bookings') {
    <div class="card overflow-x-auto !p-0"><table class="w-full text-left">
      <thead class="text-slate-500"><tr><th class="px-3 py-2">Booking</th><th class="px-3 py-2">Car</th><th class="px-3 py-2">Customer and driver</th><th class="px-3 py-2">Out / due back</th><th class="px-3 py-2 text-right">Deposit</th><th class="px-3 py-2">Status</th><th class="px-3 py-2"></th></tr></thead>
      <tbody>
        @for (b of bookings(); track b.id) {
          <tr class="border-t border-slate-100 dark:border-slate-800">
            <td class="px-3 py-2 font-medium"><button class="cursor-pointer text-[var(--primary)] underline" (click)="opened.set(b.id)">{{ b.number }}</button></td><td class="px-3 py-2">{{ b.regNumber }}<div class="text-xs text-slate-500">{{ b.car }}</div></td>
            <td class="px-3 py-2">{{ b.customer }}<div class="text-xs text-slate-500">{{ b.driverName }}</div></td>
            <td class="px-3 py-2 whitespace-nowrap">{{ b.pickupOn }}<div class="text-xs" [class.text-red-600]="!!b.overdue">{{ b.returnedOn ?? b.returnDue }}</div></td>
            <td class="px-3 py-2 text-right tabular-nums">{{ b.depositHeld | number: '1.2-2' }}<div class="text-xs text-slate-500">of {{ b.depositDue | number: '1.2-2' }}</div></td>
            <td class="px-3 py-2"><span class="badge" [class.badge-green]="b.status === 'RETURNED'" [class.badge-amber]="b.status === 'OUT'" [class.badge-red]="!!b.overdue">{{ b.overdue ? 'Overdue' : b.status.toLowerCase() }}</span>
              @if (b.invoiceId) { <div class="text-xs">{{ b.invoiceNumber ?? 'draft invoice' }} · {{ b.invoiceTotal | number: '1.2-2' }}{{ b.invoiceStatus === 'POSTED' && b.invoiceOwing ? ', owing ' + (b.invoiceOwing | number: '1.2-2') : '' }}</div> }</td>
            <td class="px-3 py-1.5 text-right whitespace-nowrap">
              @if (session.can('CAR.BOOKING.EDIT')) {
                @if (b.status === 'QUOTE') { <button class="btn !py-1" (click)="confirmQuote(b)">Confirm</button> <button class="btn-light !py-1 !text-red-600" (click)="cancel(b)">Cancel</button> }
                @if (b.status === 'BOOKED' || b.status === 'OUT') { <button class="btn-light !py-1" (click)="start('deposit', b)">Deposit</button> }
                @if (b.status === 'BOOKED') { <button class="btn !py-1" (click)="start('out', b)">Hand over</button> <button class="btn-light !py-1 !text-red-600" (click)="cancel(b)">Cancel</button> }
                @if (b.status === 'OUT') { <button class="btn !py-1" (click)="start('in', b)">Take back</button> }
                @if (b.status === 'RETURNED' && b.depositHeld > 0 && b.invoiceStatus === 'POSTED' && b.invoiceOwing) { <button class="btn-light !py-1" (click)="apply(b)">Use deposit</button> }
                @if ((b.status === 'RETURNED' || b.status === 'CANCELLED') && b.depositHeld > 0) { <button class="btn-light !py-1" (click)="start('refund', b)">Refund</button> }
              }
              @if (b.invoiceId) { <a class="btn-light !py-1" routerLink="/trade/invoices">Invoices</a> }
            </td>
          </tr>
        } @empty { <tr><td colspan="7" class="px-3 py-10 text-center text-slate-400">No bookings yet. Give your cars a rate under Cars and rates, then add a booking.</td></tr> }
      </tbody>
    </table></div>
    }

    @if (opened(); as id) { <app-booking-detail [bookingId]="id" [cars]="options()?.cars ?? []" (closed)="closeDetail()" /> }
    @if (searching()) {
      <div class="modal-backdrop"><div class="modal max-w-2xl" role="dialog" aria-modal="true" aria-label="Find a free car">
        <div class="modal-head"><h2 class="mr-auto text-xl font-bold">Which cars are free?</h2><button class="modal-close" aria-label="Close" (click)="searching.set(false)">×</button></div>
        <div class="space-y-3 overflow-y-auto px-6 py-5">
          <form class="flex flex-wrap items-end gap-2" (ngSubmit)="search()"><label><span class="label">From</span><input type="datetime-local" class="input" name="sfrom" [(ngModel)]="wanted.from" required /></label>
            <label><span class="label">To</span><input type="datetime-local" class="input" name="sto" [(ngModel)]="wanted.to" required /></label><button class="btn">Search</button></form>
          @for (c of found(); track c.vehicleId) {
            <div class="flex flex-wrap items-center gap-2 border-t border-slate-100 py-2 dark:border-slate-800"><div class="mr-auto"><strong>{{ c.regNumber }}</strong> {{ c.car }} <span class="text-slate-500">{{ c.category }}</span>
              <div class="text-xs text-slate-500">{{ c.daily | number: '1.2-2' }} a day@if (c.rateName) { ({{ c.rateName }}) } · deposit {{ c.deposit | number: '1.2-2' }}</div></div>
              <span class="font-bold tabular-nums">{{ c.estimate | number: '1.2-2' }} <span class="text-xs font-normal text-slate-500">for {{ c.days }} day(s)</span></span>
              @if (session.can('CAR.BOOKING.CREATE')) { <button class="btn-light" (click)="bookFound(c.vehicleId)">Book or quote</button> }</div>
          } @empty { <p class="text-slate-400">{{ found() === null ? '' : 'No car is free for those dates.' }}</p> }
        </div>
      </div></div>
    }

    @if (mode(); as m) {
      <div class="modal-backdrop"><form class="modal max-w-2xl" role="dialog" aria-modal="true" [attr.aria-label]="titles[m]" (ngSubmit)="save()">
        <div class="modal-head"><h2 class="mr-auto text-xl font-bold">{{ titles[m] }}{{ target() ? ': ' + target()!.number : '' }}</h2><button type="button" class="modal-close" aria-label="Close" (click)="mode.set(null)">×</button></div>
        <div class="grid gap-3 overflow-y-auto px-6 py-5 sm:grid-cols-2">
          @if (m === 'new') {
            <label class="block sm:col-span-2"><span class="label">Car</span><select class="input" name="vehicle" [(ngModel)]="form.vehicleId" required>@for (c of options()?.cars ?? []; track c.id) { <option [ngValue]="c.id">{{ c.name }} · {{ c.daily | number: '1.2-2' }} a day</option> }</select></label>
            <label class="block sm:col-span-2"><span class="label">Customer</span><select class="input" name="customer" [(ngModel)]="form.customerId" required>@for (c of options()?.customers ?? []; track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
            <label><span class="label">Driver's ID or passport</span><input class="input" name="idnumber" [(ngModel)]="form.idNumber" maxlength="40" /></label>
            <label><span class="label">Driver's phone</span><input class="input" name="dphone" [(ngModel)]="form.driverPhone" maxlength="40" /></label>
            <label><span class="label">Driver's name</span><input class="input" name="driver" [(ngModel)]="form.driverName" required maxlength="150" /></label>
            <label><span class="label">Licence number</span><input class="input" name="licence" [(ngModel)]="form.licenceNo" required maxlength="40" /></label>
            <label><span class="label">Licence valid until</span><input type="date" class="input" name="expiry" [(ngModel)]="form.licenceExpiry" required /></label><span></span>
            <label><span class="label">Goes out</span><input type="datetime-local" class="input" name="pickup" [(ngModel)]="form.pickupOn" required /></label>
            <label><span class="label">Due back</span><input type="datetime-local" class="input" name="due" [(ngModel)]="form.returnDue" required /></label>
            <label><span class="label">Second driver (optional)</span><input class="input" name="second" [(ngModel)]="form.secondDriver" maxlength="150" /></label><span></span>
            <label><span class="label">Collected from</span><input class="input" name="pplace" [(ngModel)]="form.pickupPlace" maxlength="150" /></label>
            <label><span class="label">Returned to</span><input class="input" name="rplace" [(ngModel)]="form.returnPlace" maxlength="150" /></label>
            <label class="flex items-center gap-2 sm:col-span-2"><input type="checkbox" name="isquote" [(ngModel)]="form.quote" /> Quotation only (does not hold the car)</label>
            <fieldset class="sm:col-span-2"><legend class="label">Extras (price, and whether it is charged per day)</legend>
              @for (x of options()?.extras ?? []; track x.id) {
                <div class="flex items-center gap-2 py-0.5"><span class="w-48">{{ x.name }}</span><input type="number" min="0" step="any" class="input !w-28" [attr.name]="'x' + x.id" [name]="'x' + x.id" [(ngModel)]="extraPrice[x.id]" [attr.aria-label]="x.name + ' price'" />
                  <label class="flex items-center gap-1 text-xs"><input type="checkbox" [attr.name]="'d' + x.id" [name]="'d' + x.id" [(ngModel)]="extraDaily[x.id]" /> per day</label></div>
              }
            </fieldset>
          }
          @if (m === 'out' || m === 'in') {
            <label><span class="label">Odometer (km)</span><input type="number" min="0" class="input" name="odo" [(ngModel)]="form.odometer" required /></label>
            <label><span class="label">Fuel in the tank, in eighths (8 = full)</span><input type="number" min="0" max="8" class="input" name="fuel" [(ngModel)]="form.fuel" required /></label>
          }
          @if (m === 'in') {
            <label><span class="label">Came back</span><input type="datetime-local" class="input" name="returned" [(ngModel)]="form.returnedOn" required /></label>
            <label><span class="label">VAT on the hire</span><select class="input" name="tax" [(ngModel)]="form.taxCodeId"><option [ngValue]="null">No tax</option>@for (t of options()?.taxes ?? []; track t.id) { <option [ngValue]="t.id">{{ t.name }}</option> }</select></label>
            <label><span class="label">Damage charge (if any)</span><input type="number" min="0" step="any" class="input" name="damage" [(ngModel)]="form.damageCharge" /></label>
            <label><span class="label">Damage notes</span><input class="input" name="damagenotes" [(ngModel)]="form.damageNotes" maxlength="500" /></label>
          }
          @if (m === 'deposit' || m === 'refund') {
            <label><span class="label">Amount</span><input type="number" min="0" step="any" class="input" name="amount" [(ngModel)]="form.amount" required /></label>
            <label><span class="label">{{ m === 'deposit' ? 'Paid into' : 'Paid from' }}</span><select class="input" name="account" [(ngModel)]="form.accountId" required>@for (a of options()?.accounts ?? []; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select></label>
          }
        </div>
        <div class="flex justify-end gap-2 px-6 pb-5"><button type="button" class="btn-light" (click)="mode.set(null)">Cancel</button><button class="btn" [disabled]="busy()">{{ m === 'in' ? 'Take back and make the invoice' : 'Save' }}</button></div>
      </form></div>
    }
  `,
})
export class CarBookings implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly bookings = signal<Booking[]>([]);
  readonly options = signal<Options | null>(null);
  readonly mode = signal<Mode | null>(null);
  readonly target = signal<Booking | null>(null);
  readonly busy = signal(false);
  readonly titles: Record<Mode, string> = { new: 'New booking', out: 'Hand the car over', in: 'Take the car back', deposit: 'Take the deposit', refund: 'Refund the deposit' };
  form: any = {};
  readonly tabs: ['bookings' | 'calendar' | 'fines' | 'office', string][] = [['bookings', 'Bookings'], ['calendar', 'Calendar'], ['fines', 'Fines and tolls'], ['office', 'Earnings and terms']];
  readonly tab = signal<'bookings' | 'calendar' | 'fines' | 'office'>('bookings');
  readonly opened = signal<number | null>(null);
  readonly searching = signal(false);
  readonly found = signal<any[] | null>(null);
  wanted = { from: '', to: '' };

  startSearch(): void {
    const from = new Date(), to = new Date(from.getTime() + 2 * 86400000);
    this.wanted = { from: local(from), to: local(to) };
    this.found.set(null);
    this.searching.set(true);
  }

  search(): void {
    void this.run(async () => this.found.set(await firstValueFrom(this.http.get<any[]>('/api/car-hire/availability', { params: this.wanted }))));
  }

  bookFound(vehicleId: number): void {
    this.searching.set(false);
    this.startNew();
    this.form = { ...this.form, vehicleId, pickupOn: this.wanted.from, returnDue: this.wanted.to };
  }

  confirmQuote(b: Booking): void {
    void this.run(async () => { await firstValueFrom(this.http.post(`/api/car-hire/${b.id}/confirm`, {})); this.toast.success('Booked'); await this.load(); });
  }

  closeDetail(): void {
    this.opened.set(null);
    void this.run(() => this.load());
  }
  extraPrice: Record<string, number | null> = {};
  extraDaily: Record<string, boolean> = {};

  ngOnInit(): void {
    void this.run(() => this.load());
  }

  private async load(): Promise<void> {
    this.options.set(await firstValueFrom(this.http.get<Options>('/api/car-hire/options')));
    this.bookings.set(await firstValueFrom(this.http.get<Booking[]>('/api/car-hire')));
  }

  count(status: string): number {
    return this.bookings().filter(b => b.status === status).length;
  }

  overdue(): number {
    return this.bookings().filter(b => !!b.overdue).length;
  }

  held(): number {
    return this.bookings().reduce((t, b) => t + b.depositHeld, 0);
  }

  startNew(): void {
    const from = new Date(), to = new Date(from.getTime() + 24 * 3600 * 1000);
    this.form = { vehicleId: null, customerId: null, driverName: '', licenceNo: '', licenceExpiry: '', pickupOn: local(from), returnDue: local(to) };
    this.extraPrice = {};
    this.extraDaily = {};
    this.target.set(null);
    this.mode.set('new');
  }

  start(mode: Mode, b: Booking): void {
    this.target.set(b);
    this.form = {
      odometer: b.odoOut, fuel: 8, returnedOn: local(new Date()), taxCodeId: null, damageCharge: null, damageNotes: '',
      amount: mode === 'deposit' ? Math.max(0, b.depositDue - b.depositHeld) : b.depositHeld, accountId: null,
    };
    this.mode.set(mode);
  }

  async save(): Promise<void> {
    const m = this.mode()!, id = this.target()?.id;
    this.busy.set(true);
    await this.run(async () => {
      let url = '/api/car-hire', body: unknown = this.form, done = 'Saved';
      if (m === 'new') {
        const extras = Object.entries(this.extraPrice).filter(([, v]) => !!v).map(([code, amount]) => ({ code, amount, perDay: !!this.extraDaily[code] }));
        body = { ...this.form, licenceExpiry: this.form.licenceExpiry || null, extras };
        done = 'Booked';
      } else if (m === 'out') { url += `/${id}/check-out`; done = 'The car is out'; }
      else if (m === 'in') { url += `/${id}/check-in`; done = 'The car is back: check the draft invoice under Sales, then post it'; }
      else url += `/${id}/${m}`;
      await firstValueFrom(this.http.post(url, body));
      this.toast.success(done);
      this.mode.set(null);
      await this.load();
    });
    this.busy.set(false);
  }

  cancel(b: Booking): void {
    if (!confirm(`Cancel booking ${b.number}?`)) return;
    void this.run(async () => { await firstValueFrom(this.http.post(`/api/car-hire/${b.id}/cancel`, {})); await this.load(); });
  }

  apply(b: Booking): void {
    void this.run(async () => {
      const out = await firstValueFrom(this.http.post<{ applied: number }>(`/api/car-hire/${b.id}/apply-deposit`, {}));
      this.toast.success(`${out.applied.toFixed(2)} of the deposit used on the invoice`);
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
