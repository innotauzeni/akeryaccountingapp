import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, ElementRef, inject, input, OnInit, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';
import { printAgreement } from './agreement';

const KINDS: Record<string, string> = { ID: 'ID or passport', LICENCE: 'Driving licence', PHOTO_OUT: 'Photo at hand-over', PHOTO_IN: 'Photo at return', OTHER: 'Other' };

/** One hire: the agreement and signature, documents and photos, extending, swapping and what has happened. */
@Component({
  selector: 'app-booking-detail',
  imports: [FormsModule, DecimalPipe],
  template: `
    @if (detail(); as d) {
      <div class="modal-backdrop"><div class="modal max-w-3xl" role="dialog" aria-modal="true" aria-label="Booking">
        <div class="modal-head"><div class="mr-auto"><h2 class="text-xl font-bold">{{ d.booking.number }} · {{ d.booking.regNumber }} {{ d.booking.car }}</h2>
          <p class="text-slate-500">{{ d.booking.customer }} · {{ d.booking.pickupOn }} to {{ d.booking.returnedOn ?? d.booking.returnDue }} · {{ d.booking.status.toLowerCase() }}</p></div>
          <button class="modal-close" aria-label="Close" (click)="closed.emit()">×</button></div>
        <div class="space-y-4 overflow-y-auto px-6 py-5">
          @if (d.blocked) { <div class="card !border-red-400 text-red-700">This customer is blocked: {{ d.blocked }}</div> }
          <div class="flex flex-wrap gap-2">
            <button class="btn" (click)="print()">{{ d.booking.status === 'QUOTE' ? 'Print quotation' : 'Print agreement' }}</button>
            @if (canEdit && d.booking.status === 'QUOTE') { <button class="btn-light" (click)="post('confirm', {}, 'Booked')">Confirm the booking</button> }
            @if (canEdit) {
              @if (d.blocked) { <button class="btn-light" (click)="unblock()">Unblock customer</button> } @else { <button class="btn-light !text-red-600" (click)="block()">Block customer</button> }
            }
          </div>

          @if (canEdit && (d.booking.status === 'BOOKED' || d.booking.status === 'OUT')) {
            <div class="card space-y-2"><h3 class="font-bold">Change the hire</h3>
              <div class="flex flex-wrap items-end gap-2"><label><span class="label">New return date and time</span><input type="datetime-local" class="input" name="newdue" [(ngModel)]="newDue" /></label>
                <button class="btn-light" [disabled]="!newDue" (click)="post('extend', { returnDue: newDue }, 'Return time changed')">Extend or shorten</button></div>
              @if (d.booking.status === 'OUT') {
                <div class="flex flex-wrap items-end gap-2"><label><span class="label">Swap to</span><select class="input !w-56" name="swapcar" [(ngModel)]="swap.vehicleId">@for (c of cars(); track c.id) { @if (c.id !== d.booking.vehicleId) { <option [ngValue]="c.id">{{ c.name }}</option> } }</select></label>
                  <label><span class="label">This car's km now</span><input type="number" class="input !w-32" name="oldodo" [(ngModel)]="swap.oldOdometer" /></label>
                  <label><span class="label">New car's km</span><input type="number" class="input !w-32" name="newodo" [(ngModel)]="swap.newOdometer" /></label>
                  <label class="flex-1"><span class="label">Why</span><input class="input" name="why" [(ngModel)]="swap.reason" maxlength="200" /></label>
                  <button class="btn-light" [disabled]="!swap.vehicleId || swap.oldOdometer === null || swap.newOdometer === null || !swap.reason.trim()" (click)="post('swap', swap, 'Car swapped')">Swap car</button></div>
              }
            </div>
          }

          @if (canEdit && d.booking.status !== 'QUOTE' && d.booking.status !== 'CANCELLED') {
            <div class="card space-y-2"><h3 class="font-bold">Signature</h3>
              <div class="flex flex-wrap items-end gap-2">
                <label><span class="label">At</span><select class="input !w-40" name="moment" [(ngModel)]="moment"><option value="OUT">Hand-over</option><option value="IN">Return</option></select></label>
                <label class="flex-1"><span class="label">Name of the person signing</span><input class="input" name="signer" [(ngModel)]="signer" maxlength="150" /></label></div>
              <canvas #pad width="640" height="140" class="w-full touch-none rounded border border-dashed border-slate-400 bg-white" aria-label="Sign here with a finger or the mouse"
                (pointerdown)="down($event)" (pointermove)="move($event)" (pointerup)="drawing = false" (pointerleave)="drawing = false"></canvas>
              <div class="flex gap-2"><button class="btn" [disabled]="!signer.trim() || !inked()" (click)="sign()">Save signature</button><button class="btn-light" (click)="clear()">Clear</button></div>
              @for (s of d.signatures; track s.moment) { <p class="text-sm text-emerald-700">Signed at {{ s.moment === 'OUT' ? 'hand-over' : 'return' }} by {{ s.name }}</p> }
            </div>
          }

          <div class="card space-y-2"><h3 class="font-bold">Documents and damage photos</h3>
            @for (f of d.files; track f.id) { <div class="flex items-center gap-2 border-t border-slate-100 py-1 dark:border-slate-800"><span class="w-40">{{ kinds[f.kind] }}</span><span class="mr-auto">{{ f.fileName }} <span class="text-slate-500">{{ f.note }}</span></span><button class="btn-light !py-1" (click)="download(f)">Open</button></div> }
            @empty { <p class="text-slate-400">No ID, licence or photos yet.</p> }
            @if (canEdit) {
              <div class="flex flex-wrap items-end gap-2"><label><span class="label">What is it?</span><select class="input !w-48" name="kind" [(ngModel)]="kind">@for (k of kindKeys; track k) { <option [value]="k">{{ kinds[k] }}</option> }</select></label>
                <label class="flex-1"><span class="label">Note (for example: scratch on left door)</span><input class="input" name="filenote" [(ngModel)]="note" maxlength="200" /></label>
                <label class="btn-light cursor-pointer">Add file or photo<input type="file" class="sr-only" accept="image/*,.pdf" capture="environment" aria-label="Add file or photo" (change)="upload($event)" /></label></div>
            }
          </div>

          <div class="card"><h3 class="mb-1 font-bold">Money</h3>
            <p>Per day {{ d.booking.daily | number: '1.2-2' }}@if (d.booking.rateName) { ({{ d.booking.rateName }}) } · deposit {{ d.booking.depositHeld | number: '1.2-2' }} held of {{ d.booking.depositDue | number: '1.2-2' }} · excess {{ d.booking.excess | number: '1.2-2' }}</p>
            @for (f of d.fines; track f.id) { <p class="text-sm">Fine {{ f.happenedOn.slice(0, 16) }}: {{ f.amount + f.adminFee | number: '1.2-2' }} ({{ f.status.toLowerCase() }})</p> }
          </div>
          <div class="card"><h3 class="mb-1 font-bold">History</h3>@for (e of d.events; track $index) { <div class="border-t border-slate-100 py-1 text-xs dark:border-slate-800">{{ e.at.slice(0, 16) }} · <strong>{{ e.kind.toLowerCase() }}</strong> · {{ e.actor }}@if (e.detail) { · {{ e.detail }} }</div> }</div>
        </div>
      </div></div>
    }
  `,
})
export class BookingDetail implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);
  private readonly pad = viewChild<ElementRef<HTMLCanvasElement>>('pad');
  readonly bookingId = input.required<number>();
  readonly cars = input<{ id: number; name: string }[]>([]);
  readonly closed = output<void>();
  readonly detail = signal<any>(null);
  readonly inked = signal(false);
  readonly canEdit = this.session.can('CAR.BOOKING.EDIT');
  readonly kinds = KINDS;
  readonly kindKeys = Object.keys(KINDS);
  newDue = '';
  swap = { vehicleId: null as number | null, oldOdometer: null as number | null, newOdometer: null as number | null, reason: '' };
  moment = 'OUT';
  signer = '';
  kind = 'ID';
  note = '';
  drawing = false;

  ngOnInit(): void {
    void this.run(() => this.load());
  }

  private async load(): Promise<void> {
    const d = await firstValueFrom(this.http.get<any>(`/api/car-hire/${this.bookingId()}/detail`));
    this.detail.set(d);
    this.signer ||= d.booking.driverName;
    this.moment = d.booking.status === 'RETURNED' ? 'IN' : 'OUT';
  }

  private point(e: PointerEvent): [number, number] {
    const c = this.pad()!.nativeElement, r = c.getBoundingClientRect();
    return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height];
  }

  down(e: PointerEvent): void {
    this.drawing = true;
    const g = this.pad()!.nativeElement.getContext('2d')!;
    g.lineWidth = 2.2;
    g.lineCap = 'round';
    g.strokeStyle = '#111';
    g.beginPath();
    g.moveTo(...this.point(e));
  }

  move(e: PointerEvent): void {
    if (!this.drawing) return;
    const g = this.pad()!.nativeElement.getContext('2d')!;
    g.lineTo(...this.point(e));
    g.stroke();
    this.inked.set(true);
  }

  clear(): void {
    const c = this.pad()!.nativeElement;
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
    this.inked.set(false);
  }

  sign(): void {
    void this.post('sign', { moment: this.moment, name: this.signer.trim(), image: this.pad()!.nativeElement.toDataURL('image/png') }, 'Signature saved').then(() => this.clear());
  }

  async post(action: string, body: unknown, done: string): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.http.post(`/api/car-hire/${this.bookingId()}/${action}`, body));
      this.toast.success(done);
      await this.load();
    });
  }

  print(): void {
    void this.run(async () => printAgreement(this.detail()));
  }

  block(): void {
    const reason = prompt('Why should this customer not be allowed to hire again?');
    if (!reason?.trim()) return;
    void this.run(async () => { await firstValueFrom(this.http.post(`/api/car-hire/customers/${this.detail().booking.customerId}/block`, { reason })); await this.load(); });
  }

  unblock(): void {
    void this.run(async () => { await firstValueFrom(this.http.delete(`/api/car-hire/customers/${this.detail().booking.customerId}/block`)); await this.load(); });
  }

  upload(e: Event): void {
    const input = e.target as HTMLInputElement, file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const data = new FormData();
    data.set('file', file);
    data.set('kind', this.kind);
    data.set('note', this.note);
    void this.run(async () => {
      await firstValueFrom(this.http.post(`/api/car-hire/${this.bookingId()}/files`, data));
      this.note = '';
      this.toast.success('Saved');
      await this.load();
    });
  }

  download(f: { id: number; fileName: string }): void {
    void this.run(async () => {
      const blob = await firstValueFrom(this.http.get(`/api/car-hire/files/${f.id}/download`, { responseType: 'blob' }));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = f.fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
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
