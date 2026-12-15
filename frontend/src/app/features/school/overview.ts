import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';

interface Overview {
  students: { active: number; suspended: number; left_school: number; graduated: number; total: number }; term: { id: number; name: string; dueDate: string; status: string } | null; classes: number;
  billedStudents?: number; unbilledStudents?: number; money?: { currency: string; billed: number; collected: number }[]; guardiansOverdue: number;
}
interface Choice { id: number | string; name: string }

/** The bursar's morning view: who is enrolled, how the current term is going, who has not been billed yet and who is behind, and the year-end move up. */
@Component({
  imports: [FormsModule, FormHead, DecimalPipe, RouterLink],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="book" title="School overview" subtitle="Students, the current term, fees billed and collected, and who is behind" />
      @if (o(); as v) {
        <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div class="card"><div class="text-2xl font-bold">{{ v.students.active }}</div><div class="text-slate-500">Students enrolled</div></div>
          <div class="card"><div class="text-2xl font-bold">{{ v.classes }}</div><div class="text-slate-500">Classes</div></div>
          <div class="card"><div class="text-2xl font-bold" [class.text-amber-600]="v.unbilledStudents">{{ v.unbilledStudents ?? 0 }}</div><div class="text-slate-500">Not yet billed this term</div></div>
          <div class="card"><div class="text-2xl font-bold" [class.text-red-600]="v.guardiansOverdue">{{ v.guardiansOverdue }}</div><div class="text-slate-500">Families past the due date</div></div>
        </div>
        @if (v.term; as t) {
          <section class="section">
            <h2>{{ t.name }} <span class="badge">{{ t.status.toLowerCase() }}</span> <span class="text-sm font-normal text-slate-500">fees due {{ t.dueDate }}</span></h2>
            <div class="grid gap-3 md:grid-cols-3">
              @for (m of v.money ?? []; track m.currency) {
                <div class="card"><div class="text-slate-500">{{ m.currency }}</div><div>Billed <b>{{ m.billed | number: '1.2-2' }}</b></div><div>Collected <b class="text-emerald-600">{{ m.collected | number: '1.2-2' }}</b>
                  ({{ m.billed ? (100 * m.collected / m.billed | number: '1.0-0') : 0 }}%)</div><div>Owing <b class="text-red-600">{{ m.billed - m.collected | number: '1.2-2' }}</b></div></div>
              } @empty { <p class="text-slate-500">Nothing has been billed for this term yet.</p> }
            </div>
            <div class="mt-3 flex gap-2"><a class="btn" routerLink="/school/billing">Bill the term</a><a class="btn-light" routerLink="/school/reports">Arrears and reminders</a></div>
          </section>
        } @else {
          <section class="section"><p class="text-slate-500">There is no term yet. Add one under Terms, then set up the fee structure, and bill it.</p></section>
        }
      }
      @if (canEdit) {
        <section class="section">
          <h2>End of the year: move a class up</h2>
          <form class="flex flex-wrap items-end gap-3" (ngSubmit)="promote()">
            <label><span class="label">Move everyone in</span><select class="input" name="from" [(ngModel)]="from" required>@for (c of classes(); track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
            <label><span class="label">to</span><select class="input" name="to" [(ngModel)]="to" [disabled]="graduate"><option [ngValue]="null">Choose a class</option>@for (c of classes(); track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
            <label class="flex items-center gap-2"><input type="checkbox" name="graduate" [(ngModel)]="graduate" /> They have completed school</label>
            <button class="btn" [disabled]="!from || (!to && !graduate)">Move them</button>
          </form>
        </section>
      }
    </div>
  `,
})
export class SchoolOverview implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly canEdit = inject(Session).can('SCH.CLASS.EDIT');
  readonly o = signal<Overview | null>(null);
  readonly classes = signal<Choice[]>([]);
  from: number | string | null = null;
  to: number | string | null = null;
  graduate = false;

  async ngOnInit(): Promise<void> {
    try {
      this.o.set(await firstValueFrom(this.http.get<Overview>('/api/school/overview')));
      this.classes.set((await firstValueFrom(this.http.get<{ classes: Choice[] }>('/api/school/options'))).classes);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async promote(): Promise<void> {
    if (!confirm('Move these students now? This changes their class.')) return;
    try {
      const r = await firstValueFrom(this.http.post<{ students: number }>('/api/school/classes/promote', { fromClassId: this.from, toClassId: this.graduate ? null : this.to, graduate: this.graduate }));
      this.toast.success(`${r.students} students moved`);
      this.o.set(await firstValueFrom(this.http.get<Overview>('/api/school/overview')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
