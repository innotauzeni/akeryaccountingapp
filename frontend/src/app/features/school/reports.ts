import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';

type Row = Record<string, string | number | null>;
interface Choice { id: number | string; name: string }
interface Reminders { families: number; sent: number; alreadySentToday: number; noPhone: number; failed: number; problems: string[]; preview: { guardian: string; phone: string; text: string }[] }

/** Who owes and for how long, with SMS reminders to the parents; what each class has paid; and how many students there are in each grade. */
@Component({
  imports: [FormsModule, FormHead, Icon, DecimalPipe],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="chart" title="School reports" subtitle="Arrears with reminders to parents, fees collected by class, and enrolment" />
      <div class="flex flex-wrap items-end gap-2 print:hidden">
        @for (t of tabs; track t.key) { <button [class]="tab() === t.key ? 'btn' : 'btn-light'" (click)="show(t.key)">{{ t.label }}</button> }
        @if (tab() === 'arrears' || tab() === 'collection') {
          <label class="ml-4"><span class="label">Term</span><select class="input" name="termId" [(ngModel)]="termId" (ngModelChange)="load()"><option [ngValue]="null">All terms</option>@for (t of terms(); track t.id) { <option [ngValue]="t.id">{{ t.name }}</option> }</select></label>
        }
        @if (tab() === 'arrears') { <label class="flex items-center gap-2"><input type="checkbox" name="overdue" [(ngModel)]="overdueOnly" (ngModelChange)="load()" /> Only those past the due date</label> }
        <button class="btn-light ml-auto" (click)="print()"><app-icon name="print" /> Print</button>
      </div>
      <section class="section overflow-x-auto">
        <table class="w-full text-left">
          <thead class="grid-head"><tr>@for (c of columns(); track c.key) { <th class="p-2" [class.text-right]="c.money">{{ c.label }}</th> }</tr></thead>
          <tbody>
            @for (r of rows(); track $index) {
              <tr class="border-b border-slate-100 dark:border-slate-800">
                @for (c of columns(); track c.key) {
                  <td class="p-2" [class.text-right]="c.money" [class.text-red-600]="c.red && r[c.key]">@if (c.money) { {{ r[c.key] | number: '1.2-2' }} } @else { {{ r[c.key] }} }</td>
                }
              </tr>
            } @empty { <tr><td [attr.colspan]="columns().length" class="p-3 text-slate-500">Nothing to show.</td></tr> }
          </tbody>
        </table>
      </section>
      @if (tab() === 'arrears' && canRemind && rows().length) {
        <section class="section print:hidden">
          <h2>Remind the parents by SMS</h2>
          <label><span class="label">Message ({{ '{guardian}' }}, {{ '{amount}' }}, {{ '{students}' }}, {{ '{school}' }} are filled in for each family; leave empty for the usual message)</span>
            <input class="input" name="message" [(ngModel)]="message" maxlength="600" /></label>
          <div class="mt-2 flex gap-2"><button class="btn-light" (click)="remind(true)">Preview the messages</button><button class="btn" (click)="remind(false)">Send the reminders</button></div>
          @if (result(); as r) {
            <p class="mt-3">{{ r.families }} families: <b>{{ r.sent }}</b> sent, {{ r.alreadySentToday }} already sent today, {{ r.noPhone }} without a phone number, {{ r.failed }} failed.</p>
            @for (p of r.problems; track $index) { <p class="text-sm text-red-600">{{ p }}</p> }
            @for (p of r.preview; track $index) { <p class="border-b border-slate-100 py-1 text-sm dark:border-slate-800"><b>{{ p.guardian }}</b> ({{ p.phone }}): {{ p.text }}</p> }
          }
        </section>
      }
    </div>
  `,
})
export class SchoolReports implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly canRemind = inject(Session).can('SCH.REPORT.CREATE');
  readonly tabs = [{ key: 'arrears', label: 'Arrears' }, { key: 'collection', label: 'Collected by class' }, { key: 'enrolment', label: 'Enrolment' }, { key: 'hostels', label: 'Hostels' }, { key: 'nobed', label: 'Boarders without a bed' }];
  readonly tab = signal('arrears');
  readonly rows = signal<Row[]>([]);
  readonly terms = signal<Choice[]>([]);
  readonly result = signal<Reminders | null>(null);
  termId: number | string | null = null;
  overdueOnly = false;
  message = '';

  columns(): { key: string; label: string; money?: boolean; red?: boolean }[] {
    switch (this.tab()) {
      case 'collection':
        return [{ key: 'className', label: 'Class' }, { key: 'currency', label: 'Currency' }, { key: 'students', label: 'Students' }, { key: 'billed', label: 'Billed', money: true }, { key: 'collected', label: 'Collected', money: true }, { key: 'owing', label: 'Owing', money: true, red: true }, { key: 'percent', label: 'Collected %' }];
      case 'hostels':
        return [{ key: 'hostel', label: 'Hostel' }, { key: 'forWhom', label: 'For' }, { key: 'warden', label: 'Warden' }, { key: 'capacity', label: 'Beds' }, { key: 'occupied', label: 'In use' }, { key: 'free', label: 'Free' }, { key: 'percent', label: 'Full %' }];
      case 'nobed':
        return [{ key: 'admissionNumber', label: 'Admission' }, { key: 'student', label: 'Student' }, { key: 'gender', label: 'Gender' }, { key: 'className', label: 'Class' }, { key: 'guardian', label: 'Parent' }, { key: 'guardianPhone', label: 'Phone' }];
      case 'enrolment':
        return [{ key: 'grade', label: 'Grade' }, { key: 'boarding', label: 'Day or boarding' }, { key: 'students', label: 'Students' }, { key: 'boys', label: 'Boys' }, { key: 'girls', label: 'Girls' }];
      default:
        return [{ key: 'guardian', label: 'Parent or guardian' }, { key: 'phone', label: 'Phone' }, { key: 'students', label: 'Children' }, { key: 'currency', label: 'Currency' }, { key: 'owing', label: 'Owing', money: true, red: true }, { key: 'invoices', label: 'Invoices' }, { key: 'oldestDue', label: 'Oldest due' }, { key: 'daysLate', label: 'Days late' }];
    }
  }

  async ngOnInit(): Promise<void> {
    try {
      this.terms.set((await firstValueFrom(this.http.get<{ terms: Choice[] }>('/api/school/options'))).terms);
      if (this.terms().length) this.termId = this.terms()[0].id;
    } catch (e) {
      this.toast.error(message(e));
    }
    await this.load();
  }

  show(key: string): void {
    this.tab.set(key);
    this.result.set(null);
    void this.load();
  }

  async load(): Promise<void> {
    try {
      let rows: Row[];
      if (this.tab() === 'arrears') {
        const params: Record<string, string> = { overdueOnly: String(this.overdueOnly) };
        if (this.termId) params['termId'] = String(this.termId);
        rows = await firstValueFrom(this.http.get<Row[]>('/api/school/reports/arrears', { params }));
      } else if (this.tab() === 'collection') {
        if (!this.termId) { this.rows.set([]); return; }
        rows = (await firstValueFrom(this.http.get<Row[]>('/api/school/reports/collection', { params: { termId: String(this.termId) } })))
          .map(r => ({ ...r, owing: Number(r['billed']) - Number(r['collected']), percent: Number(r['billed']) ? Math.round((100 * Number(r['collected'])) / Number(r['billed'])) + '%' : '' }));
      } else if (this.tab() === 'hostels') {
        rows = await firstValueFrom(this.http.get<Row[]>('/api/school/reports/hostels'));
      } else if (this.tab() === 'nobed') {
        rows = await firstValueFrom(this.http.get<Row[]>('/api/school/reports/boarders-without-bed'));
      } else {
        rows = await firstValueFrom(this.http.get<Row[]>('/api/school/reports/enrolment'));
      }
      this.rows.set(rows);
    } catch (e) {
      this.rows.set([]);
      this.toast.error(message(e));
    }
  }

  async remind(dryRun: boolean): Promise<void> {
    if (!dryRun && !confirm('Send an SMS to every family in this list? Each uses one or more SMS credits.')) return;
    try {
      this.result.set(await firstValueFrom(this.http.post<Reminders>('/api/school/reminders', { termId: this.termId, overdueOnly: this.overdueOnly, message: this.message || null, dryRun })));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  print(): void {
    window.print();
  }
}
