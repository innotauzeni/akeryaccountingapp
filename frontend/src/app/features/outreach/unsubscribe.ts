import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';

/** The page behind the unsubscribe link in every marketing e-mail: one press and the address is never written to again. */
@Component({
  template: `
    <main class="mx-auto min-h-screen max-w-xl p-4 sm:p-8">
      <div class="rounded-2xl bg-white p-6 shadow dark:bg-slate-900">
        <h1 class="text-xl font-bold">Stop these e-mails</h1>
        @if (name(); as n) {
          <p class="mt-3 rounded-xl bg-emerald-50 p-4 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">Done. We will not write to {{ n }} again. Sorry to have bothered you.</p>
        } @else {
          <p class="mt-3 text-slate-600 dark:text-slate-300">Press the button and we will not send you marketing e-mail again.</p>
          @if (problem()) { <p class="mt-3 text-red-600">{{ problem() }}</p> }
          <button class="btn mt-4" [disabled]="busy()" (click)="stop()">Unsubscribe me</button>
        }
      </div>
    </main>
  `,
})
export class Unsubscribe {
  private readonly http = inject(HttpClient);
  private readonly token = inject(ActivatedRoute).snapshot.paramMap.get('token') ?? '';
  readonly name = signal('');
  readonly busy = signal(false);
  readonly problem = signal('');

  async stop(): Promise<void> {
    this.busy.set(true);
    try {
      this.name.set((await firstValueFrom(this.http.post<{ name: string }>('/api/public/outreach/unsubscribe', { token: this.token }))).name);
    } catch (e) {
      this.problem.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
