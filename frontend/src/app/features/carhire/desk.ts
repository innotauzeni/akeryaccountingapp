import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';

const iso = (d: Date) => d.toLocaleDateString('en-CA');

/** The calendar of which car is out when. */
@Component({
  selector: 'app-car-calendar',
  template: `
    <div class="mb-2 flex flex-wrap items-center gap-2">
      <button class="btn-light" (click)="move(-7)">← Week</button><button class="btn-light" (click)="today()">Today</button><button class="btn-light" (click)="move(7)">Week →</button>
      <span class="text-sm text-slate-500">Amber: out now. Blue: booked. Grey: returned. Click a block to open the hire.</span>
    </div>
    <div class="card overflow-x-auto !p-0"><table class="w-full min-w-[900px] text-left text-xs">
      <thead><tr><th class="sticky left-0 bg-white px-2 py-2 dark:bg-slate-900">Car</th>@for (day of days(); track day) { <th class="px-1 py-2 text-center" [class.text-red-600]="day === todayIso">{{ day.slice(8) }}<div class="text-slate-400">{{ day.slice(5, 7) }}</div></th> }</tr></thead>
      <tbody>@for (c of cars(); track c.vehicleId) {
        <tr class="border-t border-slate-100 dark:border-slate-800"><td class="sticky left-0 bg-white px-2 py-1.5 font-medium whitespace-nowrap dark:bg-slate-900">{{ c.regNumber }} <span class="text-slate-400">{{ c.car }}</span></td>
          @for (day of days(); track day) {
            <td class="p-0.5">@if (on(c.vehicleId, day); as b) { <button class="block h-6 w-full cursor-pointer rounded text-[10px] text-white" [style.background]="b.status === 'OUT' ? '#d97706' : b.status === 'BOOKED' ? '#2563eb' : '#94a3b8'" [title]="b.number + ' ' + b.customer" [attr.aria-label]="c.regNumber + ' ' + day + ' ' + b.customer" (click)="open.emit(b.id)">{{ b.customer.slice(0, 3) }}</button> }</td>
          }
        </tr>
      }</tbody>
    </table></div>
  `,
})
export class CarCalendar implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly open = output<number>();
  readonly cars = signal<{ vehicleId: number; regNumber: string; car: string }[]>([]);
  private readonly bookings = signal<{ id: number; number: string; vehicleId: number; status: string; customer: string; fromDay: string; toDay: string }[]>([]);
  readonly days = signal<string[]>([]);
  readonly todayIso = iso(new Date());
  private start = new Date();

  ngOnInit(): void {
    this.today();
  }

  today(): void {
    this.start = new Date(Date.now() - 2 * 86400000);
    void this.load();
  }

  move(by: number): void {
    this.start = new Date(this.start.getTime() + by * 86400000);
    void this.load();
  }

  on(vehicleId: number, day: string) {
    return this.bookings().find(b => b.vehicleId === vehicleId && b.fromDay <= day && b.toDay >= day);
  }

  private async load(): Promise<void> {
    try {
      const out = await firstValueFrom(this.http.get<any>('/api/car-hire/calendar', { params: { from: iso(this.start), days: 21 } }));
      this.days.set(Array.from({ length: 21 }, (_, i) => iso(new Date(this.start.getTime() + i * 86400000))));
      this.cars.set(out.cars);
      this.bookings.set(out.bookings);
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}

/** Fines and tolls that arrive after the car is back. */
@Component({
  selector: 'app-car-fines',
  imports: [FormsModule, DecimalPipe],
  template: `
    @if (session.can('CAR.BOOKING.EDIT')) {
      <form class="card mb-3 flex flex-wrap items-end gap-2" (ngSubmit)="add()">
        <label><span class="label">Car</span><select class="input !w-52" name="car" [(ngModel)]="form.vehicleId" required>@for (c of cars(); track c.vehicleId) { <option [ngValue]="c.vehicleId">{{ c.regNumber }}</option> }</select></label>
        <label><span class="label">Kind</span><select class="input !w-44" name="kind" [(ngModel)]="form.kind" required>@for (k of kinds(); track k.id) { <option [value]="k.id">{{ k.name }}</option> }</select></label>
        <label><span class="label">When it happened</span><input type="datetime-local" class="input" name="when" [(ngModel)]="form.happenedOn" required /></label>
        <label><span class="label">Ticket number</span><input class="input !w-32" name="ref" [(ngModel)]="form.reference" maxlength="60" /></label>
        <label><span class="label">Amount</span><input type="number" min="0" step="any" class="input !w-28" name="amount" [(ngModel)]="form.amount" required /></label>
        <label><span class="label">Your fee</span><input type="number" min="0" step="any" class="input !w-24" name="fee" [(ngModel)]="form.adminFee" /></label>
        <button class="btn" [disabled]="!form.vehicleId || !form.kind || !form.happenedOn || !form.amount">Record</button>
      </form>
    }
    <div class="card overflow-x-auto !p-0"><table class="w-full text-left">
      <thead class="text-slate-500"><tr><th class="px-3 py-2">When</th><th class="px-3 py-2">Car</th><th class="px-3 py-2">What</th><th class="px-3 py-2">Who had the car</th><th class="px-3 py-2 text-right">Charge</th><th></th></tr></thead>
      <tbody>@for (f of items(); track f.id) {
        <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-3 py-2">{{ f.happenedOn }}</td><td class="px-3 py-2">{{ f.regNumber }}</td><td class="px-3 py-2">{{ kindName(f.kind) }} {{ f.reference }}</td>
          <td class="px-3 py-2">{{ f.customer ?? 'Nobody: it was in' }} <span class="text-xs text-slate-500">{{ f.booking }}</span></td><td class="px-3 py-2 text-right tabular-nums">{{ f.amount + f.adminFee | number: '1.2-2' }}</td>
          <td class="px-3 py-1.5 text-right whitespace-nowrap">@if (f.status === 'OPEN' && session.can('CAR.BOOKING.EDIT')) { @if (f.customer) { <button class="btn !py-1" (click)="act(f.id, 'recharge')">Invoice the hirer</button> } <button class="btn-light !py-1" (click)="act(f.id, 'waive')">Waive</button> } @else { {{ f.status.toLowerCase() }} }</td></tr>
      } @empty { <tr><td colspan="6" class="px-3 py-8 text-center text-slate-400">No fines recorded</td></tr> }</tbody>
    </table></div>
  `,
})
export class CarFines implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly items = signal<any[]>([]);
  readonly kinds = signal<{ id: string; name: string }[]>([]);
  readonly cars = signal<{ vehicleId: number; regNumber: string }[]>([]);
  form: any = this.blank();

  ngOnInit(): void {
    void this.run(async () => {
      this.cars.set((await firstValueFrom(this.http.get<any>('/api/car-hire/calendar', { params: { from: iso(new Date()) } }))).cars);
      await this.load();
    });
  }

  private blank() {
    return { vehicleId: null, kind: '', happenedOn: '', reference: '', amount: null, adminFee: null };
  }

  private async load(): Promise<void> {
    const out = await firstValueFrom(this.http.get<any>('/api/car-hire/fines'));
    this.kinds.set(out.kinds);
    this.items.set(out.items);
  }

  kindName(code: string): string {
    return this.kinds().find(k => k.id === code)?.name ?? code;
  }

  add(): void {
    void this.run(async () => {
      const out = await firstValueFrom(this.http.post<{ hirer: string }>('/api/car-hire/fines', this.form));
      this.toast.success(out.hirer ? `Recorded. The car was with ${out.hirer}` : 'Recorded. Nobody had the car then');
      this.form = this.blank();
      await this.load();
    });
  }

  act(id: number, action: 'recharge' | 'waive'): void {
    void this.run(async () => {
      await firstValueFrom(this.http.post(`/api/car-hire/fines/${id}/${action}`, {}));
      this.toast.success(action === 'recharge' ? 'Draft invoice made: post it under Sales' : 'Waived');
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

/** What each car earned, cost and how busy it was; and the terms printed on agreements. */
@Component({
  selector: 'app-car-office',
  imports: [FormsModule, DecimalPipe],
  template: `
    <div class="card mb-3"><h2 class="mb-2 font-bold">Earnings by car</h2>
      <form class="mb-2 flex flex-wrap items-end gap-2" (ngSubmit)="report()"><label><span class="label">From</span><input type="date" class="input" name="from" [(ngModel)]="from" /></label><label><span class="label">To</span><input type="date" class="input" name="to" [(ngModel)]="to" /></label><button class="btn-light">Show</button></form>
      <div class="overflow-x-auto"><table class="w-full text-left"><thead class="text-slate-500"><tr><th class="py-1">Car</th><th class="py-1 text-right">Hires</th><th class="py-1 text-right">Days out</th><th class="py-1">Busy</th><th class="py-1 text-right">Income</th><th class="py-1 text-right">Fuel</th><th class="py-1 text-right">Repairs</th><th class="py-1 text-right">Profit</th></tr></thead>
        <tbody>@for (r of rows(); track r.vehicleId) {
          <tr class="border-t border-slate-100 dark:border-slate-800"><td class="py-1.5">{{ r.regNumber }} <span class="text-slate-500">{{ r.car }}</span></td><td class="py-1.5 text-right">{{ r.hires }}</td><td class="py-1.5 text-right">{{ r.daysHired }}</td>
            <td class="py-1.5"><div class="flex items-center gap-2"><div class="h-2 w-24 rounded bg-slate-100"><div class="h-2 rounded bg-emerald-500" [style.width.%]="r.utilisation"></div></div>{{ r.utilisation }}%</div></td>
            <td class="py-1.5 text-right tabular-nums">{{ r.income | number: '1.2-2' }}</td><td class="py-1.5 text-right tabular-nums">{{ r.fuel | number: '1.2-2' }}</td><td class="py-1.5 text-right tabular-nums">{{ r.repairs | number: '1.2-2' }}</td>
            <td class="py-1.5 text-right font-bold tabular-nums" [class.text-red-600]="r.profit < 0">{{ r.profit | number: '1.2-2' }}</td></tr>
        }</tbody></table></div>
      <p class="mt-1 text-xs text-slate-500">Income is from posted hire invoices dated in the period, before tax. Fuel and repairs are what Fleet has recorded.</p>
    </div>
    <form class="card space-y-2" (ngSubmit)="save()"><h2 class="font-bold">Agreement terms</h2>
      <div class="flex flex-wrap gap-2"><label><span class="label">Excess after accident or theft</span><input type="number" min="0" step="any" class="input !w-40" name="excess" [(ngModel)]="settings.excess" /></label>
        <label><span class="label">Youngest driver</span><input type="number" min="16" max="80" class="input !w-28" name="age" [(ngModel)]="settings.minAge" /></label></div>
      <label class="block"><span class="label">Terms printed on every agreement (have a lawyer check them)</span><textarea class="input !h-44" name="terms" [(ngModel)]="settings.terms" maxlength="8000"></textarea></label>
      @if (session.can('CAR.RATE.EDIT')) { <button class="btn">Save</button> }
    </form>
  `,
})
export class CarOffice implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly rows = signal<any[]>([]);
  from = iso(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  to = iso(new Date());
  settings: any = { excess: 0, minAge: 23, terms: '' };

  ngOnInit(): void {
    void this.report();
    firstValueFrom(this.http.get('/api/car-hire/settings')).then(s => (this.settings = s)).catch(e => this.toast.error(message(e)));
  }

  async report(): Promise<void> {
    try {
      this.rows.set(await firstValueFrom(this.http.get<any[]>('/api/car-hire/report', { params: { from: this.from, to: this.to } })));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async save(): Promise<void> {
    try {
      await firstValueFrom(this.http.put('/api/car-hire/settings', this.settings));
      this.toast.success('Saved');
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
