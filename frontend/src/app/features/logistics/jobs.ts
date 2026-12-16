import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { Sheet, SheetData } from '../inventory/sheet';

export interface Job {
  id: number; number: string; trackingToken: string; partyId: number | null; customer: string | null; customerReference: string | null; origin: string; destination: string; cargo: string;
  cargoType: string | null; cargoTypeName: string | null; serviceLevel: string | null; serviceLevelName: string | null; packageType: string | null; weightKg: number | null; volumeM3: number | null;
  packages: number | null; declaredValue: number | null; consigneeName: string | null; consigneePhone: string | null; crossBorder: boolean; borderPost: string | null; borderPostName: string | null;
  customsReference: string | null; pickupDate: string | null; deliveryDue: string | null; vehicleId: number | null; vehicle: string | null; driverId: number | null; driver: string | null;
  tripId: number | null; tripNumber: string | null; status: string; price: number | null; extras: number; currencyCode: string; distanceKm: number | null; dispatchedAt: string | null;
  deliveredAt: string | null; receivedBy: string | null; receiverIdNumber: string | null; deliveryNote: string | null; failureReason: string | null; carrierPartyId: number | null; carrier: string | null;
  carrierVehicle: string | null; carrierDriver: string | null; carrierCost: number | null; rateId: number | null; taxCodeId: number | null; carrierBill: string | null; invoice: string | null; notes: string | null; late: boolean;
}
interface Stop { id: number; seq: number; kind: string; place: string; contact: string | null; phone: string | null; plannedOn: string | null; status: string; doneAt: string | null; receivedBy: string | null; note: string | null }
interface Detail {
  job: Job; events: { at: string; status: string; location: string | null; note: string | null; publicNote: boolean; createdBy: string | null }[]; company: string;
  charges: { id: number; chargeType: string; chargeName: string; description: string | null; amount: number }[]; stops: Stop[]; claims: { id: number; kind: string; amount: number | null; status: string }[];
}
interface Choice { id: number | string; name: string }
export interface Options {
  cargoTypes: Choice[]; serviceLevels: Choice[]; packageTypes: Choice[]; chargeTypes: Choice[]; failureReasons: Choice[]; borderPosts: Choice[]; customers: Choice[]; suppliers: Choice[];
  vehicles: Choice[]; drivers: Choice[]; rates: Choice[]; taxes: Choice[]; currencies: Choice[]; baseCurrency: string;
}
type Action = '' | 'dispatch' | 'subcontract' | 'update' | 'deliver' | 'fail' | 'reschedule' | 'cancel' | 'charge' | 'stop';

