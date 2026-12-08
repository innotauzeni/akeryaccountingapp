import { HttpClient } from '@angular/common/http';
import { Component, inject, input, OnInit, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';

/** Ask for a code, then choose a new password with it. */
@Component({
  selector: 'app-forgot-password',
  imports: [FormsModule],
  template: `
    <div class="space-y-4">
      <div>
        <h1 class="text-2xl font-bold">Reset your password</h1>
        <p class="mt-1 text-slate-500">
          @if (stage() === 'email') { We will email you a 6-digit code. }
          @else if (stage() === 'code') { If <b>{{ address }}</b> has an account, a code is on its way. Check your spam folder too. }
          @else { Your password is changed. }
        </p>
      </div>
      @if (error()) { <div class="error" role="alert">{{ error() }}</div> }
      @if (!available()) {
        <p class="rounded-lg bg-amber-50 p-3 text-amber-800 dark:bg-amber-950 dark:text-amber-200">Reset by email is not set up here yet. Ask your administrator to set a new password for you.</p>
      } @else if (stage() === 'email') {
        <form class="space-y-4" (ngSubmit)="send()">
          <label class="block"><span class="label">Email</span><input type="email" class="input !py-2.5" name="resetEmail" [(ngModel)]="address" required autofocus /></label>
          <button class="btn w-full !py-2.5" [disabled]="busy()">Send code</button>
        </form>
      } @else if (stage() === 'code') {
        <form class="space-y-4" (ngSubmit)="reset()">
          <label class="block"><span class="label">6-digit code</span><input class="input !py-2.5 text-center text-xl tracking-[0.5em]" name="code" [(ngModel)]="code" required maxlength="6" inputmode="numeric" autocomplete="one-time-code" /></label>
          <label class="block"><span class="label">New password (10 characters or more)</span><input type="password" class="input !py-2.5" name="newPassword" [(ngModel)]="password" required minlength="10" maxlength="72" autocomplete="new-password" /></label>
          <button class="btn w-full !py-2.5" [disabled]="busy()">Change password</button>
          <button type="button" class="w-full cursor-pointer text-sm text-slate-500" (click)="stage.set('email')">Send another code</button>
        </form>
      }
      <button type="button" class="w-full cursor-pointer font-medium text-[var(--primary)]" (click)="done.emit(address)">Back to sign in</button>
    </div>
  `,
})
export class ForgotPassword implements OnInit {
  private readonly http = inject(HttpClient);

  readonly email = input('');
  readonly done = output<string>();
  readonly stage = signal<'email' | 'code' | 'done'>('email');
  readonly available = signal(true);
  readonly busy = signal(false);
  readonly error = signal('');
  address = '';
  code = '';
  password = '';

  async ngOnInit(): Promise<void> {
    this.address = this.email().includes('@') ? this.email() : '';
    try {
      this.available.set((await firstValueFrom(this.http.get<{ byEmail: boolean }>('/api/public/password/available'))).byEmail);
    } catch (e) {
      this.error.set(message(e));
    }
  }

  send(): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post('/api/public/password/forgot', { email: this.address }));
      this.stage.set('code');
    });
  }

  reset(): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post('/api/public/password/reset', { email: this.address, code: this.code, password: this.password }));
      this.stage.set('done');
    });
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      await work();
    } catch (e) {
      this.error.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
