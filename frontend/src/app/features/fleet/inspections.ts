import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';

interface Inspection { id: number; vehicle: string; driver: string | null; inspectedOn: string; odometer: number | null; result: string; notes: string | null; failed: number; failedItems: string | null; createdBy: string | null }
interface Choice { id: number | string; name: string }
interface Check { code: string; name: string; ok: boolean; note: string }

/** The check a driver makes before leaving: each item from the company's own list is ticked fine or not; one that is not needs a note, and the vehicle is flagged on the overview. */
@Component({
  imports: [FormsModule, FormHead, Icon],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="truck" title="Vehicle inspections" subtitle="The check before leaving. A failed item shows on the fleet overview until a later check passes" />
      <section class="section">
        <div class="mb-3 flex flex-wrap items-center gap-3">
          <input class="input mr-auto max-w-sm" placeholder="Search vehicle, driver, item…" name="q" [(ngModel)]="q" (ngModelChange)="load()" aria-label="Search" />
          <select class="input !w-auto" name="result" [(ngModel)]="result" (ngModelChange)="load()" aria-label="Result"><option value="">All results</option><option value="PASS">Passed</option><option value="FAIL">Failed</option></select>
          @if (canCreate) { <button class="btn" (click)="start()"><app-icon name="plus" /> New inspection</button> }
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-3">Date</th><th class="p-3">Vehicle</th><th class="p-3">Driver</th><th class="p-3 text-right">Odometer</th><th class="p-3">Result</th><th class="p-3">What failed</th></tr></thead>
            <tbody>
              @for (i of rows(); track i.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-3">{{ i.inspectedOn }}</td><td class="p-3 font-medium">{{ i.vehicle }}</td><td class="p-3">{{ i.driver }}</td><td class="p-3 text-right">{{ i.odometer }}</td>
                  <td class="p-3"><span class="badge" [class.badge-green]="i.result === 'PASS'" [class.badge-red]="i.result === 'FAIL'">{{ i.result === 'PASS' ? 'Passed' : 'Failed' }}</span></td>
                  <td class="p-3 text-slate-500">{{ i.failedItems }}</td>
                </tr>
              } @empty { <tr><td colspan="6" class="p-3 text-slate-500">No inspections yet.</td></tr> }
            </tbody>
          </table>
        </div>
      </section>
    </div>

    @if (editing()) {
      <div class="modal-backdrop">
        <form class="modal max-w-3xl" (ngSubmit)="save()" role="dialog" aria-modal="true">
          <div class="modal-head">
            <span class="modal-icon"><app-icon name="check" /></span>
            <div class="mr-auto"><h2 class="text-lg font-bold">New inspection</h2><p class="text-sm text-white/80">Untick anything that is not right and say what is wrong</p></div>
            <button type="button" class="modal-close" (click)="editing.set(false)" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="overflow-y-auto p-6">
            <div class="grid gap-4 sm:grid-cols-4">
              <label class="sm:col-span-2"><span class="label">Vehicle *</span><select class="input" name="vehicleId" [(ngModel)]="form.vehicleId" required>@for (c of vehicles(); track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
              <label><span class="label">Driver</span><select class="input" name="driverId" [(ngModel)]="form.driverId"><option [ngValue]="null">Not said</option>@for (c of drivers(); track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
              <label><span class="label">Date *</span><input type="date" class="input" name="inspectedOn" [(ngModel)]="form.inspectedOn" required /></label>
              <label><span class="label">Odometer (km)</span><input type="number" min="0" step="any" class="input" name="odometer" [(ngModel)]="form.odometer" /></label>
              <label class="sm:col-span-3"><span class="label">Notes</span><input class="input" name="notes" [(ngModel)]="form.notes" maxlength="500" /></label>
            </div>
            <h3 class="mt-5 mb-2 font-bold">Checks</h3>
            @for (k of checks; track k.code) {
              <div class="flex flex-wrap items-center gap-3 border-b border-slate-100 py-2 dark:border-slate-800">
                <label class="flex w-72 items-center gap-2"><input type="checkbox" [name]="'ok' + k.code" [attr.name]="'ok' + k.code" [(ngModel)]="k.ok" /> {{ k.name }}</label>
                @if (!k.ok) { <input class="input flex-1" [name]="'note' + k.code" [attr.name]="'note' + k.code" [(ngModel)]="k.note" placeholder="What is wrong?" maxlength="200" required /> }
              </div>
            }
          </div>
          <div class="modal-foot"><button type="button" class="btn-light" (click)="editing.set(false)">Cancel</button><button class="btn">Save inspection</button></div>
        </form>
      </div>
    }
  `,
})
export class Inspections implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly canCreate = inject(Session).can('FLT.INSPECTION.CREATE');
  readonly rows = signal<Inspection[]>([]);
  readonly vehicles = signal<Choice[]>([]);
  readonly drivers = signal<Choice[]>([]);
  readonly editing = signal(false);
  q = '';
  result = '';
  checks: Check[] = [];
  items: Choice[] = [];
  form = { vehicleId: null as number | null, driverId: null as number | null, inspectedOn: new Date().toLocaleDateString('en-CA'), odometer: null as number | null, notes: '' };

  async ngOnInit(): Promise<void> {
    await this.load();
    try {
      const o = await firstValueFrom(this.http.get<{ vehicles: Choice[]; drivers: Choice[]; inspectionItems: Choice[] }>('/api/fleet/options'));
      this.vehicles.set(o.vehicles);
      this.drivers.set(o.drivers);
      this.items = o.inspectionItems;
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async load(): Promise<void> {
    try {
      const params: Record<string, string> = {};
      if (this.q) params['q'] = this.q;
      if (this.result) params['f_result'] = this.result;
      this.rows.set((await firstValueFrom(this.http.get<{ items: Inspection[] }>('/api/fleet/inspections', { params }))).items);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  start(): void {
    this.checks = this.items.map(i => ({ code: String(i.id), name: i.name, ok: true, note: '' }));
    this.form = { vehicleId: null, driverId: null, inspectedOn: new Date().toLocaleDateString('en-CA'), odometer: null, notes: '' };
    this.editing.set(true);
  }

  async save(): Promise<void> {
    try {
      const r = await firstValueFrom(this.http.post<{ result: string }>('/api/fleet/inspections', { ...this.form, checks: this.checks.map(k => ({ code: k.code, ok: k.ok, note: k.ok ? null : k.note })) }));
      this.editing.set(false);
      if (r.result === 'PASS') this.toast.success('Inspection passed'); else this.toast.error('Inspection failed: the vehicle is flagged on the fleet overview');
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
