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

  ngOnInit(): void {
    this.load();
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
