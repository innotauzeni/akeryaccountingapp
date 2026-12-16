import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';

interface Choice { id: number | string; name: string }
interface Entry { id: number; student: string; admissionNumber: string; className: string | null; guardian: string | null; guardianPhone: string | null; emergencyContact: string | null; emergencyPhone: string | null; medicalNotes: string | null; consent: boolean; consentBy: string | null; amount: number; status: string; invoice: string | null; owing: number | null }
interface Data {
  trip: { id: number; name: string; destination: string | null; tripDate: string; returnDate: string | null; costPerStudent: number; currencyCode: string; capacity: number | null; consentDeadline: string | null; teacherInCharge: string | null; status: string; booked: number; consented: number };
  entries: Entry[]; totals: { billed: number; unbilled: number; collected: number; owing: number; ledgerIncome: number; ledgerCost: number; surplus: number };
}
interface Pupil { id: number; admissionNumber: string; fullName: string }

/** Who is going on a trip, with the parent's consent, the emergency contact and any medical notes for the teacher, and the fees billed to the parents. */
@Component({
  imports: [FormsModule, FormHead, Icon, DecimalPipe],
  template: `
    <div class="mx-auto max-w-7xl space-y-4">
      <app-form-head icon="truck" title="Trip bookings" subtitle="Book students on a trip, record the parent's consent, and bill the fee. Each trip has its own account of income and costs" />
      <section class="section">
        <div class="flex flex-wrap items-end gap-3 print:hidden">
          <label><span class="label">Trip</span><select class="input" name="trip" [(ngModel)]="tripId" (ngModelChange)="load()"><option [ngValue]="null">Choose a trip</option>@for (t of trips(); track t.id) { <option [ngValue]="t.id">{{ t.name }}</option> }</select></label>
          @if (d() && canCreate && d()!.trip.status === 'OPEN') { <button class="btn" (click)="openBook()"><app-icon name="plus" /> Book students</button> }
          @if (d() && canBill) { <label class="flex items-center gap-2"><input type="checkbox" name="post" [(ngModel)]="post" /> Post the invoices</label><button class="btn" (click)="bill()">Bill the students with consent</button> }
          @if (d()) { <button class="btn-light ml-auto" (click)="print()"><app-icon name="print" /> Print the list for the teacher</button> }
        </div>
        @if (d(); as v) {
          <p class="mt-3 text-sm text-slate-600 dark:text-slate-300">{{ v.trip.destination }} · {{ v.trip.tripDate }}@if (v.trip.returnDate) { to {{ v.trip.returnDate }} } · {{ v.trip.currencyCode }} {{ v.trip.costPerStudent | number: '1.2-2' }} each@if (v.trip.teacherInCharge) { · teacher in charge {{ v.trip.teacherInCharge }} }@if (v.trip.consentDeadline) { · consent by {{ v.trip.consentDeadline }} }</p>
          <div class="my-3 grid grid-cols-2 gap-3 md:grid-cols-6">
            <div class="card"><div class="text-xl font-bold">{{ v.trip.booked }}@if (v.trip.capacity) { <span class="text-base font-normal text-slate-500"> of {{ v.trip.capacity }}</span> }</div><div class="text-slate-500">Booked</div></div>
            <div class="card"><div class="text-xl font-bold" [class.text-amber-600]="v.trip.consented < v.trip.booked">{{ v.trip.consented }}</div><div class="text-slate-500">With consent</div></div>
            <div class="card"><div class="text-xl font-bold">{{ v.totals.billed | number: '1.2-2' }}</div><div class="text-slate-500">Billed</div></div>
            <div class="card"><div class="text-xl font-bold text-emerald-600">{{ v.totals.collected | number: '1.2-2' }}</div><div class="text-slate-500">Collected</div></div>
            <div class="card"><div class="text-xl font-bold">{{ v.totals.ledgerCost | number: '1.2-2' }}</div><div class="text-slate-500">Costs paid for the trip</div></div>
            <div class="card"><div class="text-xl font-bold" [class.text-red-600]="v.totals.surplus < 0" [class.text-emerald-600]="v.totals.surplus > 0">{{ v.totals.surplus | number: '1.2-2' }}</div><div class="text-slate-500">Surplus or loss so far</div></div>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-left">
              <thead class="grid-head"><tr><th class="p-2">Student</th><th class="p-2">Class</th><th class="p-2">Parent</th><th class="p-2">Consent</th><th class="p-2">Emergency contact</th><th class="p-2">Medical notes</th><th class="p-2 text-right">Fee</th><th class="p-2">Invoice</th><th class="p-2 print:hidden"></th></tr></thead>
              <tbody>
                @for (e of v.entries; track e.id) {
                  <tr class="border-b border-slate-100 dark:border-slate-800" [class.opacity-50]="e.status === 'CANCELLED'">
                    <td class="p-2 font-medium">{{ e.student }}@if (e.status === 'CANCELLED') { <span class="badge ml-1">cancelled</span> }</td><td class="p-2">{{ e.className }}</td><td class="p-2">{{ e.guardian }}<div class="text-xs text-slate-500">{{ e.guardianPhone }}</div></td>
                    <td class="p-2">@if (e.consent) { <span class="badge badge-green">{{ e.consentBy }}</span> } @else { <span class="badge badge-amber">not yet</span> @if (canEdit && e.status === 'BOOKED') { <button class="btn-light ml-1 print:hidden" (click)="giveConsent(e)">Consent given</button> } }</td>
                    <td class="p-2">{{ e.emergencyContact }}<div class="text-xs text-slate-500">{{ e.emergencyPhone }}</div></td><td class="p-2 text-xs">{{ e.medicalNotes }}</td>
                    <td class="p-2 text-right">{{ e.amount | number: '1.2-2' }}</td><td class="p-2 text-xs">{{ e.invoice ?? 'not billed' }}@if (e.owing) { <span class="block text-red-600">owing {{ e.owing | number: '1.2-2' }}</span> }</td>
                    <td class="p-2 text-right print:hidden">@if (canEdit && e.status === 'BOOKED' && !e.invoice) { <button class="btn-light" (click)="cancel(e)">Cancel</button> }</td>
                  </tr>
                } @empty { <tr><td colspan="9" class="p-3 text-slate-500">Nobody has been booked yet.</td></tr> }
              </tbody>
            </table>
          </div>
        }
      </section>
    </div>

    @if (booking()) {
      <div class="modal-backdrop">
        <form class="modal max-w-2xl" (ngSubmit)="book()" role="dialog" aria-modal="true">
          <div class="modal-head"><span class="modal-icon"><app-icon name="truck" /></span><div class="mr-auto"><h2 class="text-lg font-bold">Book students</h2></div>
            <button type="button" class="modal-close" (click)="booking.set(false)" aria-label="Close"><app-icon name="x" /></button></div>
          <div class="overflow-y-auto p-6">
            <label><span class="label">Class</span><select class="input" name="classId" [(ngModel)]="classId" (ngModelChange)="loadPupils()"><option [ngValue]="null">Choose a class</option>@for (c of classes(); track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
            <div class="my-2 max-h-60 overflow-y-auto">
              @if (pupils().length) { <label class="flex items-center gap-2 border-b border-slate-200 py-1 font-medium"><input type="checkbox" name="all" [checked]="chosen.size === pupils().length" (change)="all($any($event.target).checked)" /> Everyone in the class</label> }
              @for (p of pupils(); track p.id) { <label class="flex items-center gap-2 py-0.5"><input type="checkbox" [name]="'p' + p.id" [attr.name]="'p' + p.id" [checked]="chosen.has(p.id)" (change)="toggle(p.id)" /> {{ p.admissionNumber }} {{ p.fullName }}</label> }
            </div>
            <label class="flex items-center gap-2"><input type="checkbox" name="consent" [(ngModel)]="consent" /> The parents have consented</label>
            @if (consent) { <label><span class="label">Who gave the consent (parent or guardian) *</span><input class="input" name="consentBy" [(ngModel)]="consentBy" maxlength="120" required /></label> }
          </div>
          <div class="modal-foot"><button type="button" class="btn-light" (click)="booking.set(false)">Cancel</button><button class="btn" [disabled]="!chosen.size">Book {{ chosen.size }} students</button></div>
        </form>
      </div>
    }
  `,
})
export class TripBookings implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);
  readonly canCreate = this.session.can('SCH.TRIPENTRY.CREATE');
  readonly canEdit = this.session.can('SCH.TRIPENTRY.EDIT');
  readonly canBill = this.session.can('SCH.BILLING.CREATE');
  readonly trips = signal<Choice[]>([]);
  readonly classes = signal<Choice[]>([]);
  readonly pupils = signal<Pupil[]>([]);
  readonly d = signal<Data | null>(null);
  readonly booking = signal(false);
  tripId: number | string | null = null;
  classId: number | string | null = null;
  chosen = new Set<number>();
  consent = false;
  consentBy = '';
  post = true;

  async ngOnInit(): Promise<void> {
    try {
      const o = await firstValueFrom(this.http.get<{ trips: Choice[]; classes: Choice[] }>('/api/school/options'));
      this.trips.set(o.trips);
      this.classes.set(o.classes);
      if (o.trips.length) {
        this.tripId = o.trips[0].id;
        await this.load();
      }
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async load(): Promise<void> {
    this.d.set(null);
    if (!this.tripId) return;
    try {
      this.d.set(await firstValueFrom(this.http.get<Data>(`/api/school/trips/${this.tripId}/entries`)));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  openBook(): void {
    this.chosen = new Set();
    this.pupils.set([]);
    this.classId = null;
    this.consent = false;
    this.consentBy = '';
    this.booking.set(true);
  }

  async loadPupils(): Promise<void> {
    this.chosen = new Set();
    this.pupils.set([]);
    if (!this.classId) return;
    try {
      this.pupils.set((await firstValueFrom(this.http.get<{ items: Pupil[] }>('/api/school/students', { params: { f_classId: String(this.classId), f_status: 'ACTIVE', size: '200' } }))).items);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  toggle(id: number): void {
    if (this.chosen.has(id)) this.chosen.delete(id); else this.chosen.add(id);
  }

  all(on: boolean): void {
    this.chosen = on ? new Set(this.pupils().map(p => p.id)) : new Set();
  }

  private async act(work: () => Promise<unknown>, ok: string): Promise<void> {
    try {
      await work();
      this.toast.success(ok);
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  book(): Promise<void> {
    return this.act(async () => {
      await firstValueFrom(this.http.post(`/api/school/trips/${this.tripId}/entries`, { studentIds: [...this.chosen], consent: this.consent, consentBy: this.consent ? this.consentBy : null }));
      this.booking.set(false);
    }, 'Booked');
  }

  giveConsent(e: Entry): Promise<void> | void {
    const by = prompt('Who gave the consent (the parent or guardian)?', e.guardian ?? '');
    if (!by) return;
    return this.act(() => firstValueFrom(this.http.put(`/api/school/trips/entries/${e.id}`, { consent: true, consentBy: by })), 'Consent recorded');
  }

  cancel(e: Entry): Promise<void> | void {
    if (!confirm(`Cancel ${e.student}'s booking?`)) return;
    return this.act(() => firstValueFrom(this.http.put(`/api/school/trips/entries/${e.id}`, { status: 'CANCELLED' })), 'Cancelled');
  }

  bill(): Promise<void> {
    return this.act(async () => {
      const r = await firstValueFrom(this.http.post<{ students: number; invoices: number; amount: number; currency: string }>(`/api/school/trips/${this.tripId}/bill`, { post: this.post }));
      this.toast.success(`${r.students} students billed on ${r.invoices} invoices: ${r.currency} ${r.amount}`);
    }, 'Billed');
  }

  print(): void {
    window.print();
  }
}
