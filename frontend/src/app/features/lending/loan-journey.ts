import { HttpClient } from '@angular/common/http';
import { Component, EventEmitter, inject, Input, OnChanges, Output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';

/** Where a loan is on its road: assessment, credit review, approval, offer letter, signature, pay out, running. */
@Component({
  selector: 'app-loan-journey',
  template: `
    @if (j(); as j) {
      <section class="section">
        <div class="flex flex-wrap items-center gap-1">
          @for (s of j.steps; track s.key; let last = $last) {
            <span class="rounded-full px-3 py-1 text-sm" [class]="s.state === 'done' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-100' : s.state === 'current' ? 'bg-blue-600 font-semibold text-white' : 'bg-slate-100 text-slate-500 dark:bg-slate-800'">
              {{ s.state === 'done' ? '✓ ' : '' }}{{ s.label }}</span>
            @if (!last) { <span class="text-slate-300">›</span> }
          }
          @if (j.stage === 'ASSESSMENT' && status === 'PENDING' && session.can('LON.APPLICATION.EDIT')) {
            <button class="btn ml-auto" [disabled]="busy()" (click)="send()">Send to credit</button>
          }
        </div>
        <div class="mt-2 text-sm text-slate-600 dark:text-slate-300">{{ j.label }}@if (j.submittedOn && j.stage !== 'ASSESSMENT') { · sent to credit {{ j.submittedOn }} }</div>
        @if (j.returned) { <p class="mt-2 rounded bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">Credit sent this back: {{ j.creditNote }}. Put it right and send it to credit again.</p> }
        @if (j.stage === 'ASSESSMENT' && !j.returned && status === 'PENDING') { <p class="mt-2 text-sm text-slate-500">Visit the client, complete the 5 Cs appraisal and add photographs of the business and home. Then send it to credit.</p> }
      </section>
    }
  `,
})
export class LoanJourney implements OnChanges {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  @Input({ required: true }) id!: number;
  @Input() status = '';
  @Input() stamp: unknown;
  @Output() changed = new EventEmitter<void>();
  readonly j = signal<any>(null);
  readonly busy = signal(false);

  ngOnChanges(): void {
    void this.load();
  }

  async load(): Promise<void> {
    try {
      this.j.set(await firstValueFrom(this.http.get<any>(`/api/lending/applications/${this.id}/journey`)));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async send(): Promise<void> {
    this.busy.set(true);
    try {
      this.j.set(await firstValueFrom(this.http.post<any>(`/api/lending/applications/${this.id}/submit-to-credit`, {})));
      this.toast.success('Sent to credit');
      this.changed.emit();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
