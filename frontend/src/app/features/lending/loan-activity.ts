import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, Input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';

const now = () => new Date().toLocaleString('sv-SE').slice(0, 16).replace(' ', 'T');

/** What has been done about this loan (calls, visits, promises to pay), and a form to record the next one. */
@Component({
  selector: 'app-loan-activity',
  imports: [FormsModule, DecimalPipe],
  template: `
    @if (session.can('LON.ACTIVITY.CREATE')) {
      <form class="mb-4 grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-4 dark:border-slate-700" (ngSubmit)="add()">
        <label><span class="label">What you did</span><select class="input" name="k" [(ngModel)]="f.kind">@for (t of kinds(); track t.id) { <option [value]="t.name">{{ t.name }}</option> }</select></label>
        <label><span class="label">When</span><input type="datetime-local" class="input" name="w" [(ngModel)]="f.occurredAt" /></label>
        <label class="sm:col-span-2"><span class="label">What happened</span><input class="input" name="o" [(ngModel)]="f.outcome" maxlength="1000" placeholder="Spoke to the client; salary comes on the 25th" /></label>
        <label><span class="label">Client promised to pay on</span><input type="date" class="input" name="pd" [(ngModel)]="f.promiseDate" /></label>
        <label><span class="label">Promised amount</span><input type="number" step="any" min="0" class="input" name="pa" [(ngModel)]="f.promiseAmount" /></label>
        <label><span class="label">Follow up on (makes a task)</span><input type="date" class="input" name="fu" [(ngModel)]="f.followUpOn" /></label>
        <div class="self-end"><button class="btn" [disabled]="busy()">Record it</button></div>
      </form>
    }
    <div class="space-y-2">
      @for (a of rows(); track a.id) {
        <div class="rounded border border-slate-100 p-2 text-sm dark:border-slate-800"><b>{{ a.kind }}</b> · {{ a.occurredAt }} · {{ a.officer }}<br />{{ a.outcome }}
          @if (a.promiseDate) { <br /><span class="text-amber-700">Promised {{ a.promiseAmount === null ? '' : (a.promiseAmount | number: '1.2-2') }} by {{ a.promiseDate }}</span> }
          @if (a.followUpOn) { <br /><span class="text-slate-500">Follow up {{ a.followUpOn }}</span> }</div>
      } @empty { <p class="text-sm text-slate-400">Nothing recorded yet.</p> }
    </div>
  `,
})
export class LoanActivity implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  @Input({ required: true }) id!: number;
  readonly rows = signal<any[]>([]);
  readonly kinds = signal<{ id: number; name: string }[]>([]);
  readonly busy = signal(false);
  f: any = { kind: '', occurredAt: now(), outcome: '', promiseDate: '', promiseAmount: null, followUpOn: '' };

  async ngOnInit(): Promise<void> {
    try {
      this.kinds.set(await firstValueFrom(this.http.get<any[]>('/api/lending/lists/activity/options')));
      this.f.kind = this.kinds()[0]?.name ?? '';
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async load(): Promise<void> {
    this.rows.set((await firstValueFrom(this.http.get<any>(`/api/lending/activities?applicationId=${this.id}&size=200`))).items);
  }

  async add(): Promise<void> {
    this.busy.set(true);
    try {
      const body = { ...this.f, applicationId: this.id, occurredAt: this.f.occurredAt || null, promiseDate: this.f.promiseDate || null, followUpOn: this.f.followUpOn || null, promiseAmount: this.f.promiseAmount || null };
      await firstValueFrom(this.http.post('/api/lending/activities', body));
      this.f = { ...this.f, occurredAt: now(), outcome: '', promiseDate: '', promiseAmount: null, followUpOn: '' };
      await this.load();
      this.toast.success('Recorded');
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
