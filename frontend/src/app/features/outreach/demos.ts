import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';

const DAYS: [string, string][] = [['1', 'Mon'], ['2', 'Tue'], ['3', 'Wed'], ['4', 'Thu'], ['5', 'Fri'], ['6', 'Sat'], ['7', 'Sun']];

/** Demos that prospects have booked from the e-mail, and the days and hours they can choose from. */
@Component({
  imports: [FormHead, FormsModule],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="calendar" title="Demo bookings" subtitle="Who has asked to see Akery, and when you are free to show them" />

      <section class="section">
        <h2 class="mb-1">Booking page</h2>
        <p class="text-sm text-slate-500">Each e-mail has a button to this page, with the prospect's name filled in. You can also give this link to anyone who asks for a demo:</p>
        <div class="mt-2 flex flex-wrap items-center gap-2"><code class="rounded bg-slate-100 px-2 py-1 dark:bg-slate-800">{{ link }}</code><button class="btn-light" (click)="copy()">Copy</button></div>
      </section>

      <section class="section overflow-x-auto">
        <h2 class="mb-2">Bookings</h2>
        <table class="w-full text-left text-sm"><thead class="grid-head"><tr><th class="p-2">When (Harare time)</th><th class="p-2">Who</th><th class="p-2">Contact</th><th class="p-2">Said</th><th class="p-2">Status</th><th class="p-2">Your note</th></tr></thead>
          <tbody>@for (d of demos(); track d.id) {
            <tr class="border-b border-slate-100 dark:border-slate-800" [class.opacity-60]="d.status === 'CANCELLED'"><td class="p-2 whitespace-nowrap font-medium">{{ d.startAt.replace('T', ' ').slice(0, 16) }}<div class="text-xs text-slate-500">{{ d.minutes }} min</div></td>
              <td class="p-2">{{ d.name }}<div class="text-xs text-slate-500">{{ d.company }}</div></td><td class="p-2">{{ d.email }}<div class="text-xs text-slate-500">{{ d.phone }}</div></td><td class="p-2">{{ d.note }}</td>
              <td class="p-2"><select class="input !w-36 !py-1" [name]="'st' + d.id" [ngModel]="d.status" (ngModelChange)="set(d, $event)" [disabled]="!can('PLT.DEMO.EDIT')"><option value="BOOKED">booked</option><option value="DONE">done</option><option value="NO_SHOW">no-show</option><option value="CANCELLED">cancelled</option></select></td>
              <td class="p-2"><input class="input !py-1" [name]="'nt' + d.id" [(ngModel)]="d.ownerNote" (change)="note(d)" maxlength="500" placeholder="Notes after the demo" [disabled]="!can('PLT.DEMO.EDIT')" /></td></tr>
            } @empty { <tr><td colspan="6" class="p-6 text-center text-slate-400">No demos booked yet.</td></tr> }</tbody></table>
      </section>

      @if (s(); as s) {
        <section class="section">
          <h2 class="mb-2">When prospects can book</h2>
          <div class="mb-3 flex flex-wrap gap-3">@for (d of days; track d[0]) { <label class="flex items-center gap-1"><input type="checkbox" [name]="'d' + d[0]" [checked]="s.days.includes(d[0])" (change)="toggle(d[0])" [disabled]="!can('PLT.DEMO.EDIT')" /> {{ d[1] }}</label> }</div>
          <div class="grid gap-3 sm:grid-cols-4">
            <label><span class="label">First demo of the day</span><input type="time" class="input" name="st" [(ngModel)]="s.start" /></label>
            <label><span class="label">Last one ends by</span><input type="time" class="input" name="en" [(ngModel)]="s.end" /></label>
            <label><span class="label">Minutes for each demo</span><input type="number" min="15" max="120" step="5" class="input" name="mi" [(ngModel)]="s.minutes" /></label>
            <label><span class="label">Hours of notice needed</span><input type="number" min="0" max="168" class="input" name="no" [(ngModel)]="s.notice" /></label>
            <label><span class="label">How many days ahead</span><input type="number" min="1" max="90" class="input" name="ho" [(ngModel)]="s.horizon" /></label>
            <label class="sm:col-span-3"><span class="label">How to join (sent in the confirmation: a meeting link, or where you will meet)</span><input class="input" name="me" [(ngModel)]="s.meeting" maxlength="190" /></label>
            <label class="sm:col-span-4"><span class="label">Signature under every e-mail</span><input class="input" name="sg" [(ngModel)]="s.signature" maxlength="190" /></label>
          </div>
          @if (can('PLT.DEMO.EDIT')) { <button class="btn mt-3" [disabled]="busy()" (click)="save()">Save</button> }
        </section>
      }
    </div>
  `,
})
export class Demos implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);
  readonly days = DAYS;
  readonly demos = signal<any[]>([]);
  readonly s = signal<any>(null);
  readonly busy = signal(false);
  readonly link = `${location.origin}/book`;

  ngOnInit(): void {
    void this.load();
  }

  can(p: string): boolean {
    return this.session.can(p);
  }

  async load(): Promise<void> {
    try {
      this.demos.set(await firstValueFrom(this.http.get<any[]>('/api/platform/outreach/demos')));
      this.s.set(await firstValueFrom(this.http.get<any>('/api/platform/outreach/settings')));
    } catch (e) { this.toast.error(message(e)); }
  }

  copy(): void {
    void navigator.clipboard?.writeText(this.link).then(() => this.toast.success('Copied'), () => this.toast.error('Copy it by hand'));
  }

  toggle(day: string): void {
    const s = this.s();
    const set = new Set(s.days.split(','));
    if (set.has(day)) set.delete(day); else set.add(day);
    s.days = [...set].sort().join(',');
  }

  async set(d: any, status: string): Promise<void> {
    try { await firstValueFrom(this.http.put(`/api/platform/outreach/demos/${d.id}`, { status })); d.status = status; } catch (e) { this.toast.error(message(e)); }
  }

  async note(d: any): Promise<void> {
    try { await firstValueFrom(this.http.put(`/api/platform/outreach/demos/${d.id}`, { ownerNote: d.ownerNote })); } catch (e) { this.toast.error(message(e)); }
  }

  async save(): Promise<void> {
    const s = this.s();
    if (!s.days) { this.toast.error('Choose at least one day'); return; }
    this.busy.set(true);
    try { await firstValueFrom(this.http.put('/api/platform/outreach/settings', s)); this.toast.success('Saved'); } catch (e) { this.toast.error(message(e)); } finally { this.busy.set(false); }
  }
}
