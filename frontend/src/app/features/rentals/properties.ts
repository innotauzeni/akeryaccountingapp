import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';

interface Property { id: number; code: string; name: string; address: string | null; ownerId: number | null }
interface Unit { id: number; propertyId: number; code: string; description: string | null; currencyCode: string; askingRent: number; leaseNumber: string | null; occupant: string | null; unitType?: string | null; unitTypeName?: string | null }

@Component({
  imports: [FormsModule, FormHead, DecimalPipe, RouterLink],
  template: `
    <div class="mx-auto max-w-5xl space-y-4">
      <app-form-head icon="home" title="Properties &amp; units" subtitle="What you let, and what is vacant" />
      @if (units().length) {
        <div class="grid grid-cols-3 gap-3">
          <div class="card"><div class="text-2xl font-bold">{{ units().length }}</div><div class="text-slate-500">Units</div></div>
          <div class="card"><div class="text-2xl font-bold text-emerald-600">{{ letCount() }}</div><div class="text-slate-500">Let</div></div>
          <div class="card"><div class="text-2xl font-bold text-amber-600">{{ units().length - letCount() }}</div><div class="text-slate-500">Vacant</div></div>
        </div>
      }
      @for (p of properties(); track p.id) {
        <section class="section">
          <h2>{{ p.code }} · {{ p.name }} <span class="text-sm font-normal text-slate-400">{{ p.address }}</span></h2>
          @if (owners().length) {
            <label class="mb-2 flex items-center gap-2 text-sm"><span class="text-slate-500">Owner</span>
              <select class="input !w-auto" [name]="'owner' + p.id" [attr.name]="'owner' + p.id" [ngModel]="p.ownerId" (ngModelChange)="setOwner(p, $event)" [disabled]="!canEdit"><option [ngValue]="null">Own property (no landlord)</option>@for (o of owners(); track o.id) { <option [ngValue]="o.id">{{ o.name }}</option> }</select></label>
          }
          @for (u of unitsOf(p.id); track u.id) {
            <div class="flex flex-wrap items-center gap-3 border-b border-slate-100 py-2 dark:border-slate-800">
              <b class="w-20">{{ u.code }}</b>@if (u.unitTypeName) { <span class="badge">{{ u.unitTypeName }}</span> }<span class="mr-auto text-slate-500">{{ u.description }}</span>
              <span>{{ u.currencyCode }} {{ u.askingRent | number: '1.2-2' }}</span>
              @if (u.occupant) { <span class="badge badge-green">{{ u.occupant }} · {{ u.leaseNumber }}</span> }
              @else { <span class="badge badge-amber">Vacant</span> @if (canLet) { <a class="btn-light" routerLink="/rentals/leases" [queryParams]="{ unit: u.id }">Let it</a> } }
            </div>
          } @empty { <p class="text-slate-500">No units yet.</p> }
          @if (canCreate && session.me()?.branchId) {
            @if (adding === p.id) {
              <form class="mt-3 grid items-end gap-2 md:grid-cols-6" (ngSubmit)="addUnit(p.id)">
                <label><span class="label">Unit code *</span><input class="input" name="unitCode" [(ngModel)]="unit.code" required maxlength="30" /></label>
                <label><span class="label">Kind</span><select class="input" name="unitType" [(ngModel)]="unit.unitType"><option [ngValue]="''">Not said</option>@for (t of unitTypes(); track t.id) { <option [value]="t.id">{{ t.name }}</option> }</select></label>
                <label><span class="label">Description</span><input class="input" name="description" [(ngModel)]="unit.description" maxlength="150" /></label>
                <label><span class="label">Currency</span><select class="input" name="currencyCode" [(ngModel)]="unit.currencyCode">@for (c of currencies(); track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select></label>
                <label><span class="label">Asking rent *</span><input type="number" min="0" step="any" class="input" name="askingRent" [(ngModel)]="unit.askingRent" required /></label>
                <button class="btn">Add unit</button>
              </form>
            } @else { <button class="btn-light mt-3" (click)="adding = p.id">Add a unit</button> }
          }
        </section>
      }
      @if (canCreate && session.me()?.branchId) {
        <form class="section" (ngSubmit)="addProperty()">
          <h2>New property</h2>
          <div class="grid items-end gap-3 md:grid-cols-4">
            <label><span class="label">Code *</span><input class="input" name="code" [(ngModel)]="property.code" required maxlength="20" /></label>
            <label><span class="label">Name *</span><input class="input" name="name" [(ngModel)]="property.name" required maxlength="120" /></label>
            <label><span class="label">Address</span><input class="input" name="address" [(ngModel)]="property.address" maxlength="250" /></label>
            <button class="btn">Add property</button>
          </div>
        </form>
      } @else if (!session.me()?.branchId) { <div class="error">Select a branch at the top to add properties.</div> }
    </div>
  `,
})
export class Properties implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);

  readonly canCreate = this.session.can('REN.PROPERTY.CREATE');
  readonly canEdit = this.session.can('REN.PROPERTY.EDIT');
  readonly owners = signal<{ id: number; name: string }[]>([]);
  readonly canLet = this.session.can('REN.LEASE.CREATE');
  readonly properties = signal<Property[]>([]);
  readonly units = signal<Unit[]>([]);
  readonly currencies = signal<{ id: string; name: string }[]>([]);
  readonly unitTypes = signal<{ id: string; name: string }[]>([]);
  adding = 0;
  property = { code: '', name: '', address: '' };
  unit = { code: '', description: '', currencyCode: 'USD', askingRent: null as number | null, unitType: '' };

  async ngOnInit(): Promise<void> {
    await this.load();
    try {
      this.owners.set((await firstValueFrom(this.http.get<{ items: { id: number; name: string }[] }>('/api/rentals/owners'))).items);
    } catch { /* owners are optional */ }
    try {
      const o = await firstValueFrom(this.http.get<{ currencies: { id: string; name: string }[]; baseCurrency: string; unitTypes: { id: string; name: string }[] }>('/api/rentals/options'));
      this.currencies.set(o.currencies);
      this.unitTypes.set(o.unitTypes);
      this.unit.currencyCode = o.baseCurrency;
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  unitsOf(id: number): Unit[] {
    return this.units().filter(u => u.propertyId === id);
  }

  setOwner(p: Property, ownerId: number | null): Promise<void> {
    return this.run(() => firstValueFrom(this.http.put(`/api/rentals/properties/${p.id}/owner`, { ownerId })));
  }

  letCount(): number {
    return this.units().filter(u => u.occupant).length;
  }

  addProperty(): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post('/api/rentals/properties', this.property));
      this.property = { code: '', name: '', address: '' };
    });
  }

  addUnit(propertyId: number): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/rentals/properties/${propertyId}/units`, this.unit));
      this.unit = { ...this.unit, code: '', description: '', askingRent: null };
    });
  }

  private async load(): Promise<void> {
    try {
      const data = await firstValueFrom(this.http.get<{ properties: Property[]; units: Unit[] }>('/api/rentals/properties'));
      this.properties.set(data.properties);
      this.units.set(data.units);
    } catch (e) {
      this.toast.error(message(e));
    }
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
