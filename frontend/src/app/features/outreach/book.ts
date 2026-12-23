import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';

/** The page a prospect opens from the e-mail: pick a time, give a name and a number, and a demo is booked. No account. */
@Component({
  imports: [FormsModule],
  template: `
    <main class="mx-auto min-h-screen max-w-3xl p-4 sm:p-8">
      <div class="rounded-2xl bg-white p-6 shadow dark:bg-slate-900">
        <p class="text-sm text-slate-500">{{ info()?.product }}</p>
        <h1 class="text-2xl font-bold">Book a free demo of Akery</h1>
        @if (done(); as d) {
          <div class="mt-5 rounded-xl bg-emerald-50 p-5 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
            <div class="text-lg font-semibold">You are booked.</div>
            <p class="mt-1">{{ d.when }}</p>
            @if (info()?.meeting) { <p class="mt-1">How to join: {{ info()?.meeting }}</p> }
            <p class="mt-2 text-sm">@if (d.emailed) { A confirmation has been sent to {{ email }}. } @else { We could not send the confirmation e-mail, but your time is kept. }</p>
          </div>
        } @else if (info()?.unsubscribed) {
          <p class="mt-4 rounded-xl bg-slate-100 p-4 dark:bg-slate-800">You asked us not to write to you. You can still book a demo below if you have changed your mind.</p>
        }
        @if (!done()) {
          <p class="mt-2 text-slate-600 dark:text-slate-300">@if (info()?.name) { Hello {{ info()?.name }}. }A {{ info()?.minutes ?? 30 }} minute call where we show you how Akery would run your sales, stock and accounts. Choose a time that suits you (Harare time).</p>
          @if (days().length) {
            <div class="mt-5 grid gap-5 sm:grid-cols-2">
              <div>
                <div class="label">1. Pick a day</div>
                <div class="flex flex-wrap gap-2">@for (d of days(); track d.date) { <button type="button" class="rounded-lg border px-3 py-2 text-sm" [class]="day === d.date ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 dark:border-slate-600'" (click)="day = d.date; time = ''">{{ d.label }}</button> }</div>
                @if (day) {
                  <div class="label mt-4">2. Pick a time</div>
                  <div class="flex flex-wrap gap-2">@for (t of times(); track t) { <button type="button" class="rounded-lg border px-3 py-2 text-sm" [class]="time === t ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 dark:border-slate-600'" (click)="time = t">{{ t }}</button> }</div>
                }
              </div>
              <form (ngSubmit)="book()" class="space-y-3">
                <div class="label">3. Who should we expect?</div>
                <label><span class="label">Your name *</span><input class="input" name="name" [(ngModel)]="name" required maxlength="150" autocomplete="name" /></label>
                <label><span class="label">Business</span><input class="input" name="company" [(ngModel)]="company" maxlength="190" autocomplete="organization" /></label>
                <label><span class="label">E-mail *</span><input class="input" type="email" name="email" [(ngModel)]="email" required maxlength="190" autocomplete="email" /></label>
                <label><span class="label">Phone or WhatsApp</span><input class="input" name="phone" [(ngModel)]="phone" maxlength="60" autocomplete="tel" /></label>
                <label><span class="label">Anything we should know? (your business, what you use now)</span><textarea class="input" name="note" [(ngModel)]="note" maxlength="500" rows="3"></textarea></label>
                @if (problem()) { <p class="text-sm text-red-600">{{ problem() }}</p> }
                <button class="btn w-full" [disabled]="busy() || !day || !time || !name.trim() || !email.trim()">Book {{ day && time ? day + ' at ' + time : 'the demo' }}</button>
              </form>
            </div>
          } @else if (loaded()) { <p class="mt-4">There are no free times just now. Please reply to our e-mail and we will arrange one.</p> }
        }
      </div>
    </main>
  `,
})
export class Book implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly token = inject(ActivatedRoute).snapshot.paramMap.get('token') ?? '';
  readonly info = signal<any>(null);
  readonly days = signal<{ date: string; label: string; times: string[] }[]>([]);
  readonly loaded = signal(false);
  readonly done = signal<{ when: string; emailed: boolean } | null>(null);
  readonly busy = signal(false);
  readonly problem = signal('');
  day = '';
  time = '';
  name = '';
  company = '';
  email = '';
  phone = '';
  note = '';

  times(): string[] {
    return this.days().find(d => d.date === this.day)?.times ?? [];
  }

  async ngOnInit(): Promise<void> {
    try {
      const info = await firstValueFrom(this.http.get<any>('/api/public/outreach/info' + (this.token ? `?t=${this.token}` : '')));
      this.info.set(info);
      this.name = info.name ?? '';
      this.company = info.name ?? '';
      this.email = info.email ?? '';
      this.days.set(await firstValueFrom(this.http.get<any[]>('/api/public/outreach/slots')));
    } catch (e) {
      this.problem.set(message(e));
    } finally {
      this.loaded.set(true);
    }
  }

  async book(): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    try {
      this.done.set(await firstValueFrom(this.http.post<{ when: string; emailed: boolean }>('/api/public/outreach/book', {
        token: this.token || null, name: this.name, company: this.company, email: this.email, phone: this.phone, note: this.note, startAt: `${this.day}T${this.time}` })));
    } catch (e) {
      this.problem.set(message(e));
      this.days.set(await firstValueFrom(this.http.get<any[]>('/api/public/outreach/slots')).catch(() => this.days()));
    } finally {
      this.busy.set(false);
    }
  }
}
