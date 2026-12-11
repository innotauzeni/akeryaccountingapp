import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';

interface Calendar { saturdayWorking: boolean; sundayWorking: boolean; holidays: { id: number; date: string; name: string }[] }

@Component({
  imports: [FormsModule, FormHead, Icon],
  template: `
    <div class="mx-auto max-w-3xl space-y-4">
      <app-form-head icon="calendar" title="Working days &amp; holidays" subtitle="Repayment dates move off these days, and penalties do not count them" />
      @if (calendar(); as c) {
        <section class="section">
          <h2>Weekends</h2>
          <label class="mr-6 inline-flex items-center gap-2"><input type="checkbox" [checked]="c.saturdayWorking" [disabled]="!canEdit" (change)="weekend($any($event.target).checked, c.sundayWorking)" /> Saturday is a working day</label>
          <label class="inline-flex items-center gap-2"><input type="checkbox" [checked]="c.sundayWorking" [disabled]="!canEdit" (change)="weekend(c.saturdayWorking, $any($event.target).checked)" /> Sunday is a working day</label>
        </section>
        <section class="section">
          <h2>Holidays</h2>
          @for (h of c.holidays; track h.id) {
            <div class="flex items-center gap-3 border-b border-slate-100 py-2 dark:border-slate-800"><span class="w-32 font-medium">{{ h.date }}</span><span class="mr-auto">{{ h.name }}</span>
              @if (canEdit) { <button class="action" (click)="remove(h.id)" aria-label="Remove holiday"><app-icon name="trash" /></button> }</div>
          } @empty { <p class="text-slate-500">No holidays entered.</p> }
          @if (canEdit) {
            <form class="mt-3 flex flex-wrap items-end gap-2" (ngSubmit)="add()">
              <label><span class="label">Date</span><input type="date" class="input" name="date" [(ngModel)]="holiday.date" required /></label>
              <label><span class="label">Name</span><input class="input" name="name" [(ngModel)]="holiday.name" required maxlength="100" /></label>
              <button class="btn">Add holiday</button>
            </form>
          }
          <p class="hint">Changes affect new schedules. Loans already saved keep their dates.</p>
        </section>
        <section class="section">
          <h2>Zimbabwe public holidays</h2>
          <p class="hint mb-3">The standard list: New Year's Day, Youth Day, Good Friday, Easter Saturday, Easter Sunday and Monday, Independence Day, Workers' Day, Africa Day, Heroes' Day, Defence Forces Day, Unity Day, Christmas and Boxing Day. A holiday that falls on a Sunday is also kept on the next free day. The government can declare extra days, so look the list over and add or remove days above. Dates already entered are left as they are.</p>
          <div class="mb-3 flex flex-wrap items-center gap-4">
            @for (y of years; track y) { <label class="flex items-center gap-2"><input type="checkbox" [checked]="picked.has(y)" (change)="toggle(y)" /> {{ y }}</label> }
            <label class="ml-auto"><span class="label">Look at</span><select class="input !w-auto" name="preview" [ngModel]="previewYear()" (ngModelChange)="look($event)">@for (y of years; track y) { <option [value]="y">{{ y }}</option> }</select></label>
          </div>
          @for (h of standard(); track h.date) {
            <div class="flex items-center gap-3 border-b border-slate-100 py-1.5 dark:border-slate-800"><span class="w-28 font-medium">{{ h.date }}</span><span class="w-24 text-slate-500">{{ h.weekday.slice(0, 3) }}</span><span class="mr-auto">{{ h.name }}</span>
              @if (h.have) { <span class="badge badge-green">entered</span> }</div>
          }
          @if (canEdit) { <button class="btn mt-3" [disabled]="!picked.size" (click)="importStandard()">Import the ticked years</button> }
        </section>
      }
    </div>
  `,
})
export class LoanCalendar implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);

  readonly canEdit = inject(Session).can('LON.CALENDAR.EDIT');
  readonly calendar = signal<Calendar | null>(null);
  holiday = { date: '', name: '' };
  readonly years = [new Date().getFullYear(), new Date().getFullYear() + 1, new Date().getFullYear() + 2];
  readonly picked = new Set<number>([new Date().getFullYear(), new Date().getFullYear() + 1]);
  readonly previewYear = signal(new Date().getFullYear());
  readonly standard = signal<{ date: string; name: string; weekday: string; have: boolean }[]>([]);

  ngOnInit(): void {
    this.load();
    this.look(this.previewYear());
  }

  toggle(y: number): void {
    if (this.picked.has(y)) { this.picked.delete(y); } else { this.picked.add(y); }
  }

  async look(y: number | string): Promise<void> {
    this.previewYear.set(Number(y));
    try {
      this.standard.set(await firstValueFrom(this.http.get<{ date: string; name: string; weekday: string; have: boolean }[]>('/api/lending/holidays/standard', { params: { year: Number(y) } })));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  importStandard(): Promise<void> {
    return this.run(async () => {
      const r = await firstValueFrom(this.http.post<{ added: number; skipped: number }>('/api/lending/holidays/import', { years: [...this.picked].sort() }));
      this.toast.success(r.added + ' holiday' + (r.added === 1 ? '' : 's') + ' added' + (r.skipped ? ', ' + r.skipped + ' already entered' : ''));
      await this.look(this.previewYear());
    });
  }

  weekend(saturdayWorking: boolean, sundayWorking: boolean): Promise<void> {
    return this.run(() => firstValueFrom(this.http.put('/api/lending/calendar', { saturdayWorking, sundayWorking })));
  }

  add(): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post('/api/lending/holidays', this.holiday));
      this.holiday = { date: '', name: '' };
    });
  }

  remove(id: number): Promise<void> {
    return this.run(() => firstValueFrom(this.http.delete(`/api/lending/holidays/${id}`)));
  }

  private async load(): Promise<void> {
    try {
      this.calendar.set(await firstValueFrom(this.http.get<Calendar>('/api/lending/calendar')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
    await this.load();
  }
}