/** Transport jobs: book them (priced from a rate card or by hand), add stops and extra charges, send them out or hand them to a carrier, follow them, close with proof of delivery and invoice. */
@Component({
  imports: [FormsModule, FormHead, Icon, DecimalPipe, Sheet],
  template: `
    <div class="mx-auto max-w-7xl space-y-4">
      <app-form-head icon="truck" title="Transport jobs" subtitle="Book, dispatch, follow and deliver, then invoice the freight and its extra charges" />
      <section class="section">
        <div class="mb-3 flex flex-wrap items-center gap-3">
          <input class="input mr-auto max-w-sm" placeholder="Search job, customer, place, vehicle, trip…" name="q" [(ngModel)]="q" (ngModelChange)="load()" aria-label="Search" />
          <select class="input !w-auto" name="status" [(ngModel)]="status" (ngModelChange)="load()" aria-label="Status">
            <option value="">All statuses</option>@for (s of statuses; track s) { <option [value]="s">{{ label(s) }}</option> }
          </select>
          @if (canCreate) { <button class="btn" (click)="start()"><app-icon name="plus" /> New job</button> }
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-3">Job</th><th class="p-3">Customer</th><th class="p-3">Route</th><th class="p-3">Cargo</th><th class="p-3">Carried by</th><th class="p-3">Due</th><th class="p-3">Status</th><th class="p-3 text-right">Price</th><th class="p-3"></th></tr></thead>
            <tbody>
              @for (j of rows(); track j.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-3 font-medium">{{ j.number }}@if (j.crossBorder) { <span class="badge ml-1">border</span> }</td><td class="p-3">{{ j.customer }}</td><td class="p-3">{{ j.origin }} to {{ j.destination }}</td>
                  <td class="p-3">{{ j.cargo }}<div class="text-xs text-slate-500">{{ j.cargoTypeName }} {{ j.serviceLevelName }}</div></td>
                  <td class="p-3">{{ j.carrier ? 'Hired: ' + j.carrier : j.vehicle }}<div class="text-xs text-slate-500">{{ j.driver ?? j.carrierDriver }} {{ j.tripNumber }}</div></td>
                  <td class="p-3" [class.text-red-600]="j.late">{{ j.deliveryDue }}@if (j.late) { <span class="block text-xs">late</span> }</td>
                  <td class="p-3"><span class="badge" [class.badge-green]="j.status === 'DELIVERED'" [class.badge-amber]="j.status === 'BOOKED' || j.status === 'DISPATCHED'" [class.badge-red]="j.status === 'FAILED' || j.status === 'CANCELLED'">{{ label(j.status) }}</span></td>
                  <td class="p-3 text-right">{{ j.price === null ? '' : j.currencyCode + ' ' + (j.price + j.extras | number: '1.2-2') }}</td>
                  <td class="p-3 text-right"><button class="action" (click)="open(j.id)" aria-label="View"><app-icon name="eye" /></button></td>
                </tr>
              } @empty { <tr><td colspan="9" class="p-3 text-slate-500">No jobs yet.</td></tr> }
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
            <div class="mr-auto"><h2 class="text-lg font-bold">{{ v.job.number }} · {{ label(v.job.status) }}</h2><p class="text-sm text-white/80">{{ v.job.customer }}: {{ v.job.origin }} to {{ v.job.destination }}</p></div>
            <button class="modal-close" (click)="close()" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="overflow-auto p-6">
            <dl class="grid gap-3 text-sm sm:grid-cols-3">
              <div><dt class="text-slate-500">Cargo</dt><dd class="font-medium">{{ v.job.cargo }}@if (v.job.cargoTypeName) { <span class="text-slate-500"> ({{ v.job.cargoTypeName }})</span> }</dd></div>
              <div><dt class="text-slate-500">Load</dt><dd class="font-medium">@if (v.job.packages) { {{ v.job.packages }} packages }@if (v.job.weightKg) { , {{ v.job.weightKg }} kg }@if (v.job.volumeM3) { , {{ v.job.volumeM3 }} m3 }</dd></div>
              <div><dt class="text-slate-500">Service</dt><dd class="font-medium">{{ v.job.serviceLevelName ?? 'standard' }}</dd></div>
              <div><dt class="text-slate-500">Carried by</dt><dd class="font-medium">{{ v.job.carrier ? 'Hired: ' + v.job.carrier + ' ' + (v.job.carrierVehicle ?? '') : (v.job.vehicle ?? 'not assigned') }} · {{ v.job.driver ?? v.job.carrierDriver ?? '' }}</dd></div>
              <div><dt class="text-slate-500">Trip</dt><dd class="font-medium">{{ v.job.tripNumber ?? 'none' }}</dd></div>
              <div><dt class="text-slate-500">Due</dt><dd class="font-medium" [class.text-red-600]="v.job.late">{{ v.job.deliveryDue ?? 'no date' }}</dd></div>
              <div><dt class="text-slate-500">Consignee</dt><dd class="font-medium">{{ v.job.consigneeName ?? '' }} {{ v.job.consigneePhone ?? '' }}</dd></div>
              @if (v.job.crossBorder) { <div><dt class="text-slate-500">Border</dt><dd class="font-medium">{{ v.job.borderPostName }} {{ v.job.customsReference }}</dd></div> }
              <div><dt class="text-slate-500">Freight</dt><dd class="font-medium">{{ v.job.price === null ? 'not set' : v.job.currencyCode + ' ' + (v.job.price | number: '1.2-2') }}</dd></div>
              <div><dt class="text-slate-500">Extra charges</dt><dd class="font-medium">{{ v.job.extras | number: '1.2-2' }}</dd></div>
              <div><dt class="text-slate-500">Invoice</dt><dd class="font-medium">{{ v.job.invoice ?? 'not invoiced' }}</dd></div>
              @if (v.job.carrierBill) { <div><dt class="text-slate-500">Carrier's bill</dt><dd class="font-medium">{{ v.job.carrierBill }}</dd></div> }
              @if (v.job.carrierCost) { <div><dt class="text-slate-500">Paid to carrier</dt><dd class="font-medium">{{ v.job.currencyCode }} {{ v.job.carrierCost | number: '1.2-2' }}, margin {{ (v.job.price ?? 0) + v.job.extras - v.job.carrierCost | number: '1.2-2' }}</dd></div> }
              @if (v.job.receivedBy) { <div><dt class="text-slate-500">Received by</dt><dd class="font-medium">{{ v.job.receivedBy }} {{ v.job.receiverIdNumber }}</dd></div> }
            </dl>
            <p class="mt-3 text-sm"><span class="text-slate-500">Customer tracking link:</span> <button class="text-brand-600 underline" (click)="copy(v.job)">Copy link</button> <span class="text-xs text-slate-400">{{ link(v.job) }}</span></p>

            @if (canEdit) {
              <div class="mt-4 flex flex-wrap gap-2">
                @if (v.job.status === 'BOOKED' && !v.job.tripNumber) { <button class="btn" (click)="begin('dispatch', v.job)">Dispatch</button><button class="btn-light" (click)="begin('subcontract', v.job)">Give to another carrier</button> }
                @if (v.job.status === 'DISPATCHED') {
                  <button class="btn" (click)="begin('deliver', v.job)">Mark delivered</button>
                  <button class="btn-light" (click)="begin('update', v.job)">Add an update</button>
                  <button class="btn-light" (click)="begin('fail', v.job)">Not delivered</button>
                }
                @if (v.job.status === 'FAILED') { <button class="btn" (click)="begin('reschedule', v.job)">Reschedule</button> }
                @if (v.job.status === 'DELIVERED' && !v.job.invoice && canInvoice) { <button class="btn" (click)="invoice(v.job)">Raise invoice</button> }
                @if (!v.job.invoice && v.job.status !== 'CANCELLED') { <button class="btn-light" (click)="begin('charge', v.job)">Add a charge</button> }
                @if (v.job.status !== 'DELIVERED' && v.job.status !== 'CANCELLED') { <button class="btn-light" (click)="begin('stop', v.job)">Add a stop</button><button class="btn-light" (click)="begin('cancel', v.job)">Cancel job</button> }
                @if (canCreate && v.job.status !== 'CANCELLED') { <button class="btn-light" (click)="edit(v.job)">Edit</button> }
                @if (v.job.carrier && v.job.carrierCost && !v.job.carrierBill) { <button class="btn-light" (click)="carrierBill(v.job)">Raise the carrier's bill</button> }
                @if (canPrint) { <button class="btn-light ml-auto" (click)="waybill(v)">Print waybill</button> }
              </div>
            }

            @if (action()) {
              <form class="mt-4 grid items-end gap-3 rounded-xl bg-slate-100 p-3 sm:grid-cols-3 dark:bg-slate-800" (ngSubmit)="submit(v.job)">
                @switch (action()) {
                  @case ('dispatch') {
                    <label><span class="label">Vehicle *</span><select class="input" name="vehicleId" [(ngModel)]="step.vehicleId" required>@for (c of options()?.vehicles; track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
                    <label><span class="label">Driver *</span><select class="input" name="driverId" [(ngModel)]="step.driverId" required>@for (c of options()?.drivers; track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
                    <label><span class="label">Note</span><input class="input" name="note" [(ngModel)]="step.note" maxlength="300" /></label>
                  }
                  @case ('subcontract') {
                    <label><span class="label">Carrier (a supplier) *</span><select class="input" name="supplierId" [(ngModel)]="step.supplierId" required>@for (c of options()?.suppliers; track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
                    <label><span class="label">Their vehicle</span><input class="input" name="carrierVehicle" [(ngModel)]="step.carrierVehicle" maxlength="40" /></label>
                    <label><span class="label">Their driver</span><input class="input" name="carrierDriver" [(ngModel)]="step.carrierDriver" maxlength="100" /></label>
                    <label><span class="label">What they charge us *</span><input type="number" min="0" step="any" class="input" name="carrierCost" [(ngModel)]="step.amount" required /></label>
                    <label class="sm:col-span-2"><span class="label">Note</span><input class="input" name="note" [(ngModel)]="step.note" maxlength="300" /></label>
                  }
                  @case ('update') {
                    <label><span class="label">Where is it?</span><input class="input" name="location" [(ngModel)]="step.location" maxlength="150" /></label>
                    <label><span class="label">Update *</span><input class="input" name="note" [(ngModel)]="step.note" required maxlength="300" /></label>
                    <label class="flex items-center gap-2"><input type="checkbox" name="publicNote" [(ngModel)]="step.publicNote" /> Show it to the customer</label>
                  }
                  @case ('deliver') {
                    <label><span class="label">Received by *</span><input class="input" name="receivedBy" [(ngModel)]="step.receivedBy" required maxlength="120" /></label>
                    <label><span class="label">Receiver ID number</span><input class="input" name="receiverIdNumber" [(ngModel)]="step.receiverIdNumber" maxlength="40" /></label>
                    <label><span class="label">Kilometres driven</span><input type="number" min="0" step="any" class="input" name="distanceKm" [(ngModel)]="step.distanceKm" /></label>
                    <label><span class="label">Odometer now</span><input type="number" min="0" step="any" class="input" name="endOdometer" [(ngModel)]="step.endOdometer" /></label>
                    <label class="sm:col-span-2"><span class="label">Note (condition, signature…)</span><input class="input" name="note" [(ngModel)]="step.note" maxlength="500" /></label>
                  }
                  @case ('fail') {
                    <label><span class="label">Reason</span><select class="input" name="reason" [(ngModel)]="step.reason"><option value="">Not said</option>@for (c of options()?.failureReasons; track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select></label>
                    <label class="sm:col-span-2"><span class="label">What happened? *</span><input class="input" name="note" [(ngModel)]="step.note" required maxlength="300" /></label>
                  }
                  @case ('cancel') { <label class="sm:col-span-3"><span class="label">Why is it cancelled? *</span><input class="input" name="note" [(ngModel)]="step.note" required maxlength="300" /></label> }
                  @case ('reschedule') {
                    <label><span class="label">New delivery date *</span><input type="date" class="input" name="deliveryDue" [(ngModel)]="step.deliveryDue" required /></label>
                    <label class="sm:col-span-2"><span class="label">Note</span><input class="input" name="note" [(ngModel)]="step.note" maxlength="300" /></label>
                  }
                  @case ('charge') {
                    <label><span class="label">Kind of charge *</span><select class="input" name="chargeType" [(ngModel)]="step.chargeType" required>@for (c of options()?.chargeTypes; track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select></label>
                    <label><span class="label">Amount ({{ v.job.currencyCode }}) *</span><input type="number" min="0" step="any" class="input" name="amount" [(ngModel)]="step.amount" required /></label>
                    <label><span class="label">Details</span><input class="input" name="description" [(ngModel)]="step.note" maxlength="200" /></label>
                  }
                  @case ('stop') {
                    <label><span class="label">Kind *</span><select class="input" name="stopKind" [(ngModel)]="step.stopKind"><option value="PICKUP">Pick up</option><option value="DELIVERY">Deliver</option></select></label>
                    <label class="sm:col-span-2"><span class="label">Place *</span><input class="input" name="place" [(ngModel)]="step.place" required maxlength="200" /></label>
                    <label><span class="label">Contact</span><input class="input" name="contact" [(ngModel)]="step.contact" maxlength="120" /></label>
                    <label><span class="label">Phone</span><input class="input" name="phone" [(ngModel)]="step.phone" maxlength="40" /></label>
                    <label><span class="label">Planned for</span><input type="date" class="input" name="plannedOn" [(ngModel)]="step.deliveryDue" /></label>
                  }
                }
                <div class="flex gap-2 sm:col-span-3"><button class="btn">Save</button><button type="button" class="btn-light" (click)="action.set('')">Cancel</button></div>
              </form>
            }

            @if (v.stops.length) {
              <h3 class="mt-5 mb-2 font-bold">Stops</h3>
              <table class="w-full text-left">
                <thead class="grid-head"><tr><th class="p-2">#</th><th class="p-2">Kind</th><th class="p-2">Place</th><th class="p-2">Contact</th><th class="p-2">Planned</th><th class="p-2">Status</th><th class="p-2"></th></tr></thead>
                <tbody>
                  @for (s of v.stops; track s.id) {
                    <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ s.seq }}</td><td class="p-2">{{ s.kind === 'PICKUP' ? 'Pick up' : 'Deliver' }}</td><td class="p-2">{{ s.place }}</td><td class="p-2">{{ s.contact }} {{ s.phone }}</td><td class="p-2">{{ s.plannedOn }}</td>
                      <td class="p-2"><span class="badge" [class.badge-green]="s.status === 'DONE'" [class.badge-amber]="s.status === 'PENDING'">{{ s.status.toLowerCase() }}</span></td>
                      <td class="p-2 text-right">@if (canEdit && s.status === 'PENDING' && v.job.status === 'DISPATCHED') { <button class="btn-light" (click)="stopDone(v.job, s)">Done</button> <button class="btn-light" (click)="stopSkip(v.job, s)">Skip</button> }</td></tr>
                  }
                </tbody>
              </table>
            }

            @if (v.charges.length) {
              <h3 class="mt-5 mb-2 font-bold">Extra charges</h3>
              @for (c of v.charges; track c.id) {
                <div class="flex gap-3 border-b border-slate-100 py-1.5 text-sm dark:border-slate-800"><span class="w-48 font-medium">{{ c.chargeName }}</span><span class="mr-auto text-slate-500">{{ c.description }}</span><b>{{ v.job.currencyCode }} {{ c.amount | number: '1.2-2' }}</b>
                  @if (canEdit && !v.job.invoice) { <button class="text-red-600" (click)="removeCharge(v.job, c.id)" aria-label="Remove">×</button> }</div>
              }
            }

            <h3 class="mt-5 mb-2 font-bold">Timeline</h3>
            <ol class="space-y-2 border-l-2 border-slate-200 pl-4 dark:border-slate-700">
              @for (e of v.events; track $index) {
                <li><span class="text-xs text-slate-500">{{ e.at.slice(0, 16) }} UTC · {{ e.createdBy }}</span> <span class="badge">{{ label(e.status) }}</span>
                  <div>{{ e.note }}@if (e.location) { <span class="text-slate-500"> · {{ e.location }}</span> }@if (!e.publicNote) { <span class="text-xs text-slate-400"> (internal)</span> }</div></li>
              }
            </ol>
          </div>
        </div>
      </div>
    }

    @if (editing() && options(); as o) {
      <div class="modal-backdrop">
        <form class="modal max-w-4xl" (ngSubmit)="save()" role="dialog" aria-modal="true">
          <div class="modal-head">
            <span class="modal-icon"><app-icon name="truck" /></span>
            <div class="mr-auto"><h2 class="text-lg font-bold">{{ editId ? 'Edit job' : 'New job' }}</h2></div>
            <button type="button" class="modal-close" (click)="editing.set(false)" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="grid gap-4 overflow-y-auto p-6 sm:grid-cols-4">
            <label class="sm:col-span-2"><span class="label">Customer *</span><select class="input" name="partyId" [(ngModel)]="form.partyId" required>@for (c of o.customers; track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
            <label><span class="label">Customer reference</span><input class="input" name="customerReference" [(ngModel)]="form.customerReference" maxlength="80" /></label>
            <label><span class="label">Service level</span><select class="input" name="serviceLevel" [(ngModel)]="form.serviceLevel"><option value="">Standard</option>@for (c of o.serviceLevels; track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select></label>
            <label class="sm:col-span-2"><span class="label">What is being moved *</span><input class="input" name="cargo" [(ngModel)]="form.cargo" required maxlength="250" /></label>
            <label><span class="label">Cargo type</span><select class="input" name="cargoType" [(ngModel)]="form.cargoType"><option value="">Not said</option>@for (c of o.cargoTypes; track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select></label>
            <label><span class="label">Packed as</span><select class="input" name="packageType" [(ngModel)]="form.packageType"><option value="">Not said</option>@for (c of o.packageTypes; track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select></label>
            <label><span class="label">Collect from *</span><input class="input" name="origin" [(ngModel)]="form.origin" required maxlength="200" /></label>
            <label><span class="label">Deliver to *</span><input class="input" name="destination" [(ngModel)]="form.destination" required maxlength="200" /></label>
            <label><span class="label">Consignee (who receives)</span><input class="input" name="consigneeName" [(ngModel)]="form.consigneeName" maxlength="120" /></label>
            <label><span class="label">Consignee phone</span><input class="input" name="consigneePhone" [(ngModel)]="form.consigneePhone" maxlength="40" /></label>
            <label><span class="label">Weight (kg)</span><input type="number" min="0" step="any" class="input" name="weightKg" [(ngModel)]="form.weightKg" /></label>
            <label><span class="label">Volume (m3)</span><input type="number" min="0" step="any" class="input" name="volumeM3" [(ngModel)]="form.volumeM3" /></label>
            <label><span class="label">Packages</span><input type="number" min="1" class="input" name="packages" [(ngModel)]="form.packages" /></label>
            <label><span class="label">Declared value</span><input type="number" min="0" step="any" class="input" name="declaredValue" [(ngModel)]="form.declaredValue" /></label>
            <label><span class="label">Pick up on</span><input type="date" class="input" name="pickupDate" [(ngModel)]="form.pickupDate" /></label>
            <label><span class="label">Deliver by</span><input type="date" class="input" name="deliveryDue" [(ngModel)]="form.deliveryDue" /></label>
            <label class="flex items-center gap-2 sm:col-span-2"><input type="checkbox" name="crossBorder" [(ngModel)]="form.crossBorder" /> Crosses a border</label>
            @if (form.crossBorder) {
              <label><span class="label">Border post *</span><select class="input" name="borderPost" [(ngModel)]="form.borderPost" required>@for (c of o.borderPosts; track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select></label>
              <label><span class="label">Customs reference</span><input class="input" name="customsReference" [(ngModel)]="form.customsReference" maxlength="80" /></label>
            }
            <label><span class="label">VAT on the freight</span><select class="input" name="taxCodeId" [(ngModel)]="form.taxCodeId"><option [ngValue]="null">None (or from the rate card)</option>@for (c of o.taxes; track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
            <label><span class="label">Rate card</span><select class="input" name="rateId" [(ngModel)]="form.rateId"><option [ngValue]="null">None</option>@for (c of o.rates; track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
            <div class="flex items-end"><button type="button" class="btn-light" [disabled]="!form.rateId" (click)="quote()">Price it from the rate card</button></div>
            <label><span class="label">Freight price</span><input type="number" min="0" step="any" class="input" name="price" [(ngModel)]="form.price" /></label>
            <label><span class="label">Currency</span><select class="input" name="currencyCode" [(ngModel)]="form.currencyCode">@for (c of o.currencies; track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select></label>
            <label><span class="label">Vehicle</span><select class="input" name="vehicleId" [(ngModel)]="form.vehicleId"><option [ngValue]="null">Decide later</option>@for (c of o.vehicles; track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
            <label><span class="label">Driver</span><select class="input" name="driverId" [(ngModel)]="form.driverId"><option [ngValue]="null">Decide later</option>@for (c of o.drivers; track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
            <label class="sm:col-span-2"><span class="label">Notes</span><input class="input" name="notes" [(ngModel)]="form.notes" maxlength="500" /></label>
          </div>
          <div class="modal-foot"><button type="button" class="btn-light" (click)="editing.set(false)">Cancel</button><button class="btn">{{ editId ? 'Save' : 'Book job' }}</button></div>
        </form>
      </div>
    }
    @if (sheet(); as s) { <app-sheet [data]="s" (closed)="sheet.set(null)" /> }
  `,
})
export class Jobs implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);

  readonly canCreate = this.session.can('TRN.JOB.CREATE');
  readonly canEdit = this.session.can('TRN.JOB.EDIT');
  readonly canPrint = this.session.can('TRN.JOB.PRINT');
  readonly canInvoice = this.session.can('AR.INVOICE.CREATE');
  readonly statuses = ['BOOKED', 'DISPATCHED', 'DELIVERED', 'FAILED', 'CANCELLED'];
  readonly rows = signal<Job[]>([]);
  readonly view = signal<Detail | null>(null);
  readonly editing = signal(false);
  readonly options = signal<Options | null>(null);
  readonly action = signal<Action>('');
  readonly sheet = signal<SheetData | null>(null);
  q = '';
  status = '';
  editId = 0;
  form = this.blank();
  step = this.blankStep();

  async ngOnInit(): Promise<void> {
    await this.load();
    try {
      this.options.set(await firstValueFrom(this.http.get<Options>('/api/logistics/options')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  label(s: string): string {
    return s === 'DISPATCHED' ? 'On the road' : s.charAt(0) + s.slice(1).toLowerCase();
  }

  link(j: Job): string {
    return `${location.origin}/track/${j.trackingToken}`;
  }

  async copy(j: Job): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.link(j));
      this.toast.success('Link copied: send it to the customer');
    } catch {
      this.toast.error('Copy the link from the screen');
    }
  }

  start(): void {
    this.editId = 0;
    this.form = { ...this.blank(), currencyCode: this.options()?.baseCurrency ?? 'USD' };
    this.editing.set(true);
  }

  edit(j: Job): void {
    this.editId = j.id;
    this.form = { partyId: j.partyId, customerReference: j.customerReference ?? '', origin: j.origin, destination: j.destination, cargo: j.cargo, cargoType: j.cargoType ?? '', serviceLevel: j.serviceLevel ?? '',
      packageType: j.packageType ?? '', weightKg: j.weightKg, volumeM3: j.volumeM3, packages: j.packages, declaredValue: j.declaredValue, consigneeName: j.consigneeName ?? '', consigneePhone: j.consigneePhone ?? '',
      crossBorder: j.crossBorder, borderPost: j.borderPost ?? '', customsReference: j.customsReference ?? '', pickupDate: j.pickupDate, deliveryDue: j.deliveryDue, vehicleId: j.vehicleId, driverId: j.driverId,
      rateId: j.rateId, taxCodeId: j.taxCodeId, price: j.price, currencyCode: j.currencyCode, notes: j.notes ?? '' };
    this.editing.set(true);
  }

  async quote(): Promise<void> {
    try {
      const q = await firstValueFrom(this.http.post<{ price: number; currencyCode: string; minimumApplied: boolean }>('/api/logistics/quote', { rateId: this.form.rateId, weightKg: this.form.weightKg, distanceKm: null }));
      this.form.price = q.price;
      this.form.currencyCode = q.currencyCode;
      this.toast.success(q.minimumApplied ? 'Priced at the minimum charge' : 'Priced from the rate card');
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async open(id: number): Promise<void> {
    try {
      this.view.set(await firstValueFrom(this.http.get<Detail>(`/api/logistics/jobs/${id}`)));
      this.action.set('');
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  close(): void {
    this.view.set(null);
    this.action.set('');
  }

  begin(kind: Action, j: Job): void {
    this.step = { ...this.blankStep(), vehicleId: j.vehicleId, driverId: j.driverId };
    this.action.set(kind);
  }

  async load(): Promise<void> {
    try {
      const params: Record<string, string> = {};
      if (this.q) params['q'] = this.q;
      if (this.status) params['status'] = this.status;
      this.rows.set((await firstValueFrom(this.http.get<{ items: Job[] }>('/api/logistics/jobs', { params: { ...params, size: 100 } }))).items);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  save(): Promise<void> {
    return this.run(async () => {
      const f = this.form;
      const body = { ...f, pickupDate: f.pickupDate || null, deliveryDue: f.deliveryDue || null, cargoType: f.cargoType || null, serviceLevel: f.serviceLevel || null, packageType: f.packageType || null,
        borderPost: f.crossBorder ? f.borderPost || null : null };
      if (this.editId) {
        await firstValueFrom(this.http.put(`/api/logistics/jobs/${this.editId}`, body));
        this.toast.success('Saved');
        this.editing.set(false);
        await this.open(this.editId);
      } else {
        const made = await firstValueFrom(this.http.post<{ id: number; number: string }>('/api/logistics/jobs', body));
        this.toast.success(`Booked ${made.number}`);
        this.editing.set(false);
        await this.open(made.id);
      }
    });
  }

  submit(j: Job): Promise<void> {
    const s = this.step;
    const calls: Record<string, [string, unknown]> = {
      dispatch: ['dispatch', { vehicleId: s.vehicleId, driverId: s.driverId, note: s.note || null }],
      subcontract: ['subcontract', { supplierId: s.supplierId, vehicle: s.carrierVehicle || null, driver: s.carrierDriver || null, cost: s.amount, note: s.note || null }],
      update: ['updates', { location: s.location || null, note: s.note, publicNote: s.publicNote }],
      deliver: ['deliver', { receivedBy: s.receivedBy, receiverIdNumber: s.receiverIdNumber || null, note: s.note || null, distanceKm: s.distanceKm, endOdometer: s.endOdometer }],
      fail: ['fail', { reason: s.reason || null, note: s.note }],
      cancel: ['cancel', { note: s.note }],
      reschedule: ['reschedule', { deliveryDue: s.deliveryDue, note: s.note || null }],
      charge: ['charges', { chargeType: s.chargeType, description: s.note || null, amount: s.amount }],
      stop: ['stops', { kind: s.stopKind, place: s.place, contact: s.contact || null, phone: s.phone || null, plannedOn: s.deliveryDue || null }],
    };
    const [path, body] = calls[this.action()];
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/logistics/jobs/${j.id}/${path}`, body));
      this.action.set('');
      await this.open(j.id);
    });
  }

  stopDone(j: Job, s: Stop): Promise<void> {
    const receivedBy = s.kind === 'DELIVERY' ? prompt('Who received it here? (leave empty if no one signed)', '') : null;
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/logistics/jobs/${j.id}/stops/${s.id}/done`, { receivedBy: receivedBy || null, note: null }));
      await this.open(j.id);
    });
  }

  stopSkip(j: Job, s: Stop): Promise<void> | void {
    const note = prompt('Why is this stop skipped?', '');
    if (!note) return;
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/logistics/jobs/${j.id}/stops/${s.id}/skip`, { note }));
      await this.open(j.id);
    });
  }

  removeCharge(j: Job, id: number): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.delete(`/api/logistics/jobs/${j.id}/charges/${id}`));
      await this.open(j.id);
    });
  }

  carrierBill(j: Job): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/logistics/jobs/${j.id}/carrier-bill`, {}));
      this.toast.success('A draft supplier bill was made for the carrier: post it under Supplier bills');
      await this.open(j.id);
    });
  }

  invoice(j: Job): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/logistics/jobs/${j.id}/invoice`, {}));
      this.toast.success('Draft invoice created: find it under Sales invoices, then review and post it');
      await this.open(j.id);
    });
  }

  waybill(v: Detail): void {
    const j = v.job;
    this.sheet.set({
      title: 'Waybill', number: j.number, party: ['Customer', j.customer ?? ''],
      facts: [['From', j.origin], ['To', j.destination], ['Vehicle', j.vehicle ?? j.carrierVehicle ?? ''], ['Driver', j.driver ?? j.carrierDriver ?? ''], ['Due', j.deliveryDue ?? ''], ['Reference', j.customerReference ?? ''],
        ['Consignee', `${j.consigneeName ?? ''} ${j.consigneePhone ?? ''}`], ['Border', j.crossBorder ? `${j.borderPostName ?? ''} ${j.customsReference ?? ''}` : '']],
      headings: ['Cargo', 'Packages', 'Weight (kg)'], rows: [[j.cargo, j.packages ?? '', j.weightKg ?? '']], totals: [],
      notes: j.notes, signature: 'Received in good order by', noFooter: true,
    });
  }

  private blank() {
    return { partyId: null as number | null, customerReference: '', origin: '', destination: '', cargo: '', cargoType: '', serviceLevel: '', packageType: '', weightKg: null as number | null, volumeM3: null as number | null,
      packages: null as number | null, declaredValue: null as number | null, consigneeName: '', consigneePhone: '', crossBorder: false, borderPost: '', customsReference: '', pickupDate: null as string | null,
      deliveryDue: null as string | null, vehicleId: null as number | null, driverId: null as number | null, rateId: null as number | null, taxCodeId: null as number | null, price: null as number | null, currencyCode: 'USD', notes: '' };
  }

  private blankStep() {
    return { vehicleId: null as number | null, driverId: null as number | null, supplierId: null as number | null, carrierVehicle: '', carrierDriver: '', location: '', note: '', publicNote: true, receivedBy: '',
      receiverIdNumber: '', distanceKm: null as number | null, endOdometer: null as number | null, deliveryDue: '', reason: '', chargeType: '', amount: null as number | null, stopKind: 'DELIVERY',
      place: '', contact: '', phone: '' };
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
