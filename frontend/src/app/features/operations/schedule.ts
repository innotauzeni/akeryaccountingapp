import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Screen } from './base';

interface Centre { id: number; name: string; hoursPerDay: number; weekends: number | boolean; costPerHour: number }
interface Order { id: number; number: string; workCentreId: number; hours: number; start: string; end: string; status: string; product: string; quantity: number }

/** Which work centre is busy when, over three weeks. */
@Component({
  imports: [FormsModule, DatePipe, DecimalPipe],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Production schedule</h1><p class="text-slate-500">Orders take the first free hours on their work centre</p></div>
      <label><span class="label">From</span><input type="date" class="input !w-auto" name="from" [(ngModel)]="from" (change)="load()" /></label></div>
    @if (can('MFG.SCHEDULE.EDIT')) {
      <form class="card mb-4 flex flex-wrap items-end gap-2" (ngSubmit)="add()">
        <label class="flex-1"><span class="label">New machine or work centre</span><input class="input" name="cname" [(ngModel)]="form.name" required maxlength="100" /></label>
        <label><span class="label">Hours a day</span><input type="number" step="any" min="1" max="24" class="input !w-28" name="hours" [(ngModel)]="form.hoursPerDay" required /></label>
        <label><span class="label">Cost per hour</span><input type="number" step="any" min="0" class="input !w-32" name="rate" [(ngModel)]="form.costPerHour" title="Labour and overheads for an hour on this machine" /></label>
        <label class="flex items-center gap-2 pb-2"><input type="checkbox" name="weekends" [(ngModel)]="form.weekends" /> Works weekends</label>
        <button class="btn" [disabled]="busy()">Add</button>
      </form>
    }
    @if (centres().length) {
      <div class="card mb-4 overflow-x-auto !p-0">
        <table class="w-full text-center text-xs">
          <thead class="grid-head"><tr><th class="px-3 py-2 text-left">Work centre</th>@for (d of days(); track d['date']) { <th class="px-1 py-2">{{ d['date'] | date: 'EEE' }}<br />{{ d['date'] | date: 'd' }}</th> }</tr></thead>
          <tbody>
            @for (c of centres(); track c.id) {
              <tr class="border-t border-slate-100 dark:border-slate-800">
                <td class="px-3 py-2 text-left font-medium whitespace-nowrap">{{ c.name }} <span class="text-slate-400">{{ c.hoursPerDay | number }} h</span>
                  <button class="ml-1 cursor-pointer text-xs text-blue-600 hover:underline" [title]="'Labour and overheads for an hour: set the rate'" (click)="setRate(c)">{{ c.costPerHour | number: '1.2-2' }}/h</button></td>
                @for (d of days(); track d['date']) {
                  <td class="p-1"><div class="rounded py-2" [title]="d['c' + c.id] + ' hours'" [class]="shade(num(d['c' + c.id]), c.hoursPerDay)">{{ num(d['c' + c.id]) ? (num(d['c' + c.id]) | number) : '' }}</div></td>
                }
              </tr>
            }
          </tbody>
        </table>
      </div>
      <h2 class="mb-2 font-bold">Orders waiting and under way</h2>
      <div class="card !p-0">
        @for (o of orders(); track o.id) {
          <div class="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-2 last:border-0 dark:border-slate-800">
            <span class="w-40 font-medium">{{ o.number }}</span><span class="mr-auto">{{ o.quantity | number }} × {{ o.product }} · {{ centreName(o.workCentreId) }} · {{ o.hours | number }} h</span>
            <span class="badge" [class]="o.status === 'IN_PROGRESS' ? 'badge-amber' : ''">{{ o.start }} → {{ o.end }}</span>
            @if (can('MFG.SCHEDULE.EDIT')) { <input type="date" class="input !w-auto !py-1" aria-label="Move to" [ngModel]="o.start" (ngModelChange)="move(o, $event)" /> }
          </div>
        } @empty { <p class="py-8 text-center text-slate-400">Nothing scheduled. Give a bill of materials a work centre and hours.</p> }
      </div>
    } @else { <p class="card py-10 text-center text-slate-400">Add your first machine or work centre above.</p> }
  `,
})
export class Schedule extends Screen implements OnInit {
  readonly centres = signal<Centre[]>([]);
  readonly orders = signal<Order[]>([]);
  readonly days = signal<Record<string, any>[]>([]);
  from = this.today;
  form = { name: '', hoursPerDay: 8, weekends: false, costPerHour: 0 };

  ngOnInit(): void {
    this.load();
  }

  load(): Promise<void> {
    return this.run(async () => {
      const found = await this.get<{ centres: Centre[]; orders: Order[]; days: Record<string, any>[] }>(`/api/manufacturing/schedule?from=${this.from}`);
      this.centres.set(found.centres);
      this.orders.set(found.orders);
      this.days.set(found.days);
    });
  }

  num(value: unknown): number {
    return Number(value) || 0;
  }

  shade(load: number, capacity: number): string {
    return !load ? 'bg-slate-100 dark:bg-slate-800' : load >= capacity ? 'bg-red-500 text-white' : load >= capacity / 2 ? 'bg-amber-400' : 'bg-emerald-400';
  }

  centreName(id: number): string {
    return this.centres().find(c => c.id === id)?.name ?? '';
  }

  async setRate(c: Centre): Promise<void> {
    const value = prompt(`Cost of an hour on ${c.name} (labour and overheads). It applies to orders completed from now on`, String(c.costPerHour));
    if (value === null || Number.isNaN(Number(value)) || Number(value) < 0) return;
    await this.send('put', `/api/manufacturing/work-centres/${c.id}/rate`, { costPerHour: Number(value) }, 'Rate saved');
  }

  async add(): Promise<void> {
    if (await this.send('post', '/api/manufacturing/work-centres', this.form)) this.form.name = '';
  }

  move(o: Order, date: string): void {
    if (date && date !== o.start) this.send('post', `/api/manufacturing/orders/${o.id}/schedule`, { date }, 'Moved');
  }
}
