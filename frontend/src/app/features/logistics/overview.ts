import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { Job } from './jobs';

interface Overview {
  counts: { booked: number; onTheRoad: number; failed: number; late: number; delivered30: number; onTime30: number; withDue30: number; toInvoice: number };
  revenue30: { currency: string; amount: number; carrierCost: number }[]; active: Job[]; openClaims: number;
}
interface Board { vehicles: { id: number; name: string; capacityKg: number | null; state: string; goingTo: string | null; jobs: string | null; driver: string | null; loadKg: number; plannedTrips: number }[]; waiting: Job[] }
type Row = Record<string, string | number | null>;

/** The dispatcher's morning view: what is booked, what is on the road, what is late, and how each vehicle and driver has done. */
@Component({
  imports: [FormsModule, FormHead, Icon, DecimalPipe, RouterLink],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="truck" title="Logistics overview" subtitle="Jobs in progress, deliveries on time and how each vehicle and driver is doing" />
      @if (o(); as v) {
        <div class="grid grid-cols-2 gap-3 md:grid-cols-5">
          <div class="card"><div class="text-2xl font-bold">{{ v.counts.booked }}</div><div class="text-slate-500">Booked</div></div>
          <div class="card"><div class="text-2xl font-bold text-amber-600">{{ v.counts.onTheRoad }}</div><div class="text-slate-500">On the road</div></div>
          <div class="card"><div class="text-2xl font-bold" [class.text-red-600]="v.counts.late">{{ v.counts.late }}</div><div class="text-slate-500">Late</div></div>
          <div class="card"><div class="text-2xl font-bold text-emerald-600">{{ onTime() }}</div><div class="text-slate-500">On time (last 30 days)</div></div>
          <div class="card"><div class="text-2xl font-bold" [class.text-red-600]="v.counts.toInvoice">{{ v.counts.toInvoice }}</div><div class="text-slate-500">Delivered, not invoiced</div></div>
        </div>
        @if (checks().length) {
          <div class="rounded-lg bg-amber-50 p-3 text-amber-800">{{ checks().length }} kinds of record have not reached the accounts yet ({{ checkCount() }} in all). <a class="underline" routerLink="/logistics/books">Open the books check</a></div>
        }
        @if (v.openClaims) { <p class="text-red-600">{{ v.openClaims }} claim(s) are open: <a class="underline" routerLink="/m/logistics-claims">see them</a></p> }
        @if (board(); as b) {
          <section class="section">
            <h2>Planning board</h2>
            <div class="grid gap-3 md:grid-cols-3">
              @for (x of b.vehicles; track x.id) {
                <div class="card" [class.opacity-60]="x.state === 'OFF_ROAD'">
                  <div class="flex items-center gap-2"><b>{{ x.name }}</b><span class="badge ml-auto" [class.badge-green]="x.state === 'AVAILABLE'" [class.badge-amber]="x.state === 'ON_ROAD'" [class.badge-red]="x.state === 'OFF_ROAD'">{{ x.state === 'AVAILABLE' ? 'Free' : x.state === 'ON_ROAD' ? 'On the road' : 'Off the road' }}</span></div>
                  @if (x.state === 'ON_ROAD') { <div class="text-sm text-slate-600 dark:text-slate-300">{{ x.driver }} to {{ x.goingTo }}<br />{{ x.jobs }} · {{ x.loadKg }}@if (x.capacityKg) { / {{ x.capacityKg }} } kg</div> }
                  @else if (x.plannedTrips) { <div class="text-sm text-slate-500">{{ x.plannedTrips }} trip(s) planned</div> }
                </div>
              }
            </div>
            <h3 class="mt-4 mb-1 font-semibold">Waiting for a vehicle ({{ b.waiting.length }})</h3>
            @for (j of b.waiting; track j.id) {
              <div class="flex flex-wrap items-center gap-3 border-b border-slate-100 py-1.5 text-sm dark:border-slate-800"><b class="w-40">{{ j.number }}</b><span>{{ j.customer }}</span><span class="mr-auto text-slate-500">{{ j.origin }} to {{ j.destination }}, {{ j.weightKg ?? 0 }} kg</span><span [class.text-red-600]="j.late">{{ j.deliveryDue }}</span></div>
            } @empty { <p class="text-sm text-slate-500">Every booked job has a vehicle.</p> }
          </section>
        }
        @if (v.revenue30.length) {
          <p class="text-slate-600 dark:text-slate-300">Delivered in the last 30 days: @for (r of v.revenue30; track r.currency) { <b class="mr-3">{{ r.currency }} {{ r.amount | number: '1.2-2' }}</b> }</p>
        }
        <section class="section">
          <div class="mb-2 flex items-center"><h2 class="mr-auto !mb-0">Open jobs</h2><a class="btn-light" routerLink="/logistics/jobs">All jobs</a></div>
          @for (j of v.active; track j.id) {
            <div class="flex flex-wrap items-center gap-3 border-b border-slate-100 py-2 dark:border-slate-800">
              <b class="w-40">{{ j.number }}</b><span>{{ j.customer }}</span><span class="mr-auto text-slate-500">{{ j.origin }} to {{ j.destination }}</span>
              <span>{{ j.vehicle }}</span><span [class.text-red-600]="j.late">{{ j.deliveryDue }}</span>
              <span class="badge" [class.badge-amber]="true">{{ j.status === 'DISPATCHED' ? 'On the road' : 'Booked' }}</span>
            </div>
          } @empty { <p class="text-slate-500">No open jobs.</p> }
        </section>
      }
      <section class="section overflow-x-auto">
        <div class="mb-3 flex flex-wrap items-end gap-3 print:hidden">
          <h2 class="mr-auto !mb-0">Performance</h2>
          <label><span class="label">From</span><input type="date" class="input" name="from" [(ngModel)]="from" (change)="loadReport()" /></label>
          <label><span class="label">To</span><input type="date" class="input" name="to" [(ngModel)]="to" (change)="loadReport()" /></label>
          <button class="btn-light" (click)="print()"><app-icon name="print" /> Print</button>
        </div>
        <h3 class="mb-1 font-semibold">By vehicle</h3>
        <table class="mb-4 w-full text-left">
          <thead class="grid-head"><tr><th class="p-2">Vehicle</th><th class="p-2">Currency</th><th class="p-2 text-right">Jobs</th><th class="p-2 text-right">On time</th><th class="p-2 text-right">Km</th><th class="p-2 text-right">Income</th><th class="p-2 text-right">Fuel and repairs</th><th class="p-2 text-right">Left over</th></tr></thead>
          <tbody>
            @for (r of vehicles(); track $index) {
              <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2 font-medium">{{ r['name'] }}</td><td class="p-2">{{ r['currency'] }}</td><td class="p-2 text-right">{{ r['jobs'] }}</td><td class="p-2 text-right">{{ r['onTime'] }}</td>
                <td class="p-2 text-right">{{ r['km'] | number: '1.0-0' }}</td><td class="p-2 text-right">{{ r['income'] | number: '1.2-2' }}</td><td class="p-2 text-right">{{ r['runningCost'] | number: '1.2-2' }}</td>
                <td class="p-2 text-right font-semibold" [class.text-red-600]="+r['income']! - +r['runningCost']! < 0">{{ +r['income']! - +r['runningCost']! | number: '1.2-2' }}</td></tr>
            } @empty { <tr><td colspan="8" class="p-3 text-slate-500">No deliveries in this period.</td></tr> }
          </tbody>
        </table>
        <h3 class="mb-1 font-semibold">Hired-in carriers</h3>
        <table class="mb-4 w-full text-left">
          <thead class="grid-head"><tr><th class="p-2">Carrier</th><th class="p-2">Currency</th><th class="p-2 text-right">Jobs</th><th class="p-2 text-right">We charged</th><th class="p-2 text-right">They charged us</th><th class="p-2 text-right">Margin</th></tr></thead>
          <tbody>
            @for (r of carriers(); track $index) {
              <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2 font-medium">{{ r['name'] }}</td><td class="p-2">{{ r['currency'] }}</td><td class="p-2 text-right">{{ r['jobs'] }}</td><td class="p-2 text-right">{{ r['income'] | number: '1.2-2' }}</td><td class="p-2 text-right">{{ r['cost'] | number: '1.2-2' }}</td><td class="p-2 text-right font-semibold">{{ +r['income']! - +r['cost']! | number: '1.2-2' }}</td></tr>
            } @empty { <tr><td colspan="6" class="p-3 text-slate-500">No hired-in jobs in this period.</td></tr> }
          </tbody>
        </table>
        <h3 class="mb-1 font-semibold">Best customers</h3>
        <table class="mb-4 w-full text-left">
          <thead class="grid-head"><tr><th class="p-2">Customer</th><th class="p-2">Currency</th><th class="p-2 text-right">Jobs</th><th class="p-2 text-right">Billed</th></tr></thead>
          <tbody>
            @for (r of customers(); track $index) {
              <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2 font-medium">{{ r['name'] }}</td><td class="p-2">{{ r['currency'] }}</td><td class="p-2 text-right">{{ r['jobs'] }}</td><td class="p-2 text-right">{{ r['income'] | number: '1.2-2' }}</td></tr>
            } @empty { <tr><td colspan="4" class="p-3 text-slate-500">No deliveries in this period.</td></tr> }
          </tbody>
        </table>
        <h3 class="mb-1 font-semibold">By driver</h3>
        <table class="w-full text-left">
          <thead class="grid-head"><tr><th class="p-2">Driver</th><th class="p-2 text-right">Jobs</th><th class="p-2 text-right">On time</th><th class="p-2 text-right">Km</th></tr></thead>
          <tbody>
            @for (r of drivers(); track $index) {
              <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2 font-medium">{{ r['name'] }}</td><td class="p-2 text-right">{{ r['jobs'] }}</td><td class="p-2 text-right">{{ r['onTime'] }}</td><td class="p-2 text-right">{{ r['km'] | number: '1.0-0' }}</td></tr>
            } @empty { <tr><td colspan="4" class="p-3 text-slate-500">No deliveries in this period.</td></tr> }
          </tbody>
        </table>
      </section>
    </div>
  `,
})
export class LogisticsOverview implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);

  readonly checks = signal<{ count: number }[]>([]);
  readonly o = signal<Overview | null>(null);
  readonly vehicles = signal<Row[]>([]);
  readonly drivers = signal<Row[]>([]);
  readonly carriers = signal<Row[]>([]);
  readonly customers = signal<Row[]>([]);
  readonly board = signal<Board | null>(null);
  from = new Date(Date.now() - 30 * 864e5).toLocaleDateString('en-CA');
  to = new Date().toLocaleDateString('en-CA');

  checkCount(): number {
    return this.checks().reduce((n, c) => n + c.count, 0);
  }

  async ngOnInit(): Promise<void> {
    try {
      this.checks.set(await firstValueFrom(this.http.get<{ count: number }[]>('/api/transport/books-check')).catch(() => []));
      this.o.set(await firstValueFrom(this.http.get<Overview>('/api/logistics/overview')));
    } catch (e) {
      this.toast.error(message(e));
    }
    try {
      this.board.set(await firstValueFrom(this.http.get<Board>('/api/logistics/board')));
    } catch (e) {
      this.toast.error(message(e));
    }
    await this.loadReport();
  }

  onTime(): string {
    const c = this.o()?.counts;
    return c && c.withDue30 ? `${Math.round((100 * c.onTime30) / c.withDue30)}%` : 'n/a';
  }

  async loadReport(): Promise<void> {
    try {
      const r = await firstValueFrom(this.http.get<{ vehicles: Row[]; drivers: Row[]; carriers: Row[]; customers: Row[] }>('/api/logistics/reports/performance', { params: { from: this.from, to: this.to } }));
      this.vehicles.set(r.vehicles);
      this.drivers.set(r.drivers);
      this.carriers.set(r.carriers);
      this.customers.set(r.customers);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  print(): void {
    window.print();
  }
}
