import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule, NgForm } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';

@Component({
  imports: [FormsModule],
  template: `
    <h1 class="text-2xl font-bold">My profile</h1>
    <p class="mb-4 text-slate-500">{{ session.me()?.email }}</p>
    @if (session.me()?.mustSetUpTwoStep) {
      <div class="error mb-4" role="alert">Your organisation requires two-step sign-in. Set it up below to continue; nothing else opens until you do.</div>
    }
    @if (session.me()?.impersonating) {
      <div class="error">You are signed in as another user. Profile and password changes are switched off.</div>
    } @else {
      <div class="grid max-w-4xl items-start gap-4 md:grid-cols-2">
        <form class="card space-y-3" (ngSubmit)="saveProfile()">
          <h2 class="font-semibold">Details</h2>
          <label class="block"><span class="label">Full name</span><input class="input" name="fullName" [(ngModel)]="fullName" required /></label>
          <label class="block"><span class="label">Username (you can sign in with it)</span>
            <input class="input" name="username" [(ngModel)]="username" autocomplete="off" /></label>
          <button class="btn">Save details</button>
        </form>
        <form class="card space-y-3" #form="ngForm" (ngSubmit)="changePassword(form)">
          <h2 class="font-semibold">Change password</h2>
          <label class="block"><span class="label">Current password</span>
            <input class="input" type="password" name="currentPassword" ngModel required autocomplete="current-password" /></label>
          <label class="block"><span class="label">New password (10+ characters)</span>
            <input class="input" type="password" name="newPassword" ngModel required minlength="10" autocomplete="new-password" /></label>
          <label class="block"><span class="label">Repeat new password</span>
            <input class="input" type="password" name="repeat" ngModel required autocomplete="new-password" /></label>
          <button class="btn">Change password</button>
        </form>

        <div class="card space-y-3 md:col-span-2">
          <div class="flex items-center gap-2">
            <h2 class="mr-auto font-semibold">Two-step sign-in</h2>
            @if (enabled()) { <span class="badge badge-green">On</span> } @else { <span class="badge">Off</span> }
          </div>
          <p class="text-slate-500">After your password, sign-in asks for a six-digit code from an authenticator app on your phone (Google Authenticator, Microsoft Authenticator, Authy). A stolen password then cannot be used on its own.</p>

          @if (codes().length) {
            <div class="rounded-lg border border-amber-400 p-3" role="alert">
              <p class="font-semibold">Keep these recovery codes somewhere safe</p>
              <p class="text-sm text-slate-500">Each works once, if you lose your phone. They are not shown again.</p>
              <div class="mt-2 grid max-w-md grid-cols-2 gap-1 font-mono">@for (c of codes(); track c) { <span>{{ c }}</span> }</div>
              <div class="mt-3 flex gap-2"><button type="button" class="btn-light" (click)="copyCodes()">Copy</button><button type="button" class="btn" (click)="codes.set([])">I have saved them</button></div>
            </div>
          } @else if (enabled()) {
            <p>{{ left() }} recovery codes left.</p>
            <form class="flex flex-wrap items-end gap-2" #off="ngForm" (ngSubmit)="turnOff(off)">
              <label><span class="label">Password</span><input class="input" type="password" name="password" ngModel required autocomplete="current-password" /></label>
              <label><span class="label">Code from the app (or a recovery code)</span><input class="input" name="code" ngModel required autocomplete="one-time-code" /></label>
              <button class="btn-light !text-red-600">Turn off</button>
            </form>
          } @else if (setup(); as s) {
            <div class="flex flex-wrap gap-6">
              @if (qr()) { <img [src]="qr()" alt="QR code to scan with the authenticator app" class="h-44 w-44 rounded-lg border border-slate-200 bg-white p-1" /> }
              <div class="space-y-2">
                <p>1. Scan the picture with the app, or type this key into it:</p>
                <p class="font-mono text-lg tracking-wider select-all">{{ s.secret }}</p>
                <form class="flex flex-wrap items-end gap-2" #on="ngForm" (ngSubmit)="turnOn(on)">
                  <label><span class="label">2. The six-digit code it shows</span><input class="input !w-40" name="code" ngModel required inputmode="numeric" autocomplete="one-time-code" maxlength="8" /></label>
                  <button class="btn">Turn on</button><button type="button" class="btn-light" (click)="setup.set(null)">Cancel</button>
                </form>
              </div>
            </div>
          } @else {
            <button class="btn" (click)="begin()">Set up two-step sign-in</button>
          }
        </div>
      </div>
    }
  `,
})
export class Profile implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly enabled = signal(false);
  readonly left = signal(0);
  readonly setup = signal<{ secret: string; uri: string } | null>(null);
  readonly qr = signal('');
  readonly codes = signal<string[]>([]);
  fullName = this.session.me()?.fullName ?? '';
  username = this.session.me()?.username ?? '';

  async ngOnInit(): Promise<void> {
    if (!this.session.me()?.impersonating) await this.status();
  }

  private async status(): Promise<void> {
    try {
      const s = await firstValueFrom(this.http.get<{ enabled: boolean; recoveryCodesLeft: number }>('/api/auth/mfa'));
      this.enabled.set(s.enabled);
      this.left.set(s.recoveryCodesLeft);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async begin(): Promise<void> {
    try {
      const s = await firstValueFrom(this.http.post<{ secret: string; uri: string }>('/api/auth/mfa/setup', {}));
      const { toDataURL } = await import('qrcode');
      this.qr.set(await toDataURL(s.uri, { width: 240, margin: 1 }));
      this.setup.set(s);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async turnOn(form: NgForm): Promise<void> {
    try {
      const r = await firstValueFrom(this.http.post<{ recoveryCodes: string[] }>('/api/auth/mfa/enable', { code: form.value.code }));
      this.codes.set(r.recoveryCodes);
      this.setup.set(null);
      this.toast.success('Two-step sign-in is on');
      await this.status();
      await this.session.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async turnOff(form: NgForm): Promise<void> {
    if (!confirm('Turn off two-step sign-in? Your account will be protected by the password alone.')) return;
    try {
      await firstValueFrom(this.http.post('/api/auth/mfa/disable', { password: form.value.password, code: form.value.code }));
      this.toast.success('Two-step sign-in is off');
      await this.status();
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  copyCodes(): void {
    void navigator.clipboard.writeText(this.codes().join('\n')).then(() => this.toast.success('Copied'));
  }

  async saveProfile(): Promise<void> {
    try {
      await firstValueFrom(this.http.put('/api/auth/profile', { fullName: this.fullName, username: this.username }));
      await this.session.load();
      this.toast.success('Profile saved');
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async changePassword(form: NgForm): Promise<void> {
    const { currentPassword, newPassword, repeat } = form.value;
    if (newPassword !== repeat) {
      this.toast.error('The new passwords do not match');
      return;
    }
    try {
      await firstValueFrom(this.http.post('/api/auth/password', { currentPassword, newPassword }));
      form.resetForm();
      this.toast.success('Password changed. Other devices were signed out.');
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
