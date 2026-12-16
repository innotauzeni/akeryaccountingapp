import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';

interface Alert { tone: string; kind: string; subject: string; text: string; due: string | null }
interface Overview {
  vehicles: { total: number; active: number; inService: number; outOfService: number }; drivers: number; openIncidents: number; alerts: Alert[];
  last30: { currency: string; fuel: number; repairs: number; litres: number }[];
}
type Row = Record<string, string | number | null>;

/** The fleet at a glance: what needs attention, what the last 30 days cost, and the cost of each vehicle for a period you choose. */
@Component({
  imports: [FormsModule, FormHead, Icon, DecimalPipe, RouterLink],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="truck" title="Fleet overview" subtitle="What needs attention, what it costs, and how each vehicle is doing" />
      @if (o(); as v) {
        <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div class="card"><div class="text-2xl font-bold">{{ v.vehicles.total }}</div><div class="text-slate-500">Vehicles</div></div>
          <div class="card"><div class="text-2xl font-bold text-emerald-600">{{ v.vehicles.active }}</div><div class="text-slate-500">On the road</div></div>
          <div class="card"><div class="text-2xl font-bold text-amber-600">{{ v.vehicles.inService + v.vehicles.outOfService }}</div><div class="text-slate-500">In the workshop or off the road</div></div>
          <div class="card"><div class="text-2xl font-bold" [class.text-red-600]="v.openIncidents">{{ v.openIncidents }}</div><div class="text-slate-500">Open incidents</div></div>
        </div>
        @if (checks().length) {
          <div class="rounded-lg bg-amber-50 p-3 text-amber-800">{{ checks().length }} kinds of record have not reached the accounts yet ({{ checkCount() }} in all). <a class="underline" routerLink="/transport/books">Open the books check</a></div>
        }
        <section class="section">
          <h2>Needs attention</h2>
          @for (a of v.alerts; track $index) {
            <div class="flex items-center gap-3 border-b border-slate-100 py-2 dark:border-slate-800">
              <span class="badge" [class.badge-red]="a.tone === 'red'" [class.badge-amber]="a.tone !== 'red'">{{ a.kind.toLowerCase() }}</span>
              <b>{{ a.subject }}</b><span class="mr-auto text-slate-500">{{ a.text }}</span>
              @if (a.kind === 'PAPER') { <a class="btn-light" routerLink="/m/fleet-documents">Open</a> } @else if (a.kind === 'SERVICE') { <a class="btn-light" routerLink="/m/fleet-schedules">Plan</a> } @else if (a.kind === 'INSPECTION') { <a class="btn-light" routerLink="/fleet/inspections">Open</a> } @else if (a.kind === 'FUEL') { <a class="btn-light" routerLink="/m/fleet-fuel">Fuel</a> }
            </div>
          } @empty { <p class="text-slate-500">Nothing is due: every paper, licence and service is in order.</p> }
        </section>
        @if (v.last30.length) {
          <section class="section">
            <h2>The last 30 days</h2>
            <div class="grid gap-3 md:grid-cols-3">
              @for (m of v.last30; track m.currency) {
                <div class="card"><div class="text-slate-500">{{ m.currency }}</div>
                  <div>Fuel <b>{{ m.fuel | number: '1.2-2' }}</b> ({{ m.litres | number: '1.0-0' }} L)</div><div>Repairs and services <b>{{ m.repairs | number: '1.2-2' }}</b></div></div>
              }
            </div>
          </section>
        }
      }
      <section class="section overflow-x-auto">
        <div class="mb-3 flex flex-wrap items-end gap-3 print:hidden">
          <h2 class="mr-auto !mb-0">Cost of each vehicle</h2>
          <label><span class="label">From</span><input type="date" class="input" name="from" [(ngModel)]="from" (change)="loadCosts()" /></label>
          <label><span class="label">To</span><input type="date" class="input" name="to" [(ngModel)]="to" (change)="loadCosts()" /></label>
          <button class="btn-light" (click)="print()"><app-icon name="print" /> Print</button>
        </div>
        <table class="w-full text-left">
          <thead class="grid-head"><tr><th class="p-2">Vehicle</th><th class="p-2">Currency</th><th class="p-2 text-right">Fuel</th><th class="p-2 text-right">Litres</th><th class="p-2 text-right">Repairs</th><th class="p-2 text-right">Incidents</th><th class="p-2 text-right">Total</th><th class="p-2 text-right">Km</th><th class="p-2 text-right">Cost per km</th><th class="p-2 text-right">L/100 km</th></tr></thead>
          <tbody>
            @for (r of costs(); track $index) {
              <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2 font-medium">{{ r['vehicle'] }}</td><td class="p-2">{{ r['currency'] }}</td>
                <td class="p-2 text-right">{{ r['fuel'] | number: '1.2-2' }}</td><td class="p-2 text-right">{{ r['litres'] | number: '1.0-0' }}</td><td class="p-2 text-right">{{ r['repairs'] | number: '1.2-2' }}</td>
                <td class="p-2 text-right">{{ r['incidents'] | number: '1.2-2' }}</td><td class="p-2 text-right font-semibold">{{ r['total'] | number: '1.2-2' }}</td><td class="p-2 text-right">{{ r['distance'] | number: '1.0-0' }}</td>
                <td class="p-2 text-right">{{ r['costPerKm'] === null ? '' : (r['costPerKm'] | number: '1.3-3') }}</td><td class="p-2 text-right">{{ r['litresPer100'] === null ? '' : (r['litresPer100'] | number: '1.1-1') }}</td></tr>
            } @empty { <tr><td colspan="10" class="p-3 text-slate-500">No costs recorded in this period.</td></tr> }
          </tbody>
        </table>
      </section>
    </div>
  `,
})
export class FleetOverview implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly canVehicles = inject(Session).can('FLT.VEHICLE.VIEW');

  readonly checks = signal<{ count: number }[]>([]);
  readonly o = signal<Overview | null>(null);
  readonly costs = signal<Row[]>([]);
  from = `${new Date().getFullYear()}-01-01`;
  to = new Date().toLocaleDateString('en-CA');

  checkCount(): number {
    return this.checks().reduce((n, c) => n + c.count, 0);
  }

  async ngOnInit(): Promise<void> {
    try {
      this.checks.set(await firstValueFrom(this.http.get<{ count: number }[]>('/api/transport/books-check')).catch(() => []));
      this.o.set(await firstValueFrom(this.http.get<Overview>('/api/fleet/overview')));
    } catch (e) {
      this.toast.error(message(e));
    }
    await this.loadCosts();
  }

  async loadCosts(): Promise<void> {
    if (!this.canVehicles) return;
    try {
      this.costs.set(await firstValueFrom(this.http.get<Row[]>('/api/fleet/reports/costs', { params: { from: this.from, to: this.to } })));
    } catch (e) {
      this.costs.set([]);
      this.toast.error(message(e));
    }
  }

  print(): void {
    window.print();
  }
}
